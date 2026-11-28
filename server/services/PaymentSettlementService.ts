import type Stripe from "stripe";
import { prisma } from "../lib/db.js";
import { cache } from "../lib/cache.js";
import logger from "../lib/logger.js";
import { stripe, stripeCurrency, toMinor } from "../lib/stripe.js";
import { getPayoutHoldDays } from "../lib/platformSettings.js";
import { auctionService } from "./AuctionService.js";

/**
 * Rozliczenia płatności – wszystko, co dzieje się z pieniędzmi po zapłacie.
 *
 * Model (Stripe Connect, „separate charges and transfers”):
 * 1. Kupujący płaci platformie pełną cenę (karta albo BLIK).
 * 2. Prowizja zostaje na koncie platformy, kwota sprzedającego czeka
 *    (payout HELD), aż kupujący potwierdzi odbiór albo minie
 *    PAYOUT_HOLD_DAYS dni (domyślnie 14).
 * 3. Potem przelew (transfer) na podłączone konto Stripe sprzedającego idzie
 *    sam; Stripe wypłaca go dalej na jego rachunek bankowy.
 * Zwrot przed wypłatą: pieniądze wracają do kupującego, wypłata jest
 * anulowana. Zwrot po wypłacie: najpierw cofamy przelew od sprzedającego.
 */

type Db = any;

export const SALE_TYPES = ["BUY_NOW", "WON_AUCTION"] as const;

export const PAYOUT = {
  HELD: "HELD",
  RELEASING: "RELEASING",
  RELEASED: "RELEASED",
  ON_HOLD: "ON_HOLD",
  CANCELLED: "CANCELLED",
  NOT_APPLICABLE: "NOT_APPLICABLE",
} as const;

const isSaleType = (type: string | null | undefined) =>
  type === "BUY_NOW" || type === "WON_AUCTION";

const db = () => prisma as Db;

// ---------------------------------------------------------------------------
// Konto Stripe sprzedającego
// ---------------------------------------------------------------------------

export interface ConnectStatus {
  accountId: string | null;
  connected: boolean;
  detailsSubmitted: boolean;
  payoutsEnabled: boolean;
  transfersActive: boolean;
  /** Może przyjmować wypłaty – warunek wystawiania aukcji. */
  ready: boolean;
  requirementsDue: string[];
}

const EMPTY_STATUS: ConnectStatus = {
  accountId: null,
  connected: false,
  detailsSubmitted: false,
  payoutsEnabled: false,
  transfersActive: false,
  ready: false,
  requirementsDue: [],
};

export async function getConnectStatus(
  accountId: string | null | undefined,
): Promise<ConnectStatus> {
  if (!accountId || !accountId.startsWith("acct_") || !stripe) {
    return { ...EMPTY_STATUS, accountId: accountId ?? null };
  }
  const account = await stripe.accounts.retrieve(accountId);
  const transfersActive = account.capabilities?.transfers === "active";
  const payoutsEnabled = Boolean(account.payouts_enabled);
  return {
    accountId,
    connected: true,
    detailsSubmitted: Boolean(account.details_submitted),
    payoutsEnabled,
    transfersActive,
    ready: transfersActive && payoutsEnabled,
    requirementsDue: account.requirements?.currently_due ?? [],
  };
}

/** Czy sprzedający może dostawać automatyczne wypłaty (admin – zawsze). */
export async function isSellerReadyForPayouts(user: {
  role?: string | null;
  stripeConnectId?: string | null;
} | null | undefined): Promise<boolean> {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  try {
    return (await getConnectStatus(user.stripeConnectId)).ready;
  } catch (err) {
    logger.warn(`Stripe Connect status lookup failed: ${(err as Error)?.message}`);
    return false;
  }
}

export const CONNECT_REQUIRED_ERROR =
  "Najpierw podłącz konto Stripe do wypłat w panelu użytkownika (zakładka Płatności). Pieniądze ze sprzedaży trafiają tam automatycznie.";

