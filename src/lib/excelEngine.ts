import * as XLSX from 'xlsx';
import {
  checkWebSerutiNoteMatch,
  extractPulledWebSerutiNote,
  FIELD_LIMITS,
  getStatusLabel,
  isValidEmailFormat,
  normalizeEmail,
  normalizeNks,
  normalizeNksLoose,
  normalizeRole,
  sanitizeMultiline,
  sanitizeStr,
  type AnomalyGuide,
  type AnomalyRecord,
  type GuidePriority,
  type OfficerAllocation,
  type UserRole,
  type WebSerutiNoteMatchStatus,
} from '../types/seruti';

export type UploadKind = 'anomalies' | 'allocations' | 'guides' | 'emails';
export type CsvDelimiter = ',' | ';';
export type CsvDelimiterPreference = 'auto' | CsvDelimiter;

export interface ParsedAllocationRow {
  rowIndex: number;
  kodeWilayah: string;
  nks: string;
  kecamatan: string;
  desa: string;
  pplName: string;
  pmlName: string;
  pplCode: string;
  pmlCode: string;
  error?: string;
}

export interface ParsedGuideRow {
  rowIndex: number;
  anomalyCode: string;
  anomalyCategory: string;
  anomalyExplanation: string;
  repairInstruction: string;
  priority: GuidePriority;
  error?: string;
}

export interface ParsedAnomalyRow {
  rowIndex: number;
  sourceFile?: string;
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
  pplName: string;
  pmlName: string;
  matchedByNks?: boolean;
  webNoteMatchStatus?: WebSerutiNoteMatchStatus;
  error?: string;
}

export interface ParsedAllowedEmailRow {
  rowIndex: number;
  email: string;
  role: UserRole;
  officerName: string;
  error?: string;
}

export interface ParseResult<T> {
  fileName: string;
  fileCount?: number;
  sheetName: string;
  detectedHeaders: string[];
  headerRowNumber: number;
  rows: T[];
  validRows: T[];
  invalidRows: T[];
  duplicateKeys: number;
  isCsv: boolean;
  detectedDelimiter?: CsvDelimiter;
  matchedNksCount?: number;
  unmatchedNksCount?: number;
  detectedDynamicColumns?: string[];
  webNoteMatchedCount?: number;
  webNoteMissingTagCount?: number;
  webNoteEmptyCount?: number;
}

function normalizeHeader(h: string): string {
  return String(h || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Strips Excel formula-text wrapper `="00153"` or leading apostrophe `'00153` if present.
 */
function unwrapTextCell(raw: unknown): string {
  let str = String(raw ?? '').trim();
  const eqQuote = str.match(/^="([\s\S]*)"$/);
  if (eqQuote) {
    str = eqQuote[1].replace(/""/g, '"').trim();
  }
  if (str.startsWith("'") && /^\d+$/.test(str.slice(1))) {
    str = str.slice(1);
  }
  return str;
}

/**
 * Restores BPS leading zeros if Excel previously parsed a numeric code column as a number
 * (e.g., Kode Kec '20' -> '020', Kode Desa '8' -> '008', NKS '153' -> '00153', NBS '400' -> '000400').
 */
function padLeadingZeroCode(raw: string, expectedDigits: number): string {
  const clean = unwrapTextCell(raw);
  if (!clean) return '';
  if (/^\d+$/.test(clean) && clean.length < expectedDigits) {
    return clean.padStart(expectedDigits, '0');
  }
  return clean;
}

function pickField(row: Record<string, unknown>, aliases: string[]): string {
  const normalizedMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    normalizedMap.set(normalizeHeader(k), v);
  }
  for (const alias of aliases) {
    const val = normalizedMap.get(normalizeHeader(alias));
    if (val !== undefined && val !== null) {
      const cleaned = unwrapTextCell(val);
      if (cleaned !== '') return cleaned;
    }
  }
  return '';
}

/**
 * Auto-detects comma (,) vs semicolon (;) delimiter outside quoted CSV cells.
 * Scans up to 15 lines so Query Result metadata preambles don't skew detection.
 */
export function detectCsvDelimiter(csvText: string): CsvDelimiter {
  const clean = csvText.replace(/^\uFEFF/, '');
  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 15);

  let commaCount = 0;
  let semiCount = 0;

  for (const line of lines) {
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes) {
        if (ch === ',') commaCount += 1;
        else if (ch === ';') semiCount += 1;
      }
    }
  }

  return semiCount >= commaCount ? ';' : ',';
}

/**
 * RFC-4180 compliant CSV parser supporting quoted strings, escaped quotes,
 * embedded multi-line notes (like Web SERUTI catatan), and `,` or `;` delimiters.
 */
function parseCsvMatrix(csvText: string, delimiter: CsvDelimiter): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i += 1;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

const KNOWN_HEADER_TOKENS = new Set([
  'nks',
  'no_nks',
  'kode_nks',
  'anomali',
  'kode_anomali',
  'anomaly_code',
  'kecamatan',
  'desa_kelurahan',
  'desa',
  'nama_sls',
  'nama_krt',
  'nurt',
  'no_ruta',
  'pml',
  'pcl',
  'nama_ppl',
  'nama_pml',
  'kode_kec',
  'kode_desa',
  'keterangan_anomali',
  'instruksi_perbaikan',
  'email',
  'peran',
  'role',
]);

/**
 * Automatically detects the real header row index in BPS Query Result files
 * (which typically contain 5-6 preamble rows such as Query Result, Triwulan, Provinsi, Kab/Kota).
 */
