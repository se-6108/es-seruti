export type IsoTimestamp = string;

export type UserRole = 'admin' | 'pml' | 'supervisor';
export type QuarterCode = 'I' | 'II' | 'III' | 'IV';
export type AnomalyStatus = 'belum_diperiksa' | 'diperbaiki' | 'dibiarkan';
export type GuidePriority = 'Tinggi' | 'Sedang' | 'Rendah';

export type AppTab = 'overview' | 'workbench' | 'admin';

export interface AllowedEmailEntry {
  id: string; // normalized lowercase email
  email: string;
  role: UserRole;
  officerName: string; // mapped PML name (used when role === 'pml')
  registeredBy: string;
  createdAt?: IsoTimestamp | null;
  updatedAt?: IsoTimestamp | null;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  officerName: string;
  createdAt?: IsoTimestamp | null;
  updatedAt?: IsoTimestamp | null;
}

export interface QuarterPeriod {
  id: string;
  year: number;
  quarter: QuarterCode;
  label: string;
  isActive: boolean;
  isLocked: boolean;
  isHidden: boolean;
  deletedAt?: IsoTimestamp | null;
  deletedBy?: string;
  dataVersion: number;
  lastAdminAction: string;
  lastAdminUpdateBy: string;
  allocationCount: number;
  anomalyCount: number;
  guideCount: number;
  createdAt?: IsoTimestamp | null;
  updatedAt?: IsoTimestamp | null;
}

export interface OfficerAllocation {
  id: string;
  quarterId: string;
  kodeWilayah: string;
  nks: string;
  kecamatan: string;
  desa: string;
  pplName: string;
  pmlName: string;
  pplCode: string;
  pmlCode: string;
  createdAt?: IsoTimestamp | null;
  updatedAt?: IsoTimestamp | null;
}

export interface AnomalyGuide {
  id: string;
  quarterId: string;
  anomalyCode: string;
  anomalyCategory: string;
  anomalyExplanation: string;
  repairInstruction: string;
  priority: GuidePriority;
  createdAt?: IsoTimestamp | null;
  updatedAt?: IsoTimestamp | null;
}

export interface AnomalyRecord {
  id: string;
  quarterId: string;
  recordKey: string;
  kodeWilayah: string;
  nks: string;
  noRuta: string;
  namaKrt: string;
  kecamatan: string;
  desa: string;
  anomalyCode: string;
  anomalyCategory: string;
  anomalyDescription: string;
  variableName: string;
  initialValue: string;
  correctedValue: string;
  pplName: string;
  pmlName: string;
  status: AnomalyStatus;
  confirmationNote: string;
  confirmedBy: string;
  confirmedByUid: string;
  confirmedAt?: IsoTimestamp | null;
  createdAt?: IsoTimestamp | null;
  updatedAt?: IsoTimestamp | null;
}

export interface QuarterSnapshot {
  id: string;
  quarterId: string;
  dataVersion: number;
  actionLabel: string;
  createdBy: string;
  anomalyCount: number;
  confirmedCount: number;
  createdAt: IsoTimestamp | null;
}

export interface SqlScript {
  id: string;
  title: string;
  category: string;
  description: string;
  sqlContent: string;
  createdBy: string;
  updatedBy: string;
  createdAt?: IsoTimestamp | null;
  updatedAt?: IsoTimestamp | null;
}

export interface SqlScriptInput {
  title: string;
  category: string;
  description: string;
  sqlContent: string;
}

/**
 * Payload validation bounds synchronized with PostgreSQL CHECK constraints & RLS in supabase/schema.sql.
 */
export const FIELD_LIMITS = {
  ID_MAX: 128,
  EMAIL_MAX: 160,
  QUARTER_ID_MAX: 40,
  RECORD_KEY_MAX: 120,
  KODE_WILAYAH_MAX: 40,
  NKS_MAX: 40,
  NO_RUTA_MAX: 30,
  NAME_MAX: 120,
  AREA_MAX: 100,
  ANOMALY_CODE_MAX: 60,
  ANOMALY_CATEGORY_MAX: 120,
  ANOMALY_DESC_MAX: 1500,
  VARIABLE_NAME_MAX: 100,
  VALUE_MAX: 200,
  NOTE_MAX: 1500,
  NOTE_MIN_DIBIARKAN: 3,
  GUIDE_TEXT_MAX: 2000,
  ADMIN_ACTION_MAX: 200,
  CODE_MAX: 40,
  LABEL_MAX: 80,
  SQL_TITLE_MAX: 120,
  SQL_CATEGORY_MAX: 60,
  SQL_DESC_MAX: 400,
  SQL_CONTENT_MAX: 50000,
} as const;

