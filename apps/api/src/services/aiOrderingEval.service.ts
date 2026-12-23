import { randomUUID } from 'node:crypto';

import { MemorySaver } from '@langchain/langgraph';
import { createSimulatorCartEntity } from '@src/modules/aiOrdering/evaluation/simulator/cart';
import { toSimulatorModelCall } from '@src/modules/aiOrdering/evaluation/simulator/trace';
import { createInMemoryAiOrderingRateLimiter } from '@src/modules/aiOrdering/rateLimit';
import { createMemoryAiOrderingRepository } from '@src/repositories/aiOrdering/memory.repository';
import { createMemoryCartRepository } from '@src/repositories/cart/memory.repository';
import { createMemoryProductRepository } from '@src/repositories/product/memory.repository';
import { productRepository } from '@src/repositories/product/repository';
import { createMemoryProductModifierRepository } from '@src/repositories/productModifier/memory.repository';
import { productModifierRepository } from '@src/repositories/productModifier/repository';
import { storeRepository } from '@src/repositories/store/repository';
import { createAiOrderingService } from '@src/services/aiOrdering.service';
import { createGuestCartItemOperations } from '@src/services/guestOrdering.service';
import { publicStoreService } from '@src/services/publicStore.service';
import { ERROR_CODES } from '@src/utils/errorCode.js';
import { NotFoundError } from '@src/utils/errors';

import type {
  AiOrderingOperation,
  PublicMenuDto,
  SupportedLocale,
} from '@repo/shared';
import type { ProductEntity } from '@src/models/product/model';
import type { ProductModifierEntity } from '@src/models/productModifier/model';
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
  /** The product and modifier entities the cart prices against. */
  products: ProductEntity[];
  modifiers: ProductModifierEntity[];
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
  listProducts: (storeId: string) => Promise<ProductEntity[]>;
  listModifiers: (storeId: string) => Promise<ProductModifierEntity[]>;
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

    const [menu, products, modifiers] = await Promise.all([
      this.deps.getPublicMenu(storeId),
      this.deps.listProducts(storeId),
      this.deps.listModifiers(storeId),
    ]);

    return { store, menu, products, modifiers };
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
    // The real cart-item rules, on in-memory storage: the cart is created
    // here, and products and modifiers come from the batch snapshot.
    const cart = createGuestCartItemOperations({
      carts: createMemoryCartRepository({
        carts: [
          createSimulatorCartEntity({
            cartId: claims.cartId,
            storeId: store.id,
            organizationId: store.organizationId,
            participantId: claims.participantId,
            serviceFeeRate: store.operation.serviceFeeRate,
            now,
          }),
        ],
        now,
      }),
      products: createMemoryProductRepository(input.snapshot.products),
      modifiers: createMemoryProductModifierRepository(
        input.snapshot.modifiers,
      ),
      now,
      newItemId: () => newId('cart-item'),
    });
    const checkpointer = new MemorySaver();
    // Shared by every run of this conversation; only the observer differs.
    const shared: Omit<AiOrderingServiceDeps, 'observeModelCalls'> = {
      conversations: createMemoryAiOrderingRepository({ newId, now }),
      findStore: async (storeId) => (storeId === store.id ? store : null),
      getPublicMenu: async () => menu,
      getGuestCart: cart.getGuestCart,
      addCartItem: cart.addCartItem,
      updateCartItem: cart.updateCartItem,
      removeCartItem: cart.removeCartItem,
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
        return cart.getGuestCart(claims);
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

        return { response, cart: await cart.getGuestCart(claims) };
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
          cart: await cart.getGuestCart(claims),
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
    listProducts: (storeId) => productRepository.listByStore({ storeId }),
    listModifiers: (storeId) =>
      productModifierRepository.listByStore({ storeId }),
    ...overrides,
  });
}

export const aiOrderingEvalService = createAiOrderingEvalService();
