/**
 * Which way the guest is told to choose options on each card of one
 * conversation: on the card (`click`), by typing to the assistant (`talk`), or
 * either.
 *
 * A run that alternates takes turns between the two over the cards with a
 * required choice open; a card with none is left to the guest (`either`). A
 * card keeps its style however often it is shown, and where the turns start
 * depends on the goal and its seed, so conversations do not all start alike.
 */

import { createSeededRandom } from '@src/modules/aiOrdering/evaluation/simulator/brief';
import { hasOpenRequiredChoice } from '@src/modules/aiOrdering/evaluation/simulator/card';

import type { AiOrderingEvalPickMode } from '@repo/shared';
import type { ProposalCard } from '@src/modules/aiOrdering/evaluation/simulator/card';

export type SimulatorCardStyle = 'click' | 'talk' | 'either';

/** FNV-1a: spreads ids and seeds that differ by one. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;

  for (const character of text) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193);
  }

  return hash >>> 0;
}

export function createCardStyles(
  mode: AiOrderingEvalPickMode,
  goal: { id: string; seed: number },
): (proposalId: string, card: ProposalCard) => SimulatorCardStyle {
  const styles = new Map<string, 'click' | 'talk'>();
  const random = createSeededRandom(hashOf(`${goal.id}:${goal.seed}`));
  let next: 'click' | 'talk' = random() < 0.5 ? 'click' : 'talk';

  return (proposalId, card) => {
    if (mode !== 'alternate') {
      return mode;
    }

    if (!hasOpenRequiredChoice(card)) {
      return 'either';
    }

    let style = styles.get(proposalId);

    if (!style) {
      style = next;
      next = next === 'click' ? 'talk' : 'click';
      styles.set(proposalId, style);
    }

    return style;
  };
}