export const BOOTSTRAP_ADMIN_EMAIL = 'fayadh.latsar91@gmail.com';
export const QUARTER_BACKUP_RETENTION_DAYS = 30;

/**
 * Ensures quarter labels always begin cleanly with "Seruti " (e.g. "Seruti Triwulan IV 2026")
 * without duplicating the prefix on newly saved records.
 */
export function formatQuarterDisplayLabel(rawLabel: string): string {
  const clean = String(rawLabel || '').trim();
  if (!clean) return '';
  if (/^seruti\s+/i.test(clean)) {
    return `Seruti ${clean.replace(/^seruti\s+/i, '').trim()}`;
  }
  return `Seruti ${clean}`;
}

/**
 * Returns remaining backup retention days (0..30) before a soft-deleted quarter is purged permanently.
 */
export function getQuarterRemainingBackupDays(deletedAt?: string | null): number {
  if (!deletedAt) return QUARTER_BACKUP_RETENTION_DAYS;
  const deletedMs = new Date(deletedAt).getTime();
  if (Number.isNaN(deletedMs)) return QUARTER_BACKUP_RETENTION_DAYS;
  const expiresMs = deletedMs + QUARTER_BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const remainingMs = expiresMs - Date.now();
  return Math.max(0, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
}

export function normalizeRole(raw: unknown): UserRole {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'admin') return 'admin';
  if (s === 'supervisor' || s === 'viewer' || s === 'pengamat') return 'supervisor';
  return 'pml';
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'Admin';
    case 'supervisor':
      return 'Supervisor (Hanya Lihat)';
    default:
      return 'PML';
  }
}

export function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function isValidEmailFormat(raw: string): boolean {
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(normalizeEmail(raw));
}

export function sanitizeStr(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function sanitizeMultiline(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  return String(val).trim().slice(0, maxLen);
}

export function toSafeDocId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 110);
  if (!cleaned) {
    return `${fallbackPrefix}_${Math.random().toString(36).slice(2, 10)}`;
  }
  return cleaned;
}

export function normalizeNks(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase();
}

/**
 * Leading-zero-tolerant NKS normalization for matching when Excel strips leading zeros.
 */
export function normalizeNksLoose(raw: string): string {
  const clean = normalizeNks(raw).replace(/[^a-z0-9]/g, '');
  if (/^\d+$/.test(clean)) {
    return clean.replace(/^0+/, '') || '0';
  }
  return clean;
}

export function getStatusLabel(status: AnomalyStatus): string {
  switch (status) {
    case 'diperbaiki':
      return 'Diperbaiki';
    case 'dibiarkan':
      return 'Dibiarkan';
    default:
      return 'Belum Dikerjakan';
  }
}

/**
 * Checks whether the signed-in user has permission to edit/confirm a specific anomaly row.
 * Mirrors the exact server-side Firestore Security Rules invariant:
 * - Admin: can edit any anomaly
 * - Supervisor: read-only
 * - PML: can view all anomalies, but can ONLY edit anomalies owned by their mapped PML name
 */
export function canEditAnomaly(
  profile: UserProfile,
  record: AnomalyRecord,
  isQuarterLocked: boolean
): { allowed: boolean; reason?: string } {
  if (profile.role === 'admin') {
    return { allowed: true };
  }
  if (profile.role === 'supervisor') {
    return {
      allowed: false,
      reason: 'Mode Supervisor (Hanya Lihat) — tidak memiliki hak ubah data.',
    };
  }
  if (isQuarterLocked) {
    return {
      allowed: false,
      reason: 'Periode triwulan dikunci oleh Admin (mode baca saja).',
    };
  }
  const userPml = profile.officerName.trim().toLowerCase();
  const rowPml = record.pmlName.trim().toLowerCase();
  if (!userPml) {
    return {
      allowed: false,
      reason: 'Akun email Anda belum dipetakan ke nama PML oleh Admin.',
    };
  }
  if (!rowPml || userPml !== rowPml) {
    return {
      allowed: false,
      reason: `Anomali ini milik PML ${record.pmlName || '-'} — Anda hanya dapat melihat (baca saja).`,
    };
  }
  return { allowed: true };
}