// ---------------------------------------------------------------------------
// Opłacona sesja Checkout
// ---------------------------------------------------------------------------

const invalidateCaches = (auctionId: string, userId?: string | null) => {
  cache.deletePattern("auctions:*");
  cache.delete(`auction:${auctionId}`);
  cache.delete(`auction:${auctionId}:bids`);
  if (userId) cache.delete(`user:${userId}:auctions`);
};

/**
 * Księguje opłaconą sesję: płatność → SUCCEEDED, skutki dla aukcji, wypłata
 * sprzedającego czeka (HELD). Wywołanie powtórzone przez Stripe niczego nie
 * dubluje. Gdy płatność nie może być przyjęta (aukcja sprzedana komuś innemu,
 * podwójna zapłata), pieniądze wracają automatycznie.
 */
export async function handleCheckoutPaid(
  session: Stripe.Checkout.Session,
  dbClient?: Db,
): Promise<{ applied: boolean; refunded: boolean }> {
  const database = dbClient || db();
  const md = session.metadata ?? {};
  const paymentId = md.paymentId;
  const auctionId = md.auctionId;
  const buyerId = md.buyerId;
  const paymentType = md.paymentType;

  if (!paymentId || !auctionId || !buyerId || !database) {
    logger.error("Stripe: paid session without required metadata", { sessionId: session.id });
    return { applied: false, refunded: false };
  }

  const existing = await database.payment.findUnique({ where: { id: paymentId } });
  if (!existing) {
    logger.error(`Stripe: payment ${paymentId} from session ${session.id} not found`);
    return { applied: false, refunded: false };
  }
  if (existing.status === "SUCCEEDED" || existing.status === "REFUNDED") {
    return { applied: false, refunded: false };
  }

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  // Identyfikator obciążenia jest potrzebny, żeby przelać pieniądze
  // sprzedającemu z tej konkretnej płatności (source_transaction).
  let chargeId: string | null = null;
  if (paymentIntentId && stripe) {
    try {
      const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
      chargeId =
        typeof pi.latest_charge === "string"
          ? pi.latest_charge
          : pi.latest_charge?.id ?? null;
    } catch (err) {
      logger.warn(`Stripe: could not read charge of ${paymentIntentId}: ${(err as Error)?.message}`);
    }
  }

  const isSale = isSaleType(paymentType);
  const commission = Number(md.commissionAmount);
  const sellerPayout = Number(md.sellerPayout);
  const baseAmount = Number(md.baseAmount);
  const releaseAt = new Date(Date.now() + getPayoutHoldDays() * 24 * 60 * 60 * 1000);

  let refundReason: string | null = null;
  let applied = false;

  await database.$transaction(async (tx: Db) => {
    // Jedna sprzedaż naraz dla aukcji: ta sama blokada co przy licytacji
    // i otwieraniu płatności.
    await tx.$queryRaw`SELECT id FROM auctions WHERE id = ${auctionId}::uuid FOR UPDATE`;

    const payment = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.status === "SUCCEEDED" || payment.status === "REFUNDED") {
      return; // równoległe powtórzenie tego samego zdarzenia
    }

    const auction = await tx.auction.findUnique({
      where: { id: auctionId },
      select: {
        status: true,
        winnerId: true,
        listingFeePaid: true,
        seller: { select: { role: true } },
      },
    });
    const auctionStatus = String(auction?.status ?? "").toUpperCase();

    if (isSale) {
      const otherSale = await tx.payment.findFirst({
        where: {
          auctionId,
          id: { not: paymentId },
          status: "SUCCEEDED",
          type: { in: [...SALE_TYPES] },
        },
        select: { id: true },
      });

      if (paymentType === "BUY_NOW") {
        if (auctionStatus === "ACTIVE" && !otherSale) {
          await tx.auction.update({
            where: { id: auctionId },
            data: {
              status: "COMPLETED",
              currentPrice:
                Number.isFinite(baseAmount) && baseAmount > 0
                  ? baseAmount
                  : Number(payment.amount),
              reserveMet: true,
              winnerId: buyerId,
            },
          });
        } else {
          refundReason =
            "Aukcja została sprzedana lub zakończona, zanim płatność „Kup teraz” się zakończyła.";
        }
      } else {
        if (otherSale) {
          refundReason = "Aukcja była już opłacona – druga płatność wraca do kupującego.";
        } else if (auction?.winnerId !== buyerId) {
          refundReason = "Płacący nie jest zwycięzcą aukcji.";
        } else {
          await tx.auction.update({
            where: { id: auctionId },
            data: { status: "COMPLETED" },
          });
          // Osobne obciążenie prowizją z dawnego modelu jest już zbędne
          await tx.payment.updateMany({
            where: { auctionId, type: "COMMISSION", status: "INITIATED" },
            data: { status: "CANCELLED" },
          });
        }
      }
    } else if (paymentType === "LISTING_FEE") {
      const otherFee = await tx.payment.findFirst({
        where: {
          auctionId,
          id: { not: paymentId },
          status: "SUCCEEDED",
          type: "LISTING_FEE",
        },
        select: { id: true },
      });
      if (otherFee || auction?.listingFeePaid) {
        refundReason = "Opłata za wystawienie tej aukcji była już uiszczona.";
      } else {
        await auctionService.markListingFeePaid(auctionId, tx);
      }
    } else if (paymentType === "COMMISSION") {
      // Dawny model: sprzedający płacił prowizję osobno
      await tx.auction.update({ where: { id: auctionId }, data: { status: "COMPLETED" } });
    }

    const sellerIsPlatform = !auction?.seller || auction.seller.role === "ADMIN";
    let payoutStatus: string | null = null;
    if (isSale) {
      payoutStatus = refundReason
        ? PAYOUT.CANCELLED
        : sellerIsPlatform
          ? PAYOUT.NOT_APPLICABLE
          : PAYOUT.HELD;
    }

    await tx.payment.update({
      where: { id: paymentId },
      data: {
        status: "SUCCEEDED",
        externalId: paymentIntentId ?? session.id,
        stripeChargeId: chargeId,
        rawResponse: session as any,
        ...(isSale
          ? {
              commissionAmount: Number.isFinite(commission) ? commission : null,
              sellerPayout: Number.isFinite(sellerPayout) ? sellerPayout : null,
              payoutStatus,
              payoutReleaseAt: payoutStatus === PAYOUT.HELD ? releaseAt : null,
            }
          : {}),
      },
    });
    applied = !refundReason;
  });

  invalidateCaches(auctionId, buyerId);

  if (refundReason) {
    try {
      await refundPayment(paymentId, { reason: refundReason, dbClient: database });
      logger.warn(`Stripe: payment ${paymentId} refunded automatically – ${refundReason}`);
      return { applied: false, refunded: true };
    } catch (err) {
      logger.error(
        `[Stripe] AUTOMATIC REFUND FAILED for payment ${paymentId} (auction ${auctionId}): ${(err as Error)?.message}`,
      );
      return { applied: false, refunded: false };
    }
  }

  if (applied) logger.info(`Stripe: payment ${paymentId} (${paymentType}) settled for auction ${auctionId}`);
  return { applied, refunded: false };
}