function findHeaderRowIndex(matrix: string[][]): number {
  const maxScan = Math.min(25, matrix.length);
  let bestIdx = -1;
  let bestScore = 0;

  for (let r = 0; r < maxScan; r++) {
    const cells = matrix[r] || [];
    let score = 0;
    const seenInRow = new Set<string>();
    for (const rawCell of cells) {
      const norm = normalizeHeader(rawCell);
      if (norm && KNOWN_HEADER_TOKENS.has(norm) && !seenInRow.has(norm)) {
        seenInRow.add(norm);
        score += 1;
      }
    }
    if (score >= 2 && score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }

  if (bestIdx >= 0) return bestIdx;
  for (let r = 0; r < matrix.length; r++) {
    if ((matrix[r] || []).some((c) => String(c || '').trim() !== '')) {
      return r;
    }
  }
  return 0;
}

function matrixToObjects(matrix: string[][]): {
  headers: string[];
  headerRowNumber: number;
  rawRows: { rowNumber: number; data: Record<string, unknown> }[];
} {
  const headerIdx = findHeaderRowIndex(matrix);
  const headerRow = matrix[headerIdx] || [];
  const headers = headerRow.map((h) => unwrapTextCell(h));
  const nonEmptyHeaders = headers.filter(Boolean);

  const rawRows: { rowNumber: number; data: Record<string, unknown> }[] = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const cells = matrix[r] || [];
    const hasContent = cells.some((c) => unwrapTextCell(c) !== '');
    if (!hasContent) continue;

    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c] || `col_${c + 1}`;
      obj[key] = cells[c] !== undefined && cells[c] !== null ? unwrapTextCell(cells[c]) : '';
    }
    rawRows.push({ rowNumber: r + 1, data: obj });
  }

  return {
    headers: nonEmptyHeaders,
    headerRowNumber: headerIdx + 1,
    rawRows,
  };
}

function readWorkbookSheet(
  file: File,
  csvDelimiterPref: CsvDelimiterPreference = 'auto'
): Promise<{
  sheetName: string;
  headers: string[];
  headerRowNumber: number;
  rawRows: { rowNumber: number; data: Record<string, unknown> }[];
  isCsv: boolean;
  detectedDelimiter?: CsvDelimiter;
}> {
  const isCsvFile = /\.csv$/i.test(file.name) || file.type === 'text/csv';

  if (isCsvFile) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const text = String(e.target?.result || '');
          if (!text.trim()) {
            reject(new Error('File CSV kosong atau tidak dapat dibaca.'));
            return;
          }
          const delimiter: CsvDelimiter =
            csvDelimiterPref === 'auto' ? detectCsvDelimiter(text) : csvDelimiterPref;
          const matrix = parseCsvMatrix(text, delimiter);
          if (matrix.length === 0) {
            reject(new Error('Tidak ditemukan baris header pada file CSV.'));
            return;
          }
          const { headers, headerRowNumber, rawRows } = matrixToObjects(matrix);
          resolve({
            sheetName: `CSV (${delimiter === ';' ? 'Titik Koma' : 'Koma'})`,
            headers,
            headerRowNumber,
            rawRows,
            isCsv: true,
            detectedDelimiter: delimiter,
          });
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Gagal memproses file CSV.'));
        }
      };
      reader.onerror = () => reject(new Error('Gagal membaca file CSV dari perangkat.'));
      reader.readAsText(file, 'utf-8');
    });
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        if (!data) {
          reject(new Error('File kosong atau tidak dapat dibaca.'));
          return;
        }
        const workbook = XLSX.read(data, { type: 'array', raw: false });
        const preferredName =
          workbook.SheetNames.find((name) => name.toLowerCase() === 'data') ||
          workbook.SheetNames[0];
        if (!preferredName) {
          reject(new Error('Tidak ditemukan lembar kerja (sheet) pada file.'));
          return;
        }
        const sheet = workbook.Sheets[preferredName];
        const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: '',
          raw: false,
        });
        const stringMatrix = rawMatrix.map((row) =>
          Array.isArray(row) ? row.map((cell) => unwrapTextCell(cell)) : []
        );
        const { headers, headerRowNumber, rawRows } = matrixToObjects(stringMatrix);
        resolve({
          sheetName: preferredName,
          headers,
          headerRowNumber,
          rawRows,
          isCsv: false,
        });
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Gagal memproses file Excel/CSV.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file dari perangkat.'));
    reader.readAsArrayBuffer(file);
  });
}

