import type { ModuleInterface } from '@n8n/decorators';
import { BackendModule } from '@n8n/decorators';

/**
 * FXR: instance role management for internal use. Adds PATCH /rest/fxr-users/:id/role, which
 * Settings → Users calls to change a user between Member and Admin.
 * Enable with N8N_ENABLED_MODULES=fxr-users.
 */
@BackendModule({ name: 'fxr-users', instanceTypes: ['main'] })
export class FxrUsersModule implements ModuleInterface {
	async init() {
		await import('./fxr-users.controller.js');
	}

	async settings() {
		return await Promise.resolve({ enabled: true });
	}
}
