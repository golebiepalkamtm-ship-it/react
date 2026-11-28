import { describe, it, expect, vi, beforeEach } from 'vitest';

const stripeMocks = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = 'sk_test_dummy';
  return {
    piRetrieve: vi.fn(),
    refundsCreate: vi.fn(),
    transfersCreate: vi.fn(),
    transfersReverse: vi.fn(),
    accountsRetrieve: vi.fn(),
  };
});

vi.mock('stripe', () => ({
  default: class StripeMock {
    paymentIntents = { retrieve: stripeMocks.piRetrieve };
    refunds = { create: stripeMocks.refundsCreate };
    transfers = {
      create: stripeMocks.transfersCreate,
      createReversal: stripeMocks.transfersReverse,
    };
    accounts = { retrieve: stripeMocks.accountsRetrieve };
    checkout = { sessions: { retrieve: vi.fn() } };
  },
}));

vi.mock('../../lib/db.js', () => ({ prisma: null, supabase: null }));
vi.mock('../../services/AuctionService.js', () => ({
  auctionService: { markListingFeePaid: vi.fn() },
}));

import {
  handleCheckoutPaid,
  handleDispute,
  refundPayment,
  releasePayout,
  PAYOUT,
} from '../../services/PaymentSettlementService.js';
import { processStripeEvent } from '../../routes/payments.js';

const AUCTION_ID = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';

