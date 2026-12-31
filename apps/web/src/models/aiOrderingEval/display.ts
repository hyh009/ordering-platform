/**
 * Labels for the eval domain's enums and built-in rules, as `{ key, fallback }`
 * message tables: call `tDefault(label.key, label.fallback)`.
 */

import type { EvalTraceMessageLabel } from './traceView';
import type {
  EvalCartGrade,
  EvalConversationStatus,
  EvalGoal,
  EvalPickMode,
  EvalProblemLevel,
  EvalRuleAction,
  EvalRunStatus,
  EvalStopReason,
  EvalUncoveredReason,
} from './types';

type Message = { key: string; fallback: string };

export const EVAL_STATUS_LABELS: Record<
  EvalRunStatus | EvalConversationStatus,
  Message
> = {
  pending: { key: 'admin.aiOrderingEval.status.pending', fallback: 'Pending' },
  running: { key: 'admin.aiOrderingEval.status.running', fallback: 'Running' },
  finished: {
    key: 'admin.aiOrderingEval.status.finished',
    fallback: 'Finished',
  },
  cancelled: {
    key: 'admin.aiOrderingEval.status.cancelled',
    fallback: 'Cancelled',
  },
  interrupted: {
    key: 'admin.aiOrderingEval.status.interrupted',
    fallback: 'Interrupted',
  },
  failed: { key: 'admin.aiOrderingEval.status.failed', fallback: 'Failed' },
};

export const EVAL_PICK_MODE_LABELS: Record<EvalPickMode, Message> = {
  alternate: {
    key: 'admin.aiOrderingEval.pickMode.alternate',
    fallback: 'Alternate',
  },
  click: {
    key: 'admin.aiOrderingEval.pickMode.click',
    fallback: 'Always on the card',
  },
  talk: {
    key: 'admin.aiOrderingEval.pickMode.talk',
    fallback: 'Always by typing',
  },
};

export const EVAL_PROBLEM_LEVEL_LABELS: Record<EvalProblemLevel, Message> = {
  small: { key: 'admin.aiOrderingEval.grading.level.small', fallback: 'Small' },
  medium: {
    key: 'admin.aiOrderingEval.grading.level.medium',
    fallback: 'Medium',
  },
  large: { key: 'admin.aiOrderingEval.grading.level.large', fallback: 'Large' },
};

export const EVAL_STOP_REASON_LABELS: Record<EvalStopReason, Message> = {
  done: { key: 'admin.aiOrderingEval.stopReason.done', fallback: 'Done' },
  gave_up: {
    key: 'admin.aiOrderingEval.stopReason.gaveUp',
    fallback: 'Guest gave up',
  },
  budget_exceeded: {
    key: 'admin.aiOrderingEval.stopReason.budgetExceeded',
    fallback: 'Out of turns',
  },
  stalled: {
    key: 'admin.aiOrderingEval.stopReason.stalled',
    fallback: 'Stalled',
  },
  sim_format_error: {
    key: 'admin.aiOrderingEval.stopReason.simFormatError',
    fallback: 'Guest reply unusable',
  },
  simulator_error: {
    key: 'admin.aiOrderingEval.stopReason.simulatorError',
    fallback: 'Guest model error',
  },
  assistant_error: {
    key: 'admin.aiOrderingEval.stopReason.assistantError',
    fallback: 'Assistant error',
  },
  timeout: {
    key: 'admin.aiOrderingEval.stopReason.timeout',
    fallback: 'Timed out',
  },
  cancelled: {
    key: 'admin.aiOrderingEval.stopReason.cancelled',
    fallback: 'Cancelled',
  },
  error: {
    key: 'admin.aiOrderingEval.stopReason.error',
    fallback: 'Runner error',
  },
};

/** A comparison of final carts only, so never worded as pass or fail. */
export const EVAL_CART_GRADE_LABELS: Record<EvalCartGrade, Message> = {
  pass: {
    key: 'admin.aiOrderingEval.cartResult.matches',
    fallback: 'Cart matches',
  },
  fail: {
    key: 'admin.aiOrderingEval.cartResult.differs',
    fallback: 'Cart differs',
  },
  ungraded: {
    key: 'admin.aiOrderingEval.cartResult.notCompared',
    fallback: 'Not compared',
  },
};

export const EVAL_END_TYPE_LABELS: Record<EvalGoal['endType'], Message> = {
  complete: {
    key: 'admin.aiOrderingEval.endType.complete',
    fallback: 'Completes the order',
  },
  abandon: {
    key: 'admin.aiOrderingEval.endType.abandon',
    fallback: 'Abandons',
  },
  question: {
    key: 'admin.aiOrderingEval.endType.question',
    fallback: 'Only asks',
  },
  sold_out: {
    key: 'admin.aiOrderingEval.endType.soldOut',
    fallback: 'Wants a sold-out item',
  },
};

