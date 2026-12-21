import { createHmac, createPrivateKey, randomBytes, sign as cryptoSign, constants } from 'node:crypto';

import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

export interface NetSuiteCredentials {
	accountId: string;
	consumerKey: string;
	consumerSecret: string;
	tokenId: string;
	tokenSecret: string;
	restletScriptId?: string;
	restletDeployId?: string;
}

export interface NetSuiteOAuth2Credentials {
	accountId: string;
	clientId: string;
	certificateId: string;
	privateKey: string;
	scope: string;
	restletScriptId?: string;
	restletDeployId?: string;
}

export type NetSuiteAuthType = 'tokenBased' | 'oAuth2';

export type NetSuiteContext = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;

export type QueryParams = Record<string, string | number | boolean | undefined>;

/** Which NetSuite host family a request targets. */
export type NetSuiteDomain = 'suitetalk' | 'restlets';

/** RFC 3986 percent-encoding as required by the OAuth 1.0a spec */
export function rfc3986(value: string): string {
	return encodeURIComponent(value).replace(
		/[!'()*]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
	);
}

/** 1234567_SB1 → 1234567-sb1 */
export function normalizeAccountId(accountId: string): string {
	return accountId.trim().toLowerCase().replace(/_/g, '-');
}

/** Account-specific host: 1234567_SB1 → 1234567-sb1.suitetalk.api.netsuite.com */
export function getRestDomain(accountId: string, domain: NetSuiteDomain = 'suitetalk'): string {
	return `${normalizeAccountId(accountId)}.${domain}.api.netsuite.com`;
}

export function serializeQuery(query: QueryParams): string {
	return Object.entries(query)
		.filter(([, value]) => value !== undefined)
		.map(([key, value]) => `${rfc3986(key)}=${rfc3986(String(value))}`)
		.join('&');
}

// ---------------------------------------------------------------------------
// Token-Based Authentication (OAuth 1.0a, HMAC-SHA256)
// ---------------------------------------------------------------------------

export interface OAuth1Nonce {
	nonce: string;
	timestamp: string;
}

export function generateNonce(): OAuth1Nonce {
	return {
		nonce: randomBytes(16).toString('hex'),
		timestamp: String(Math.floor(Date.now() / 1000)),
	};
}

/**
 * Build the OAuth 1.0a Authorization header NetSuite TBA expects.
 * Signature method is HMAC-SHA256; realm is the upper-cased account ID.
 * `nonce` is injectable so the output is testable.
 */
export function buildAuthorizationHeader(
	credentials: NetSuiteCredentials,
	method: string,
	baseUrl: string,
	query: QueryParams,
	nonce: OAuth1Nonce = generateNonce(),
): string {
	const oauthParams: Record<string, string> = {
		oauth_consumer_key: credentials.consumerKey,
		oauth_nonce: nonce.nonce,
		oauth_signature_method: 'HMAC-SHA256',
		oauth_timestamp: nonce.timestamp,
		oauth_token: credentials.tokenId,
		oauth_version: '1.0',
	};

	const pairs: Array<[string, string]> = Object.entries(oauthParams).map(([key, value]) => [
		rfc3986(key),
		rfc3986(value),
	]);
	for (const [key, value] of Object.entries(query)) {
		if (value === undefined) continue;
		pairs.push([rfc3986(key), rfc3986(String(value))]);
	}
	pairs.sort(([aKey, aValue], [bKey, bValue]) => {
		if (aKey === bKey) return aValue < bValue ? -1 : aValue > bValue ? 1 : 0;
		return aKey < bKey ? -1 : 1;
	});

	const paramString = pairs.map(([key, value]) => `${key}=${value}`).join('&');
	const baseString = [method.toUpperCase(), rfc3986(baseUrl), rfc3986(paramString)].join('&');
	const signingKey = `${rfc3986(credentials.consumerSecret)}&${rfc3986(credentials.tokenSecret)}`;
	const signature = createHmac('sha256', signingKey).update(baseString).digest('base64');

	const headerParams: Record<string, string> = {
		realm: credentials.accountId.trim().toUpperCase(),
		...oauthParams,
		oauth_signature: signature,
	};

	return `OAuth ${Object.entries(headerParams)
		.map(([key, value]) => `${key}="${rfc3986(value)}"`)
		.join(', ')}`;
}

/** Build a fully signed TBA request (URL + headers) without sending it */
export function buildSignedRequest(
	credentials: NetSuiteCredentials,
	method: IHttpRequestMethods,
	path: string,
	query: QueryParams = {},
	extraHeaders: Record<string, string> = {},
	domain: NetSuiteDomain = 'suitetalk',
): { url: string; headers: Record<string, string> } {
	const baseUrl = `https://${getRestDomain(credentials.accountId, domain)}${path}`;
	const authorization = buildAuthorizationHeader(credentials, method, baseUrl, query);
	const queryString = serializeQuery(query);

	return {
		url: queryString ? `${baseUrl}?${queryString}` : baseUrl,
		headers: {
			Authorization: authorization,
			'Content-Type': 'application/json',
			...extraHeaders,
		},
	};
}

// ---------------------------------------------------------------------------
// OAuth 2.0 client credentials (machine-to-machine, JWT bearer assertion)
// ---------------------------------------------------------------------------

function base64url(input: Buffer | string): string {
	return Buffer.from(input).toString('base64url');
}

export function getTokenEndpoint(accountId: string): string {
	return `https://${getRestDomain(accountId)}/services/rest/auth/oauth2/v1/token`;
}

/**
 * Build the signed JWT NetSuite expects as `client_assertion`.
 * Uses PS256 (RSA-PSS) which NetSuite accepts for RSA certificates.
 * `now` is injectable for tests.
 */
export function buildClientAssertion(
	credentials: NetSuiteOAuth2Credentials,
	now: number = Math.floor(Date.now() / 1000),
): string {
	const header = { alg: 'PS256', typ: 'JWT', kid: credentials.certificateId };
	const payload = {
		iss: credentials.clientId,
		scope: credentials.scope
			.split(/[,\s]+/)
			.filter(Boolean)
			.join(' '),
		aud: getTokenEndpoint(credentials.accountId),
		iat: now,
		exp: now + 300,
	};
	const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
	const key = createPrivateKey(credentials.privateKey);
	const signature = cryptoSign('sha256', Buffer.from(signingInput), {
		key,
		padding: constants.RSA_PKCS1_PSS_PADDING,
		saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
	});
	return `${signingInput}.${base64url(signature)}`;
}

type CachedToken = { accessToken: string; expiresAt: number };
const tokenCache = new Map<string, CachedToken>();

/** Fetch (or reuse) an OAuth 2.0 access token for the given credentials. */
export async function getOAuth2AccessToken(
	this: NetSuiteContext,
	credentials: NetSuiteOAuth2Credentials,
): Promise<string> {
	const cacheKey = `${normalizeAccountId(credentials.accountId)}:${credentials.clientId}`;
	const cached = tokenCache.get(cacheKey);
	const nowMs = Date.now();
	if (cached && cached.expiresAt - 30_000 > nowMs) return cached.accessToken;

	const assertion = buildClientAssertion(credentials);
	const body = new URLSearchParams({
		grant_type: 'client_credentials',
		client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
		client_assertion: assertion,
	}).toString();

	try {
		const response = (await this.helpers.httpRequest({
			method: 'POST',
			url: getTokenEndpoint(credentials.accountId),
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body,
			json: true,
		})) as { access_token: string; expires_in: number | string };

		const expiresIn = Number(response.expires_in) || 3600;
		tokenCache.set(cacheKey, {
			accessToken: response.access_token,
			expiresAt: nowMs + expiresIn * 1000,
		});
		return response.access_token;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: 'NetSuite OAuth 2.0 token request failed',
		});
	}
}

