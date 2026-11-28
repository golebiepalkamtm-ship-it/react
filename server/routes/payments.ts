import express, { type Router } from "express";
import type Stripe from "stripe";
import { prisma } from "../lib/db.js";
import { validate } from "../middleware/validation.js";
import { authMiddleware } from "../middleware/auth.js";
import { z } from "zod";
import { BUY_NOW_HOLD_MS, splitSaleAmount } from "../utils/auctionRules.js";
import { stripe, stripeCurrency, clientUrl, toMinor } from "../lib/stripe.js";
import { getCommissionRate, getPlatformSettings } from "../lib/platformSettings.js";
import logger from "../lib/logger.js";
import { auctionService } from "../services/AuctionService.js";
import {
  SALE_TYPES,
  confirmReceipt,
  getConnectStatus,
  handleChargeRefunded,
  handleCheckoutPaid,
  handleDispute,
  markPaymentClosed,
} from "../services/PaymentSettlementService.js";

const router: Router = express.Router();

const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
const db = prisma as any;

const createCheckoutSchema = z.object({
  auctionId: z.string().uuid("Invalid auction ID format"),
  successUrl: z.string().url("Invalid success URL format").optional(),
  cancelUrl: z.string().url("Invalid cancel URL format").optional(),
});

const LISTING_FEE = 20; // PLN

/**
 * Sesja Stripe żyje 31 minut (najkrótszy czas, na jaki pozwala Stripe, to 30).
 * Przez ten czas „Kup teraz” jest zarezerwowane dla jednego kupującego, a ta
 * sama osoba po ponownym kliknięciu wraca do swojej otwartej sesji zamiast
 * otwierać drugą płatność.
 */
export const CHECKOUT_LIFETIME_MS = BUY_NOW_HOLD_MS;

const GENERIC_PAYMENT_ERROR =
  "Nie udało się rozpocząć płatności. Spróbuj ponownie za chwilę.";

class CheckoutError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

const sendError = (res: any, err: unknown, context: string) => {
  if (err instanceof CheckoutError) {
    return res
      .status(err.status)
      .json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
  }
  logger.error(`${context}: ${(err as Error)?.message}`, err);
  return res.status(500).json({ error: GENERIC_PAYMENT_ERROR });
};

/** Adres powrotu tylko w obrębie naszej strony – nie przekierowujemy nigdzie indziej. */
const safeReturnUrl = (candidate: string | undefined, fallback: string) => {
  if (!candidate) return fallback;
  try {
    return new URL(candidate).origin === new URL(clientUrl()).origin
      ? candidate
      : fallback;
  } catch {
    return fallback;
  }
};

type PaymentKind = "BUY_NOW" | "WON_AUCTION" | "LISTING_FEE";

interface Reservation {
  payment: any;
  reused: boolean;
  session: {
    title: string;
    amount: number;
    metadata: Record<string, string>;
    customerEmail?: string;
  };
}

/**
 * Rezerwuje płatność pod blokadą wiersza aukcji (ta sama blokada co przy
 * licytacji i przy księgowaniu webhooka), więc dwie płatności za jedną aukcję
 * nie mogą powstać jednocześnie.
 *
 * `validate` sprawdza aukcję już pod blokadą i zwraca kwotę oraz dane sesji.
 */
async function reservePayment(
  auctionId: string,
  userId: string,
  type: PaymentKind,
  validate: (tx: any) => Promise<Reservation["session"]>,
): Promise<Reservation> {
  return db.$transaction(async (tx: any) => {
    await tx.$queryRaw`SELECT id FROM auctions WHERE id = ${auctionId}::uuid FOR UPDATE`;

    const session = await validate(tx);

    const open = await tx.payment.findMany({
      where: {
        auctionId,
        type,
        status: { in: ["INITIATED", "PENDING"] },
        createdAt: { gt: new Date(Date.now() - CHECKOUT_LIFETIME_MS) },
      },
      orderBy: { createdAt: "desc" },
    });

    if (type === "BUY_NOW" && open.some((p: any) => p.userId !== userId)) {
      throw new CheckoutError(
        409,
        "Ktoś właśnie finalizuje zakup tej aukcji. Spróbuj ponownie za kilka minut.",
        "BUY_NOW_IN_PROGRESS",
      );
    }

    const own = open.find((p: any) => p.userId === userId);
    if (own) return { payment: own, reused: true, session };

    const payment = await tx.payment.create({
      data: {
        auctionId,
        userId,
        amount: session.amount,
        provider: "STRIPE",
        type,
        status: "INITIATED",
      },
    });
    return { payment, reused: false, session };
  });
}

