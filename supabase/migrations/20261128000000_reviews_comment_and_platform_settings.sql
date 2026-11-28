-- Uzupełnienie schematu po audycie:
-- 1. Pole komentarza w recenzjach sprzedających (`Review.comment`).
-- 2. Trwała tabela ustawień platformy (`platform_settings`) dla panelu admina.
--
-- NIE uruchamiać przez `supabase db push` – historia migracji w repo różni się
-- od produkcyjnej. Zastosować ręcznie (SQL Editor / Management API) razem z
-- `20261113120000_automatic_payments.sql` PRZED wdrożeniem nowej wersji backendu.

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS comment text;

CREATE TABLE IF NOT EXISTS public.platform_settings (
  id text PRIMARY KEY,
  registration boolean NOT NULL DEFAULT true,
  email_verify boolean NOT NULL DEFAULT true,
  push boolean NOT NULL DEFAULT true,
  maintenance boolean NOT NULL DEFAULT false,
  commission numeric(5, 2) NOT NULL DEFAULT 10,
  min_bid integer NOT NULL DEFAULT 50,
  max_auctions integer NOT NULL DEFAULT 10,
  stripe_mode text NOT NULL DEFAULT 'test',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.platform_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

