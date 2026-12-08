<script lang="ts" setup>
import { computed, onMounted, ref } from 'vue';
import { useI18n } from '@n8n/i18n';
import { useRootStore } from '@n8n/stores/useRootStore';
import { useRBACStore } from '@n8n/stores/rbac.store';
import { useToast } from '@n8n/composables/useToast';
import {
	N8nButton,
	N8nEmptyState,
	N8nIconButton,
	N8nInput,
	N8nSettingsLayout,
	N8nSettingsPageHeader,
	N8nText,
} from '@n8n/design-system';
import { useDocumentTitle } from '@/app/composables/useDocumentTitle';
import { useMessage } from '@/app/composables/useMessage';
import { MODAL_CONFIRM } from '@/app/constants';

import {
	createFxrVariable,
	deleteFxrVariable,
	listFxrVariables,
	updateFxrVariable,
	type FxrVariable,
} from './fxrVariables.api';

/** Same rule the server applies to new keys: usable as `$vars.KEY`. */
const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const KEY_MAX_LENGTH = 50;
const VALUE_MAX_LENGTH = 1000;

const i18n = useI18n();
const toast = useToast();
const message = useMessage();
const rootStore = useRootStore();
const rbacStore = useRBACStore();
const documentTitle = useDocumentTitle();

const loading = ref(true);
const variables = ref<FxrVariable[]>([]);
/** Edited values by variable id; a row is dirty while its entry differs from the saved value. */
const drafts = ref<Record<string, string>>({});
const savingId = ref<string | null>(null);

const newKey = ref('');
const newValue = ref('');
const creating = ref(false);

const canCreate = computed(() => rbacStore.hasScope('variable:create'));
const canUpdate = computed(() => rbacStore.hasScope('variable:update'));
const canDelete = computed(() => rbacStore.hasScope('variable:delete'));

const newKeyError = computed(() => {
	const key = newKey.value.trim();
	if (!key) return '';
	if (key.length > KEY_MAX_LENGTH || !KEY_PATTERN.test(key)) {
		return i18n.baseText('settings.fxrVariables.key.invalid');
	}
	if (variables.value.some((variable) => variable.key === key)) {
		return i18n.baseText('settings.fxrVariables.key.duplicate');
	}
	return '';
});

const canSubmitNew = computed(
	() => newKey.value.trim() !== '' && newKeyError.value === '' && !creating.value,
);

const isDirty = (variable: FxrVariable) =>
	drafts.value[variable.id] !== undefined && drafts.value[variable.id] !== variable.value;

function setVariables(next: FxrVariable[]) {
	variables.value = [...next].sort((a, b) => a.key.localeCompare(b.key));
	drafts.value = Object.fromEntries(variables.value.map(({ id, value }) => [id, value]));
}

async function load() {
	loading.value = true;
	try {
		setVariables(await listFxrVariables(rootStore.restApiContext));
	} catch (error) {
		toast.showError(error, i18n.baseText('settings.fxrVariables.loadError'));
	} finally {
		loading.value = false;
	}
}

async function create() {
	if (!canSubmitNew.value) return;
	creating.value = true;
	try {
		const created = await createFxrVariable(rootStore.restApiContext, {
			key: newKey.value.trim(),
			value: newValue.value,
		});
		setVariables([...variables.value, created]);
		newKey.value = '';
		newValue.value = '';
	} catch (error) {
		toast.showError(error, i18n.baseText('settings.fxrVariables.saveError'));
	} finally {
		creating.value = false;
	}
}

async function save(variable: FxrVariable) {
	savingId.value = variable.id;
	try {
		const updated = await updateFxrVariable(rootStore.restApiContext, variable.id, {
			value: drafts.value[variable.id] ?? '',
		});
		setVariables(variables.value.map((v) => (v.id === updated.id ? updated : v)));
	} catch (error) {
		toast.showError(error, i18n.baseText('settings.fxrVariables.saveError'));
	} finally {
		savingId.value = null;
	}
}

async function remove(variable: FxrVariable) {
	const confirmed = await message.confirm(
		i18n.baseText('settings.fxrVariables.delete.description', {
			interpolate: { key: variable.key },
		}),
		i18n.baseText('settings.fxrVariables.delete.title'),
		{
			confirmButtonText: i18n.baseText('generic.delete'),
			cancelButtonText: i18n.baseText('generic.cancel'),
		},
	);
	if (confirmed !== MODAL_CONFIRM) return;
	try {
		await deleteFxrVariable(rootStore.restApiContext, variable.id);
		setVariables(variables.value.filter((v) => v.id !== variable.id));
	} catch (error) {
		toast.showError(error, i18n.baseText('settings.fxrVariables.deleteError'));
	}
}