/**
 * Zwraca adres płatności: otwartą sesję tego samego kupującego albo nową.
 * Dzięki temu dwa kliknięcia (albo dwie karty przeglądarki) nie dają
 * dwóch obciążeń.
 */
async function openCheckout(
  auctionId: string,
  userId: string,
  type: PaymentKind,
  validate: (tx: any) => Promise<Reservation["session"]>,
  urls: { successUrl?: string; cancelUrl?: string },
): Promise<{ url: string; paymentId: string }> {
  if (!stripe) throw new CheckoutError(503, "Płatności są chwilowo niedostępne.");

  let reservation = await reservePayment(auctionId, userId, type, validate);

  if (reservation.reused) {
    const previous = reservation.payment;
    if (previous.externalId?.startsWith("cs_")) {
      const existing = await stripe.checkout.sessions.retrieve(previous.externalId);
      if (existing.status === "open" && existing.url) {
        return { url: existing.url, paymentId: previous.id };
      }
      if (existing.status === "complete") {
        throw new CheckoutError(
          409,
          "Płatność za tę aukcję jest już przetwarzana. Odśwież stronę za chwilę.",
          "PAYMENT_PROCESSING",
        );
      }
      await markPaymentClosed(previous.id, "CANCELLED", existing);
    } else if (Date.now() - new Date(previous.createdAt).getTime() < 60_000) {
      throw new CheckoutError(
        409,
        "Płatność jest właśnie otwierana – poczekaj chwilę.",
        "PAYMENT_OPENING",
      );
    } else {
      await markPaymentClosed(previous.id, "FAILED", null);
    }
    reservation = await reservePayment(auctionId, userId, type, validate);
    if (reservation.reused) {
      throw new CheckoutError(409, "Płatność jest właśnie otwierana – poczekaj chwilę.", "PAYMENT_OPENING");
    }
  }

  const { payment, session: info } = reservation;
  const base = clientUrl();

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      // Bez listy metod: Stripe pokazuje metody włączone w panelu
      // (karta, BLIK) – BLIK potwierdza się asynchronicznie, patrz webhook.
      line_items: [
        {
          price_data: {
            currency: stripeCurrency(),
            unit_amount: toMinor(info.amount),
            product_data: { name: info.title },
          },
          quantity: 1,
        },
      ],
      payment_intent_data: {
        transfer_group: `auction_${auctionId}`,
        metadata: { ...info.metadata, paymentId: payment.id },
      },
      success_url: safeReturnUrl(
        urls.successUrl,
        `${base}/auctions/success?session_id={CHECKOUT_SESSION_ID}`,
      ),
      cancel_url: safeReturnUrl(urls.cancelUrl, `${base}/auctions/cancel`),
      expires_at: Math.floor((Date.now() + CHECKOUT_LIFETIME_MS) / 1000),
      metadata: { ...info.metadata, paymentId: payment.id },
      client_reference_id: payment.id,
      customer_email: info.customerEmail || undefined,
    });

    await db.payment.update({
      where: { id: payment.id },
      data: {
        externalId: session.id,
        approvalUrl: session.url || undefined,
        status: "PENDING",
      },
    });

    return { url: session.url as string, paymentId: payment.id };
  } catch (err) {
    await markPaymentClosed(payment.id, "FAILED", null).catch(() => {});
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Zakup: wygrana licytacja albo „Kup teraz”
// ---------------------------------------------------------------------------

router.post(
  "/stripe/checkout",
  validate(createCheckoutSchema, { sanitize: true }),
  async (req: any, res) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!prisma) return res.status(503).json({ error: GENERIC_PAYMENT_ERROR });

      if (req.user?.role !== "ADMIN") {
        const settings = await getPlatformSettings();
        if (settings.maintenance) {
          return res.status(503).json({
            error: "Platforma jest tymczasowo w trybie konserwacji.",
            code: "MAINTENANCE_MODE",
          });
        }
      }

      const { auctionId, successUrl, cancelUrl } = req.body as z.infer<
        typeof createCheckoutSchema
      >;

      // Rodzaj płatności ustalamy wstępnie, a pod blokadą sprawdzamy jeszcze raz
      const preview = await db.auction.findUnique({
        where: { id: auctionId },
        select: { winnerId: true },
      });
      if (!preview) return res.status(404).json({ error: "Nie znaleziono aukcji." });
      const kind: PaymentKind = preview.winnerId === userId ? "WON_AUCTION" : "BUY_NOW";

      const result = await openCheckout(
        auctionId,
        userId,
        kind,
        async (tx) => {
          const auction = await tx.auction.findUnique({
            where: { id: auctionId },
            include: {
              seller: { select: { id: true } },
              payments: {
                where: { status: "SUCCEEDED", type: { in: [...SALE_TYPES] } },
                select: { id: true },
              },
            },
          });
          if (!auction) throw new CheckoutError(404, "Nie znaleziono aukcji.");
          if (auction.payments.length > 0) {
            throw new CheckoutError(400, "Ta aukcja została już opłacona.");
          }
          if (auction.sellerId === userId) {
            throw new CheckoutError(400, "Nie możesz kupić własnej aukcji.");
          }

          const status = String(auction.status ?? "").toUpperCase();
          const endsAt = auction.endTime ? new Date(auction.endTime).getTime() : 0;
          let amount: number;

          if (kind === "WON_AUCTION") {
            const payable = ["ENDED_WAITING_PAYMENT", "COMPLETED", "SOLD"];
            if (auction.winnerId !== userId || !payable.includes(status)) {
              throw new CheckoutError(400, "Nie możesz opłacić tej aukcji.");
            }
            amount = Number(auction.currentPrice);
          } else {
            if (status !== "ACTIVE" || endsAt <= Date.now()) {
              throw new CheckoutError(
                400,
                "Nie możesz opłacić tej aukcji. Aukcja jest nieaktywna lub nie jesteś zwycięzcą.",
              );
            }
            const role = req.user?.role;
            if (role !== "USER_FULL_VERIFIED" && role !== "ADMIN") {
              throw new CheckoutError(403, "Twoje konto nie jest w pełni zweryfikowane.");
            }
            if (!auction.buyNowPrice) {
              throw new CheckoutError(400, "Ta aukcja nie ma opcji Kup teraz.");
            }
            amount = Number(auction.buyNowPrice);
            // Licytacja doszła już do ceny „Kup teraz” – kupno taniej niż
            // najwyższa oferta byłoby nieuczciwe wobec licytujących.
            if (Number(auction.currentPrice) >= amount) {
              throw new CheckoutError(
                400,
                "Licytacja osiągnęła już cenę Kup teraz – kup przez licytację.",
                "BUY_NOW_EXCEEDED",
              );
            }
          }

          if (!Number.isFinite(amount) || amount <= 0) {
            throw new CheckoutError(400, "Nieprawidłowa kwota do zapłaty.");
          }
          if (amount < 2) {
            throw new CheckoutError(400, "Minimalna kwota płatności to 2,00 PLN.");
          }

          // Kupujący płaci cenę sprzedaży i nic ponad nią. Prowizja (§3.2
          // regulaminu) jest kosztem sprzedającego i zostaje na platformie przy
          // wypłacie. Kto zapłacił ją osobno w dawnym modelie, nie płaci drugi raz.
          const commissionAlreadyPaid = await tx.payment.findFirst({
            where: { auctionId, type: "COMMISSION", status: "SUCCEEDED" },
            select: { id: true },
          });
          const { commission, sellerPayout } = splitSaleAmount(
            amount,
            commissionAlreadyPaid ? 0 : getCommissionRate(),
          );

          return {
            title: auction.title,
            amount,
            customerEmail: req.user?.email,
            metadata: {
              auctionId,
              buyerId: userId,
              paymentType: kind,
              baseAmount: String(amount),
              commissionAmount: String(commission),
              sellerPayout: String(sellerPayout),
            },
          };
        },
        { successUrl, cancelUrl },
      );

      res.json(result);
    } catch (error) {
      sendError(res, error, "Stripe checkout");
    }
  },
);

