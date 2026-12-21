/**
 * Tests for suitescript/savedSearchRestlet.js. The RESTlet runs in NetSuite, so these tests give
 * its define() factory mocks of N/search, N/error and N/runtime.
 */

interface MockColumn {
	name: string;
	label?: string | null;
	join?: string;
	summary?: string;
}

interface Cell {
	value: unknown;
	text?: string | null;
}

interface RestletResponse {
	columns: string[];
	results: Array<Record<string, unknown>>;
	pageIndex: number;
	pageCount: number;
	total: number;
}

interface Restlet {
	post: (body: unknown) => RestletResponse;
	get: (params: Record<string, string>) => RestletResponse;
}

type Factory = (search: unknown, error: unknown, runtime: unknown) => Restlet;

let factory: Factory;

beforeAll(() => {
	(globalThis as unknown as { define: (deps: string[], f: Factory) => void }).define = (
		_deps,
		f,
	) => {
		factory = f;
	};
	jest.requireActual('../suitescript/savedSearchRestlet.js');
});

class MockResult {
	constructor(
		readonly columns: MockColumn[],
		private readonly cells: Cell[],
	) {}

	getValue(column: MockColumn) {
		return this.cells[this.columns.indexOf(column)].value;
	}

	getText(column: MockColumn) {
		const text = this.cells[this.columns.indexOf(column)].text;
		return text === undefined ? null : text;
	}
}

/** A RESTlet whose saved search has these columns and rows. */
function restlet(
	columns: MockColumn[],
	rows: Cell[][],
	options: { filterExpression?: unknown[]; loadError?: Error } = {},
) {
	const savedSearch = {
		columns,
		filterExpression: options.filterExpression ?? [],
		runPaged: jest.fn(({ pageSize }: { pageSize: number }) => {
			const pages: Cell[][][] = [];
			for (let i = 0; i < rows.length; i += pageSize) pages.push(rows.slice(i, i + pageSize));
			return {
				count: rows.length,
				pageRanges: pages.map((_, index) => ({ index })),
				fetch: ({ index }: { index: number }) => ({
					data: pages[index].map((cells) => new MockResult(columns, cells)),
				}),
			};
		}),
	};
	const search = {
		load: jest.fn(() => {
			if (options.loadError) throw options.loadError;
			return savedSearch;
		}),
	};
	const error = {
		create: ({ name, message }: { name: string; message: string }) =>
			Object.assign(new Error(message), { name }),
	};
	const runtime = { getCurrentUser: () => ({ roleId: 'customrole_fxr_integration', role: 1099 }) };
	return { api: factory(search, error, runtime), savedSearch, search };
}

const itemColumns = (): MockColumn[] => [
	{ name: 'internalid', label: 'Internal ID' },
	{ name: 'displayname', label: 'Display Name' },
	{ name: 'currency', join: 'pricing', label: 'Currency' },
	{ name: 'formulacurrency', label: 'Retail Price' },
	{ name: 'matrix', label: 'Matrix Item' },
	{ name: 'custitem_retail_shpf_prod_visiblity', label: 'Shopify Product Visibility Retail' },
];

const itemRow = (): Cell[] => [
	{ value: '296376' },
	{ value: '263397-0570-36' },
	{ value: '1', text: 'CAN' },
	{ value: '219.99' },
	{ value: false },
	{ value: '1,2', text: 'Online store,Point of sale' },
];

describe('savedSearchRestlet rows', () => {
	it('keys each row by column heading, in the column order of the saved search', () => {
		const { api } = restlet(itemColumns(), [itemRow()]);

		const response = api.post({ searchId: 'customsearch10788' });

		const headings = [
			'Internal ID',
			'Display Name',
			'Currency',
			'Retail Price',
			'Matrix Item',
			'Shopify Product Visibility Retail',
		];
		expect(response.columns).toEqual(headings);
		expect(Object.keys(response.results[0])).toEqual(headings);
		expect(response.results[0]).toEqual({
			'Internal ID': '296376',
			'Display Name': '263397-0570-36',
			Currency: 'CAN',
			'Retail Price': '219.99',
			'Matrix Item': false,
			'Shopify Product Visibility Retail': 'Online store,Point of sale',
		});
		expect(response).toMatchObject({ pageIndex: 0, pageCount: 1, total: 1 });
	});

	it('returns list values as internal IDs or as both when asked', () => {
		const { api } = restlet(itemColumns(), [itemRow()]);

		const ids = api.post({ searchId: 'customsearch10788', listValues: 'id' }).results[0];
		const both = api.post({ searchId: 'customsearch10788', listValues: 'both' }).results[0];
		const unknown = api.post({ searchId: 'customsearch10788', listValues: 'other' }).results[0];

		expect(ids.Currency).toBe('1');
		expect(ids['Shopify Product Visibility Retail']).toBe('1,2');
		expect(both.Currency).toEqual({ value: '1', text: 'CAN' });
		expect(both['Display Name']).toBe('263397-0570-36');
		expect(unknown.Currency).toBe('CAN');
	});

	it('numbers a heading that occurs again', () => {
		const columns: MockColumn[] = [
			{ name: 'custitem_child_color', label: 'Child Color Label' },
			{ name: 'custitem_child_color', join: 'parent', label: 'Child Color Label' },
			{ name: 'formulatext', label: 'Child Color Label' },
		];
		const { api } = restlet(columns, [[{ value: 'Grey' }, { value: 'Grey' }, { value: 'Grey' }]]);

		const response = api.post({ searchId: 'customsearch10788' });

		expect(response.columns).toEqual([
			'Child Color Label',
			'Child Color Label (2)',
			'Child Color Label (3)',
		]);
		expect(Object.keys(response.results[0])).toEqual(response.columns);
	});

	it('names columns that have no label', () => {
		const columns: MockColumn[] = [
			{ name: 'formulatext', label: null },
			{ name: 'formulatext', label: '' },
			{ name: 'email', join: 'customer' },
			{ name: 'amount', summary: 'SUM' },
		];
		const { api } = restlet(columns, []);

		expect(api.post({ searchId: '42' }).columns).toEqual([
			'Formula (Text)',
			'Formula (Text) (2)',
			'customer : email',
			'amount (SUM)',
		]);
	});
});

