import type { FxrSignupRequestDto } from '@n8n/api-types';
import { makeRestApiRequest, type IRestApiContext } from '@n8n/rest-api-client';

/** FXR: create an account through the fxr-signup module. */
export const fxrSignUp = async (
	context: IRestApiContext,
	payload: FxrSignupRequestDto,
): Promise<{ id: string; email: string }> =>
	await makeRestApiRequest(context, 'POST', '/fxr-signup', payload);
