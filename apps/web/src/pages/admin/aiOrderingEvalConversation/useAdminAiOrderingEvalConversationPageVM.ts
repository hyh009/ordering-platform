import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { useStore } from 'zustand';

import { useAppTranslation } from '@/app/i18n';
import { createEvalConversationDetailRuntime } from '@/features/admin/aiOrderingEval/conversations/detail/runtime';
import {
  buildEvalMenuNames,
  buildEvalTraceView,
  toEvalCartLineViews,
  toEvalCartOutcome,
  toEvalChatTurns,
  toEvalConversationNotice,
  toEvalGoalView,
} from '@/models/aiOrderingEval';
import { languageToLocale } from '@/models/metadata';

import { createAiOrderingEvalConversationPageCommands } from './aiOrderingEvalConversationPage.commands';
import { useEvalGradeEditor } from './useEvalGradeEditor';

function createContext() {
  const { actions, store } = createEvalConversationDetailRuntime();

  return {
    commands: createAiOrderingEvalConversationPageCommands(actions),
    store,
  };
}

export function useAdminAiOrderingEvalConversationPageVM() {
  const [{ commands, store }] = useState(createContext);
  const { language } = useAppTranslation();
  const locale = languageToLocale(language);
  const params = useParams<{ runId: string; conversationId: string }>();
  const runId = params.runId ?? '';
  const conversationId = params.conversationId ?? '';

  const storedRun = useStore(store, (state) => state.run);
  const stored = useStore(store, (state) => state.conversation);
  const isLoading = useStore(store, (state) => state.isLoading);
  const error = useStore(store, (state) => state.error);
  const conversation = stored?.id === conversationId ? stored : null;
  const run = storedRun?.id === runId ? storedRun : null;

  // A selection belongs to the conversation it was made in.
  const [selection, setSelection] = useState<{
    conversationId: string;
    turnNumber: number;
  } | null>(null);
  const selectedTurn =
    selection?.conversationId === conversationId ? selection.turnNumber : null;

  const load = useCallback(async () => {
    await commands.loadConversation(runId, conversationId);
  }, [commands, conversationId, runId]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectTurn = useCallback(
    (turnNumber: number | null) => {
      setSelection(turnNumber === null ? null : { conversationId, turnNumber });
    },
    [conversationId],
  );

  const view = useMemo(() => {
    if (!run || !conversation) return null;

    // Names in the reader's language; guest and assistant text stays as said.
    const names = buildEvalMenuNames(run.menu, locale);
    const trace = buildEvalTraceView({
      trace: conversation.trace,
      simulatorTrace: conversation.simulatorTrace,
      invalidOutputs: conversation.invalidOutputs,
      promptPreludes: run.promptPreludes,
      brief: conversation.brief,
    });
    const turns = toEvalChatTurns(conversation.turns, names, {
      invalidOutputs: conversation.invalidOutputs,
      tracedTurns: trace.map((turn) => turn.turnNumber),
    });
    const outcome = toEvalCartOutcome(conversation);

    return {
      names,
      turns,
      trace,
      goal: toEvalGoalView(conversation.goal, names),
      finalCart:
        outcome.kind === 'unavailable'
          ? { kind: outcome.kind }
          : {
              kind: outcome.kind,
              lines: toEvalCartLineViews(outcome.cart, names),
            },
      expectedCart: conversation.expectedFinalCart
        ? toEvalCartLineViews(conversation.expectedFinalCart, names)
        : null,
    };
  }, [conversation, locale, run]);

  const problemTypes = run?.problemTypes ?? [];
  const editor = useEvalGradeEditor({
    commands,
    runId,
    conversation,
    problemTypes,
  });
  // For the problem form: the run's menu, each product once.
  const products = useMemo(() => {
    if (!run) return [];

    const names = buildEvalMenuNames(run.menu, locale);
    const ids = new Set(
      run.menu.groups.flatMap((group) => group.products.map(({ id }) => id)),
    );

    return [...ids].map((id) => ({ id, name: names.product(id) }));
  }, [locale, run]);

  return {
    runId,
    conversation,
    problemTypes,
    products,
    ...editor,
    notice:
      conversation && run
        ? toEvalConversationNotice(conversation.status, run.status)
        : null,
    view,
    selectedTurn,
    selectTurn,
    isLoading,
    error,
    retry: load,
  };
}
