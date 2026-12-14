-- Migration 008: Add optional logo_url column to units table
-- Additive-only migration (safe for live production data)

ALTER TABLE public.units
  ADD COLUMN IF NOT EXISTS logo_url text;
