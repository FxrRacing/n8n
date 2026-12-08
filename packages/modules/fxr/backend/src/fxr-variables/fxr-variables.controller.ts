import { CreateVariableRequestDto, UpdateVariableRequestDto } from '@n8n/api-types';
import type { AuthenticatedRequest } from '@n8n/db';
import {
	Body,
	Delete,
	Get,
	GlobalScope,
	Param,
	Patch,
	Post,
	RestController,
} from '@n8n/decorators';

import { FxrVariablesService, type FxrVariable } from './fxr-variables.service';

/**
 * FXR: instance-wide variables. Reads need `variable:list` (every member has it); writes need the
 * matching `variable:*` scope, which instance owners and admins have.
 */
@RestController('/fxr-variables')
export class FxrVariablesController {
	constructor(private readonly service: FxrVariablesService) {}

	@Get('/')
	@GlobalScope('variable:list')
	async list(): Promise<FxrVariable[]> {
		return await this.service.list();
	}

	@Post('/')
	@GlobalScope('variable:create')
	async create(
		_req: AuthenticatedRequest,
		_res: unknown,
		@Body body: CreateVariableRequestDto,
	): Promise<FxrVariable> {
		return await this.service.create(body);
	}

	@Patch('/:id')
	@GlobalScope('variable:update')
	async update(
		_req: AuthenticatedRequest,
		_res: unknown,
		@Param('id') id: string,
		@Body body: UpdateVariableRequestDto,
	): Promise<FxrVariable> {
		return await this.service.update(id, body);
	}

	@Delete('/:id')
	@GlobalScope('variable:delete')
	async delete(_req: AuthenticatedRequest, _res: unknown, @Param('id') id: string) {
		await this.service.delete(id);
		return true;
	}
}
