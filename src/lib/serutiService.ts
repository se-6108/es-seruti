import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  encodeGuideExplanation,
  OFFICIAL_SERUTI_GUIDES,
} from '../data/officialSerutiGuides';
import type {
  ParsedAllocationRow,
  ParsedAllowedEmailRow,
  ParsedAnomalyRow,
  ParsedGuideRow,
} from './excelEngine';
import { formatSupabaseError, supabase } from './supabase';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  checkWebSerutiNoteMatch,
  compareAnomaliesByRuta,
  FIELD_LIMITS,
  formatQuarterDisplayLabel,
  isValidEmailFormat,
  normalizeEmail,
  normalizeNks,
  normalizeNksLoose,
  normalizeRole,
  QUARTER_BACKUP_RETENTION_DAYS,
  sanitizeMultiline,
  sanitizeStr,
  toSafeDocId,
  type AllowedEmailEntry,
  type AnomalyGuide,
  type AnomalyRecord,
  type AnomalyStatus,
  type GuidePriority,
  type OfficerAllocation,
  type QuarterCode,
  type QuarterPeriod,
  type QuarterSnapshot,
  type SqlScript,
  type SqlScriptInput,
  type UserProfile,
  type UserRole,
} from '../types/seruti';

const QUARTER_ORDER: Record<QuarterCode, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
};

const UPSERT_CHUNK_SIZE = 300;
const PAGE_FETCH_SIZE = 1000;
export const MAX_SNAPSHOTS_PER_QUARTER = 5;

export class UnregisteredEmailError extends Error {
  email: string;
  constructor(email: string) {
    super(
      `Email ${email} belum didaftarkan oleh Admin Es Serut-I. Hubungi Admin untuk mendaftarkan email Google Anda beserta peran (PML / Supervisor / Admin).`
    );
    this.name = 'UnregisteredEmailError';
    this.email = email;
  }
}

// ----------------------------------------------------------------------------
// Row Mappers (PostgreSQL snake_case <-> TypeScript camelCase)
// ----------------------------------------------------------------------------

