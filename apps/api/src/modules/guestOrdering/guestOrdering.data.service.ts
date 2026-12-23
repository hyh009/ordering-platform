import { randomInt, randomUUID } from 'node:crypto';

import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH } from '@repo/shared';
import { toCartDto } from '@src/models/cart/mapper';
import { toOrderDto } from '@src/models/order/mapper';
import { canGuestExtendOrder } from '@src/models/order/model';
import {
  getBusinessDate,
  isStoreOpenAt,
} from '@src/models/store/businessHours';
import { cartRepository } from '@src/repositories/cart/repository';
import { counterRepository } from '@src/repositories/counter/repository';
import { orderRepository } from '@src/repositories/order/repository';
import { productRepository } from '@src/repositories/product/repository';
import { productModifierRepository } from '@src/repositories/productModifier/repository';
import { guestTokenService } from '@src/services/guestToken.service';
import { publicStoreService } from '@src/services/publicStore.service';
import { ERROR_CODES } from '@src/utils/errorCode';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '@src/utils/errors';
import mongoose from 'mongoose';

import { CART_LINE_MAX_QUANTITY, mergeChangedCartItem } from './cartItemMerge';
import { buildSelectedOptionSnapshots } from './selectedOptions';
import {
  CartRepricedError,
  checkSubmittedItems,
  hasSameSelection,
  repriceLine,
  unitPriceOf,
} from './submittedItems';

import type { RepricedLine, SubmittedItemsCheck } from './submittedItems';
import type {
  CartDto,
  CartItemInput,
  CreateCartRequest,
  GuestSessionDto,
  JoinCartRequest,
  OrderDto,
  SubmitCartRequest,
  UpdateCartItemRequest,
} from '@repo/shared';
import type {
  CartEntity,
  CartItemSnapshot,
  CartStatus,
  OrderingParticipantSnapshot,
} from '@src/models/cart/model';
import type { OrderEntity } from '@src/models/order/model';
import type { ProductModifierEntity } from '@src/models/productModifier/model';
import type { StoreEntity } from '@src/models/store/model';
import type {
  CartRepository,
  UpdateCartInput,
} from '@src/repositories/cart/repository';
import type { UpdateOrderInput } from '@src/repositories/order/repository';
import type { ProductRepository } from '@src/repositories/product/repository';
import type { ProductModifierRepository } from '@src/repositories/productModifier/repository';
import type { GuestTokenClaims } from '@src/services/guestToken.service';

const OPTIMISTIC_WRITE_ATTEMPTS = 3;
const JOIN_CODE_CREATE_ATTEMPTS = 3;
const CART_LIFETIME_MS = 12 * 60 * 60 * 1000;

// ── Helpers ────────────────────────────────────────────────────────────────────

function generateJoinCode(): string {
  let code = '';
  for (let i = 0; i < JOIN_CODE_LENGTH; i += 1) {
    code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  }
  return code;
}

function buildParticipant(
  avatarKey: CreateCartRequest['avatarKey'],
  displayName: string | undefined,
  joinedAt: Date,
): OrderingParticipantSnapshot {
  return {
    id: `participant-${randomUUID()}`,
    avatarKey,
    ...(displayName !== undefined ? { displayName } : {}),
    joinedAt,
  };
}

function invalidGuestTokenError(): UnauthorizedError {
  return new UnauthorizedError(
    'Invalid guest token',
    ERROR_CODES.INVALID_GUEST_TOKEN,
  );
}

function invalidJoinCodeError(): BadRequestError {
  return new BadRequestError(
    'Invalid or expired join code',
    ERROR_CODES.INVALID_JOIN_CODE,
  );
}

export function requireStoreOpen(store: StoreEntity, requestTime: Date): void {
  if (!isStoreOpenAt(store.operation.businessHours, requestTime)) {
    throw new ConflictError(
      'Store is not open for ordering',
      ERROR_CODES.STORE_NOT_OPEN,
    );
  }
}

function findParticipant(
  participants: OrderingParticipantSnapshot[],
  participantId: string,
): OrderingParticipantSnapshot | undefined {
  return participants.find((participant) => participant.id === participantId);
}

function computeTotals(items: CartItemSnapshot[], serviceFeeRate: number) {
  const subtotal = items.reduce((sum, item) => sum + item.totalItemPrice, 0);
  const serviceFeeAmount = Math.round(subtotal * serviceFeeRate);
  return {
    subtotal,
    serviceFeeAmount,
    totalAmount: subtotal + serviceFeeAmount,
  };
}

