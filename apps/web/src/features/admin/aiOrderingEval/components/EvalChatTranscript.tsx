import { ShoppingCart } from 'lucide-react';

import { useAppTranslation } from '@/app/i18n';
import { AI_ORDERING_UNANSWERED_REASON_LABELS } from '@/models/aiOrdering';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { cn } from '@/shared/utils/cn';

import { EvalCard } from './EvalCard';
import { EvalCartLines } from './EvalCartLines';
import { EvalBubble } from './EvalSpeaker';

import type {
  EvalAssistantResponse,
  EvalChatItem,
  EvalChatTurn,
  EvalMenuNames,
} from '@/models/aiOrderingEval';

/**
 * The conversation as the guest saw it, one card per turn. Shows no prompt or
 * tool call: those are `EvalTracePanel`'s alone.
 */
export function EvalChatTranscript({
  turns,
  names,
  selectedTurn,
  onSelectTurn,
}: {
  turns: EvalChatTurn[];
  names: EvalMenuNames;
  selectedTurn: number | null;
  onSelectTurn: (turnNumber: number) => void;
}) {
  const { tDefault } = useAppTranslation();

  if (turns.length === 0) {
    return (
      <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground shadow-sm">
        {tDefault(
          'common.aiOrdering.conversationEmpty',
          'This conversation has no turns.',
        )}
      </p>
    );
  }

  return (
    <ol className="space-y-4">
      {turns.map((turn) => {
        const isSelected = turn.turnNumber === selectedTurn;

        return (
          <li key={turn.turnNumber}>
            <EvalCard
              className={cn(
                'text-sm',
                isSelected && 'border-primary ring-2 ring-primary',
              )}
              title={tDefault(
                'admin.aiOrderingEval.chat.turn',
                'Turn {{number}}',
                { number: turn.turnNumber },
              )}
              action={
                <Button
                  aria-pressed={isSelected}
                  size="sm"
                  type="button"
                  variant={isSelected ? 'default' : 'outline'}
                  onClick={() => {
                    onSelectTurn(turn.turnNumber);
                  }}
                >
                  {isSelected
                    ? tDefault(
                        'admin.aiOrderingEval.chat.showingCalls',
                        'Showing prompt and answers',
                      )
                    : tDefault(
                        'admin.aiOrderingEval.chat.showCalls',
                        'See prompt and model answers',
                      )}
                </Button>
              }
            >
              <div className="space-y-3">
                {turn.items.map((item, index) => (
                  <ChatItem key={index} item={item} names={names} />
                ))}
              </div>

              {turn.retries > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {tDefault(
                    'admin.aiOrderingEval.chat.retries',
                    'The guest retried {{count}} time(s)',
                    { count: turn.retries },
                  )}
                </p>
              ) : null}

              {turn.cartAfter ? (
                <div className="flex items-start gap-2 rounded-lg bg-muted p-3 text-xs">
                  <ShoppingCart aria-hidden className="h-4 w-4 shrink-0" />
                  <div>
                    <p className="mb-1 font-medium">
                      {tDefault(
                        'admin.aiOrderingEval.chat.cartAfter',
                        'Cart after this turn',
                      )}
                    </p>
                    <EvalCartLines lines={turn.cartAfter} />
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {tDefault(
                    'admin.aiOrderingEval.chat.stoppedHere',
                    'The run stopped during this turn.',
                  )}
                </p>
              )}
            </EvalCard>
          </li>
        );
      })}
    </ol>
  );
}

