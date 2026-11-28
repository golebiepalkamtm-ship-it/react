import { cache } from "./cache.js";
import { prisma } from "./db.js";

/**
 * Prowizja platformy w procentach – jedno źródło dla płatności, zamykania
 * aukcji i panelu admina. Regulamin (§3.2) mówi o 10%.
 */
export const DEFAULT_COMMISSION_PERCENT = 10;

export const PLATFORM_SETTINGS_CACHE_KEY = "system:platform_settings";
const SETTINGS_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface PlatformSettingsState {
  registration: boolean;
  email_verify: boolean;
  push: boolean;
  maintenance: boolean;
  commission: number;
  minBid: number;
  maxAuctions: number;
  stripeMode: "test" | "live";
}

function initialCommission(): number {
  const fromEnv = Number(process.env.PLATFORM_COMMISSION_PERCENT);
  if (Number.isFinite(fromEnv) && fromEnv >= 0 && fromEnv <= 100) return fromEnv;
  return DEFAULT_COMMISSION_PERCENT;
}

function defaultSettings(): PlatformSettingsState {
  return {
    registration: true,
    email_verify: true,
    push: true,
    maintenance: false,
    commission: initialCommission(),
    minBid: 50,
    maxAuctions: 10,
    stripeMode: process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_") ? "live" : "test",
  };
}

let inMemorySettings: PlatformSettingsState = defaultSettings();

function normalizeDbRow(row: Record<string, any>): PlatformSettingsState {
  return {
    registration: row.registration !== undefined ? Boolean(row.registration) : true,
    email_verify:
      row.emailVerify !== undefined
        ? Boolean(row.emailVerify)
        : row.email_verify !== undefined
          ? Boolean(row.email_verify)
          : true,
    push: row.push !== undefined ? Boolean(row.push) : true,
    maintenance: row.maintenance !== undefined ? Boolean(row.maintenance) : false,
    commission:
      row.commission !== undefined && Number.isFinite(Number(row.commission))
        ? Number(row.commission)
        : initialCommission(),
    minBid:
      row.minBid !== undefined && Number.isFinite(Number(row.minBid))
        ? Number(row.minBid)
        : 50,
    maxAuctions:
      row.maxAuctions !== undefined && Number.isFinite(Number(row.maxAuctions))
        ? Number(row.maxAuctions)
        : 10,
    stripeMode:
      row.stripeMode === "live" || row.stripe_mode === "live" ? "live" : "test",
  };
}

export async function getPlatformSettings(): Promise<PlatformSettingsState> {
  const cached = cache.get<PlatformSettingsState>(PLATFORM_SETTINGS_CACHE_KEY);
  if (cached) return cached;

  const delegate = (prisma as any)?.platformSetting;
  if (delegate && typeof delegate.findUnique === "function") {
    try {
      const row = await delegate.findUnique({ where: { id: "default" } });
      if (row) {
        inMemorySettings = normalizeDbRow(row);
        cache.set(PLATFORM_SETTINGS_CACHE_KEY, inMemorySettings, SETTINGS_TTL_MS);
        return inMemorySettings;
      }
    } catch {
      // Tabela platform_settings może jeszcze nie istnieć przed migracją SQL
    }
  }

  cache.set(PLATFORM_SETTINGS_CACHE_KEY, inMemorySettings, SETTINGS_TTL_MS);
  return inMemorySettings;
}

export async function savePlatformSettings(
  patch: Partial<PlatformSettingsState>,
): Promise<PlatformSettingsState> {
  const current = await getPlatformSettings();
  const next: PlatformSettingsState = {
    ...current,
    ...(patch.registration !== undefined ? { registration: patch.registration } : {}),
    ...(patch.email_verify !== undefined ? { email_verify: patch.email_verify } : {}),
    ...(patch.push !== undefined ? { push: patch.push } : {}),
    ...(patch.maintenance !== undefined ? { maintenance: patch.maintenance } : {}),
    ...(patch.commission !== undefined ? { commission: Number(patch.commission) } : {}),
    ...(patch.minBid !== undefined ? { minBid: Number(patch.minBid) } : {}),
    ...(patch.maxAuctions !== undefined ? { maxAuctions: Number(patch.maxAuctions) } : {}),
    ...(patch.stripeMode !== undefined ? { stripeMode: patch.stripeMode } : {}),
  };

  inMemorySettings = next;
  cache.set(PLATFORM_SETTINGS_CACHE_KEY, next, SETTINGS_TTL_MS);

  const delegate = (prisma as any)?.platformSetting;
  if (delegate && typeof delegate.upsert === "function") {
    try {
      await delegate.upsert({
        where: { id: "default" },
        create: {
          id: "default",
          registration: next.registration,
          emailVerify: next.email_verify,
          push: next.push,
          maintenance: next.maintenance,
          commission: next.commission,
          minBid: next.minBid,
          maxAuctions: next.maxAuctions,
          stripeMode: next.stripeMode,
        },
        update: {
          registration: next.registration,
          emailVerify: next.email_verify,
          push: next.push,
          maintenance: next.maintenance,
          commission: next.commission,
          minBid: next.minBid,
          maxAuctions: next.maxAuctions,
          stripeMode: next.stripeMode,
        },
      });
    } catch {
      // Fallback do cache + inMemorySettings przed migracją SQL
    }
  }

  return next;
}

export async function reloadPlatformSettingsCache(): Promise<PlatformSettingsState> {
  return getPlatformSettings();
}

export function getCommissionPercent(): number {
  const cached = cache.get<PlatformSettingsState>(PLATFORM_SETTINGS_CACHE_KEY);
  if (cached && typeof cached.commission === "number" && cached.commission >= 0) {
    return cached.commission;
  }
  if (typeof inMemorySettings.commission === "number" && inMemorySettings.commission >= 0) {
    return inMemorySettings.commission;
  }
  return initialCommission();
}

export function getCommissionRate(): number {
  return getCommissionPercent() / 100;
}

/**
 * Ile dni pieniądze ze sprzedaży czekają na platformie, jeśli kupujący nie
 * potwierdzi odbioru wcześniej. Potem wypłata idzie do sprzedającego sama.
 */
export function getPayoutHoldDays(): number {
  const days = Number(process.env.PAYOUT_HOLD_DAYS);
  return Number.isFinite(days) && days >= 0 ? days : 14;
}