/** Exposed for tests. */
export function clearTokenCache() {
	tokenCache.clear();
}

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

export async function getAuthType(this: NetSuiteContext, itemIndex = 0): Promise<NetSuiteAuthType> {
	try {
		return this.getNodeParameter('authentication', itemIndex) as NetSuiteAuthType;
	} catch {
		return 'tokenBased';
	}
}

/** Resolve the account-level settings (account ID, RESTlet IDs) from whichever credential is in use. */
export async function getAccountSettings(
	this: NetSuiteContext,
): Promise<{ accountId: string; restletScriptId?: string; restletDeployId?: string }> {
	const authType = await getAuthType.call(this);
	if (authType === 'oAuth2') {
		const c = (await this.getCredentials('netSuiteOAuth2Api')) as unknown as NetSuiteOAuth2Credentials;
		return { accountId: c.accountId, restletScriptId: c.restletScriptId, restletDeployId: c.restletDeployId };
	}
	const c = (await this.getCredentials('netSuiteTokenApi')) as unknown as NetSuiteCredentials;
	return { accountId: c.accountId, restletScriptId: c.restletScriptId, restletDeployId: c.restletDeployId };
}

/** Build URL + auth headers for a request using whichever credential the node is configured with. */
export async function buildAuthenticatedRequest(
	this: NetSuiteContext,
	method: IHttpRequestMethods,
	path: string,
	query: QueryParams = {},
	extraHeaders: Record<string, string> = {},
	domain: NetSuiteDomain = 'suitetalk',
): Promise<{ url: string; headers: Record<string, string> }> {
	const authType = await getAuthType.call(this);

	if (authType === 'oAuth2') {
		const credentials = (await this.getCredentials(
			'netSuiteOAuth2Api',
		)) as unknown as NetSuiteOAuth2Credentials;
		const token = await getOAuth2AccessToken.call(this, credentials);
		const baseUrl = `https://${getRestDomain(credentials.accountId, domain)}${path}`;
		const queryString = serializeQuery(query);
		return {
			url: queryString ? `${baseUrl}?${queryString}` : baseUrl,
			headers: {
				Authorization: `Bearer ${token}`,
				'Content-Type': 'application/json',
				...extraHeaders,
			},
		};
	}

	const credentials = (await this.getCredentials(
		'netSuiteTokenApi',
	)) as unknown as NetSuiteCredentials;
	return buildSignedRequest(credentials, method, path, query, extraHeaders, domain);
}