export async function parseAllocationFile(
  file: File,
  csvDelimiterPref: CsvDelimiterPreference = 'auto'
): Promise<ParseResult<ParsedAllocationRow>> {
  const { sheetName, headers, headerRowNumber, rawRows, isCsv, detectedDelimiter } =
    await readWorkbookSheet(file, csvDelimiterPref);
  const seen = new Set<string>();
  let duplicateKeys = 0;

  const rows: ParsedAllocationRow[] = rawRows.map(({ rowNumber, data: raw }) => {
    const kodeKec = padLeadingZeroCode(
      pickField(raw, ['kode_kec', 'kd_kec', 'kode_kecamatan']),
      3
    );
    const kodeDesa = padLeadingZeroCode(
      pickField(raw, ['kode_desa', 'kd_desa', 'kode_kelurahan']),
      3
    );
    const explicitKodeWil = pickField(raw, [
      'kode_wilayah',
      'kode_wil',
      'id_wilayah',
      'wilayah',
      'kd_wil',
      'kode_kab',
    ]);
    const kodeWilayah = sanitizeStr(
      explicitKodeWil || (kodeKec && kodeDesa ? `${kodeKec}-${kodeDesa}` : kodeKec || kodeDesa),
      FIELD_LIMITS.KODE_WILAYAH_MAX
    );

    const rawNks = pickField(raw, [
      'nks',
      'no_nks',
      'kode_nks',
      'nks_seruti',
      'id_nks',
      'nomor_kode_sampel',
      'kode_sampel',
    ]);
    const nks = sanitizeStr(padLeadingZeroCode(rawNks, 5), FIELD_LIMITS.NKS_MAX);
    const kecamatan = sanitizeStr(
      pickField(raw, ['kecamatan', 'nama_kecamatan', 'nm_kec', 'kec', 'nmkec']),
      FIELD_LIMITS.AREA_MAX
    );
    const desa = sanitizeStr(
      pickField(raw, [
        'desa_kelurahan',
        'desa',
        'kelurahan',
        'nama_desa',
        'nm_desa',
        'nmdesa',
      ]),
      FIELD_LIMITS.AREA_MAX
    );
    const namaSls = sanitizeStr(
      pickField(raw, ['nama_sls', 'sls', 'kode_ppl', 'id_ppl', 'kode_pcl']),
      FIELD_LIMITS.CODE_MAX
    );
    const klasifikasi = sanitizeStr(
      pickField(raw, ['klasifikasi_desa_kelurahan', 'klasifikasi', 'kode_pml', 'id_pml']),
      FIELD_LIMITS.CODE_MAX
    );
    const pplName = sanitizeStr(
      pickField(raw, [
        'pcl',
        'nama_pcl',
        'nama_ppl',
        'ppl',
        'petugas_ppl',
        'pencacah',
        'petugas_pencacah',
        'nama_pencacah',
        'nama_petugas',
        'petugas',
      ]),
      FIELD_LIMITS.NAME_MAX
    );
    const pmlName = sanitizeStr(
      pickField(raw, [
        'pml',
        'nama_pml',
        'pengawas',
        'petugas_pml',
        'petugas_pemeriksa',
        'nama_pemeriksa',
        'nama_pengawas',
        'kortim',
      ]),
      FIELD_LIMITS.NAME_MAX
    );

    const errors: string[] = [];
    if (!nks) errors.push('Kolom NKS (Primary Key) wajib diisi');
    if (!pmlName && !pplName) errors.push('Minimal kolom PML atau PCL wajib diisi');

    const dedupKey = normalizeNks(nks);
    if (dedupKey) {
      if (seen.has(dedupKey)) {
        duplicateKeys += 1;
      } else {
        seen.add(dedupKey);
      }
    }

    return {
      rowIndex: rowNumber,
      kodeWilayah,
      nks,
      kecamatan,
      desa,
      pplName,
      pmlName,
      pplCode: namaSls,
      pmlCode: klasifikasi,
      error: errors.length > 0 ? errors.join('; ') : undefined,
    };
  });

  return {
    fileName: file.name,
    sheetName,
    detectedHeaders: headers,
    headerRowNumber,
    rows,
    validRows: rows.filter((r) => !r.error),
    invalidRows: rows.filter((r) => Boolean(r.error)),
    duplicateKeys,
    isCsv,
    detectedDelimiter,
  };
}

export async function parseGuideFile(
  file: File,
  csvDelimiterPref: CsvDelimiterPreference = 'auto'
): Promise<ParseResult<ParsedGuideRow>> {
  const { sheetName, headers, headerRowNumber, rawRows, isCsv, detectedDelimiter } =
    await readWorkbookSheet(file, csvDelimiterPref);
  const seen = new Set<string>();
  let duplicateKeys = 0;

  const rows: ParsedGuideRow[] = rawRows.map(({ rowNumber, data: raw }) => {
    const anomalyCode = sanitizeStr(
      pickField(raw, ['kode_anomali', 'anomali', 'anomaly_code', 'kode', 'id_anomali', 'rule_code', 'rule']),
      FIELD_LIMITS.ANOMALY_CODE_MAX
    ).toUpperCase();
    const anomalyCategory = sanitizeStr(
      pickField(raw, ['kategori_anomali', 'kategori', 'jenis_anomali', 'category', 'blok']),
      FIELD_LIMITS.ANOMALY_CATEGORY_MAX
    );
    const anomalyExplanation = sanitizeMultiline(
      pickField(raw, [
        'keterangan_anomali',
        'keterangan',
        'penjelasan',
        'deskripsi_anomali',
        'explanation',
      ]),
      FIELD_LIMITS.GUIDE_TEXT_MAX
    );
    const repairInstruction = sanitizeMultiline(
      pickField(raw, [
        'instruksi_perbaikan',
        'instruksi',
        'langkah_perbaikan',
        'panduan_perbaikan',
        'tindak_lanjut',
        'repair_instruction',
      ]),
      FIELD_LIMITS.GUIDE_TEXT_MAX
    );

    const errors: string[] = [];
    if (!anomalyCode) errors.push('Kolom kode_anomali wajib diisi');
    if (!anomalyExplanation) errors.push('Kolom keterangan_anomali wajib diisi');
    if (!repairInstruction) errors.push('Kolom instruksi_perbaikan wajib diisi');

    const dedupKey = anomalyCode.toLowerCase();
    if (anomalyCode) {
      if (seen.has(dedupKey)) {
        duplicateKeys += 1;
      } else {
        seen.add(dedupKey);
      }
    }

    return {
      rowIndex: rowNumber,
      anomalyCode,
      anomalyCategory: anomalyCategory || 'Validasi SERUTI',
      anomalyExplanation,
      repairInstruction,
      priority: 'Sedang',
      error: errors.length > 0 ? errors.join('; ') : undefined,
    };
  });

  return {
    fileName: file.name,
    sheetName,
    detectedHeaders: headers,
    headerRowNumber,
    rows,
    validRows: rows.filter((r) => !r.error),
    invalidRows: rows.filter((r) => Boolean(r.error)),
    duplicateKeys,
    isCsv,
    detectedDelimiter,
  };
}

