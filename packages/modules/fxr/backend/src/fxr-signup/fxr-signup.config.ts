import { Config, Env } from '@n8n/config';

/** FXR self sign-up, for environments that cannot send invite emails. */
@Config
export class FxrSignupConfig {
	/**
	 * Code a person must enter to create an account. Sign-up is refused while this is empty.
	 * Store it as a Container App secret.
	 */
	@Env('FXR_SIGNUP_CODE')
	code: string = '';

	/** Comma-separated email domains allowed to sign up, e.g. fxrracing.com. Empty allows any. */
	@Env('FXR_SIGNUP_ALLOWED_DOMAINS')
	allowedDomains: string = '';
}
