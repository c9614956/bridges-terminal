-- Migration 006: Recurring rules full support, paused/cancelled statuses, available_unread, and series completion weighted bonus
-- Additive-only migration (safe for live production data)

-- 1. Orders status extension + unread available badge + recurring occurrence dedup + series bonus tracking
ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_status_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_status_check
  CHECK (status IN ('scheduled', 'available', 'accepted', 'paused', 'completed', 'failed', 'expired', 'cancelled'));

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS available_unread boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS recurring_occurrence_date date,
  ADD COLUMN IF NOT EXISTS series_bonus_likes integer NOT NULL DEFAULT 0 CHECK (series_bonus_likes >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_recurring_occurrence_unique
  ON public.orders (recurring_rule_id, recurring_occurrence_date)
  WHERE recurring_rule_id IS NOT NULL AND recurring_occurrence_date IS NOT NULL;

-- 2. Order Series completion weighted bonus columns
ALTER TABLE public.order_series
  ADD COLUMN IF NOT EXISTS completion_bonus_base integer NOT NULL DEFAULT 0 CHECK (completion_bonus_base >= 0),
  ADD COLUMN IF NOT EXISTS completion_bonus_scaled integer NOT NULL DEFAULT 0 CHECK (completion_bonus_scaled >= 0);

-- 3. Likes Ledger separate tracking of series completion bonus (total_likes = base_likes + bonus_likes)
ALTER TABLE public.likes_ledger
  ADD COLUMN IF NOT EXISTS series_bonus_likes integer NOT NULL DEFAULT 0 CHECK (series_bonus_likes >= 0);

-- 4. Recurring rules extended recurrence types, overlap policy, end condition & template attachments
ALTER TABLE public.recurring_rules
  DROP CONSTRAINT IF EXISTS recurring_rules_recurrence_type_check;

ALTER TABLE public.recurring_rules
  ADD CONSTRAINT recurring_rules_recurrence_type_check
  CHECK (
    recurrence_type IN (
      'daily',
      'weekly',
      'monthly_days',
      'yearly_dates',
      'specific_dates',
      'after_completion_days',
      'monthly_day',
      'monthly_last_day',
      'every_n_months',
      'yearly'
    )
  );

ALTER TABLE public.recurring_rules
  ADD COLUMN IF NOT EXISTS overlap_policy text NOT NULL DEFAULT 'stack' CHECK (overlap_policy IN ('stack', 'skip_if_open')),
  ADD COLUMN IF NOT EXISTS end_mode text NOT NULL DEFAULT 'never' CHECK (end_mode IN ('never', 'until_date', 'max_occurrences')),
  ADD COLUMN IF NOT EXISTS end_date date,
  ADD COLUMN IF NOT EXISTS max_occurrences integer CHECK (max_occurrences IS NULL OR max_occurrences >= 1),
  ADD COLUMN IF NOT EXISTS generated_count integer NOT NULL DEFAULT 0 CHECK (generated_count >= 0),
  ADD COLUMN IF NOT EXISTS anchor_date date NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS last_generated_date date,
  ADD COLUMN IF NOT EXISTS template_attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
