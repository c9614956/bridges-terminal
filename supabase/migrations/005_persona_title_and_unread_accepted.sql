-- Migration 005: Persona title/role and unread badge flag for accepted orders
-- Additive-only migration (safe for live production data)

ALTER TABLE public.personas
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '';

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS accepted_unread boolean NOT NULL DEFAULT false;
