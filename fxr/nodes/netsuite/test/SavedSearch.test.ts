import type { IDataObject, INode } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import {
	runSavedSearch,
	savedSearchResultPath,
	type NetSuiteContext,
} from '../nodes/NetSuite/GenericFunctions';

const node: INode = {
	id: 'node-1',
	name: 'NetSuite',
	type: 'n8n-nodes-fxr-netsuite.netSuite',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

interface RecordedCall {
	method: string;
	url: string;
	body?: IDataObject;
	headers: Record<string, string>;
}

/**
 * A Token-Based Auth node context whose HTTP calls are recorded and answered from `responses` in
 * order. An Error in `responses` is thrown, like a failed request.
 */
function mockContext(responses: Array<IDataObject | Error>, credentialOverrides: IDataObject = {}) {
	const calls: RecordedCall[] = [];
	const queue = [...responses];
	const context = {
		getNode: () => node,
		getNodeParameter: (name: string) => {
			if (name === 'authentication') return 'tokenBased';
			throw new Error(`Unexpected parameter ${name}`);
		},
		getCredentials: async () => ({
			accountId: '1234567',
			consumerKey: 'ck',
			consumerSecret: 'cs',
			tokenId: 'tid',
			tokenSecret: 'ts',
			...credentialOverrides,
		}),
		helpers: {
			httpRequest: async (options: RecordedCall) => {
				calls.push({
					method: options.method,
					url: options.url,
					body: options.body,
					headers: options.headers,
				});
				const next = queue.shift();
				if (!next) throw new Error('No more mocked responses');
				if (next instanceof Error) throw next;
				return next;
			},
		},
	};
	return { context: context as unknown as NetSuiteContext, calls };
}

/** `count` saved search rows with sequential internal IDs starting at `from`. */
const rows = (from: number, count: number): IDataObject[] =>
	Array.from({ length: count }, (_, i) => ({ internalid: String(from + i), links: [] }));

const page = (offset: number, items: IDataObject[], hasMore: boolean, totalResults = 1500) => ({
	links: [],
	count: items.length,
	hasMore,
	items,
	offset,
	totalResults,
});

const REST_URL =
	'https://1234567.suitetalk.api.netsuite.com/services/rest/query/v1/savedsearch/customsearch_open_orders/result';

describe('runSavedSearch with field IDs (REST web services)', () => {
	const fieldIds = { keys: 'fieldIds' } as const;

	it('pages GET .../savedsearch/{id}/result to the end without needing a RESTlet', async () => {
		const { context, calls } = mockContext([
			page(0, rows(0, 1000), true),
			page(1000, rows(1000, 500), false),
		]);

		const result = await runSavedSearch.call(context, ' customsearch_open_orders ', fieldIds);

		expect(result).toHaveLength(1500);
		expect(result[0].internalid).toBe('0');
		expect(result[1499].internalid).toBe('1499');
		expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
			`GET ${REST_URL}?limit=1000&offset=0`,
			`GET ${REST_URL}?limit=1000&offset=1000`,
		]);
		expect(calls[0].body).toBeUndefined();
		expect(calls[0].headers.Authorization.startsWith('OAuth realm="1234567", ')).toBe(true);
	});

	it('asks for just maxItems when they fit on one page', async () => {
		const { context, calls } = mockContext([page(0, rows(0, 50), true)]);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', {
			...fieldIds,
			maxItems: 50,
		});

		expect(result).toHaveLength(50);
		expect(calls.map((c) => c.url)).toEqual([`${REST_URL}?limit=50&offset=0`]);
	});

	it('requests full pages when maxItems spans pages, then trims to maxItems', async () => {
		const { context, calls } = mockContext([
			page(0, rows(0, 1000), true, 5000),
			page(1000, rows(1000, 1000), true, 5000),
		]);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', {
			...fieldIds,
			maxItems: 1500,
		});

		expect(result).toHaveLength(1500);
		expect(result[1499].internalid).toBe('1499');
		expect(calls.map((c) => c.url)).toEqual([
			`${REST_URL}?limit=1000&offset=0`,
			`${REST_URL}?limit=1000&offset=1000`,
		]);
	});

	it('stops with an error if NetSuite answers with a different offset than requested', async () => {
		const { context } = mockContext([page(0, rows(0, 1000), true), page(0, rows(0, 1000), true)]);

		const run = runSavedSearch.call(context, 'customsearch_open_orders', fieldIds);

		await expect(run).rejects.toThrow(NodeOperationError);
		await expect(run).rejects.toThrow(/returned offset 0 .* requested offset 1000/);
	});

	it('stops on an empty page even when hasMore is set', async () => {
		const { context, calls } = mockContext([page(0, [], true)]);

		await expect(
			runSavedSearch.call(context, 'customsearch_open_orders', fieldIds),
		).resolves.toEqual([]);
		expect(calls).toHaveLength(1);
	});

	it('percent-encodes the search ID in the path', () => {
		expect(savedSearchResultPath('customsearch_a b/c')).toBe(
			'/services/rest/query/v1/savedsearch/customsearch_a%20b%2Fc/result',
		);
		expect(savedSearchResultPath('1234')).toBe('/services/rest/query/v1/savedsearch/1234/result');
	});

	it('rejects a blank search ID before calling NetSuite', async () => {
		const { context, calls } = mockContext([]);

		await expect(runSavedSearch.call(context, '   ')).rejects.toThrow('Search ID is required');
		expect(calls).toHaveLength(0);
	});
});

