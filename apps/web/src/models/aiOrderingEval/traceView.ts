/**
 * The stored model calls of one conversation as the steps of each turn. Text
 * stored once (a prompt prelude on the run, the guest's brief on the
 * conversation) is put back at the message that points at it.
 */

import type {
  EvalCallUsage,
  EvalConversationDetail,
  EvalPromptPrelude,
} from './types';

type AssistantMessage = NonNullable<
  EvalConversationDetail['trace']
>[number]['calls'][number]['messages'][number];
type GuestMessage = NonNullable<
  EvalConversationDetail['simulatorTrace']
>[number]['calls'][number]['messages'][number];
type InvalidOutput = EvalConversationDetail['invalidOutputs'][number];

/** What a sent message is to a reader, in place of its stored role. */
export type EvalTraceMessageLabel =
  | 'guest_brief'
  | 'guest_screen'
  | 'guest_previous'
  | 'system_note'
  | 'assistant_instructions'
  | 'store_data'
  | 'input'
  | 'assistant_previous'
  | 'tool_result';

export type EvalTraceOutputView = {
  content?: string;
  toolCalls: { name: string; args: string }[];
};

export type EvalTraceMessageView = EvalTraceOutputView & {
  label: EvalTraceMessageLabel;
  /** A long text stored once. `text` is absent when the record lacks it. */
  stored?: { text?: string };
};

export type EvalTraceCallView = {
  callNumber: number;
  toolNames: string[];
  messages: EvalTraceMessageView[];
  output?: EvalTraceOutputView;
  error?: string;
  /** Why the guest's reply in this call could not be used. */
  invalidReason?: string;
  usage?: EvalCallUsage;
};

export type EvalTraceStepView =
  /** `unmatched` are unusable replies whose call is not in the trace. */
  | { kind: 'guest'; calls: EvalTraceCallView[]; unmatched: InvalidOutput[] }
  | { kind: 'send' | 'decide'; calls: EvalTraceCallView[] };

export type EvalTraceTurnView = {
  turnNumber: number;
  /** In the order they happened: the guest, then each assistant run. */
  steps: EvalTraceStepView[];
};

export function buildEvalTraceView(input: {
  trace: EvalConversationDetail['trace'];
  simulatorTrace: EvalConversationDetail['simulatorTrace'];
  invalidOutputs: EvalConversationDetail['invalidOutputs'];
  promptPreludes: EvalPromptPrelude[];
  brief: string | undefined;
}): EvalTraceTurnView[] {
  const storedText = (message: AssistantMessage & GuestMessage) => {
    if (message.ref === 'brief') return { text: input.brief };
    if (!message.prelude) return undefined;

    const { hash, part } = message.prelude;
    const prelude = input.promptPreludes.find((item) => item.hash === hash);

    return {
      text:
        part === 'core_instructions'
          ? prelude?.coreInstructions
          : prelude?.storeData,
    };
  };

  const toOutput = (
    message: AssistantMessage & GuestMessage,
  ): EvalTraceOutputView => ({
    ...(message.content !== undefined ? { content: message.content } : {}),
    toolCalls: (message.toolCalls ?? []).map((call) => ({
      name: call.name,
      args: JSON.stringify(call.args, null, 2) ?? '',
    })),
  });

  const toMessage = (
    message: AssistantMessage & GuestMessage,
    label: EvalTraceMessageLabel,
  ): EvalTraceMessageView => {
    const stored = storedText(message);

    return {
      ...toOutput(message),
      label,
      ...(stored ? { stored } : {}),
    };
  };

  // The guest is sent its brief, then the screen; a retry adds its own reply
  // and a note about what was wrong with it.
  const toGuestMessages = (messages: GuestMessage[]) => {
    let hasReplied = false;

    return messages.map((message) => {
      if (message.role === 'ai') hasReplied = true;

      return toMessage(
        message,
        message.role === 'system'
          ? 'guest_brief'
          : message.role === 'ai'
            ? 'guest_previous'
            : hasReplied
              ? 'system_note'
              : 'guest_screen',
      );
    });
  };

  // The assistant's context, history, guest message and repair notes all go as
  // `human`, so only the stored texts can be told apart.
  const assistantLabel = (message: AssistantMessage): EvalTraceMessageLabel => {
    if (message.prelude?.part === 'store_data') return 'store_data';
    if (message.prelude || message.role === 'system') {
      return 'assistant_instructions';
    }
    if (message.role === 'ai') return 'assistant_previous';

    return message.role === 'tool' ? 'tool_result' : 'input';
  };

  const turnNumbers = [
    ...new Set(
      [
        ...(input.simulatorTrace ?? []),
        ...(input.trace ?? []),
        ...input.invalidOutputs,
      ].map((item) => item.turnNumber),
    ),
  ].sort((a, b) => a - b);

  return turnNumbers.map((turnNumber) => {
    const invalid = input.invalidOutputs.filter(
      (output) => output.turnNumber === turnNumber,
    );
    const guestCalls = (input.simulatorTrace ?? [])
      .filter((turn) => turn.turnNumber === turnNumber)
      .flatMap((turn) => turn.calls)
      .map((call): EvalTraceCallView => {
        const reason = invalid.find(
          (output) => output.attempt === call.callNumber,
        )?.error;

        return {
          callNumber: call.callNumber,
          toolNames: [],
          messages: toGuestMessages(call.messages),
          ...(call.output ? { output: toOutput(call.output) } : {}),
          ...(call.error !== undefined ? { error: call.error } : {}),
          ...(reason !== undefined ? { invalidReason: reason } : {}),
          ...(call.usage ? { usage: call.usage } : {}),
        };
      });
    const unmatched = invalid.filter(
      (output) =>
        !guestCalls.some((call) => call.callNumber === output.attempt),
    );
    const assistantSteps = (input.trace ?? [])
      .filter((run) => run.turnNumber === turnNumber)
      .map(
        (run): EvalTraceStepView => ({
          kind: run.run,
          calls: run.calls.map((call) => ({
            callNumber: call.callNumber,
            toolNames: call.toolNames,
            messages: call.messages.map((message) =>
              toMessage(message, assistantLabel(message)),
            ),
            ...(call.output ? { output: toOutput(call.output) } : {}),
            ...(call.error !== undefined ? { error: call.error } : {}),
            ...(call.usage ? { usage: call.usage } : {}),
          })),
        }),
      );

    return {
      turnNumber,
      steps: [
        ...(guestCalls.length > 0 || unmatched.length > 0
          ? [{ kind: 'guest' as const, calls: guestCalls, unmatched }]
          : []),
        ...assistantSteps,
      ],
    };
  });
}
