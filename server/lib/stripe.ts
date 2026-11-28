import Stripe from "stripe";

/** Jeden klient Stripe dla całego backendu (null, gdy brak klucza). */
const secret = process.env.STRIPE_SECRET_KEY;

export const stripe: Stripe | null = secret
  ? new Stripe(secret, { apiVersion: "2024-06-20" as any })
  : null;

export const stripeCurrency = () =>
  (process.env.STRIPE_CURRENCY || "pln").toLowerCase();

export const clientUrl = () =>
  process.env.CLIENT_URL || "http://localhost:5173";

/** Kwota w złotych → grosze dla Stripe. */
export const toMinor = (amount: number) => Math.round(amount * 100);
