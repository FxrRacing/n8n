import { makeRestApiRequest, type IRestApiContext } from '@n8n/rest-api-client';

export type FxrVariable = { id: string; key: string; type: string; value: string };

export const listFxrVariables = async (context: IRestApiContext): Promise<FxrVariable[]> =>
	await makeRestApiRequest(context, 'GET', '/fxr-variables');

export const createFxrVariable = async (
	context: IRestApiContext,
	payload: { key: string; value: string },
): Promise<FxrVariable> => await makeRestApiRequest(context, 'POST', '/fxr-variables', payload);

export const updateFxrVariable = async (
	context: IRestApiContext,
	id: string,
	payload: { value: string },
): Promise<FxrVariable> =>
	await makeRestApiRequest(context, 'PATCH', `/fxr-variables/${id}`, payload);

export const deleteFxrVariable = async (context: IRestApiContext, id: string): Promise<boolean> =>
	await makeRestApiRequest(context, 'DELETE', `/fxr-variables/${id}`);
