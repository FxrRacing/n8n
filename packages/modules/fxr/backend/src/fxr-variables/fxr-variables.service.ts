import type { CreateVariableRequestDto, UpdateVariableRequestDto } from '@n8n/api-types';
import { CacheService } from '@n8n/backend-services';
import { generateNanoId, VariablesRepository, type Variables } from '@n8n/db';
import { Service } from '@n8n/di';
import { BadRequestError, NotFoundError } from '@n8n/errors';

/** Cache entry n8n reads when it resolves `$vars` for an execution: every row, with its project. */
const VARIABLES_CACHE_KEY = 'variables';

export type FxrVariable = Pick<Variables, 'id' | 'key' | 'type' | 'value'>;

/**
 * FXR: manages instance-wide variables. Rows go straight into the `variables` table through the
 * free repository, with `project` left empty, which is how n8n marks a variable as global.
 * Project-scoped variables are out of scope and are neither listed nor changed here.
 */
@Service()
export class FxrVariablesService {
	constructor(
		private readonly variablesRepository: VariablesRepository,
		private readonly cacheService: CacheService,
	) {}

	async list(): Promise<FxrVariable[]> {
		const rows = await this.findGlobal();
		return rows.map((row) => this.toFxrVariable(row));
	}

	async create(dto: CreateVariableRequestDto): Promise<FxrVariable> {
		if (dto.projectId) {
			throw new BadRequestError('fxr-variables only manages instance-wide variables');
		}
		await this.assertKeyIsFree(dto.key);

		const saved = await this.variablesRepository.save(
			this.variablesRepository.create({
				id: generateNanoId(),
				key: dto.key,
				type: dto.type,
				value: dto.value,
				project: null,
			}),
		);
		await this.refreshCache();
		return this.toFxrVariable(saved);
	}

	async update(id: string, dto: UpdateVariableRequestDto): Promise<FxrVariable> {
		if (dto.projectId) {
			throw new BadRequestError('fxr-variables only manages instance-wide variables');
		}
		const existing = await this.getGlobalOrFail(id);
		if (dto.key !== undefined && dto.key !== existing.key) {
			await this.assertKeyIsFree(dto.key);
			existing.key = dto.key;
		}
		if (dto.type !== undefined) existing.type = dto.type;
		if (dto.value !== undefined) existing.value = dto.value;

		const saved = await this.variablesRepository.save(existing);
		await this.refreshCache();
		return this.toFxrVariable(saved);
	}

	async delete(id: string): Promise<void> {
		const existing = await this.getGlobalOrFail(id);
		await this.variablesRepository.delete(existing.id);
		await this.refreshCache();
	}

	/**
	 * The instance-wide variables, sorted by key. The table is small and n8n already caches all of
	 * it, so this reads every row and drops the project-scoped ones in memory.
	 */
	private async findGlobal(): Promise<Variables[]> {
		const all = await this.variablesRepository.find({
			relations: ['project'],
			order: { key: 'ASC' },
		});
		return all.filter((row) => !row.project);
	}

	private async getGlobalOrFail(id: string): Promise<Variables> {
		const variable = (await this.findGlobal()).find((row) => row.id === id);
		if (!variable) throw new NotFoundError(`Variable with id ${id} not found`);
		return variable;
	}

	private async assertKeyIsFree(key: string) {
		const taken = (await this.findGlobal()).some((row) => row.key === key);
		if (taken) throw new BadRequestError(`A variable with key "${key}" already exists`);
	}

	/**
	 * n8n caches the whole table and only reloads it when the cache entry is missing, so every
	 * write replaces the entry. Without this, running workflows keep the old values.
	 */
	private async refreshCache() {
		const all = await this.variablesRepository.find({ relations: ['project'] });
		await this.cacheService.set(VARIABLES_CACHE_KEY, all);
	}

	private toFxrVariable({ id, key, type, value }: Variables): FxrVariable {
		return { id, key, type, value };
	}
}