export async function netsuiteApiRequest(
	this: NetSuiteContext,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	query: QueryParams = {},
	extraHeaders: Record<string, string> = {},
	returnFullResponse = false,
	domain: NetSuiteDomain = 'suitetalk',
): Promise<IDataObject> {
	const { url, headers } = await buildAuthenticatedRequest.call(
		this,
		method,
		path,
		query,
		extraHeaders,
		domain,
	);

	try {
		const response = await this.helpers.httpRequest({
			method,
			url,
			headers,
			body: body && Object.keys(body).length ? body : undefined,
			json: true,
			returnFullResponse,
		});
		return (response ?? {}) as IDataObject;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
}

/** Paginate through a NetSuite REST collection (record list or SuiteQL result) */
export async function netsuiteApiRequestAllItems(
	this: NetSuiteContext,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	query: QueryParams = {},
	extraHeaders: Record<string, string> = {},
	maxItems?: number,
): Promise<IDataObject[]> {
	const pageSize = 1000;
	const items: IDataObject[] = [];
	let offset = 0;
	let hasMore = true;

	while (hasMore) {
		const limit = maxItems !== undefined ? Math.min(pageSize, maxItems - items.length) : pageSize;
		const response = await netsuiteApiRequest.call(
			this,
			method,
			path,
			body,
			{ ...query, limit, offset },
			extraHeaders,
		);

		const pageItems = (response.items as IDataObject[] | undefined) ?? [];
		items.push(...pageItems);

		hasMore = response.hasMore === true;
		offset += pageItems.length;

		if (maxItems !== undefined && items.length >= maxItems) break;
		if (pageItems.length === 0) break;
	}

	return maxItems !== undefined ? items.slice(0, maxItems) : items;
}

// ---------------------------------------------------------------------------
// Saved Search
// ---------------------------------------------------------------------------
//
// NetSuite 2026.2 adds saved searches to REST web services:
//   GET /services/rest/query/v1/savedsearch/{internal ID or script ID}/result
// REST returns all values. It keys each value by field ID and column position, for example
// formulatext[18], and sorts the keys alphabetically. REST cannot return the column headings, so
// the headings come from one of these sources:
//   - The headings RESTlet in suitescript/savedSearchHeadingsRestlet.js. It returns only the
//     headings. It does not run the search, and it returns no values.
//   - Headings that the user enters.
//   - No source: the keys are field IDs.
// The node puts the values back in column order and attaches the headings by column position.

/** Row keys: the headings from the RESTlet, the headings that the user enters, or field IDs. */
export type SavedSearchKeys = 'headings' | 'enteredHeadings' | 'fieldIds';

/** List and record fields as display text, internal ID, or { value, text }. */
export type SavedSearchListValues = 'text' | 'id' | 'both';

export interface SavedSearchOptions {
	pageSize?: number;
	maxItems?: number;
	/** Rows to skip before the first row of the run. Use it with maxItems to export in chunks. */
	startOffset?: number;
	keys?: SavedSearchKeys;
	/** The headings for `enteredHeadings`, in column order. */
	headings?: string[];
	listValues?: SavedSearchListValues;
}

/** Path of the REST web services endpoint that runs a saved search. */
export function savedSearchResultPath(searchId: string): string {
	return `/services/rest/query/v1/savedsearch/${encodeURIComponent(searchId)}/result`;
}

/** Splits headings that a user enters, one on each line. Blank lines are skipped. */
export function parseColumnHeadings(text: string): string[] {
	return text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line !== '');
}