const makeDb = () => {
  const db: any = {
    auction: { findUnique: vi.fn(), update: vi.fn() },
    payment: {
      findUnique: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockImplementation(({ data }: any) => Promise.resolve(data)),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $queryRaw: vi.fn(),
  };
  db.$transaction = vi.fn((fn: any) => fn(db));
  return db;
};

const paidSession = (type: string, overrides: Record<string, unknown> = {}) =>
  ({
    id: 'cs_1',
    payment_status: 'paid',
    payment_intent: 'pi_1',
    metadata: {
      paymentId: 'pay-1',
      auctionId: AUCTION_ID,
      buyerId: 'buyer-1',
      paymentType: type,
      baseAmount: '1000',
      commissionAmount: '100',
      sellerPayout: '900',
    },
    ...overrides,
  }) as any;

const paymentUpdates = (db: any) =>
  db.payment.update.mock.calls.map((c: any) => c[0].data);

describe('handleCheckoutPaid', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stripeMocks.piRetrieve.mockResolvedValue({ id: 'pi_1', latest_charge: 'ch_1' });
  });

  it('sells a "Kup teraz" auction and holds the seller payout', async () => {
    const db = makeDb();
    db.payment.findUnique.mockResolvedValue({ id: 'pay-1', status: 'PENDING', amount: 1000 });
    db.auction.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      winnerId: null,
      seller: { role: 'USER_FULL_VERIFIED' },
    });

    const result = await handleCheckoutPaid(paidSession('BUY_NOW'), db);

    expect(result).toEqual({ applied: true, refunded: false });
    expect(db.auction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'COMPLETED', winnerId: 'buyer-1' }),
      }),
    );
    const saved = paymentUpdates(db)[0];
    expect(saved).toMatchObject({
      status: 'SUCCEEDED',
      externalId: 'pi_1',
      stripeChargeId: 'ch_1',
      commissionAmount: 100,
      sellerPayout: 900,
      payoutStatus: PAYOUT.HELD,
    });
    const days = (saved.payoutReleaseAt.getTime() - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(14);
    expect(stripeMocks.refundsCreate).not.toHaveBeenCalled();
  });

  it('does nothing when Stripe delivers the same payment again', async () => {
    const db = makeDb();
    db.payment.findUnique.mockResolvedValue({ id: 'pay-1', status: 'SUCCEEDED' });

    const result = await handleCheckoutPaid(paidSession('BUY_NOW'), db);

    expect(result.applied).toBe(false);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.payment.update).not.toHaveBeenCalled();
  });

  it('refunds a "Kup teraz" payment for an auction that was sold meanwhile', async () => {
    const db = makeDb();
    db.payment.findUnique
      .mockResolvedValueOnce({ id: 'pay-1', status: 'PENDING', amount: 800 })
      .mockResolvedValueOnce({ id: 'pay-1', status: 'PENDING', amount: 800 })
      .mockResolvedValue({
        id: 'pay-1',
        status: 'SUCCEEDED',
        type: 'BUY_NOW',
        amount: 800,
        externalId: 'pi_1',
        auctionId: AUCTION_ID,
        payoutStatus: PAYOUT.CANCELLED,
      });
    db.auction.findUnique.mockResolvedValue({
      status: 'ENDED_WAITING_PAYMENT',
      winnerId: 'someone-else',
      seller: { role: 'USER_FULL_VERIFIED' },
    });

    const result = await handleCheckoutPaid(paidSession('BUY_NOW'), db);

    expect(result).toEqual({ applied: false, refunded: true });
    expect(db.auction.update).not.toHaveBeenCalled();
    expect(stripeMocks.refundsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: 'pi_1' }),
      { idempotencyKey: 'refund_pay-1' },
    );
    expect(paymentUpdates(db).at(-1)).toMatchObject({ status: 'REFUNDED' });
  });

  it('refunds a second payment for an auction that is already paid', async () => {
    const db = makeDb();
    db.payment.findUnique
      .mockResolvedValueOnce({ id: 'pay-1', status: 'PENDING', amount: 1000 })
      .mockResolvedValueOnce({ id: 'pay-1', status: 'PENDING', amount: 1000 })
      .mockResolvedValue({
        id: 'pay-1',
        status: 'SUCCEEDED',
        type: 'WON_AUCTION',
        amount: 1000,
        externalId: 'pi_1',
        auctionId: AUCTION_ID,
      });
    db.payment.findFirst.mockResolvedValue({ id: 'pay-0' });
    db.auction.findUnique.mockResolvedValue({
      status: 'COMPLETED',
      winnerId: 'buyer-1',
      seller: { role: 'USER_FULL_VERIFIED' },
    });

    const result = await handleCheckoutPaid(paidSession('WON_AUCTION'), db);

    expect(result.refunded).toBe(true);
    expect(stripeMocks.refundsCreate).toHaveBeenCalledTimes(1);
  });

  it('keeps the whole price for the platform when the platform itself sold the bird', async () => {
    const db = makeDb();
    db.payment.findUnique.mockResolvedValue({ id: 'pay-1', status: 'PENDING', amount: 1000 });
    db.auction.findUnique.mockResolvedValue({
      status: 'ENDED_WAITING_PAYMENT',
      winnerId: 'buyer-1',
      seller: { role: 'ADMIN' },
    });

    await handleCheckoutPaid(paidSession('WON_AUCTION'), db);

    expect(paymentUpdates(db)[0].payoutStatus).toBe(PAYOUT.NOT_APPLICABLE);
  });
});

describe('processStripeEvent', () => {
  beforeEach(() => vi.clearAllMocks());

  it('waits for BLIK confirmation instead of treating the order as paid', async () => {
    const db = makeDb();

    await processStripeEvent(
      {
        type: 'checkout.session.completed',
        data: { object: paidSession('BUY_NOW', { payment_status: 'unpaid' }) },
      } as any,
      db,
    );

    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: 'INITIATED' },
      data: { status: 'PENDING' },
    });
  });

  it('never overwrites a paid payment when its session expires', async () => {
    const db = makeDb();

    await processStripeEvent(
      { type: 'checkout.session.expired', data: { object: paidSession('BUY_NOW') } } as any,
      db,
    );

    expect(db.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pay-1', status: { in: ['INITIATED', 'PENDING'] } },
      }),
    );
  });
});

