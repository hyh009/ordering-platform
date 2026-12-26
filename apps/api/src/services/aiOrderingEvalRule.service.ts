import {
  toAiOrderingEvalGroupDto,
  toAiOrderingEvalRuleDto,
} from '@src/models/aiOrderingEvalRule/mapper';
import {
  BUILT_IN_GROUPS,
  BUILT_IN_RULES,
} from '@src/modules/aiOrdering/evaluation/generator';
import { aiOrderingEvalRuleRepository } from '@src/repositories/aiOrderingEvalRule/repository';
import { storeRepository } from '@src/repositories/store/repository';
import { ERROR_CODES } from '@src/utils/errorCode.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '@src/utils/errors';

import type {
  AiOrderingEvalGroup,
  AiOrderingEvalGroupDto,
  AiOrderingEvalRule,
  AiOrderingEvalRuleDto,
  SaveAiOrderingEvalGroupRequest,
  SaveAiOrderingEvalRuleRequest,
} from '@repo/shared';
import type { StoreEntity } from '@src/models/store/model';
import type { AiOrderingEvalRuleRepository } from '@src/repositories/aiOrderingEvalRule/repository';

export type AiOrderingEvalRuleServiceDeps = {
  rules: AiOrderingEvalRuleRepository;
  findStore: (storeId: string) => Promise<StoreEntity | null>;
  findStores: (storeIds: string[]) => Promise<StoreEntity[]>;
};

const builtInRules = new Map(BUILT_IN_RULES.map((rule) => [rule.id, rule]));
const builtInGroups = new Map(
  BUILT_IN_GROUPS.map((group) => [group.id, group]),
);

const ruleNotFound = () =>
  new NotFoundError(
    'Rule not found',
    ERROR_CODES.AI_ORDERING_EVAL_RULE_NOT_FOUND,
  );

const groupNotFound = () =>
  new NotFoundError(
    'Group not found',
    ERROR_CODES.AI_ORDERING_EVAL_GROUP_NOT_FOUND,
  );

function refuseBuiltIn(builtIns: Map<string, unknown>, id: string): void {
  if (builtIns.has(id)) {
    throw new ConflictError(
      'Built-in rules and groups cannot be changed',
      ERROR_CODES.AI_ORDERING_EVAL_BUILT_IN_READ_ONLY,
    );
  }
}

/** The rules and groups a batch of goals is drawn from. */
export class AiOrderingEvalRuleService {
  constructor(private readonly deps: AiOrderingEvalRuleServiceDeps) {}

  public async listRules(): Promise<AiOrderingEvalRuleDto[]> {
    const custom = await this.deps.rules.listRules();

    return [
      ...BUILT_IN_RULES.map((rule) => toAiOrderingEvalRuleDto(rule, true)),
      ...custom.map((rule) => toAiOrderingEvalRuleDto(rule, false)),
    ];
  }

  public async createRule(
    input: SaveAiOrderingEvalRuleRequest,
  ): Promise<AiOrderingEvalRuleDto> {
    const rule = await this.deps.rules.createRule(input);

    return toAiOrderingEvalRuleDto(rule, false);
  }

  public async updateRule(
    ruleId: string,
    input: SaveAiOrderingEvalRuleRequest,
  ): Promise<AiOrderingEvalRuleDto> {
    refuseBuiltIn(builtInRules, ruleId);
    const rule = await this.deps.rules.updateRule(ruleId, input);

    if (!rule) {
      throw ruleNotFound();
    }

    return toAiOrderingEvalRuleDto(rule, false);
  }

  /** A rule a group still uses stays, and the error names those groups. */
  public async deleteRule(ruleId: string): Promise<void> {
    refuseBuiltIn(builtInRules, ruleId);
    const [rule] = await this.deps.rules.findRulesByIds([ruleId]);

    if (!rule) {
      throw ruleNotFound();
    }

    // Groups hold the stored id, which may not be written as it was asked.
    const groups = await this.deps.rules.findGroupsByRuleId(rule.id);

    if (groups.length) {
      throw new ConflictError(
        `The rule is used by: ${groups.map((group) => group.name).join(', ')}`,
        ERROR_CODES.AI_ORDERING_EVAL_RULE_IN_USE,
        { groups: groups.map(({ id, name }) => ({ id, name })) },
      );
    }

    if (!(await this.deps.rules.deleteRule(rule.id))) {
      throw ruleNotFound();
    }
  }