/**
 * Natural numeric comparator sorting anomalies per-NKS -> per-NuRT (1..10) -> per-Kode Anomali (Q1..Q21).
 */
export function compareAnomaliesByRuta(a: AnomalyRecord, b: AnomalyRecord): number {
  const nksCmp = a.nks.localeCompare(b.nks, 'id', { numeric: true, sensitivity: 'base' });
  if (nksCmp !== 0) return nksCmp;

  const rutaA = Number.parseInt(a.noRuta, 10);
  const rutaB = Number.parseInt(b.noRuta, 10);
  if (!Number.isNaN(rutaA) && !Number.isNaN(rutaB) && rutaA !== rutaB) {
    return rutaA - rutaB;
  }
  const rutaStrCmp = a.noRuta.localeCompare(b.noRuta, 'id', { numeric: true });
  if (rutaStrCmp !== 0) return rutaStrCmp;

  const codeCmp = a.anomalyCode.localeCompare(b.anomalyCode, 'id', {
    numeric: true,
    sensitivity: 'base',
  });
  if (codeCmp !== 0) return codeCmp;

  return a.recordKey.localeCompare(b.recordKey);
}

/**
 * Parses dynamic key:value strings (e.g. `r301: 3 · r306: 21 · r307: 8 · r456k3: 0`)
 * into individual pill/chip items so Q16 and any future custom-column anomalies display cleanly.
 */
export function parseDynamicValuePairs(initialValue: string): { key: string; value: string }[] {
  const trimmed = String(initialValue || '').trim();
  if (!trimmed || trimmed === '-' || !trimmed.includes(':')) return [];
  const segments = trimmed.split('·').map((s) => s.trim()).filter(Boolean);
  const pairs: { key: string; value: string }[] = [];
  for (const seg of segments) {
    const idx = seg.indexOf(':');
    if (idx > 0) {
      const key = seg.slice(0, idx).trim();
      const value = seg.slice(idx + 1).trim();
      if (key && value) pairs.push({ key, value });
    }
  }
  return pairs;
}

/**
 * Formats an officer's explanation into the official Web SERUTI note block syntax
 * in strict UPPERCASE: `#Q16 : MEMANG TIDAK ADA RUTA YANG MASIH BERSEKOLAH`
 */