export async function parseAllowedEmailFile(
  file: File,
  csvDelimiterPref: CsvDelimiterPreference = 'auto'
): Promise<ParseResult<ParsedAllowedEmailRow>> {
  const { sheetName, headers, headerRowNumber, rawRows, isCsv, detectedDelimiter } =
    await readWorkbookSheet(file, csvDelimiterPref);
  const seen = new Set<string>();
  let duplicateKeys = 0;

  const rows: ParsedAllowedEmailRow[] = rawRows.map(({ rowNumber, data: raw }) => {
    const email = normalizeEmail(
      pickField(raw, ['email', 'email_google', 'akun_google', 'alamat_email', 'gmail'])
    );
    const rawRole = pickField(raw, ['peran', 'role', 'hak_akses', 'akses', 'level']);
    const role: UserRole = rawRole ? normalizeRole(rawRole) : 'pml';
    const officerName = sanitizeStr(
      pickField(raw, ['nama_pml', 'pml', 'officer_name', 'nama_petugas', 'petugas', 'mapping_pml']),
      FIELD_LIMITS.NAME_MAX
    );

    const errors: string[] = [];
    if (!email || !isValidEmailFormat(email)) {
      errors.push('Email Google tidak valid');
    }
    if (role === 'pml' && !officerName) {
      errors.push('Untuk peran PML, kolom nama_pml wajib diisi sesuai daftar alokasi');
    }

    if (email) {
      if (seen.has(email)) duplicateKeys += 1;
      else seen.add(email);
    }

    return {
      rowIndex: rowNumber,
      email,
      role,
      officerName: role === 'pml' ? officerName : officerName || '',
      error: errors.length > 0 ? errors.join('; ') : undefined,
    };
  });

  return {
    fileName: file.name,
    sheetName,
    detectedHeaders: headers,
    headerRowNumber,
    rows,
    validRows: rows.filter((r) => !r.error),
    invalidRows: rows.filter((r) => Boolean(r.error)),
    duplicateKeys,
    isCsv,
    detectedDelimiter,
  };
}

const STANDARD_ANOMALY_COLUMNS = new Set([
  'kode_wilayah',
  'kode_wil',
  'id_wilayah',
  'kd_wil',
  'kode_kab',
  'kode_kec',
  'kode_desa',
  'kecamatan',
  'nama_kecamatan',
  'nm_kec',
  'nmkec',
  'desa',
  'kelurahan',
  'desa_kelurahan',
  'nama_desa',
  'nmdesa',
  'nama_sls',
  'sls',
  'nbs',
  'bs',
  'nks',
  'no_nks',
  'kode_nks',
  'nks_seruti',
  'id_nks',
  'nomor_kode_sampel',
  'kode_sampel',
  'nurt',
  'no_ruta',
  'nus',
  'nu_ruta',
  'no_sampel',
  'nomor_ruta',
  'ruta',
  'no_urut_sampel',
  'nama_krt',
  'krt',
  'kepala_ruta',
  'nama_kepala_ruta',
  'nama_responden',
  'nama',
  'pml',
  'nama_pml',
  'pengawas',
  'petugas_pml',
  'pemeriksa',
  'pcl',
  'nama_pcl',
  'ppl',
  'nama_ppl',
  'pencacah',
  'petugas_ppl',
  'anomali',
  'kode_anomali',
  'anomaly_code',
  'kode',
  'rule_code',
  'id_anomali',
  'rule',
  'kategori_anomali',
  'jenis_anomali',
  'kategori',
  'blok',
  'deskripsi_anomali',
  'keterangan_anomali',
  'pesan_anomali',
  'deskripsi',
  'uraian',
  'pesan',
  'variabel',
  'nama_variabel',
  'rincian',
  'kode_rincian',
  'variable_name',
  'nilai_awal',
  'nilai',
  'value',
  'nilai_anomali',
  'isian_awal',
  'id_inti',
  'id_anomali_baris',
  'record_key',
  'id_unik',
  'catatan',
  'blok_catatan',
  'catatan_web',
  'catatan_seruti',
  'catatan_web_seruti',
]);

function inferAnomalyCodeFromFilename(fileName: string): string {
  const match = fileName.match(/\b(Q\d{1,3}[A-Z]?)\b/i);
  return match ? match[1].toUpperCase() : '';
}

/**
 * Schema-Agnostic Multi-File Anomaly Parser:
 * Accepts 1 or multiple BPS Query Result CSV/XLSX files simultaneously (e.g., standard Q1-Q21 + Q16 + any future custom-column anomaly files).
 * Only `nks` + `anomali` (or Q-code inferred from filename) are required; ALL extra columns (r301, r306, r307, r456k3, or future columns) are automatically preserved as structured key:value pairs.
 */
