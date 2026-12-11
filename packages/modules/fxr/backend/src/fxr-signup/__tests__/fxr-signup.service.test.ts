import { FxrSignupRequestDto } from '@n8n/api-types';
import type { Logger } from '@n8n/backend-common';
import type { PasswordUtility } from '@n8n/backend-services';
import type { Person, PersonRepository, Project } from '@n8n/db';
import { BadRequestError, ForbiddenError } from '@n8n/errors';
import { mock } from 'vitest-mock-extended';

import type { FxrSignupConfig } from '../fxr-signup.config';
import { FxrSignupService } from '../fxr-signup.service';

describe('FxrSignupService.signUp', () => {
	const personRepository = mock<PersonRepository>();
	const passwordUtility = mock<PasswordUtility>();

	const createService = (config: Partial<FxrSignupConfig> = {}) =>
		new FxrSignupService(
			{ code: 'team-code', allowedDomains: 'acme.test', ...config },
			personRepository,
			passwordUtility,
			mock<Logger>(),
		);

	const payload = (overrides: Record<string, string> = {}) =>
		new FxrSignupRequestDto({
			email: 'Jo@Acme.test',
			firstName: 'Jo',
			lastName: 'Doe',
			password: 'Passw0rd1',
			signupCode: 'team-code',
			...overrides,
		});

	beforeEach(() => {
		vi.resetAllMocks();
		personRepository.findByEmail.mockResolvedValue(null);
		passwordUtility.hash.mockResolvedValue('hashed');
		personRepository.createPersonWithProject.mockResolvedValue({
			user: mock<Person>({ id: 'new-id', email: 'jo@acme.test' }),
			project: mock<Project>(),
		});
	});

	it('creates a member with a hashed password and a lower-case email', async () => {
		await expect(createService().signUp(payload())).resolves.toEqual({
			id: 'new-id',
			email: 'jo@acme.test',
		});

		expect(personRepository.createPersonWithProject).toHaveBeenCalledWith({
			email: 'jo@acme.test',
			firstName: 'Jo',
			lastName: 'Doe',
			role: { slug: 'global:member' },
			password: 'hashed',
		});
	});

	it('refuses every request when no sign-up code is set', async () => {
		const service = createService({ code: '' });

		await expect(service.signUp(payload({ signupCode: 'x' }))).rejects.toThrow(ForbiddenError);
		expect(personRepository.createPersonWithProject).not.toHaveBeenCalled();
	});

	it('refuses a sign-up code that does not match', async () => {
		await expect(createService().signUp(payload({ signupCode: 'other' }))).rejects.toThrow(
			ForbiddenError,
		);
		expect(personRepository.createPersonWithProject).not.toHaveBeenCalled();
	});

	it('refuses an email outside the allowed domains', async () => {
		await expect(createService().signUp(payload({ email: 'jo@other.test' }))).rejects.toThrow(
			ForbiddenError,
		);
		expect(personRepository.createPersonWithProject).not.toHaveBeenCalled();
	});

	it('refuses an email that already has an account', async () => {
		personRepository.findByEmail.mockResolvedValue(mock<Person>());

		await expect(createService().signUp(payload())).rejects.toThrow(BadRequestError);
		expect(personRepository.createPersonWithProject).not.toHaveBeenCalled();
	});
});
