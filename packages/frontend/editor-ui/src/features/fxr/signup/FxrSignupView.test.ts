import { useRouter } from 'vue-router';
import { createTestingPinia } from '@pinia/testing';
import userEvent from '@testing-library/user-event';
import { useSettingsStore } from '@n8n/stores/settings.store';

import { createComponentRenderer } from '@/__tests__/render';
import { mockedStore } from '@/__tests__/utils';
import { VIEWS } from '@/app/constants';

import FxrSignupView from './FxrSignupView.vue';
import { fxrSignUp } from './fxrSignup.api';

vi.mock('vue-router', () => {
	const push = vi.fn();
	const replace = vi.fn();
	return {
		useRouter: () => ({ push, replace }),
		useRoute: () => ({ query: {} }),
		RouterLink: { template: '<a><slot /></a>' },
	};
});

vi.mock('./fxrSignup.api', () => ({ fxrSignUp: vi.fn() }));

const renderComponent = createComponentRenderer(FxrSignupView);

describe('FxrSignupView', () => {
	let router: ReturnType<typeof useRouter>;
	let settingsStore: ReturnType<typeof mockedStore<typeof useSettingsStore>>;

	beforeEach(() => {
		vi.clearAllMocks();
		createTestingPinia();
		router = useRouter();
		settingsStore = mockedStore(useSettingsStore);
	});

	it('goes to sign-in when the fxr-signup module is off', () => {
		settingsStore.isModuleActive.mockReturnValue(false);

		renderComponent();

		expect(router.replace).toHaveBeenCalledWith({ name: VIEWS.SIGNIN });
	});

	it('shows the form with a sign-up code field when the module is active', () => {
		settingsStore.isModuleActive.mockReturnValue(true);

		const { getByRole, getByText } = renderComponent();

		expect(router.replace).not.toHaveBeenCalled();
		expect(getByText('Sign-up code')).toBeVisible();
		expect(getByRole('button', { name: 'Create account' })).toBeVisible();
	});

	it('does not create an account when the form is empty', async () => {
		settingsStore.isModuleActive.mockReturnValue(true);

		const { getByRole } = renderComponent();
		await userEvent.click(getByRole('button', { name: 'Create account' }));

		expect(fxrSignUp).not.toHaveBeenCalled();
	});
});