export function formatWebSerutiNote(anomalyCode: string, rawNote: string): string {
  const code = String(anomalyCode || '')
    .trim()
    .replace(/^#+/, '')
    .toUpperCase();
  const trimmed = String(rawNote || '').trim();
  if (!trimmed) return '';
  if (!code) return trimmed.toUpperCase();
  const prefixRegex = new RegExp(`^#?${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`, 'i');
  const body = trimmed.replace(prefixRegex, '').trim().toUpperCase();
  if (!body) return '';
  return `#${code} : ${body}`;
}

/**
 * Extracts editable raw explanation text by stripping `#CODE : ` prefix if present.
 */
export function stripWebSerutiPrefix(anomalyCode: string, storedNote: string): string {
  const code = String(anomalyCode || '')
    .trim()
    .replace(/^#+/, '')
    .toUpperCase();
  const trimmed = String(storedNote || '').trim();
  if (!code || !trimmed) return trimmed;
  const prefixRegex = new RegExp(`^#?${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`, 'i');
  return trimmed.replace(prefixRegex, '').trim();
}

/**
 * Extracts ONLY real pulled Web SERUTI `blok catatan` text from `anomalyDescription`.
 * Filters out legacy auto-injected fallback descriptions (`[Rule: ...]`, `Anomali Q... · ...`, `Anomali kode ...`)
 * so users never see misleading rule text disguised as a Web SERUTI note block.
 */
export function extractPulledWebSerutiNote(rawDescription: string | undefined | null): string {
  let text = String(rawDescription || '').trim();
  if (!text) return '';
  if (/^Catatan Web SERUTI\s*:\s*/i.test(text)) {
    text = text.replace(/^Catatan Web SERUTI\s*:\s*/i, '').trim();
  }
  if (
    /^\[Rule:/i.test(text) ||
    /^Anomali\s+kode\s+/i.test(text) ||
    /^Anomali\s+Q\d+[A-Z]?\s*·/i.test(text)
  ) {
    return '';
  }
  return text;
}

export type WebSerutiNoteMatchStatus = 'matched' | 'missing_tag' | 'empty';

/**
 * Checks via regex whether the pulled Web SERUTI `blok catatan` contains the corresponding `#<KODE>`
 * (e.g. `#Q12`, `#Q16`, case-insensitive with strict alphanumeric boundary so `#Q1` never matches `#Q16`).
 */
export function checkWebSerutiNoteMatch(
  anomalyCode: string,
  rawDescription: string | undefined | null
): {
  status: WebSerutiNoteMatchStatus;
  cleanedNote: string;
  expectedTag: string;
} {
  const code = String(anomalyCode || '')
    .trim()
    .replace(/^#+/, '')
    .toUpperCase();
  const expectedTag = code ? `#${code}` : '';
  const cleanedNote = extractPulledWebSerutiNote(rawDescription);
  if (!cleanedNote) {
    return { status: 'empty', cleanedNote: '', expectedTag };
  }
  if (!code) {
    return { status: 'missing_tag', cleanedNote, expectedTag };
  }
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`#\\s*${escaped}(?![A-Z0-9])`, 'i');
  return {
    status: pattern.test(cleanedNote) ? 'matched' : 'missing_tag',
    cleanedNote,
    expectedTag,
  };
}

export type AnomalyVerificationDisplayCode =
  | 'belum_diperiksa'
  | 'diperbaiki'
  | 'dibiarkan_sesuai'
  | 'dibiarkan_format_tidak_sesuai'
  | 'dibiarkan_belum_web';

export interface AnomalyVerificationDisplayInfo {
  code: AnomalyVerificationDisplayCode;
  label: string;
  shortLabel: string;
  detail: string;
  expectedTag: string;
}

/**
 * Computes the user-facing status & crosscheck state for an anomaly record by combining
 * the PML's Es Serut-I confirmation status with the latest pulled Web SERUTI `blok catatan`
 * regex check (`#<KODE>`).
 */
export function getAnomalyDisplayStatus(
  record: Pick<AnomalyRecord, 'status' | 'anomalyCode' | 'anomalyDescription'>
): AnomalyVerificationDisplayInfo {
  const noteCheck = checkWebSerutiNoteMatch(record.anomalyCode, record.anomalyDescription);
  const tag = noteCheck.expectedTag || '#KODE';

  if (record.status === 'diperbaiki') {
    return {
      code: 'diperbaiki',
      label: 'Diperbaiki',
      shortLabel: 'Diperbaiki',
      detail: 'Dikonfirmasi sudah diperbaiki di Web SERUTI.',
      expectedTag: tag,
    };
  }

  if (record.status === 'dibiarkan') {
    if (noteCheck.status === 'matched') {
      return {
        code: 'dibiarkan_sesuai',
        label: 'Dibiarkan · Catatan Sesuai',
        shortLabel: 'Dibiarkan · Sesuai',
        detail: `Status Dibiarkan dengan catatan Web SERUTI sudah memuat format ${tag} yang sesuai.`,
        expectedTag: tag,
      };
    }
    if (noteCheck.status === 'missing_tag') {
      return {
        code: 'dibiarkan_format_tidak_sesuai',
        label: 'Dibiarkan · Format Catatan Tidak Sesuai',
        shortLabel: 'Dibiarkan · Format Salah',
        detail: `Diisi Dibiarkan oleh PML, namun blok catatan Web SERUTI belum memuat tag ${tag} yang sesuai.`,
        expectedTag: tag,
      };
    }
    return {
      code: 'dibiarkan_belum_web',
      label: 'Dibiarkan · Belum Ada di Web SERUTI',
      shortLabel: 'Dibiarkan · Belum Web',
      detail: `Diisi Dibiarkan oleh PML, namun blok catatan Web SERUTI masih kosong (belum diisi ${tag}).`,
      expectedTag: tag,
    };
  }

  return {
    code: 'belum_diperiksa',
    label: 'Belum Dikerjakan',
    shortLabel: 'Belum',
    detail: 'Anomali belum diperiksa oleh PML.',
    expectedTag: tag,
  };
}

