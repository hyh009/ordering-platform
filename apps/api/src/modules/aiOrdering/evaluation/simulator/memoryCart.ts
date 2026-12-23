/**
 * A guest cart held in memory, priced from a menu snapshot.
 *
 * The real cart functions write to Mongo and push SSE events, so an evaluation
 * run must never reach them. This keeps the rules the assistant depends on — a
 * product must be on the menu and not sold out, option counts must fit the
 * modifier, only the line's owner may change it, identical lines merge — and
 * drops everything about storage.
 */

import {
  CART_LINE_MAX_QUANTITY,
  mergeChangedCartItem,
} from '@src/modules/guestOrdering/cartItemMerge';
import { buildSelectedOptionSnapshots } from '@src/modules/guestOrdering/selectedOptions';
import { unitPriceOf } from '@src/modules/guestOrdering/submittedItems';
import { ERROR_CODES } from '@src/utils/errorCode.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '@src/utils/errors';

import type {
  CartDto,
  CartItemInput,
  PublicMenuDto,
  UpdateCartItemRequest,
} from '@repo/shared';
import type { CartItemSnapshot } from '@src/models/cart/model';

type MenuProduct = PublicMenuDto['groups'][number]['products'][number];
type MenuModifier = PublicMenuDto['modifiers'][number];

export type SimulatorMemoryCart = {
  get(): CartDto;
  addItem(participantId: string, input: CartItemInput): CartDto;
  updateItem(
    participantId: string,
    itemId: string,
    request: UpdateCartItemRequest,
  ): CartDto;
  removeItem(participantId: string, itemId: string): CartDto;
};

export type SimulatorMemoryCartInput = {
  menu: PublicMenuDto;
  cartId: string;
  storeId: string;
  participantId: string;
  serviceFeeRate: number;
  newId: (prefix: string) => string;
  now: () => Date;
};

export function createSimulatorMemoryCart(
  input: SimulatorMemoryCartInput,
): SimulatorMemoryCart {
  const products = new Map<string, MenuProduct>();
  const modifiers = new Map<string, MenuModifier>(
    input.menu.modifiers.map((modifier) => [modifier.id, modifier]),
  );

  for (const group of input.menu.groups) {
    for (const product of group.products) {
      products.set(product.id, product);
    }
  }

  const createdAt = input.now().toISOString();
  let items: CartItemSnapshot[] = [];

  // The same check the guest cart runs, on the product's modifiers.
  const selectedOptionsFor = (
    product: MenuProduct,
    selections: CartItemInput['selectedOptions'],
  ) =>
    buildSelectedOptionSnapshots(
      product.modifierIds
        .map((id) => modifiers.get(id))
        .filter((modifier): modifier is MenuModifier => modifier !== undefined),
      selections,
    );

  const buildLine = (
    participantId: string,
    request: CartItemInput,
  ): CartItemSnapshot => {
    const product = products.get(request.productId);

    if (!product) {
      throw new NotFoundError(
        'Product not found',
        ERROR_CODES.PRODUCT_NOT_FOUND,
      );
    }

    if (product.isSoldOut) {
      throw new ConflictError(
        'Product is sold out',
        ERROR_CODES.PRODUCT_SOLD_OUT,
      );
    }

    const selectedOptions = selectedOptionsFor(
      product,
      request.selectedOptions,
    );
    const unitPrice = unitPriceOf(product.price, selectedOptions);

    return {
      id: input.newId('cart-item'),
      productId: product.id,
      productName: product.name,
      quantity: request.quantity,
      unitPrice,
      selectedOptions,
      addedByParticipantId: participantId,
      ...(request.notes !== undefined ? { notes: request.notes } : {}),
      totalItemPrice: unitPrice * request.quantity,
      createdAt: input.now(),
    };
  };

  const merge = (next: CartItemSnapshot[], changedItemId: string) => {
    const merged = mergeChangedCartItem(next, changedItemId);

    if (merged.status === 'over_limit') {
      throw new ConflictError(
        `A cart line cannot hold more than ${String(CART_LINE_MAX_QUANTITY)} of an item`,
        ERROR_CODES.CART_ITEM_QUANTITY_LIMIT,
      );
    }

    items = merged.items;
  };

  const ownLine = (participantId: string, itemId: string) => {
    const existing = items.find((item) => item.id === itemId);

    if (!existing) {
      throw new NotFoundError(
        'Cart item not found',
        ERROR_CODES.CART_ITEM_NOT_FOUND,
      );
    }

    if (existing.addedByParticipantId !== participantId) {
      throw new ForbiddenError(
        'Only the participant who added an item can modify it',
        ERROR_CODES.NOT_ITEM_OWNER,
      );
    }

    return existing;
  };

  const get = (): CartDto => {
    const subtotal = items.reduce((sum, item) => sum + item.totalItemPrice, 0);
    const serviceFeeAmount = Math.round(subtotal * input.serviceFeeRate);

    return {
      id: input.cartId,
      storeId: input.storeId,
      orderType: 'dine_in',
      checkoutMode: 'pay_later',
      status: 'active',
      participants: [
        { id: input.participantId, avatarKey: 'owl', joinedAt: createdAt },
      ],
      items: items.map((item) => ({
        ...item,
        selectedOptions: item.selectedOptions.map((option) => ({ ...option })),
        createdAt: item.createdAt.toISOString(),
      })),
      subtotal,
      serviceFeeRate: input.serviceFeeRate,
      serviceFeeAmount,
      totalAmount: subtotal + serviceFeeAmount,
      expiresAt: new Date(
        input.now().getTime() + 24 * 60 * 60 * 1000,
      ).toISOString(),
      createdAt,
      updatedAt: input.now().toISOString(),
    };
  };

  return {
    get,
    addItem(participantId, request) {
      const line = buildLine(participantId, request);
      merge([...items, line], line.id);
      return get();
    },
    updateItem(participantId, itemId, request) {
      const existing = ownLine(participantId, itemId);
      const rebuilt = buildLine(participantId, {
        productId: existing.productId,
        quantity: request.quantity ?? existing.quantity,
        selectedOptions:
          request.selectedOptions ??
          existing.selectedOptions.map(({ modifierId, optionId }) => ({
            modifierId,
            optionId,
          })),
        ...(request.notes === null
          ? {}
          : request.notes !== undefined
            ? { notes: request.notes }
            : existing.notes !== undefined
              ? { notes: existing.notes }
              : {}),
      });

      merge(
        items.map((item) =>
          item.id === itemId
            ? { ...rebuilt, id: existing.id, createdAt: existing.createdAt }
            : item,
        ),
        itemId,
      );
      return get();
    },
    removeItem(participantId, itemId) {
      ownLine(participantId, itemId);
      items = items.filter((item) => item.id !== itemId);
      return get();
    },
  };
}