function mapAllowedEmail(row: Record<string, unknown>): AllowedEmailEntry {
  const email = String(row.email || '').toLowerCase();
  return {
    id: email,
    email,
    role: normalizeRole(row.role),
    officerName: String(row.officer_name || ''),
    registeredBy: String(row.registered_by || ''),
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function mapUserProfile(row: Record<string, unknown>): UserProfile {
  return {
    uid: String(row.uid || ''),
    email: String(row.email || '').toLowerCase(),
    displayName: String(row.display_name || ''),
    role: normalizeRole(row.role),
    officerName: String(row.officer_name || ''),
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function mapQuarter(row: Record<string, unknown>): QuarterPeriod {
  const rawLabel = String(row.label || '');
  return {
    id: String(row.id || ''),
    year: Number(row.year || new Date().getFullYear()),
    quarter: (String(row.quarter || 'I') as QuarterCode),
    label: formatQuarterDisplayLabel(rawLabel),
    isActive: Boolean(row.is_active),
    isLocked: Boolean(row.is_locked),
    isHidden: Boolean(row.is_hidden),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    deletedBy: String(row.deleted_by || ''),
    dataVersion: Number(row.data_version || 1),
    lastAdminAction: String(row.last_admin_action || ''),
    lastAdminUpdateBy: String(row.last_admin_update_by || ''),
    allocationCount: Number(row.allocation_count || 0),
    anomalyCount: Number(row.anomaly_count || 0),
    guideCount: Number(row.guide_count || 0),
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function mapAllocation(row: Record<string, unknown>): OfficerAllocation {
  return {
    id: String(row.id || ''),
    quarterId: String(row.quarter_id || ''),
    kodeWilayah: String(row.kode_wilayah || ''),
    nks: String(row.nks || ''),
    kecamatan: String(row.kecamatan || ''),
    desa: String(row.desa || ''),
    pplName: String(row.ppl_name || ''),
    pmlName: String(row.pml_name || ''),
    pplCode: String(row.ppl_code || ''),
    pmlCode: String(row.pml_code || ''),
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function mapGuide(row: Record<string, unknown>): AnomalyGuide {
  const prio = String(row.priority || 'Sedang');
  const priority: GuidePriority =
    prio === 'Tinggi' || prio === 'Rendah' ? prio : 'Sedang';
  return {
    id: String(row.id || ''),
    quarterId: String(row.quarter_id || ''),
    anomalyCode: String(row.anomaly_code || ''),
    anomalyCategory: String(row.anomaly_category || ''),
    anomalyExplanation: String(row.anomaly_explanation || ''),
    repairInstruction: String(row.repair_instruction || ''),
    priority,
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function mapAnomaly(row: Record<string, unknown>): AnomalyRecord {
  const rawStatus = String(row.status || 'belum_diperiksa');
  const status: AnomalyStatus =
    rawStatus === 'diperbaiki' || rawStatus === 'dibiarkan'
      ? rawStatus
      : 'belum_diperiksa';
  return {
    id: String(row.id || ''),
    quarterId: String(row.quarter_id || ''),
    recordKey: String(row.record_key || ''),
    kodeWilayah: String(row.kode_wilayah || ''),
    nks: String(row.nks || ''),
    noRuta: String(row.no_ruta || ''),
    namaKrt: String(row.nama_krt || ''),
    kecamatan: String(row.kecamatan || ''),
    desa: String(row.desa || ''),
    anomalyCode: String(row.anomaly_code || ''),
    anomalyCategory: String(row.anomaly_category || ''),
    anomalyDescription: String(row.anomaly_description || ''),
    variableName: String(row.variable_name || ''),
    initialValue: String(row.initial_value || ''),
    correctedValue: String(row.corrected_value || ''),
    pplName: String(row.ppl_name || ''),
    pmlName: String(row.pml_name || ''),
    status,
    confirmationNote: String(row.confirmation_note || ''),
    confirmedBy: String(row.confirmed_by || ''),
    confirmedByUid: String(row.confirmed_by_uid || ''),
    confirmedAt: row.confirmed_at ? String(row.confirmed_at) : null,
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function anomalyToDbRow(record: AnomalyRecord, nowIso: string): Record<string, unknown> {
  return {
    id: record.id,
    quarter_id: record.quarterId,
    record_key: sanitizeStr(record.recordKey, FIELD_LIMITS.RECORD_KEY_MAX),
    kode_wilayah: sanitizeStr(record.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
    nks: sanitizeStr(record.nks, FIELD_LIMITS.NKS_MAX),
    no_ruta: sanitizeStr(record.noRuta, FIELD_LIMITS.NO_RUTA_MAX),
    nama_krt: sanitizeStr(record.namaKrt, FIELD_LIMITS.NAME_MAX),
    kecamatan: sanitizeStr(record.kecamatan, FIELD_LIMITS.AREA_MAX),
    desa: sanitizeStr(record.desa, FIELD_LIMITS.AREA_MAX),
    anomaly_code: sanitizeStr(record.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
    anomaly_category: sanitizeStr(record.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
    anomaly_description: sanitizeMultiline(record.anomalyDescription, FIELD_LIMITS.ANOMALY_DESC_MAX),
    variable_name: sanitizeStr(record.variableName, FIELD_LIMITS.VARIABLE_NAME_MAX),
    initial_value: sanitizeStr(record.initialValue, FIELD_LIMITS.VALUE_MAX),
    corrected_value: sanitizeStr(record.correctedValue, FIELD_LIMITS.VALUE_MAX),
    ppl_name: sanitizeStr(record.pplName, FIELD_LIMITS.NAME_MAX),
    pml_name: sanitizeStr(record.pmlName, FIELD_LIMITS.NAME_MAX),
    status: record.status,
    confirmation_note: sanitizeMultiline(record.confirmationNote, FIELD_LIMITS.NOTE_MAX),
    confirmed_by: sanitizeStr(record.confirmedBy, FIELD_LIMITS.NAME_MAX),
    confirmed_by_uid: sanitizeStr(record.confirmedByUid, FIELD_LIMITS.ID_MAX),
    confirmed_at: record.confirmedAt || null,
    created_at: record.createdAt || nowIso,
    updated_at: nowIso,
  };
}

function mapSnapshotMeta(row: Record<string, unknown>): QuarterSnapshot {
  return {
    id: String(row.id || ''),
    quarterId: String(row.quarter_id || ''),
    dataVersion: Number(row.data_version || 1),
    actionLabel: String(row.action_label || ''),
    createdBy: String(row.created_by || ''),
    anomalyCount: Number(row.anomaly_count || 0),
    confirmedCount: Number(row.confirmed_count || 0),
    createdAt: row.created_at ? String(row.created_at) : null,
  };
}

// ----------------------------------------------------------------------------
// Pagination & Chunked Write Helpers
// ----------------------------------------------------------------------------

async function fetchAllByQuarter(
  table: 'anomalies' | 'allocations' | 'anomaly_guides',
  quarterId: string
): Promise<Record<string, unknown>[]> {
  const allRows: Record<string, unknown>[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('quarter_id', quarterId)
      .range(from, from + PAGE_FETCH_SIZE - 1);

    if (error) {
      throw new Error(formatSupabaseError(error, `Gagal memuat data ${table}.`));
    }
    if (!data || data.length === 0) break;
    allRows.push(...(data as Record<string, unknown>[]));
    if (data.length < PAGE_FETCH_SIZE) break;
    from += PAGE_FETCH_SIZE;
  }

  return allRows;
}

async function upsertChunked(
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string,
  onProgress?: (pct: number) => void
): Promise<void> {
  if (rows.length === 0) {
    onProgress?.(100);
    return;
  }
  const totalChunks = Math.ceil(rows.length / UPSERT_CHUNK_SIZE);
  for (let i = 0; i < totalChunks; i++) {
    const slice = rows.slice(i * UPSERT_CHUNK_SIZE, (i + 1) * UPSERT_CHUNK_SIZE);
    const { error } = await supabase.from(table).upsert(slice, { onConflict });
    if (error) {
      throw new Error(formatSupabaseError(error, `Gagal menyimpan batch ${table}.`));
    }
    onProgress?.(Math.round(((i + 1) / totalChunks) * 100));
  }
}

// ----------------------------------------------------------------------------
// Auth & Allowlist RBAC
// ----------------------------------------------------------------------------

/**
 * Verifies the Google-authenticated Supabase user against Admin's `allowed_emails` table
 * (or the bootstrap Admin email) and synchronizes their role & mapped PML `officer_name`.
 */
export async function ensureUserProfile(authUser: SupabaseUser): Promise<UserProfile> {
  const uid = authUser.id;
  const rawEmail = authUser.email || '';
  const emailLower = normalizeEmail(sanitizeStr(rawEmail, FIELD_LIMITS.EMAIL_MAX));
  const metaName =
    (authUser.user_metadata?.full_name as string | undefined) ||
    (authUser.user_metadata?.name as string | undefined) ||
    '';
  const displayName = sanitizeStr(
    metaName || emailLower.split('@')[0] || 'Pengguna',
    FIELD_LIMITS.NAME_MAX
  );
  const isBootstrap = emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  let allowedRole: UserRole;
  let allowedOfficerName = '';

  if (isBootstrap) {
    allowedRole = 'admin';
    // Ensure bootstrap admin row exists in allowed_emails
    await supabase.from('allowed_emails').upsert(
      {
        email: emailLower,
        role: 'admin',
        officer_name: '',
        registered_by: 'bootstrap',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'email', ignoreDuplicates: true }
    );
  } else {
    const { data: allowRow, error: allowErr } = await supabase
      .from('allowed_emails')
      .select('*')
      .eq('email', emailLower)
      .maybeSingle();

    if (allowErr) {
      throw new Error(formatSupabaseError(allowErr, 'Gagal memverifikasi daftar akses email.'));
    }
    if (!allowRow) {
      throw new UnregisteredEmailError(emailLower || rawEmail);
    }
    allowedRole = normalizeRole(allowRow.role);
    allowedOfficerName = sanitizeStr(allowRow.officer_name || '', FIELD_LIMITS.NAME_MAX);
  }

  const nowIso = new Date().toISOString();
  const { data: existingProfile, error: profileReadErr } = await supabase
    .from('users')
    .select('*')
    .eq('uid', uid)
    .maybeSingle();

  if (profileReadErr) {
    throw new Error(formatSupabaseError(profileReadErr, 'Gagal memuat profil pengguna.'));
  }

  const effectiveOfficer = isBootstrap
    ? String(existingProfile?.officer_name || '')
    : allowedOfficerName;

  if (!existingProfile) {
    const { data: inserted, error: insertErr } = await supabase
      .from('users')
      .upsert(
        {
          uid,
          email: emailLower,
          display_name: displayName,
          role: allowedRole,
          officer_name: effectiveOfficer,
          created_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'uid' }
      )
      .select('*')
      .single();

    if (insertErr) {
      throw new Error(formatSupabaseError(insertErr, 'Gagal menyimpan profil pengguna baru.'));
    }
    return mapUserProfile(inserted as Record<string, unknown>);
  }

  if (
    normalizeRole(existingProfile.role) !== allowedRole ||
    String(existingProfile.officer_name || '') !== effectiveOfficer ||
    String(existingProfile.display_name || '') !== displayName
  ) {
    const { data: updated, error: updateErr } = await supabase
      .from('users')
      .update({
        display_name: displayName,
        role: allowedRole,
        officer_name: effectiveOfficer,
        updated_at: nowIso,
      })
      .eq('uid', uid)
      .select('*')
      .single();

    if (updateErr) {
      throw new Error(formatSupabaseError(updateErr, 'Gagal menyinkronkan peran pengguna.'));
    }
    return mapUserProfile(updated as Record<string, unknown>);
  }

  return mapUserProfile(existingProfile as Record<string, unknown>);
}

export async function fetchAllowedEmails(): Promise<AllowedEmailEntry[]> {
  const { data, error } = await supabase
    .from('allowed_emails')
    .select('*')
    .limit(500);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal memuat daftar email terdaftar.'));
  }
  return (data || [])
    .map((r) => mapAllowedEmail(r as Record<string, unknown>))
    .sort((a, b) => a.role.localeCompare(b.role) || a.email.localeCompare(b.email));
}

export async function upsertAllowedEmail(params: {
  email: string;
  role: UserRole;
  officerName: string;
  actorUid: string;
  existingEntry?: AllowedEmailEntry | null;
}): Promise<AllowedEmailEntry> {
  const emailLower = normalizeEmail(params.email);
  if (!isValidEmailFormat(emailLower)) {
    throw new Error('Format alamat email Google tidak valid.');
  }
  const cleanOfficer = sanitizeStr(
    params.role === 'pml' ? params.officerName : params.officerName || '',
    FIELD_LIMITS.NAME_MAX
  );
  if (params.role === 'pml' && !cleanOfficer) {
    throw new Error('Untuk peran PML, wajib memilih atau mengisi Nama PML sesuai alokasi.');
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('allowed_emails')
    .upsert(
      {
        email: emailLower,
        role: params.role,
        officer_name: cleanOfficer,
        registered_by: sanitizeStr(params.actorUid, FIELD_LIMITS.ID_MAX),
        updated_at: nowIso,
      },
      { onConflict: 'email' }
    )
    .select('*')
    .single();

  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal menyimpan data email akses.'));
  }

  return mapAllowedEmail(data as Record<string, unknown>);
}

export async function deleteAllowedEmail(emailId: string): Promise<void> {
  const cleanId = normalizeEmail(emailId);
  if (cleanId === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    throw new Error('Email Admin Utama tidak dapat dihapus.');
  }
  const { error } = await supabase.from('allowed_emails').delete().eq('email', cleanId);
  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal mencabut akses email.'));
  }
}

export async function uploadAllowedEmailsBatch(params: {
  rows: ParsedAllowedEmailRow[];
  existingEntries: AllowedEmailEntry[];
  actorUid: string;
  onProgress?: (pct: number) => void;
}): Promise<{ savedCount: number }> {
  const deduped = new Map<string, ParsedAllowedEmailRow>();
  for (const row of params.rows) {
    deduped.set(normalizeEmail(row.email), row);
  }
  const nowIso = new Date().toISOString();
  const payload = Array.from(deduped.entries()).map(([emailLower, row]) => ({
    email: emailLower,
    role: row.role,
    officer_name: sanitizeStr(row.officerName, FIELD_LIMITS.NAME_MAX),
    registered_by: sanitizeStr(params.actorUid, FIELD_LIMITS.ID_MAX),
    updated_at: nowIso,
  }));

  await upsertChunked('allowed_emails', payload, 'email', params.onProgress);
  return { savedCount: payload.length };
}

export async function fetchAllUsers(): Promise<UserProfile[]> {
  const { data, error } = await supabase.from('users').select('*').limit(500);
  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal memuat daftar pengguna.'));
  }
  return (data || [])
    .map((r) => mapUserProfile(r as Record<string, unknown>))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

// ----------------------------------------------------------------------------
// Quarters & Single-Row Realtime Version Sentinel
// ----------------------------------------------------------------------------

export async function fetchQuarters(): Promise<QuarterPeriod[]> {
  const { data, error } = await supabase
    .from('quarters')
    .select('*')
    .gte('year', 2020)
    .limit(60);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal memuat daftar periode triwulan.'));
  }
  return (data || [])
    .map((r) => mapQuarter(r as Record<string, unknown>))
    .sort((a, b) => {
      // Active quarter ALWAYS sits at the top
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (b.year !== a.year) return b.year - a.year;
      return QUARTER_ORDER[b.quarter] - QUARTER_ORDER[a.quarter];
    });
}

/**
 * Single-Row Realtime Sentinel Listener:
 * Subscribes ONLY to UPDATE events on the active `quarters` row so all connected
 * PML devices are notified whenever Admin uploads new data or restores a version.
 */
export function subscribeQuarterSentinel(
  quarterId: string,
  onUpdate: (quarter: QuarterPeriod | null) => void
): () => void {
  const channel = supabase
    .channel(`quarter-sentinel-${quarterId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'quarters',
        filter: `id=eq.${quarterId}`,
      },
      (payload) => {
        if (payload.new && typeof payload.new === 'object') {
          onUpdate(mapQuarter(payload.new as Record<string, unknown>));
        }
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

export class QuarterLifecycleColumnsMissingError extends Error {
  constructor() {
    super('Kolom hide & backup 30 hari (is_hidden, deleted_at, deleted_by) belum ditambahkan pada tabel public.quarters di Supabase.');
    this.name = 'QuarterLifecycleColumnsMissingError';
  }
}

export const QUARTERS_LIFECYCLE_MIGRATION_SQL = `-- Jalankan satu kali di Supabase Dashboard -> SQL Editor
ALTER TABLE public.quarters
  ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.quarters
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;
ALTER TABLE public.quarters
  ADD COLUMN IF NOT EXISTS deleted_by TEXT NOT NULL DEFAULT '';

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
$$;`;

function isQuarterLifecycleColumnMissing(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message || '').toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    ((msg.includes('is_hidden') || msg.includes('deleted_at') || msg.includes('deleted_by')) &&
      (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('could not find')))
  );
}

export async function createQuarterPeriod(
  year: number,
  quarter: QuarterCode,
  setAsActive: boolean,
  existingQuarters: QuarterPeriod[],
  actorName: string
): Promise<QuarterPeriod> {
  const quarterId = `${year}-Q${QUARTER_ORDER[quarter]}`;
  const label = formatQuarterDisplayLabel(`Triwulan ${quarter} ${year}`);
  const nowIso = new Date().toISOString();

  if (setAsActive) {
    const activeOthers = existingQuarters
      .filter((q) => q.isActive && q.id !== quarterId)
      .map((q) => q.id);
    if (activeOthers.length > 0) {
      const { error: deactErr } = await supabase
        .from('quarters')
        .update({ is_active: false, updated_at: nowIso })
        .in('id', activeOthers);
      if (deactErr) {
        throw new Error(formatSupabaseError(deactErr, 'Gagal menonaktifkan triwulan sebelumnya.'));
      }
    }
  }

  const { error: createErr } = await supabase.from('quarters').upsert(
    {
      id: quarterId,
      year,
      quarter,
      label: sanitizeStr(label, FIELD_LIMITS.LABEL_MAX),
      is_active: setAsActive,
      is_locked: false,
      data_version: 1,
      last_admin_action: sanitizeStr(`Membuat periode ${label}`, FIELD_LIMITS.ADMIN_ACTION_MAX),
      last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      allocation_count: 0,
      anomaly_count: 0,
      guide_count: OFFICIAL_SERUTI_GUIDES.length,
      created_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (createErr) {
    throw new Error(formatSupabaseError(createErr, 'Gagal membuat periode triwulan baru.'));
  }

  // Seed official Q1–Q21 SERUTI guides automatically
  const guideRows = OFFICIAL_SERUTI_GUIDES.map((seed) => ({
    id: toSafeDocId(`guide_${quarterId}_${seed.anomalyCode}`, 'guide'),
    quarter_id: quarterId,
    anomaly_code: sanitizeStr(seed.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
    anomaly_category: sanitizeStr(seed.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
    anomaly_explanation: sanitizeMultiline(
      encodeGuideExplanation(seed.validationRule, seed.explanation),
      FIELD_LIMITS.GUIDE_TEXT_MAX
    ),
    repair_instruction: sanitizeMultiline(seed.repairInstruction, FIELD_LIMITS.GUIDE_TEXT_MAX),
    priority: 'Sedang',
    created_at: nowIso,
    updated_at: nowIso,
  }));

  await upsertChunked('anomaly_guides', guideRows, 'id');

  return {
    id: quarterId,
    year,
    quarter,
    label,
    isActive: setAsActive,
    isLocked: false,
    isHidden: false,
    deletedAt: null,
    deletedBy: '',
    dataVersion: 1,
    lastAdminAction: `Membuat periode ${label}`,
    lastAdminUpdateBy: actorName,
    allocationCount: 0,
    anomalyCount: 0,
    guideCount: OFFICIAL_SERUTI_GUIDES.length,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function activateQuarterPeriod(
  target: QuarterPeriod,
  allQuarters: QuarterPeriod[],
  actorName: string
): Promise<void> {
  if (target.deletedAt) {
    throw new Error('Pulihkan triwulan dari backup 30 hari terlebih dahulu sebelum mengaktifkannya.');
  }
  const nowIso = new Date().toISOString();
  const activeOthers = allQuarters
    .filter((q) => q.isActive && q.id !== target.id)
    .map((q) => q.id);

  if (activeOthers.length > 0) {
    const { error: offErr } = await supabase
      .from('quarters')
      .update({ is_active: false, updated_at: nowIso })
      .in('id', activeOthers);
    if (offErr) {
      throw new Error(formatSupabaseError(offErr, 'Gagal memperbarui status triwulan lama.'));
    }
  }

  const basePayload = {
    is_active: true,
    data_version: target.dataVersion + 1,
    last_admin_action: sanitizeStr(
      `Mengaktifkan ${target.label} sebagai kegiatan berjalan`,
      FIELD_LIMITS.ADMIN_ACTION_MAX
    ),
    last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
    updated_at: nowIso,
  };

  // Automatically unhide when activating so active quarter is always visible in dropdown
  const { error } = await supabase
    .from('quarters')
    .update({ ...basePayload, is_hidden: false })
    .eq('id', target.id);

  if (error) {
    if (isQuarterLifecycleColumnMissing(error)) {
      const { error: fallbackErr } = await supabase
        .from('quarters')
        .update(basePayload)
        .eq('id', target.id);
      if (fallbackErr) {
        throw new Error(formatSupabaseError(fallbackErr, 'Gagal mengaktifkan periode triwulan.'));
      }
      return;
    }
    throw new Error(formatSupabaseError(error, 'Gagal mengaktifkan periode triwulan.'));
  }
}

export async function toggleQuarterLock(
  quarter: QuarterPeriod,
  actorName: string
): Promise<void> {
  const nextLocked = !quarter.isLocked;
  const { error } = await supabase
    .from('quarters')
    .update({
      is_locked: nextLocked,
      data_version: quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        nextLocked
          ? `Mengunci input pemeriksaan ${quarter.label}`
          : `Membuka kembali input ${quarter.label}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: new Date().toISOString(),
    })
    .eq('id', quarter.id);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal mengubah status kunci triwulan.'));
  }
}

export async function toggleQuarterHidden(
  quarter: QuarterPeriod,
  nextHidden: boolean,
  actorName: string
): Promise<void> {
  if (quarter.isActive && nextHidden) {
    throw new Error('Triwulan aktif tidak boleh disembunyikan. Pindahkan status Aktif ke triwulan lain terlebih dahulu.');
  }
  const { error } = await supabase
    .from('quarters')
    .update({
      is_hidden: nextHidden,
      data_version: quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        nextHidden
          ? `Menyembunyikan ${quarter.label} dari dropdown`
          : `Menampilkan kembali ${quarter.label} di dropdown`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: new Date().toISOString(),
    })
    .eq('id', quarter.id);

  if (error) {
    if (isQuarterLifecycleColumnMissing(error)) {
      throw new QuarterLifecycleColumnsMissingError();
    }
    throw new Error(formatSupabaseError(error, 'Gagal mengubah visibilitas triwulan.'));
  }
}

export async function softDeleteQuarterPeriod(
  quarter: QuarterPeriod,
  actorName: string
): Promise<void> {
  if (quarter.isActive) {
    throw new Error('Triwulan aktif tidak boleh dihapus. Pindahkan status Aktif ke triwulan lain terlebih dahulu.');
  }
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from('quarters')
    .update({
      is_active: false,
      is_hidden: true,
      deleted_at: nowIso,
      deleted_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      data_version: quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `Memindahkan ${quarter.label} ke Backup ${QUARTER_BACKUP_RETENTION_DAYS} Hari`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: nowIso,
    })
    .eq('id', quarter.id);

  if (error) {
    if (isQuarterLifecycleColumnMissing(error)) {
      throw new QuarterLifecycleColumnsMissingError();
    }
    throw new Error(formatSupabaseError(error, 'Gagal memindahkan triwulan ke backup 30 hari.'));
  }
}

export async function restoreDeletedQuarterPeriod(
  quarter: QuarterPeriod,
  actorName: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from('quarters')
    .update({
      deleted_at: null,
      deleted_by: '',
      is_hidden: false,
      data_version: quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `Memulihkan ${quarter.label} dari Backup 30 Hari`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: nowIso,
    })
    .eq('id', quarter.id);

  if (error) {
    if (isQuarterLifecycleColumnMissing(error)) {
      throw new QuarterLifecycleColumnsMissingError();
    }
    throw new Error(formatSupabaseError(error, 'Gagal memulihkan triwulan dari backup.'));
  }
}

export async function permanentlyDeleteQuarterPeriod(
  quarter: QuarterPeriod
): Promise<void> {
  if (quarter.isActive) {
    throw new Error('Triwulan aktif tidak boleh dihapus permanen.');
  }
  const { error } = await supabase.from('quarters').delete().eq('id', quarter.id);
  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal menghapus permanen periode triwulan.'));
  }
}

/**
 * Best-effort cleanup of soft-deleted quarters whose 30-day backup window has expired.
 */
export async function purgeExpiredDeletedQuarters(): Promise<number> {
  const cutoffIso = new Date(
    Date.now() - QUARTER_BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  const { data, error } = await supabase
    .from('quarters')
    .delete()
    .not('deleted_at', 'is', null)
    .lt('deleted_at', cutoffIso)
    .select('id');

  if (error) {
    // Ignore cleanly if migration hasn't been run yet or user isn't admin
    return 0;
  }
  return Array.isArray(data) ? data.length : 0;
}

// ----------------------------------------------------------------------------
// Workspace Fetch & Anomaly Decisions / Reset Status
// ----------------------------------------------------------------------------

export async function fetchQuarterWorkspaceData(quarterId: string): Promise<{
  anomalies: AnomalyRecord[];
  allocations: OfficerAllocation[];
  guides: AnomalyGuide[];
}> {
  const [rawAnomalies, rawAllocations, rawGuides] = await Promise.all([
    fetchAllByQuarter('anomalies', quarterId),
    fetchAllByQuarter('allocations', quarterId),
    fetchAllByQuarter('anomaly_guides', quarterId),
  ]);

  const anomalies = rawAnomalies.map(mapAnomaly).sort(compareAnomaliesByRuta);
  const allocations = rawAllocations
    .map(mapAllocation)
    .sort((a, b) => a.nks.localeCompare(b.nks, 'id', { numeric: true }));
  const guides = rawGuides
    .map(mapGuide)
    .sort((a, b) => a.anomalyCode.localeCompare(b.anomalyCode, 'id', { numeric: true }));

  return { anomalies, allocations, guides };
}

export async function submitAnomalyDecision(params: {
  anomalyId: string;
  status: Exclude<AnomalyStatus, 'belum_diperiksa'>;
  correctedValue: string;
  confirmationNote: string;
  confirmedBy: string;
  confirmedByUid: string;
}): Promise<void> {
  const cleanedNote = sanitizeMultiline(params.confirmationNote, FIELD_LIMITS.NOTE_MAX);
  if (params.status === 'dibiarkan' && cleanedNote.length < FIELD_LIMITS.NOTE_MIN_DIBIARKAN) {
    throw new Error('Status Dibiarkan wajib menyertakan catatan penjelasan minimal 3 karakter.');
  }

  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from('anomalies')
    .update({
      status: params.status,
      corrected_value: sanitizeStr(params.correctedValue, FIELD_LIMITS.VALUE_MAX),
      confirmation_note: cleanedNote,
      confirmed_by: sanitizeStr(params.confirmedBy, FIELD_LIMITS.NAME_MAX),
      confirmed_by_uid: sanitizeStr(params.confirmedByUid, FIELD_LIMITS.ID_MAX),
      confirmed_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.anomalyId);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal menyimpan konfirmasi anomali.'));
  }
}

/**
 * Resets an anomaly back to `belum_diperiksa` ("Belum Dikerjakan") and clears
 * confirmation notes and metadata. Permitted for Admin (any row) and PML (own allocated rows when unlocked).
 */
export async function resetAnomalyStatus(anomalyId: string): Promise<void> {
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from('anomalies')
    .update({
      status: 'belum_diperiksa',
      corrected_value: '',
      confirmation_note: '',
      confirmed_by: '',
      confirmed_by_uid: '',
      confirmed_at: null,
      updated_at: nowIso,
    })
    .eq('id', anomalyId);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal mereset status anomali.'));
  }
}

// ----------------------------------------------------------------------------
// 5-Version Automatic Snapshot & Rollback System
// ----------------------------------------------------------------------------

export async function fetchQuarterSnapshots(quarterId: string): Promise<QuarterSnapshot[]> {
  const { data, error } = await supabase
    .from('quarter_snapshots')
    .select('id, quarter_id, data_version, action_label, created_by, anomaly_count, confirmed_count, created_at')
    .eq('quarter_id', quarterId)
    .order('created_at', { ascending: false })
    .limit(MAX_SNAPSHOTS_PER_QUARTER);

  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal memuat riwayat versi snapshot.'));
  }
  return (data || []).map((r) => mapSnapshotMeta(r as Record<string, unknown>));
}

export async function createQuarterSnapshot(params: {
  quarter: QuarterPeriod;
  existingAnomalies: AnomalyRecord[];
  actionLabel: string;
  actorName: string;
}): Promise<QuarterSnapshot | null> {
  if (params.existingAnomalies.length === 0) return null;

  const nowIso = new Date().toISOString();
  const snapId = toSafeDocId(
    `snap_${params.quarter.id}_v${params.quarter.dataVersion}_${Date.now()}`,
    'snap'
  );
  const confirmedCount = params.existingAnomalies.filter(
    (a) => a.status !== 'belum_diperiksa'
  ).length;

  const { data, error } = await supabase
    .from('quarter_snapshots')
    .insert({
      id: snapId,
      quarter_id: params.quarter.id,
      data_version: params.quarter.dataVersion,
      action_label: sanitizeStr(params.actionLabel, FIELD_LIMITS.ADMIN_ACTION_MAX),
      created_by: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      anomaly_count: params.existingAnomalies.length,
      confirmed_count: confirmedCount,
      anomalies_payload: params.existingAnomalies,
      created_at: nowIso,
    })
    .select('id, quarter_id, data_version, action_label, created_by, anomaly_count, confirmed_count, created_at')
    .single();

  if (error) {
    throw new Error(formatSupabaseError(error, 'Gagal menyimpan snapshot cadangan versi sebelumnya.'));
  }

  // Prune older snapshots so at most MAX_SNAPSHOTS_PER_QUARTER (5) remain per quarter
  const { data: allSnaps } = await supabase
    .from('quarter_snapshots')
    .select('id')
    .eq('quarter_id', params.quarter.id)
    .order('created_at', { ascending: false });

  if (allSnaps && allSnaps.length > MAX_SNAPSHOTS_PER_QUARTER) {
    const staleIds = allSnaps
      .slice(MAX_SNAPSHOTS_PER_QUARTER)
      .map((s) => String((s as { id: string }).id));
    if (staleIds.length > 0) {
      await supabase.from('quarter_snapshots').delete().in('id', staleIds);
    }
  }

  return mapSnapshotMeta(data as Record<string, unknown>);
}

export async function restoreQuarterSnapshot(params: {
  quarter: QuarterPeriod;
  snapshotId: string;
  existingAnomalies: AnomalyRecord[];
  preserveLatestPmlProgress: boolean;
  actorName: string;
  onProgress?: (pct: number) => void;
}): Promise<{
  restoredCount: number;
  preservedPmlCount: number;
  restoredFromVersion: number;
}> {
  const { data: snapRow, error: fetchErr } = await supabase
    .from('quarter_snapshots')
    .select('*')
    .eq('id', params.snapshotId)
    .single();

  if (fetchErr || !snapRow) {
    throw new Error(formatSupabaseError(fetchErr, 'Snapshot versi tidak ditemukan.'));
  }

  const snapMeta = mapSnapshotMeta(snapRow as Record<string, unknown>);
  const rawPayload = Array.isArray(snapRow.anomalies_payload)
    ? (snapRow.anomalies_payload as AnomalyRecord[])
    : [];

  if (rawPayload.length === 0) {
    throw new Error('Isi snapshot kosong sehingga tidak dapat dipulihkan.');
  }

  params.onProgress?.(10);

  // Safety net: snapshot current live state BEFORE overwriting so even a rollback is reversible
  if (params.existingAnomalies.length > 0) {
    await createQuarterSnapshot({
      quarter: params.quarter,
      existingAnomalies: params.existingAnomalies,
      actionLabel: `Pengaman sebelum pulihkan ke v${snapMeta.dataVersion}`,
      actorName: params.actorName,
    });
  }

  params.onProgress?.(25);

  const currentByKey = new Map<string, AnomalyRecord>();
  for (const cur of params.existingAnomalies) {
    currentByKey.set(cur.recordKey.toLowerCase(), cur);
  }

  const nowIso = new Date().toISOString();
  let preservedPmlCount = 0;

  const mergedRows = rawPayload.map((snapItem) => {
    const liveMatch = params.preserveLatestPmlProgress
      ? currentByKey.get(String(snapItem.recordKey || '').toLowerCase())
      : undefined;

    if (liveMatch && liveMatch.status !== 'belum_diperiksa') {
      const snapTime = snapItem.confirmedAt ? Date.parse(snapItem.confirmedAt) : 0;
      const liveTime = liveMatch.confirmedAt ? Date.parse(liveMatch.confirmedAt) : 0;
      const shouldKeepLive =
        snapItem.status === 'belum_diperiksa' || liveTime >= snapTime;

      if (shouldKeepLive) {
        preservedPmlCount += 1;
        return anomalyToDbRow(
          {
            ...snapItem,
            status: liveMatch.status,
            correctedValue: liveMatch.correctedValue,
            confirmationNote: liveMatch.confirmationNote,
            confirmedBy: liveMatch.confirmedBy,
            confirmedByUid: liveMatch.confirmedByUid,
            confirmedAt: liveMatch.confirmedAt || nowIso,
          },
          nowIso
        );
      }
    }

    return anomalyToDbRow(snapItem, nowIso);
  });

  // Replace quarter anomalies atomically via delete + chunked upsert
  const { error: delErr } = await supabase
    .from('anomalies')
    .delete()
    .eq('quarter_id', params.quarter.id);

  if (delErr) {
    throw new Error(formatSupabaseError(delErr, 'Gagal membersihkan data sebelum pemulihan.'));
  }

  params.onProgress?.(45);

  await upsertChunked('anomalies', mergedRows, 'id', (subPct) => {
    params.onProgress?.(45 + Math.round(subPct * 0.5));
  });

  const { error: qErr } = await supabase
    .from('quarters')
    .update({
      anomaly_count: mergedRows.length,
      data_version: params.quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `Memulihkan data ke versi v${snapMeta.dataVersion}${
          params.preserveLatestPmlProgress
            ? ` (${preservedPmlCount} konfirmasi PML terbaru dijaga)`
            : ' (pulih utuh)'
        }`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: nowIso,
    })
    .eq('id', params.quarter.id);

  if (qErr) {
    throw new Error(formatSupabaseError(qErr, 'Gagal memperbarui metadata versi triwulan.'));
  }

  params.onProgress?.(100);

  return {
    restoredCount: mergedRows.length,
    preservedPmlCount,
    restoredFromVersion: snapMeta.dataVersion,
  };
}

// ----------------------------------------------------------------------------
// Allocations CRUD & Batch Upload
// ----------------------------------------------------------------------------

export async function uploadAllocationsBatch(params: {
  quarter: QuarterPeriod;
  rows: ParsedAllocationRow[];
  mode: 'merge' | 'replace';
  syncAnomalies: boolean;
  existingAllocations: OfficerAllocation[];
  existingAnomalies: AnomalyRecord[];
  actorName: string;
  onProgress?: (pct: number) => void;
}): Promise<{ savedCount: number; syncedAnomaliesCount: number }> {
  const { quarter, rows, mode, syncAnomalies, existingAllocations, existingAnomalies, actorName, onProgress } = params;
  const nowIso = new Date().toISOString();

  // Auto-snapshot anomalies if this allocation upload will mutate existing anomalies
  if (syncAnomalies && existingAnomalies.length > 0) {
    await createQuarterSnapshot({
      quarter,
      existingAnomalies,
      actionLabel: `Sebelum Upload Alokasi (${rows.length} NKS, mode ${mode === 'replace' ? 'Timpa' : 'Gabung'})`,
      actorName,
    });
  }

  if (mode === 'replace') {
    const { error: delErr } = await supabase
      .from('allocations')
      .delete()
      .eq('quarter_id', quarter.id);
    if (delErr) {
      throw new Error(formatSupabaseError(delErr, 'Gagal menghapus alokasi lama.'));
    }
  }

  const allocLookupByNks = new Map<string, ParsedAllocationRow>();
  const allocLookupByNksLoose = new Map<string, ParsedAllocationRow>();
  const dedupedRows = new Map<string, ParsedAllocationRow>();

  for (const row of rows) {
    const exactKey = normalizeNks(row.nks);
    const looseKey = normalizeNksLoose(row.nks);
    const docId = toSafeDocId(`alloc_${quarter.id}_${exactKey || row.nks}`, 'alloc');
    dedupedRows.set(docId, row);
    if (exactKey) allocLookupByNks.set(exactKey, row);
    if (looseKey) allocLookupByNksLoose.set(looseKey, row);
  }

  const allocPayload = Array.from(dedupedRows.entries()).map(([docId, row]) => ({
    id: docId,
    quarter_id: quarter.id,
    kode_wilayah: sanitizeStr(row.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
    nks: sanitizeStr(row.nks, FIELD_LIMITS.NKS_MAX),
    kecamatan: sanitizeStr(row.kecamatan, FIELD_LIMITS.AREA_MAX),
    desa: sanitizeStr(row.desa, FIELD_LIMITS.AREA_MAX),
    ppl_name: sanitizeStr(row.pplName, FIELD_LIMITS.NAME_MAX),
    pml_name: sanitizeStr(row.pmlName, FIELD_LIMITS.NAME_MAX),
    ppl_code: sanitizeStr(row.pplCode, FIELD_LIMITS.CODE_MAX),
    pml_code: sanitizeStr(row.pmlCode, FIELD_LIMITS.CODE_MAX),
    updated_at: nowIso,
  }));

  await upsertChunked('allocations', allocPayload, 'id', (subPct) => {
    onProgress?.(syncAnomalies ? Math.round(subPct * 0.6) : subPct);
  });

  let syncedAnomaliesCount = 0;
  if (syncAnomalies && existingAnomalies.length > 0) {
    const updatedAnomalies: Record<string, unknown>[] = [];
    for (const anomaly of existingAnomalies) {
      const matched =
        allocLookupByNks.get(normalizeNks(anomaly.nks)) ||
        allocLookupByNksLoose.get(normalizeNksLoose(anomaly.nks));
      if (matched) {
        updatedAnomalies.push(
          anomalyToDbRow(
            {
              ...anomaly,
              pplName: sanitizeStr(matched.pplName || anomaly.pplName, FIELD_LIMITS.NAME_MAX),
              pmlName: sanitizeStr(matched.pmlName || anomaly.pmlName, FIELD_LIMITS.NAME_MAX),
              kecamatan: sanitizeStr(matched.kecamatan || anomaly.kecamatan, FIELD_LIMITS.AREA_MAX),
              desa: sanitizeStr(matched.desa || anomaly.desa, FIELD_LIMITS.AREA_MAX),
              kodeWilayah: sanitizeStr(
                matched.kodeWilayah || anomaly.kodeWilayah,
                FIELD_LIMITS.KODE_WILAYAH_MAX
              ),
            },
            nowIso
          )
        );
        syncedAnomaliesCount += 1;
      }
    }
    if (updatedAnomalies.length > 0) {
      await upsertChunked('anomalies', updatedAnomalies, 'id', (subPct) => {
        onProgress?.(60 + Math.round(subPct * 0.4));
      });
    } else {
      onProgress?.(100);
    }
  }

  const finalCount =
    mode === 'replace'
      ? dedupedRows.size
      : new Set([...existingAllocations.map((a) => a.id), ...dedupedRows.keys()]).size;

  const { error: qErr } = await supabase
    .from('quarters')
    .update({
      allocation_count: finalCount,
      data_version: quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `Upload Alokasi Petugas (${dedupedRows.size} NKS, mode ${mode === 'replace' ? 'Timpa' : 'Gabung'})`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: nowIso,
    })
    .eq('id', quarter.id);

  if (qErr) {
    throw new Error(formatSupabaseError(qErr, 'Gagal memperbarui versi triwulan.'));
  }

  return { savedCount: dedupedRows.size, syncedAnomaliesCount };
}

export async function upsertSingleAllocation(params: {
  quarter: QuarterPeriod;
  existingAllocationId?: string | null;
  nks: string;
  kodeWilayah: string;
  kecamatan: string;
  desa: string;
  pplName: string;
  pmlName: string;
  pplCode?: string;
  pmlCode?: string;
  syncAnomalies: boolean;
  existingAllocations: OfficerAllocation[];
  existingAnomalies: AnomalyRecord[];
  actorName: string;
}): Promise<{ syncedAnomaliesCount: number }> {
  const cleanNks = sanitizeStr(params.nks, FIELD_LIMITS.NKS_MAX);
  const cleanPml = sanitizeStr(params.pmlName, FIELD_LIMITS.NAME_MAX);
  const cleanPpl = sanitizeStr(params.pplName, FIELD_LIMITS.NAME_MAX);
  const cleanKec = sanitizeStr(params.kecamatan, FIELD_LIMITS.AREA_MAX);
  const cleanDesa = sanitizeStr(params.desa, FIELD_LIMITS.AREA_MAX);
  const cleanKodeWil = sanitizeStr(params.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX);
  const cleanPplCode = sanitizeStr(params.pplCode || '', FIELD_LIMITS.CODE_MAX);
  const cleanPmlCode = sanitizeStr(params.pmlCode || '', FIELD_LIMITS.CODE_MAX);

  if (!cleanNks) {
    throw new Error('Nomor Kode Sampel (NKS) wajib diisi.');
  }
  if (!cleanPml && !cleanPpl) {
    throw new Error('Minimal Nama PML atau Nama PCL wajib diisi.');
  }

  const exactKey = normalizeNks(cleanNks);
  const looseKey = normalizeNksLoose(cleanNks);
  const computedId = toSafeDocId(`alloc_${params.quarter.id}_${exactKey || cleanNks}`, 'alloc');
  const targetId = params.existingAllocationId || computedId;
  const docExists = params.existingAllocations.some((a) => a.id === targetId);
  const nowIso = new Date().toISOString();

  const { error: upsertErr } = await supabase.from('allocations').upsert(
    {
      id: targetId,
      quarter_id: params.quarter.id,
      kode_wilayah: cleanKodeWil,
      nks: cleanNks,
      kecamatan: cleanKec,
      desa: cleanDesa,
      ppl_name: cleanPpl,
      pml_name: cleanPml,
      ppl_code: cleanPplCode,
      pml_code: cleanPmlCode,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (upsertErr) {
    throw new Error(formatSupabaseError(upsertErr, 'Gagal menyimpan data alokasi NKS.'));
  }

  let syncedAnomaliesCount = 0;
  if (params.syncAnomalies && params.existingAnomalies.length > 0) {
    const matchedRows: Record<string, unknown>[] = [];
    for (const anomaly of params.existingAnomalies) {
      const matchExact = exactKey && normalizeNks(anomaly.nks) === exactKey;
      const matchLoose = looseKey && normalizeNksLoose(anomaly.nks) === looseKey;
      if (matchExact || matchLoose) {
        matchedRows.push(
          anomalyToDbRow(
            {
              ...anomaly,
              pplName: sanitizeStr(cleanPpl || anomaly.pplName, FIELD_LIMITS.NAME_MAX),
              pmlName: sanitizeStr(cleanPml || anomaly.pmlName, FIELD_LIMITS.NAME_MAX),
              kecamatan: sanitizeStr(cleanKec || anomaly.kecamatan, FIELD_LIMITS.AREA_MAX),
              desa: sanitizeStr(cleanDesa || anomaly.desa, FIELD_LIMITS.AREA_MAX),
              kodeWilayah: sanitizeStr(
                cleanKodeWil || anomaly.kodeWilayah,
                FIELD_LIMITS.KODE_WILAYAH_MAX
              ),
            },
            nowIso
          )
        );
        syncedAnomaliesCount += 1;
      }
    }
    if (matchedRows.length > 0) {
      await upsertChunked('anomalies', matchedRows, 'id');
    }
  }

  const nextIds = new Set(params.existingAllocations.map((a) => a.id));
  nextIds.add(targetId);

  const { error: qErr } = await supabase
    .from('quarters')
    .update({
      allocation_count: nextIds.size,
      data_version: params.quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `${docExists ? 'Mengubah' : 'Menambah'} Alokasi NKS ${cleanNks}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: nowIso,
    })
    .eq('id', params.quarter.id);

  if (qErr) {
    throw new Error(formatSupabaseError(qErr, 'Gagal memperbarui versi triwulan.'));
  }

  return { syncedAnomaliesCount };
}

export async function deleteSingleAllocation(params: {
  quarter: QuarterPeriod;
  allocation: OfficerAllocation;
  existingAllocations: OfficerAllocation[];
  actorName: string;
}): Promise<void> {
  const { error: delErr } = await supabase
    .from('allocations')
    .delete()
    .eq('id', params.allocation.id);

  if (delErr) {
    throw new Error(formatSupabaseError(delErr, 'Gagal menghapus alokasi NKS.'));
  }

  const nextCount = Math.max(
    0,
    params.existingAllocations.filter((a) => a.id !== params.allocation.id).length
  );

  const { error: qErr } = await supabase
    .from('quarters')
    .update({
      allocation_count: nextCount,
      data_version: params.quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `Menghapus Alokasi NKS ${params.allocation.nks}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.quarter.id);

  if (qErr) {
    throw new Error(formatSupabaseError(qErr, 'Gagal memperbarui versi triwulan.'));
  }
}

// ----------------------------------------------------------------------------
// Anomaly Guides CRUD & Batch Upload
// ----------------------------------------------------------------------------

export async function uploadGuidesBatch(params: {
  quarter: QuarterPeriod;
  rows: ParsedGuideRow[];
  mode: 'merge' | 'replace';
  existingGuides: AnomalyGuide[];
  actorName: string;
  onProgress?: (pct: number) => void;
}): Promise<{ savedCount: number }> {
  const { quarter, rows, mode, existingGuides, actorName, onProgress } = params;
  const nowIso = new Date().toISOString();

  if (mode === 'replace') {
    const { error: delErr } = await supabase
      .from('anomaly_guides')
      .delete()
      .eq('quarter_id', quarter.id);
    if (delErr) {
      throw new Error(formatSupabaseError(delErr, 'Gagal menghapus kamus lama.'));
    }
  }

  const dedupedRows = new Map<string, ParsedGuideRow>();
  for (const row of rows) {
    const docId = toSafeDocId(`guide_${quarter.id}_${row.anomalyCode}`, 'guide');
    dedupedRows.set(docId, row);
  }

  const payload = Array.from(dedupedRows.entries()).map(([docId, row]) => ({
    id: docId,
    quarter_id: quarter.id,
    anomaly_code: sanitizeStr(row.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
    anomaly_category: sanitizeStr(row.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
    anomaly_explanation: sanitizeMultiline(row.anomalyExplanation, FIELD_LIMITS.GUIDE_TEXT_MAX),
    repair_instruction: sanitizeMultiline(row.repairInstruction, FIELD_LIMITS.GUIDE_TEXT_MAX),
    priority: row.priority,
    updated_at: nowIso,
  }));

  await upsertChunked('anomaly_guides', payload, 'id', onProgress);

  const finalCount =
    mode === 'replace'
      ? dedupedRows.size
      : new Set([...existingGuides.map((g) => g.id), ...dedupedRows.keys()]).size;

  const { error: qErr } = await supabase
    .from('quarters')
    .update({
      guide_count: finalCount,
      data_version: quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `Upload Keterangan & Instruksi Anomali (${dedupedRows.size} kode)`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: nowIso,
    })
    .eq('id', quarter.id);

  if (qErr) {
    throw new Error(formatSupabaseError(qErr, 'Gagal memperbarui versi triwulan.'));
  }

  return { savedCount: dedupedRows.size };
}

export async function upsertAnomalyGuide(params: {
  quarter: QuarterPeriod;
  anomalyCode: string;
  anomalyCategory: string;
  validationRule: string;
  explanation: string;
  repairInstruction: string;
  existingGuides: AnomalyGuide[];
  actorName: string;
}): Promise<void> {
  const cleanCode = sanitizeStr(
    params.anomalyCode.trim().toUpperCase(),
    FIELD_LIMITS.ANOMALY_CODE_MAX
  );
  if (!cleanCode) {
    throw new Error('Kode anomali wajib diisi (mis. Q1, Q16, atau Q22).');
  }
  const combinedExplanation = sanitizeMultiline(
    encodeGuideExplanation(params.validationRule, params.explanation),
    FIELD_LIMITS.GUIDE_TEXT_MAX
  );
  const cleanInstruction = sanitizeMultiline(
    params.repairInstruction,
    FIELD_LIMITS.GUIDE_TEXT_MAX
  );
  if (!combinedExplanation || !cleanInstruction) {
    throw new Error('Keterangan anomali dan instruksi perbaikan wajib diisi.');
  }

  const docId = toSafeDocId(`guide_${params.quarter.id}_${cleanCode}`, 'guide');
  const existing = params.existingGuides.find(
    (g) => g.id === docId || g.anomalyCode.toUpperCase() === cleanCode
  );
  const targetId = existing && !existing.id.startsWith('builtin_') ? existing.id : docId;
  const nowIso = new Date().toISOString();

  const { error: upsertErr } = await supabase.from('anomaly_guides').upsert(
    {
      id: targetId,
      quarter_id: params.quarter.id,
      anomaly_code: cleanCode,
      anomaly_category: sanitizeStr(
        params.anomalyCategory || 'Validasi SERUTI',
        FIELD_LIMITS.ANOMALY_CATEGORY_MAX
      ),
      anomaly_explanation: combinedExplanation,
      repair_instruction: cleanInstruction,
      priority: 'Sedang',
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (upsertErr) {
    throw new Error(formatSupabaseError(upsertErr, 'Gagal menyimpan kamus anomali.'));
  }

  const persistedIds = new Set(
    params.existingGuides.filter((g) => !g.id.startsWith('builtin_')).map((g) => g.id)
  );
  persistedIds.add(targetId);

  const { error: qErr } = await supabase
    .from('quarters')
    .update({
      guide_count: persistedIds.size,
      data_version: params.quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `Memperbarui kamus anomali ${cleanCode}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: nowIso,
    })
    .eq('id', params.quarter.id);

  if (qErr) {
    throw new Error(formatSupabaseError(qErr, 'Gagal memperbarui versi triwulan.'));
  }
}

export async function deleteAnomalyGuide(params: {
  quarter: QuarterPeriod;
  guide: AnomalyGuide;
  existingGuides: AnomalyGuide[];
  actorName: string;
}): Promise<void> {
  if (params.guide.id.startsWith('builtin_')) {
    throw new Error(
      'Panduan bawaan belum tersimpan di database triwulan. Gunakan tombol "Muat Kamus Resmi Q1–Q21" atau Edit terlebih dahulu.'
    );
  }
  const { error: delErr } = await supabase
    .from('anomaly_guides')
    .delete()
    .eq('id', params.guide.id);

  if (delErr) {
    throw new Error(formatSupabaseError(delErr, 'Gagal menghapus panduan anomali.'));
  }

  const nextCount = Math.max(
    0,
    params.existingGuides.filter(
      (g) => !g.id.startsWith('builtin_') && g.id !== params.guide.id
    ).length
  );

  const { error: qErr } = await supabase
    .from('quarters')
    .update({
      guide_count: nextCount,
      data_version: params.quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `Menghapus kamus anomali ${params.guide.anomalyCode}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.quarter.id);

  if (qErr) {
    throw new Error(formatSupabaseError(qErr, 'Gagal memperbarui versi triwulan.'));
  }
}

export async function seedOfficialGuidesToQuarter(params: {
  quarter: QuarterPeriod;
  existingGuides: AnomalyGuide[];
  mode: 'merge' | 'replace';
  actorName: string;
}): Promise<{ savedCount: number }> {
  const rows: ParsedGuideRow[] = OFFICIAL_SERUTI_GUIDES.map((seed, idx) => ({
    rowIndex: idx + 1,
    anomalyCode: seed.anomalyCode,
    anomalyCategory: seed.anomalyCategory,
    anomalyExplanation: encodeGuideExplanation(seed.validationRule, seed.explanation),
    repairInstruction: seed.repairInstruction,
    priority: 'Sedang',
  }));

  return uploadGuidesBatch({
    quarter: params.quarter,
    rows,
    mode: params.mode,
    existingGuides: params.existingGuides.filter((g) => !g.id.startsWith('builtin_')),
    actorName: params.actorName,
  });
}

// ----------------------------------------------------------------------------
// Anomalies Batch Upload (Merge / Replace / Notes-Only) with Auto-Snapshot
// ----------------------------------------------------------------------------

export type AnomalyUploadMode = 'merge' | 'replace' | 'notes_only';

function normalizeRutaLooseKey(nks: string, noRuta: string, anomalyCode: string): string {
  const cleanNks = String(nks || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .replace(/^0+(?=\d)/, '')
    .toLowerCase();
  const cleanRuta = String(noRuta || '')
    .trim()
    .replace(/^0+(?=\d)/, '')
    .toLowerCase();
  const cleanCode = String(anomalyCode || '').trim().toUpperCase();
  return `${cleanNks}|${cleanRuta}|${cleanCode}`;
}

function buildAutoCorrectedConfirmationNote(existingNote: string, actorName: string): string {
  const tag = `[Auto-koreksi sistem: anomali sudah tidak ditemukan di tarikan terbaru Web SERUTI (${actorName}) — status dikoreksi dari Dibiarkan ke Diperbaiki]`;
  const trimmed = String(existingNote || '').trim();
  if (!trimmed) {
    return sanitizeMultiline(tag, FIELD_LIMITS.NOTE_MAX);
  }
  if (trimmed.includes('Auto-koreksi sistem: anomali sudah tidak ditemukan')) {
    return sanitizeMultiline(trimmed, FIELD_LIMITS.NOTE_MAX);
  }
  return sanitizeMultiline(`${trimmed} | ${tag}`, FIELD_LIMITS.NOTE_MAX);
}

export async function uploadAnomaliesBatch(params: {
  quarter: QuarterPeriod;
  rows: ParsedAnomalyRow[];
  mode: AnomalyUploadMode;
  existingAnomalies: AnomalyRecord[];
  actorName: string;
  autoCorrectDibiarkanIds?: string[];
  onProgress?: (pct: number) => void;
}): Promise<{
  inserted: number;
  updated: number;
  unmatchedCount: number;
  dibiarkanMatchedCount: number;
  dibiarkanMismatchCount: number;
  autoCorrectedToDiperbaikiCount: number;
}> {
  const {
    quarter,
    rows,
    mode,
    existingAnomalies,
    actorName,
    autoCorrectDibiarkanIds,
    onProgress,
  } = params;
  const nowIso = new Date().toISOString();
  const autoCorrectIdSet = new Set(autoCorrectDibiarkanIds || []);

  // Always auto-snapshot current quarter state BEFORE mutating (keeps latest 5 versions)
  if (existingAnomalies.length > 0) {
    const modeLabel =
      mode === 'notes_only'
        ? 'Sync Blok Catatan Web SERUTI'
        : mode === 'replace'
        ? 'Timpa Tarikan Anomali'
        : 'Gabung Tarikan Anomali';
    await createQuarterSnapshot({
      quarter,
      existingAnomalies,
      actionLabel: `Sebelum ${modeLabel} (${rows.length} baris)`,
      actorName,
    });
  }

  if (mode === 'notes_only') {
    const existingByKey = new Map(
      existingAnomalies.map((a) => [a.recordKey.toLowerCase(), a])
    );
    const existingByLooseKey = new Map<string, AnomalyRecord[]>();
    for (const a of existingAnomalies) {
      const lk = normalizeRutaLooseKey(a.nks, a.noRuta, a.anomalyCode);
      const list = existingByLooseKey.get(lk) || [];
      list.push(a);
      existingByLooseKey.set(lk, list);
    }

    const updatedNotesById = new Map<string, string>();
    const existingById = new Map(existingAnomalies.map((a) => [a.id, a]));
    let unmatchedCount = 0;

    for (const row of rows) {
      const cleanNote = sanitizeMultiline(row.anomalyDescription, FIELD_LIMITS.ANOMALY_DESC_MAX);
      const direct = existingByKey.get(row.recordKey.toLowerCase());
      if (direct) {
        updatedNotesById.set(direct.id, cleanNote);
      } else {
        const lk = normalizeRutaLooseKey(row.nks, row.noRuta, row.anomalyCode);
        const looseMatches = existingByLooseKey.get(lk);
        if (looseMatches && looseMatches.length > 0) {
          for (const m of looseMatches) {
            updatedNotesById.set(m.id, cleanNote);
          }
        } else {
          unmatchedCount += 1;
        }
      }
    }

    const patchRows: Record<string, unknown>[] = [];
    for (const [docId, cleanNote] of updatedNotesById.entries()) {
      const orig = existingById.get(docId);
      if (!orig) continue;
      patchRows.push(
        anomalyToDbRow(
          {
            ...orig,
            anomalyDescription: cleanNote,
          },
          nowIso
        )
      );
    }

    // Auto-correct Dibiarkan records that are no longer present in the latest Web SERUTI pull -> Diperbaiki
    const autoCorrectedIds = new Set<string>();
    for (const orig of existingAnomalies) {
      if (
        orig.status === 'dibiarkan' &&
        !updatedNotesById.has(orig.id) &&
        autoCorrectIdSet.has(orig.id)
      ) {
        autoCorrectedIds.add(orig.id);
        patchRows.push(
          anomalyToDbRow(
            {
              ...orig,
              status: 'diperbaiki',
              confirmationNote: buildAutoCorrectedConfirmationNote(
                orig.confirmationNote,
                actorName
              ),
              confirmedAt: orig.confirmedAt || nowIso,
            },
            nowIso
          )
        );
      }
    }

    await upsertChunked('anomalies', patchRows, 'id', onProgress);

    let dibiarkanMatchedCount = 0;
    let dibiarkanMismatchCount = 0;
    for (const item of existingAnomalies) {
      if (item.status !== 'dibiarkan') continue;
      if (autoCorrectedIds.has(item.id)) continue;
      const effectiveNote = updatedNotesById.has(item.id)
        ? updatedNotesById.get(item.id)!
        : item.anomalyDescription;
      const check = checkWebSerutiNoteMatch(item.anomalyCode, effectiveNote);
      if (check.status === 'matched') dibiarkanMatchedCount += 1;
      else dibiarkanMismatchCount += 1;
    }

    const actionSuffix =
      autoCorrectedIds.size > 0
        ? `, ${autoCorrectedIds.size} auto-koreksi → Diperbaiki`
        : '';

    const { error: qErr } = await supabase
      .from('quarters')
      .update({
        data_version: quarter.dataVersion + 1,
        last_admin_action: sanitizeStr(
          `Sync Blok Catatan Web SERUTI (${updatedNotesById.size} baris diperbarui${actionSuffix})`,
          FIELD_LIMITS.ADMIN_ACTION_MAX
        ),
        last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
        updated_at: nowIso,
      })
      .eq('id', quarter.id);

    if (qErr) {
      throw new Error(formatSupabaseError(qErr, 'Gagal memperbarui versi triwulan.'));
    }

    return {
      inserted: 0,
      updated: updatedNotesById.size,
      unmatchedCount,
      dibiarkanMatchedCount,
      dibiarkanMismatchCount,
      autoCorrectedToDiperbaikiCount: autoCorrectedIds.size,
    };
  }

  if (mode === 'replace') {
    const { error: delErr } = await supabase
      .from('anomalies')
      .delete()
      .eq('quarter_id', quarter.id);
    if (delErr) {
      throw new Error(formatSupabaseError(delErr, 'Gagal menghapus anomali lama sebelum timpa.'));
    }
  }

  const existingByKey = new Map(
    existingAnomalies.map((a) => [a.recordKey.toLowerCase(), a])
  );
  const dedupedRows = new Map<string, ParsedAnomalyRow>();
  const uploadedLooseKeys = new Set<string>();
  for (const row of rows) {
    dedupedRows.set(row.recordKey.toLowerCase(), row);
    uploadedLooseKeys.add(normalizeRutaLooseKey(row.nks, row.noRuta, row.anomalyCode));
  }

  let inserted = 0;
  let updated = 0;
  let autoCorrectedToDiperbaikiCount = 0;
  const upsertRows: Record<string, unknown>[] = [];
  const matchedExistingIds = new Set<string>();

  for (const [keyLower, row] of dedupedRows.entries()) {
    const existing = mode === 'merge' ? existingByKey.get(keyLower) : undefined;
    if (existing) {
      matchedExistingIds.add(existing.id);
      upsertRows.push(
        anomalyToDbRow(
          {
            ...existing,
            kodeWilayah: sanitizeStr(row.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
            nks: sanitizeStr(row.nks, FIELD_LIMITS.NKS_MAX),
            noRuta: sanitizeStr(row.noRuta, FIELD_LIMITS.NO_RUTA_MAX),
            namaKrt: sanitizeStr(row.namaKrt, FIELD_LIMITS.NAME_MAX),
            kecamatan: sanitizeStr(row.kecamatan, FIELD_LIMITS.AREA_MAX),
            desa: sanitizeStr(row.desa, FIELD_LIMITS.AREA_MAX),
            anomalyCode: sanitizeStr(row.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
            anomalyCategory: sanitizeStr(row.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
            anomalyDescription: sanitizeMultiline(
              row.anomalyDescription,
              FIELD_LIMITS.ANOMALY_DESC_MAX
            ),
            variableName: sanitizeStr(row.variableName, FIELD_LIMITS.VARIABLE_NAME_MAX),
            initialValue: sanitizeStr(row.initialValue, FIELD_LIMITS.VALUE_MAX),
            pplName: sanitizeStr(row.pplName, FIELD_LIMITS.NAME_MAX),
            pmlName: sanitizeStr(row.pmlName, FIELD_LIMITS.NAME_MAX),
          },
          nowIso
        )
      );
      updated += 1;
    } else {
      const docId = toSafeDocId(`anm_${quarter.id}_${row.recordKey}`, 'anm');
      upsertRows.push({
        id: docId,
        quarter_id: quarter.id,
        record_key: sanitizeStr(row.recordKey, FIELD_LIMITS.RECORD_KEY_MAX),
        kode_wilayah: sanitizeStr(row.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
        nks: sanitizeStr(row.nks, FIELD_LIMITS.NKS_MAX),
        no_ruta: sanitizeStr(row.noRuta, FIELD_LIMITS.NO_RUTA_MAX),
        nama_krt: sanitizeStr(row.namaKrt, FIELD_LIMITS.NAME_MAX),
        kecamatan: sanitizeStr(row.kecamatan, FIELD_LIMITS.AREA_MAX),
        desa: sanitizeStr(row.desa, FIELD_LIMITS.AREA_MAX),
        anomaly_code: sanitizeStr(row.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
        anomaly_category: sanitizeStr(row.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
        anomaly_description: sanitizeMultiline(
          row.anomalyDescription,
          FIELD_LIMITS.ANOMALY_DESC_MAX
        ),
        variable_name: sanitizeStr(row.variableName, FIELD_LIMITS.VARIABLE_NAME_MAX),
        initial_value: sanitizeStr(row.initialValue, FIELD_LIMITS.VALUE_MAX),
        corrected_value: '',
        ppl_name: sanitizeStr(row.pplName, FIELD_LIMITS.NAME_MAX),
        pml_name: sanitizeStr(row.pmlName, FIELD_LIMITS.NAME_MAX),
        status: 'belum_diperiksa',
        confirmation_note: '',
        confirmed_by: '',
        confirmed_by_uid: '',
        confirmed_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      });
      inserted += 1;
    }
  }

  // In merge mode, auto-correct selected Dibiarkan records that are no longer present in the uploaded pull -> Diperbaiki
  if (mode === 'merge' && autoCorrectIdSet.size > 0) {
    for (const orig of existingAnomalies) {
      if (orig.status !== 'dibiarkan') continue;
      if (!autoCorrectIdSet.has(orig.id)) continue;
      if (matchedExistingIds.has(orig.id)) continue;
      const looseKey = normalizeRutaLooseKey(orig.nks, orig.noRuta, orig.anomalyCode);
      if (uploadedLooseKeys.has(looseKey)) continue;

      upsertRows.push(
        anomalyToDbRow(
          {
            ...orig,
            status: 'diperbaiki',
            confirmationNote: buildAutoCorrectedConfirmationNote(
              orig.confirmationNote,
              actorName
            ),
            confirmedAt: orig.confirmedAt || nowIso,
          },
          nowIso
        )
      );
      autoCorrectedToDiperbaikiCount += 1;
    }
  }

  await upsertChunked('anomalies', upsertRows, 'id', onProgress);

  const finalCount =
    mode === 'replace' ? inserted : existingAnomalies.length + inserted;

  const mergeAutoCorrectSuffix =
    autoCorrectedToDiperbaikiCount > 0
      ? `, ${autoCorrectedToDiperbaikiCount} auto-koreksi → Diperbaiki`
      : '';

  const { error: qErr } = await supabase
    .from('quarters')
    .update({
      anomaly_count: finalCount,
      data_version: quarter.dataVersion + 1,
      last_admin_action: sanitizeStr(
        `Upload Tarikan Anomali (${inserted} baru, ${updated} diperbarui${mergeAutoCorrectSuffix}, mode ${
          mode === 'replace' ? 'Timpa' : 'Gabung'
        })`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      last_admin_update_by: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updated_at: nowIso,
    })
    .eq('id', quarter.id);

  if (qErr) {
    throw new Error(formatSupabaseError(qErr, 'Gagal memperbarui versi triwulan.'));
  }

  return {
    inserted,
    updated,
    unmatchedCount: 0,
    dibiarkanMatchedCount: 0,
    dibiarkanMismatchCount: 0,
    autoCorrectedToDiperbaikiCount,
  };
}

// ============================================================================
// ADMIN SQL SCRIPT VAULT (Supabase public.sql_scripts — Admin-only RLS)
// ============================================================================

export class SqlScriptsTableMissingError extends Error {
  constructor() {
    super('Tabel public.sql_scripts belum dibuat di Supabase.');
    this.name = 'SqlScriptsTableMissingError';
  }
}

export const SQL_SCRIPTS_MIGRATION_SQL = `-- Jalankan satu kali di Supabase Dashboard -> SQL Editor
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

ALTER TABLE public.sql_scripts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sql_scripts_admin_all ON public.sql_scripts;
CREATE POLICY sql_scripts_admin_all ON public.sql_scripts
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());`;

function isSqlScriptsTableMissing(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message || '').toLowerCase() : '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('sql_scripts') &&
      (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('could not find')))
  );
}

function mapSqlScript(row: Record<string, unknown>): SqlScript {
  return {
    id: String(row.id || ''),
    title: String(row.title || ''),
    category: String(row.category || 'Tarik Anomali'),
    description: String(row.description || ''),
    sqlContent: String(row.sql_content || ''),
    createdBy: String(row.created_by || ''),
    updatedBy: String(row.updated_by || ''),
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

export async function fetchSqlScripts(): Promise<SqlScript[]> {
  const { data, error } = await supabase
    .from('sql_scripts')
    .select('*')
    .order('updated_at', { ascending: false });

  if (error) {
    if (isSqlScriptsTableMissing(error)) {
      throw new SqlScriptsTableMissingError();
    }
    throw new Error(formatSupabaseError(error, 'Gagal memuat daftar skrip SQL.'));
  }

  return (data || []).map((row) => mapSqlScript(row as Record<string, unknown>));
}

export async function createSqlScript(
  input: SqlScriptInput,
  actorName: string
): Promise<SqlScript> {
  const title = sanitizeStr(input.title, FIELD_LIMITS.SQL_TITLE_MAX);
  if (!title) {
    throw new Error('Nama skrip SQL tidak boleh kosong.');
  }
  const category =
    sanitizeStr(input.category, FIELD_LIMITS.SQL_CATEGORY_MAX) || 'Tarik Anomali';
  const description = sanitizeStr(input.description, FIELD_LIMITS.SQL_DESC_MAX);
  const sqlContent = String(input.sqlContent ?? '').slice(0, FIELD_LIMITS.SQL_CONTENT_MAX);
  const actor = sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX);
  const nowIso = new Date().toISOString();
  const id = toSafeDocId(
    `sql_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    'sql'
  );

  const payload = {
    id,
    title,
    category,
    description,
    sql_content: sqlContent,
    created_by: actor,
    updated_by: actor,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { data, error } = await supabase
    .from('sql_scripts')
    .insert(payload)
    .select('*')
    .single();

  if (error) {
    if (isSqlScriptsTableMissing(error)) {
      throw new SqlScriptsTableMissingError();
    }
    throw new Error(formatSupabaseError(error, 'Gagal menyimpan skrip SQL baru.'));
  }

  return mapSqlScript((data || payload) as Record<string, unknown>);
}

export async function updateSqlScript(
  id: string,
  input: SqlScriptInput,
  actorName: string
): Promise<SqlScript> {
  const title = sanitizeStr(input.title, FIELD_LIMITS.SQL_TITLE_MAX);
  if (!title) {
    throw new Error('Nama skrip SQL tidak boleh kosong.');
  }
  const category =
    sanitizeStr(input.category, FIELD_LIMITS.SQL_CATEGORY_MAX) || 'Tarik Anomali';
  const description = sanitizeStr(input.description, FIELD_LIMITS.SQL_DESC_MAX);
  const sqlContent = String(input.sqlContent ?? '').slice(0, FIELD_LIMITS.SQL_CONTENT_MAX);
  const actor = sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX);
  const nowIso = new Date().toISOString();

  const { data, error } = await supabase
    .from('sql_scripts')
    .update({
      title,
      category,
      description,
      sql_content: sqlContent,
      updated_by: actor,
      updated_at: nowIso,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    if (isSqlScriptsTableMissing(error)) {
      throw new SqlScriptsTableMissingError();
    }
    throw new Error(formatSupabaseError(error, 'Gagal memperbarui skrip SQL.'));
  }

  return mapSqlScript(data as Record<string, unknown>);
}

export async function deleteSqlScript(id: string): Promise<void> {
  const { error } = await supabase.from('sql_scripts').delete().eq('id', id);
  if (error) {
    if (isSqlScriptsTableMissing(error)) {
      throw new SqlScriptsTableMissingError();
    }
    throw new Error(formatSupabaseError(error, 'Gagal menghapus skrip SQL.'));
  }
}