/** Gives each name a unique key, in order. A name that occurs again gets " (2)", " (3)" and so on. */
export function uniqueKeys(names: string[]): string[] {
	const used = new Set<string>();
	return names.map((name) => {
		let key = name;
		for (let n = 2; used.has(key); n += 1) key = `${name} (${n})`;
		used.add(key);
		return key;
	});
}

type RowValue = IDataObject[string];

const REST_COLUMN_KEY = /^(.+)\[(\d+)\]$/;

function isListValue(value: RowValue): value is IDataObject {
	return (
		typeof value === 'object' &&
		value !== null &&
		!Array.isArray(value) &&
		('refName' in value || 'id' in value)
	);
}

function isStringArray(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** REST returns list and record fields as { links, id, refName }. */
function toListValue(value: RowValue | undefined, listValues: SavedSearchListValues): RowValue {
	if (value === undefined) return null;
	if (!isListValue(value)) return value;
	const id = value.id ?? null;
	const text = value.refName ?? null;
	if (listValues === 'id') return id ?? text;
	if (listValues === 'both') return { value: id, text };
	return text ?? id;
}

export interface RestRowShape {
	/** Field IDs, or the given headings in column order. */
	keys: 'fieldIds' | 'headings';
	headings?: string[];
	/**
	 * Where the headings come from. Entered headings must match the column count exactly, so a
	 * list that is out of date stops the run. The RESTlet reads the live search, so its count is
	 * the column count, and a column that has no values in these rows becomes null.
	 */
	headingSource?: 'entered' | 'restlet';
	listValues?: SavedSearchListValues;
}

/**
 * Shapes saved search rows from REST web services. The values go back in column order. The keys
 * are the field IDs or the headings, and a key that occurs again gets a number. Every row gets the
 * same keys, and a value that a row does not have becomes null.
 */
export function shapeRestSavedSearchRows(rows: IDataObject[], shape: RestRowShape): IDataObject[] {
	if (rows.length === 0) return [];
	const listValues = shape.listValues ?? 'text';

	// Read the column positions from all rows, so that every row gets the same keys.
	const fieldAt = new Map<number, string>();
	let everyKeyHasPosition = true;
	for (const row of rows) {
		for (const key of Object.keys(row)) {
			if (key === 'links') continue;
			const match = REST_COLUMN_KEY.exec(key);
			if (match) fieldAt.set(Number(match[2]), match[1]);
			else everyKeyHasPosition = false;
		}
	}

	if (!everyKeyHasPosition) {
		if (shape.keys === 'headings') {
			throw new Error(
				'NetSuite did not return the column positions of this saved search, so the node cannot match the headings to the columns. Set Column Names to Field IDs.',
			);
		}
		return rows.map((row) => {
			const shaped: IDataObject = {};
			for (const [key, value] of Object.entries(row)) {
				if (key !== 'links') shaped[key] = toListValue(value, listValues);
			}
			return shaped;
		});
	}

	const positions = [...fieldAt.keys()].sort((a, b) => a - b);
	const lastPosition = positions[positions.length - 1];
	let columns: Array<{ position: number; name: string }>;
	if (shape.keys === 'headings') {
		const headings = shape.headings ?? [];
		if (shape.headingSource === 'restlet') {
			if (lastPosition >= headings.length) {
				throw new Error(
					`NetSuite returned a value for column ${lastPosition + 1}, but the headings RESTlet returned ${headings.length} headings. Run the node again. If the error stays, check the deployment of the headings RESTlet.`,
				);
			}
		} else if (lastPosition + 1 !== headings.length) {
			const emptyColumnsHint =
				headings.length > lastPosition + 1
					? ' If the last columns are empty in all rows of this run, set Column Names to Saved Search Headings.'
					: '';
			throw new Error(
				`NetSuite returned values for ${lastPosition + 1} columns, but Column Headings has ${headings.length} headings. Enter one heading for each column, in column order.${emptyColumnsHint}`,
			);
		}
		columns = headings.map((name, position) => ({ position, name }));
	} else {
		columns = positions.map((position) => ({
			position,
			name: fieldAt.get(position) ?? String(position),
		}));
	}
	const keys = uniqueKeys(columns.map((column) => column.name));

	return rows.map((row) => {
		const byPosition = new Map<number, RowValue>();
		for (const [key, value] of Object.entries(row)) {
			const match = REST_COLUMN_KEY.exec(key);
			if (match) byPosition.set(Number(match[2]), value);
		}
		const shaped: IDataObject = {};
		columns.forEach((column, i) => {
			shaped[keys[i]] = toListValue(byPosition.get(column.position), listValues);
		});
		return shaped;
	});
}

/**
 * Gets the column headings of a saved search from the headings RESTlet, in column order. The
 * RESTlet returns only the headings. It does not run the search.
 */
export async function getSavedSearchHeadings(
	this: NetSuiteContext,
	searchId: string,
): Promise<string[]> {
	const { restletScriptId, restletDeployId } = await getAccountSettings.call(this);
	if (!restletScriptId) {
		throw new NodeOperationError(
			this.getNode(),
			'Saved Search Headings needs the headings RESTlet, but the NetSuite credential has no RESTlet Script ID. Deploy suitescript/savedSearchHeadingsRestlet.js and enter its script and deployment IDs on the credential. Or set Column Names to Headings You Enter or Field IDs.',
		);
	}

	const response = await netsuiteApiRequest.call(
		this,
		'POST',
		'/app/site/hosting/restlet.nl',
		{ searchId },
		{ script: restletScriptId, deploy: restletDeployId ?? '1' },
		{},
		false,
		'restlets',
	);
	if (!isStringArray(response.headings) || response.headings.length === 0) {
		throw new NodeOperationError(
			this.getNode(),
			'The headings RESTlet did not return a list of headings. Check that the credential points to the deployment of suitescript/savedSearchHeadingsRestlet.js.',
		);
	}
	return response.headings;
}

/**
 * Runs a saved search. The values always come from REST web services. The headings come from the
 * headings RESTlet (the default), from the user, or not at all (field IDs).
 */
export async function runSavedSearch(
	this: NetSuiteContext,
	searchId: string,
	options: SavedSearchOptions = {},
): Promise<IDataObject[]> {
	const id = searchId.trim();
	if (!id) {
		throw new NodeOperationError(this.getNode(), 'Search ID is required');
	}

	const keys = options.keys ?? 'headings';
	let headings: string[] | undefined;
	if (keys === 'headings') {
		headings = await getSavedSearchHeadings.call(this, id);
	} else if (keys === 'enteredHeadings') {
		headings = options.headings ?? [];
		if (headings.length === 0) {
			throw new NodeOperationError(
				this.getNode(),
				'Enter the column headings of the saved search in Column Headings, one on each line, in column order.',
			);
		}
	}

	const rows = await runSavedSearchViaRest.call(this, id, options);
	try {
		return shapeRestSavedSearchRows(rows, {
			keys: keys === 'fieldIds' ? 'fieldIds' : 'headings',
			headings,
			headingSource: keys === 'headings' ? 'restlet' : 'entered',
			listValues: options.listValues,
		});
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof Error ? error.message : String(error),
		);
	}
}

