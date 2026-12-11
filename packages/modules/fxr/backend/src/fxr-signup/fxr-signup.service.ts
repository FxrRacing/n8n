import { createHash, timingSafeEqual } from 'node:crypto';

import type { FxrSignupRequestDto } from '@n8n/api-types';
import { Logger } from '@n8n/backend-common';
import { PasswordUtility } from '@n8n/backend-services';
import { PersonRepository } from '@n8n/db';
import { Service } from '@n8n/di';
import { BadRequestError, ForbiddenError } from '@n8n/errors';

import { emailDomainAllowed } from '../common/email-domain';
import { FxrSignupConfig } from './fxr-signup.config';

const NEW_USER_ROLE = 'global:member';

/** Compares digests, so the comparison takes the same time for every input length. */
function codesMatch(given: string, expected: string): boolean {
	const digest = (value: string) => createHash('sha256').update(value).digest();
	return timingSafeEqual(digest(given), digest(expected));
}

@Service()
export class FxrSignupService {
	constructor(
		private readonly config: FxrSignupConfig,
		private readonly personRepository: PersonRepository,
		private readonly passwordUtility: PasswordUtility,
		private readonly logger: Logger,
	) {}

	/** Sign-up works only when a code is set for the environment. */
	get isConfigured() {
		return this.config.code.length > 0;
	}

	/** Creates a member with a personal project. The person signs in with the password after. */
	async signUp(payload: FxrSignupRequestDto): Promise<{ id: string; email: string }> {
		if (!this.isConfigured) {
			throw new ForbiddenError('Sign-up is not available on this instance');
		}
		if (!codesMatch(payload.signupCode, this.config.code)) {
			this.logger.warn('FXR sign-up: refused, wrong sign-up code');
			throw new ForbiddenError('The sign-up code is not correct');
		}
		if (!emailDomainAllowed(payload.email, this.config.allowedDomains)) {
			this.logger.warn('FXR sign-up: refused, email outside the allowed domains');
			throw new ForbiddenError('This email address cannot be used to sign up here');
		}
		if (await this.personRepository.findByEmail(payload.email)) {
			throw new BadRequestError('An account with this email already exists. Sign in instead.');
		}

		const { user } = await this.personRepository.createPersonWithProject({
			email: payload.email,
			firstName: payload.firstName,
			lastName: payload.lastName,
			role: { slug: NEW_USER_ROLE },
			password: await this.passwordUtility.hash(payload.password),
		});
		this.logger.info('FXR sign-up: created user', { userId: user.id });
		return { id: user.id, email: user.email };
	}
}
