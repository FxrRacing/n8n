import type { ModuleInterface } from '@n8n/decorators';
import { BackendModule } from '@n8n/decorators';

/**
 * FXR: instance-wide variables (`$vars`) for internal use. n8n already reads the `variables`
 * table when it runs a workflow; this module adds the routes that manage its rows. Enable with
 * N8N_ENABLED_MODULES=fxr-variables.
 */
@BackendModule({ name: 'fxr-variables', instanceTypes: ['main'] })
export class FxrVariablesModule implements ModuleInterface {
	async init() {
		await import('./fxr-variables.controller.js');
	}

	async settings() {
		return await Promise.resolve({ enabled: true });
	}
}
