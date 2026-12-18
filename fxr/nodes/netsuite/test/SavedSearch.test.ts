import type { IDataObject, INode } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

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

/** A Token-Based Auth node context whose HTTP calls are recorded and answered from `responses` in order. */
function mockContext(responses: IDataObject[], credentialOverrides: IDataObject = {}) {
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

describe('runSavedSearch through REST web services (no extra filters)', () => {
	it('pages GET .../savedsearch/{id}/result to the end without needing a RESTlet', async () => {
		const { context, calls } = mockContext([
			page(0, rows(0, 1000), true),
			page(1000, rows(1000, 500), false),
		]);

		const result = await runSavedSearch.call(context, ' customsearch_open_orders ');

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

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', { maxItems: 50 });

		expect(result).toHaveLength(50);
		expect(calls.map((c) => c.url)).toEqual([`${REST_URL}?limit=50&offset=0`]);
	});

	it('requests full pages when maxItems spans pages, then trims to maxItems', async () => {
		const { context, calls } = mockContext([
			page(0, rows(0, 1000), true, 5000),
			page(1000, rows(1000, 1000), true, 5000),
		]);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', {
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

		const run = runSavedSearch.call(context, 'customsearch_open_orders');

		await expect(run).rejects.toThrow(NodeOperationError);
		await expect(run).rejects.toThrow(/returned offset 0 .* requested offset 1000/);
	});

	it('stops on an empty page even when hasMore is set', async () => {
		const { context, calls } = mockContext([page(0, [], true)]);

		await expect(runSavedSearch.call(context, 'customsearch_open_orders')).resolves.toEqual([]);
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

describe('runSavedSearch through the RESTlet (extra filters)', () => {
	const filters = [['status', 'anyof', 'SalesOrd:B']] as unknown as IDataObject[];

	it('posts to the configured RESTlet and pages by pageIndex', async () => {
		const { context, calls } = mockContext(
			[
				{ results: [{ id: '1' }], pageIndex: 0, pageCount: 2, total: 2 },
				{ results: [{ id: '2' }], pageIndex: 1, pageCount: 2, total: 2 },
			],
			{
				restletScriptId: 'customscript_fxr_rl_saved_search',
				restletDeployId: 'customdeploy_fxr_rl_saved_search',
			},
		);

		const result = await runSavedSearch.call(context, 'customsearch_open_orders', { filters });

		expect(result).toEqual([{ id: '1' }, { id: '2' }]);
		expect(calls).toHaveLength(2);
		expect(calls[0].method).toBe('POST');
		expect(calls[0].url).toBe(
			'https://1234567.restlets.api.netsuite.com/app/site/hosting/restlet.nl?script=customscript_fxr_rl_saved_search&deploy=customdeploy_fxr_rl_saved_search',
		);
		expect(calls[0].body).toEqual({
			searchId: 'customsearch_open_orders',
			pageSize: 1000,
			pageIndex: 0,
			filters,
		});
		expect(calls[1].body?.pageIndex).toBe(1);
	});

	it('explains that Additional Filters need the RESTlet when the credential has none', async () => {
		const { context, calls } = mockContext([]);

		const run = runSavedSearch.call(context, 'customsearch_open_orders', { filters });

		await expect(run).rejects.toThrow(NodeOperationError);
		await expect(run).rejects.toThrow(/Additional Filters need the FXR RESTlet/);
		expect(calls).toHaveLength(0);
	});
});