// ---------------------------------------------------------------------------
// Opłata za wystawienie aukcji
// ---------------------------------------------------------------------------

router.post(
  "/stripe/listing-fee",
  validate(createCheckoutSchema, { sanitize: true }),
  async (req: any, res) => {
    try {
      const userId = req.user?.id;
      const userRole = req.user?.role as string | undefined;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!prisma) return res.status(503).json({ error: GENERIC_PAYMENT_ERROR });

      const { auctionId, successUrl, cancelUrl } = req.body;

      // Administrator nie płaci za wystawienie
      if (userRole === "ADMIN") {
        const auction = await db.auction.findUnique({
          where: { id: auctionId },
          select: { id: true },
        });
        if (!auction) return res.status(404).json({ error: "Nie znaleziono aukcji." });
        await db.$transaction((tx: any) =>
          auctionService.markListingFeePaid(auctionId, tx),
        );
        return res.json({ free: true });
      }

      const result = await openCheckout(
        auctionId,
        userId,
        "LISTING_FEE",
        async (tx) => {
          const auction = await tx.auction.findUnique({ where: { id: auctionId } });
          if (!auction) throw new CheckoutError(404, "Nie znaleziono aukcji.");
          if (auction.sellerId !== userId) throw new CheckoutError(403, "Not owner");
          if (auction.listingFeePaid) {
            throw new CheckoutError(
              400,
              "Opłata za wystawienie tej aukcji została już uiszczona.",
            );
          }
          const status = String(auction.status ?? "").toUpperCase();
          if (!["WAITING_FOR_FEE", "DRAFT", "ACTIVE"].includes(status)) {
            throw new CheckoutError(400, "Tej aukcji nie można już opłacić.");
          }
          return {
            title: "Opłata za wystawienie aukcji",
            amount: LISTING_FEE,
            customerEmail: req.user?.email,
            metadata: {
              auctionId,
              buyerId: userId,
              paymentType: "LISTING_FEE",
            },
          };
        },
        { successUrl, cancelUrl },
      );

      res.json(result);
    } catch (error) {
      sendError(res, error, "Stripe listing fee");
    }
  },
);