export const EVAL_KNOB_LABELS: Record<keyof EvalGoal['knobs'], Message> = {
  delivery: {
    key: 'admin.aiOrderingEval.knob.delivery',
    fallback: 'Delivery',
  },
  naming: { key: 'admin.aiOrderingEval.knob.naming', fallback: 'Naming' },
  tone: { key: 'admin.aiOrderingEval.knob.tone', fallback: 'Tone' },
  options: { key: 'admin.aiOrderingEval.knob.options', fallback: 'Options' },
};

export const EVAL_KNOB_VALUE_LABELS: Record<string, Message> = {
  all_at_once: {
    key: 'admin.aiOrderingEval.knobValue.allAtOnce',
    fallback: 'All at once',
  },
  one_by_one: {
    key: 'admin.aiOrderingEval.knobValue.oneByOne',
    fallback: 'One by one',
  },
  exact: { key: 'admin.aiOrderingEval.knobValue.exact', fallback: 'Exact' },
  casual: { key: 'admin.aiOrderingEval.knobValue.casual', fallback: 'Casual' },
  polite: { key: 'admin.aiOrderingEval.knobValue.polite', fallback: 'Polite' },
  brief: { key: 'admin.aiOrderingEval.knobValue.brief', fallback: 'Brief' },
  chatty: { key: 'admin.aiOrderingEval.knobValue.chatty', fallback: 'Chatty' },
  say_all: {
    key: 'admin.aiOrderingEval.knobValue.sayAll',
    fallback: 'Says every option',
  },
  wait_to_be_asked: {
    key: 'admin.aiOrderingEval.knobValue.waitToBeAsked',
    fallback: 'Waits to be asked',
  },
};

export const EVAL_UNCOVERED_REASON_LABELS: Record<
  EvalUncoveredReason,
  Message
> = {
  sold_out_not_included: {
    key: 'admin.aiOrderingEval.uncovered.soldOutNotIncluded',
    fallback: 'Sold-out items are left out',
  },
  nothing_sold_out: {
    key: 'admin.aiOrderingEval.uncovered.nothingSoldOut',
    fallback: 'Nothing is sold out',
  },
  menu_too_small: {
    key: 'admin.aiOrderingEval.uncovered.menuTooSmall',
    fallback: 'The menu has too few products',
  },
  no_changeable_option: {
    key: 'admin.aiOrderingEval.uncovered.noChangeableOption',
    fallback: 'No product has an option to change',
  },
  not_enough_goals: {
    key: 'admin.aiOrderingEval.uncovered.notEnoughGoals',
    fallback: 'Not enough goals',
  },
  dropped: {
    key: 'admin.aiOrderingEval.uncovered.dropped',
    fallback: 'No goal ended up using it',
  },
};

export const EVAL_OPTION_CHOICE_LABELS: Record<string, Message> = {
  optional_none: {
    key: 'admin.aiOrderingEval.optionChoice.optionalNone',
    fallback: 'Optional: none',
  },
  optional_one: {
    key: 'admin.aiOrderingEval.optionChoice.optionalOne',
    fallback: 'Optional: some',
  },
  optional_max: {
    key: 'admin.aiOrderingEval.optionChoice.optionalMax',
    fallback: 'Optional: the most allowed',
  },
  required_default: {
    key: 'admin.aiOrderingEval.optionChoice.requiredDefault',
    fallback: 'Required: the default',
  },
  required_non_default: {
    key: 'admin.aiOrderingEval.optionChoice.requiredNonDefault',
    fallback: 'Required: not the default',
  },
};

export const EVAL_RULE_KIND_LABELS: Record<EvalRuleAction['kind'], Message> = {
  plain: {
    key: 'admin.aiOrderingEval.ruleKind.plain',
    fallback: 'Plain order',
  },
  sold_out: {
    key: 'admin.aiOrderingEval.ruleKind.soldOut',
    fallback: 'Sold-out item',
  },
  instruction: {
    key: 'admin.aiOrderingEval.ruleKind.instruction',
    fallback: 'Something to do along the way',
  },
  order_size: {
    key: 'admin.aiOrderingEval.ruleKind.orderSize',
    fallback: 'How many items',
  },
  style: {
    key: 'admin.aiOrderingEval.ruleKind.style',
    fallback: 'Way of talking',
  },
};

