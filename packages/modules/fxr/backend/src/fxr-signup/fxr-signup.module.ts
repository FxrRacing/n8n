import type { ModuleInterface } from '@n8n/decorators';
import { BackendModule } from '@n8n/decorators';
import { Container } from '@n8n/di';

/**
 * FXR: lets a person create their own account with an email, a password and a sign-up code.
 * For environments that cannot send invite emails and do not use fxr-sso. Adds
 * POST /rest/fxr-signup. The sign-in page shows a "Create account" link when the module is
 * active. Enable with N8N_ENABLED_MODULES=fxr-signup and set FXR_SIGNUP_CODE.
 */
@BackendModule({ name: 'fxr-signup', instanceTypes: ['main'] })
export class FxrSignupModule implements ModuleInterface {
	async init() {
		await import('./fxr-signup.controller.js');
	}

	async settings() {
		const { FxrSignupService } = await import('./fxr-signup.service.js');
		return { enabled: Container.get(FxrSignupService).isConfigured };
	}
}