// Prowizja nie jest osobną płatnością: zostaje na platformie przy wypłacie.
// Trasa zostaje tylko dla przeglądarki ze starą wersją strony.
router.post("/stripe/commission", (_req, res) => {
  res.status(410).json({
    error:
      "Prowizja jest potrącana z wypłaty po opłaceniu aukcji przez kupującego — osobna płatność nie jest wymagana.",
    code: "COMMISSION_DEDUCTED_FROM_PAYOUT",
  });
});

const verifySetupSessionSchema = z.object({
  sessionId: z.string().min(1, "Invalid session ID"),
});

async function persistCustomerFromSetupSession(
  session: Stripe.Checkout.Session,
  database: any,
): Promise<boolean> {
  if (session.mode !== "setup" || session.status !== "complete") return false;
  const userId = session.metadata?.userId;
  const setupIntentObj =
    typeof session.setup_intent === "object" && session.setup_intent !== null
      ? (session.setup_intent as Stripe.SetupIntent)
      : null;
  if (setupIntentObj && setupIntentObj.status !== "succeeded") return false;

  const customerId =
    (typeof session.customer === "string"
      ? session.customer
      : session.customer?.id) ??
    (setupIntentObj &&
      (typeof setupIntentObj.customer === "string"
        ? setupIntentObj.customer
        : setupIntentObj.customer?.id));

  if (!userId || !customerId || !database) return false;
  await database.user.update({
    where: { id: userId },
    data: { stripeCustomerId: customerId },
  });
  return true;
}

