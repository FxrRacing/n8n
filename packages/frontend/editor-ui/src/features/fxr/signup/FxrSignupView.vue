<script lang="ts" setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { createPasswordRules } from '@n8n/design-system';
import { useToast } from '@n8n/composables/useToast';
import { useI18n } from '@n8n/i18n';
import { useRootStore } from '@n8n/stores/useRootStore';
import { useSettingsStore } from '@n8n/stores/settings.store';
import { useUsersStore } from '@n8n/stores/users.store';

import type { IFormBoxConfig } from '@/Interface';
import { VIEWS } from '@/app/constants';
import AuthView from '@/features/core/auth/views/AuthView.vue';

import { fxrSignUp } from './fxrSignup.api';

/**
 * FXR: a person creates their own account with an email, a password and the team sign-up code.
 * Shown only when the fxr-signup module is active (for example on staging, which has no email).
 */
const rootStore = useRootStore();
const settingsStore = useSettingsStore();
const usersStore = useUsersStore();
const toast = useToast();
const i18n = useI18n();
const router = useRouter();

const passwordMinLength = settingsStore.userManagement.passwordMinLength ?? 8;
const loading = ref(false);

if (!settingsStore.isModuleActive('fxr-signup')) {
	void router.replace({ name: VIEWS.SIGNIN });
}

const FORM_CONFIG: IFormBoxConfig = {
	title: i18n.baseText('auth.fxrSignup.title'),
	buttonText: i18n.baseText('auth.fxrSignup.submit'),
	redirectText: i18n.baseText('auth.fxrSignup.backToSignin'),
	redirectLink: '/signin',
	inputs: [
		{
			name: 'email',
			properties: {
				label: i18n.baseText('auth.email'),
				type: 'email',
				required: true,
				validationRules: [{ name: 'VALID_EMAIL' }],
				autocomplete: 'email',
				capitalize: true,
				focusInitially: true,
			},
		},
		{
			name: 'firstName',
			properties: {
				label: i18n.baseText('auth.firstName'),
				maxlength: 32,
				required: true,
				autocomplete: 'given-name',
				capitalize: true,
			},
		},
		{
			name: 'lastName',
			properties: {
				label: i18n.baseText('auth.lastName'),
				maxlength: 32,
				required: true,
				autocomplete: 'family-name',
				capitalize: true,
			},
		},
		{
			name: 'password',
			properties: {
				label: i18n.baseText('auth.password'),
				type: 'password',
				validationRules: [createPasswordRules(passwordMinLength)],
				required: true,
				infoText: i18n.baseText('auth.defaultPasswordRequirements', {
					interpolate: { minimum: passwordMinLength },
				}),
				autocomplete: 'new-password',
				capitalize: true,
			},
		},
		{
			name: 'signupCode',
			properties: {
				label: i18n.baseText('auth.fxrSignup.signupCode'),
				type: 'password',
				required: true,
				infoText: i18n.baseText('auth.fxrSignup.signupCode.info'),
				autocomplete: 'off',
				capitalize: true,
			},
		},
	],
};

const asText = (value: string | boolean | undefined) => (typeof value === 'string' ? value : '');

async function onSubmit(values: { [key: string]: string | boolean }) {
	const email = asText(values.email);
	const password = asText(values.password);

	loading.value = true;
	try {
		await fxrSignUp(rootStore.restApiContext, {
			email,
			firstName: asText(values.firstName),
			lastName: asText(values.lastName),
			password,
			signupCode: asText(values.signupCode),
		});
	} catch (error) {
		toast.showError(error, i18n.baseText('auth.fxrSignup.error'));
		loading.value = false;
		return;
	}

	// The account exists now. Sign in with the same details so the person lands in the app.
	try {
		await usersStore.loginWithCreds({ emailOrLdapLoginId: email, password });
		await settingsStore.getSettings();
		await router.push({ name: VIEWS.HOMEPAGE });
	} catch {
		toast.showMessage({ title: i18n.baseText('auth.fxrSignup.signinError'), type: 'info' });
		await router.push({ name: VIEWS.SIGNIN });
	}
	loading.value = false;
}
</script>

<template>
	<AuthView
		:form="FORM_CONFIG"
		:form-loading="loading"
		data-test-id="fxr-signup-form"
		@submit="onSubmit"
	/>
</template>