/** Płatność nie doszła do skutku (BLIK odrzucony, sesja wygasła). */
export async function markPaymentClosed(
  paymentId: string | undefined,
  status: "FAILED" | "CANCELLED",
  raw: unknown,
  dbClient?: Db,
) {
  const database = dbClient || db();
  if (!paymentId || !database) return;
  // Tylko płatność jeszcze otwarta – nigdy nie nadpisujemy opłaconej
  await database.payment.updateMany({
    where: { id: paymentId, status: { in: ["INITIATED", "PENDING"] } },
    data: { status, rawResponse: raw as any },
  });
}

// ---------------------------------------------------------------------------
// Zwroty
// ---------------------------------------------------------------------------

const resolvePaymentIntentId = async (payment: {
  externalId?: string | null;
}): Promise<string | null> => {
  const ref = payment.externalId ?? "";
  if (ref.startsWith("pi_")) return ref;
  if (ref.startsWith("cs_") && stripe) {
    const session = await stripe.checkout.sessions.retrieve(ref);
    return typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null;
  }
  return null;
};

/**
 * Pełny zwrot opłaconej płatności przez Stripe. Jeśli wypłata trafiła już do
 * sprzedającego, przelew jest najpierw cofany z jego konta Stripe.
 */
export async function refundPayment(
  paymentId: string,
  { reason, dbClient }: { reason: string; dbClient?: Db },
) {
  const database = dbClient || db();
  if (!stripe) throw new Error("Stripe nie jest skonfigurowany.");

  const payment = await database.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new Error("Nie znaleziono płatności.");
  if (payment.status === "REFUNDED") return payment;
  if (payment.status !== "SUCCEEDED") {
    throw new Error("Zwrócić można tylko opłaconą płatność.");
  }
  if (payment.payoutStatus === PAYOUT.RELEASING) {
    throw new Error("Wypłata dla sprzedającego właśnie się wykonuje – spróbuj za chwilę.");
  }

  const paymentIntentId = await resolvePaymentIntentId(payment);
  if (!paymentIntentId) {
    throw new Error("Ta płatność nie ma obciążenia w Stripe – zwrot trzeba zrobić poza systemem.");
  }

  if (payment.payoutStatus === PAYOUT.RELEASED && payment.payoutTransferId) {
    await stripe.transfers.createReversal(
      payment.payoutTransferId,
      { metadata: { paymentId, reason } },
      { idempotencyKey: `reversal_${paymentId}` },
    );
  }

  await stripe.refunds.create(
    {
      payment_intent: paymentIntentId,
      reason: "requested_by_customer",
      metadata: { paymentId, reason: reason.slice(0, 450) },
    },
    { idempotencyKey: `refund_${paymentId}` },
  );

  const updated = await database.payment.update({
    where: { id: paymentId },
    data: {
      status: "REFUNDED",
      refundedAmount: payment.amount,
      ...(isSaleType(payment.type) ? { payoutStatus: PAYOUT.CANCELLED } : {}),
    },
  });
  invalidateCaches(payment.auctionId, payment.userId);
  logger.info(`Payment ${paymentId} refunded: ${reason}`);
  return updated;
}

