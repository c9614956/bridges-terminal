-- Bridges Terminal — Initial PostgreSQL Schema (M0–M7 Ready)
-- Run this script once in your Supabase Dashboard -> SQL Editor.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. 所屬單位 (Units / Organizations)
CREATE TABLE IF NOT EXISTS public.units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT units_owner_name_unique UNIQUE (owner_id, name)
);

-- 2. 分身委託人 (Personas)
CREATE TABLE IF NOT EXISTS public.personas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  avatar_url text,
  -- M5 預留：主帳號為外部親友建立分身並綁定其專屬登入帳號
  delegated_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. 自訂訂單類型 (Order Types)
CREATE TABLE IF NOT EXISTS public.order_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#38d9f5',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_types_owner_name_unique UNIQUE (owner_id, name)
);

-- 4. 系列訂單主表 (Order Series — M3)
-- 備註：「是否為限時系列訂單」與「最終關鍵 Deadline」由旗下成員訂單動態計算得出
CREATE TABLE IF NOT EXISTS public.order_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  persona_id uuid NOT NULL REFERENCES public.personas(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. 例行公事重複規則模板 (Recurring Order Rules — M4)
CREATE TABLE IF NOT EXISTS public.recurring_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  persona_id uuid NOT NULL REFERENCES public.personas(id) ON DELETE RESTRICT,
  order_type_id uuid NOT NULL REFERENCES public.order_types(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  difficulty integer NOT NULL CHECK (difficulty BETWEEN 1 AND 10),
  is_timed boolean NOT NULL DEFAULT false,
  auto_accept boolean NOT NULL DEFAULT false,
  bonus_mode text NOT NULL DEFAULT 'none' CHECK (bonus_mode IN ('none', 'early_per_day', 'decay_from_release')),
  bonus_per_day integer NOT NULL DEFAULT 0 CHECK (bonus_per_day >= 0),
  bonus_initial integer NOT NULL DEFAULT 0 CHECK (bonus_initial >= 0),
  bonus_decay_per_day integer NOT NULL DEFAULT 0 CHECK (bonus_decay_per_day >= 0),
  recurrence_type text NOT NULL CHECK (
    recurrence_type IN (
      'weekly',
      'monthly_day',
      'monthly_last_day',
      'every_n_months',
      'yearly',
      'after_completion_days'
    )
  ),
  recurrence_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  next_run_date date,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. 訂單主表 (Orders — M1~M7)
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_code text NOT NULL,
  persona_id uuid NOT NULL REFERENCES public.personas(id) ON DELETE RESTRICT,
  order_type_id uuid NOT NULL REFERENCES public.order_types(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  difficulty integer NOT NULL CHECK (difficulty BETWEEN 1 AND 10),
  base_likes integer NOT NULL CHECK (base_likes >= 0),
  status text NOT NULL DEFAULT 'available' CHECK (
    status IN ('scheduled', 'available', 'accepted', 'completed', 'failed', 'expired')
  ),
  is_timed boolean NOT NULL DEFAULT false,
  auto_accept boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  release_at timestamptz,
  deadline_at timestamptz,
  accepted_at timestamptz,
  ended_at timestamptz,
  -- M2 額外讚數規則
  bonus_mode text NOT NULL DEFAULT 'none' CHECK (bonus_mode IN ('none', 'early_per_day', 'decay_from_release')),
  bonus_per_day integer NOT NULL DEFAULT 0 CHECK (bonus_per_day >= 0),
  bonus_initial integer NOT NULL DEFAULT 0 CHECK (bonus_initial >= 0),
  bonus_decay_per_day integer NOT NULL DEFAULT 0 CHECK (bonus_decay_per_day >= 0),
  awarded_base_likes integer NOT NULL DEFAULT 0 CHECK (awarded_base_likes >= 0),
  awarded_bonus_likes integer NOT NULL DEFAULT 0 CHECK (awarded_bonus_likes >= 0),
  -- M3 系列訂單關聯
  series_id uuid REFERENCES public.order_series(id) ON DELETE SET NULL,
  series_position integer,
  release_next_on_fail_or_expire boolean NOT NULL DEFAULT false,
  -- M7 分支 / 可選單預留
  parent_branch_option_id uuid,
  -- M4 例行公事來源關聯
  recurring_rule_id uuid REFERENCES public.recurring_rules(id) ON DELETE SET NULL,
  -- 重發草稿來源追蹤
  cloned_from_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  -- M6 版本控管
  current_version integer NOT NULL DEFAULT 1,
  CONSTRAINT orders_owner_code_unique UNIQUE (owner_id, order_code)
);

-- 7. 讚數明細帳本 (Likes Ledger — 基本讚與額外讚分離記錄)
CREATE TABLE IF NOT EXISTS public.likes_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  persona_id uuid NOT NULL REFERENCES public.personas(id) ON DELETE RESTRICT,
  base_likes integer NOT NULL CHECK (base_likes >= 0),
  bonus_likes integer NOT NULL DEFAULT 0 CHECK (bonus_likes >= 0),
  total_likes integer GENERATED ALWAYS AS (base_likes + bonus_likes) STORED,
  awarded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT likes_ledger_order_unique UNIQUE (order_id)
);

-- 8. 訂單附件照片 (Order Attachments — M2)
CREATE TABLE IF NOT EXISTS public.order_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  file_path text NOT NULL,
  public_url text NOT NULL,
  file_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. 分支 / 可選單選項 (Branching Options — M7 預留)
CREATE TABLE IF NOT EXISTS public.order_branch_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  target_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_parent_branch_option_fk'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_parent_branch_option_fk
      FOREIGN KEY (parent_branch_option_id)
      REFERENCES public.order_branch_options(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- 10. 訂單歷史版本快照 (Order Versions — M6 預留)
CREATE TABLE IF NOT EXISTS public.order_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  edited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_versions_unique UNIQUE (order_id, version_number)
);

-- 11. 訂單對話留言與系統版本事件 (Order Comments — M6 預留)
CREATE TABLE IF NOT EXISTS public.order_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  author_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_persona_id uuid REFERENCES public.personas(id) ON DELETE SET NULL,
  body text NOT NULL,
  comment_kind text NOT NULL DEFAULT 'message' CHECK (comment_kind IN ('message', 'system_edit')),
  related_version_id uuid REFERENCES public.order_versions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 12. 跨裝置即時通知中心 (Notifications — M6 預留)
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for core queries
CREATE INDEX IF NOT EXISTS idx_orders_owner_status ON public.orders (owner_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_owner_persona ON public.orders (owner_id, persona_id);
CREATE INDEX IF NOT EXISTS idx_orders_owner_series ON public.orders (owner_id, series_id);
CREATE INDEX IF NOT EXISTS idx_likes_ledger_owner_awarded ON public.likes_ledger (owner_id, awarded_at DESC);
CREATE INDEX IF NOT EXISTS idx_likes_ledger_persona ON public.likes_ledger (persona_id);

-- Row Level Security (RLS)
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.likes_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_branch_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Owner policies (M1: 個人帳號完整控制自己的資料)
-- M5 擴充提示：未來開啟外部親友專屬分身授權時，將針對 personas / orders / order_comments
-- 新增 `auth.uid() = personas.delegated_user_id` 的只讀/開單/留言隔離政策。
CREATE POLICY "units_owner_all" ON public.units FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "personas_owner_all" ON public.personas FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "order_types_owner_all" ON public.order_types FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "order_series_owner_all" ON public.order_series FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "recurring_rules_owner_all" ON public.recurring_rules FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "orders_owner_all" ON public.orders FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "likes_ledger_owner_all" ON public.likes_ledger FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "order_attachments_owner_all" ON public.order_attachments FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "order_branch_options_owner_all" ON public.order_branch_options FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "order_versions_owner_all" ON public.order_versions FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "order_comments_owner_all" ON public.order_comments FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "notifications_owner_all" ON public.notifications FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Table & Sequence Privileges for Authenticated Users (required on newer Supabase defaults)
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;

-- M2 Storage Buckets (進入 M2 實作照片上傳時再執行以下兩段，或先預建 Private/Authenticated Buckets)
-- INSERT INTO storage.buckets (id, name, public) VALUES ('avatars', 'avatars', false) ON CONFLICT (id) DO NOTHING;
-- INSERT INTO storage.buckets (id, name, public) VALUES ('order-attachments', 'order-attachments', false) ON CONFLICT (id) DO NOTHING;