router.post("/stripe/setup-session", authMiddleware, async (req: any, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    if (!stripe) return res.status(503).json({ error: "Stripe disabled" });

    const user = await prisma!.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(404).json({ error: "User not found" });

    let customerId = user.stripeCustomerId;
    if (!customerId && user.email) {
      try {
        const existing = await stripe.customers.list({
          email: user.email,
          limit: 5,
        });
        const matched = existing.data.find((c) => c.metadata?.userId === user.id) ?? existing.data[0];
        if (matched) customerId = matched.id;
      } catch (err) {
        logger.warn("Stripe customer lookup failed, creating new:", err);
      }
    }
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email || undefined,
        name:
          `${user.first_name || ""} ${user.last_name || ""}`.trim() ||
          user.username ||
          undefined,
        metadata: { userId: user.id },
      });
      customerId = customer.id;
    }

    // Celowo nie zapisujemy stripeCustomerId w bazie przed faktycznym ukończeniem
    // sesji setup w Stripe – zapis nastąpi dopiero po potwierdzeniu karty.
    const session = await stripe.checkout.sessions.create({
      mode: "setup",
      customer: customerId,
      payment_method_types: ["card"],
      metadata: { userId: user.id, purpose: "card_setup" },
      setup_intent_data: { metadata: { userId: user.id } },
      success_url: `${clientUrl()}?payment_setup=success&setup_session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl()}?payment_setup=cancel`,
    });

    res.json({ url: session.url });
  } catch (error) {
    sendError(res, error, "Stripe setup session");
  }
});

router.post(
  "/stripe/verify-setup-session",
  authMiddleware,
  validate(verifySetupSessionSchema, { sanitize: true }),
  async (req: any, res) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      if (!stripe) return res.status(503).json({ error: "Stripe disabled" });

      const { sessionId } = req.body as z.infer<typeof verifySetupSessionSchema>;
      const session = await stripe.checkout.sessions.retrieve(sessionId, {
        expand: ["setup_intent"],
      });

      if (session.mode !== "setup") {
        return res.status(400).json({ error: "Nieprawidłowy typ sesji Stripe." });
      }
      if (session.metadata?.userId && session.metadata.userId !== userId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const persisted = await persistCustomerFromSetupSession(session, prisma);
      res.json({ completed: persisted, hasCard: persisted });
    } catch (error) {
      sendError(res, error, "Verify Stripe setup session");
    }
  },
);

// ---------------------------------------------------------------------------
// Konto Stripe sprzedającego (Stripe Connect Express) – wypłaty automatyczne
// ---------------------------------------------------------------------------

router.get("/connect/status", async (req: any, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { role: true, stripeConnectId: true },
    });
    if (!user) return res.status(404).json({ error: "User not found" });
    const status = await getConnectStatus(user.stripeConnectId);
    res.json({
      ...status,
      // Aukcje administratora sprzedaje platforma – nie potrzebuje wypłat
      ready: user.role === "ADMIN" ? true : status.ready,
      isPlatformAccount: user.role === "ADMIN",
    });
  } catch (error) {
    sendError(res, error, "Stripe connect status");
  }
});

router.post("/connect/onboard", async (req: any, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    if (!stripe) return res.status(503).json({ error: "Płatności są chwilowo niedostępne." });

    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, stripeConnectId: true },
    });
    if (!user) return res.status(404).json({ error: "User not found" });

    let accountId: string | null = user.stripeConnectId;
    if (!accountId || !accountId.startsWith("acct_")) {
      const account = await stripe.accounts.create(
        {
          type: "express",
          country: "PL",
          email: user.email || undefined,
          business_type: "individual",
          capabilities: { transfers: { requested: true } },
          business_profile: {
            product_description: "Sprzedaż gołębi pocztowych na aukcjach Pałka MTM",
          },
          metadata: { userId },
        },
        { idempotencyKey: `connect_account_${userId}` },
      );
      accountId = account.id;
      await db.user.update({
        where: { id: userId },
        data: { stripeConnectId: accountId },
      });
    }

    const base = clientUrl();
    const link = await stripe.accountLinks.create({
      account: accountId,
      type: "account_onboarding",
      refresh_url: `${base}/?stripe_connect=refresh`,
      return_url: `${base}/?stripe_connect=return`,
    });
    res.json({ url: link.url });
  } catch (error) {
    sendError(res, error, "Stripe connect onboarding");
  }
});

