import type {
  AiOrderingEvalGroup,
  AiOrderingEvalGroupDto,
  AiOrderingEvalRule,
  AiOrderingEvalRuleDto,
} from '@repo/shared';

export function toAiOrderingEvalRuleDto(
  { id, name, action }: AiOrderingEvalRule,
  builtIn: boolean,
): AiOrderingEvalRuleDto {
  return { id, name, action, builtIn };
}

export function toAiOrderingEvalGroupDto(
  { id, name, ruleIds, storeId }: AiOrderingEvalGroup,
  builtIn: boolean,
): AiOrderingEvalGroupDto {
  return {
    id,
    name,
    ruleIds: [...ruleIds],
    ...(storeId ? { storeId } : {}),
    builtIn,
  };
}
