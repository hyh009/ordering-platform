import { Bot, User } from 'lucide-react';

import { useAppTranslation } from '@/app/i18n';
import { cn } from '@/shared/utils/cn';

import type { ReactNode } from 'react';

type Speaker = 'guest' | 'assistant';

/** Colour backs up the icon and name, which every use shows. */
const STYLES = {
  guest: {
    icon: User,
    name: 'text-primary',
    bubble: 'ml-auto border-primary/30 bg-primary/10',
    edge: 'border-l-primary',
  },
  assistant: {
    icon: Bot,
    name: 'text-blue-700 dark:text-blue-300',
    bubble: 'mr-auto border-blue-500/30 bg-blue-500/10',
    edge: 'border-l-blue-500',
  },
} as const;

function SpeakerName({ speaker }: { speaker: Speaker }) {
  const { tDefault } = useAppTranslation();
  const { icon: Icon, name } = STYLES[speaker];

  return (
    <span className={cn('inline-flex items-center gap-1 font-medium', name)}>
      <Icon aria-hidden className="h-4 w-4 shrink-0" />
      {speaker === 'guest'
        ? tDefault('admin.aiOrderingEval.speaker.guest', 'Simulated guest')
        : tDefault(
            'admin.aiOrderingEval.speaker.assistant',
            'Ordering assistant',
          )}
    </span>
  );
}

/** A chat message under its speaker: the guest right, the assistant left. */
export function EvalBubble({
  speaker,
  className,
  children,
}: {
  speaker: Speaker;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <p
        className={cn(
          'text-xs',
          speaker === 'guest' ? 'text-right' : 'text-left',
        )}
      >
        <SpeakerName speaker={speaker} />
      </p>
      <div
        className={cn(
          'w-fit max-w-[85%] space-y-2 rounded-xl border px-3 py-2',
          STYLES[speaker].bubble,
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** One numbered step of a turn's model calls, with its speaker's colour. */
export function EvalSpeakerStep({
  speaker,
  number,
  title,
  children,
}: {
  speaker: Speaker;
  number: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li
      className={cn(
        'min-w-0 space-y-4 rounded-xl border border-l-4 border-border bg-card p-5 shadow-sm',
        STYLES[speaker].edge,
      )}
    >
      <h3 className="flex flex-wrap items-center gap-2 font-semibold">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs">
          {number}
        </span>
        <SpeakerName speaker={speaker} />
        <span>· {title}</span>
      </h3>
      {children}
    </li>
  );
}
