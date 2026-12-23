import { randomUUID } from 'node:crypto';

import { MemorySaver } from '@langchain/langgraph';
import { createSimulatorMemoryCart } from '@src/modules/aiOrdering/evaluation/simulator/memoryCart';
import { createSimulatorMemoryConversations } from '@src/modules/aiOrdering/evaluation/simulator/memoryConversations';
import { toSimulatorModelCall } from '@src/modules/aiOrdering/evaluation/simulator/trace';
import { createInMemoryAiOrderingRateLimiter } from '@src/modules/aiOrdering/rateLimit';
import { storeRepository } from '@src/repositories/store/repository';
import { createAiOrderingService } from '@src/services/aiOrdering.service';
import { publicStoreService } from '@src/services/publicStore.service';
import { ERROR_CODES } from '@src/utils/errorCode.js';
import { NotFoundError } from '@src/utils/errors';

import type {
  AiOrderingOperation,
  PublicMenuDto,
  SupportedLocale,
} from '@repo/shared';
import type { StoreEntity } from '@src/models/store/model';
import type { AiOrderingRuntime } from '@src/modules/aiOrdering';
import type {
  SimulatorAssistantPort,
  SimulatorModelCall,
} from '@src/modules/aiOrdering/evaluation/simulator/types';
import type { AiOrderingServiceDeps } from '@src/services/aiOrdering.service';

/**
 * The store and menu one batch of simulated conversations runs against.
 *
 * Read once per batch, so every conversation in it sees the same menu even if
 * the merchant edits theirs mid-run.
 */
export type AiOrderingEvalStoreSnapshot = {
  store: StoreEntity;
  menu: PublicMenuDto;
};

export type AiOrderingSimulatorAssistantInput = {
  snapshot: AiOrderingEvalStoreSnapshot;
  runtime: AiOrderingRuntime;
  /** The guest's interface language: the goal's locale. */
  locale: SupportedLocale;
  newId?: (prefix: string) => string;
  now?: () => Date;
};

export type AiOrderingEvalServiceDeps = {
  findStore: (storeId: string) => Promise<StoreEntity | null>;
  getPublicMenu: (storeId: string) => Promise<PublicMenuDto>;
};

/**
 * Real requests per minute one simulated guest may make. The guard exists for
 * public guests; a simulated one is bounded by its turn budget instead.
 */
const SIMULATOR_REQUESTS_PER_WINDOW = 1_000;

/** Runs simulated guests against the real ordering assistant. */
export class AiOrderingEvalService {
  constructor(private readonly deps: AiOrderingEvalServiceDeps) {}

  /** Reads a real store and its public menu. Writes nothing. */
  public async loadStoreSnapshot(
    storeId: string,
  ): Promise<AiOrderingEvalStoreSnapshot> {
    const store = await this.deps.findStore(storeId);

    if (!store) {
      throw new NotFoundError('Store not found', ERROR_CODES.STORE_NOT_FOUND);
    }

    return { store, menu: await this.deps.getPublicMenu(storeId) };
  }

  /**
   * The simulator's assistant port on top of the real AI ordering service,
   * for one conversation.
   *
   * Reads are the snapshot and the given runtime; every write — the
   * conversation, the cart, the paused runs, the rate limit — is held in
   * memory, so nothing reaches production collections or a real cart.
   *
   * The service takes no abort signal: a call past the runner's deadline is
   * left to finish on its own, bounded by the runtime's turn budget. Each run
   * gets its own service with its own trace, so a late call never lands in the
   * next run's trace.
   */
  public createSimulatorAssistant(
    input: AiOrderingSimulatorAssistantInput,
  ): SimulatorAssistantPort {
    const newId = input.newId ?? ((prefix) => `${prefix}-${randomUUID()}`);
    const now = input.now ?? (() => new Date());
    const { store, menu } = input.snapshot;
    const claims = {
      storeId: store.id,
      cartId: newId('sim-cart'),
      participantId: newId('sim-guest'),
    };
    const cart = createSimulatorMemoryCart({
      menu,
      cartId: claims.cartId,
      storeId: store.id,
      participantId: claims.participantId,
      serviceFeeRate: store.operation.serviceFeeRate,
      newId,
      now,
    });
    const checkpointer = new MemorySaver();
    // Shared by every run of this conversation; only the observer differs.
    const shared: Omit<AiOrderingServiceDeps, 'observeModelCalls'> = {
      conversations: createSimulatorMemoryConversations({ newId, now }),
      findStore: async (storeId) => (storeId === store.id ? store : null),
      getPublicMenu: async () => menu,
      getGuestCart: async () => cart.get(),
      addCartItem: async (owner, request) =>
        cart.addItem(owner.participantId, request),
      updateCartItem: async (owner, itemId, request) =>
        cart.updateItem(owner.participantId, itemId, request),
      removeCartItem: async (owner, itemId) =>
        cart.removeItem(owner.participantId, itemId),
      resolveRuntime: () => input.runtime,
      getCheckpointer: async () => checkpointer,
      rateLimiter: createInMemoryAiOrderingRateLimiter({
        maxRequestsPerWindow: SIMULATOR_REQUESTS_PER_WINDOW,
        windowMs: 60_000,
      }),
      newId,
      now,
    };
    // What each proposal offered, so accepting it can keep every operation.
    const proposals = new Map<string, AiOrderingOperation[]>();
    let lastRunCalls: SimulatorModelCall[] = [];

    const startRun = () => {
      const calls: SimulatorModelCall[] = [];
      lastRunCalls = calls;

      return createAiOrderingService({
        ...shared,
        observeModelCalls: () => (trace) => {
          calls.push(toSimulatorModelCall(trace));
        },
      });
    };

    return {
      participantId: claims.participantId,

      async getCart() {
        return cart.get();
      },

      async send({ message, answer }) {
        const { response } = await startRun().sendMessage(claims, {
          message,
          locale: input.locale,
          ...(answer
            ? {
                responseToPromptId: answer.promptId,
                selectedOptionId: answer.optionId,
              }
            : {}),
        });

        if (response.type === 'proposal') {
          proposals.set(response.proposalId, response.operations);
        }

        return { response, cart: cart.get() };
      },

      async decideProposal({ proposalId, decision }) {
        const operations = proposals.get(proposalId);

        // The runner only decides proposals this port returned, so an unknown
        // id is a bug, not a refusal to pass off as one.
        if (!operations) {
          throw new Error(`Unknown proposal: ${proposalId}`);
        }

        const result = await startRun().decideProposal(claims, {
          proposalId,
          keptOperationIds:
            decision === 'accept'
              ? operations.map((operation) => operation.operationId)
              : [],
          locale: input.locale,
        });

        return {
          ...(result.reply !== undefined ? { reply: result.reply } : {}),
          cart: cart.get(),
        };
      },

      takeTrace() {
        const calls = lastRunCalls;
        lastRunCalls = [];
        return calls;
      },
    };
  }
}

export function createAiOrderingEvalService(
  overrides: Partial<AiOrderingEvalServiceDeps> = {},
): AiOrderingEvalService {
  return new AiOrderingEvalService({
    findStore: (storeId) => storeRepository.findById(storeId),
    getPublicMenu: (storeId) => publicStoreService.getPublicMenu(storeId),
    ...overrides,
  });
}

export const aiOrderingEvalService = createAiOrderingEvalService();