describe('releasePayout', () => {
  beforeEach(() => vi.clearAllMocks());

  const heldPayment = {
    id: 'pay-1',
    auctionId: AUCTION_ID,
    sellerPayout: 900,
    stripeChargeId: 'ch_1',
    auction: {
      id: AUCTION_ID,
      seller: { id: 'seller-1', role: 'USER_FULL_VERIFIED', stripeConnectId: 'acct_1' },
    },
  };

  it('transfers the seller share to the connected Stripe account once', async () => {
    const db = makeDb();
    db.payment.findUnique.mockResolvedValue(heldPayment);
    stripeMocks.accountsRetrieve.mockResolvedValue({
      capabilities: { transfers: 'active' },
      payouts_enabled: true,
    });
    stripeMocks.transfersCreate.mockResolvedValue({ id: 'tr_1' });

    const result = await releasePayout('pay-1', db);

    expect(result).toEqual({ released: true });
    expect(stripeMocks.transfersCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 90_000,
        destination: 'acct_1',
        source_transaction: 'ch_1',
        transfer_group: `auction_${AUCTION_ID}`,
      }),
      { idempotencyKey: 'payout_pay-1' },
    );
    expect(paymentUpdates(db).at(-1)).toMatchObject({
      payoutStatus: PAYOUT.RELEASED,
      payoutTransferId: 'tr_1',
    });
  });

  it('waits when the seller has not finished the Stripe account', async () => {
    const db = makeDb();
    db.payment.findUnique.mockResolvedValue(heldPayment);
    stripeMocks.accountsRetrieve.mockResolvedValue({
      capabilities: { transfers: 'inactive' },
      payouts_enabled: false,
    });

    const result = await releasePayout('pay-1', db);

    expect(result).toEqual({ released: false, reason: 'SELLER_NOT_READY' });
    expect(stripeMocks.transfersCreate).not.toHaveBeenCalled();
    expect(paymentUpdates(db).at(-1)).toMatchObject({ payoutStatus: PAYOUT.HELD });
  });

  it('skips a payout another worker already took', async () => {
    const db = makeDb();
    db.payment.updateMany.mockResolvedValue({ count: 0 });

    const result = await releasePayout('pay-1', db);

    expect(result).toEqual({ released: false, reason: 'NOT_HELD' });
    expect(stripeMocks.transfersCreate).not.toHaveBeenCalled();
  });
});

describe('refundPayment', () => {
  beforeEach(() => vi.clearAllMocks());

  it('takes the payout back from the seller before refunding the buyer', async () => {
    const db = makeDb();
    db.payment.findUnique.mockResolvedValue({
      id: 'pay-1',
      status: 'SUCCEEDED',
      type: 'BUY_NOW',
      amount: 1000,
      externalId: 'pi_1',
      auctionId: AUCTION_ID,
      payoutStatus: PAYOUT.RELEASED,
      payoutTransferId: 'tr_1',
    });

    await refundPayment('pay-1', { reason: 'test', dbClient: db });

    expect(stripeMocks.transfersReverse).toHaveBeenCalledWith(
      'tr_1',
      expect.any(Object),
      { idempotencyKey: 'reversal_pay-1' },
    );
    expect(stripeMocks.refundsCreate).toHaveBeenCalled();
    expect(stripeMocks.transfersReverse.mock.invocationCallOrder[0]).toBeLessThan(
      stripeMocks.refundsCreate.mock.invocationCallOrder[0],
    );
    expect(paymentUpdates(db).at(-1)).toMatchObject({
      status: 'REFUNDED',
      payoutStatus: PAYOUT.CANCELLED,
    });
  });

  it('refuses to refund a payment that was never paid', async () => {
    const db = makeDb();
    db.payment.findUnique.mockResolvedValue({ id: 'pay-1', status: 'PENDING' });

    await expect(refundPayment('pay-1', { reason: 'x', dbClient: db })).rejects.toThrow();
    expect(stripeMocks.refundsCreate).not.toHaveBeenCalled();
  });
});

describe('handleDispute', () => {
  beforeEach(() => vi.clearAllMocks());

  it('stops the payout while a chargeback is open', async () => {
    const db = makeDb();
    db.payment.findFirst.mockResolvedValue({ id: 'pay-1', payoutStatus: PAYOUT.HELD });

    await handleDispute({ charge: 'ch_1', reason: 'fraudulent' } as any, 'created', db);

    expect(paymentUpdates(db)[0]).toEqual({ payoutStatus: PAYOUT.ON_HOLD });
  });
});