function isBeforeDeadline(deadline: Date, requestTime: Date): boolean {
  return requestTime.getTime() < deadline.getTime();
}

function isActiveCartUsable(cart: CartEntity, requestTime: Date): boolean {
  return (
    cart.status === 'active' &&
    isBeforeDeadline(cart.expiresAt, requestTime) &&
    (cart.orderingClosesAt === undefined ||
      isBeforeDeadline(cart.orderingClosesAt, requestTime))
  );
}

export function isGuestJoinCodeUsable(
  cart: CartEntity,
  order: OrderEntity | undefined,
  requestTime: Date,
): boolean {
  if (cart.joinCode === undefined || cart.orderType !== 'dine_in') {
    return false;
  }
  if (cart.status === 'active') {
    return isActiveCartUsable(cart, requestTime);
  }
  return (
    cart.status === 'checked_out' &&
    order !== undefined &&
    canGuestExtendOrder(order, requestTime)
  );
}

function assertActiveCartUsable(cart: CartEntity, requestTime: Date): void {
  if (!isActiveCartUsable(cart, requestTime)) {
    throw new ConflictError(
      'Cart is no longer active',
      ERROR_CODES.CART_NOT_ACTIVE,
    );
  }
}

/**
 * What the cart-item operations (get, add, update, remove) read and write.
 *
 * Injectable so the AI ordering eval can run the real cart rules on in-memory
 * storage. The defaults are the real repositories and the real clock.
 */
export type GuestCartItemDeps = {
  carts: Pick<CartRepository, 'findById' | 'update'>;
  products: Pick<ProductRepository, 'findById'>;
  modifiers: Pick<ProductModifierRepository, 'listByStore'>;
  now: () => Date;
  newItemId: () => string;
};

const defaultCartItemDeps: GuestCartItemDeps = {
  carts: cartRepository,
  products: productRepository,
  modifiers: productModifierRepository,
  now: () => new Date(),
  newItemId: () => `cart-item-${randomUUID()}`,
};

async function loadCartForClaims(
  claims: GuestTokenClaims,
  carts: Pick<CartRepository, 'findById'> = cartRepository,
): Promise<CartEntity> {
  const cart = await carts.findById(claims.cartId);
  if (!cart || cart.storeId !== claims.storeId) {
    throw invalidGuestTokenError();
  }
  return cart;
}

async function updateCartWithRetry(
  cartId: string,
  mutate: (cart: CartEntity) => Promise<UpdateCartInput> | UpdateCartInput,
  carts: Pick<CartRepository, 'findById' | 'update'> = cartRepository,
): Promise<CartEntity> {
  for (let attempt = 0; attempt < OPTIMISTIC_WRITE_ATTEMPTS; attempt += 1) {
    const cart = await carts.findById(cartId);
    if (!cart) {
      throw new NotFoundError('Cart not found', ERROR_CODES.CART_NOT_FOUND);
    }

    const input = await mutate(cart);
    const updated = await carts.update(cartId, input, {
      expectedUpdatedAt: cart.updatedAt,
    });

    if (updated) {
      return updated;
    }
  }

  throw new ConflictError(
    'Cart was modified concurrently, please retry',
    ERROR_CODES.CONFLICT,
  );
}

async function updateOrderWithRetry(
  orderId: string,
  mutate: (order: OrderEntity) => Promise<UpdateOrderInput> | UpdateOrderInput,
): Promise<OrderEntity> {
  for (let attempt = 0; attempt < OPTIMISTIC_WRITE_ATTEMPTS; attempt += 1) {
    const order = await orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError('Order not found', ERROR_CODES.ORDER_NOT_FOUND);
    }

    const input = await mutate(order);
    const updated = await orderRepository.update(orderId, input, {
      expectedUpdatedAt: order.updatedAt,
    });

    if (updated) {
      return updated;
    }
  }

  throw new ConflictError(
    'Order was modified concurrently, please retry',
    ERROR_CODES.CONFLICT,
  );
}

// ── Item snapshot building / validation ────────────────────────────────────────

type ItemValidationContext = {
  storeId: string;
};

async function loadProductModifiers(
  deps: GuestCartItemDeps,
  storeId: string,
  modifierIds: string[],
): Promise<ProductModifierEntity[]> {
  if (modifierIds.length === 0) {
    return [];
  }

  const modifiers = await deps.modifiers.listByStore({
    storeId,
    isActive: true,
  });

  const ids = new Set(modifierIds);
  return modifiers.filter((modifier) => ids.has(modifier.id));
}

