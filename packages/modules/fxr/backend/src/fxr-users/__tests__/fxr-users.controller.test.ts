import { RoleChangeRequestDto } from '@n8n/api-types';
import type { AuthenticatedRequest, User } from '@n8n/db';
import { BadRequestError } from '@n8n/errors';
import { mock } from 'vitest-mock-extended';

import type { FxrUserRoleChanger } from '../fxr-user-role-changer';
import { FxrUsersController } from '../fxr-users.controller';

describe('FxrUsersController.changeGlobalRole', () => {
	const roleChanger = mock<FxrUserRoleChanger>();
	const controller = new FxrUsersController(roleChanger);
	const actor = mock<User>({ id: 'owner-id' });
	const req = mock<AuthenticatedRequest>({ user: actor });

	beforeEach(() => vi.clearAllMocks());

	it.each(['global:admin', 'global:member'])(
		'passes a change to %s to the server',
		async (role) => {
			const payload = new RoleChangeRequestDto({ newRoleName: role });

			await expect(
				controller.changeGlobalRole(req, undefined, payload, 'user-id'),
			).resolves.toEqual({ success: true });

			expect(roleChanger.changeGlobalRole).toHaveBeenCalledWith(actor, 'user-id', payload);
		},
	);

	it('refuses a role other than Member and Admin', async () => {
		const payload = new RoleChangeRequestDto({ newRoleName: 'global:chatUser' });

		await expect(controller.changeGlobalRole(req, undefined, payload, 'user-id')).rejects.toThrow(
			BadRequestError,
		);

		expect(roleChanger.changeGlobalRole).not.toHaveBeenCalled();
	});
});
