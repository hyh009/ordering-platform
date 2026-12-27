import { randomInt, randomUUID } from 'node:crypto';

import { MemorySaver } from '@langchain/langgraph';
import { env } from '@src/config/env';
import { resolveAiOrderingRuntime } from '@src/modules/aiOrdering';
import { generateGoals } from '@src/modules/aiOrdering/evaluation/generator';
import { createSimulatorCartEntity } from '@src/modules/aiOrdering/evaluation/simulator/cart';
import {
  SimulatorConversationFull,
  SimulatorDecisionRefused,
} from '@src/modules/aiOrdering/evaluation/simulator/errors';
import { toSimulatorModelCall } from '@src/modules/aiOrdering/evaluation/simulator/trace';
import { createInMemoryAiOrderingRateLimiter } from '@src/modules/aiOrdering/rateLimit';
import {
  readAiOrderingProviderConnection,
  resolveAiOrderingProvider,
} from '@src/modules/aiOrdering/runtime/providers';
import { createMemoryAiOrderingRepository } from '@src/repositories/aiOrdering/repository';
import { createMemoryCartRepository } from '@src/repositories/cart/repository';
import {
  createMemoryProductRepository,
  productRepository,
} from '@src/repositories/product/repository';
import {
  createMemoryProductModifierRepository,
  productModifierRepository,
} from '@src/repositories/productModifier/repository';
import { storeRepository } from '@src/repositories/store/repository';
import { createAiOrderingService } from '@src/services/aiOrdering.service';
import { aiOrderingEvalRuleService } from '@src/services/aiOrderingEvalRule.service';
import { createGuestCartItemOperations } from '@src/services/guestOrdering.service';
import { publicStoreService } from '@src/services/publicStore.service';
import { ERROR_CODES } from '@src/utils/errorCode.js';
import {
  BadRequestError,
  NotFoundError,
  TooManyRequestsError,
} from '@src/utils/errors';

import type {
  AiOrderingEvalModelChoice,
  AiOrderingEvalRule,
  AiOrderingOperation,
  GenerateAiOrderingEvalGoalsRequest,
  GenerateAiOrderingEvalGoalsSuccessResponse,
  ListAiOrderingEvalModelsSuccessResponse,
  PublicMenuDto,
  SupportedLocale,
} from '@repo/shared';
import type { AiOrderingPromptPrelude } from '@src/models/aiOrdering/model';
import type { ProductEntity } from '@src/models/product/model';
import type { ProductModifierEntity } from '@src/models/productModifier/model';
import type { StoreEntity } from '@src/models/store/model';
import type { AiOrderingRuntime } from '@src/modules/aiOrdering';
import type {
  SimulatorAssistantPort,
  SimulatorModelCall,
} from '@src/modules/aiOrdering/evaluation/simulator/types';
import type { AiOrderingTextModel } from '@src/modules/aiOrdering/runtime/model';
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
  /** The seed one batch of goals is drawn from. */
  newSeed: () => number;
  /** The rules of the named groups, checked against the store. */
  selectRules: (
    storeId: string,
    groupIds?: string[],
  ) => Promise<AiOrderingEvalRule[]>;
};

/** The two models one batch runs on, and the route names they were picked by. */
export type AiOrderingEvalModels = {
  runtime: AiOrderingRuntime;
  simulatorModel: AiOrderingTextModel;
  choices: {
    assistant: AiOrderingEvalModelChoice;
    simulator: AiOrderingEvalModelChoice;
  };
};

export type AiOrderingEvalModelRequest = {
  assistant?: AiOrderingEvalModelChoice | undefined;
  simulator?: AiOrderingEvalModelChoice | undefined;
};

/**
 * The simulator's port, plus what the assistant recorded beside the turns: the
 * prompt preludes its model calls opened with.
 */
export type AiOrderingEvalAssistant = SimulatorAssistantPort & {
  readPromptPreludes(): Promise<AiOrderingPromptPrelude[]>;
};