router.post("/connect/dashboard", async (req: any, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    if (!stripe) return res.status(503).json({ error: "Płatności są chwilowo niedostępne." });
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { stripeConnectId: true },
    });
    if (!user?.stripeConnectId) {
      return res.status(400).json({ error: "Najpierw podłącz konto Stripe." });
    }
    const link = await stripe.accounts.createLoginLink(user.stripeConnectId);
    res.json({ url: link.url });
  } catch (error) {
    sendError(res, error, "Stripe connect dashboard");
  }
});

// ---------------------------------------------------------------------------
// Potwierdzenie odbioru – wypłata dla sprzedającego od razu
// ---------------------------------------------------------------------------

router.post("/receipt/:auctionId", async (req: any, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    const parsed = z.string().uuid().safeParse(req.params.auctionId);
    if (!parsed.success) return res.status(400).json({ error: "Invalid auction id" });

    const result = await confirmReceipt(parsed.data, userId);
    res.json({ success: true, payoutReleased: result.released });
  } catch (error: any) {
    if (error?.statusCode === 404) return res.status(404).json({ error: error.message });
    sendError(res, error, "Confirm receipt");
  }
});

// ---------------------------------------------------------------------------
// Historia
// ---------------------------------------------------------------------------

router.get("/history", async (req: any, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    if (!prisma) return res.status(503).json({ error: GENERIC_PAYMENT_ERROR });

    const page = Math.max(1, parseInt(String(req.query.page || "1"), 10));
    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit || "20"), 10)));
    const skip = (page - 1) * limit;

    // Nieopłacone obciążenia prowizją z dawnego modelu nie są długiem
    const where = {
      userId,
      NOT: { type: "COMMISSION", status: "INITIATED" },
    };

    const [payments, total] = await Promise.all([
      db.payment.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: { auction: { select: { id: true, title: true } } },
      }),
      db.payment.count({ where }),
    ]);

    res.json({
      payments: payments.map((p: any) => ({
        id: p.id,
        amount: Number(p.amount),
        type: p.type,
        status: p.status,
        provider: p.provider,
        createdAt: p.createdAt,
        auctionId: p.auctionId,
        auctionTitle: p.auction?.title ?? null,
        payoutStatus: p.payoutStatus ?? null,
        payoutReleaseAt: p.payoutReleaseAt ?? null,
        receiptConfirmedAt: p.receiptConfirmedAt ?? null,
        refundedAmount: p.refundedAmount != null ? Number(p.refundedAmount) : null,
      })),
      total,
      page,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    sendError(res, error, "Payment history");
  }
});

/** Sprzedaże zalogowanego sprzedającego: ile prowizji, ile wypłaty i kiedy. */
router.get("/sales", async (req: any, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    if (!prisma) return res.status(503).json({ error: GENERIC_PAYMENT_ERROR });

    const sales = await db.payment.findMany({
      where: {
        type: { in: [...SALE_TYPES] },
        status: { in: ["SUCCEEDED", "REFUNDED"] },
        auction: { sellerId: userId },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { auction: { select: { id: true, title: true } } },
    });

    res.json({
      sales: sales.map((p: any) => ({
        id: p.id,
        auctionId: p.auctionId,
        auctionTitle: p.auction?.title ?? null,
        createdAt: p.createdAt,
        status: p.status,
        amount: Number(p.amount),
        commissionAmount: p.commissionAmount != null ? Number(p.commissionAmount) : null,
        sellerPayout: p.sellerPayout != null ? Number(p.sellerPayout) : null,
        payoutStatus: p.payoutStatus ?? null,
        payoutReleaseAt: p.payoutReleaseAt ?? null,
        payoutReleasedAt: p.payoutReleasedAt ?? null,
      })),
    });
  } catch (error) {
    sendError(res, error, "Seller sales");
  }
});

