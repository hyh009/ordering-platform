import type { CartEntity } from '@src/models/cart/model';

export type SimulatorCartInput = {
  cartId: string;
  storeId: string;
  organizationId: string;
  participantId: string;
  serviceFeeRate: number;
  now: () => Date;
};

/**
 * The one cart a simulated conversation owns. Created directly, not through
 * create-cart, so the store-hours and join-code checks do not apply.
 */
export function createSimulatorCartEntity(
  input: SimulatorCartInput,
): CartEntity {
  const now = input.now();

  return {
    id: input.cartId,
    organizationId: input.organizationId,
    storeId: input.storeId,
    orderType: 'dine_in',
    checkoutMode: 'pay_later',
    status: 'active',
    participants: [
      { id: input.participantId, avatarKey: 'owl', joinedAt: now },
    ],
    items: [],
    subtotal: 0,
    serviceFeeRate: input.serviceFeeRate,
    serviceFeeAmount: 0,
    totalAmount: 0,
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
  };
}
