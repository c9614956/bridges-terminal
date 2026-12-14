-- Migration 007: Soft-delete support for orders with 7-day retention
-- Additive-only migration (safe for live production data)

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_orders_deleted_at
  ON public.orders (deleted_at)
  WHERE deleted_at IS NOT NULL;
