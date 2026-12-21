/**
 * @NApiVersion 2.1
 * @NScriptType Restlet
 *
 * FXR saved search RESTlet for the n8n NetSuite node.
 *
 * Deploy: Customization > Scripting > Scripts > New. Upload this file and select Create Script
 * Record (RESTlet). Deploy the script with status Released, and add the role of the integration
 * token or certificate to the audience. Then enter the script ID and the deployment ID on the
 * n8n credential.
 *
 * Request (POST body, or GET parameters):
 *   searchId    Script ID or internal ID of the saved search. Required.
 *   pageSize    Rows on each page, from 5 to 1000. The default is 1000.
 *   pageIndex   Zero-based page number. The default is 0.
 *   filters     Optional [[fieldName, operator, ...values], ...]. The RESTlet adds them to the
 *               criteria of the saved search with AND. For GET, send a JSON string.
 *   listValues  How to return list and record fields:
 *                 'text' (default) returns the display text, as on the results page.
 *                 'id' returns the internal ID.
 *                 'both' returns { value, text }.
 *
 * Response: { columns, results, pageIndex, pageCount, total }
 *   columns  The column headings of the saved search, in column order.
 *   results  One object for each result row. The keys are the column headings, in column order.
 *            A heading that occurs again gets a number, for example "Color (2)".
 */
define(['N/search', 'N/error', 'N/runtime'], (search, error, runtime) => {
	const MAX_PAGE_SIZE = 1000;
	const LIST_VALUE_MODES = ['text', 'id', 'both'];
	const FORMULA_HEADINGS = {
		formulacurrency: 'Formula (Currency)',
		formuladate: 'Formula (Date)',
		formuladatetime: 'Formula (Date/Time)',
		formulahtml: 'Formula (HTML)',
		formulanumeric: 'Formula (Numeric)',
		formulapercent: 'Formula (Percent)',
		formulatext: 'Formula (Text)',
	};

	/** The heading of a column. A column without a label gets a heading made from its field. */
	const headingOf = (column) => {
		const label = typeof column.label === 'string' ? column.label.trim() : '';
		if (label) return label;
		const field = FORMULA_HEADINGS[column.name] || column.name;
		const joined = column.join ? `${column.join} : ${field}` : field;
		return column.summary ? `${joined} (${column.summary})` : joined;
	};

	/** One unique key for each column, in column order. */
	const columnKeys = (columns) => {
		const used = new Set();
		return columns.map((column) => {
			const heading = headingOf(column);
			let key = heading;
			for (let n = 2; used.has(key); n += 1) key = `${heading} (${n})`;
			used.add(key);
			return key;
		});
	};

	const textOf = (result, column) => {
		try {
			return result.getText(column);
		} catch (e) {
			// Only list and record fields have display text.
			return null;
		}
	};

	const cellOf = (result, column, listValues) => {
		const value = result.getValue(column);
		const text = textOf(result, column);
		if (text === null || text === undefined || text === '' || listValues === 'id') return value;
		return listValues === 'both' ? { value, text } : text;
	};

	const toTerm = (filter, index) => {
		if (
			!Array.isArray(filter) ||
			filter.length < 2 ||
			typeof filter[0] !== 'string' ||
			typeof filter[1] !== 'string'
		) {
			throw error.create({
				name: 'FXR_INVALID_FILTER',
				message: `filters[${index}] must be [fieldName, operator, ...values]. Received: ${JSON.stringify(filter)}`,
			});
		}
		return filter;
	};

	// An expression with one term becomes the term. A longer expression stays one group.
	const asGroup = (expression) => (expression.length === 1 ? expression[0] : expression);

	/**
	 * Adds the extra terms with AND as one group. The criteria of the saved search also stay one
	 * group, so OR and NOT in the criteria keep their meaning.
	 */
	const addFilters = (savedSearch, filters) => {
		const extra = filters
			.map(toTerm)
			.reduce((expression, term, i) => (i === 0 ? [term] : expression.concat(['AND', term])), []);
		const existing = savedSearch.filterExpression || [];
		savedSearch.filterExpression =
			existing.length > 0 ? [asGroup(existing), 'AND', asGroup(extra)] : extra;
	};

	const loadSearch = (searchId) => {
		try {
			return search.load({ id: searchId });
		} catch (e) {
			const user = runtime.getCurrentUser();
			throw error.create({
				name: 'FXR_SAVED_SEARCH_NOT_LOADED',
				message:
					`The role ${user.roleId} cannot load saved search "${searchId}". ` +
					'Check the search ID. Then make the search Public, or add this role to the audience of the search. ' +
					`NetSuite error: ${e.name}: ${e.message}`,
			});
		}
	};

	const run = (request) => {
		const searchId = String((request && request.searchId) || '').trim();
		if (!searchId) {
			throw error.create({
				name: 'FXR_MISSING_SEARCH_ID',
				message: 'The request has no searchId.',
			});
		}
		const pageSize = Math.min(
			Math.max(Math.floor(Number(request.pageSize)) || MAX_PAGE_SIZE, 5),
			MAX_PAGE_SIZE,
		);
		const pageIndex = Math.max(Math.floor(Number(request.pageIndex)) || 0, 0);
		const listValues = LIST_VALUE_MODES.includes(request.listValues) ? request.listValues : 'text';
		const filters = Array.isArray(request.filters) ? request.filters : [];

		const savedSearch = loadSearch(searchId);
		if (filters.length > 0) addFilters(savedSearch, filters);
		const columns = columnKeys(savedSearch.columns);

		const paged = savedSearch.runPaged({ pageSize });
		const pageCount = paged.pageRanges.length;
		const rows = pageIndex < pageCount ? paged.fetch({ index: pageIndex }).data : [];
		const results = rows.map((result) => {
			const row = {};
			result.columns.forEach((column, i) => {
				row[columns[i] || headingOf(column)] = cellOf(result, column, listValues);
			});
			return row;
		});

		return { columns, results, pageIndex, pageCount, total: paged.count };
	};

	return {
		post: (body) => run(body),
		get: (params) =>
			run({
				searchId: params.searchId,
				pageSize: params.pageSize,
				pageIndex: params.pageIndex,
				listValues: params.listValues,
				filters: params.filters ? JSON.parse(params.filters) : [],
			}),
	};
});