const findPaymentForCharge = async (
  database: Db,
  chargeId: string | null | undefined,
  paymentIntentId: string | null | undefined,
) => {
  const or: any[] = [];
  if (chargeId) or.push({ stripeChargeId: chargeId });
  if (paymentIntentId) or.push({ externalId: paymentIntentId });
  if (!or.length) return null;
  return database.payment.findFirst({ where: { OR: or } });
};

const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : value?.id ?? null;

/** Zwrot zrobiony w panelu Stripe – system dopasowuje się do niego. */
export async function handleChargeRefunded(charge: Stripe.Charge, dbClient?: Db) {
  const database = dbClient || db();
  const payment = await findPaymentForCharge(database, charge.id, idOf(charge.payment_intent as any));
  if (!payment) return;

  const refunded = (charge.amount_refunded ?? 0) / 100;
  const full = Boolean(charge.refunded);

  if (full && payment.status !== "REFUNDED") {
    if (payment.payoutStatus === PAYOUT.RELEASED && payment.payoutTransferId && stripe) {
      try {
        await stripe.transfers.createReversal(
          payment.payoutTransferId,
          { metadata: { paymentId: payment.id, reason: "refund from Stripe dashboard" } },
          { idempotencyKey: `reversal_${payment.id}` },
        );
      } catch (err) {
        logger.error(`[Stripe] Could not reverse payout ${payment.payoutTransferId}: ${(err as Error)?.message}`);
      }
    }
    await database.payment.update({
      where: { id: payment.id },
      data: {
        status: "REFUNDED",
        refundedAmount: refunded,
        ...(isSaleType(payment.type) && payment.payoutStatus !== PAYOUT.RELEASED
          ? { payoutStatus: PAYOUT.CANCELLED }
          : {}),
      },
    });
  } else if (!full) {
    // Częściowy zwrot: kwota wypłaty nie jest już pewna – wstrzymujemy ją
    await database.payment.update({
      where: { id: payment.id },
      data: {
        refundedAmount: refunded,
        ...(payment.payoutStatus === PAYOUT.HELD ? { payoutStatus: PAYOUT.ON_HOLD } : {}),
      },
    });
    logger.warn(`Payment ${payment.id} partially refunded (${refunded}) – payout on hold`);
  }
  invalidateCaches(payment.auctionId, payment.userId);
}

