-- ============================================================================
-- Es Serut-I (BPS SERUTI Anomaly Workbench) — Supabase PostgreSQL Schema & RLS
-- ============================================================================
-- Jalankan SELURUH skrip ini satu kali pada Supabase Dashboard -> SQL Editor.
-- Skrip bersifat idempotent (aman dijalankan ulang tanpa merusak data).
-- ============================================================================

-- 1. TABLES
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.allowed_emails (
  email TEXT PRIMARY KEY CHECK (email = lower(email) AND length(email) <= 160),
  role TEXT NOT NULL CHECK (role IN ('admin', 'pml', 'supervisor')),
  officer_name TEXT NOT NULL DEFAULT '' CHECK (length(officer_name) <= 120),
  registered_by TEXT NOT NULL DEFAULT '' CHECK (length(registered_by) <= 128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.users (
  uid UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) <= 160),
  display_name TEXT NOT NULL DEFAULT '' CHECK (length(display_name) <= 120),
  role TEXT NOT NULL CHECK (role IN ('admin', 'pml', 'supervisor')),
  officer_name TEXT NOT NULL DEFAULT '' CHECK (length(officer_name) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.quarters (
  id TEXT PRIMARY KEY CHECK (length(id) <= 40),
  year INTEGER NOT NULL CHECK (year >= 2020 AND year <= 2100),
  quarter TEXT NOT NULL CHECK (quarter IN ('I', 'II', 'III', 'IV')),
  label TEXT NOT NULL CHECK (length(label) <= 80),
  is_active BOOLEAN NOT NULL DEFAULT false,
  is_locked BOOLEAN NOT NULL DEFAULT false,
  is_hidden BOOLEAN NOT NULL DEFAULT false,
  deleted_at TIMESTAMPTZ NULL,
  deleted_by TEXT NOT NULL DEFAULT '' CHECK (length(deleted_by) <= 120),
  data_version INTEGER NOT NULL DEFAULT 1 CHECK (data_version >= 1),
  last_admin_action TEXT NOT NULL DEFAULT '' CHECK (length(last_admin_action) <= 200),
  last_admin_update_by TEXT NOT NULL DEFAULT '' CHECK (length(last_admin_update_by) <= 120),
  allocation_count INTEGER NOT NULL DEFAULT 0 CHECK (allocation_count >= 0),
  anomaly_count INTEGER NOT NULL DEFAULT 0 CHECK (anomaly_count >= 0),
  guide_count INTEGER NOT NULL DEFAULT 0 CHECK (guide_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent upgrade for existing databases created before hide & 30-day soft-delete backup
ALTER TABLE public.quarters
  ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.quarters
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;
ALTER TABLE public.quarters
  ADD COLUMN IF NOT EXISTS deleted_by TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.allocations (
  id TEXT PRIMARY KEY CHECK (length(id) <= 128),
  quarter_id TEXT NOT NULL REFERENCES public.quarters(id) ON DELETE CASCADE,
  kode_wilayah TEXT NOT NULL DEFAULT '' CHECK (length(kode_wilayah) <= 40),
  nks TEXT NOT NULL DEFAULT '' CHECK (length(nks) <= 40),
  kecamatan TEXT NOT NULL DEFAULT '' CHECK (length(kecamatan) <= 100),
  desa TEXT NOT NULL DEFAULT '' CHECK (length(desa) <= 100),
  ppl_name TEXT NOT NULL DEFAULT '' CHECK (length(ppl_name) <= 120),
  pml_name TEXT NOT NULL DEFAULT '' CHECK (length(pml_name) <= 120),
  ppl_code TEXT NOT NULL DEFAULT '' CHECK (length(ppl_code) <= 40),
  pml_code TEXT NOT NULL DEFAULT '' CHECK (length(pml_code) <= 40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_allocations_quarter ON public.allocations(quarter_id);
CREATE INDEX IF NOT EXISTS idx_allocations_nks ON public.allocations(quarter_id, nks);

CREATE TABLE IF NOT EXISTS public.anomaly_guides (
  id TEXT PRIMARY KEY CHECK (length(id) <= 128),
  quarter_id TEXT NOT NULL REFERENCES public.quarters(id) ON DELETE CASCADE,
  anomaly_code TEXT NOT NULL CHECK (length(anomaly_code) <= 60),
  anomaly_category TEXT NOT NULL DEFAULT '' CHECK (length(anomaly_category) <= 120),
  anomaly_explanation TEXT NOT NULL DEFAULT '' CHECK (length(anomaly_explanation) <= 2000),
  repair_instruction TEXT NOT NULL DEFAULT '' CHECK (length(repair_instruction) <= 2000),
  priority TEXT NOT NULL DEFAULT 'Sedang' CHECK (priority IN ('Tinggi', 'Sedang', 'Rendah')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guides_quarter ON public.anomaly_guides(quarter_id);

CREATE TABLE IF NOT EXISTS public.anomalies (
  id TEXT PRIMARY KEY CHECK (length(id) <= 128),
  quarter_id TEXT NOT NULL REFERENCES public.quarters(id) ON DELETE CASCADE,
  record_key TEXT NOT NULL CHECK (length(record_key) <= 120),
  kode_wilayah TEXT NOT NULL DEFAULT '' CHECK (length(kode_wilayah) <= 40),
  nks TEXT NOT NULL DEFAULT '' CHECK (length(nks) <= 40),
  no_ruta TEXT NOT NULL DEFAULT '' CHECK (length(no_ruta) <= 30),
  nama_krt TEXT NOT NULL DEFAULT '' CHECK (length(nama_krt) <= 120),
  kecamatan TEXT NOT NULL DEFAULT '' CHECK (length(kecamatan) <= 100),
  desa TEXT NOT NULL DEFAULT '' CHECK (length(desa) <= 100),
  anomaly_code TEXT NOT NULL DEFAULT '' CHECK (length(anomaly_code) <= 60),
  anomaly_category TEXT NOT NULL DEFAULT '' CHECK (length(anomaly_category) <= 120),
  anomaly_description TEXT NOT NULL DEFAULT '' CHECK (length(anomaly_description) <= 1500),
  variable_name TEXT NOT NULL DEFAULT '' CHECK (length(variable_name) <= 100),
  initial_value TEXT NOT NULL DEFAULT '' CHECK (length(initial_value) <= 200),
  corrected_value TEXT NOT NULL DEFAULT '' CHECK (length(corrected_value) <= 200),
  ppl_name TEXT NOT NULL DEFAULT '' CHECK (length(ppl_name) <= 120),
  pml_name TEXT NOT NULL DEFAULT '' CHECK (length(pml_name) <= 120),
  status TEXT NOT NULL DEFAULT 'belum_diperiksa' CHECK (status IN ('belum_diperiksa', 'diperbaiki', 'dibiarkan')),
  confirmation_note TEXT NOT NULL DEFAULT '' CHECK (length(confirmation_note) <= 1500),
  confirmed_by TEXT NOT NULL DEFAULT '' CHECK (length(confirmed_by) <= 120),
  confirmed_by_uid TEXT NOT NULL DEFAULT '' CHECK (length(confirmed_by_uid) <= 128),
  confirmed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_anomalies_quarter ON public.anomalies(quarter_id);
CREATE INDEX IF NOT EXISTS idx_anomalies_pml ON public.anomalies(quarter_id, lower(pml_name));
CREATE INDEX IF NOT EXISTS idx_anomalies_nks ON public.anomalies(quarter_id, nks);

-- Up to 5 rolling snapshots per quarter for safe one-click version rollback
CREATE TABLE IF NOT EXISTS public.quarter_snapshots (
  id TEXT PRIMARY KEY CHECK (length(id) <= 128),
  quarter_id TEXT NOT NULL REFERENCES public.quarters(id) ON DELETE CASCADE,
  data_version INTEGER NOT NULL CHECK (data_version >= 1),
  action_label TEXT NOT NULL DEFAULT '' CHECK (length(action_label) <= 200),
  created_by TEXT NOT NULL DEFAULT '' CHECK (length(created_by) <= 120),
  anomaly_count INTEGER NOT NULL DEFAULT 0 CHECK (anomaly_count >= 0),
  confirmed_count INTEGER NOT NULL DEFAULT 0 CHECK (confirmed_count >= 0),
  anomalies_payload JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_snapshots_quarter_created
  ON public.quarter_snapshots(quarter_id, created_at DESC);

-- Admin SQL script vault for saving & copying Web Entri SERUTI data pull queries
CREATE TABLE IF NOT EXISTS public.sql_scripts (
  id TEXT PRIMARY KEY CHECK (length(id) <= 128),
  title TEXT NOT NULL CHECK (length(trim(title)) >= 1 AND length(title) <= 120),
  category TEXT NOT NULL DEFAULT 'Tarik Anomali' CHECK (length(category) <= 60),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 400),
  sql_content TEXT NOT NULL DEFAULT '' CHECK (length(sql_content) <= 50000),
  created_by TEXT NOT NULL DEFAULT '' CHECK (length(created_by) <= 120),
  updated_by TEXT NOT NULL DEFAULT '' CHECK (length(updated_by) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sql_scripts_updated
  ON public.sql_scripts(updated_at DESC);

-- Lightweight table touched ONLY via ping_keepalive() RPC to prevent 7-day auto-pause
CREATE TABLE IF NOT EXISTS public.app_heartbeat (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_ping_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.app_heartbeat (id, last_ping_at)
VALUES (1, now())
ON CONFLICT (id) DO NOTHING;

-- Seed Bootstrap Admin (fayadh.latsar91@gmail.com)
INSERT INTO public.allowed_emails (email, role, officer_name, registered_by)
VALUES ('fayadh.latsar91@gmail.com', 'admin', '', 'bootstrap')
ON CONFLICT (email) DO NOTHING;


-- 2. SECURITY HELPER FUNCTIONS (SECURITY DEFINER to prevent RLS recursion)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.auth_email()
RETURNS TEXT
LANGUAGE SQL
STABLE
AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

CREATE OR REPLACE FUNCTION public.is_bootstrap_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
AS $$
  SELECT public.auth_email() = 'fayadh.latsar91@gmail.com';
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_bootstrap_admin()
    OR EXISTS (
      SELECT 1
      FROM public.allowed_emails ae
      WHERE ae.email = public.auth_email()
        AND ae.role = 'admin'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_registered_user()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_bootstrap_admin()
    OR EXISTS (
      SELECT 1
      FROM public.allowed_emails ae
      WHERE ae.email = public.auth_email()
    );
$$;

CREATE OR REPLACE FUNCTION public.current_user_pml_name()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (
      SELECT ae.officer_name
      FROM public.allowed_emails ae
      WHERE ae.email = public.auth_email()
        AND ae.role = 'pml'
      LIMIT 1
    ),
    ''
  );
$$;

CREATE OR REPLACE FUNCTION public.is_quarter_unlocked(q_id TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT NOT q.is_locked FROM public.quarters q WHERE q.id = q_id),
    false
  );
$$;

-- Guard trigger: PML may ONLY mutate examination / reset columns on their own rows
CREATE OR REPLACE FUNCTION public.guard_pml_anomaly_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'dibiarkan' AND length(trim(coalesce(NEW.confirmation_note, ''))) < 3 THEN
    RAISE EXCEPTION 'Status Dibiarkan wajib menyertakan catatan penjelasan minimal 3 karakter.';
  END IF;

  IF NOT public.is_admin() THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.quarter_id IS DISTINCT FROM OLD.quarter_id
      OR NEW.record_key IS DISTINCT FROM OLD.record_key
      OR NEW.kode_wilayah IS DISTINCT FROM OLD.kode_wilayah
      OR NEW.nks IS DISTINCT FROM OLD.nks
      OR NEW.no_ruta IS DISTINCT FROM OLD.no_ruta
      OR NEW.nama_krt IS DISTINCT FROM OLD.nama_krt
      OR NEW.kecamatan IS DISTINCT FROM OLD.kecamatan
      OR NEW.desa IS DISTINCT FROM OLD.desa
      OR NEW.anomaly_code IS DISTINCT FROM OLD.anomaly_code
      OR NEW.anomaly_category IS DISTINCT FROM OLD.anomaly_category
      OR NEW.anomaly_description IS DISTINCT FROM OLD.anomaly_description
      OR NEW.variable_name IS DISTINCT FROM OLD.variable_name
      OR NEW.initial_value IS DISTINCT FROM OLD.initial_value
      OR NEW.ppl_name IS DISTINCT FROM OLD.ppl_name
      OR NEW.pml_name IS DISTINCT FROM OLD.pml_name
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'PML hanya dapat memperbarui status pemeriksaan dan catatan konfirmasi.';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_pml_anomaly_update ON public.anomalies;
CREATE TRIGGER trg_guard_pml_anomaly_update
  BEFORE UPDATE ON public.anomalies
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_pml_anomaly_update();

-- Keep-alive RPC callable via GitHub Actions cron with anon key (zero data exposure)
-- Also auto-purges soft-deleted quarters older than 30 days.
CREATE OR REPLACE FUNCTION public.ping_keepalive()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  now_ts TIMESTAMPTZ := now();
  purged_count INTEGER := 0;
BEGIN
  DELETE FROM public.quarters
  WHERE deleted_at IS NOT NULL
    AND deleted_at < (now_ts - INTERVAL '30 days');
  GET DIAGNOSTICS purged_count = ROW_COUNT;

  INSERT INTO public.app_heartbeat (id, last_ping_at)
  VALUES (1, now_ts)
  ON CONFLICT (id) DO UPDATE SET last_ping_at = EXCLUDED.last_ping_at;
  RETURN jsonb_build_object('ok', true, 'ts', now_ts, 'purged_quarters', purged_count);
END;
$$;

REVOKE ALL ON FUNCTION public.ping_keepalive() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ping_keepalive() TO anon, authenticated;


-- 3. ROW LEVEL SECURITY (RLS) — STRICT DEFAULT-DENY ON ALL TABLES
-- ----------------------------------------------------------------------------

ALTER TABLE public.allowed_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quarters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anomaly_guides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anomalies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quarter_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sql_scripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_heartbeat ENABLE ROW LEVEL SECURITY;

-- allowed_emails: Admin sees & manages all; any signed-in user may check ONLY their own email row
DROP POLICY IF EXISTS allowed_emails_select ON public.allowed_emails;
CREATE POLICY allowed_emails_select ON public.allowed_emails
  FOR SELECT TO authenticated
  USING (public.is_admin() OR email = public.auth_email());

DROP POLICY IF EXISTS allowed_emails_admin_insert ON public.allowed_emails;
CREATE POLICY allowed_emails_admin_insert ON public.allowed_emails
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS allowed_emails_admin_update ON public.allowed_emails;
CREATE POLICY allowed_emails_admin_update ON public.allowed_emails
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS allowed_emails_admin_delete ON public.allowed_emails;
CREATE POLICY allowed_emails_admin_delete ON public.allowed_emails
  FOR DELETE TO authenticated
  USING (public.is_admin() AND email <> 'fayadh.latsar91@gmail.com');

-- users: Admin reads all; registered users read & sync only their own profile (matching allowed_emails role)
DROP POLICY IF EXISTS users_select ON public.users;
CREATE POLICY users_select ON public.users
  FOR SELECT TO authenticated
  USING (public.is_admin() OR uid = auth.uid());

DROP POLICY IF EXISTS users_insert_self ON public.users;
CREATE POLICY users_insert_self ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (
    uid = auth.uid()
    AND email = public.auth_email()
    AND public.is_registered_user()
  );

DROP POLICY IF EXISTS users_update_self ON public.users;
CREATE POLICY users_update_self ON public.users
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR uid = auth.uid())
  WITH CHECK (
    public.is_admin()
    OR (uid = auth.uid() AND email = public.auth_email() AND public.is_registered_user())
  );

-- quarters: Admin reads all (including hidden & 30-day backup); non-admin reads only visible, non-deleted quarters
DROP POLICY IF EXISTS quarters_select ON public.quarters;
CREATE POLICY quarters_select ON public.quarters
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_registered_user()
      AND NOT coalesce(is_hidden, false)
      AND deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS quarters_admin_all ON public.quarters;
CREATE POLICY quarters_admin_all ON public.quarters
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- allocations: All registered users read; Admin manages
DROP POLICY IF EXISTS allocations_select ON public.allocations;
CREATE POLICY allocations_select ON public.allocations
  FOR SELECT TO authenticated
  USING (public.is_registered_user());

DROP POLICY IF EXISTS allocations_admin_all ON public.allocations;
CREATE POLICY allocations_admin_all ON public.allocations
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- anomaly_guides: All registered users read; Admin manages
DROP POLICY IF EXISTS guides_select ON public.anomaly_guides;
CREATE POLICY guides_select ON public.anomaly_guides
  FOR SELECT TO authenticated
  USING (public.is_registered_user());

DROP POLICY IF EXISTS guides_admin_all ON public.anomaly_guides;
CREATE POLICY guides_admin_all ON public.anomaly_guides
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- anomalies: Registered users read; Admin full CRUD; PML update ONLY own allocated rows when unlocked
DROP POLICY IF EXISTS anomalies_select ON public.anomalies;
CREATE POLICY anomalies_select ON public.anomalies
  FOR SELECT TO authenticated
  USING (public.is_registered_user());

DROP POLICY IF EXISTS anomalies_admin_insert ON public.anomalies;
CREATE POLICY anomalies_admin_insert ON public.anomalies
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS anomalies_admin_delete ON public.anomalies;
CREATE POLICY anomalies_admin_delete ON public.anomalies
  FOR DELETE TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS anomalies_update_admin_or_pml ON public.anomalies;
CREATE POLICY anomalies_update_admin_or_pml ON public.anomalies
  FOR UPDATE TO authenticated
  USING (
    public.is_admin()
    OR (
      public.current_user_pml_name() <> ''
      AND lower(trim(pml_name)) = lower(trim(public.current_user_pml_name()))
      AND public.is_quarter_unlocked(quarter_id)
    )
  )
  WITH CHECK (
    public.is_admin()
    OR (
      public.current_user_pml_name() <> ''
      AND lower(trim(pml_name)) = lower(trim(public.current_user_pml_name()))
      AND public.is_quarter_unlocked(quarter_id)
    )
  );

-- quarter_snapshots: Admin ONLY (rollback & version history)
DROP POLICY IF EXISTS snapshots_admin_all ON public.quarter_snapshots;
CREATE POLICY snapshots_admin_all ON public.quarter_snapshots
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- sql_scripts: Admin ONLY (SQL data-pull script vault)
DROP POLICY IF EXISTS sql_scripts_admin_all ON public.sql_scripts;
CREATE POLICY sql_scripts_admin_all ON public.sql_scripts
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- app_heartbeat: No direct table policies (accessed exclusively via ping_keepalive() RPC)


-- 4. ENABLE SUPABASE REALTIME FOR QUARTERS VERSION SENTINEL
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.quarters;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