export async function parseAnomalyFiles(
  files: File[],
  allocations: OfficerAllocation[],
  guides: AnomalyGuide[],
  csvDelimiterPref: CsvDelimiterPreference = 'auto'
): Promise<ParseResult<ParsedAnomalyRow>> {
  const allocByNks = new Map<string, OfficerAllocation>();
  const allocByNksLoose = new Map<string, OfficerAllocation>();
  for (const a of allocations) {
    const exact = normalizeNks(a.nks);
    const loose = normalizeNksLoose(a.nks);
    if (exact) allocByNks.set(exact, a);
    if (loose && !allocByNksLoose.has(loose)) allocByNksLoose.set(loose, a);
  }

  const guideByCode = new Map<string, AnomalyGuide>();
  for (const g of guides) {
    guideByCode.set(g.anomalyCode.toLowerCase(), g);
  }

  const allHeaders = new Set<string>();
  const dynamicColumnsSet = new Set<string>();
  const seen = new Set<string>();
  const allRows: ParsedAnomalyRow[] = [];

  let duplicateKeys = 0;
  let matchedNksCount = 0;
  let unmatchedNksCount = 0;
  let webNoteMatchedCount = 0;
  let webNoteMissingTagCount = 0;
  let webNoteEmptyCount = 0;
  let maxHeaderRow = 1;
  let anyCsv = false;
  let lastDelimiter: CsvDelimiter | undefined;
  const sheetLabels: string[] = [];

  for (const file of files) {
    const { sheetName, headers, headerRowNumber, rawRows, isCsv, detectedDelimiter } =
      await readWorkbookSheet(file, csvDelimiterPref);
    if (isCsv) anyCsv = true;
    if (detectedDelimiter) lastDelimiter = detectedDelimiter;
    if (headerRowNumber > maxHeaderRow) maxHeaderRow = headerRowNumber;
    sheetLabels.push(sheetName);
    headers.forEach((h) => allHeaders.add(h));

    const inferredCode = inferAnomalyCodeFromFilename(file.name);

    for (const { rowNumber, data: raw } of rawRows) {
      const explicitKodeWil = sanitizeStr(
        pickField(raw, ['kode_wilayah', 'kode_wil', 'id_wilayah', 'kd_wil', 'kode_kab']),
        FIELD_LIMITS.KODE_WILAYAH_MAX
      );
      const rawNks = pickField(raw, [
        'nks',
        'no_nks',
        'kode_nks',
        'nks_seruti',
        'id_nks',
        'nomor_kode_sampel',
        'kode_sampel',
      ]);
      const nks = sanitizeStr(padLeadingZeroCode(rawNks, 5), FIELD_LIMITS.NKS_MAX);
      const noRuta = sanitizeStr(
        pickField(raw, ['nurt', 'no_ruta', 'nus', 'nu_ruta', 'no_sampel', 'nomor_ruta', 'ruta', 'no_urut_sampel']),
        FIELD_LIMITS.NO_RUTA_MAX
      );
      const namaSls = sanitizeStr(
        pickField(raw, ['nama_sls', 'sls']),
        FIELD_LIMITS.NAME_MAX
      );
      const explicitKrt = sanitizeStr(
        pickField(raw, ['nama_krt', 'krt', 'kepala_ruta', 'nama_kepala_ruta', 'nama_responden', 'nama']),
        FIELD_LIMITS.NAME_MAX
      );
      const namaKrt = explicitKrt || namaSls;
      const anomalyCode = sanitizeStr(
        pickField(raw, ['anomali', 'kode_anomali', 'anomaly_code', 'kode', 'rule_code', 'id_anomali', 'rule']) ||
          inferredCode,
        FIELD_LIMITS.ANOMALY_CODE_MAX
      ).toUpperCase();

      const matchedAlloc =
        allocByNks.get(normalizeNks(nks)) ||
        allocByNksLoose.get(normalizeNksLoose(nks));
      const matchedGuide = guideByCode.get(anomalyCode.toLowerCase());

      if (nks) {
        if (matchedAlloc) matchedNksCount += 1;
        else unmatchedNksCount += 1;
      }

      const kecamatan = sanitizeStr(
        matchedAlloc?.kecamatan || pickField(raw, ['kecamatan', 'nama_kecamatan', 'nm_kec', 'nmkec']),
        FIELD_LIMITS.AREA_MAX
      );
      const desa = sanitizeStr(
        matchedAlloc?.desa || pickField(raw, ['desa_kelurahan', 'desa', 'kelurahan', 'nama_desa', 'nmdesa']),
        FIELD_LIMITS.AREA_MAX
      );

      // Schema-agnostic dynamic column capture (no_urut_art, hub_krt, umur_art, r301, r306, r307, r456k3, or future columns; NBS strictly ignored!)
      const dynamicPairs: { col: string; val: string }[] = [];
      for (const [k, v] of Object.entries(raw)) {
        const norm = normalizeHeader(k);
        if (!norm || STANDARD_ANOMALY_COLUMNS.has(norm) || /^col_\d+$/.test(norm)) continue;
        const valStr = unwrapTextCell(v);
        if (valStr !== '') {
          dynamicPairs.push({ col: k.trim(), val: valStr });
          dynamicColumnsSet.add(k.trim());
        }
      }

      // Store ONLY the genuine pulled Web SERUTI blok catatan (NEVER inject official guide rule text!)
      const existingWebCatatan = sanitizeMultiline(
        pickField(raw, ['catatan', 'blok_catatan', 'catatan_web', 'catatan_seruti', 'catatan_web_seruti']),
        FIELD_LIMITS.ANOMALY_DESC_MAX
      );
      const idInti = sanitizeStr(pickField(raw, ['id_inti']), 60);

      const explicitVar = pickField(raw, ['variabel', 'nama_variabel', 'rincian', 'kode_rincian', 'variable_name']);
      const variableName = sanitizeStr(
        explicitVar ||
          (dynamicPairs.length > 0
            ? dynamicPairs.map((p) => p.col).join(', ')
            : 'Anomali SERUTI'),
        FIELD_LIMITS.VARIABLE_NAME_MAX
      );

      const explicitInitialVal = pickField(raw, ['nilai_awal', 'nilai', 'value', 'nilai_anomali', 'isian_awal']);
      const initialValue = sanitizeStr(
        explicitInitialVal ||
          (dynamicPairs.length > 0
            ? dynamicPairs.map((p) => `${p.col}: ${p.val}`).join(' · ')
            : '-'),
        FIELD_LIMITS.VALUE_MAX
      );

      const anomalyCategory = sanitizeStr(
        pickField(raw, ['kategori_anomali', 'jenis_anomali', 'kategori', 'blok']) ||
          matchedGuide?.anomalyCategory ||
          'Validasi SERUTI',
        FIELD_LIMITS.ANOMALY_CATEGORY_MAX
      );

      // Strictly preserve pulled Web SERUTI blok catatan; empty string means no note in Web SERUTI
      const anomalyDescription = existingWebCatatan;

      const csvPcl = pickField(raw, ['pcl', 'nama_pcl', 'nama_ppl', 'ppl', 'pencacah', 'petugas_ppl']);
      const csvPml = pickField(raw, ['pml', 'nama_pml', 'pengawas', 'petugas_pml', 'pemeriksa']);
      const pplName = sanitizeStr(
        matchedAlloc?.pplName || csvPcl || 'Belum Dialokasikan',
        FIELD_LIMITS.NAME_MAX
      );
      const pmlName = sanitizeStr(
        matchedAlloc?.pmlName || csvPml || 'Belum Dialokasikan',
        FIELD_LIMITS.NAME_MAX
      );

      const rawKey = pickField(raw, ['id_anomali_baris', 'record_key', 'id_unik']);
      const discriminator =
        dynamicPairs.length > 0
          ? dynamicPairs.map((p) => `${p.col}${p.val}`).join('_').slice(0, 36)
          : '';
      const recordKey = sanitizeStr(
        rawKey ||
          [idInti || `${nks}_${noRuta || '0'}`, anomalyCode, discriminator]
            .filter(Boolean)
            .join('_'),
        FIELD_LIMITS.RECORD_KEY_MAX
      );

      const errors: string[] = [];
      if (!nks) errors.push('Kolom nks wajib diisi');
      if (!anomalyCode) errors.push('Kolom anomali / kode_anomali wajib diisi');

      const noteMatch = checkWebSerutiNoteMatch(anomalyCode, anomalyDescription);
      if (errors.length === 0) {
        if (noteMatch.status === 'matched') webNoteMatchedCount += 1;
        else if (noteMatch.status === 'missing_tag') webNoteMissingTagCount += 1;
        else webNoteEmptyCount += 1;
      }

      const dedupKey = recordKey.toLowerCase();
      if (recordKey && errors.length === 0) {
        if (seen.has(dedupKey)) {
          duplicateKeys += 1;
        } else {
          seen.add(dedupKey);
        }
      }

      allRows.push({
        rowIndex: rowNumber,
        sourceFile: file.name,
        recordKey,
        kodeWilayah: explicitKodeWil || matchedAlloc?.kodeWilayah || '',
        nks,
        noRuta: noRuta || '-',
        namaKrt: namaKrt || '-',
        kecamatan: kecamatan || '-',
        desa: desa || '-',
        anomalyCode,
        anomalyCategory,
        anomalyDescription,
        variableName,
        initialValue,
        pplName,
        pmlName,
        matchedByNks: Boolean(matchedAlloc),
        webNoteMatchStatus: noteMatch.status,
        error: errors.length > 0 ? errors.join('; ') : undefined,
      });
    }
  }

  return {
    fileName:
      files.length === 1
        ? files[0].name
        : `${files.length} file (${files.map((f) => f.name).join(', ')})`,
    fileCount: files.length,
    sheetName:
      files.length === 1
        ? sheetLabels[0] || 'Data'
        : `${files.length} File Digabung`,
    detectedHeaders: Array.from(allHeaders),
    headerRowNumber: maxHeaderRow,
    rows: allRows,
    validRows: allRows.filter((r) => !r.error),
    invalidRows: allRows.filter((r) => Boolean(r.error)),
    duplicateKeys,
    isCsv: anyCsv,
    detectedDelimiter: lastDelimiter,
    matchedNksCount,
    unmatchedNksCount,
    detectedDynamicColumns: Array.from(dynamicColumnsSet),
    webNoteMatchedCount,
    webNoteMissingTagCount,
    webNoteEmptyCount,
  };
}