export const EVAL_TRACE_MESSAGE_LABELS: Record<EvalTraceMessageLabel, Message> =
  {
    guest_brief: {
      key: 'admin.aiOrderingEval.trace.brief',
      fallback: 'Guest brief',
    },
    guest_screen: {
      key: 'admin.aiOrderingEval.trace.guestScreen',
      fallback: 'The screen the guest saw',
    },
    guest_previous: {
      key: 'admin.aiOrderingEval.trace.guestPrevious',
      fallback: 'The guest’s previous reply',
    },
    system_note: {
      key: 'admin.aiOrderingEval.trace.systemNote',
      fallback: 'System reminder',
    },
    assistant_instructions: {
      key: 'admin.aiOrderingEval.trace.assistantInstructions',
      fallback: 'Assistant instructions',
    },
    store_data: {
      key: 'admin.aiOrderingEval.trace.storeData',
      fallback: 'Store data',
    },
    input: { key: 'admin.aiOrderingEval.trace.input', fallback: 'Input' },
    assistant_previous: {
      key: 'admin.aiOrderingEval.trace.assistantPrevious',
      fallback: 'The assistant’s previous step',
    },
    tool_result: {
      key: 'admin.aiOrderingEval.trace.toolResult',
      fallback: 'Tool result',
    },
  };

/** By id: the server names the built-in rules in English only. */
export const EVAL_BUILT_IN_RULE_LABELS: Partial<Record<string, Message>> = {
  complete: {
    key: 'admin.aiOrderingEval.builtInRule.complete',
    fallback: 'Plain order',
  },
  sold_out: {
    key: 'admin.aiOrderingEval.builtInRule.soldOut',
    fallback: 'Order a sold-out item',
  },
  items_1_2: {
    key: 'admin.aiOrderingEval.builtInRule.items12',
    fallback: '1–2 items',
  },
  items_3_5: {
    key: 'admin.aiOrderingEval.builtInRule.items35',
    fallback: '3–5 items',
  },
  items_6_10: {
    key: 'admin.aiOrderingEval.builtInRule.items610',
    fallback: '6–10 items',
  },
  all_at_once: {
    key: 'admin.aiOrderingEval.builtInRule.allAtOnce',
    fallback: 'All at once',
  },
  one_by_one: {
    key: 'admin.aiOrderingEval.builtInRule.oneByOne',
    fallback: 'One by one',
  },
  exact_names: {
    key: 'admin.aiOrderingEval.builtInRule.exactNames',
    fallback: 'Exact names',
  },
  casual_names: {
    key: 'admin.aiOrderingEval.builtInRule.casualNames',
    fallback: 'Casual names',
  },
  polite: {
    key: 'admin.aiOrderingEval.builtInRule.polite',
    fallback: 'Polite',
  },
  brief: { key: 'admin.aiOrderingEval.builtInRule.brief', fallback: 'Brief' },
  chatty: {
    key: 'admin.aiOrderingEval.builtInRule.chatty',
    fallback: 'Chatty',
  },
  say_all: {
    key: 'admin.aiOrderingEval.builtInRule.sayAll',
    fallback: 'Say options up front',
  },
  wait_to_be_asked: {
    key: 'admin.aiOrderingEval.builtInRule.waitToBeAsked',
    fallback: 'Wait to be asked about options',
  },
  clear_and_restart: {
    key: 'admin.aiOrderingEval.builtInRule.clearAndRestart',
    fallback: 'Clear and start over',
  },
  replace_item: {
    key: 'admin.aiOrderingEval.builtInRule.replaceItem',
    fallback: 'Replace an item',
  },
  remove_item: {
    key: 'admin.aiOrderingEval.builtInRule.removeItem',
    fallback: 'Remove an item',
  },
  one_more_one_less: {
    key: 'admin.aiOrderingEval.builtInRule.oneMoreOneLess',
    fallback: 'One more, then one less',
  },
  set_quantity: {
    key: 'admin.aiOrderingEval.builtInRule.setQuantity',
    fallback: 'Set a new quantity',
  },
  change_option: {
    key: 'admin.aiOrderingEval.builtInRule.changeOption',
    fallback: 'Change an option',
  },
  insert_question: {
    key: 'admin.aiOrderingEval.builtInRule.insertQuestion',
    fallback: 'Ask a question mid-order',
  },
};

export const EVAL_BUILT_IN_GROUP_LABELS: Partial<Record<string, Message>> = {
  orders: {
    key: 'admin.aiOrderingEval.builtInGroup.orders',
    fallback: 'Orders',
  },
  order_size: {
    key: 'admin.aiOrderingEval.builtInGroup.orderSize',
    fallback: 'Order size',
  },
  delivery: {
    key: 'admin.aiOrderingEval.builtInGroup.delivery',
    fallback: 'Delivery',
  },
  naming: {
    key: 'admin.aiOrderingEval.builtInGroup.naming',
    fallback: 'Naming',
  },
  tone: { key: 'admin.aiOrderingEval.builtInGroup.tone', fallback: 'Tone' },
  options: {
    key: 'admin.aiOrderingEval.builtInGroup.options',
    fallback: 'Options',
  },
  changes: {
    key: 'admin.aiOrderingEval.builtInGroup.changes',
    fallback: 'Changes of mind',
  },
};