/** Spór (chargeback): wypłata stoi do rozstrzygnięcia. */
export async function handleDispute(
  dispute: Stripe.Dispute,
  phase: "created" | "closed",
  dbClient?: Db,
) {
  const database = dbClient || db();
  const payment = await findPaymentForCharge(
    database,
    idOf(dispute.charge as any),
    idOf(dispute.payment_intent as any),
  );
  if (!payment) return;

  if (phase === "created") {
    if (payment.payoutStatus === PAYOUT.HELD) {
      await database.payment.update({
        where: { id: payment.id },
        data: { payoutStatus: PAYOUT.ON_HOLD },
      });
    }
    logger.warn(`Dispute opened for payment ${payment.id} (${dispute.reason})`);
    return;
  }

  if (dispute.status === "won") {
    if (payment.payoutStatus === PAYOUT.ON_HOLD) {
      await database.payment.update({
        where: { id: payment.id },
        data: { payoutStatus: PAYOUT.HELD },
      });
    }
    return;
  }

  if (dispute.status === "lost") {
    if (payment.payoutStatus === PAYOUT.RELEASED && payment.payoutTransferId && stripe) {
      try {
        await stripe.transfers.createReversal(
          payment.payoutTransferId,
          { metadata: { paymentId: payment.id, reason: "dispute lost" } },
          { idempotencyKey: `reversal_${payment.id}` },
        );
      } catch (err) {
        logger.error(`[Stripe] Could not reverse payout after lost dispute: ${(err as Error)?.message}`);
      }
    }
    await database.payment.update({
      where: { id: payment.id },
      data: {
        status: "REFUNDED",
        refundedAmount: payment.amount,
        ...(isSaleType(payment.type) ? { payoutStatus: PAYOUT.CANCELLED } : {}),
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Wypłaty dla sprzedających
// ---------------------------------------------------------------------------

/**
 * Przelewa sprzedającemu jego część jednej sprzedaży. Bezpieczne przy
 * równoległym wywołaniu: wypłatę „zajmuje” zmiana HELD → RELEASING, a klucz
 * idempotencji Stripe nie pozwoli wysłać przelewu dwa razy.
 */
export async function releasePayout(
  paymentId: string,
  dbClient?: Db,
): Promise<{ released: boolean; reason?: string }> {
  const database = dbClient || db();
  if (!stripe) return { released: false, reason: "STRIPE_DISABLED" };

  const claimed = await database.payment.updateMany({
    where: { id: paymentId, status: "SUCCEEDED", payoutStatus: PAYOUT.HELD },
    data: { payoutStatus: PAYOUT.RELEASING },
  });
  if (!claimed?.count) return { released: false, reason: "NOT_HELD" };

  const backToHeld = () =>
    database.payment.update({
      where: { id: paymentId },
      data: { payoutStatus: PAYOUT.HELD },
    });

  try {
    const payment = await database.payment.findUnique({
      where: { id: paymentId },
      include: {
        auction: {
          select: {
            id: true,
            seller: { select: { id: true, role: true, stripeConnectId: true } },
          },
        },
      },
    });
    const seller = payment?.auction?.seller;
    const amount = Number(payment?.sellerPayout);

    if (!payment || !seller || seller.role === "ADMIN" || !(amount > 0)) {
      await database.payment.update({
        where: { id: paymentId },
        data: { payoutStatus: PAYOUT.NOT_APPLICABLE },
      });
      return { released: false, reason: "NOT_APPLICABLE" };
    }

    if (!(await isSellerReadyForPayouts(seller))) {
      // Sprzedający nie dokończył konta Stripe – próbujemy przy kolejnym przebiegu
      await backToHeld();
      return { released: false, reason: "SELLER_NOT_READY" };
    }

    const transfer = await stripe.transfers.create(
      {
        amount: toMinor(amount),
        currency: stripeCurrency(),
        destination: seller.stripeConnectId!,
        transfer_group: `auction_${payment.auctionId}`,
        ...(payment.stripeChargeId ? { source_transaction: payment.stripeChargeId } : {}),
        metadata: { paymentId, auctionId: payment.auctionId },
      },
      { idempotencyKey: `payout_${paymentId}` },
    );

    await database.payment.update({
      where: { id: paymentId },
      data: {
        payoutStatus: PAYOUT.RELEASED,
        payoutTransferId: transfer.id,
        payoutReleasedAt: new Date(),
      },
    });
    logger.info(`Payout ${transfer.id} (${amount} PLN) sent for payment ${paymentId}`);
    return { released: true };
  } catch (err) {
    logger.error(`Payout for payment ${paymentId} failed: ${(err as Error)?.message}`);
    await backToHeld().catch(() => {});
    return { released: false, reason: "TRANSFER_FAILED" };
  }
}

/** Zwalnia wypłaty, którym minął termin albo kupujący potwierdził odbiór. */
export async function releaseDuePayouts(dbClient?: Db) {
  const database = dbClient || db();
  if (!database || !stripe) return { released: 0 };

  // Wypłata „zawieszona” w trakcie wysyłania (np. restart serwera) wraca do
  // kolejki – klucz idempotencji chroni przed drugim przelewem.
  await database.payment.updateMany({
    where: {
      payoutStatus: PAYOUT.RELEASING,
      updatedAt: { lt: new Date(Date.now() - 10 * 60 * 1000) },
    },
    data: { payoutStatus: PAYOUT.HELD },
  });

  const due = await database.payment.findMany({
    where: {
      status: "SUCCEEDED",
      payoutStatus: PAYOUT.HELD,
      OR: [
        { payoutReleaseAt: { lte: new Date() } },
        { receiptConfirmedAt: { not: null } },
      ],
    },
    select: { id: true },
    orderBy: { payoutReleaseAt: "asc" },
    take: 20,
  });

  let released = 0;
  for (const { id } of due) {
    const result = await releasePayout(id, database);
    if (result.released) released++;
  }
  return { released };
}

/** Kupujący potwierdza odbiór – wypłata dla sprzedającego idzie od razu. */
export async function confirmReceipt(
  auctionId: string,
  buyerId: string,
  dbClient?: Db,
) {
  const database = dbClient || db();
  const payment = await database.payment.findFirst({
    where: {
      auctionId,
      userId: buyerId,
      status: "SUCCEEDED",
      type: { in: [...SALE_TYPES] },
    },
  });
  if (!payment) {
    const err: any = new Error("Nie znaleziono opłaconego zakupu tej aukcji.");
    err.statusCode = 404;
    throw err;
  }
  if (!payment.receiptConfirmedAt) {
    await database.payment.update({
      where: { id: payment.id },
      data: { receiptConfirmedAt: new Date() },
    });
  }
  const result = await releasePayout(payment.id, database);
  return { paymentId: payment.id, ...result };
}