  /** With `storeId`, what that store can use; without, every group. */
  public async listGroups(storeId?: string): Promise<AiOrderingEvalGroupDto[]> {
    const custom = await this.deps.rules.listGroups({ storeId });

    const storeIds = [
      ...new Set(custom.flatMap((group) => group.storeId ?? [])),
    ];
    const stores = storeIds.length ? await this.deps.findStores(storeIds) : [];
    const storeById = new Map(stores.map((store) => [store.id, store]));

    return [
      ...BUILT_IN_GROUPS.map((group) => toAiOrderingEvalGroupDto(group, true)),
      ...custom.map((group) =>
        toAiOrderingEvalGroupDto(
          group,
          false,
          group.storeId ? storeById.get(group.storeId) : undefined,
        ),
      ),
    ];
  }

  public async createGroup(
    input: SaveAiOrderingEvalGroupRequest,
  ): Promise<AiOrderingEvalGroupDto> {
    const group = await this.deps.rules.createGroup(
      await this.checkGroup(input),
    );

    return toAiOrderingEvalGroupDto(group, false);
  }

  public async updateGroup(
    groupId: string,
    input: SaveAiOrderingEvalGroupRequest,
  ): Promise<AiOrderingEvalGroupDto> {
    refuseBuiltIn(builtInGroups, groupId);
    const group = await this.deps.rules.updateGroup(
      groupId,
      await this.checkGroup(input),
    );

    if (!group) {
      throw groupNotFound();
    }

    return toAiOrderingEvalGroupDto(group, false);
  }

  public async deleteGroup(groupId: string): Promise<void> {
    refuseBuiltIn(builtInGroups, groupId);

    if (!(await this.deps.rules.deleteGroup(groupId))) {
      throw groupNotFound();
    }
  }

  /**
   * The rules of the groups a store's batch names, each once. Left out, every
   * built-in group.
   */
  public async selectRules(
    storeId: string,
    groupIds: string[] = BUILT_IN_GROUPS.map((group) => group.id),
  ): Promise<AiOrderingEvalRule[]> {
    const customIds = groupIds.filter((id) => !builtInGroups.has(id));
    const custom = customIds.length
      ? await this.deps.rules.findGroupsByIds(customIds)
      : [];
    const groups = groupIds.map((groupId) => {
      const group: AiOrderingEvalGroup | undefined =
        builtInGroups.get(groupId) ??
        custom.find((candidate) => candidate.id === groupId);

      if (!group) {
        throw groupNotFound();
      }

      if (group.storeId && group.storeId !== storeId) {
        throw new BadRequestError(
          `The group ${group.name} belongs to another store`,
          ERROR_CODES.AI_ORDERING_EVAL_GROUP_OTHER_STORE,
        );
      }

      return group;
    });
    const rules = await this.findRules([
      ...new Set(groups.flatMap((group) => group.ruleIds)),
    ]);

    // A rule deleted while a group was being saved is simply not drawn.
    return rules.filter((rule) => rule !== undefined);
  }

  /** Built-in and custom rules in the order asked for; `undefined` if gone. */
  private async findRules(
    ids: string[],
  ): Promise<(AiOrderingEvalRule | undefined)[]> {
    const customIds = ids.filter((id) => !builtInRules.has(id));
    const custom = customIds.length
      ? await this.deps.rules.findRulesByIds(customIds)
      : [];
    const byId = new Map<string, AiOrderingEvalRule>(
      custom.map(({ id, name, action }) => [id, { id, name, action }]),
    );

    return ids.map((id) => builtInRules.get(id) ?? byId.get(id));
  }

  private async checkGroup({
    name,
    ruleIds,
    storeId,
  }: SaveAiOrderingEvalGroupRequest) {
    const rules = await this.findRules(ruleIds);
    const unknown = ruleIds.filter((_, index) => !rules[index]);

    if (unknown.length) {
      throw new BadRequestError(
        `No such rule: ${unknown.join(', ')}`,
        ERROR_CODES.AI_ORDERING_EVAL_GROUP_RULE_UNKNOWN,
      );
    }

    if (!storeId) {
      return { name, ruleIds };
    }

    const store = await this.deps.findStore(storeId);

    if (!store) {
      throw new NotFoundError('Store not found', ERROR_CODES.STORE_NOT_FOUND);
    }

    return { name, ruleIds, storeId: store.id };
  }
}

export function createAiOrderingEvalRuleService(
  overrides: Partial<AiOrderingEvalRuleServiceDeps> = {},
): AiOrderingEvalRuleService {
  return new AiOrderingEvalRuleService({
    rules: aiOrderingEvalRuleRepository,
    findStore: (storeId) => storeRepository.findById(storeId),
    findStores: (storeIds) => storeRepository.findByIds(storeIds),
    ...overrides,
  });
}

export const aiOrderingEvalRuleService = createAiOrderingEvalRuleService();
