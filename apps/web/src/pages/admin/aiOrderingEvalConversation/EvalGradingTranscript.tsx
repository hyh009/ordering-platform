import { useState } from 'react';

import { useAppTranslation } from '@/app/i18n';
import { EvalCard } from '@/features/admin/aiOrderingEval/components/EvalCard';
import { Button } from '@/shared/components/ui/button';

import type { EvalConversationDetail } from '@/models/aiOrderingEval';

/** What the grading model was sent and answered, behind a button. */
export function EvalGradingTranscript({
  transcript,
}: {
  transcript: EvalConversationDetail['gradingTranscript'];
}) {
  const { tDefault } = useAppTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const title = tDefault(
    'admin.aiOrderingEval.grading.transcript',
    'Grading prompt and answers',
  );

  return (
    <EvalCard
      title={title}
      action={
        transcript ? (
          <Button
            aria-expanded={isOpen}
            className="ml-auto"
            size="sm"
            type="button"
            variant="outline"
            onClick={() => {
              setIsOpen((open) => !open);
            }}
          >
            {isOpen
              ? tDefault('admin.aiOrderingEval.grading.hideTranscript', 'Hide')
              : tDefault('admin.aiOrderingEval.grading.showTranscript', 'Show')}
          </Button>
        ) : null
      }
    >
      {!transcript ? (
        <p className="text-sm text-muted-foreground">
          {tDefault(
            'admin.aiOrderingEval.grading.noTranscript',
            'Nothing stored. Grade the run again to record it.',
          )}
        </p>
      ) : isOpen ? (
        <div className="space-y-3 text-sm">
          <Block
            heading={tDefault(
              'admin.aiOrderingEval.grading.instructions',
              'Instructions',
            )}
            text={transcript.instructions}
          />
          <Block
            heading={tDefault(
              'admin.aiOrderingEval.grading.input',
              'This conversation, as sent',
            )}
            text={transcript.input}
          />
          {transcript.answers.map((answer, index) => (
            <Block
              key={index}
              heading={tDefault(
                'admin.aiOrderingEval.grading.answer',
                'Answer {{number}}',
                { number: index + 1 },
              )}
              text={answer}
            />
          ))}
          {transcript.answers.length === 0 ? (
            <p className="text-destructive">
              {tDefault(
                'admin.aiOrderingEval.grading.noAnswer',
                'The model returned no answer.',
              )}
            </p>
          ) : null}
        </div>
      ) : null}
    </EvalCard>
  );
}

function Block({ heading, text }: { heading: string; text: string }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-1 font-medium">{heading}</h3>
      <pre className="max-h-96 overflow-auto rounded-lg bg-muted p-3 text-xs wrap-anywhere whitespace-pre-wrap">
        {text}
      </pre>
    </div>
  );
}