function ChatItem({
  item,
  names,
}: {
  item: EvalChatItem;
  names: EvalMenuNames;
}) {
  const { tDefault } = useAppTranslation();

  switch (item.kind) {
    case 'guest':
      return (
        <EvalBubble speaker="guest">
          <p className="whitespace-pre-wrap">{item.text}</p>
          {item.answered ? null : (
            <Badge variant="destructive">
              {tDefault('admin.aiOrderingEval.chat.unanswered', 'No reply')}
            </Badge>
          )}
        </EvalBubble>
      );

    case 'unusable':
      return (
        <EvalBubble
          className="border-destructive bg-destructive/10"
          speaker="guest"
        >
          <p className="font-medium text-destructive">
            {tDefault(
              'admin.aiOrderingEval.chat.unusable',
              'This reply could not be used',
            )}
          </p>
          <p className="whitespace-pre-wrap">
            {item.text ||
              tDefault('admin.aiOrderingEval.chat.emptyReply', '(empty reply)')}
          </p>
          <p className="text-xs text-muted-foreground">{item.reason}</p>
        </EvalBubble>
      );

    case 'button':
      return (
        <EvalBubble speaker="guest">
          <p className="text-xs text-muted-foreground">
            {tDefault('admin.aiOrderingEval.chat.pressed', 'Pressed a button')}
          </p>
          <p>{item.label}</p>
        </EvalBubble>
      );

    case 'assistant':
      return (
        <EvalBubble speaker="assistant">
          <AssistantReply response={item.response} names={names} />
        </EvalBubble>
      );

    case 'decision':
      return (
        <>
          <EvalBubble speaker="guest">
            <p className="font-medium">
              {item.decision === 'accept'
                ? tDefault(
                    'admin.aiOrderingEval.chat.accepted',
                    'Accepted the proposal',
                  )
                : tDefault(
                    'admin.aiOrderingEval.chat.rejected',
                    'Rejected the proposal',
                  )}
            </p>
            {item.choices.length > 0 ? (
              <ul className="text-xs">
                {item.choices.map((choice, index) => (
                  <li key={index}>
                    {choice.operation}: {choice.modifier} →{' '}
                    {choice.options.join(', ') || '—'}
                  </li>
                ))}
              </ul>
            ) : null}
          </EvalBubble>
          {item.reply ? (
            <EvalBubble speaker="assistant">
              <p className="whitespace-pre-wrap">{item.reply}</p>
            </EvalBubble>
          ) : null}
        </>
      );

    case 'decision_incomplete':
      return (
        <EvalBubble speaker="guest">
          <p className="font-medium">
            {item.decision === 'accept'
              ? tDefault(
                  'admin.aiOrderingEval.chat.acceptIncomplete',
                  'Chose to accept the proposal',
                )
              : tDefault(
                  'admin.aiOrderingEval.chat.rejectIncomplete',
                  'Chose to reject the proposal',
                )}
          </p>
          <Badge variant="destructive">
            {tDefault(
              'admin.aiOrderingEval.chat.notCompleted',
              'Not completed',
            )}
          </Badge>
        </EvalBubble>
      );

    case 'leave':
      return (
        <EvalBubble speaker="guest">
          <p>
            {tDefault(
              'admin.aiOrderingEval.chat.leave',
              'The guest wants to leave',
            )}
          </p>
        </EvalBubble>
      );

    case 'give_up':
      return (
        <EvalBubble speaker="guest">
          <p>
            {tDefault('admin.aiOrderingEval.chat.giveUp', 'The guest gave up')}
          </p>
        </EvalBubble>
      );

    case 'submit':
      return (
        <EvalBubble speaker="guest">
          <p>
            {tDefault(
              'admin.aiOrderingEval.chat.submit',
              'The guest submitted the order',
            )}
          </p>
        </EvalBubble>
      );

    case 'unsent':
      return (
        <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          {tDefault(
            'admin.aiOrderingEval.chat.unsent',
            'Written but not sent to the assistant',
          )}
          : <span className="whitespace-pre-wrap">{item.text}</span>
        </p>
      );

    case 'note':
      return (
        <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          {tDefault(
            'admin.aiOrderingEval.chat.note',
            "Guest's note (not sent to the assistant)",
          )}
          : <span className="whitespace-pre-wrap">{item.text}</span>
        </p>
      );

    case 'guard':
      return (
        <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
          {tDefault('admin.aiOrderingEval.chat.guard', 'Guard')}: {item.detail}
        </p>
      );
  }
}

function AssistantReply({
  response,
  names,
}: {
  response: EvalAssistantResponse;
  names: EvalMenuNames;
}) {
  const { tDefault } = useAppTranslation();

  return (
    <>
      <p className="whitespace-pre-wrap">{response.reply}</p>

      {response.type === 'choices' ? (
        <div>
          <p className="font-medium">{response.question}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {response.options.map((option) => (
              <Badge key={option.id} variant="outline">
                {option.label}
              </Badge>
            ))}
          </div>
        </div>
      ) : null}

      {response.type === 'products' ? (
        <div className="flex flex-wrap gap-1">
          {response.productIds.map((productId) => (
            <Badge key={productId} variant="outline">
              {names.product(productId)}
            </Badge>
          ))}
        </div>
      ) : null}

      {response.type === 'proposal' ? (
        <div className="rounded-lg bg-card p-3">
          <p className="text-xs text-muted-foreground">
            {response.confirmationRequired
              ? tDefault('admin.aiOrderingEval.chat.proposal', 'Proposal')
              : tDefault(
                  'admin.aiOrderingEval.chat.applied',
                  'Applied without confirmation',
                )}
          </p>
          <ul className="space-y-1">
            {response.operations.map((operation) => (
              <li key={operation.operationId}>
                {operation.type !== 'remove_own_item' && operation.choices ? (
                  <>
                    <p>
                      {operation.summaryWithoutChoices ?? operation.summary}
                    </p>
                    <ul className="ml-3 text-xs text-muted-foreground">
                      {operation.choices.map((choice) => (
                        <li key={choice.modifierId}>
                          {choice.label}:{' '}
                          {choice.options
                            .filter((option) =>
                              choice.selectedOptionIds.includes(
                                option.optionId,
                              ),
                            )
                            .map((option) => option.label)
                            .join(', ') ||
                            tDefault(
                              'admin.aiOrderingEval.chat.notChosen',
                              'not chosen',
                            )}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>{operation.summary}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {response.type === 'unanswered' ? (
        <Badge variant="outline">
          {tDefault(
            AI_ORDERING_UNANSWERED_REASON_LABELS[response.reason].key,
            AI_ORDERING_UNANSWERED_REASON_LABELS[response.reason].fallback,
          )}
        </Badge>
      ) : null}
    </>
  );
}
