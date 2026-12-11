import { RoleChangeRequestDto } from '@n8n/api-types';
import type { AuthenticatedRequest } from '@n8n/db';
import { Body, GlobalScope, Param, Patch, RestController } from '@n8n/decorators';
import { BadRequestError } from '@n8n/errors';

import { FxrUserRoleChanger } from './fxr-user-role-changer';

/** The instance roles that this module can give to a user. */
export const FXR_ASSIGNABLE_GLOBAL_ROLES: readonly string[] = ['global:member', 'global:admin'];

/**
 * FXR: lets an instance owner or admin change a user between Member and Admin for internal
 * use. The rules of the change stay with the n8n server (see `FxrUserRoleChanger`).
 */
@RestController('/fxr-users')
export class FxrUsersController {
	constructor(private readonly roleChanger: FxrUserRoleChanger) {}

	@Patch('/:id/role')
	@GlobalScope('user:changeRole')
	async changeGlobalRole(
		req: AuthenticatedRequest,
		_res: unknown,
		@Body payload: RoleChangeRequestDto,
		@Param('id') id: string,
	) {
		if (!FXR_ASSIGNABLE_GLOBAL_ROLES.includes(payload.newRoleName)) {
			throw new BadRequestError('Only the Member and Admin roles can be set through fxr-users');
		}
		await this.roleChanger.changeGlobalRole(req.user, id, payload);
		return { success: true };
	}
}
