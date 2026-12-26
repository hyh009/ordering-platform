/**
 * Labels for the assistant's enums, as `{ key, fallback }` message tables:
 * call `tDefault(label.key, label.fallback)`.
 */

import type { AiOrderingUnansweredReason } from './types';

export const AI_ORDERING_UNANSWERED_REASON_LABELS: Record<
  AiOrderingUnansweredReason,
  { key: string; fallback: string }
> = {
  missing_product_info: {
    key: 'merchant.aiOrdering.reason.missingProductInfo',
    fallback: 'Product information missing',
  },
  out_of_scope: {
    key: 'merchant.aiOrdering.reason.outOfScope',
    fallback: 'Out of scope',
  },
  unclear_request: {
    key: 'merchant.aiOrdering.reason.unclearRequest',
    fallback: 'Unclear request',
  },
};
