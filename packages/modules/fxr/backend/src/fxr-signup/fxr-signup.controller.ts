import { FxrSignupRequestDto } from '@n8n/api-types';
import { Body, Post, RestController } from '@n8n/decorators';
import type { Request } from 'express';

import { FxrSignupService } from './fxr-signup.service';

@RestController('/fxr-signup')
export class FxrSignupController {
	constructor(private readonly service: FxrSignupService) {}

	/** Public route. The sign-up code and the rate limit are the access control. */
	@Post('/', { skipAuth: true, ipRateLimit: { limit: 5 } })
	async signUp(_req: Request, _res: unknown, @Body payload: FxrSignupRequestDto) {
		return await this.service.signUp(payload);
	}
}