/**
 * Pages through the REST saved search result. The run starts at `startOffset` and stops at
 * `maxItems` or the last page. NetSuite accepts only an offset that the limit divides, so every
 * request starts on a page boundary, and a start inside a page skips the rows before it. A
 * `maxItems` smaller than one page gets one request of that size when it divides `startOffset`.
 * An unexpected offset in a response stops the run, so no rows repeat or go missing.
 */
export async function runSavedSearchViaRest(
	this: NetSuiteContext,
	searchId: string,
	options: Pick<SavedSearchOptions, 'pageSize' | 'maxItems' | 'startOffset'> = {},
): Promise<IDataObject[]> {
	const { maxItems } = options;
	const pageSize = Math.min(Math.max(Math.floor(options.pageSize ?? 1000), 1), 1000);
	const startOffset = Math.max(Math.floor(Number(options.startOffset ?? 0)) || 0, 0);
	// One request of exactly maxItems rows when possible. Otherwise full pages from the page boundary.
	const oneSmallPage =
		maxItems !== undefined && maxItems > 0 && maxItems < pageSize && startOffset % maxItems === 0;
	const limit = oneSmallPage ? maxItems : pageSize;
	let offset = startOffset - (startOffset % limit);
	let skip = startOffset - offset;
	const path = savedSearchResultPath(searchId);
	const results: IDataObject[] = [];

	while (true) {
		const response = await netsuiteApiRequest.call(this, 'GET', path, undefined, { limit, offset });

		if (typeof response.offset === 'number' && response.offset !== offset) {
			throw new NodeOperationError(
				this.getNode(),
				`NetSuite returned offset ${response.offset} for saved search "${searchId}", but the node requested offset ${offset}. The run stopped to prevent duplicate or missing rows.`,
			);
		}

		const pageItems = (response.items as IDataObject[] | undefined) ?? [];
		results.push(...pageItems.slice(skip));
		skip = 0;
		offset += pageItems.length;

		if (maxItems !== undefined && results.length >= maxItems) break;
		if (response.hasMore !== true || pageItems.length === 0) break;
	}

	return maxItems !== undefined ? results.slice(0, maxItems) : results;
}

// ---------------------------------------------------------------------------
// SuiteQL helpers shared by the node and the trigger
// ---------------------------------------------------------------------------

/** Escape a string literal for SuiteQL. */
export function sqlString(value: string): string {
	return `'${value.replace(/'/g, "''")}'`;
}

/** Format a Date as a SuiteQL TO_TIMESTAMP(...) expression in UTC. */
export function sqlTimestamp(date: Date): string {
	const iso = date.toISOString(); // 2026-10-28T19:59:42.123Z
	const formatted = `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
	return `TO_TIMESTAMP(${sqlString(formatted)}, 'YYYY-MM-DD HH24:MI:SS')`;
}