async function buildCartItemSnapshot(
  deps: GuestCartItemDeps,
  context: ItemValidationContext,
  input: CartItemInput,
  participant: OrderingParticipantSnapshot,
): Promise<CartItemSnapshot> {
  const product = await deps.products.findById(input.productId);

  if (
    !product ||
    product.storeId !== context.storeId ||
    product.status !== 'published' ||
    !product.isActive
  ) {
    throw new NotFoundError('Product not found', ERROR_CODES.PRODUCT_NOT_FOUND);
  }

  if (product.isSoldOut) {
    throw new ConflictError(
      'Product is sold out',
      ERROR_CODES.PRODUCT_SOLD_OUT,
    );
  }

  const modifiers = await loadProductModifiers(
    deps,
    context.storeId,
    product.modifierIds,
  );
  const selectedOptions = buildSelectedOptionSnapshots(
    modifiers,
    input.selectedOptions,
  );

  // unitPrice includes selected option adjustments; totalItemPrice = unitPrice * quantity.
  const unitPrice = unitPriceOf(product.price, selectedOptions);

  return {
    id: deps.newItemId(),
    productId: product.id,
    productName: product.name,
    quantity: input.quantity,
    unitPrice,
    selectedOptions,
    addedByParticipantId: participant.id,
    ...(participant.displayName !== undefined
      ? { participantDisplayName: participant.displayName }
      : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    totalItemPrice: unitPrice * input.quantity,
    createdAt: deps.now(),
  };
}

async function checkItemsAgainstMenu(
  storeId: string,
  items: CartItemSnapshot[],
): Promise<SubmittedItemsCheck> {
  const productIds = [...new Set(items.map((item) => item.productId))];
  const products = await Promise.all(
    productIds.map((productId) => productRepository.findById(productId)),
  );
  const productById = new Map(
    products
      .filter((product) => product !== null)
      .map((product) => [product.id, product]),
  );

  const modifiers = await productModifierRepository.listByStore({
    storeId,
    isActive: true,
  });
  const modifierById = new Map(
    modifiers.map((modifier) => [modifier.id, modifier]),
  );

  return checkSubmittedItems(items, productById, modifierById);
}

/**
 * Raised inside the submit transaction when a line's price changed. Internal:
 * the refusal has to reprice the cart, and a write made inside the transaction
 * would be rolled back by the very throw that refuses, so the repricing happens
 * where this is caught, outside it.
 */
class SubmittedPriceChanged extends Error {
  constructor(readonly check: SubmittedItemsCheck) {
    super('Submitted line prices changed');
  }
}

/**
 * Bring the cart's changed lines to the current price and throw the public
 * refusal. Lines are matched by id: a line removed since the check is skipped,
 * and one edited since already carries a freshly built price, so only a line
 * still at the price and options the check saw is repriced. The refusal names
 * only the lines this write repriced.
 */
async function repriceCartAndRefuse(
  cartId: string,
  check: SubmittedItemsCheck,
): Promise<never> {
  const repricedById = new Map(
    check.repriced.map((line) => [line.item.id, line]),
  );
  let written: RepricedLine[] = [];

  const updated = await updateCartWithRetry(cartId, (cart) => {
    // Reset per attempt: a retried write re-reads the cart from scratch.
    written = [];
    const items = cart.items.map((item) => {
      const line = repricedById.get(item.id);
      if (
        !line ||
        item.unitPrice !== line.previousUnitPrice ||
        !hasSameSelection(item, line.item)
      ) {
        return item;
      }
      written.push(line);
      return repriceLine(item, line.item.selectedOptions, line.item.unitPrice);
    });
    return { items, ...computeTotals(items, cart.serviceFeeRate) };
  });

  // Every changed line was removed or edited meanwhile, so nothing was
  // repriced and there is no new price to confirm: submitting again will go
  // through, which is what the generic retry conflict says.
  if (written.length === 0) {
    throw new ConflictError(
      'Cart was modified concurrently, please retry',
      ERROR_CODES.CONFLICT,
    );
  }

  throw new CartRepricedError(written, toCartDto(updated));
}

// ── Cart lifecycle ─────────────────────────────────────────────────────────────

export type CreateCartResult = {
  cart: CartDto;
  participantId: string;
  guestToken: string;
};

export async function createCart(
  storeId: string,
  request: CreateCartRequest,
): Promise<CreateCartResult> {
  const requestTime = new Date();
  const store = await publicStoreService.getActivePublicStore(storeId);
  requireStoreOpen(store, requestTime);

  const orderMode = store.operation.orderModes.find(
    (mode) => mode.type === request.orderType && mode.isEnabled,
  );
  if (!orderMode) {
    throw new BadRequestError(
      'Order type is not enabled for this store',
      ERROR_CODES.ORDER_TYPE_NOT_ENABLED,
    );
  }

  const participant = buildParticipant(
    request.avatarKey,
    request.displayName,
    requestTime,
  );
  const needsJoinCode = request.orderType === 'dine_in';
  const expiresAt = new Date(requestTime.getTime() + CART_LIFETIME_MS);
  const orderingClosesAt =
    store.operation.guestOrderingDurationMinutes === undefined
      ? undefined
      : new Date(
          requestTime.getTime() +
            store.operation.guestOrderingDurationMinutes * 60 * 1000,
        );

  let cart: CartEntity | undefined;
  for (let attempt = 0; attempt < JOIN_CODE_CREATE_ATTEMPTS; attempt += 1) {
    try {
      cart = await cartRepository.create({
        organizationId: store.organizationId,
        storeId: store.id,
        orderType: request.orderType,
        checkoutMode: orderMode.checkoutMode,
        ...(needsJoinCode ? { joinCode: generateJoinCode() } : {}),
        ...(request.tableNumber !== undefined
          ? { tableNumber: request.tableNumber }
          : {}),
        participants: [participant],
        serviceFeeRate: store.operation.serviceFeeRate,
        expiresAt,
        ...(orderingClosesAt !== undefined ? { orderingClosesAt } : {}),
      });
      break;
    } catch (error) {
      const isDuplicateJoinCode =
        needsJoinCode &&
        typeof error === 'object' &&
        error !== null &&
        (error as { code?: number }).code === 11000;

      if (!isDuplicateJoinCode || attempt === JOIN_CODE_CREATE_ATTEMPTS - 1) {
        throw error;
      }
    }
  }

  if (!cart) {
    throw new Error('Failed to create cart');
  }

  return {
    cart: toCartDto(cart),
    participantId: participant.id,
    guestToken: guestTokenService.signGuestToken({
      storeId: store.id,
      cartId: cart.id,
      participantId: participant.id,
    }),
  };
}

/**
 * Join result enriched with the session's stable `cartId`. The orchestrator
 * uses `cartId` as the SSE channel key (and to decide which events to emit),
 * then strips it before returning the public {@link JoinCartResult} to routes.
 */
export type JoinCartData = {
  session: GuestSessionDto;
  guestToken: string;
  cartId: string;
};

export async function joinCart(
  storeId: string,
  request: JoinCartRequest,
): Promise<JoinCartData> {
  const requestTime = new Date();
  const cart = await cartRepository.findByJoinCode(request.joinCode);
  if (!cart || cart.storeId !== storeId || cart.status === 'abandoned') {
    throw invalidJoinCodeError();
  }

  const participant = buildParticipant(
    request.avatarKey,
    request.displayName,
    requestTime,
  );
  const guestToken = guestTokenService.signGuestToken({
    storeId,
    cartId: cart.id,
    participantId: participant.id,
  });

  if (cart.status === 'active') {
    const updated = await updateCartWithRetry(cart.id, (fresh) => {
      if (!isGuestJoinCodeUsable(fresh, undefined, requestTime)) {
        throw invalidJoinCodeError();
      }
      return { participants: [...fresh.participants, participant] };
    });

    // If a round has already been submitted (the cart is still reusable and now
    // links an order), the joiner must also become a real order participant so
    // they can read the order and own their items in later rounds. They see BOTH
    // the existing order and the live next-round draft cart.
    if (updated.orderId !== undefined) {
      const order = await updateOrderWithRetry(updated.orderId, (fresh) => ({
        participants: [...fresh.participants, participant],
      }));

      return {
        session: {
          participantId: participant.id,
          joinCode: updated.joinCode!,
          cart: toCartDto(updated),
          order: toOrderDto(order),
        },
        guestToken,
        cartId: cart.id,
      };
    }

    return {
      session: {
        participantId: participant.id,
        joinCode: updated.joinCode!,
        cart: toCartDto(updated),
      },
      guestToken,
      cartId: cart.id,
    };
  }

  // checked_out: the join code routes to the open order until payment locks it.
  if (cart.orderId === undefined) {
    throw invalidJoinCodeError();
  }

  const order = await updateOrderWithRetry(cart.orderId, (fresh) => {
    if (!isGuestJoinCodeUsable(cart, fresh, requestTime)) {
      throw invalidJoinCodeError();
    }
    return { participants: [...fresh.participants, participant] };
  });

  return {
    session: {
      participantId: participant.id,
      joinCode: cart.joinCode!,
      order: toOrderDto(order),
    },
    guestToken,
    cartId: cart.id,
  };
}

export async function getGuestSession(
  claims: GuestTokenClaims,
): Promise<GuestSessionDto> {
  const requestTime = new Date();

  // The cart can be gone (e.g. its TTL index auto-deleted an expired cart) while
  // a still-valid order remains. Load it leniently so a missing cart does NOT
  // throw before the order is resolved.
  const cart = await cartRepository.findById(claims.cartId);

  // Resolve the order by participant membership (decoupled from cart status), so
  // every participant sees the order once one exists for them — even while the
  // shared cart is still `active`, and even after the cart has been deleted.
  const order = await orderRepository.findByStoreAndParticipant(
    claims.storeId,
    claims.participantId,
  );

  // A live draft cart is the next-round buffer. It is only includable while the
  // cart still exists, belongs to this store, is an active/usable draft, and the
  // token holder is a member; a terminal (`checked_out`) or deleted cart is not a
  // draft and is omitted.
  const hasDraftCart =
    cart !== null &&
    cart.storeId === claims.storeId &&
    isActiveCartUsable(cart, requestTime) &&
    findParticipant(cart.participants, claims.participantId) !== undefined;

  if (!order && !hasDraftCart) {
    // No order for this participant and no usable draft cart. Reproduce the
    // cart-only failures: a missing/foreign cart is an invalid token; an existing
    // but expired/terminal cart is `CART_NOT_ACTIVE`; otherwise an invalid token.
    if (!cart || cart.storeId !== claims.storeId) {
      throw invalidGuestTokenError();
    }
    assertActiveCartUsable(cart, requestTime);
    throw invalidGuestTokenError();
  }

  return {
    participantId: claims.participantId,
    ...(cart !== null &&
    isGuestJoinCodeUsable(cart, order ?? undefined, requestTime)
      ? { joinCode: cart.joinCode }
      : {}),
    ...(hasDraftCart ? { cart: toCartDto(cart) } : {}),
    ...(order ? { order: toOrderDto(order) } : {}),
  };
}

export async function getGuestCart(
  claims: GuestTokenClaims,
  deps: GuestCartItemDeps = defaultCartItemDeps,
): Promise<CartDto> {
  const requestTime = deps.now();
  const cart = await loadCartForClaims(claims, deps.carts);

  assertActiveCartUsable(cart, requestTime);
  if (!findParticipant(cart.participants, claims.participantId)) {
    throw invalidGuestTokenError();
  }

  return toCartDto(cart);
}

function assertActiveCartMembership(
  cart: CartEntity,
  participantId: string,
  requestTime: Date,
): OrderingParticipantSnapshot {
  assertActiveCartUsable(cart, requestTime);

  const participant = findParticipant(cart.participants, participantId);
  if (!participant) {
    throw invalidGuestTokenError();
  }

  return participant;
}

/**
 * Applies the merge rule to the line a write just produced.
 *
 * Called by both the add and the update path. Add-only merging would be half a
 * rule: editing one line's sugar level to match another would leave two
 * identical lines, a state adding can never produce.
 */
function mergeIntoIdenticalLine(
  items: CartItemSnapshot[],
  changedItemId: string,
): CartItemSnapshot[] {
  const merged = mergeChangedCartItem(items, changedItemId);

  if (merged.status === 'over_limit') {
    throw new ConflictError(
      `A cart line cannot hold more than ${String(CART_LINE_MAX_QUANTITY)} of an item`,
      ERROR_CODES.CART_ITEM_QUANTITY_LIMIT,
    );
  }

  return merged.items;
}

export async function addCartItem(
  claims: GuestTokenClaims,
  request: CartItemInput,
  deps: GuestCartItemDeps = defaultCartItemDeps,
): Promise<CartDto> {
  const requestTime = deps.now();
  const updated = await updateCartWithRetry(
    claims.cartId,
    async (cart) => {
      const participant = assertActiveCartMembership(
        cart,
        claims.participantId,
        requestTime,
      );
      const item = await buildCartItemSnapshot(
        deps,
        { storeId: cart.storeId },
        request,
        participant,
      );

      const items = mergeIntoIdenticalLine([...cart.items, item], item.id);
      return { items, ...computeTotals(items, cart.serviceFeeRate) };
    },
    deps.carts,
  );

  return toCartDto(updated);
}

export async function updateCartItem(
  claims: GuestTokenClaims,
  itemId: string,
  request: UpdateCartItemRequest,
  deps: GuestCartItemDeps = defaultCartItemDeps,
): Promise<CartDto> {
  const requestTime = deps.now();
  const updated = await updateCartWithRetry(
    claims.cartId,
    async (cart) => {
      const participant = assertActiveCartMembership(
        cart,
        claims.participantId,
        requestTime,
      );

      const existing = cart.items.find((item) => item.id === itemId);
      if (!existing) {
        throw new NotFoundError(
          'Cart item not found',
          ERROR_CODES.CART_ITEM_NOT_FOUND,
        );
      }

      if (existing.addedByParticipantId !== claims.participantId) {
        throw new ForbiddenError(
          'Only the participant who added an item can modify it',
          ERROR_CODES.NOT_ITEM_OWNER,
        );
      }

      const nextInput: CartItemInput = {
        productId: existing.productId,
        quantity: request.quantity ?? existing.quantity,
        selectedOptions:
          request.selectedOptions ??
          existing.selectedOptions.map((option) => ({
            modifierId: option.modifierId,
            optionId: option.optionId,
          })),
        ...(request.notes === null
          ? {}
          : request.notes !== undefined
            ? { notes: request.notes }
            : existing.notes !== undefined
              ? { notes: existing.notes }
              : {}),
      };

      const rebuilt = await buildCartItemSnapshot(
        deps,
        { storeId: cart.storeId },
        nextInput,
        participant,
      );

      const nextItem: CartItemSnapshot = {
        ...rebuilt,
        id: existing.id,
        createdAt: existing.createdAt,
      };

      const items = mergeIntoIdenticalLine(
        cart.items.map((item) => (item.id === itemId ? nextItem : item)),
        itemId,
      );
      return { items, ...computeTotals(items, cart.serviceFeeRate) };
    },
    deps.carts,
  );

  return toCartDto(updated);
}

export async function removeCartItem(
  claims: GuestTokenClaims,
  itemId: string,
  deps: GuestCartItemDeps = defaultCartItemDeps,
): Promise<CartDto> {
  const requestTime = deps.now();
  const updated = await updateCartWithRetry(
    claims.cartId,
    (cart) => {
      assertActiveCartMembership(cart, claims.participantId, requestTime);

      const existing = cart.items.find((item) => item.id === itemId);
      if (!existing) {
        throw new NotFoundError(
          'Cart item not found',
          ERROR_CODES.CART_ITEM_NOT_FOUND,
        );
      }

      if (existing.addedByParticipantId !== claims.participantId) {
        throw new ForbiddenError(
          'Only the participant who added an item can modify it',
          ERROR_CODES.NOT_ITEM_OWNER,
        );
      }

      const items = cart.items.filter((item) => item.id !== itemId);
      return { items, ...computeTotals(items, cart.serviceFeeRate) };
    },
    deps.carts,
  );

  return toCartDto(updated);
}

/**
 * The cart-item operations on the given storage. These check only that the
 * cart is active and the caller a participant: no store hours, no tokens.
 */
export function createGuestCartItemOperations(
  overrides: Partial<GuestCartItemDeps> = {},
) {
  const deps: GuestCartItemDeps = { ...defaultCartItemDeps, ...overrides };

  return {
    getGuestCart: (claims: GuestTokenClaims) => getGuestCart(claims, deps),
    addCartItem: (claims: GuestTokenClaims, request: CartItemInput) =>
      addCartItem(claims, request, deps),
    updateCartItem: (
      claims: GuestTokenClaims,
      itemId: string,
      request: UpdateCartItemRequest,
    ) => updateCartItem(claims, itemId, request, deps),
    removeCartItem: (claims: GuestTokenClaims, itemId: string) =>
      removeCartItem(claims, itemId, deps),
  };
}

export async function leaveCart(claims: GuestTokenClaims): Promise<CartDto> {
  const requestTime = new Date();
  const updated = await updateCartWithRetry(claims.cartId, (cart) => {
    assertActiveCartMembership(cart, claims.participantId, requestTime);

    const participants = cart.participants.filter(
      (participant) => participant.id !== claims.participantId,
    );
    const items = cart.items.filter(
      (item) => item.addedByParticipantId !== claims.participantId,
    );

    return {
      participants,
      items,
      ...computeTotals(items, cart.serviceFeeRate),
      ...(participants.length === 0 ? { status: 'abandoned' as const } : {}),
    };
  });

  return toCartDto(updated);
}

// ── Submit / order ─────────────────────────────────────────────────────────────

function buildBatch(input: {
  batchNumber: number;
  items: CartItemSnapshot[];
  submittedByParticipantId: string;
}) {
  return {
    id: `batch-${randomUUID()}`,
    batchNumber: input.batchNumber,
    status: 'pending_confirmation' as const,
    submittedAt: new Date(),
    submittedByParticipantId: input.submittedByParticipantId,
    items: input.items,
    subtotal: input.items.reduce((sum, item) => sum + item.totalItemPrice, 0),
  };
}

function unionParticipants(
  base: OrderingParticipantSnapshot[],
  incoming: OrderingParticipantSnapshot[],
): OrderingParticipantSnapshot[] {
  const byId = new Map(
    base.map((participant) => [participant.id, participant]),
  );
  for (const participant of incoming) {
    if (!byId.has(participant.id)) {
      byId.set(participant.id, participant);
    }
  }
  return [...byId.values()];
}

/**
 * Result of a submitted round: the resulting order and the cart after the round
 * was flushed. `cart` is null when nothing changed on the cart (a double-submit
 * no-op), so the orchestrator only emits a `cart_updated` when there is one.
 */
export type SubmitCartData = {
  order: OrderDto;
  cart: CartDto | null;
};

/**
 * Submit the current cart round: flush the cart's items into a new order batch
 * (creating the order on round 1, appending on round N), then clear only the
 * flushed items from the cart so concurrent adds survive into the next round.
 *
 * The whole flush runs in one Mongo transaction (D4). A concurrent cart write
 * (another participant's `addCartItem`) triggers a write-conflict abort and
 * `withTransaction` retries the callback, so no item is lost and no batch is
 * duplicated. The empty guard (D6) makes a double-submit a graceful no-op for
 * the loser instead of creating a second batch.
 */
export async function submitCart(
  claims: GuestTokenClaims,
  request: SubmitCartRequest,
): Promise<SubmitCartData> {
  const requestTime = new Date();
  const session = await mongoose.connection.startSession();

  try {
    const result = await session.withTransaction(async () => {
      const cart = await cartRepository.findById(claims.cartId, session);
      if (!cart) {
        throw new NotFoundError('Cart not found', ERROR_CODES.CART_NOT_FOUND);
      }

      const participant = findParticipant(
        cart.participants,
        claims.participantId,
      );
      if (!participant) {
        throw invalidGuestTokenError();
      }

      const existingOrder =
        cart.orderId === undefined
          ? null
          : await orderRepository.findById(cart.orderId, session);

      const flushed = cart.items;
      const flushedIds = new Set(flushed.map((item) => item.id));

      // Before any order exists, the live cart must still be usable (active +
      // before its deadline); an expired cart can never open a round. Once an
      // order exists, extendability (`canGuestExtendOrder`) is the gate instead,
      // so the double-submit loser can still resolve gracefully below.
      if (existingOrder === null) {
        assertActiveCartUsable(cart, requestTime);
      }

      // Empty guard (D6): a flush with nothing to hand off is either a
      // double-submit (the cart was already drained by the winner) or a genuine
      // empty submit. Never create a second batch from an empty round.
      if (flushed.length === 0) {
        if (existingOrder) {
          return { order: existingOrder, cart: null };
        }
        throw new BadRequestError('Cart is empty', ERROR_CODES.BAD_REQUEST);
      }

      // Availability before price: `check` never reports a price change
      // while any line is unavailable.
      const check = await checkItemsAgainstMenu(cart.storeId, flushed);
      if (check.unavailable.length > 0) {
        throw new BadRequestError(
          'Some items are no longer available',
          ERROR_CODES.PRODUCT_SOLD_OUT,
          { unavailableItems: check.unavailable },
        );
      }
      if (check.repriced.length > 0) {
        throw new SubmittedPriceChanged(check);
      }

      let resultOrder: OrderEntity;

      if (existingOrder === null) {
        // Round 1: create the order with batch #1 from the flushed items.
        const businessDate = getBusinessDate(requestTime);
        const dailySequence = await counterRepository.nextDailyOrderSequence(
          cart.storeId,
          businessDate,
        );

        resultOrder = await orderRepository.create(
          {
            organizationId: cart.organizationId,
            storeId: cart.storeId,
            cartId: cart.id,
            orderType: cart.orderType,
            checkoutMode: cart.checkoutMode,
            businessDate,
            dailySequence,
            displayNumber: String(dailySequence).padStart(3, '0'),
            status: 'pending_confirmation',
            paymentStatus: 'unpaid',
            ...(cart.tableNumber !== undefined
              ? { tableNumber: cart.tableNumber }
              : {}),
            participants: cart.participants,
            items: flushed,
            batches: [
              buildBatch({
                batchNumber: 1,
                items: flushed,
                submittedByParticipantId: claims.participantId,
              }),
            ],
            ...(request.notes !== undefined ? { notes: request.notes } : {}),
            subtotal: cart.subtotal,
            serviceFeeRate: cart.serviceFeeRate,
            serviceFeeAmount: cart.serviceFeeAmount,
            totalAmount: cart.totalAmount,
            orderingClosesAt: cart.orderingClosesAt ?? cart.expiresAt,
          },
          session,
        );
      } else {
        // Round N: the order must still be guest-extendable.
        if (!canGuestExtendOrder(existingOrder, requestTime)) {
          throw new ConflictError(
            'Order can no longer be extended by guests',
            ERROR_CODES.ORDER_LOCKED,
          );
        }

        const nextBatchNumber =
          existingOrder.batches.reduce(
            (max, batch) => Math.max(max, batch.batchNumber),
            0,
          ) + 1;
        const nextItems = [...existingOrder.items, ...flushed];
        const participants = unionParticipants(
          existingOrder.participants,
          cart.participants,
        );

        const updated = await orderRepository.update(
          existingOrder.id,
          {
            participants,
            items: nextItems,
            batches: [
              ...existingOrder.batches,
              buildBatch({
                batchNumber: nextBatchNumber,
                items: flushed,
                submittedByParticipantId: claims.participantId,
              }),
            ],
            // A new pending batch always needs staff confirmation again.
            status: 'pending_confirmation',
            ...computeTotals(nextItems, existingOrder.serviceFeeRate),
          },
          { session },
        );

        if (!updated) {
          throw new ConflictError(
            'Order was modified concurrently, please retry',
            ERROR_CODES.CONFLICT,
          );
        }
        resultOrder = updated;
      }

      // Clear ONLY the flushed items so concurrent adds (made after the read)
      // survive into the next round. Recompute cart totals from what remains.
      const remaining = cart.items.filter((item) => !flushedIds.has(item.id));
      // Keep the cart reusable for add-on rounds; otherwise terminate it.
      const nextStatus: CartStatus = canGuestExtendOrder(
        resultOrder,
        requestTime,
      )
        ? 'active'
        : 'checked_out';

      const cartUpdated = await cartRepository.update(
        cart.id,
        {
          items: remaining,
          ...computeTotals(remaining, cart.serviceFeeRate),
          status: nextStatus,
          orderId: resultOrder.id,
        },
        { session },
      );

      // No `expectedUpdatedAt` guard here, so this returns null only when the
      // cart no longer exists (e.g. TTL-deleted mid-transaction), not on a
      // concurrent edit. Concurrency safety is the transaction's job: a racing
      // cart write makes Mongo abort with a write-conflict and `withTransaction`
      // retries the whole flush (see the function docstring).
      if (!cartUpdated) {
        throw new ConflictError('Cart no longer exists', ERROR_CODES.CONFLICT);
      }

      return { order: resultOrder, cart: cartUpdated };
    });

    return {
      order: toOrderDto(result.order),
      cart: result.cart === null ? null : toCartDto(result.cart),
    };
  } catch (error) {
    if (error instanceof SubmittedPriceChanged) {
      return await repriceCartAndRefuse(claims.cartId, error.check);
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

async function loadOrderForClaims(
  claims: GuestTokenClaims,
): Promise<OrderEntity> {
  // Resolve the order directly by participant membership (decoupled from the
  // cart), so every participant of the order can read it regardless of cart
  // status. The query enforces membership, so a miss is a NotFound.
  const order = await orderRepository.findByStoreAndParticipant(
    claims.storeId,
    claims.participantId,
  );
  if (!order) {
    throw new NotFoundError('Order not found', ERROR_CODES.ORDER_NOT_FOUND);
  }

  return order;
}

export async function getGuestOrder(
  claims: GuestTokenClaims,
): Promise<OrderDto> {
  const order = await loadOrderForClaims(claims);
  return toOrderDto(order);
}
