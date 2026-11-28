-- Automatyczne płatności: wypłaty dla sprzedających przez Stripe Connect,
-- prowizja platformy, zwroty i spory.
--
-- NIE uruchamiać przez `supabase db push` – historia migracji w repo różni się
-- od produkcyjnej. Zastosować ręcznie (connector / SQL editor) po zgodzie
-- właściciela, PRZED wdrożeniem backendu, który z tych kolumn korzysta.

-- 1. Typ płatności za wygraną licytację. Backend używał go od dawna, ale na
--    produkcji go nie było, więc zapłata za wygraną aukcję kończyła się błędem.
ALTER TYPE "PaymentType" ADD VALUE IF NOT EXISTS 'WON_AUCTION';

-- 2. Status zwróconej płatności (zwrot przez Stripe).
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'REFUNDED';

-- 3. Rozliczenie sprzedaży zapisane przy płatności.
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS commission_amount     numeric(12,2),
  ADD COLUMN IF NOT EXISTS seller_payout         numeric(12,2),
  ADD COLUMN IF NOT EXISTS stripe_charge_id      text,
  -- HELD | RELEASING | RELEASED | ON_HOLD | CANCELLED | NOT_APPLICABLE
  ADD COLUMN IF NOT EXISTS payout_status         text,
  ADD COLUMN IF NOT EXISTS payout_release_at     timestamptz,
  ADD COLUMN IF NOT EXISTS payout_released_at    timestamptz,
  ADD COLUMN IF NOT EXISTS payout_transfer_id    text,
  ADD COLUMN IF NOT EXISTS receipt_confirmed_at  timestamptz,
  ADD COLUMN IF NOT EXISTS refunded_amount       numeric(12,2);

-- 4. Usunięcie aukcji nie może już kasować jej płatności (historia finansowa).
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_auction_id_fkey;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_auction_id_fkey
  FOREIGN KEY (auction_id) REFERENCES public.auctions(id)
  ON UPDATE CASCADE ON DELETE RESTRICT;

-- 5. Szybkie wyszukiwanie wypłat do zwolnienia i płatności po obciążeniu.
CREATE INDEX IF NOT EXISTS payments_payout_due_idx
  ON public.payments (payout_release_at)
  WHERE payout_status = 'HELD';
CREATE INDEX IF NOT EXISTS payments_stripe_charge_idx
  ON public.payments (stripe_charge_id);
CREATE INDEX IF NOT EXISTS payments_external_id_idx
  ON public.payments (external_id);
