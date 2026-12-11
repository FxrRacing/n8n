import type { RoleChangeRequestDto } from '@n8n/api-types';
import type { User } from '@n8n/db';

/**
 * Changes the instance role of a user for fxr-users.
 *
 * The n8n server's user service owns the rules for a role change (the owner cannot be changed,
 * a user cannot change their own role, project access follows the new role). A module package
 * cannot import that service. The server registers the implementation in its module manifest
 * (`packages/cli/src/modules/modules.manifest.ts`) before it loads the fxr-users module.
 */
export abstract class FxrUserRoleChanger {
	abstract changeGlobalRole(
		actor: User,
		targetUserId: string,
		payload: RoleChangeRequestDto,
	): Promise<void>;
}