describe('runSavedSearch with Start Offset (chunks)', () => {
	const fieldIds = { keys: 'fieldIds' } as const;

	it('starts at the offset and requests full pages from there', async () => {
		const { context, calls } = mockContext([
			page(100000, rows(100000, 1000), true, 3000000),
			page(101000, rows(101000, 1000), true, 3000000),
		]);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', {
			...fieldIds,
			startOffset: 100000,
			maxItems: 1500,
		});

		expect(result).toHaveLength(1500);
		expect(result[0].internalid).toBe('100000');
		expect(result[1499].internalid).toBe('101499');
		expect(calls.map((c) => c.url)).toEqual([
			`${REST_URL}?limit=1000&offset=100000`,
			`${REST_URL}?limit=1000&offset=101000`,
		]);
	});

	it('asks for exactly Limit rows when Limit divides Start Offset', async () => {
		const { context, calls } = mockContext([page(100000, rows(100000, 500), true, 3000000)]);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', {
			...fieldIds,
			startOffset: 100000,
			maxItems: 500,
		});

		expect(result).toHaveLength(500);
		expect(calls.map((c) => c.url)).toEqual([`${REST_URL}?limit=500&offset=100000`]);
	});

	it('keeps every offset divisible by the limit, as NetSuite requires', async () => {
		const { context, calls } = mockContext([page(1000, rows(1000, 1000), true, 5000)]);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', {
			...fieldIds,
			startOffset: 1000,
			maxItems: 300,
		});

		expect(result.map((r) => r.internalid)).toEqual(rows(1000, 300).map((r) => r.internalid));
		expect(calls.map((c) => c.url)).toEqual([`${REST_URL}?limit=1000&offset=1000`]);
	});

	it('starts inside a page: requests the page boundary and skips the rows before the offset', async () => {
		const { context, calls } = mockContext([
			page(2000, rows(2000, 1000), true, 5000),
			page(3000, rows(3000, 1000), true, 5000),
		]);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', {
			...fieldIds,
			startOffset: 2500,
			maxItems: 600,
		});

		expect(result).toHaveLength(600);
		expect(result[0].internalid).toBe('2500');
		expect(result[599].internalid).toBe('3099');
		expect(calls.map((c) => c.url)).toEqual([
			`${REST_URL}?limit=1000&offset=2000`,
			`${REST_URL}?limit=1000&offset=3000`,
		]);
	});

	it('reads from the offset to the last page when Return All is on', async () => {
		const { context, calls } = mockContext([
			page(3000, rows(3000, 1000), true, 4200),
			page(4000, rows(4000, 200), false, 4200),
		]);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', {
			...fieldIds,
			startOffset: 3000,
		});

		expect(result).toHaveLength(1200);
		expect(result[1199].internalid).toBe('4199');
		expect(calls.map((c) => c.url)).toEqual([
			`${REST_URL}?limit=1000&offset=3000`,
			`${REST_URL}?limit=1000&offset=4000`,
		]);
	});

	it('returns no rows when the offset is past the last row', async () => {
		const { context } = mockContext([page(5000, [], false, 4200)]);

		await expect(
			runSavedSearch.call(context, 'customsearch_open_orders', { ...fieldIds, startOffset: 5000 }),
		).resolves.toEqual([]);
	});

	it('passes on the error that NetSuite returns for an offset it does not accept', async () => {
		const { context } = mockContext([
			Object.assign(new Error('Request failed with status code 400'), {
				httpCode: '400',
				description: 'Invalid offset value.',
			}),
		]);

		const run = runSavedSearch.call(context, 'customsearch_open_orders', {
			...fieldIds,
			startOffset: 100000,
			maxItems: 1000,
		});

		await expect(run).rejects.toThrow(NodeApiError);
	});
});

