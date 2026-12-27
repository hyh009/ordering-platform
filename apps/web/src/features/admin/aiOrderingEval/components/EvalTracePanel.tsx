import { useAppTranslation } from '@/app/i18n';
import {
  EVAL_TRACE_MESSAGE_LABELS,
  formatEvalTokens,
} from '@/models/aiOrderingEval';

import { EvalSpeakerStep } from './EvalSpeaker';

import type {
  EvalTraceCallView,
  EvalTraceMessageView,
  EvalTraceOutputView,
  EvalTraceStepView,
  EvalTraceTurnView,
} from '@/models/aiOrderingEval';

const TEXT_CLASS =
  'max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3';

/** One turn's model calls. Takes only trace data, so it can be left out whole. */
export function EvalTracePanel({
  turn,
  hasUsage,
}: {
  turn: EvalTraceTurnView | undefined;
  /** Whether the conversation recorded usage; older ones did not. */
  hasUsage: boolean;
}) {
  const { tDefault } = useAppTranslation();

  if (!turn) {
    return (
      <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground shadow-sm">
        {tDefault(
          'admin.aiOrderingEval.trace.empty',
          'No model calls are stored for this turn. They are written when the conversation ends.',
        )}
      </p>
    );
  }

  return (
    <ol className="space-y-4 text-sm">
      {turn.steps.map((step, index) => (
        <Step key={index} hasUsage={hasUsage} number={index + 1} step={step} />
      ))}
    </ol>
  );
}

function Step({
  number,
  step,
  hasUsage,
}: {
  number: number;
  step: EvalTraceStepView;
  hasUsage: boolean;
}) {
  const { tDefault } = useAppTranslation();
  const title =
    step.kind === 'guest'
      ? tDefault('admin.aiOrderingEval.trace.guestStep', 'Deciding what to say')
      : step.kind === 'send'
        ? tDefault(
            'admin.aiOrderingEval.trace.sendStep',
            'Replying to the guest’s message',
          )
        : tDefault(
            'admin.aiOrderingEval.trace.decideStep',
            'Handling the answer to a proposal',
          );

  return (
    <EvalSpeakerStep
      number={number}
      speaker={step.kind === 'guest' ? 'guest' : 'assistant'}
      title={title}
    >
      {step.calls.map((call, index) => (
        <Call
          key={index}
          call={call}
          hasUsage={hasUsage}
          isNumbered={step.calls.length > 1}
        />
      ))}
      {step.kind === 'guest'
        ? step.unmatched.map((output) => (
            <div key={output.attempt} className="space-y-1">
              <Unusable reason={output.error} />
              <pre className={TEXT_CLASS}>{output.raw}</pre>
            </div>
          ))
        : null}
    </EvalSpeakerStep>
  );
}

function Call({
  call,
  isNumbered,
  hasUsage,
}: {
  call: EvalTraceCallView;
  isNumbered: boolean;
  hasUsage: boolean;
}) {
  const { tDefault } = useAppTranslation();

  return (
    <div className="space-y-2 not-first-of-type:border-t not-first-of-type:border-border not-first-of-type:pt-4">
      {isNumbered ? (
        <h4 className="font-medium text-muted-foreground">
          {tDefault('common.aiOrdering.modelTraceCall', 'Call {{number}}', {
            number: call.callNumber,
          })}
        </h4>
      ) : null}

      <p className="text-xs text-muted-foreground">
        {call.usage
          ? tDefault(
              'admin.aiOrderingEval.usage.tokens',
              'Input {{input}} · Output {{output}} tokens',
              {
                input: formatEvalTokens(call.usage.inputTokens),
                output: formatEvalTokens(call.usage.outputTokens),
              },
            )
          : hasUsage
            ? tDefault(
                'admin.aiOrderingEval.usage.noneReported',
                'No usage reported',
              )
            : tDefault(
                'admin.aiOrderingEval.usage.notRecorded',
                'Not recorded',
              )}
      </p>

      {call.invalidReason !== undefined ? (
        <Unusable reason={call.invalidReason} />
      ) : null}

      {call.output ? (
        <div className="space-y-1">
          <h5 className="font-semibold">
            {tDefault(
              'admin.aiOrderingEval.trace.modelSaid',
              'What the model answered',
            )}
          </h5>
          <Output output={call.output} />
        </div>
      ) : null}

      {call.error !== undefined ? (
        <pre className={`${TEXT_CLASS} text-destructive`}>{call.error}</pre>
      ) : null}

      <details>
        <summary className="cursor-pointer font-medium text-primary">
          {tDefault(
            'admin.aiOrderingEval.trace.prompt',
            'What was sent to the model (prompt), {{count}} messages',
            { count: call.messages.length },
          )}
        </summary>
        <div className="mt-3 space-y-3">
          {call.messages.map((message, index) => (
            <Message key={index} message={message} />
          ))}
        </div>
      </details>

      {call.toolNames.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          {tDefault('admin.aiOrderingEval.trace.toolsOffered', 'Tools')}:{' '}
          {call.toolNames.join(', ')}
        </p>
      ) : null}
    </div>
  );
}

function Unusable({ reason }: { reason: string }) {
  const { tDefault } = useAppTranslation();

  return (
    <p className="font-medium text-destructive">
      {tDefault('admin.aiOrderingEval.trace.unusable', 'Unusable: {{reason}}', {
        reason,
      })}
    </p>
  );
}

function Message({ message }: { message: EvalTraceMessageView }) {
  const { tDefault } = useAppTranslation();
  const label = EVAL_TRACE_MESSAGE_LABELS[message.label];

  return (
    <div className="space-y-1">
      <p className="font-medium text-muted-foreground">
        {tDefault(label.key, label.fallback)}
      </p>

      {message.stored ? (
        message.stored.text !== undefined ? (
          <details>
            <summary className="cursor-pointer text-muted-foreground">
              {tDefault(
                'admin.aiOrderingEval.trace.showText',
                'Show the full text',
              )}
            </summary>
            <pre className={`${TEXT_CLASS} mt-1`}>{message.stored.text}</pre>
          </details>
        ) : (
          <p className="text-muted-foreground">
            {tDefault(
              'admin.aiOrderingEval.trace.notStored',
              'This text is not stored.',
            )}
          </p>
        )
      ) : null}

      <Output output={message} />
    </div>
  );
}

/** A message's own text and the tools it calls. */
function Output({ output }: { output: EvalTraceOutputView }) {
  const { tDefault } = useAppTranslation();

  return (
    <>
      {output.content ? (
        <pre className={`${TEXT_CLASS} font-sans`}>{output.content}</pre>
      ) : null}
      {output.toolCalls.map((toolCall, index) => (
        <div key={index} className="space-y-1">
          <p className="font-medium">
            {tDefault(
              'admin.aiOrderingEval.trace.toolCall',
              'Calls the tool: {{name}}',
              { name: toolCall.name },
            )}
          </p>
          <pre className={`${TEXT_CLASS} font-mono text-xs`}>
            {toolCall.args}
          </pre>
        </div>
      ))}
    </>
  );
}
