import { z } from 'zod';

import { passwordSchema } from '../../schemas/password.schema';
import { Z } from '../../zod-class';

/** FXR: a person creates their own account through the fxr-signup module. */
export class FxrSignupRequestDto extends Z.class({
	email: z.string().trim().toLowerCase().email().max(254),
	firstName: z.string().trim().min(1, 'First name is required').max(32),
	lastName: z.string().trim().min(1, 'Last name is required').max(32),
	password: passwordSchema,
	/** The code that an admin gives to the team. */
	signupCode: z.string().min(1, 'Sign-up code is required').max(200),
}) {}