describe('runSavedSearch with Saved Search Headings (default)', () => {
	const restlet = {
		restletScriptId: 'customscript_fxr_rl_saved_search_headings',
		restletDeployId: 'customdeploy_fxr_rl_saved_search_headings',
	};
	const RESTLET_URL =
		'https://1234567.restlets.api.netsuite.com/app/site/hosting/restlet.nl?script=customscript_fxr_rl_saved_search_headings&deploy=customdeploy_fxr_rl_saved_search_headings';
	const ITEMS_URL =
		'https://1234567.suitetalk.api.netsuite.com/services/rest/query/v1/savedsearch/customsearch10788/result';
	const HEADINGS = ['Internal ID', 'Display Name', 'Currency', 'Vendor'];
	const restRow = (id = '296376'): IDataObject => ({
		links: [],
		'displayname[1]': `263397-${id}`,
		'formulatext[3]': 'FXR',
		'internalid[0]': { links: [], id, refName: id },
		'pricing.currency[2]': { links: [], id: '1', refName: 'CAN' },
	});

	it('gets the headings from the RESTlet and all values from REST web services', async () => {
		const { context, calls } = mockContext(
			[{ headings: HEADINGS }, page(0, [restRow()], false, 1)],
			restlet,
		);

		const result = await runSavedSearch.call(context, 'customsearch10788');

		expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
			`POST ${RESTLET_URL}`,
			`GET ${ITEMS_URL}?limit=1000&offset=0`,
		]);
		expect(result).toEqual([
			{
				'Internal ID': '296376',
				'Display Name': '263397-296376',
				Currency: 'CAN',
				Vendor: 'FXR',
			},
		]);
		expect(Object.keys(result[0])).toEqual(HEADINGS);
	});

	it('sends only the search ID to the RESTlet, also with Start Offset and List Values', async () => {
		const { context, calls } = mockContext(
			[{ headings: HEADINGS }, page(50000, [restRow()], false, 50001)],
			restlet,
		);

		await runSavedSearch.call(context, 'customsearch10788', {
			startOffset: 50000,
			maxItems: 1000,
			listValues: 'both',
		});

		expect(calls[0].body).toEqual({ searchId: 'customsearch10788' });
		expect(calls[1].url).toBe(`${ITEMS_URL}?limit=1000&offset=50000`);
		expect(calls[1].body).toBeUndefined();
	});

	it('calls the RESTlet once for each run, also when the run reads many pages', async () => {
		const { context, calls } = mockContext(
			[
				{ headings: HEADINGS },
				page(
					0,
					Array.from({ length: 1000 }, (_, i) => restRow(String(i))),
					true,
					1500,
				),
				page(
					1000,
					Array.from({ length: 500 }, (_, i) => restRow(String(1000 + i))),
					false,
					1500,
				),
			],
			restlet,
		);

		const result = await runSavedSearch.call(context, 'customsearch10788');

		expect(result).toHaveLength(1500);
		expect(result[1499]['Internal ID']).toBe('1499');
		expect(calls.map((c) => c.method)).toEqual(['POST', 'GET', 'GET']);
	});

	it('gives null to a column that has no values in the rows of the run', async () => {
		const { context } = mockContext(
			[{ headings: [...HEADINGS, 'Shopify Tags'] }, page(0, [restRow()], false, 1)],
			restlet,
		);

		const [row] = await runSavedSearch.call(context, 'customsearch10788');

		expect(Object.keys(row)).toEqual([...HEADINGS, 'Shopify Tags']);
		expect(row['Shopify Tags']).toBeNull();
	});

	it('numbers a heading that occurs again', async () => {
		const { context } = mockContext(
			[
				{ headings: ['Internal ID', 'Child Color Label', 'Currency', 'Child Color Label'] },
				page(0, [restRow()], false, 1),
			],
			restlet,
		);

		const [row] = await runSavedSearch.call(context, 'customsearch10788');

		expect(row).toEqual({
			'Internal ID': '296376',
			'Child Color Label': '263397-296376',
			Currency: 'CAN',
			'Child Color Label (2)': 'FXR',
		});
	});

	it('stops when NetSuite returns a column that has no heading', async () => {
		const { context } = mockContext(
			[{ headings: ['Internal ID', 'Display Name', 'Currency'] }, page(0, [restRow()], false, 1)],
			restlet,
		);

		const run = runSavedSearch.call(context, 'customsearch10788');

		await expect(run).rejects.toThrow(NodeOperationError);
		await expect(run).rejects.toThrow(
			'NetSuite returned a value for column 4, but the headings RESTlet returned 3 headings.',
		);
	});

	it('explains the setup before it calls NetSuite when the credential has no RESTlet', async () => {
		const { context, calls } = mockContext([]);

		const run = runSavedSearch.call(context, 'customsearch10788');

		await expect(run).rejects.toThrow(NodeOperationError);
		await expect(run).rejects.toThrow(
			/Saved Search Headings needs the headings RESTlet.*savedSearchHeadingsRestlet\.js.*Headings You Enter or Field IDs/,
		);
		expect(calls).toHaveLength(0);
	});

	it('stops before it reads the rows when the RESTlet returns no headings', async () => {
		const { context, calls } = mockContext([{ columns: [], results: [] }], restlet);

		const run = runSavedSearch.call(context, 'customsearch10788');

		await expect(run).rejects.toThrow(/did not return a list of headings/);
		expect(calls).toHaveLength(1);
	});

	it('passes on a RESTlet error, for example a search that the role cannot load', async () => {
		const { context, calls } = mockContext(
			[
				Object.assign(new Error('Request failed with status code 400'), {
					httpCode: '400',
					description: 'FXR_SAVED_SEARCH_NOT_LOADED',
				}),
			],
			restlet,
		);

		await expect(runSavedSearch.call(context, 'customsearch10788')).rejects.toThrow(NodeApiError);
		expect(calls).toHaveLength(1);
	});
});

