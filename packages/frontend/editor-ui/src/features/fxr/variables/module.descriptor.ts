import { hasPermission } from '@/app/utils/rbac/permissions';
import { defineFrontendModule } from '@n8n/frontend-module-sdk';
import { i18n } from '@n8n/i18n';

import { FXR_VARIABLES_SETTINGS_VIEW } from './fxrVariables.constants';

/**
 * FXR: settings page for instance-wide variables (`$vars`). Active only when the backend
 * `fxr-variables` module is enabled, because the ids match.
 */
export const FxrVariablesModule = defineFrontendModule({
	id: 'fxr-variables',
	name: 'FXR Variables',
	description: 'Manage instance-wide variables for workflows.',
	icon: 'variable',
	routes: [
		{
			name: FXR_VARIABLES_SETTINGS_VIEW,
			path: 'variables',
			component: async () => await import('./FxrVariablesView.vue'),
			meta: {
				layout: 'settings',
				middleware: ['authenticated', 'rbac'],
				middlewareOptions: { rbac: { scope: 'variable:list' } },
				telemetry: { pageCategory: 'settings' },
			},
		},
	],
	settingsPages: [
		{
			id: 'settings-fxr-variables',
			section: 'operations',
			icon: 'variable',
			label: i18n.baseText('settings.fxrVariables.title'),
			position: 'top',
			route: { to: { name: FXR_VARIABLES_SETTINGS_VIEW } },
			get available() {
				return hasPermission(['rbac'], { rbac: { scope: 'variable:list' } });
			},
		},
	],
});
