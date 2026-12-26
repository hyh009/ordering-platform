import type {
  AiOrderingEvalGroup,
  AiOrderingEvalGroupDto,
  AiOrderingEvalRule,
  AiOrderingEvalRuleDto,
} from '@repo/shared';
import type { StoreEntity } from '@src/models/store/model';

export function toAiOrderingEvalRuleDto(
  { id, name, action }: AiOrderingEvalRule,
  builtIn: boolean,
): AiOrderingEvalRuleDto {
  return { id, name, action, builtIn };
}

export function toAiOrderingEvalGroupDto(
  { id, name, ruleIds, storeId }: AiOrderingEvalGroup,
  builtIn: boolean,
  store?: StoreEntity,
): AiOrderingEvalGroupDto {
  return {
    id,
    name,
    ruleIds: [...ruleIds],
    ...(storeId ? { storeId } : {}),
    ...(store
      ? {
          storeName: store.profile.displayName,
          organizationId: store.organizationId,
        }
      : {}),
    builtIn,
  };
}