export async function parseAnomalyFile(
  file: File,
  allocations: OfficerAllocation[],
  guides: AnomalyGuide[],
  csvDelimiterPref: CsvDelimiterPreference = 'auto'
): Promise<ParseResult<ParsedAnomalyRow>> {
  return parseAnomalyFiles([file], allocations, guides, csvDelimiterPref);
}

/**
 * Converts a worksheet so EVERY populated cell AND pre-formatted template rows (up to preformatRows)
 * are strictly stored as Excel Text (`t: 's'`, `z: '@'`).
 * Prevents Excel from stripping leading zeros on Kode Kec (`020`), Kode Desa (`008`), NKS (`00153`), NBS (`000400`), etc.
 */
function buildTextOnlyWorksheet(
  rows: Record<string, string>[],
  preformatRows = 0
): XLSX.WorkSheet {
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  const aoa: string[][] = [
    headers,
    ...rows.map((r) => headers.map((h) => String(r[h] ?? ''))),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const totalCols = headers.length;
  const totalRows = Math.max(aoa.length, preformatRows);

  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c < totalCols; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const existing = ws[addr];
      if (existing) {
        existing.t = 's';
        existing.v = String(existing.v ?? '');
        existing.z = '@';
      } else if (r < preformatRows) {
        // Pre-format blank template cells as Text ('@') so Admin typing '020' or '00153' keeps leading zeros!
        ws[addr] = { t: 's', v: '', z: '@' };
      }
    }
  }

  if (totalCols > 0 && totalRows > 0) {
    ws['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: totalRows - 1, c: totalCols - 1 },
    });
  }

  return ws;
}

/**
 * Serializes rows to CSV with ALL cells quoted as text strings so leading zeros are preserved in text parsers.
 */
function serializeTextCsv(
  rows: Record<string, string>[],
  delimiter: CsvDelimiter
): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const quoteText = (raw: string) => `"${String(raw ?? '').replace(/"/g, '""')}"`;
  const lines = [
    headers.map(quoteText).join(delimiter),
    ...rows.map((r) => headers.map((h) => quoteText(r[h] ?? '')).join(delimiter)),
  ];
  return lines.join('\r\n');
}

/**
 * Generates guaranteed round-trip .xlsx (ALL columns formatted as Text '@' up to row 500!)
 * or quoted-text .csv templates aligned directly with real BPS SERUTI exports & NKS allocation format.
 */
