import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

const stripeMocks = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  return {
    sessionsCreate: vi.fn(),
    sessionsRetrieve: vi.fn(),
    customersList: vi.fn(),
    customersCreate: vi.fn(),
  };
});

vi.mock("stripe", () => ({
  default: class StripeMock {
    checkout = {
      sessions: {
        create: stripeMocks.sessionsCreate,
        retrieve: stripeMocks.sessionsRetrieve,
      },
    };
    customers = {
      list: stripeMocks.customersList,
      create: stripeMocks.customersCreate,
    };
    accounts = { retrieve: vi.fn(), create: vi.fn(), createLoginLink: vi.fn() };
    accountLinks = { create: vi.fn() };
    paymentIntents = { retrieve: vi.fn() };
    refunds = { create: vi.fn() };
    transfers = { create: vi.fn(), createReversal: vi.fn() };
    webhooks = { constructEvent: vi.fn() };
  },
}));

vi.mock("../../lib/db.js", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
  supabase: null,
}));

import { prisma } from "../../lib/db.js";
import app from "../../app.js";
import { processStripeEvent } from "../../routes/payments.js";
import { validatedEnv } from "../../lib/env.js";

const USER_ID = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const OTHER_USER_ID = "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e";
const db = prisma as any;

const tokenFor = (userId: string) =>
  jwt.sign({ sub: userId, role: "USER_FULL_VERIFIED" }, validatedEnv.JWT_SECRET, {
    expiresIn: "1h",
  });

describe("Stripe card setup verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("setup-session does not persist stripeCustomerId before card completion", async () => {
    db.user.findUnique.mockResolvedValue({
      id: USER_ID,
      email: "buyer@example.com",
      username: "buyer",
      first_name: "Jan",
      last_name: "Nowak",
      stripeCustomerId: null,
    });
    stripeMocks.customersList.mockResolvedValue({ data: [] });
    stripeMocks.customersCreate.mockResolvedValue({ id: "cus_pending_123" });
    stripeMocks.sessionsCreate.mockResolvedValue({
      id: "cs_setup_123",
      url: "https://checkout.stripe.com/c/pay/cs_setup_123",
    });

    const res = await request(app)
      .post("/api/payments/stripe/setup-session")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.url).toContain("cs_setup_123");
    expect(db.user.update).not.toHaveBeenCalled();
    expect(stripeMocks.sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "setup",
        customer: "cus_pending_123",
        metadata: expect.objectContaining({ userId: USER_ID }),
        success_url: expect.stringContaining("setup_session_id={CHECKOUT_SESSION_ID}"),
      }),
    );
  });

  it("verify-setup-session persists stripeCustomerId only when setup succeeded", async () => {
    stripeMocks.sessionsRetrieve.mockResolvedValue({
      id: "cs_setup_123",
      mode: "setup",
      status: "complete",
      customer: "cus_verified_123",
      metadata: { userId: USER_ID },
      setup_intent: { status: "succeeded", customer: "cus_verified_123" },
    });
    db.user.update.mockResolvedValue({ id: USER_ID, stripeCustomerId: "cus_verified_123" });

    const res = await request(app)
      .post("/api/payments/stripe/verify-setup-session")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send({ sessionId: "cs_setup_123" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ completed: true, hasCard: true });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { stripeCustomerId: "cus_verified_123" },
    });
  });

  it("verify-setup-session rejects session owned by another user", async () => {
    stripeMocks.sessionsRetrieve.mockResolvedValue({
      id: "cs_setup_other",
      mode: "setup",
      status: "complete",
      customer: "cus_other",
      metadata: { userId: OTHER_USER_ID },
      setup_intent: { status: "succeeded" },
    });

    const res = await request(app)
      .post("/api/payments/stripe/verify-setup-session")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send({ sessionId: "cs_setup_other" });

    expect(res.status).toBe(403);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("processStripeEvent saves stripeCustomerId on completed setup webhook", async () => {
    db.user.update.mockResolvedValue({ id: USER_ID, stripeCustomerId: "cus_hook_123" });

    await processStripeEvent(
      {
        id: "evt_setup_1",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_setup_hook",
            mode: "setup",
            status: "complete",
            customer: "cus_hook_123",
            metadata: { userId: USER_ID },
          },
        },
      } as any,
      db,
    );

    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { stripeCustomerId: "cus_hook_123" },
    });
  });
});