/**
 * Real requests per minute one simulated guest may make. The guard exists for
 * public guests; a simulated one is bounded by its turn budget instead.
 */
const SIMULATOR_REQUESTS_PER_WINDOW = 1_000;

/** The models a run can use, offered when their route is configured. */
const EVAL_MODELS: AiOrderingEvalModelChoice[] = [
  { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
  { provider: 'bedrock-mantle', model: 'openai.gpt-oss-20b' },
  { provider: 'bedrock-mantle', model: 'openai.gpt-oss-120b' },
];

function defaultAssistantChoice(): AiOrderingEvalModelChoice {
  return {
    provider: env.AI_ORDERING_PROVIDER ?? '',
    model: env.AI_ORDERING_MODEL,
  };
}

/** The guest's own route, else the assistant's. */
function defaultSimulatorChoice(
  assistant: AiOrderingEvalModelChoice,
): AiOrderingEvalModelChoice {
  return {
    provider: process.env.AI_ORDERING_SIM_PROVIDER || assistant.provider,
    model: process.env.AI_ORDERING_SIM_MODEL || assistant.model,
  };
}

/** The assistant's runtime on this choice, or `null` if it cannot run. */
function assistantRuntime(
  choice: AiOrderingEvalModelChoice,
): AiOrderingRuntime | null {
  const connection = readAiOrderingProviderConnection(choice.provider, env);
  const runtime = resolveAiOrderingRuntime({
    versionId: env.AI_ORDERING_VERSION_ID,
    provider: choice.provider,
    apiKey: connection?.apiKey,
    baseUrl: connection?.baseUrl,
    region: connection?.region,
    modelName: choice.model,
  });

  return choice.model ? runtime : null;
}

/** The guest's route on this choice, or `null` if it cannot run. */
function simulatorRoute(choice: AiOrderingEvalModelChoice) {
  const provider = resolveAiOrderingProvider(choice.provider);
  const connection = provider?.adapter.readConnection(env);

  return provider && connection && choice.model
    ? { provider, connection }
    : null;
}

/** Draws goals for a store and runs them against the real assistant. */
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
   * A batch of simulated-guest goals testing the rules of the named groups on
   * the store's menu, with a new seed each time. No model call, nothing
   * written.
   */
  public async generateStoreGoals(
    request: GenerateAiOrderingEvalGoalsRequest,
  ): Promise<GenerateAiOrderingEvalGoalsSuccessResponse['data']> {
    const { menu } = await this.loadStoreSnapshot(request.storeId);
    const config = {
      id: 'eval',
      seed: this.deps.newSeed(),
      cases: { sampled: request.count },
      locale: 'zh-TW' as const,
      rules: await this.deps.selectRules(request.storeId, request.groupIds),
    };
    const { goals, coverage } = generateGoals(config, menu, {
      includeSoldOut: request.includeSoldOut,
    });

    return { goals, coverage, menu };
  }

  /**
   * The models a run can be started with on this server, and what each side
   * runs on when the request names none.
   */
  public listModels(): ListAiOrderingEvalModelsSuccessResponse['data'] {
    const assistant = defaultAssistantChoice();
    const simulator = defaultSimulatorChoice(assistant);
    const models = new Map(
      [...EVAL_MODELS, assistant, simulator]
        .filter(
          ({ provider, model }) =>
            model && readAiOrderingProviderConnection(provider, env),
        )
        .map((choice) => [`${choice.provider}/${choice.model}`, choice]),
    );

    return {
      models: [...models.values()],
      defaults: {
        assistant: assistantRuntime(assistant) ? assistant : null,
        simulator: simulatorRoute(simulator) ? simulator : null,
      },
    };
  }

  /**
   * The assistant's runtime and the simulated guest's model.
   *
   * Either side may name its own provider route and model; what is left out
   * comes from the server's configuration. The assistant falls back to
   * `AI_ORDERING_PROVIDER` / `AI_ORDERING_MODEL`; the guest to
   * `AI_ORDERING_SIM_PROVIDER` / `AI_ORDERING_SIM_MODEL`, then to the
   * assistant's. The guest always runs at temperature 0. The guest's own route
   * is optional and read here only, so it is not part of the validated env.
   */
  public resolveModels(
    request: AiOrderingEvalModelRequest = {},
  ): AiOrderingEvalModels {
    const assistant = request.assistant ?? defaultAssistantChoice();
    const runtime = assistantRuntime(assistant);

    if (!runtime) {
      throw new BadRequestError(
        `The assistant has no configured route for ${assistant.provider || '(no provider)'}/${assistant.model || '(no model)'}`,
        ERROR_CODES.AI_ORDERING_EVAL_MODEL_UNAVAILABLE,
      );
    }

    const simulator = request.simulator ?? defaultSimulatorChoice(assistant);
    const route = simulatorRoute(simulator);

    if (!route) {
      throw new BadRequestError(
        `The simulated guest has no configured route for ${simulator.provider || '(no provider)'}/${simulator.model || '(no model)'}`,
        ERROR_CODES.AI_ORDERING_EVAL_MODEL_UNAVAILABLE,
      );
    }

    const { provider, connection } = route;

    return {
      runtime,
      simulatorModel: provider.adapter.createTextModel({
        ...connection,
        model: simulator.model,
        temperature: 0,
      }),
      choices: {
        assistant: { provider: runtime.provider, model: runtime.modelName },
        simulator: { provider: provider.id, model: simulator.model },
      },
    };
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
  ): AiOrderingEvalAssistant {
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
    const conversations = createMemoryAiOrderingRepository({ newId, now });
    // Shared by every run of this conversation; only the observer differs.
    const shared: Omit<AiOrderingServiceDeps, 'observeModelCalls'> = {
      conversations,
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
        const { response } = await startRun()
          .sendMessage(claims, {
            message,
            locale: input.locale,
            ...(answer
              ? {
                  responseToPromptId: answer.promptId,
                  selectedOptionId: answer.optionId,
                }
              : {}),
          })
          .catch((error: unknown) => {
            // By code: a rate limit is a 429 too, and is not this.
            if (
              error instanceof TooManyRequestsError &&
              error.code === ERROR_CODES.AI_ORDERING_CONVERSATION_FULL
            ) {
              throw new SimulatorConversationFull(error.message);
            }

            throw error;
          });

        if (response.type === 'proposal') {
          proposals.set(response.proposalId, response.operations);
        }

        return { response, cart: await cart.getGuestCart(claims) };
      },

      async decideProposal({ proposalId, decision, resolvedChoices }) {
        const operations = proposals.get(proposalId);

        // The runner only decides proposals this port returned, so an unknown
        // id is a bug, not a refusal to pass off as one.
        if (!operations) {
          throw new Error(`Unknown proposal: ${proposalId}`);
        }

        // Accepting keeps every operation on the card; rejecting keeps none.
        const result = await startRun()
          .decideProposal(claims, {
            proposalId,
            keptOperationIds:
              decision === 'accept'
                ? operations.map((operation) => operation.operationId)
                : [],
            ...(decision === 'accept' && resolvedChoices?.length
              ? { resolvedChoices }
              : {}),
            locale: input.locale,
          })
          .catch((error: unknown) => {
            // The runner checked the card before sending, so a refusal of the
            // choices is a defect in that check: the runner records it as its
            // own error, not as an assistant failure.
            if (
              error instanceof BadRequestError &&
              error.code === ERROR_CODES.AI_ORDERING_PROPOSAL_CHOICE_INVALID
            ) {
              throw new SimulatorDecisionRefused(error.message);
            }

            throw error;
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

      async readPromptPreludes() {
        const conversation = await conversations.findByParticipant(claims);
        return conversation?.promptPreludes ?? [];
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
    newSeed: () => randomInt(2 ** 31),
    selectRules: (storeId, groupIds) =>
      aiOrderingEvalRuleService.selectRules(storeId, groupIds),
    ...overrides,
  });
}

export const aiOrderingEvalService = createAiOrderingEvalService();