describe('runSavedSearch with Headings You Enter', () => {
	const restRow = (): IDataObject => ({
		links: [],
		'displayname[1]': '263397-0570-36',
		'formulatext[3]': 'FXR',
		'internalid[0]': { links: [], id: '296376', refName: '296376' },
		'pricing.currency[2]': { links: [], id: '1', refName: 'CAN' },
	});

	it('applies the entered headings to the REST rows, in column order, without a RESTlet', async () => {
		const { context, calls } = mockContext([page(0, [restRow()], false, 1)]);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', {
			keys: 'enteredHeadings',
			headings: ['Internal ID', 'Display Name', 'Currency', 'Vendor'],
			listValues: 'id',
		});

		expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
			`GET ${REST_URL}?limit=1000&offset=0`,
		]);
		expect(result).toEqual([
			{ 'Internal ID': '296376', 'Display Name': '263397-0570-36', Currency: '1', Vendor: 'FXR' },
		]);
		expect(Object.keys(result[0])).toEqual(['Internal ID', 'Display Name', 'Currency', 'Vendor']);
	});

	it('reports too few headings as a node error', async () => {
		const { context } = mockContext([page(0, [restRow()], false, 1)]);

		const run = runSavedSearch.call(context, 'customsearch_open_orders', {
			keys: 'enteredHeadings',
			headings: ['Internal ID', 'Display Name'],
		});

		await expect(run).rejects.toThrow(NodeOperationError);
		await expect(run).rejects.toThrow(
			'NetSuite returned values for 4 columns, but Column Headings has 2 headings. Enter one heading for each column, in column order.',
		);
	});

	it('reports too many headings, and names the fix for empty last columns', async () => {
		const { context } = mockContext([page(0, [restRow()], false, 1)]);

		const run = runSavedSearch.call(context, 'customsearch_open_orders', {
			keys: 'enteredHeadings',
			headings: ['Internal ID', 'Display Name', 'Currency', 'Vendor', 'Shopify Tags'],
		});

		await expect(run).rejects.toThrow(
			/has 5 headings\..*If the last columns are empty in all rows of this run, set Column Names to Saved Search Headings\./,
		);
	});

	it('asks for the headings before it calls NetSuite when Column Headings is empty', async () => {
		const { context, calls } = mockContext([]);

		const run = runSavedSearch.call(context, 'customsearch_open_orders', {
			keys: 'enteredHeadings',
			headings: [],
		});

		await expect(run).rejects.toThrow(/Enter the column headings of the saved search/);
		expect(calls).toHaveLength(0);
	});
});
