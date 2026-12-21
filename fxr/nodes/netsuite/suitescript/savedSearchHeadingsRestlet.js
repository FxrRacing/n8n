/**
 * @NApiVersion 2.1
 * @NScriptType Restlet
 *
 * FXR saved search headings RESTlet for the n8n NetSuite node.
 *
 * This RESTlet returns only the column headings of a saved search, in column order. It reads the
 * definition of the search. It does not run the search, and it returns no values. The node gets
 * the values through REST web services.
 *
 * Deploy: Customization > Scripting > Scripts > New. Upload this file and select Create Script
 * Record (RESTlet). Deploy the script with status Released, and add the role of the integration
 * token or certificate to the audience. Then enter the script ID and the deployment ID on the
 * n8n credential.
 *
 * Request: POST body { searchId }, or GET parameter searchId. searchId is the script ID or the
 * internal ID of the saved search.
 *
 * Response: { headings: string[] }. A heading that occurs more than once stays as it is. The
 * node gives each repeat a number.
 */
define(['N/search', 'N/error', 'N/runtime'], (search, error, runtime) => {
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

	const headings = (request) => {
		const searchId = String((request && request.searchId) || '').trim();
		if (!searchId) {
			throw error.create({
				name: 'FXR_MISSING_SEARCH_ID',
				message: 'The request has no searchId.',
			});
		}
		return { headings: loadSearch(searchId).columns.map(headingOf) };
	};

	return {
		post: (body) => headings(body),
		get: (params) => headings({ searchId: params.searchId }),
	};
});