onMounted(async () => {
	documentTitle.set(i18n.baseText('settings.fxrVariables.title'));
	await load();
});
</script>

<template>
	<N8nSettingsLayout :class="$style.layout" data-test-id="fxr-variables-view">
		<N8nSettingsPageHeader
			:title="i18n.baseText('settings.fxrVariables.title')"
			:description="i18n.baseText('settings.fxrVariables.description')"
			:show-docs-link="false"
		/>

		<form v-if="canCreate" :class="$style.card" @submit.prevent="create">
			<div :class="$style.row">
				<div :class="$style.keyCell">
					<N8nInput
						v-model="newKey"
						:maxlength="KEY_MAX_LENGTH"
						:placeholder="i18n.baseText('settings.fxrVariables.key.placeholder')"
						:aria-label="i18n.baseText('settings.fxrVariables.key')"
						data-test-id="fxr-variables-new-key"
					/>
				</div>
				<div :class="$style.valueCell">
					<N8nInput
						v-model="newValue"
						:maxlength="VALUE_MAX_LENGTH"
						:placeholder="i18n.baseText('settings.fxrVariables.value.placeholder')"
						:aria-label="i18n.baseText('settings.fxrVariables.value')"
						data-test-id="fxr-variables-new-value"
					/>
				</div>
				<N8nButton
					native-type="submit"
					:disabled="!canSubmitNew"
					:loading="creating"
					:label="i18n.baseText('settings.fxrVariables.add')"
					data-test-id="fxr-variables-add"
				/>
			</div>
			<N8nText v-if="newKeyError" size="small" color="danger" :class="$style.hint">
				{{ newKeyError }}
			</N8nText>
			<N8nText v-else size="small" color="text-light" :class="$style.hint">
				{{ i18n.baseText('settings.fxrVariables.key.help') }}
			</N8nText>
		</form>

		<div v-if="!loading && variables.length > 0" :class="$style.card">
			<div
				v-for="variable in variables"
				:key="variable.id"
				:class="$style.row"
				data-test-id="fxr-variables-row"
			>
				<div :class="$style.keyCell">
					<N8nText tag="code" size="small" :class="$style.key">$vars.{{ variable.key }}</N8nText>
				</div>
				<div :class="$style.valueCell">
					<N8nInput
						v-model="drafts[variable.id]"
						:maxlength="VALUE_MAX_LENGTH"
						:disabled="!canUpdate"
						:aria-label="
							i18n.baseText('settings.fxrVariables.value.for', {
								interpolate: { key: variable.key },
							})
						"
						data-test-id="fxr-variables-value"
						@keydown.enter="isDirty(variable) && save(variable)"
					/>
				</div>
				<N8nButton
					v-if="canUpdate"
					variant="outline"
					:disabled="!isDirty(variable)"
					:loading="savingId === variable.id"
					:label="i18n.baseText('generic.save')"
					data-test-id="fxr-variables-save"
					@click="save(variable)"
				/>
				<N8nIconButton
					v-if="canDelete"
					icon="trash-2"
					variant="ghost"
					:aria-label="
						i18n.baseText('settings.fxrVariables.delete.label', {
							interpolate: { key: variable.key },
						})
					"
					data-test-id="fxr-variables-delete"
					@click="remove(variable)"
				/>
			</div>
		</div>

		<N8nEmptyState
			v-else-if="!loading"
			:description="
				canCreate
					? i18n.baseText('settings.fxrVariables.empty.description')
					: i18n.baseText('settings.fxrVariables.empty.readOnly')
			"
			data-test-id="fxr-variables-empty"
		>
			<template #heading>
				<span>{{ i18n.baseText('settings.fxrVariables.empty.title') }}</span>
			</template>
		</N8nEmptyState>
	</N8nSettingsLayout>
</template>

<style lang="scss" module>
/* Collapse the layout's own top inset; the settings shell already pads the page top. */
.layout {
	padding-top: 0;
}

.card {
	background: var(--color--foreground--tint-2);
	border: var(--border-width) var(--border-style) var(--color--foreground);
	border-radius: var(--radius--lg);
	padding: var(--spacing--4xs) var(--spacing--sm);
}

.row {
	display: flex;
	align-items: center;
	gap: var(--spacing--xs);
	padding: var(--spacing--xs) 0;
	border-bottom: var(--border-width) var(--border-style) var(--color--foreground--tint-1);

	&:last-child {
		border-bottom: none;
	}
}

.keyCell {
	flex: 1 1 0;
	min-width: 0;
}

.valueCell {
	flex: 2 1 0;
	min-width: 0;
}

.key {
	overflow-wrap: anywhere;
}

.hint {
	display: block;
	padding-bottom: var(--spacing--xs);
}
</style>