describe('savedSearchRestlet paging', () => {
	const rows = Array.from({ length: 7 }, (_, i): Cell[] => [{ value: String(i) }]);
	const columns = (): MockColumn[] => [{ name: 'internalid', label: 'Internal ID' }];

	it('returns the requested page and the totals', () => {
		const { api, savedSearch } = restlet(columns(), rows);

		const response = api.post({ searchId: 'customsearch10788', pageSize: 5, pageIndex: 1 });

		expect(savedSearch.runPaged).toHaveBeenCalledWith({ pageSize: 5 });
		expect(response.results).toEqual([{ 'Internal ID': '5' }, { 'Internal ID': '6' }]);
		expect(response).toMatchObject({ pageIndex: 1, pageCount: 2, total: 7 });
	});

	it('returns no rows past the last page, and keeps the page size between 5 and 1000', () => {
		const { api, savedSearch } = restlet(columns(), rows);

		expect(api.post({ searchId: 'customsearch10788', pageIndex: 9 }).results).toEqual([]);
		api.post({ searchId: 'customsearch10788', pageSize: 5000 });
		api.post({ searchId: 'customsearch10788', pageSize: 1 });

		expect(savedSearch.runPaged.mock.calls.map(([options]) => options.pageSize)).toEqual([
			1000, 1000, 5,
		]);
	});

	it('reads GET parameters, with filters as a JSON string', () => {
		const { api, savedSearch } = restlet(columns(), rows);

		const response = api.get({
			searchId: 'customsearch10788',
			pageSize: '5',
			pageIndex: '0',
			listValues: 'id',
			filters: '[["isinactive", "is", "F"]]',
		});

		expect(response.results).toHaveLength(5);
		expect(savedSearch.filterExpression).toEqual([['isinactive', 'is', 'F']]);
	});
});

describe('savedSearchRestlet filters', () => {
	const columns = (): MockColumn[] => [{ name: 'internalid', label: 'Internal ID' }];

	it('adds filters with AND and keeps the OR criteria of the saved search in one group', () => {
		const criteria = [['status', 'anyof', 'SalesOrd:B'], 'OR', ['status', 'anyof', 'SalesOrd:D']];
		const { api, savedSearch } = restlet(columns(), [], { filterExpression: criteria });

		api.post({
			searchId: 'customsearch10788',
			filters: [
				['trandate', 'onorafter', 'today'],
				['location', 'anyof', '1', '2'],
			],
		});

		expect(savedSearch.filterExpression).toEqual([
			criteria,
			'AND',
			[['trandate', 'onorafter', 'today'], 'AND', ['location', 'anyof', '1', '2']],
		]);
	});

	it('joins a single criterion and a single filter without extra nesting', () => {
		const { api, savedSearch } = restlet(columns(), [], {
			filterExpression: [['type', 'anyof', 'InvtPart']],
		});

		api.post({ searchId: 'customsearch10788', filters: [['isinactive', 'is', 'F']] });

		expect(savedSearch.filterExpression).toEqual([
			['type', 'anyof', 'InvtPart'],
			'AND',
			['isinactive', 'is', 'F'],
		]);
	});

	it('leaves the criteria alone when there are no filters', () => {
		const criteria = [['type', 'anyof', 'InvtPart']];
		const { api, savedSearch } = restlet(columns(), [], { filterExpression: criteria });

		api.post({ searchId: 'customsearch10788', filters: [] });

		expect(savedSearch.filterExpression).toBe(criteria);
	});

	it('rejects a filter that is not [fieldName, operator, ...values]', () => {
		const { api } = restlet(columns(), []);

		expect(() => api.post({ searchId: 'customsearch10788', filters: [['isinactive']] })).toThrow(
			/filters\[0\] must be \[fieldName, operator, \.\.\.values\]/,
		);
	});
});

describe('savedSearchRestlet errors', () => {
	it('requires a search ID', () => {
		const { api, search } = restlet([], []);

		expect(() => api.post({ searchId: '  ' })).toThrow('The request has no searchId.');
		expect(() => api.post(undefined)).toThrow('The request has no searchId.');
		expect(search.load).not.toHaveBeenCalled();
	});

	it('names the role and the fix when the search cannot be loaded', () => {
		const loadError = Object.assign(new Error('That search or mass update does not exist.'), {
			name: 'INVALID_SEARCH',
		});
		const { api } = restlet([], [], { loadError });

		let thrown: Error | undefined;
		try {
			api.post({ searchId: 'customsearch_private' });
		} catch (e) {
			thrown = e as Error;
		}

		expect(thrown?.name).toBe('FXR_SAVED_SEARCH_NOT_LOADED');
		expect(thrown?.message).toContain(
			'The role customrole_fxr_integration cannot load saved search "customsearch_private".',
		);
		expect(thrown?.message).toContain('make the search Public, or add this role to the audience');
		expect(thrown?.message).toContain(
			'NetSuite error: INVALID_SEARCH: That search or mass update does not exist.',
		);
	});
});