router.get("/session/:sessionId", async (req: any, res) => {
  try {
    if (!stripe) return res.status(503).json({ error: GENERIC_PAYMENT_ERROR });
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const session = await stripe.checkout.sessions.retrieve(req.params.sessionId);
    const paymentId = session.metadata?.paymentId;
    if (!paymentId) {
      return res.status(404).json({ error: "Payment not found for session" });
    }

    const payment = await db.payment.findUnique({
      where: { id: paymentId },
      include: { auction: { select: { id: true, title: true } } },
    });
    if (!payment || payment.userId !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    res.json({
      type: payment.type,
      status: payment.status,
      amount: Number(payment.amount),
      auctionId: payment.auctionId,
      auctionTitle: payment.auction?.title ?? "Aukcja",
      sessionStatus: session.status,
      // BLIK potwierdza się kilka sekund po powrocie – strona może poczekać
      paymentStatus: session.payment_status,
    });
  } catch (error) {
    sendError(res, error, "Payment session lookup");
  }
});

// ---------------------------------------------------------------------------
// Webhook Stripe
// ---------------------------------------------------------------------------

export const processStripeEvent = async (event: Stripe.Event, dbClient?: any) => {
  const database = dbClient || prisma;
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === "setup") {
        await persistCustomerFromSetupSession(session, database);
        break;
      }
      if (session.payment_status === "paid") {
        await handleCheckoutPaid(session, database);
      } else {
        // BLIK i inne metody asynchroniczne: wynik przyjdzie osobnym zdarzeniem
        const paymentId = session.metadata?.paymentId;
        if (paymentId) {
          await database.payment.updateMany({
            where: { id: paymentId, status: "INITIATED" },
            data: { status: "PENDING" },
          });
        }
        logger.info(`Checkout ${session.id} completed, payment still processing (${session.payment_status})`);
      }
      break;
    }

    case "checkout.session.async_payment_succeeded": {
      await handleCheckoutPaid(event.data.object as Stripe.Checkout.Session, database);
      break;
    }

    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      await markPaymentClosed(session.metadata?.paymentId, "FAILED", session, database);
      break;
    }

    case "checkout.session.expired": {
      const session = event.data.object as Stripe.Checkout.Session;
      await markPaymentClosed(session.metadata?.paymentId, "CANCELLED", session, database);
      break;
    }

    case "charge.refunded": {
      await handleChargeRefunded(event.data.object as Stripe.Charge, database);
      break;
    }

    case "charge.dispute.created": {
      await handleDispute(event.data.object as Stripe.Dispute, "created", database);
      break;
    }

    case "charge.dispute.closed": {
      await handleDispute(event.data.object as Stripe.Dispute, "closed", database);
      break;
    }

    case "payment_intent.payment_failed": {
      // Odrzucona karta w otwartej sesji to stan przejściowy – kupujący może
      // spróbować ponownie. Ostatecznie zamyka płatność wygaśnięcie sesji.
      const pi = event.data.object as Stripe.PaymentIntent;
      logger.info(`Payment attempt failed for ${pi.metadata?.paymentId ?? pi.id}: ${pi.last_payment_error?.code ?? "unknown"}`);
      break;
    }

    default:
      logger.info(`Unhandled Stripe event type: ${event.type}`);
      break;
  }
};

export const stripeWebhookHandler = async (req: any, res: any) => {
  if (!stripe || !stripeWebhookSecret) {
    logger.error("Stripe webhook: Missing configuration");
    return res.status(500).json({ error: "Stripe not configured" });
  }

  const sig = req.headers["stripe-signature"];
  if (!sig) return res.status(400).json({ error: "Missing signature" });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, stripeWebhookSecret);
  } catch (err: any) {
    logger.error(`Stripe webhook signature verification failed: ${err?.message}`);
    return res.status(400).json({ error: "Webhook signature verification failed" });
  }

  try {
    await processStripeEvent(event);
    res.json({ received: true });
  } catch (err: any) {
    // 500 = Stripe ponowi zdarzenie później
    logger.error(`Stripe webhook processing error (${event.type} ${event.id}): ${err?.message}`);
    res.status(500).json({ error: "Webhook handler failed" });
  }
};

export default router;