export function downloadUploadTemplate(
  kind: UploadKind,
  format: 'xlsx' | 'csv',
  csvDelimiter: CsvDelimiter = ';'
): void {
  let dataRows: Record<string, string>[] = [];
  let guideRows: Record<string, string>[] = [];
  let fileBase = '';

  if (kind === 'anomalies') {
    fileBase = 'Template_Tarikan_Anomali_EsSerutI';
    dataRows = [
      {
        kecamatan: 'SILAT HULU',
        desa_kelurahan: 'DANGKAN KOTA',
        nama_sls: 'RT 01 RW 01 DUSUN PELENTAR JAYA',
        nks: '00153',
        nurt: '2',
        nama_krt: 'DAYANG NURHAYATI',
        pml: 'JULKIPLI',
        pcl: 'ANTONIUS HENDY SUSANTO',
        catatan: '',
        anomali: 'Q16',
      },
      {
        kecamatan: 'BUNUT HILIR',
        desa_kelurahan: 'BUNUT HULU',
        nama_sls: 'RT 004 DUSUN PEREDAH',
        nks: '50156',
        nurt: '1',
        nama_krt: 'HAMDI',
        pml: 'PRADONO GIRSANG',
        pcl: 'DIAH TRI MUHARINI',
        catatan: '#Q8 : RUMAH BEBAS SEWA MILIK KELUARGA',
        anomali: 'Q8',
      },
    ];
    guideRows = [
      { kolom: 'FORMAT SEL', status: 'Format TEXT (@)', keterangan: 'Seluruh kolom pada Sheet Data telah diformat sebagai TEXT (@) hingga baris 300 agar angka 0 di awal (00153, 020) tidak hilang.' },
      { kolom: 'nks', status: 'Wajib (Primary Key)', keterangan: 'Nomor Kode Sampel — dipakai otomatis untuk auto-join ke Alokasi Petugas (PML/PCL & wilayah).' },
      { kolom: 'anomali', status: 'Wajib', keterangan: 'Kode anomali SERUTI (mis. Q5, Q8, Q16, Q19). Sistem otomatis mengubah ke huruf besar.' },
      { kolom: 'nurt & nama_krt', status: 'Disarankan', keterangan: 'Nomor urut rumah tangga sampel (NURT 1–10) dan Nama Kepala Rumah Tangga (nama_krt).' },
      { kolom: 'catatan', status: 'Verifikasi Web SERUTI', keterangan: 'Isi blok catatan dari tarikan Web SERUTI. Sistem mengecek otomatis tag #KODE (mis. #Q12, #Q16) untuk mencocokkan Es Serut-I dan Web SERUTI.' },
      { kolom: 'KOLOM DINAMIS', status: 'Fleksibel (Q16 / Lainnya)', keterangan: 'Anda boleh langsung mengunggah file Query Result asli (termasuk no_urut_art, hub_krt, umur_art, r307, r456k3 atau anomali baru) — semua kolom tambahan otomatis terbaca!' },
    ];
  } else if (kind === 'allocations') {
    fileBase = 'Template_Alokasi_Petugas_EsSerutI';
    dataRows = [
      {
        'Kode Kec.': '020',
        Kecamatan: 'SILAT HULU',
        'Kode Desa': '008',
        'Desa / Kelurahan': 'DANGKAN KOTA',
        'Klasifikasi Desa/Kelurahan': '2',
        'Nama SLS': 'RT 01 RW 01 DUSUN PELENTAR JAYA',
        NKS: '00153',
        PML: 'JULKIPLI',
        PCL: 'ANTONIUS HENDY SUSANTO',
      },
      {
        'Kode Kec.': '100',
        Kecamatan: 'BUNUT HILIR',
        'Kode Desa': '003',
        'Desa / Kelurahan': 'BUNUT HULU',
        'Klasifikasi Desa/Kelurahan': '1',
        'Nama SLS': 'RT 004 DUSUN PEREDAH',
        NKS: '50156',
        PML: 'PRADONO GIRSANG',
        PCL: 'DIAH TRI MUHARINI',
      },
    ];
    guideRows = [
      { kolom: 'FORMAT SEL', status: 'Format TEXT (@)', keterangan: 'Seluruh kolom pada Sheet Data telah diformat sebagai TEXT (@) hingga baris 500 agar kode 020, 008, dan 00153 tetap utuh.' },
      { kolom: 'NKS', status: 'Wajib (Primary Key)', keterangan: 'Nomor Kode Sampel unik — menjadi kunci utama pemetaan PML & PCL ke setiap baris anomali.' },
      { kolom: 'PML', status: 'Wajib*', keterangan: 'Nama Petugas Pemeriksa Lapangan (harus konsisten dengan mapping email PML agar hak edit cocok).' },
      { kolom: 'PCL', status: 'Opsional', keterangan: 'Nama Petugas Pencacah Lapangan.' },
      { kolom: 'Kode Kec. / Kode Desa', status: 'Opsional (Text)', keterangan: 'Kode 3 digit wilayah BPS (mis. 020, 008).' },
    ];
  } else if (kind === 'emails') {
    fileBase = 'Template_Registrasi_Email_EsSerutI';
    dataRows = [
      {
        email: 'julkipli.bps@gmail.com',
        peran: 'pml',
        nama_pml: 'JULKIPLI',
      },
      {
        email: 'pradono.bps@gmail.com',
        peran: 'pml',
        nama_pml: 'PRADONO GIRSANG',
      },
      {
        email: 'kepala.seksi@gmail.com',
        peran: 'supervisor',
        nama_pml: '',
      },
      {
        email: 'admin.seruti@gmail.com',
        peran: 'admin',
        nama_pml: '',
      },
    ];
    guideRows = [
      { kolom: 'email', status: 'Wajib', keterangan: 'Alamat email akun Google (Gmail / Google Workspace) yang diizinkan login ke Es Serut-I.' },
      { kolom: 'peran', status: 'Wajib', keterangan: 'Isi salah satu: pml (lihat semua & edit milik sendiri), supervisor (hanya lihat / read-only), atau admin (akses penuh).' },
      { kolom: 'nama_pml', status: 'Wajib untuk pml', keterangan: 'Harus sama dengan nama pada kolom PML di file Alokasi Petugas agar filter otomatis & hak edit aktif.' },
    ];
  } else {
    fileBase = 'Template_Keterangan_Instruksi_EsSerutI';
    dataRows = [
      {
        kode_anomali: 'Q16',
        kategori_anomali: 'Pendidikan & ART',
        keterangan_anomali:
          'Terdapat ART usia sekolah yang tercatat tidak/belum bersekolah atau pengeluaran pendidikan Rp 0.',
        instruksi_perbaikan:
          '1. Cek rincian r301, r306, r307 dan pengeluaran pendidikan r456k3 di Web SERUTI.\n2. Jika ada kesalahan entri, perbaiki langsung di Web SERUTI lalu pilih DIPERBAIKI.\n3. Jika memang sesuai kondisi lapangan, pilih DIBIARKAN dan tuliskan penjelasan untuk disalin ke blok catatan Web SERUTI.',
      },
      {
        kode_anomali: 'Q19',
        kategori_anomali: 'Transaksi Keuangan',
        keterangan_anomali:
          'Rumah tangga tidak memiliki transaksi keuangan/tabungan atau rekening bank pada triwulan berjalan.',
        instruksi_perbaikan:
          '1. Konfirmasi ulang ke responden apakah terdapat rekening bank, e-wallet, atau transaksi transfer.\n2. Jika terlewat dicatat, lengkapi di Web SERUTI lalu pilih DIPERBAIKI.\n3. Jika benar tidak memiliki rekening/transaksi, pilih DIBIARKAN dan wajib tulis penjelasan singkat.',
      },
    ];
    guideRows = [
      { kolom: 'kode_anomali', status: 'Wajib', keterangan: 'Harus sesuai dengan kode pada kolom anomali (mis. Q5, Q8, Q16, Q19).' },
      { kolom: 'kategori_anomali', status: 'Disarankan', keterangan: 'Kelompok/Blok kuesioner SERUTI.' },
      { kolom: 'keterangan_anomali', status: 'Wajib', keterangan: 'Penjelasan arti rule anomali tersebut.' },
      { kolom: 'instruksi_perbaikan', status: 'Wajib', keterangan: 'Langkah pengecekan dan perbaikan resmi bagi PML.' },
    ];
  }

  if (format === 'csv') {
    const csv = serializeTextCsv(dataRows, csvDelimiter);
    const suffix = csvDelimiter === ';' ? '_titikkoma' : '_koma';
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, `${fileBase}${suffix}.csv`);
    return;
  }

  // Build strict TEXT-formatted ('@') Excel worksheet with 300 pre-formatted rows so leading zeros never drop!
  const dataSheet = buildTextOnlyWorksheet(dataRows, 300);
  dataSheet['!cols'] = Object.keys(dataRows[0]).map((key) => ({
    wch: Math.min(46, Math.max(key.length + 5, 18)),
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, dataSheet, 'Data');

  const guideSheet = buildTextOnlyWorksheet(guideRows);
  guideSheet['!cols'] = [{ wch: 24 }, { wch: 22 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(wb, guideSheet, 'Panduan');

  XLSX.writeFile(wb, `${fileBase}.xlsx`);
}

export function exportAnomaliesFile(
  records: AnomalyRecord[],
  guides: AnomalyGuide[],
  quarterLabel: string,
  format: 'xlsx' | 'csv',
  csvDelimiter: CsvDelimiter = ';'
): void {
  const guideMap = new Map(guides.map((g) => [g.anomalyCode.toLowerCase(), g]));
  const exportRows: Record<string, string>[] = records.map((r, idx) => {
    const guide = guideMap.get(r.anomalyCode.toLowerCase());
    const pulledNote = extractPulledWebSerutiNote(r.anomalyDescription);
    const matchInfo = checkWebSerutiNoteMatch(r.anomalyCode, r.anomalyDescription);
    const verifLabel =
      r.status === 'dibiarkan'
        ? matchInfo.status === 'matched'
          ? `Dibiarkan · Catatan Sesuai (${matchInfo.expectedTag} ada di Web SERUTI)`
          : matchInfo.status === 'missing_tag'
          ? `Dibiarkan · Format Catatan Tidak Sesuai (Belum ada ${matchInfo.expectedTag})`
          : `Dibiarkan · Belum Ada Catatan di Web SERUTI`
        : matchInfo.status === 'matched'
        ? `Sesuai (${matchInfo.expectedTag} ada di Web SERUTI)`
        : matchInfo.status === 'missing_tag'
        ? `Belum ada tag ${matchInfo.expectedTag} di Web SERUTI`
        : 'Tidak ada isi di blok catatan';

    return {
      No: String(idx + 1),
      NKS: String(r.nks || ''),
      NURT: String(r.noRuta || ''),
      Nama_KRT: String(r.namaKrt || ''),
      Kecamatan: String(r.kecamatan || ''),
      Desa_Kelurahan: String(r.desa || ''),
      Anomali: String(r.anomalyCode || ''),
      Kategori: String(r.anomalyCategory || ''),
      Rincian_Variabel: String(r.variableName || ''),
      Nilai_Tercatat: String(r.initialValue || ''),
      Blok_Catatan_Web_SERUTI: pulledNote,
      Verifikasi_Web_SERUTI: verifLabel,
      Instruksi_Resmi: String(guide?.repairInstruction || ''),
      PML: String(r.pmlName || ''),
      PCL: String(r.pplName || ''),
      Status_Konfirmasi: getStatusLabel(r.status),
      Catatan_Konfirmasi_EsSerutI: String(r.confirmationNote || ''),
      Dikonfirmasi_Oleh: String(r.confirmedBy || ''),
      Waktu_Konfirmasi: r.confirmedAt ? String(r.confirmedAt) : '',
    };
  });

  const safeLabel = quarterLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');

  if (format === 'csv') {
    const csv = serializeTextCsv(exportRows, csvDelimiter);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, `EsSerutI_Rekap_Anomali_${safeLabel}.csv`);
    return;
  }

  // Strictly TEXT-formatted ('@') Excel export so NKS (00153) & Kode Kec (020) never lose leading zeros!
  const dataSheet = buildTextOnlyWorksheet(exportRows);
  dataSheet['!cols'] = [
    { wch: 6 },
    { wch: 12 },
    { wch: 8 },
    { wch: 28 },
    { wch: 20 },
    { wch: 20 },
    { wch: 12 },
    { wch: 20 },
    { wch: 22 },
    { wch: 28 },
    { wch: 40 },
    { wch: 30 },
    { wch: 36 },
    { wch: 24 },
    { wch: 24 },
    { wch: 18 },
    { wch: 40 },
    { wch: 22 },
    { wch: 24 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, dataSheet, 'Rekap_Anomali');
  XLSX.writeFile(wb, `EsSerutI_Rekap_Anomali_${safeLabel}.xlsx`);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
