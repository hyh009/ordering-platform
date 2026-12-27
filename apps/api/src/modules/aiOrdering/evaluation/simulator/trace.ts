/**
 * The assistant's model calls, turned into plain JSON for the record.
 *
 * Built from the same observer the debug text file reads, so the record shows
 * exactly what crossed the provider boundary: ids appear as the short codes
 * the model reads and writes.
 */

import { renderAiOrderingMessageText } from '@src/modules/aiOrdering/runtime/debugTrace';
import { readAiOrderingTokenUsage } from '@src/modules/aiOrdering/runtime/tokenUsage';

import type { BaseMessage } from '@langchain/core/messages';
import type {
  SimulatorModelCall,
  SimulatorTraceMessage,
} from '@src/modules/aiOrdering/evaluation/simulator/types';
import type { AiOrderingModelCallTrace } from '@src/modules/aiOrdering/runtime/debugTrace';

export function toTraceMessage(message: BaseMessage): SimulatorTraceMessage {
  const toolCalls =
    (message as { tool_calls?: { name: string; args: unknown }[] })
      .tool_calls ?? [];
  const toolCallId = (message as { tool_call_id?: unknown }).tool_call_id;

  return {
    role: message.getType(),
    content: renderAiOrderingMessageText(message.content),
    ...(toolCalls.length > 0
      ? { toolCalls: toolCalls.map(({ name, args }) => ({ name, args })) }
      : {}),
    ...(typeof toolCallId === 'string' ? { toolCallId } : {}),
  };
}

export function toSimulatorModelCall(
  trace: AiOrderingModelCallTrace,
): SimulatorModelCall {
  const usage = readAiOrderingTokenUsage(trace.output);

  return {
    callNumber: trace.callNumber,
    toolNames: [...trace.toolNames],
    messages: trace.messages.map(toTraceMessage),
    ...(trace.output !== undefined
      ? { output: toTraceMessage(trace.output) }
      : {}),
    ...(trace.error !== undefined
      ? {
          error:
            trace.error instanceof Error
              ? `${trace.error.name}: ${trace.error.message}`
              : String(trace.error),
        }
      : {}),
    ...(usage ? { usage } : {}),
  };
}
