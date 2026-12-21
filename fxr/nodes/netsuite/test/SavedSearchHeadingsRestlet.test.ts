/**
 * Tests for suitescript/savedSearchHeadingsRestlet.js. The RESTlet runs in NetSuite, so these tests
 * give its define() factory mocks of N/search, N/error and N/runtime.
 */

interface MockColumn {
	name: string;
	label?: string | null;
	join?: string;
	summary?: string;
}

interface HeadingsRestlet {
	post: (body: unknown) => { headings: string[] };
	get: (params: Record<string, string>) => { headings: string[] };
}

type Factory = (search: unknown, error: unknown, runtime: unknown) => HeadingsRestlet;

let factory: Factory;

beforeAll(() => {
	(globalThis as unknown as { define: (deps: string[], f: Factory) => void }).define = (
		_deps,
		f,
	) => {
		factory = f;
	};
	jest.requireActual('../suitescript/savedSearchHeadingsRestlet.js');
});

/** A RESTlet whose saved search has these columns. */
function restlet(columns: MockColumn[], options: { loadError?: Error } = {}) {
	const savedSearch = {
		columns,
		run: jest.fn(),
		runPaged: jest.fn(),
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

describe('savedSearchHeadingsRestlet', () => {
	it('returns only the column headings, in column order, and never runs the search', () => {
		const { api, savedSearch, search } = restlet([
			{ name: 'internalid', label: 'Internal ID' },
			{ name: 'formulacurrency', label: 'Retail Price' },
			{ name: 'custitem_child_color', label: 'Child Color Label' },
			{ name: 'formulatext', label: 'Child Color Label' },
		]);

		const response = api.post({ searchId: 'customsearch10788' });

		expect(response).toEqual({
			headings: ['Internal ID', 'Retail Price', 'Child Color Label', 'Child Color Label'],
		});
		expect(Object.keys(response)).toEqual(['headings']);
		expect(search.load).toHaveBeenCalledWith({ id: 'customsearch10788' });
		expect(savedSearch.run).not.toHaveBeenCalled();
		expect(savedSearch.runPaged).not.toHaveBeenCalled();
	});

	it('names columns that have no label', () => {
		const { api } = restlet([
			{ name: 'formulatext', label: null },
			{ name: 'formulanumeric', label: '  ' },
			{ name: 'email', join: 'customer' },
			{ name: 'amount', summary: 'SUM' },
		]);

		expect(api.post({ searchId: '42' }).headings).toEqual([
			'Formula (Text)',
			'Formula (Numeric)',
			'customer : email',
			'amount (SUM)',
		]);
	});

	it('reads the search ID from GET parameters and ignores other parameters', () => {
		const { api, savedSearch, search } = restlet([{ name: 'internalid', label: 'Internal ID' }]);

		const response = api.get({ searchId: 'customsearch10788', pageIndex: '3', filters: '[]' });

		expect(response).toEqual({ headings: ['Internal ID'] });
		expect(search.load).toHaveBeenCalledWith({ id: 'customsearch10788' });
		expect(savedSearch.runPaged).not.toHaveBeenCalled();
	});

	it('requires a search ID', () => {
		const { api, search } = restlet([]);

		expect(() => api.post({ searchId: '  ' })).toThrow('The request has no searchId.');
		expect(() => api.post(undefined)).toThrow('The request has no searchId.');
		expect(search.load).not.toHaveBeenCalled();
	});

	it('names the role and the fix when the search cannot be loaded', () => {
		const loadError = Object.assign(new Error('That search or mass update does not exist.'), {
			name: 'INVALID_SEARCH',
		});
		const { api } = restlet([], { loadError });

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
