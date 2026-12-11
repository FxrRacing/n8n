import type {
	CreateRoleDto,
	RoleAssignmentsResponse,
	RoleMembersResponse,
	RoleProjectMembersResponse,
	UpdateRoleDto,
} from '@n8n/api-types';
import {
	type AllRolesMap,
	type Role,
	isReservedGlobalRole,
	GLOBAL_CHAT_USER_ROLE_SLUG,
	PROJECT_OWNER_ROLE_SLUG,
	PROJECT_CHAT_USER_ROLE_SLUG,
} from '@n8n/permissions';
import { makeRestApiRequest } from '@n8n/rest-api-client';
import * as rolesApi from '@n8n/rest-api-client/api/roles';
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';

import { useSettingsStore } from './settings.store';
import { useRootStore } from './useRootStore';

function sortByOrderThenName(orderMap: Map<string, number>) {
	return (a: { slug: string; displayName: string }, b: { slug: string; displayName: string }) => {
		const orderA = orderMap.get(a.slug);
		const orderB = orderMap.get(b.slug);
		// Roles with an explicit order come first; the rest sort alphabetically by name.
		if (orderA !== undefined || orderB !== undefined) {
			return (orderA ?? Number.MAX_SAFE_INTEGER) - (orderB ?? Number.MAX_SAFE_INTEGER);
		}
		return a.displayName.localeCompare(b.displayName);
	};
}

export const useRolesStore = defineStore('roles', () => {
	const rootStore = useRootStore();
	const settingsStore = useSettingsStore();
	const roles = ref<AllRolesMap>({
		global: [],
		project: [],
		credential: [],
		workflow: [],
		secretsProviderConnection: [],
	});
	const projectRoleOrder = ref<string[]>([
		'project:viewer',
		'project:chatUser',
		'project:editor',
		'project:admin',
	]);
	const projectRoleOrderMap = computed<Map<string, number>>(
		() => new Map(projectRoleOrder.value.map((role, idx) => [role, idx])),
	);

	const globalRoleOrder = ref<string[]>(['global:admin', 'global:member']);
	const globalRoleOrderMap = computed<Map<string, number>>(
		() => new Map(globalRoleOrder.value.map((role, idx) => [role, idx])),
	);

	// FXR: when the fxr-users module is active, the built-in Admin role can be given to a user
	// without a license. The users store sends that change to the module.
	const processedInstanceRoles = computed<AllRolesMap['global']>(() =>
		roles.value.global
			.map((role) =>
				settingsStore.isModuleActive('fxr-users') && role.slug === 'global:admin'
					? { ...role, licensed: true }
					: role,
			)
			.filter(
				(role) =>
					!isReservedGlobalRole(role.slug) &&
					(settingsStore.isChatFeatureEnabled || role.slug !== GLOBAL_CHAT_USER_ROLE_SLUG),
			)
			.sort(sortByOrderThenName(globalRoleOrderMap.value)),
	);

	const customInstanceRoles = computed<AllRolesMap['global']>(() =>
		processedInstanceRoles.value.filter((role) => !role.systemRole),
	);

	// FXR: when the fxr-projects module is active, custom project roles are usable without a
	// license and their writes go through the module instead of the licensed /roles endpoints.
	// Instance (global) roles always use the upstream endpoints.
	const useFxrRoles = () => settingsStore.isModuleActive('fxr-projects');
	const isFxrProjectRole = (slug: string) => useFxrRoles() && slug.startsWith('project:');

	const processedProjectRoles = computed<AllRolesMap['project']>(() =>
		roles.value.project
			.map((role) => (useFxrRoles() ? { ...role, licensed: true } : role))
			.filter(
				(role) =>
					role.slug !== PROJECT_OWNER_ROLE_SLUG &&
					(settingsStore.isChatFeatureEnabled || role.slug !== PROJECT_CHAT_USER_ROLE_SLUG),
			)
			.sort(sortByOrderThenName(projectRoleOrderMap.value)),
	);

	const processedCredentialRoles = computed<AllRolesMap['credential']>(() =>
		roles.value.credential.filter((role) => role.slug !== 'credential:owner'),
	);

	const processedWorkflowRoles = computed<AllRolesMap['workflow']>(() =>
		roles.value.workflow.filter((role) => role.slug !== 'workflow:owner'),
	);

	const fetchRoles = async () => {
		roles.value = await rolesApi.getRoles(rootStore.restApiContext);
	};

	const createRole = async (body: CreateRoleDto): Promise<Role> => {
		if (useFxrRoles() && body.roleType === 'project') {
			return await makeRestApiRequest(
				rootStore.restApiContext,
				'POST',
				'/fxr-projects/roles',
				body,
			);
		}
		return await rolesApi.createRole(rootStore.restApiContext, body);
	};

	const fetchRoleBySlug = async (payload: { slug: string }): Promise<Role> => {
		return await rolesApi.getRoleBySlug(rootStore.restApiContext, payload);
	};

	const deleteRole = async (slug: string, reassignRoleSlug?: string): Promise<Role> => {
		if (isFxrProjectRole(slug)) {
			return await makeRestApiRequest(
				rootStore.restApiContext,
				'DELETE',
				`/fxr-projects/roles/${slug}`,
			);
		}
		return await rolesApi.deleteRole(rootStore.restApiContext, slug, reassignRoleSlug);
	};

	const updateRole = async (slug: string, body: UpdateRoleDto): Promise<Role> => {
		if (isFxrProjectRole(slug)) {
			return await makeRestApiRequest(
				rootStore.restApiContext,
				'PATCH',
				`/fxr-projects/roles/${slug}`,
				body,
			);
		}
		return await rolesApi.updateRole(rootStore.restApiContext, slug, body);
	};

	const fetchRoleAssignments = async (slug: string): Promise<RoleAssignmentsResponse> => {
		return await rolesApi.getRoleAssignments(rootStore.restApiContext, slug);
	};

	const fetchRoleProjectMembers = async (
		slug: string,
		projectId: string,
	): Promise<RoleProjectMembersResponse> => {
		return await rolesApi.getRoleProjectMembers(rootStore.restApiContext, slug, projectId);
	};

	const fetchRoleMembers = async (slug: string): Promise<RoleMembersResponse> => {
		return await rolesApi.getRoleMembers(rootStore.restApiContext, slug);
	};

	return {
		roles,
		processedProjectRoles,
		processedInstanceRoles,
		customInstanceRoles,
		processedCredentialRoles,
		processedWorkflowRoles,
		fetchRoles,
		createRole,
		fetchRoleBySlug,
		updateRole,
		deleteRole,
		fetchRoleAssignments,
		fetchRoleProjectMembers,
		fetchRoleMembers,
	};
});
