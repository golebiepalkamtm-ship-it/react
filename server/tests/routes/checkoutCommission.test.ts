import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// The shared Stripe client is created at import time, so the key and the
// module mock have to exist before anything is imported.
const stripeMocks = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = 'sk_test_dummy';
  return {
    sessionsCreate: vi.fn(),
    sessionsRetrieve: vi.fn(),
  };
});

vi.mock('stripe', () => ({
  default: class StripeMock {
    checkout = {
      sessions: {
        create: stripeMocks.sessionsCreate,
        retrieve: stripeMocks.sessionsRetrieve,
      },
    };
    accounts = { retrieve: vi.fn(), create: vi.fn(), createLoginLink: vi.fn() };
    accountLinks = { create: vi.fn() };
    customers = { create: vi.fn() };
    paymentIntents = { retrieve: vi.fn() };
    refunds = { create: vi.fn() };
    transfers = { create: vi.fn(), createReversal: vi.fn() };
    webhooks = { constructEvent: vi.fn() };
  },
}));

vi.mock('../../lib/db.js', () => {
  const prisma: any = {
    auction: { findUnique: vi.fn(), update: vi.fn() },
    payment: {
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    user: { findUnique: vi.fn() },
    $queryRaw: vi.fn(),
  };
  prisma.$transaction = vi.fn((fn: any) => fn(prisma));
  return { prisma, supabase: null };
});

import { prisma } from '../../lib/db.js';
import app from '../../app.js';
import { validatedEnv } from '../../lib/env.js';

const AUCTION_ID = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';
const SELLER_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const BUYER_ID = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
const OTHER_ID = 'c3d4e5f6-a7b8-4c9d-8e0f-2a3b4c5d6e7f';

const db = prisma as any;

const tokenFor = (sub: string) =>
  jwt.sign({ sub, role: 'USER_FULL_VERIFIED' }, validatedEnv.JWT_SECRET, {
    expiresIn: '1h',
  });

const wonAuction = (overrides: Record<string, unknown> = {}) => ({
  id: AUCTION_ID,
  title: 'Champion 2024',
  status: 'ENDED_WAITING_PAYMENT',
  currentPrice: 1000,
  buyNowPrice: null,
  endTime: new Date(Date.now() - 3_600_000),
  sellerId: SELLER_ID,
  winnerId: BUYER_ID,
  payments: [],
  seller: { id: SELLER_ID },
  ...overrides,
});

const buyNowAuction = (overrides: Record<string, unknown> = {}) =>
  wonAuction({
    status: 'ACTIVE',
    winnerId: null,
    currentPrice: 300,
    buyNowPrice: 800,
    endTime: new Date(Date.now() + 3_600_000),
    ...overrides,
  });

const checkout = (userId = BUYER_ID) =>
  request(app)
    .post('/api/payments/stripe/checkout')
    .set('Authorization', `Bearer ${tokenFor(userId)}`)
    .send({ auctionId: AUCTION_ID });

describe('POST /api/payments/stripe/checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation((fn: any) => fn(db));
    db.payment.findFirst.mockResolvedValue(null);
    db.payment.findMany.mockResolvedValue([]);
    db.payment.create.mockResolvedValue({ id: 'payment-1', createdAt: new Date() });
    db.payment.update.mockResolvedValue({});
    db.payment.updateMany.mockResolvedValue({ count: 1 });
    stripeMocks.sessionsCreate.mockResolvedValue({
      id: 'cs_test_1',
      url: 'https://checkout.stripe.test/cs_test_1',
    });
  });

  it('charges the buyer exactly the sale price and keeps the commission for the platform', async () => {
    db.auction.findUnique.mockResolvedValue(wonAuction());

    const res = await checkout();

    expect(res.status).toBe(200);
    expect(db.payment.create.mock.calls[0][0].data).toMatchObject({
      amount: 1000,
      type: 'WON_AUCTION',
    });

    const session = stripeMocks.sessionsCreate.mock.calls[0][0];
    expect(session.line_items[0].price_data.unit_amount).toBe(100_000);
    expect(session.metadata).toMatchObject({
      paymentId: 'payment-1',
      baseAmount: '1000',
      commissionAmount: '100',
      sellerPayout: '900',
    });
    // Separate charge: the platform collects, the seller is paid later by transfer
    expect(session.payment_intent_data.transfer_group).toBe(`auction_${AUCTION_ID}`);
    expect(session.payment_intent_data.metadata.paymentId).toBe('payment-1');
    expect(session.payment_intent_data.application_fee_amount).toBeUndefined();
    expect(session.payment_intent_data.transfer_data).toBeUndefined();
    // Payment methods come from the Stripe dashboard (card, BLIK)
    expect(session.payment_method_types).toBeUndefined();
    expect(session.expires_at).toBeGreaterThan(Date.now() / 1000);
  });

  it('does not take the commission twice from a seller who already paid it separately', async () => {
    db.auction.findUnique.mockResolvedValue(wonAuction());
    db.payment.findFirst.mockResolvedValue({ id: 'old-commission' });

    await checkout();

    const session = stripeMocks.sessionsCreate.mock.calls[0][0];
    expect(session.metadata).toMatchObject({
      commissionAmount: '0',
      sellerPayout: '1000',
    });
  });

  it('refuses "Kup teraz" once bidding has reached the buy-now price', async () => {
    db.auction.findUnique.mockResolvedValue(buyNowAuction({ currentPrice: 800 }));

    const res = await checkout();

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BUY_NOW_EXCEEDED');
    expect(stripeMocks.sessionsCreate).not.toHaveBeenCalled();
  });

  it('holds "Kup teraz" for the buyer who is already paying', async () => {
    db.auction.findUnique.mockResolvedValue(buyNowAuction());
    db.payment.findMany.mockResolvedValue([
      { id: 'p-other', userId: OTHER_ID, createdAt: new Date() },
    ]);

    const res = await checkout();

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('BUY_NOW_IN_PROGRESS');
    expect(db.payment.create).not.toHaveBeenCalled();
  });

  it('sends a second click back to the open session instead of opening a second payment', async () => {
    db.auction.findUnique.mockResolvedValue(wonAuction());
    db.payment.findMany.mockResolvedValue([
      { id: 'p-open', userId: BUYER_ID, externalId: 'cs_open', createdAt: new Date() },
    ]);
    stripeMocks.sessionsRetrieve.mockResolvedValue({
      id: 'cs_open',
      status: 'open',
      url: 'https://checkout.stripe.test/cs_open',
    });

    const res = await checkout();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      url: 'https://checkout.stripe.test/cs_open',
      paymentId: 'p-open',
    });
    expect(db.payment.create).not.toHaveBeenCalled();
    expect(stripeMocks.sessionsCreate).not.toHaveBeenCalled();
  });

  it('closes an expired session and opens a fresh one', async () => {
    db.auction.findUnique.mockResolvedValue(wonAuction());
    db.payment.findMany
      .mockResolvedValueOnce([
        { id: 'p-old', userId: BUYER_ID, externalId: 'cs_old', createdAt: new Date() },
      ])
      .mockResolvedValueOnce([]);
    stripeMocks.sessionsRetrieve.mockResolvedValue({ id: 'cs_old', status: 'expired' });

    const res = await checkout();

    expect(res.status).toBe(200);
    expect(db.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'p-old' }),
        data: expect.objectContaining({ status: 'CANCELLED' }),
      }),
    );
    expect(stripeMocks.sessionsCreate).toHaveBeenCalledTimes(1);
  });

  it('reports a paid-but-still-processing session (BLIK) instead of charging again', async () => {
    db.auction.findUnique.mockResolvedValue(wonAuction());
    db.payment.findMany.mockResolvedValue([
      { id: 'p-blik', userId: BUYER_ID, externalId: 'cs_blik', createdAt: new Date() },
    ]);
    stripeMocks.sessionsRetrieve.mockResolvedValue({ id: 'cs_blik', status: 'complete' });

    const res = await checkout();

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PAYMENT_PROCESSING');
    expect(stripeMocks.sessionsCreate).not.toHaveBeenCalled();
  });

  it('hides Stripe errors from the buyer and closes the unused payment', async () => {
    db.auction.findUnique.mockResolvedValue(wonAuction());
    stripeMocks.sessionsCreate.mockRejectedValue(new Error('No such price: secret detail'));

    const res = await checkout();

    expect(res.status).toBe(500);
    expect(res.body.error).not.toMatch(/secret detail/);
    expect(db.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'payment-1' }),
        data: expect.objectContaining({ status: 'FAILED' }),
      }),
    );
  });

  it('ignores a return address outside the site', async () => {
    db.auction.findUnique.mockResolvedValue(wonAuction());

    await request(app)
      .post('/api/payments/stripe/checkout')
      .set('Authorization', `Bearer ${tokenFor(BUYER_ID)}`)
      .send({ auctionId: AUCTION_ID, successUrl: 'https://evil.example/phish' });

    const session = stripeMocks.sessionsCreate.mock.calls[0][0];
    expect(session.success_url).not.toContain('evil.example');
  });
});

describe('POST /api/payments/stripe/commission', () => {
  it('no longer opens a separate commission payment', async () => {
    const res = await request(app)
      .post('/api/payments/stripe/commission')
      .set('Authorization', `Bearer ${tokenFor(BUYER_ID)}`)
      .send({ auctionId: AUCTION_ID });

    expect(res.status).toBe(410);
    expect(res.body.code).toBe('COMMISSION_DEDUCTED_FROM_PAYOUT');
  });
});
