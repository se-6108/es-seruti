import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  History,
  Lock,
  MailPlus,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { parseGuideExplanation } from '../data/officialSerutiGuides';
import {
  downloadUploadTemplate,
  parseAllocationFile,
  parseAllowedEmailFile,
  parseAnomalyFiles,
  parseGuideFile,
  type CsvDelimiterPreference,
  type ParseResult,
  type ParsedAllocationRow,
  type ParsedAllowedEmailRow,
  type ParsedAnomalyRow,
  type ParsedGuideRow,
  type UploadKind,
} from '../lib/excelEngine';
import {
  activateQuarterPeriod,
  createQuarterPeriod,
  deleteAllowedEmail,
  deleteAnomalyGuide,
  deleteSingleAllocation,
  fetchAllowedEmails,
  fetchQuarterSnapshots,
  MAX_SNAPSHOTS_PER_QUARTER,
  permanentlyDeleteQuarterPeriod,
  QuarterLifecycleColumnsMissingError,
  QUARTERS_LIFECYCLE_MIGRATION_SQL,
  restoreDeletedQuarterPeriod,
  restoreQuarterSnapshot,
  seedOfficialGuidesToQuarter,
  softDeleteQuarterPeriod,
  toggleQuarterHidden,
  toggleQuarterLock,
  uploadAllocationsBatch,
  uploadAllowedEmailsBatch,
  uploadAnomaliesBatch,
  uploadGuidesBatch,
  upsertAllowedEmail,
  upsertAnomalyGuide,
  upsertSingleAllocation,
  type AnomalyUploadMode,
} from '../lib/serutiService';
import { escapeHtml, promptCsvDelimiter, showToast, veritySwal } from '../lib/swal';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  formatQuarterDisplayLabel,
  getQuarterRemainingBackupDays,
  getRoleLabel,
  QUARTER_BACKUP_RETENTION_DAYS,
  type AllowedEmailEntry,
  type AnomalyGuide,
  type AnomalyRecord,
  type OfficerAllocation,
  type QuarterCode,
  type QuarterPeriod,
  type QuarterSnapshot,
  type UserProfile,
  type UserRole,
} from '../types/seruti';
import { QuarterDeleteModal, type QuarterDeleteMode } from './QuarterDeleteModal';
import { RoundedSelect } from './RoundedSelect';
import { SqlScriptsPanel } from './SqlScriptsPanel';

interface AdminTabProps {
  userProfile: UserProfile;
  quarters: QuarterPeriod[];
  selectedQuarter: QuarterPeriod | null;
  anomalies: AnomalyRecord[];
  allocations: OfficerAllocation[];
  guides: AnomalyGuide[];
  effectiveGuides: AnomalyGuide[];
  onRefreshAll: (selectQuarterId?: string) => Promise<void>;
}

type AdminSection =
  | 'upload'
  | 'allocations'
  | 'guides'
  | 'sql_scripts'
  | 'quarters'
  | 'users';
type DataUploadKind = Exclude<UploadKind, 'emails'>;

export function AdminTab({
  userProfile,
  quarters,
  selectedQuarter,
  anomalies,
  allocations,
  guides,
  effectiveGuides,
  onRefreshAll,
}: AdminTabProps) {
  const [section, setSection] = useState<AdminSection>('upload');
  const [uploadKind, setUploadKind] = useState<DataUploadKind>('anomalies');
  const [uploadMode, setUploadMode] = useState<AnomalyUploadMode>('merge');
  const [syncAllocToAnomalies, setSyncAllocToAnomalies] = useState(true);
  const [csvDelimiterPref, setCsvDelimiterPref] =
    useState<CsvDelimiterPreference>('auto');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);

  const [anomalyPreview, setAnomalyPreview] =
    useState<ParseResult<ParsedAnomalyRow> | null>(null);
  const [allocPreview, setAllocPreview] =
    useState<ParseResult<ParsedAllocationRow> | null>(null);
  const [guidePreview, setGuidePreview] =
    useState<ParseResult<ParsedGuideRow> | null>(null);
  const [committing, setCommitting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [selectedAutoCorrectIds, setSelectedAutoCorrectIds] = useState<string[]>([]);
  const [showAutoCorrectList, setShowAutoCorrectList] = useState(true);

  // 5-Version Automatic Snapshot History & Rollback
  const [snapshots, setSnapshots] = useState<QuarterSnapshot[]>([]);
  const [snapshotsLoading, setSnapshotsLoading] = useState(false);
  const [restoringSnapshotId, setRestoringSnapshotId] = useState<string | null>(null);
  const [restoreProgressPct, setRestoreProgressPct] = useState(0);

  const [newYear, setNewYear] = useState<number>(new Date().getFullYear());
  const [newQuarterCode, setNewQuarterCode] = useState<QuarterCode>('I');
  const [makeActiveOnCreate, setMakeActiveOnCreate] = useState(true);
  const [quarterBusy, setQuarterBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    quarter: QuarterPeriod;
    mode: QuarterDeleteMode;
  } | null>(null);
  const [quarterMigrationNeeded, setQuarterMigrationNeeded] = useState(false);
  const [copiedQuarterMigration, setCopiedQuarterMigration] = useState(false);

  const activeListQuarters = useMemo(
    () =>
      quarters
        .filter((q) => !q.deletedAt)
        .sort((a, b) => {
          if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
          if (b.year !== a.year) return b.year - a.year;
          return b.id.localeCompare(a.id);
        }),
    [quarters]
  );

  const deletedBackupQuarters = useMemo(
    () =>
      quarters
        .filter((q) => Boolean(q.deletedAt))
        .sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || '')),
    [quarters]
  );

  // Section 3: Email Allowlist & 3-Role Access Management (Admin / PML / Supervisor)
  const [allowedEmails, setAllowedEmails] = useState<AllowedEmailEntry[]>([]);
  const [emailsLoading, setEmailsLoading] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [newRoleInput, setNewRoleInput] = useState<UserRole>('pml');
  const [newOfficerInput, setNewOfficerInput] = useState('');
  const [addingEmail, setAddingEmail] = useState(false);
  const [emailDrafts, setEmailDrafts] = useState<
    Record<string, { role: UserRole; officerName: string }>
  >({});
  const [bulkEmailPreview, setBulkEmailPreview] =
    useState<ParseResult<ParsedAllowedEmailRow> | null>(null);
  const [importingEmails, setImportingEmails] = useState(false);

  // Section: Kamus Anomali (Add / Edit / Delete / Seed Official SERUTI 2026 Q1–Q21)
  const [guideSearch, setGuideSearch] = useState('');
  const [guideFormOpen, setGuideFormOpen] = useState(false);
  const [editingGuideCode, setEditingGuideCode] = useState<string | null>(null);
  const [guideCodeInput, setGuideCodeInput] = useState('');
  const [guideCategoryInput, setGuideCategoryInput] = useState('');
  const [guideRuleInput, setGuideRuleInput] = useState('');
  const [guideExplanationInput, setGuideExplanationInput] = useState('');
  const [guideInstructionInput, setGuideInstructionInput] = useState('');
  const [guideSaving, setGuideSaving] = useState(false);
  const [seedingGuides, setSeedingGuides] = useState(false);

  // Section: Kelola Alokasi Petugas (Direct CRUD without re-uploading file)
  const [allocSearch, setAllocSearch] = useState('');
  const [allocFormOpen, setAllocFormOpen] = useState(false);
  const [editingAllocId, setEditingAllocId] = useState<string | null>(null);
  const [allocNksInput, setAllocNksInput] = useState('');
  const [allocKodeWilInput, setAllocKodeWilInput] = useState('');
  const [allocKecInput, setAllocKecInput] = useState('');
  const [allocDesaInput, setAllocDesaInput] = useState('');
  const [allocPmlInput, setAllocPmlInput] = useState('');
  const [allocPclInput, setAllocPclInput] = useState('');
  const [allocSlsInput, setAllocSlsInput] = useState('');
  const [allocKlasInput, setAllocKlasInput] = useState('');
  const [allocSyncAnomalies, setAllocSyncAnomalies] = useState(true);
  const [allocSaving, setAllocSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const emailFileInputRef = useRef<HTMLInputElement | null>(null);
  const guideFormRef = useRef<HTMLDivElement | null>(null);
  const allocFormRef = useRef<HTMLDivElement | null>(null);
  const actorName = userProfile.displayName || userProfile.email;

  const knownPmlNames = useMemo(() => {
    const names = new Set<string>();
    for (const a of allocations) {
      if (a.pmlName && a.pmlName !== 'Belum Dialokasikan') names.add(a.pmlName);
    }
    for (const r of anomalies) {
      if (r.pmlName && r.pmlName !== 'Belum Dialokasikan') names.add(r.pmlName);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [allocations, anomalies]);

  const loadAllowedEmails = async () => {
    setEmailsLoading(true);
    try {
      const list = await fetchAllowedEmails();
      setAllowedEmails(list);
      const drafts: Record<string, { role: UserRole; officerName: string }> = {};
      for (const entry of list) {
        drafts[entry.id] = {
          role: entry.role,
          officerName: entry.officerName || '',
        };
      }
      setEmailDrafts(drafts);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Memuat Daftar Email Terdaftar',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    } finally {
      setEmailsLoading(false);
    }
  };

  useEffect(() => {
    if (section !== 'users') return;
    void loadAllowedEmails();
  }, [section]);

  const loadSnapshots = async (quarterId: string) => {
    setSnapshotsLoading(true);
    try {
      const list = await fetchQuarterSnapshots(quarterId);
      setSnapshots(list);
    } catch {
      setSnapshots([]);
    } finally {
      setSnapshotsLoading(false);
    }
  };

  useEffect(() => {
    if (section !== 'upload' || !selectedQuarter?.id) {
      if (!selectedQuarter?.id) setSnapshots([]);
      return;
    }
    void loadSnapshots(selectedQuarter.id);
  }, [section, selectedQuarter?.id, selectedQuarter?.dataVersion]);

  const handleRestoreSnapshot = async (snap: QuarterSnapshot) => {
    if (!selectedQuarter || restoringSnapshotId) return;

    const snapTimeLabel = snap.createdAt
      ? new Date(snap.createdAt).toLocaleString('id-ID', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '-';

    const choice = await veritySwal({
      icon: 'warning',
      title: `Pulihkan Data ke Versi v${snap.dataVersion}?`,
      html: `<div class="text-left text-xs leading-relaxed space-y-2.5">
        <div class="p-3 rounded-xl bg-slate-500/10 border border-slate-400/30 space-y-1">
          <p><strong>Versi Cadangan:</strong> v${snap.dataVersion} (${escapeHtml(snapTimeLabel)})</p>
          <p><strong>Keterangan:</strong> ${escapeHtml(snap.actionLabel)}</p>
          <p><strong>Isi Cadangan:</strong> ${snap.anomalyCount} baris anomali · ${snap.confirmedCount} terkonfirmasi PML</p>
        </div>
        <p><strong>Pilih mode pemulihan yang aman:</strong></p>
        <ul class="list-disc pl-4 space-y-1 opacity-90">
          <li><strong>Pulihkan + Jaga Konfirmasi PML Terbaru (Disarankan):</strong> mengembalikan daftar anomali ke v${snap.dataVersion}, sambil tetap menjaga hasil pemeriksaan PML terbaru yang diinput setelahnya.</li>
          <li><strong>Pulihkan Utuh Persis v${snap.dataVersion}:</strong> mengembalikan seluruh baris &amp; status persis seperti kondisi saat cadangan v${snap.dataVersion} dibuat.</li>
        </ul>
        <p class="text-[11px] opacity-75">Kondisi data saat ini juga akan otomatis disimpan sebagai cadangan pengaman terlebih dahulu sebelum pemulihan dijalankan.</p>
      </div>`,
      showCancelButton: true,
      showDenyButton: true,
      confirmButtonText: 'Pulihkan + Jaga Konfirmasi PML Terbaru',
      denyButtonText: `Pulihkan Utuh Persis v${snap.dataVersion}`,
      cancelButtonText: 'Batal',
    });

    if (!choice.isConfirmed && !choice.isDenied) return;
    const preserveLatestPmlProgress = choice.isConfirmed;

    setRestoringSnapshotId(snap.id);
    setRestoreProgressPct(5);
    try {
      const res = await restoreQuarterSnapshot({
        quarter: selectedQuarter,
        snapshotId: snap.id,
        existingAnomalies: anomalies,
        preserveLatestPmlProgress,
        actorName,
        onProgress: setRestoreProgressPct,
      });
      await onRefreshAll(selectedQuarter.id);
      await loadSnapshots(selectedQuarter.id);
      await veritySwal({
        icon: 'success',
        title: `Data Berhasil Dipulihkan ke v${res.restoredFromVersion}`,
        html: `<div class="text-left text-xs leading-relaxed space-y-2">
          <p><strong>${res.restoredCount}</strong> baris anomali berhasil dipulihkan pada <strong>${escapeHtml(selectedQuarter.label)}</strong>.</p>
          ${
            preserveLatestPmlProgress
              ? `<p class="text-emerald-700 dark:text-emerald-400"><strong>${res.preservedPmlCount}</strong> konfirmasi pemeriksaan PML terbaru tetap dipertahankan agar pekerjaan petugas tidak hilang.</p>`
              : `<p>Seluruh status &amp; catatan telah dikembalikan utuh sesuai cadangan v${res.restoredFromVersion}.</p>`
          }
          <p class="opacity-75">Cadangan pengaman kondisi sebelum pemulihan juga otomatis disimpan dalam riwayat versi.</p>
        </div>`,
      });
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Memulihkan Versi Data',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan saat memulihkan snapshot.',
      });
    } finally {
      setRestoringSnapshotId(null);
      setRestoreProgressPct(0);
    }
  };

  const clearPreviews = () => {
    setSelectedFiles([]);
    setAnomalyPreview(null);
    setAllocPreview(null);
    setGuidePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const runFileParse = async (
    files: File[],
    delimPref: CsvDelimiterPreference = csvDelimiterPref
  ) => {
    if (!selectedQuarter) {
      await veritySwal({
        icon: 'warning',
        title: 'Belum Ada Triwulan Aktif',
        text: 'Buat dan pilih periode triwulan terlebih dahulu pada bagian Kelola Triwulan.',
      });
      return;
    }
    if (files.length === 0) return;

    try {
      setSelectedFiles(files);
      if (uploadKind === 'anomalies') {
        const res = await parseAnomalyFiles(files, allocations, effectiveGuides, delimPref);
        setAnomalyPreview(res);
      } else if (uploadKind === 'allocations') {
        const res = await parseAllocationFile(files[0], delimPref);
        setAllocPreview(res);
      } else {
        const res = await parseGuideFile(files[0], delimPref);
        setGuidePreview(res);
      }
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Membaca File',
        text:
          err instanceof Error
            ? err.message
            : 'Pastikan format file adalah .xlsx atau .csv yang valid.',
      });
    }
  };

  const handleSelectFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    await runFileParse(files, csvDelimiterPref);
  };

  const handleChangeCsvDelimiterPref = async (next: CsvDelimiterPreference) => {
    setCsvDelimiterPref(next);
    if (
      selectedFiles.length > 0 &&
      selectedFiles.some((f) => /\.csv$/i.test(f.name) || f.type === 'text/csv')
    ) {
      await runFileParse(selectedFiles, next);
    }
  };

  const handleDownloadTemplateCsv = async (kind: UploadKind) => {
    const chosen = await promptCsvDelimiter('Pilih Pemisah Kolom Template CSV');
    if (!chosen) return;
    downloadUploadTemplate(kind, 'csv', chosen);
    void showToast(
      'success',
      `Template .csv (${chosen === ';' ? 'Titik Koma' : 'Koma'}, Format Text) berhasil diunduh.`
    );
  };

  const activePreview =
    uploadKind === 'anomalies'
      ? anomalyPreview
      : uploadKind === 'allocations'
      ? allocPreview
      : guidePreview;

  // Cross-check re-uploaded anomaly pull against existing Es Serut-I records (especially "Dibiarkan") via #KODE regex
  // + detect "Dibiarkan" records that disappeared from the latest Web SERUTI pull (indicated as already fixed / Diperbaiki)
  const reuploadVerificationSummary = useMemo(() => {
    if (!anomalyPreview) return null;
    const toLoose = (nks: string, noRuta: string, code: string) =>
      `${String(nks || '').replace(/[^a-zA-Z0-9]/g, '').replace(/^0+(?=\d)/, '').toLowerCase()}|${String(noRuta || '').trim().replace(/^0+(?=\d)/, '').toLowerCase()}|${String(code || '').trim().toUpperCase()}`;

    const existingByKey = new Map(
      anomalies.map((a) => [a.recordKey.toLowerCase(), a])
    );
    const existingByLoose = new Map<string, AnomalyRecord[]>();
    for (const a of anomalies) {
      const lk = toLoose(a.nks, a.noRuta, a.anomalyCode);
      const arr = existingByLoose.get(lk) || [];
      arr.push(a);
      existingByLoose.set(lk, arr);
    }

    const uploadedCodesSet = new Set<string>();
    const matchedIds = new Set<string>();
    const dibiarkanMatchedIds = new Set<string>();
    const dibiarkanFormatWrongIds = new Set<string>();
    const dibiarkanEmptyIds = new Set<string>();

    for (const row of anomalyPreview.validRows) {
      const codeNorm = String(row.anomalyCode || '').trim().toUpperCase();
      if (codeNorm) uploadedCodesSet.add(codeNorm);

      const direct = existingByKey.get(row.recordKey.toLowerCase());
      const targets = direct
        ? [direct]
        : existingByLoose.get(toLoose(row.nks, row.noRuta, row.anomalyCode)) || [];

      for (const existing of targets) {
        matchedIds.add(existing.id);
        if (existing.status === 'dibiarkan') {
          if (row.webNoteMatchStatus === 'matched') {
            dibiarkanMatchedIds.add(existing.id);
          } else if (row.webNoteMatchStatus === 'missing_tag') {
            dibiarkanFormatWrongIds.add(existing.id);
          } else {
            dibiarkanEmptyIds.add(existing.id);
          }
        }
      }
    }

    const missingDibiarkanCandidates = anomalies
      .filter((a) => a.status === 'dibiarkan' && !matchedIds.has(a.id))
      .map((record) => ({
        record,
        inUploadedCodeScope: uploadedCodesSet.has(
          String(record.anomalyCode || '').trim().toUpperCase()
        ),
      }))
      .sort((a, b) => {
        if (a.inUploadedCodeScope !== b.inUploadedCodeScope) {
          return a.inUploadedCodeScope ? -1 : 1;
        }
        return `${a.record.nks}-${a.record.noRuta}-${a.record.anomalyCode}`.localeCompare(
          `${b.record.nks}-${b.record.noRuta}-${b.record.anomalyCode}`
        );
      });

    const missingDibiarkanInScopeCount = missingDibiarkanCandidates.filter(
      (c) => c.inUploadedCodeScope
    ).length;

    const totalMatched = anomalyPreview.webNoteMatchedCount ?? 0;
    const totalMissingTag = anomalyPreview.webNoteMissingTagCount ?? 0;
    const totalEmpty = anomalyPreview.webNoteEmptyCount ?? 0;
    const dibiarkanMatched = dibiarkanMatchedIds.size;
    const dibiarkanFormatWrong = dibiarkanFormatWrongIds.size;
    const dibiarkanEmptyWeb = dibiarkanEmptyIds.size;
    const dibiarkanUnmatched = dibiarkanFormatWrong + dibiarkanEmptyWeb;
    const dibiarkanInUpload = dibiarkanMatched + dibiarkanUnmatched;

    return {
      matchedExistingCount: matchedIds.size,
      totalMatched,
      totalUnmatched: totalMissingTag + totalEmpty,
      totalMissingTag,
      totalEmpty,
      dibiarkanInUpload,
      dibiarkanMatched,
      dibiarkanFormatWrong,
      dibiarkanEmptyWeb,
      dibiarkanUnmatched,
      uploadedCodes: Array.from(uploadedCodesSet).sort(),
      missingDibiarkanCandidates,
      missingDibiarkanInScopeCount,
    };
  }, [anomalyPreview, anomalies]);

  // Smart default pre-selection for auto-correcting disappeared "Dibiarkan" records:
  // - Multi-code file (e.g. full SQL pull Q1-Q21): pre-select all disappeared "Dibiarkan" records (even if a code dropped to 0 rows).
  // - Single-code file (e.g. only Q16.xlsx): pre-select ONLY disappeared "Dibiarkan" records matching that uploaded code.
  useEffect(() => {
    if (!reuploadVerificationSummary) {
      setSelectedAutoCorrectIds([]);
      return;
    }
    const candidates = reuploadVerificationSummary.missingDibiarkanCandidates;
    if (candidates.length === 0) {
      setSelectedAutoCorrectIds([]);
      return;
    }
    const isMultiCodePull = reuploadVerificationSummary.uploadedCodes.length >= 2;
    const defaultIds = candidates
      .filter((c) => isMultiCodePull || c.inUploadedCodeScope)
      .map((c) => c.record.id);
    setSelectedAutoCorrectIds(defaultIds);
    setShowAutoCorrectList(true);
  }, [reuploadVerificationSummary]);

  const toggleAutoCorrectId = (id: string) => {
    setSelectedAutoCorrectIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCommitUpload = async () => {
    if (!selectedQuarter || !activePreview) return;
    if (activePreview.validRows.length === 0) {
      await veritySwal({
        icon: 'warning',
        title: 'Tidak Ada Baris Valid',
        text: 'Perbaiki error kolom yang ditandai pada pratinjau atau gunakan template resmi.',
      });
      return;
    }

    const effectiveBatchMode: 'merge' | 'replace' =
      uploadMode === 'replace' ? 'replace' : 'merge';

    const effectiveAutoCorrectIds =
      uploadKind === 'anomalies' && uploadMode !== 'replace'
        ? selectedAutoCorrectIds
        : [];

    const kindLabel =
      uploadKind === 'anomalies'
        ? uploadMode === 'notes_only'
          ? 'Sync Blok Catatan Web SERUTI Saja'
          : 'Tarikan Anomali Terbaru'
        : uploadKind === 'allocations'
        ? 'Alokasi Petugas'
        : 'Keterangan & Instruksi Perbaikan Anomali';

    const modeDesc =
      uploadKind === 'anomalies' && uploadMode === 'notes_only'
        ? 'HANYA PERBARUI BLOK CATATAN WEB SERUTI (memperbarui kolom catatan Web SERUTI untuk crosscheck #KODE tanpa mengubah catatan PML atau alokasi)'
        : uploadMode === 'replace'
        ? 'TIMPA (menghapus seluruh data lama di triwulan ini lalu menggantinya)'
        : 'GABUNG / MERGE (menambah baris baru & memperbarui data yang ada tanpa menghapus konfirmasi petugas)';

    const confirm = await veritySwal({
      icon: uploadMode === 'replace' ? 'warning' : 'question',
      title:
        uploadKind === 'anomalies' && uploadMode === 'notes_only'
          ? 'Perbarui Blok Catatan Web SERUTI Saja?'
          : `Unggah ${kindLabel}?`,
      html: `<div class="text-left text-xs leading-relaxed space-y-2">
        <p><strong>Periode:</strong> ${escapeHtml(selectedQuarter.label)}</p>
        <p><strong>Baris valid:</strong> ${activePreview.validRows.length} baris (${activePreview.invalidRows.length} baris dilewati)${
          uploadKind === 'anomalies' && uploadMode === 'notes_only' && reuploadVerificationSummary
            ? ` · <strong>${reuploadVerificationSummary.matchedExistingCount}</strong> anomali eksisting cocok untuk diperbarui catatannya`
            : ''
        }</p>
        <p><strong>Mode:</strong> ${escapeHtml(modeDesc)}</p>
        ${
          effectiveAutoCorrectIds.length > 0
            ? `<div class="rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 p-2.5 text-sky-900 dark:text-sky-200">
                <strong>Auto-Koreksi Status Salah Pilih:</strong> <strong>${effectiveAutoCorrectIds.length}</strong> ruta berstatus <strong>Dibiarkan</strong> yang sudah tidak muncul di tarikan terbaru akan dikoreksi otomatis menjadi <strong>Diperbaiki</strong>.
              </div>`
            : ''
        }
        <p class="opacity-75">Setelah selesai, versi data naik ke <strong>v${selectedQuarter.dataVersion + 1}</strong> dan seluruh perangkat petugas akan diminta memuat ulang data agar tetap sinkron.</p>
      </div>`,
      showCancelButton: true,
      confirmButtonText:
        uploadKind === 'anomalies' && uploadMode === 'notes_only'
          ? effectiveAutoCorrectIds.length > 0
            ? `Ya, Sync & Koreksi ${effectiveAutoCorrectIds.length} Status`
            : 'Ya, Sync Blok Catatan Saja'
          : 'Ya, Simpan ke Cloud',
      cancelButtonText: 'Batal',
    });

    if (!confirm.isConfirmed) return;

    setCommitting(true);
    setProgressPct(5);
    try {
      if (uploadKind === 'anomalies' && anomalyPreview) {
        const res = await uploadAnomaliesBatch({
          quarter: selectedQuarter,
          rows: anomalyPreview.validRows,
          mode: uploadMode,
          existingAnomalies: anomalies,
          actorName,
          autoCorrectDibiarkanIds: effectiveAutoCorrectIds,
          onProgress: setProgressPct,
        });
        clearPreviews();
        await onRefreshAll(selectedQuarter.id);
        if (uploadMode === 'notes_only') {
          await veritySwal({
            icon: 'success',
            title: 'Blok Catatan Web SERUTI Berhasil Disinkronkan',
            html: `<div class="text-left text-xs leading-relaxed space-y-2">
              <p><strong>${res.updated}</strong> anomali eksisting berhasil diperbarui kolom <strong>Blok Catatan Web SERUTI</strong>-nya${
                res.unmatchedCount > 0
                  ? `. ${res.unmatchedCount} baris tidak ditemukan pada data eksisting sehingga dilewati.`
                  : '.'
              }</p>
              ${
                res.autoCorrectedToDiperbaikiCount > 0
                  ? `<div class="rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 p-2.5 text-sky-900 dark:text-sky-200">
                      <p class="font-semibold">Auto-Koreksi Salah Pilih Status:</p>
                      <p>• <strong>${res.autoCorrectedToDiperbaikiCount}</strong> ruta berstatus <strong>Dibiarkan</strong> yang sudah tidak ada di tarikan terbaru otomatis diubah menjadi <strong>Diperbaiki ✓</strong></p>
                    </div>`
                  : ''
              }
              <div class="rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 space-y-1">
                <p class="font-semibold">Hasil Crosscheck Status Dibiarkan (Tersisa):</p>
                <p class="text-emerald-700 dark:text-emerald-400">• <strong>${res.dibiarkanMatchedCount}</strong> Dibiarkan · Catatan Sesuai (#KODE ditemukan ✓)</p>
                <p class="text-rose-600 dark:text-rose-400">• <strong>${res.dibiarkanMismatchCount}</strong> Dibiarkan · Format Catatan Tidak Sesuai / Belum Ada di Web SERUTI</p>
              </div>
              <p class="opacity-75">Anda dapat langsung memfilter baris yang belum sesuai di tab <strong>Pemeriksaan Anomali</strong>.</p>
            </div>`,
          });
        } else {
          await veritySwal({
            icon: 'success',
            title: 'Tarikan Anomali Berhasil Diunggah',
            html: `<div class="text-left text-xs leading-relaxed space-y-2">
              <p><strong>${res.inserted}</strong> baris baru ditambahkan dan <strong>${res.updated}</strong> baris diperbarui pada ${escapeHtml(selectedQuarter.label)}. Versi data naik ke <strong>v${selectedQuarter.dataVersion + 1}</strong>.</p>
              ${
                res.autoCorrectedToDiperbaikiCount > 0
                  ? `<div class="rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 p-2.5 text-sky-900 dark:text-sky-200">
                      • <strong>${res.autoCorrectedToDiperbaikiCount}</strong> ruta berstatus <strong>Dibiarkan</strong> yang sudah hilang dari tarikan terbaru otomatis dikoreksi menjadi <strong>Diperbaiki ✓</strong>
                    </div>`
                  : ''
              }
            </div>`,
          });
        }
      } else if (uploadKind === 'allocations' && allocPreview) {
        const res = await uploadAllocationsBatch({
          quarter: selectedQuarter,
          rows: allocPreview.validRows,
          mode: effectiveBatchMode,
          syncAnomalies: syncAllocToAnomalies,
          existingAllocations: allocations,
          existingAnomalies: anomalies,
          actorName,
          onProgress: setProgressPct,
        });
        clearPreviews();
        await onRefreshAll(selectedQuarter.id);
        await veritySwal({
          icon: 'success',
          title: 'Alokasi Petugas Berhasil Diunggah',
          text: `${res.savedCount} NKS tersimpan${
            res.syncedAnomaliesCount > 0
              ? ` dan ${res.syncedAnomaliesCount} anomali ikut disinkronkan nama PML/PCL-nya`
              : ''
          }.`,
        });
      } else if (uploadKind === 'guides' && guidePreview) {
        const res = await uploadGuidesBatch({
          quarter: selectedQuarter,
          rows: guidePreview.validRows,
          mode: effectiveBatchMode,
          existingGuides: guides,
          actorName,
          onProgress: setProgressPct,
        });
        clearPreviews();
        await onRefreshAll(selectedQuarter.id);
        await veritySwal({
          icon: 'success',
          title: 'Keterangan & Instruksi Anomali Tersimpan',
          text: `${res.savedCount} kode panduan berhasil diunggah dan otomatis tampil di popup pemeriksaan PML.`,
        });
      }
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Mengunggah Data',
        text:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat menulis batch ke Supabase.',
      });
    } finally {
      setCommitting(false);
      setProgressPct(0);
    }
  };

  const handleCreateQuarter = async () => {
    const qOrder: Record<QuarterCode, number> = { I: 1, II: 2, III: 3, IV: 4 };
    const candidateId = `${newYear}-Q${qOrder[newQuarterCode]}`;
    const existingQuarter = quarters.find((q) => q.id === candidateId);
    if (existingQuarter) {
      await veritySwal({
        icon: 'info',
        title: existingQuarter.deletedAt
          ? 'Periode Berada di Backup Terhapus'
          : 'Periode Sudah Ada',
        text: existingQuarter.deletedAt
          ? `${formatQuarterDisplayLabel(existingQuarter.label)} saat ini berada di daftar Backup Terhapus (${QUARTER_BACKUP_RETENTION_DAYS} hari). Klik tombol Pulihkan di bagian Backup Terhapus atau hapus permanen terlebih dahulu.`
          : `Periode Seruti Triwulan ${newQuarterCode} ${newYear} sudah terdaftar.`,
      });
      return;
    }

    setQuarterBusy(true);
    try {
      const created = await createQuarterPeriod(
        newYear,
        newQuarterCode,
        makeActiveOnCreate,
        quarters,
        actorName
      );
      await onRefreshAll(created.id);
      void showToast(
        'success',
        `${formatQuarterDisplayLabel(created.label)} berhasil dibuat.`
      );
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Membuat Triwulan',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    } finally {
      setQuarterBusy(false);
    }
  };

  const handleActivateQuarter = async (q: QuarterPeriod) => {
    const displayLabel = formatQuarterDisplayLabel(q.label);
    setQuarterBusy(true);
    try {
      await activateQuarterPeriod(q, quarters, actorName);
      await onRefreshAll(q.id);
      void showToast('success', `${displayLabel} ditetapkan sebagai kegiatan aktif.`);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Mengaktifkan Periode',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    } finally {
      setQuarterBusy(false);
    }
  };

  const handleToggleLock = async (q: QuarterPeriod) => {
    const displayLabel = formatQuarterDisplayLabel(q.label);
    const confirm = await veritySwal({
      icon: 'question',
      title: q.isLocked ? `Buka Kunci ${displayLabel}?` : `Kunci Input ${displayLabel}?`,
      text: q.isLocked
        ? 'PML akan dapat kembali menyimpan perubahan konfirmasi pada periode ini.'
        : 'PML hanya akan memiliki akses baca pada periode ini sampai Anda membukanya kembali.',
      showCancelButton: true,
      confirmButtonText: q.isLocked ? 'Ya, Buka Kunci' : 'Ya, Kunci Periode',
      cancelButtonText: 'Batal',
    });
    if (!confirm.isConfirmed) return;

    setQuarterBusy(true);
    try {
      await toggleQuarterLock(q, actorName);
      await onRefreshAll(q.id);
      void showToast(
        'success',
        q.isLocked ? 'Periode dibuka kembali.' : 'Periode berhasil dikunci.'
      );
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Mengubah Status Kunci',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    } finally {
      setQuarterBusy(false);
    }
  };

  const handleToggleHideQuarter = async (q: QuarterPeriod) => {
    const displayLabel = formatQuarterDisplayLabel(q.label);
    if (q.isActive && !q.isHidden) {
      await veritySwal({
        icon: 'warning',
        title: 'Triwulan Aktif Tidak Boleh Disembunyikan',
        text: `${displayLabel} sedang berstatus Aktif. Pindahkan status Aktif ke triwulan lain terlebih dahulu sebelum menyembunyikan periode ini dari dropdown.`,
      });
      return;
    }

    const nextHidden = !q.isHidden;
    setQuarterBusy(true);
    try {
      await toggleQuarterHidden(q, nextHidden, actorName);
      await onRefreshAll(
        nextHidden && selectedQuarter?.id === q.id ? undefined : selectedQuarter?.id
      );
      void showToast(
        'success',
        nextHidden
          ? `${displayLabel} disembunyikan dari dropdown.`
          : `${displayLabel} ditampilkan kembali di dropdown.`
      );
    } catch (err) {
      if (err instanceof QuarterLifecycleColumnsMissingError) {
        setQuarterMigrationNeeded(true);
        await veritySwal({
          icon: 'warning',
          title: 'Migrasi Database Diperlukan',
          text: err.message,
        });
      } else {
        await veritySwal({
          icon: 'error',
          title: 'Gagal Mengubah Visibilitas Periode',
          text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
        });
      }
    } finally {
      setQuarterBusy(false);
    }
  };

  const handleRequestDeleteQuarter = async (q: QuarterPeriod) => {
    const displayLabel = formatQuarterDisplayLabel(q.label);
    if (q.isActive) {
      await veritySwal({
        icon: 'warning',
        title: 'Triwulan Aktif Tidak Boleh Dihapus',
        text: `${displayLabel} sedang berstatus Aktif. Pindahkan status Aktif ke triwulan lain terlebih dahulu sebelum menghapus periode ini.`,
      });
      return;
    }
    setDeleteTarget({ quarter: q, mode: 'soft' });
  };

  const handleConfirmDeleteQuarter = async (
    q: QuarterPeriod,
    mode: QuarterDeleteMode
  ) => {
    const displayLabel = formatQuarterDisplayLabel(q.label);
    setQuarterBusy(true);
    try {
      if (mode === 'soft') {
        await softDeleteQuarterPeriod(q, actorName);
        setDeleteTarget(null);
        await onRefreshAll(
          selectedQuarter?.id === q.id ? undefined : selectedQuarter?.id
        );
        void showToast(
          'success',
          `${displayLabel} dipindahkan ke Backup Terhapus (${QUARTER_BACKUP_RETENTION_DAYS} hari).`
        );
      } else {
        await permanentlyDeleteQuarterPeriod(q);
        setDeleteTarget(null);
        await onRefreshAll(
          selectedQuarter?.id === q.id ? undefined : selectedQuarter?.id
        );
        void showToast('success', `${displayLabel} dihapus secara permanen.`);
      }
    } catch (err) {
      if (err instanceof QuarterLifecycleColumnsMissingError) {
        setDeleteTarget(null);
        setQuarterMigrationNeeded(true);
        await veritySwal({
          icon: 'warning',
          title: 'Migrasi Database Diperlukan',
          text: err.message,
        });
      } else {
        await veritySwal({
          icon: 'error',
          title:
            mode === 'permanent'
              ? 'Gagal Menghapus Permanen Periode'
              : 'Gagal Menghapus Periode',
          text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
        });
      }
    } finally {
      setQuarterBusy(false);
    }
  };

  const handleRestoreQuarter = async (q: QuarterPeriod) => {
    const displayLabel = formatQuarterDisplayLabel(q.label);
    const confirm = await veritySwal({
      icon: 'question',
      title: `Pulihkan ${displayLabel}?`,
      text: 'Seluruh data anomali, alokasi petugas, dan kamus panduan pada periode ini akan kembali aktif di daftar triwulan.',
      showCancelButton: true,
      confirmButtonText: 'Ya, Pulihkan Periode',
      cancelButtonText: 'Batal',
    });
    if (!confirm.isConfirmed) return;

    setQuarterBusy(true);
    try {
      await restoreDeletedQuarterPeriod(q, actorName);
      await onRefreshAll(selectedQuarter?.id);
      void showToast('success', `${displayLabel} berhasil dipulihkan dari backup.`);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Memulihkan Periode',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    } finally {
      setQuarterBusy(false);
    }
  };

  const handleCopyQuarterMigration = async () => {
    try {
      await navigator.clipboard.writeText(QUARTERS_LIFECYCLE_MIGRATION_SQL);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = QUARTERS_LIFECYCLE_MIGRATION_SQL;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedQuarterMigration(true);
    void showToast('success', 'SQL migrasi triwulan disalin ke clipboard.');
    window.setTimeout(() => setCopiedQuarterMigration(false), 2200);
  };

  const handleAddAllowedEmail = async () => {
    setAddingEmail(true);
    try {
      await upsertAllowedEmail({
        email: newEmailInput,
        role: newRoleInput,
        officerName: newRoleInput === 'pml' ? newOfficerInput : '',
        actorUid: userProfile.uid,
      });
      setNewEmailInput('');
      setNewOfficerInput('');
      await loadAllowedEmails();
      void showToast('success', 'Email Google berhasil didaftarkan ke Es Serut-I.');
    } catch (err) {
      await veritySwal({
        icon: 'warning',
        title: 'Tidak Dapat Mendaftarkan Email',
        text: err instanceof Error ? err.message : 'Periksa kembali email dan nama PML.',
      });
    } finally {
      setAddingEmail(false);
    }
  };

  const handleSaveAllowedEmailRow = async (entry: AllowedEmailEntry) => {
    const draft = emailDrafts[entry.id];
    if (!draft) return;
    try {
      await upsertAllowedEmail({
        email: entry.email,
        role: draft.role,
        officerName: draft.role === 'pml' ? draft.officerName : '',
        actorUid: userProfile.uid,
        existingEntry: entry,
      });
      await loadAllowedEmails();
      void showToast('success', `Akses ${entry.email} diperbarui.`);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Memperbarui Akses',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    }
  };

  const handleDeleteAllowedEmail = async (entry: AllowedEmailEntry) => {
    const confirm = await veritySwal({
      icon: 'warning',
      title: `Cabut Akses ${entry.email}?`,
      text: 'Email ini tidak lagi dapat masuk ke Es Serut-I sampai Anda mendaftarkannya kembali.',
      showCancelButton: true,
      confirmButtonText: 'Ya, Cabut Akses',
      cancelButtonText: 'Batal',
    });
    if (!confirm.isConfirmed) return;

    try {
      await deleteAllowedEmail(entry.id);
      await loadAllowedEmails();
      void showToast('success', `Akses ${entry.email} dicabut.`);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Menghapus Email',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    }
  };

  const handleSelectBulkEmailFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const res = await parseAllowedEmailFile(file, csvDelimiterPref);
      setBulkEmailPreview(res);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Membaca File Email',
        text: err instanceof Error ? err.message : 'Format file tidak valid.',
      });
    }
  };

  const handleCommitBulkEmails = async () => {
    if (!bulkEmailPreview || bulkEmailPreview.validRows.length === 0) return;
    setImportingEmails(true);
    try {
      const res = await uploadAllowedEmailsBatch({
        rows: bulkEmailPreview.validRows,
        existingEntries: allowedEmails,
        actorUid: userProfile.uid,
      });
      setBulkEmailPreview(null);
      if (emailFileInputRef.current) emailFileInputRef.current.value = '';
      await loadAllowedEmails();
      void showToast('success', `${res.savedCount} email akses berhasil didaftarkan.`);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Mengimpor Daftar Email',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    } finally {
      setImportingEmails(false);
    }
  };

  const filteredEffectiveGuides = useMemo(() => {
    const q = guideSearch.trim().toLowerCase();
    if (!q) return effectiveGuides;
    return effectiveGuides.filter((g) => {
      const parsed = parseGuideExplanation(g.anomalyExplanation);
      const hay = `${g.anomalyCode} ${g.anomalyCategory} ${parsed.validationRule} ${parsed.explanation} ${g.repairInstruction}`.toLowerCase();
      return hay.includes(q);
    });
  }, [effectiveGuides, guideSearch]);

  const openCreateGuideForm = () => {
    setEditingGuideCode(null);
    setGuideCodeInput('');
    setGuideCategoryInput('');
    setGuideRuleInput('');
    setGuideExplanationInput('');
    setGuideInstructionInput('');
    setGuideFormOpen(true);
    setTimeout(() => guideFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 40);
  };

  const openEditGuideForm = (guide: AnomalyGuide) => {
    const parsed = parseGuideExplanation(guide.anomalyExplanation);
    setEditingGuideCode(guide.anomalyCode);
    setGuideCodeInput(guide.anomalyCode);
    setGuideCategoryInput(guide.anomalyCategory || '');
    setGuideRuleInput(parsed.validationRule || '');
    setGuideExplanationInput(parsed.explanation || '');
    setGuideInstructionInput(guide.repairInstruction || '');
    setGuideFormOpen(true);
    setTimeout(() => guideFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 40);
  };

  const handleSaveGuideForm = async () => {
    if (!selectedQuarter) {
      await veritySwal({
        icon: 'warning',
        title: 'Belum Ada Triwulan Aktif',
        text: 'Pilih atau buat periode triwulan terlebih dahulu sebelum menyimpan kamus anomali.',
      });
      return;
    }

    setGuideSaving(true);
    try {
      await upsertAnomalyGuide({
        quarter: selectedQuarter,
        anomalyCode: guideCodeInput,
        anomalyCategory: guideCategoryInput,
        validationRule: guideRuleInput,
        explanation: guideExplanationInput,
        repairInstruction: guideInstructionInput,
        existingGuides: guides,
        actorName,
      });
      setGuideFormOpen(false);
      setEditingGuideCode(null);
      await onRefreshAll(selectedQuarter.id);
      void showToast(
        'success',
        `Kamus anomali ${guideCodeInput.trim().toUpperCase()} berhasil disimpan ke database.`
      );
    } catch (err) {
      await veritySwal({
        icon: 'warning',
        title: 'Gagal Menyimpan Kamus Anomali',
        text: err instanceof Error ? err.message : 'Periksa kembali isian formulir.',
      });
    } finally {
      setGuideSaving(false);
    }
  };

  const handleDeleteGuideItem = async (guide: AnomalyGuide) => {
    if (!selectedQuarter) return;
    const confirm = await veritySwal({
      icon: 'warning',
      title: `Hapus Kamus ${guide.anomalyCode}?`,
      text: `Hapus entri ${guide.anomalyCode} dari database ${selectedQuarter.label}? (Untuk kode bawaan Q1–Q21, entri akan kembali ke versi standar SERUTI 2026.)`,
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal',
    });
    if (!confirm.isConfirmed) return;

    try {
      await deleteAnomalyGuide({
        quarter: selectedQuarter,
        guide,
        existingGuides: guides,
        actorName,
      });
      await onRefreshAll(selectedQuarter.id);
      void showToast('success', `Kamus ${guide.anomalyCode} dihapus dari database triwulan.`);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Menghapus Kamus',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    }
  };

  const handleSeedOfficialGuides = async () => {
    if (!selectedQuarter) {
      await veritySwal({
        icon: 'warning',
        title: 'Belum Ada Triwulan Aktif',
        text: 'Buat dan pilih periode triwulan terlebih dahulu.',
      });
      return;
    }
    const confirm = await veritySwal({
      icon: 'question',
      title: 'Simpan Kamus Resmi Q1–Q21 ke Database?',
      html: `<div class="text-left text-xs leading-relaxed space-y-2">
        <p>Aksi ini akan menyimpan seluruh <strong>21 kamus resmi SERUTI 2026 (Q1–Q21)</strong> beserta logika validasi dan referensi Kuesioner VSERUTI26.INTI ke database Cloud untuk <strong>${escapeHtml(selectedQuarter.label)}</strong>.</p>
        <p class="opacity-75">Kode kustom tambahan Anda (mis. Q22) tetap aman karena menggunakan mode <strong>Gabung / Merge</strong>.</p>
      </div>`,
      showCancelButton: true,
      confirmButtonText: 'Ya, Simpan Q1–Q21 ke Cloud',
      cancelButtonText: 'Batal',
    });
    if (!confirm.isConfirmed) return;

    setSeedingGuides(true);
    try {
      const res = await seedOfficialGuidesToQuarter({
        quarter: selectedQuarter,
        existingGuides: guides,
        mode: 'merge',
        actorName,
      });
      await onRefreshAll(selectedQuarter.id);
      void showToast(
        'success',
        `${res.savedCount} kamus resmi SERUTI 2026 (Q1–Q21) berhasil disimpan ke Cloud.`
      );
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Menyimpan Kamus Resmi',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    } finally {
      setSeedingGuides(false);
    }
  };

  // --- Kelola Alokasi Petugas (CRUD) ---
  const filteredAllocations = useMemo(() => {
    const q = allocSearch.trim().toLowerCase();
    if (!q) return allocations;
    return allocations.filter((a) => {
      const hay = `${a.nks} ${a.kodeWilayah} ${a.kecamatan} ${a.desa} ${a.pmlName} ${a.pplName} ${a.pplCode} ${a.pmlCode}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allocations, allocSearch]);

  const openCreateAllocationForm = () => {
    setEditingAllocId(null);
    setAllocNksInput('');
    setAllocKodeWilInput('');
    setAllocKecInput('');
    setAllocDesaInput('');
    setAllocPmlInput('');
    setAllocPclInput('');
    setAllocSlsInput('');
    setAllocKlasInput('');
    setAllocSyncAnomalies(true);
    setAllocFormOpen(true);
    setTimeout(() => allocFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 40);
  };

  const openEditAllocationForm = (alloc: OfficerAllocation) => {
    setEditingAllocId(alloc.id);
    setAllocNksInput(alloc.nks || '');
    setAllocKodeWilInput(alloc.kodeWilayah || '');
    setAllocKecInput(alloc.kecamatan || '');
    setAllocDesaInput(alloc.desa || '');
    setAllocPmlInput(alloc.pmlName || '');
    setAllocPclInput(alloc.pplName || '');
    setAllocSlsInput(alloc.pplCode || '');
    setAllocKlasInput(alloc.pmlCode || '');
    setAllocSyncAnomalies(true);
    setAllocFormOpen(true);
    setTimeout(() => allocFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 40);
  };

  const handleSaveAllocationForm = async () => {
    if (!selectedQuarter) {
      await veritySwal({
        icon: 'warning',
        title: 'Belum Ada Triwulan Aktif',
        text: 'Pilih atau buat periode triwulan terlebih dahulu sebelum menyimpan alokasi.',
      });
      return;
    }

    setAllocSaving(true);
    try {
      const res = await upsertSingleAllocation({
        quarter: selectedQuarter,
        existingAllocationId: editingAllocId,
        nks: allocNksInput,
        kodeWilayah: allocKodeWilInput,
        kecamatan: allocKecInput,
        desa: allocDesaInput,
        pmlName: allocPmlInput,
        pplName: allocPclInput,
        pplCode: allocSlsInput,
        pmlCode: allocKlasInput,
        syncAnomalies: allocSyncAnomalies,
        existingAllocations: allocations,
        existingAnomalies: anomalies,
        actorName,
      });
      setAllocFormOpen(false);
      setEditingAllocId(null);
      await onRefreshAll(selectedQuarter.id);
      void showToast(
        'success',
        `Alokasi NKS ${allocNksInput.trim()} tersimpan${
          res.syncedAnomaliesCount > 0
            ? ` (${res.syncedAnomaliesCount} anomali ikut disinkronkan)`
            : ''
        }.`
      );
    } catch (err) {
      await veritySwal({
        icon: 'warning',
        title: 'Gagal Menyimpan Alokasi Petugas',
        text: err instanceof Error ? err.message : 'Periksa kembali isian formulir.',
      });
    } finally {
      setAllocSaving(false);
    }
  };

  const handleDeleteAllocationItem = async (alloc: OfficerAllocation) => {
    if (!selectedQuarter) return;
    const confirm = await veritySwal({
      icon: 'warning',
      title: `Hapus Alokasi NKS ${alloc.nks}?`,
      text: `Data alokasi untuk NKS ${alloc.nks} (${alloc.pmlName} / ${alloc.pplName}) akan dihapus dari ${selectedQuarter.label}. Data anomali yang sudah ada tidak terhapus.`,
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus Alokasi',
      cancelButtonText: 'Batal',
    });
    if (!confirm.isConfirmed) return;

    try {
      await deleteSingleAllocation({
        quarter: selectedQuarter,
        allocation: alloc,
        existingAllocations: allocations,
        actorName,
      });
      if (editingAllocId === alloc.id) {
        setAllocFormOpen(false);
        setEditingAllocId(null);
      }
      await onRefreshAll(selectedQuarter.id);
      void showToast('success', `Alokasi NKS ${alloc.nks} berhasil dihapus.`);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Menghapus Alokasi',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Administrasi Data, Alokasi, Kamus & Email
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Target aktif:{' '}
            <strong className="text-[#0284C7] dark:text-sky-400">
              {selectedQuarter
                ? formatQuarterDisplayLabel(selectedQuarter.label)
                : 'Belum dipilih'}
            </strong>
            {selectedQuarter ? ` · v${selectedQuarter.dataVersion}` : ''}
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 self-start">
          {(
            [
              ['upload', 'Upload & Template', Upload],
              ['allocations', `Alokasi Petugas (${allocations.length})`, MapPin],
              ['guides', `Kamus Anomali (${effectiveGuides.length})`, BookOpen],
              ['sql_scripts', 'Skrip SQL', Code2],
              ['quarters', 'Kelola Triwulan I–IV', Calendar],
              ['users', 'Registrasi Email & Peran', Users],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                section === key
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION 1: 3-DATASET UPLOAD CENTER (Text-Formatted Templates + Schema-Agnostic Multi-File Upload) */}
      {section === 'upload' && (
        <div className="space-y-5">
          {!selectedQuarter ? (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  Buat Periode Triwulan Terlebih Dahulu
                </h2>
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  Buka menu &ldquo;Kelola Triwulan I–IV&rdquo; untuk membuat periode aktif sebelum mengunggah data.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSection('quarters')}
                className="px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Buat Triwulan Sekarang
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(
                  [
                    {
                      key: 'anomalies' as const,
                      title: '1. Tarikan Anomali (Bisa Multi-File)',
                      desc: 'Upload sekaligus file Q1–Q21, file khusus Q16 (r301, r306, r307, r456k3), maupun anomali format baru di masa depan.',
                      countLabel: `${anomalies.length} baris`,
                      icon: FileSpreadsheet,
                    },
                    {
                      key: 'allocations' as const,
                      title: '2. Alokasi Petugas (Kunci NKS)',
                      desc: 'Upload daftar alokasi (Kode Kec, Kecamatan, Desa, Nama SLS, NKS, PML, PCL) dengan Primary Key NKS.',
                      countLabel: `${allocations.length} NKS`,
                      icon: Users,
                    },
                    {
                      key: 'guides' as const,
                      title: '3. Keterangan & Instruksi Perbaikan',
                      desc: 'Upload massal kamus kode anomali (Q1–Q21 atau kode baru), atau kelola tambah/edit langsung di tab Kamus Anomali.',
                      countLabel: `${effectiveGuides.length} panduan aktif`,
                      icon: BookOpen,
                    },
                  ]
                ).map((item) => {
                  const Icon = item.icon;
                  const active = uploadKind === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setUploadKind(item.key);
                        if (item.key !== 'anomalies' && uploadMode === 'notes_only') {
                          setUploadMode('merge');
                        }
                        clearPreviews();
                      }}
                      className={`text-left rounded-2xl border p-5 transition-all cursor-pointer space-y-2 ${
                        active
                          ? 'border-[#0284C7] dark:border-sky-500 bg-[#EFF9FF] dark:bg-[#0C1D2E]'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1826] hover:border-sky-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`w-8 h-8 rounded-xl inline-flex items-center justify-center ${
                            active
                              ? 'bg-[#0284C7] text-white'
                              : 'bg-sky-50 dark:bg-slate-800 text-[#0284C7] dark:text-sky-400'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="font-data text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {item.countLabel}
                        </span>
                      </div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {item.title}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {item.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] p-6 space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Langkah 1 · Unduh Template Resmi (Seluruh Kolom Format TEXT @)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Seluruh kolom template diformat sebagai <strong>Text</strong> agar angka 0 di awal (seperti <span className="font-data font-semibold">020</span>, <span className="font-data font-semibold">008</span>, <span className="font-data font-semibold">00153</span>) tidak pernah terpotong oleh Excel.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        downloadUploadTemplate(uploadKind, 'xlsx');
                        void showToast(
                          'success',
                          'Template .xlsx (Format Text @) berhasil diunduh.'
                        );
                      }}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-950/80 text-[#0369A1] dark:text-sky-300 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh Template (.xlsx Text)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadTemplateCsv(uploadKind)}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#08101A] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh Template (.csv , / ;)
                    </button>
                  </div>
                </div>

                {uploadKind === 'anomalies' && (
                  <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-[#EFF9FF] dark:bg-[#0C1D2E] px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                    <Sparkles className="w-4 h-4 text-[#0284C7] dark:text-cyan-400 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong className="text-slate-900 dark:text-white">
                        Verifikasi Otomatis Blok Catatan Web SERUTI (#KODE) & Kolom Dinamis:
                      </strong>{' '}
                      Upload 1 atau beberapa file sekaligus (mendukung <span className="font-data font-semibold">nama_krt</span>, <span className="font-data font-semibold">nurt</span>, <span className="font-data font-semibold">no_urut_art</span>, serta kolom rincian dinamis; kolom tidak terpakai seperti <span className="font-data">nbs</span> otomatis diabaikan). Saat mengunggah ulang tarikan terbaru, sistem otomatis mengecek isi kolom <span className="font-data font-semibold">catatan / blok_catatan</span> menggunakan regex <span className="font-data font-semibold">#KODE</span> (mis. <span className="font-data font-semibold">#Q12</span>) untuk memverifikasi kesesuaian antara Es Serut-I dan Web SERUTI.
                    </p>
                  </div>
                )}

                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Langkah 2 · Pilih Mode & Unggah File ({selectedQuarter.label})
                    </h3>
                    <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 self-start">
                      <button
                        type="button"
                        onClick={() => setUploadMode('merge')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          uploadMode === 'merge'
                            ? 'bg-[#0284C7] text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Gabung / Merge (Aman)
                      </button>
                      {uploadKind === 'anomalies' && (
                        <button
                          type="button"
                          onClick={() => setUploadMode('notes_only')}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            uploadMode === 'notes_only'
                              ? 'bg-emerald-600 text-white shadow-xs'
                              : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                          }`}
                        >
                          <BadgeCheck className="w-3.5 h-3.5" />
                          Update Blok Catatan Saja (Crosscheck)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setUploadMode('replace')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          uploadMode === 'replace'
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Timpa Triwulan (Replace)
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {uploadKind === 'allocations' ? (
                      <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={syncAllocToAnomalies}
                          onChange={(e) => setSyncAllocToAnomalies(e.target.checked)}
                          className="rounded border-slate-300 dark:border-slate-600 text-[#0284C7] focus:ring-[#0284C7]"
                        />
                        Otomatis sinkronkan PML/PCL & wilayah pada anomali berdasarkan Primary Key NKS
                      </label>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 text-[11px] font-medium text-[#0369A1] dark:text-sky-300">
                        {uploadKind === 'anomalies'
                          ? 'Primary Key Alokasi: Kolom NKS (Auto-Join PML/PCL + Deteksi Kolom Dinamis)'
                          : 'Primary Key Panduan: Kolom kode_anomali'}
                      </span>
                    )}

                    <div className="inline-flex items-center gap-1.5 text-xs">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Pemisah CSV Upload:
                      </span>
                      <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800/80">
                        {(
                          [
                            ['auto', 'Auto'],
                            [';', 'Titik Koma (;)'],
                            [',', 'Koma (,)'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => void handleChangeCsvDelimiterPref(val)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                              csvDelimiterPref === val
                                ? 'bg-[#0284C7] text-white shadow-xs'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-dashed border-sky-300 dark:border-slate-700 bg-[#F5FAFD] dark:bg-[#08101A] p-6 text-center space-y-3">
                    <Upload className="w-5 h-5 text-[#0284C7] dark:text-sky-400 mx-auto" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                        {uploadKind === 'anomalies'
                          ? 'Pilih 1 atau beberapa file .xlsx / .csv sekaligus (Q1–Q21 + Q16 + file custom)'
                          : 'Pilih file .xlsx atau .csv untuk validasi & pratinjau'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {uploadKind === 'anomalies' && uploadMode === 'notes_only'
                          ? 'Mode Update Blok Catatan Saja hanya menimpa kolom catatan Web SERUTI pada anomali yang sudah ada untuk crosscheck format #KODE — status Diperbaiki/Dibiarkan, catatan PML, dan alokasi tetap aman.'
                          : uploadMode === 'merge'
                          ? 'Mode Merge mempertahankan status Diperbaiki / Dibiarkan beserta catatan PML.'
                          : 'Mode Replace menghapus data lama jenis ini di triwulan aktif sebelum menulis ulang.'}
                      </p>
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple={uploadKind === 'anomalies'}
                      accept=".xlsx,.xls,.csv"
                      onChange={(e) => void handleSelectFiles(e.target.files)}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        {uploadKind === 'anomalies'
                          ? 'Pilih 1 atau Lebih File Anomali'
                          : 'Pilih File dari Perangkat'}
                      </button>
                    </div>
                  </div>
                </div>

                {activePreview && (
                  <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1.5">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Pratinjau & Validasi · {activePreview.fileName}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-data text-slate-600 dark:text-slate-300">
                            {activePreview.sheetName}
                          </span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 font-data font-semibold text-emerald-700 dark:text-emerald-300">
                            {activePreview.validRows.length} valid
                          </span>
                          {activePreview.invalidRows.length > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 font-data font-semibold text-rose-700 dark:text-rose-300">
                              {activePreview.invalidRows.length} error
                            </span>
                          )}
                          {activePreview.duplicateKeys > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 font-data font-semibold text-amber-700 dark:text-amber-300">
                              {activePreview.duplicateKeys} duplikat
                            </span>
                          )}
                          {uploadKind === 'anomalies' &&
                            typeof activePreview.matchedNksCount === 'number' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 font-data font-semibold text-[#0369A1] dark:text-sky-300">
                                Auto-Join NKS: {activePreview.matchedNksCount} cocok
                                {activePreview.unmatchedNksCount
                                  ? ` · ${activePreview.unmatchedNksCount} belum ada di alokasi`
                                  : ''}
                              </span>
                            )}
                          {uploadKind === 'anomalies' &&
                            activePreview.detectedDynamicColumns &&
                            activePreview.detectedDynamicColumns.length > 0 && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 font-data font-semibold text-indigo-700 dark:text-indigo-300">
                                Kolom Dinamis: {activePreview.detectedDynamicColumns.join(', ')}
                              </span>
                            )}
                          {uploadKind === 'anomalies' && reuploadVerificationSummary && (
                            <>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 font-data font-semibold text-emerald-700 dark:text-emerald-300">
                                <BadgeCheck className="w-3 h-3" />
                                Match Web SERUTI (#KODE): {reuploadVerificationSummary.totalMatched} sesuai
                              </span>
                              <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 font-data font-semibold text-amber-700 dark:text-amber-300">
                                Belum ada #KODE: {reuploadVerificationSummary.totalUnmatched}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={clearPreviews}
                          disabled={committing}
                          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={committing || activePreview.validRows.length === 0}
                          onClick={handleCommitUpload}
                          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer ${
                            uploadKind === 'anomalies' && uploadMode === 'notes_only'
                              ? 'bg-emerald-600 hover:bg-emerald-700'
                              : 'bg-[#0284C7] hover:bg-[#0369A1]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {committing
                            ? `Mengunggah ${progressPct}%`
                            : uploadKind === 'anomalies' && uploadMode === 'notes_only'
                            ? selectedAutoCorrectIds.length > 0
                              ? `Sync Catatan (${reuploadVerificationSummary?.matchedExistingCount ?? 0}) & Koreksi ${selectedAutoCorrectIds.length} Status`
                              : `Sync Blok Catatan (${reuploadVerificationSummary?.matchedExistingCount ?? activePreview.validRows.length} Cocok)`
                            : uploadKind === 'anomalies' &&
                              uploadMode === 'merge' &&
                              selectedAutoCorrectIds.length > 0
                            ? `Simpan ${activePreview.validRows.length} Baris & Koreksi ${selectedAutoCorrectIds.length} Status`
                            : `Simpan ${activePreview.validRows.length} Baris Valid`}
                        </button>
                      </div>
                    </div>

                    {committing && (
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-[#0284C7] transition-all duration-200"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    )}

                    {activePreview.invalidRows.length > 0 && (
                      <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-3.5 text-xs text-rose-700 dark:text-rose-300 space-y-1">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <AlertTriangle className="w-4 h-4" />
                          {activePreview.invalidRows.length} baris error akan dilewati:
                        </div>
                        <ul className="list-disc pl-5 space-y-0.5 font-data text-[11px]">
                          {activePreview.invalidRows.slice(0, 5).map((r, idx) => (
                            <li key={`${r.rowIndex}-${idx}`}>
                              Baris {r.rowIndex}: {r.error}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {uploadKind === 'anomalies' && reuploadVerificationSummary && (
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-start gap-2">
                          <BadgeCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <div className="space-y-0.5 text-slate-700 dark:text-slate-300">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              Hasil Verifikasi Regex Blok Catatan Web SERUTI (#KODE)
                            </p>
                            <p>
                              Dari <strong>{anomalyPreview?.validRows.length ?? 0}</strong> baris tarikan terbaru:{' '}
                              <strong className="text-emerald-700 dark:text-emerald-300">
                                {reuploadVerificationSummary.totalMatched} cocok (#KODE ditemukan ✓)
                              </strong>
                              ,{' '}
                              <strong className="text-amber-700 dark:text-amber-300">
                                {reuploadVerificationSummary.totalMissingTag} ada catatan tapi tanpa tag #KODE
                              </strong>
                              , dan{' '}
                              <strong className="text-slate-600 dark:text-slate-400">
                                {reuploadVerificationSummary.totalEmpty} blok catatan kosong
                              </strong>
                              .
                            </p>
                            {reuploadVerificationSummary.dibiarkanInUpload > 0 && (
                              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                Audit silang status <strong>Dibiarkan</strong> di Es Serut-I ({reuploadVerificationSummary.dibiarkanInUpload} baris pada file ini):{' '}
                                <span className="font-semibold text-teal-700 dark:text-teal-300">
                                  {reuploadVerificationSummary.dibiarkanMatched} Dibiarkan · Catatan Sesuai (#KODE ✓)
                                </span>
                                {reuploadVerificationSummary.dibiarkanFormatWrong > 0 ? (
                                  <>
                                    {' · '}
                                    <span className="font-semibold text-orange-700 dark:text-orange-400">
                                      {reuploadVerificationSummary.dibiarkanFormatWrong} Format Catatan Tidak Sesuai
                                    </span>
                                  </>
                                ) : null}
                                {reuploadVerificationSummary.dibiarkanEmptyWeb > 0 ? (
                                  <>
                                    {' · '}
                                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                                      {reuploadVerificationSummary.dibiarkanEmptyWeb} Belum Ada di Web SERUTI
                                    </span>
                                  </>
                                ) : null}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Auto-Correction Panel for "Dibiarkan" records that disappeared from the latest Web SERUTI pull */}
                    {uploadKind === 'anomalies' &&
                      uploadMode !== 'replace' &&
                      reuploadVerificationSummary &&
                      reuploadVerificationSummary.missingDibiarkanCandidates.length > 0 && (
                        <div className="rounded-xl border border-sky-200 dark:border-sky-800/80 bg-sky-50/75 dark:bg-sky-950/30 p-4 space-y-3 text-xs">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5">
                              <Sparkles className="w-4 h-4 text-[#0284C7] dark:text-sky-400 shrink-0 mt-0.5" />
                              <div className="space-y-1">
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  Deteksi Salah Pilih Status:{' '}
                                  {reuploadVerificationSummary.missingDibiarkanCandidates.length}{' '}
                                  Ruta &quot;Dibiarkan&quot; Sudah Tidak Ada di Tarikan Terbaru
                                </p>
                                <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                  Ruta di bawah ini sebelumnya ditandai <strong>Dibiarkan</strong> oleh PML, namun anomalinya sudah tidak muncul lagi pada file tarikan terbaru Web SERUTI — terindikasi PML sebenarnya sudah memperbaikinya tetapi keliru memilih status. Centang baris yang ingin <strong>otomatis dikoreksi ke Diperbaiki</strong> saat disimpan.
                                </p>
                                {reuploadVerificationSummary.uploadedCodes.length === 1 &&
                                  reuploadVerificationSummary.missingDibiarkanCandidates.length >
                                    reuploadVerificationSummary.missingDibiarkanInScopeCount && (
                                    <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                      File upload ini hanya memuat kode{' '}
                                      <strong>{reuploadVerificationSummary.uploadedCodes[0]}</strong>, sehingga sistem hanya mencentang otomatis kode{' '}
                                      <strong>{reuploadVerificationSummary.uploadedCodes[0]}</strong> agar kode anomali lain tidak ikut berubah tanpa sengaja.
                                    </p>
                                  )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedAutoCorrectIds(
                                    reuploadVerificationSummary.missingDibiarkanCandidates.map(
                                      (c) => c.record.id
                                    )
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-[#0D1826] hover:bg-sky-50 dark:hover:bg-sky-900/40 text-[#0369A1] dark:text-sky-300 text-[11px] font-semibold cursor-pointer"
                              >
                                Pilih Semua (
                                {reuploadVerificationSummary.missingDibiarkanCandidates.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedAutoCorrectIds([])}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1826] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-medium cursor-pointer"
                              >
                                Batal Pilih
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowAutoCorrectList((v) => !v)}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1826] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-medium cursor-pointer"
                              >
                                {showAutoCorrectList ? 'Sembunyikan' : 'Lihat Daftar'}
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 pt-0.5">
                            <span>
                              Terpilih untuk auto-koreksi ke <strong>Diperbaiki</strong>:{' '}
                              <strong className="text-[#0284C7] dark:text-sky-300 font-data">
                                {selectedAutoCorrectIds.length} /{' '}
                                {reuploadVerificationSummary.missingDibiarkanCandidates.length}
                              </strong>{' '}
                              ruta
                            </span>
                            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                              Riwayat catatan PML tetap disimpan &amp; Snapshot otomatis dibuat sebelum simpan
                            </span>
                          </div>

                          {showAutoCorrectList && (
                            <div className="max-h-56 overflow-y-auto rounded-xl border border-sky-200/80 dark:border-sky-800/60 bg-white dark:bg-[#08101A]">
                              <table className="w-full text-left border-collapse text-[11.5px]">
                                <thead className="sticky top-0 bg-sky-50/95 dark:bg-[#0D1826] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                                  <tr>
                                    <th className="py-2 px-2.5 text-center w-9">Koreksi</th>
                                    <th className="py-2 px-2.5">NKS / NURT</th>
                                    <th className="py-2 px-2.5">Nama KRT</th>
                                    <th className="py-2 px-2.5 text-center">Kode</th>
                                    <th className="py-2 px-2.5">PML</th>
                                    <th className="py-2 px-2.5">Catatan PML Sebelumnya</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                  {reuploadVerificationSummary.missingDibiarkanCandidates.map(
                                    ({ record, inUploadedCodeScope }) => {
                                      const checked = selectedAutoCorrectIds.includes(record.id);
                                      return (
                                        <tr
                                          key={record.id}
                                          onClick={() => toggleAutoCorrectId(record.id)}
                                          className={`cursor-pointer transition-colors ${
                                            checked
                                              ? 'bg-sky-50/60 dark:bg-sky-950/25'
                                              : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                                          }`}
                                        >
                                          <td className="py-2 px-2.5 text-center">
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={() => toggleAutoCorrectId(record.id)}
                                              onClick={(e) => e.stopPropagation()}
                                              aria-label={`Auto-koreksi ${record.nks} ${record.noRuta} ${record.anomalyCode}`}
                                              className="rounded border-slate-300 dark:border-slate-600 text-[#0284C7] focus:ring-[#0284C7]"
                                            />
                                          </td>
                                          <td className="py-2 px-2.5 font-data text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                            {record.nks} / {record.noRuta}
                                          </td>
                                          <td className="py-2 px-2.5 font-medium text-slate-900 dark:text-white max-w-[160px] truncate">
                                            {record.namaKrt}
                                          </td>
                                          <td className="py-2 px-2.5 text-center whitespace-nowrap">
                                            <span className="font-data font-semibold text-[#0284C7] dark:text-sky-400">
                                              {record.anomalyCode}
                                            </span>
                                            {!inUploadedCodeScope && (
                                              <span
                                                title="Kode ini memiliki 0 baris pada file upload terbaru"
                                                className="ml-1 text-[10px] text-amber-600 dark:text-amber-400"
                                              >
                                                (0 di file)
                                              </span>
                                            )}
                                          </td>
                                          <td className="py-2 px-2.5 text-slate-600 dark:text-slate-300 max-w-[140px] truncate">
                                            {record.pmlName || '-'}
                                          </td>
                                          <td
                                            className="py-2 px-2.5 font-data text-[11px] text-slate-500 dark:text-slate-400 max-w-[220px] truncate"
                                            title={record.confirmationNote || '-'}
                                          >
                                            {record.confirmationNote || '-'}
                                          </td>
                                        </tr>
                                      );
                                    }
                                  )}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}

                    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-sky-50/70 dark:bg-[#08101A] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                            <th className="py-2.5 px-3 text-center">Baris</th>
                            {uploadKind === 'anomalies' && (
                              <>
                                <th className="py-2.5 px-3 text-center">NKS / NURT</th>
                                <th className="py-2.5 px-3">Nama KRT</th>
                                <th className="py-2.5 px-3 text-center">Kode</th>
                                <th className="py-2.5 px-3 text-center">Rincian / Nilai Dinamis</th>
                                <th className="py-2.5 px-3">Blok Catatan Web SERUTI</th>
                                <th className="py-2.5 px-3">PML / PCL</th>
                              </>
                            )}
                            {uploadKind === 'allocations' && (
                              <>
                                <th className="py-2.5 px-3 text-center">NKS</th>
                                <th className="py-2.5 px-3">Kecamatan / Desa</th>
                                <th className="py-2.5 px-3">Nama PML</th>
                                <th className="py-2.5 px-3">Nama PCL</th>
                              </>
                            )}
                            {uploadKind === 'guides' && (
                              <>
                                <th className="py-2.5 px-3 text-center">Kode Anomali</th>
                                <th className="py-2.5 px-3">Kategori</th>
                                <th className="py-2.5 px-3">Keterangan</th>
                                <th className="py-2.5 px-3">Instruksi</th>
                              </>
                            )}
                            <th className="py-2.5 px-3 text-center">Validasi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {uploadKind === 'anomalies' &&
                            anomalyPreview?.rows.slice(0, 15).map((r, idx) => (
                              <tr key={`${r.recordKey}-${idx}`}>
                                <td className="py-2 px-3 text-center font-data text-slate-500">{r.rowIndex}</td>
                                <td className="py-2 px-3 text-center font-data">{r.nks} / {r.noRuta}</td>
                                <td className="py-2 px-3 max-w-[175px] truncate font-medium text-slate-800 dark:text-slate-100">{r.namaKrt}</td>
                                <td className="py-2 px-3 text-center font-data font-semibold text-[#0284C7] dark:text-sky-400">{r.anomalyCode}</td>
                                <td className="py-2 px-3 text-center font-data max-w-[200px] truncate">{r.initialValue}</td>
                                <td className="py-2 px-3 max-w-[220px]">
                                  {r.webNoteMatchStatus === 'matched' ? (
                                    <div className="space-y-0.5">
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 font-data text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                        <BadgeCheck className="w-3 h-3" />
                                        Match #{r.anomalyCode} ✓
                                      </span>
                                      <p className="font-data text-[10.5px] text-slate-600 dark:text-slate-300 truncate" title={r.anomalyDescription}>
                                        {r.anomalyDescription}
                                      </p>
                                    </div>
                                  ) : r.webNoteMatchStatus === 'missing_tag' ? (
                                    <div className="space-y-0.5">
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 font-data text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                        Belum ada #{r.anomalyCode}
                                      </span>
                                      <p className="font-data text-[10.5px] text-slate-500 dark:text-slate-400 truncate" title={r.anomalyDescription}>
                                        {r.anomalyDescription}
                                      </p>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] italic text-slate-400 dark:text-slate-500">
                                      Tidak ada isi
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3">{r.pmlName} · {r.pplName}</td>
                                <td className="py-2 px-3 text-center">
                                  {r.error ? (
                                    <span className="text-rose-600 dark:text-rose-400">{r.error}</span>
                                  ) : (
                                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">Valid</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          {uploadKind === 'allocations' &&
                            allocPreview?.rows.slice(0, 12).map((r, idx) => (
                              <tr key={`${r.nks}-${idx}`}>
                                <td className="py-2 px-3 text-center font-data text-slate-500">{r.rowIndex}</td>
                                <td className="py-2 px-3 text-center font-data">{r.nks}</td>
                                <td className="py-2 px-3">{r.kecamatan} / {r.desa}</td>
                                <td className="py-2 px-3 font-medium">{r.pmlName}</td>
                                <td className="py-2 px-3">{r.pplName}</td>
                                <td className="py-2 px-3 text-center">
                                  {r.error ? (
                                    <span className="text-rose-600 dark:text-rose-400">{r.error}</span>
                                  ) : (
                                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">Valid</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          {uploadKind === 'guides' &&
                            guidePreview?.rows.slice(0, 12).map((r, idx) => (
                              <tr key={`${r.anomalyCode}-${idx}`}>
                                <td className="py-2 px-3 text-center font-data text-slate-500">{r.rowIndex}</td>
                                <td className="py-2 px-3 text-center font-data font-semibold text-[#0284C7] dark:text-sky-400">{r.anomalyCode}</td>
                                <td className="py-2 px-3">{r.anomalyCategory}</td>
                                <td className="py-2 px-3 max-w-xs truncate">{r.anomalyExplanation}</td>
                                <td className="py-2 px-3 max-w-xs truncate">{r.repairInstruction}</td>
                                <td className="py-2 px-3 text-center">
                                  {r.error ? (
                                    <span className="text-rose-600 dark:text-rose-400">{r.error}</span>
                                  ) : (
                                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">Valid</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>

              {uploadKind === 'guides' && (
                <section className="rounded-2xl border border-sky-200 dark:border-sky-800/70 bg-[#EFF9FF] dark:bg-[#0C1D2E] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Database Kamus SERUTI 2026 (Q1–Q21) Sudah Siap Pakai
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Saat ini aktif <strong>{effectiveGuides.length} kode</strong> ({guides.length} tersimpan di Cloud). Anda dapat menambah kode baru, mengedit logika validasi, keterangan, atau instruksi perbaikan secara langsung tanpa perlu upload Excel.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('guides')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold whitespace-nowrap cursor-pointer shrink-0"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Kelola Kamus Anomali
                  </button>
                </section>
              )}

              {uploadKind === 'allocations' && (
                <section className="rounded-2xl border border-sky-200 dark:border-sky-800/70 bg-[#EFF9FF] dark:bg-[#0C1D2E] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Edit Alokasi Tanpa Perlu Upload Ulang ({allocations.length} NKS Terdaftar)
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Ingin menambah, mengubah nama PML/PCL/Wilayah, atau menghapus alokasi NKS tertentu secara langsung? Buka menu <strong>Alokasi Petugas</strong> untuk CRUD cepat sekaligus sinkronisasi otomatis ke anomali terkait.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('allocations')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold whitespace-nowrap cursor-pointer shrink-0"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Kelola Alokasi Petugas
                  </button>
                </section>
              )}

              {/* 5-Version Automatic Snapshot History & Safe Rollback Mitigation */}
              <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/70 text-[#0284C7] dark:text-sky-400 inline-flex items-center justify-center shrink-0">
                        <History className="w-4 h-4" />
                      </span>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          Riwayat Versi &amp; Pemulihan Data (Maks. {MAX_SNAPSHOTS_PER_QUARTER} Versi Terakhir)
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Mitigasi otomatis jika terjadi kesalahan upload tarikan anomali atau sinkronisasi alokasi pada{' '}
                          <strong className="text-slate-700 dark:text-slate-200">
                            {selectedQuarter.label}
                          </strong>
                          .
                        </p>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={snapshotsLoading || Boolean(restoringSnapshotId)}
                    onClick={() => void loadSnapshots(selectedQuarter.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer self-start sm:self-auto"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${snapshotsLoading ? 'animate-spin' : ''}`} />
                    Muat Ulang Riwayat
                  </button>
                </div>

                <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 p-3.5 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 leading-relaxed">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Cara Kerja Mitigasi Anti-Hilang Progres PML:
                    </p>
                    <p>
                      Setiap kali Admin mengunggah tarikan anomali (Gabung, Sync Blok Catatan, maupun Timpa) atau menyinkronkan alokasi, sistem otomatis mencadangkan seluruh kondisi data sebelumnya hingga <strong>{MAX_SNAPSHOTS_PER_QUARTER} versi terakhir</strong>. Saat memilih <strong>Pulihkan Versi Ini</strong>, tersedia mode <strong>Jaga Konfirmasi PML Terbaru</strong> agar status &amp; catatan yang sudah dikerjakan PML setelah salah upload tetap aman, dan kondisi sebelum pemulihan ikut dicadangkan lagi secara otomatis.
                    </p>
                  </div>
                </div>

                {restoringSnapshotId && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-[#0369A1] dark:text-sky-300">
                      <span>Sedang memulihkan versi data &amp; menjaga progres PML...</span>
                      <span className="font-data">{restoreProgressPct}%</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-[#0284C7] transition-all duration-200"
                        style={{ width: `${restoreProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {snapshotsLoading ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Memuat riwayat cadangan versi...
                  </div>
                ) : snapshots.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#08101A] p-5 text-center space-y-1">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Belum ada riwayat cadangan pada {selectedQuarter.label}
                    </p>
                    <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                      Cadangan otomatis akan tercatat setiap kali Admin mengunggah pembaruan tarikan anomali atau alokasi pada triwulan yang sudah memiliki data.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-sky-50/70 dark:bg-[#08101A] border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                          <th className="py-2.5 px-3 text-center whitespace-nowrap">Versi</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Waktu Cadangan</th>
                          <th className="py-2.5 px-3">Keterangan Aksi</th>
                          <th className="py-2.5 px-3 text-center whitespace-nowrap">Total Baris</th>
                          <th className="py-2.5 px-3 text-center whitespace-nowrap">Terkonfirmasi PML</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Oleh</th>
                          <th className="py-2.5 px-3 text-center whitespace-nowrap">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {snapshots.map((snap) => {
                          const isBusy = restoringSnapshotId === snap.id;
                          return (
                            <tr
                              key={snap.id}
                              className="hover:bg-sky-50/40 dark:hover:bg-slate-800/35 transition-colors"
                            >
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 font-data text-[11px] font-bold text-[#0369A1] dark:text-sky-300">
                                  v{snap.dataVersion}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap font-data text-[11px] text-slate-600 dark:text-slate-300">
                                {snap.createdAt
                                  ? new Date(snap.createdAt).toLocaleString('id-ID', {
                                      day: '2-digit',
                                      month: 'short',
                                      year: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })
                                  : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 font-medium">
                                {snap.actionLabel}
                              </td>
                              <td className="py-2.5 px-3 text-center font-data font-semibold text-slate-700 dark:text-slate-200">
                                {snap.anomalyCount}
                              </td>
                              <td className="py-2.5 px-3 text-center font-data font-semibold text-emerald-700 dark:text-emerald-400">
                                {snap.confirmedCount}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                                {snap.createdBy || '-'}
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={Boolean(restoringSnapshotId) || committing}
                                  onClick={() => void handleRestoreSnapshot(snap)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/70 disabled:opacity-45 text-amber-900 dark:text-amber-200 text-[11px] font-semibold transition-colors cursor-pointer"
                                >
                                  <RotateCcw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                                  {isBusy ? 'Memulihkan...' : 'Pulihkan Versi Ini'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* SECTION: KELOLA ALOKASI PETUGAS (DIRECT CRUD WITHOUT FILE UPLOAD) */}
      {section === 'allocations' && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Kelola Alokasi Petugas per NKS (Tambah / Edit / Hapus Langsung)
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 font-data font-semibold text-[#0369A1] dark:text-sky-300">
                    {allocations.length} NKS Terdaftar
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Edit PML, PCL, Kecamatan, Desa, atau Nama SLS langsung di sini tanpa perlu upload Excel/CSV ulang.
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setUploadKind('allocations');
                    setSection('upload');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#08101A] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Massal Excel/CSV
                </button>
                <button
                  type="button"
                  disabled={!selectedQuarter}
                  onClick={openCreateAllocationForm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Alokasi Baru
                </button>
              </div>
            </div>

            {!selectedQuarter && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
                Buat atau pilih periode triwulan aktif terlebih dahulu untuk mengelola alokasi petugas.
              </div>
            )}

            <div className="relative max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={allocSearch}
                onChange={(e) => setAllocSearch(e.target.value)}
                placeholder="Cari NKS, Kecamatan, Desa, Nama SLS, PML, atau PCL..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20 focus:border-[#0284C7]"
              />
            </div>
          </section>

          {allocFormOpen && (
            <section
              ref={allocFormRef}
              className="rounded-2xl border-2 border-[#0284C7]/70 dark:border-sky-500/70 bg-white dark:bg-[#0D1826] p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {editingAllocId
                      ? `Edit Alokasi NKS ${allocNksInput}`
                      : 'Tambah Alokasi Petugas Baru'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Primary Key menggunakan <strong>NKS</strong> untuk {selectedQuarter?.label}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAllocFormOpen(false);
                    setEditingAllocId(null);
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Tutup form alokasi"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                <div className="md:col-span-3 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    NKS (Primary Key) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    disabled={Boolean(editingAllocId)}
                    value={allocNksInput}
                    onChange={(e) => setAllocNksInput(e.target.value)}
                    placeholder="Contoh: 150039"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] font-data text-xs font-semibold text-slate-900 dark:text-slate-100 disabled:opacity-60"
                  />
                </div>

                <div className="md:col-span-3 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Kode Wilayah / Kec (Opsional)
                  </label>
                  <input
                    type="text"
                    value={allocKodeWilInput}
                    onChange={(e) => setAllocKodeWilInput(e.target.value)}
                    placeholder="Contoh: 020"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] font-data text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="md:col-span-3 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Kecamatan
                  </label>
                  <input
                    type="text"
                    value={allocKecInput}
                    onChange={(e) => setAllocKecInput(e.target.value)}
                    placeholder="Nama Kecamatan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="md:col-span-3 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Desa / Kelurahan
                  </label>
                  <input
                    type="text"
                    value={allocDesaInput}
                    onChange={(e) => setAllocDesaInput(e.target.value)}
                    placeholder="Nama Desa / Kelurahan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="md:col-span-4 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Nama PML <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    list="known-pmls-alloc-list"
                    value={allocPmlInput}
                    onChange={(e) => setAllocPmlInput(e.target.value)}
                    placeholder="Nama Pengawas (PML)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="md:col-span-4 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Nama PCL
                  </label>
                  <input
                    type="text"
                    value={allocPclInput}
                    onChange={(e) => setAllocPclInput(e.target.value)}
                    placeholder="Nama Pencacah (PCL)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Nama SLS (Opsional)
                  </label>
                  <input
                    type="text"
                    value={allocSlsInput}
                    onChange={(e) => setAllocSlsInput(e.target.value)}
                    placeholder="RT 001 / RW 002"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Klasifikasi (Opsional)
                  </label>
                  <input
                    type="text"
                    value={allocKlasInput}
                    onChange={(e) => setAllocKlasInput(e.target.value)}
                    placeholder="Perkotaan / Perdesaan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={allocSyncAnomalies}
                  onChange={(e) => setAllocSyncAnomalies(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-[#0284C7] focus:ring-[#0284C7]"
                />
                Otomatis sinkronkan perubahan PML, PCL & wilayah ke seluruh anomali yang memiliki NKS ini
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={allocSaving}
                  onClick={() => {
                    setAllocFormOpen(false);
                    setEditingAllocId(null);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={
                    allocSaving ||
                    !allocNksInput.trim() ||
                    (!allocPmlInput.trim() && !allocPclInput.trim())
                  }
                  onClick={() => void handleSaveAllocationForm()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {allocSaving ? 'Menyimpan...' : 'Simpan Alokasi'}
                </button>
              </div>
              <datalist id="known-pmls-alloc-list">
                {knownPmlNames.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] overflow-hidden">
            {filteredAllocations.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                {allocations.length === 0
                  ? 'Belum ada data alokasi petugas pada triwulan ini. Klik "Tambah Alokasi Baru" atau upload melalui Excel/CSV.'
                  : 'Tidak ada data alokasi yang cocok dengan kata kunci pencarian Anda.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-sky-50/70 dark:bg-[#08101A] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <th className="py-3 px-4 text-center">NKS</th>
                      <th className="py-3 px-4">Kecamatan / Desa</th>
                      <th className="py-3 px-4">Nama SLS</th>
                      <th className="py-3 px-4">PML</th>
                      <th className="py-3 px-4">PCL</th>
                      <th className="py-3 px-4 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredAllocations.map((a) => (
                      <tr
                        key={a.id}
                        className="hover:bg-sky-50/35 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="py-2.5 px-4 text-center">
                          <span className="font-data font-bold text-slate-900 dark:text-white">
                            {a.nks}
                          </span>
                          {a.kodeWilayah && (
                            <div className="font-data text-[10.5px] text-slate-400">
                              Wil: {a.kodeWilayah}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-800 dark:text-slate-100">
                            {a.kecamatan || '-'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {a.desa || '-'}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                          {a.pplCode || <span className="text-slate-400">-</span>}
                          {a.pmlCode && (
                            <div className="text-[10.5px] text-slate-400">{a.pmlCode}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          {a.pmlName || '-'}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-violet-200 dark:border-violet-800/80 bg-violet-50 dark:bg-violet-950/50 text-[11px] font-medium text-violet-700 dark:text-violet-300">
                            {a.pplName || '-'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!selectedQuarter}
                              onClick={() => openEditAllocationForm(a)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 hover:bg-[#0284C7] hover:text-white hover:border-[#0284C7] disabled:opacity-45 text-[#0369A1] dark:text-sky-300 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={!selectedQuarter}
                              onClick={() => void handleDeleteAllocationItem(a)}
                              title="Hapus alokasi NKS"
                              className="p-1.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION: KAMUS ANOMALI RESMI SERUTI 2026 (Q1–Q21) + ADD / EDIT / DELETE */}
      {section === 'guides' && (
        <div className="space-y-5">
          {/* Header & Action Bar */}
          <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Kamus Keterangan, Logika Validasi & Instruksi Perbaikan
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 font-data font-semibold text-[#0369A1] dark:text-sky-300">
                    {effectiveGuides.length} Kode Aktif
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 font-data font-semibold text-emerald-700 dark:text-emerald-300">
                    {guides.length} Tersimpan di Cloud
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Sumber bawaan: Daftar Anomali SERUTI Triwulan IV 2026 & Kuesioner VSERUTI26.INTI
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={!selectedQuarter || seedingGuides}
                  onClick={() => void handleSeedOfficialGuides()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-950/80 disabled:opacity-50 text-[#0369A1] dark:text-sky-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  {seedingGuides ? 'Menyimpan...' : 'Simpan Q1–Q21 ke Cloud'}
                </button>
                <button
                  type="button"
                  disabled={!selectedQuarter}
                  onClick={openCreateGuideForm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Kamus Baru
                </button>
              </div>
            </div>

            {!selectedQuarter && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
                Buat atau pilih periode triwulan aktif terlebih dahulu untuk menambah atau mengedit kamus ke database Cloud.
              </div>
            )}

            <div className="relative max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={guideSearch}
                onChange={(e) => setGuideSearch(e.target.value)}
                placeholder="Cari kode (Q1–Q21), blok kuesioner, rule, atau instruksi..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20 focus:border-[#0284C7]"
              />
            </div>
          </section>

          {/* Inline Add / Edit Form */}
          {guideFormOpen && (
            <section
              ref={guideFormRef}
              className="rounded-2xl border-2 border-[#0284C7]/70 dark:border-sky-500/70 bg-white dark:bg-[#0D1826] p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {editingGuideCode
                      ? `Edit Kamus Anomali ${editingGuideCode}`
                      : 'Tambah Kamus Anomali Baru'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Perubahan akan langsung muncul pada popup pemeriksaan PML di {selectedQuarter?.label}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setGuideFormOpen(false);
                    setEditingGuideCode(null);
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Tutup form"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                <div className="md:col-span-3 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Kode Anomali <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    disabled={Boolean(editingGuideCode)}
                    value={guideCodeInput}
                    onChange={(e) => setGuideCodeInput(e.target.value.toUpperCase())}
                    placeholder="Contoh: Q22"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] font-data text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase disabled:opacity-60"
                  />
                </div>

                <div className="md:col-span-4 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Kategori / Blok Kuesioner
                  </label>
                  <input
                    type="text"
                    value={guideCategoryInput}
                    onChange={(e) => setGuideCategoryInput(e.target.value)}
                    placeholder="Contoh: Blok IV.2.A · Konsumsi Makanan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="md:col-span-5 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Rule / Logika Validasi (Opsional)
                  </label>
                  <input
                    type="text"
                    value={guideRuleInput}
                    onChange={(e) => setGuideRuleInput(e.target.value)}
                    placeholder="Contoh: R405 > 0 dan R406a = 0"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] font-data text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="md:col-span-6 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Keterangan Anomali <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={4}
                    value={guideExplanationInput}
                    onChange={(e) => setGuideExplanationInput(e.target.value)}
                    placeholder="Jelaskan arti anomali dan rincian kuesioner VSERUTI26.INTI yang terkait..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100 resize-y"
                  />
                </div>

                <div className="md:col-span-6 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Instruksi Perbaikan Petugas <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={4}
                    value={guideInstructionInput}
                    onChange={(e) => setGuideInstructionInput(e.target.value)}
                    placeholder="Tuliskan langkah pemeriksaan, konfirmasi lapangan, perbaikan, atau syarat pemberian catatan..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100 resize-y"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={guideSaving}
                  onClick={() => {
                    setGuideFormOpen(false);
                    setEditingGuideCode(null);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={
                    guideSaving ||
                    !guideCodeInput.trim() ||
                    !guideExplanationInput.trim() ||
                    !guideInstructionInput.trim()
                  }
                  onClick={() => void handleSaveGuideForm()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {guideSaving ? 'Menyimpan...' : 'Simpan ke Database'}
                </button>
              </div>
            </section>
          )}

          {/* Dictionary List */}
          <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] overflow-hidden">
            {filteredEffectiveGuides.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Tidak ada kamus anomali yang cocok dengan kata kunci pencarian Anda.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredEffectiveGuides.map((g) => {
                  const parsed = parseGuideExplanation(g.anomalyExplanation);
                  const isCloudSaved = !g.id.startsWith('builtin_');
                  return (
                    <div
                      key={g.id}
                      className="p-4 sm:p-5 hover:bg-sky-50/35 dark:hover:bg-slate-800/30 transition-colors space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#EFF9FF] dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 font-data text-xs font-bold text-[#0284C7] dark:text-sky-300">
                            {g.anomalyCode}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {g.anomalyCategory}
                          </span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10.5px] font-medium ${
                              isCloudSaved
                                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {isCloudSaved ? 'Tersimpan di Cloud' : 'Bawaan SERUTI 2026'}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={!selectedQuarter}
                            onClick={() => openEditGuideForm(g)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 hover:bg-[#0284C7] hover:text-white hover:border-[#0284C7] disabled:opacity-45 text-[#0369A1] dark:text-sky-300 text-[11px] font-semibold transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                          {isCloudSaved && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteGuideItem(g)}
                              title="Hapus dari database triwulan"
                              className="p-1.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {parsed.validationRule && (
                        <div className="rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/90 dark:bg-[#08101A] px-3 py-2">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#0369A1] dark:text-sky-400 mr-2">
                            Rule Validasi:
                          </span>
                          <code className="font-data text-[11.5px] font-medium text-slate-800 dark:text-slate-200 break-words">
                            {parsed.validationRule}
                          </code>
                        </div>
                      )}

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-0.5">
                        <div className="space-y-0.5">
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Keterangan Anomali
                          </span>
                          <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                            {parsed.explanation}
                          </p>
                        </div>
                        <div className="space-y-0.5">
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Instruksi Perbaikan Petugas
                          </span>
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                            {g.repairInstruction}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION 2: QUARTER MANAGEMENT */}
      {section === 'quarters' && (
        <div className="space-y-5">
          {quarterMigrationNeeded && (
            <div className="rounded-2xl border border-amber-300/90 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/35 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      Jalankan SQL Migrasi Kolom Sembunyikan & Backup 30 Hari di Supabase
                    </p>
                    <p className="text-[11.5px] text-amber-800/90 dark:text-amber-300/90">
                      Salin perintah SQL singkat di bawah lalu tempel & jalankan sekali di Supabase SQL Editor, kemudian muat ulang halaman.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyQuarterMigration()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {copiedQuarterMigration ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedQuarterMigration ? 'Tersalin' : 'Salin SQL Migrasi'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuarterMigrationNeeded(false)}
                    aria-label="Tutup panduan migrasi"
                    className="p-1.5 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-data overflow-x-auto max-h-44 leading-relaxed">
                {QUARTERS_LIFECYCLE_MIGRATION_SQL}
              </pre>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] p-6 space-y-5 self-start">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Buka Periode Triwulan Baru
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Setiap triwulan memiliki ruang data terpisah untuk penggunaan berkelanjutan.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tahun
                  </label>
                  <input
                    type="number"
                    min={2020}
                    max={2100}
                    value={newYear}
                    onChange={(e) =>
                      setNewYear(Number(e.target.value) || new Date().getFullYear())
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] font-data text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Triwulan
                  </label>
                  <RoundedSelect
                    value={newQuarterCode}
                    onChange={(val) => setNewQuarterCode(val as QuarterCode)}
                    ariaLabel="Pilih triwulan"
                    options={[
                      { value: 'I', label: 'Triwulan I' },
                      { value: 'II', label: 'Triwulan II' },
                      { value: 'III', label: 'Triwulan III' },
                      { value: 'IV', label: 'Triwulan IV' },
                    ]}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={makeActiveOnCreate}
                  onChange={(e) => setMakeActiveOnCreate(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-[#0284C7] focus:ring-[#0284C7]"
                />
                Tetapkan langsung sebagai kegiatan Triwulan Aktif
              </label>

              <button
                type="button"
                disabled={quarterBusy}
                onClick={handleCreateQuarter}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {quarterBusy
                  ? 'Menyimpan...'
                  : `Buat Seruti Triwulan ${newQuarterCode} ${newYear}`}
              </button>
            </section>

            <div className="lg:col-span-7 space-y-5">
              <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Daftar Periode Triwulan ({activeListQuarters.length})
                  </h2>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Triwulan aktif tampil teratas di dropdown
                  </span>
                </div>
                {activeListQuarters.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    Belum ada periode triwulan yang dibuat.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {activeListQuarters.map((q) => {
                      const displayLabel = formatQuarterDisplayLabel(q.label);
                      return (
                        <div
                          key={q.id}
                          className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                            q.isHidden
                              ? 'bg-slate-50/70 dark:bg-slate-900/35'
                              : ''
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`font-semibold text-sm ${
                                  q.isHidden
                                    ? 'text-slate-500 dark:text-slate-400'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {displayLabel}
                              </span>
                              <span className="font-data text-xs text-slate-500 dark:text-slate-400">
                                · {q.id} · v{q.dataVersion}
                              </span>
                              {q.isActive && (
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                  <span className="relative flex h-2 w-2">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                                  </span>
                                  Aktif
                                </span>
                              )}
                              {q.isLocked && (
                                <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                                  · Terkunci
                                </span>
                              )}
                              {q.isHidden && (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                                  · <EyeOff className="w-3 h-3" /> Tersembunyi dari dropdown
                                </span>
                              )}
                            </div>
                            <p className="font-data text-xs text-slate-500 dark:text-slate-400">
                              {q.anomalyCount} anomali · {q.allocationCount} alokasi ·{' '}
                              {q.guideCount} panduan
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {q.lastAdminAction} ({q.lastAdminUpdateBy})
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {!q.isActive && (
                              <button
                                type="button"
                                disabled={quarterBusy}
                                onClick={() => void handleActivateQuarter(q)}
                                className="px-3 py-1.5 rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-[#0369A1] dark:text-sky-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                              >
                                Jadikan Aktif
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={quarterBusy}
                              onClick={() => void handleToggleLock(q)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#08101A] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {q.isLocked ? (
                                <Unlock className="w-3.5 h-3.5" />
                              ) : (
                                <Lock className="w-3.5 h-3.5" />
                              )}
                              {q.isLocked ? 'Buka Kunci' : 'Kunci Input'}
                            </button>
                            <button
                              type="button"
                              disabled={quarterBusy}
                              onClick={() => void handleToggleHideQuarter(q)}
                              title={
                                q.isActive
                                  ? 'Triwulan aktif tidak boleh disembunyikan'
                                  : q.isHidden
                                  ? 'Tampilkan kembali di dropdown atas'
                                  : 'Sembunyikan dari dropdown atas'
                              }
                              aria-label={
                                q.isHidden
                                  ? `Tampilkan ${displayLabel} di dropdown`
                                  : `Sembunyikan ${displayLabel} dari dropdown`
                              }
                              className={`p-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                                q.isActive
                                  ? 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-400 dark:text-slate-500 hover:border-amber-300 dark:hover:border-amber-700 hover:text-amber-600 dark:hover:text-amber-400'
                                  : q.isHidden
                                  ? 'border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 text-[#0284C7] dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60'
                                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#08101A] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                              }`}
                            >
                              {q.isHidden ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={quarterBusy}
                              onClick={() => void handleRequestDeleteQuarter(q)}
                              title={
                                q.isActive
                                  ? 'Triwulan aktif tidak boleh dihapus'
                                  : `Hapus ${displayLabel} (backup 30 hari)`
                              }
                              aria-label={`Hapus ${displayLabel}`}
                              className={`p-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                                q.isActive
                                  ? 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-400 dark:text-slate-500 hover:border-amber-300 dark:hover:border-amber-700 hover:text-amber-600 dark:hover:text-amber-400'
                                  : 'border-rose-200 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/35 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/70'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 30-Day Soft-Deleted Quarters Backup Panel */}
              <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Backup Terhapus · Retensi {QUARTER_BACKUP_RETENTION_DAYS} Hari (
                      {deletedBackupQuarters.length})
                    </h2>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Otomatis dihapus permanen setelah {QUARTER_BACKUP_RETENTION_DAYS} hari
                  </span>
                </div>

                {deletedBackupQuarters.length === 0 ? (
                  <div className="px-5 py-4 text-xs text-slate-500 dark:text-slate-400">
                    Tidak ada triwulan di folder backup. Periode yang dihapus akan disimpan aman di sini selama{' '}
                    <strong>{QUARTER_BACKUP_RETENTION_DAYS} hari</strong> sebelum terhapus permanen sehingga dapat dipulihkan jika terjadi kesalahan.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {deletedBackupQuarters.map((q) => {
                      const displayLabel = formatQuarterDisplayLabel(q.label);
                      const remainingDays = getQuarterRemainingBackupDays(q.deletedAt);
                      return (
                        <div
                          key={q.id}
                          className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-rose-50/25 dark:bg-rose-950/10"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-slate-800 dark:text-slate-100">
                                {displayLabel}
                              </span>
                              <span className="font-data text-xs text-slate-500 dark:text-slate-400">
                                · {q.id}
                              </span>
                              <span className="font-data text-xs font-semibold text-amber-700 dark:text-amber-400">
                                · Sisa {remainingDays} hari
                              </span>
                            </div>
                            <p className="font-data text-xs text-slate-500 dark:text-slate-400">
                              {q.anomalyCount} anomali · {q.allocationCount} alokasi ·{' '}
                              {q.guideCount} panduan
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Dihapus oleh {q.deletedBy || q.lastAdminUpdateBy || 'Admin'}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={quarterBusy}
                              onClick={() => void handleRestoreQuarter(q)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Pulihkan
                            </button>
                            <button
                              type="button"
                              disabled={quarterBusy}
                              onClick={() =>
                                setDeleteTarget({ quarter: q, mode: 'permanent' })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus Permanen
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: GOOGLE EMAIL ALLOWLIST & 3-ROLE ACCESS CONTROL (Admin / PML / Supervisor) */}
      {section === 'users' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Single Email Registration Card */}
            <section className="lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Daftarkan Email Google Baru
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Hanya email terdaftar yang dapat login via Google. Akun <strong>PML</strong> otomatis tersaring ke alokasi miliknya dan hanya bisa mengedit anomalinya sendiri.
                  </p>
                </div>
                <MailPlus className="w-4 h-4 text-[#0284C7] dark:text-sky-400 shrink-0" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Email Google
                  </label>
                  <input
                    type="email"
                    value={newEmailInput}
                    onChange={(e) => setNewEmailInput(e.target.value)}
                    placeholder="nama.pml@gmail.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] font-data text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-3 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Peran Akses
                  </label>
                  <RoundedSelect
                    value={newRoleInput}
                    onChange={(val) => setNewRoleInput(val as UserRole)}
                    ariaLabel="Pilih peran akses"
                    options={[
                      { value: 'pml', label: 'PML' },
                      { value: 'supervisor', label: 'Supervisor' },
                      { value: 'admin', label: 'Admin' },
                    ]}
                  />
                </div>

                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Nama PML {newRoleInput === 'pml' ? '(Wajib)' : '(Opsional)'}
                  </label>
                  <RoundedSelect
                    searchable
                    disabled={newRoleInput !== 'pml'}
                    value={newRoleInput === 'pml' ? newOfficerInput : ''}
                    onChange={(val) => setNewOfficerInput(val)}
                    placeholder={
                      newRoleInput !== 'pml'
                        ? 'Tidak diperlukan'
                        : knownPmlNames.length > 0
                        ? 'Pilih nama PML...'
                        : 'Belum ada PML di dataset'
                    }
                    ariaLabel="Pilih nama PML dari dataset"
                    options={[
                      {
                        value: '',
                        label:
                          knownPmlNames.length > 0
                            ? '— Pilih nama PML —'
                            : 'Belum ada data PML',
                      },
                      ...knownPmlNames.map((name) => ({
                        value: name,
                        label: name,
                      })),
                    ]}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 font-medium">
                    PML: Edit milik sendiri, lihat semua
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-medium">
                    Supervisor: Hanya lihat
                  </span>
                </div>
                <button
                  type="button"
                  disabled={addingEmail || !newEmailInput.trim()}
                  onClick={() => void handleAddAllowedEmail()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addingEmail ? 'Mendaftarkan...' : 'Daftarkan Email'}
                </button>
              </div>
            </section>

            {/* Bulk Import Emails via Excel/CSV */}
            <section className="lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] p-5 space-y-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Import Massal Email (Excel / CSV)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Daftarkan puluhan email PML & Supervisor sekaligus lewat template resmi.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    downloadUploadTemplate('emails', 'xlsx');
                    void showToast('success', 'Template registrasi email .xlsx diunduh.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 text-[#0369A1] dark:text-sky-300 text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Template .xlsx
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadTemplateCsv('emails')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Template .csv
                </button>
                <input
                  ref={emailFileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => void handleSelectBulkEmailFile(e.target.files?.[0])}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => emailFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Pilih File Email
                </button>
              </div>

              {bulkEmailPreview && (
                <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-[#EFF9FF] dark:bg-[#0C1D2E] p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white truncate">
                      {bulkEmailPreview.fileName}
                    </span>
                    <span className="font-data text-[11px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                      {bulkEmailPreview.validRows.length} valid
                      {bulkEmailPreview.invalidRows.length > 0
                        ? ` · ${bulkEmailPreview.invalidRows.length} error`
                        : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBulkEmailPreview(null);
                        if (emailFileInputRef.current) emailFileInputRef.current.value = '';
                      }}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={importingEmails || bulkEmailPreview.validRows.length === 0}
                      onClick={() => void handleCommitBulkEmails()}
                      className="px-3 py-1 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      {importingEmails
                        ? 'Menyimpan...'
                        : `Simpan ${bulkEmailPreview.validRows.length} Email`}
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Registered Emails Table */}
          <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1826] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Daftar Email Terverifikasi ({allowedEmails.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Halaman Admin hanya muncul untuk peran <strong>Admin</strong>. PML & Supervisor tidak akan melihat tab Halaman Admin.
                </p>
              </div>
              <Shield className="w-4 h-4 text-[#0284C7] dark:text-sky-400 shrink-0" />
            </div>

            {emailsLoading ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Memuat daftar email terdaftar...
              </div>
            ) : allowedEmails.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada email tambahan yang didaftarkan. Gunakan formulir di atas untuk mendaftarkan PML atau Supervisor.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-sky-50/70 dark:bg-[#08101A] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <th className="py-3 px-4">Email Google</th>
                      <th className="py-3 px-4 w-52">Peran</th>
                      <th className="py-3 px-4">Mapping Nama PML (Alokasi)</th>
                      <th className="py-3 px-4 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {allowedEmails.map((entry) => {
                      const draft = emailDrafts[entry.id] || {
                        role: entry.role,
                        officerName: entry.officerName || '',
                      };
                      const isBootstrap =
                        entry.id === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
                      return (
                        <tr key={entry.id}>
                          <td className="py-3 px-4">
                            <div className="font-data font-medium text-slate-900 dark:text-slate-100">
                              {entry.email}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {isBootstrap
                                ? 'Admin Utama (Dilindungi)'
                                : getRoleLabel(entry.role)}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <RoundedSelect
                              disabled={isBootstrap}
                              value={draft.role}
                              onChange={(val) =>
                                setEmailDrafts((prev) => ({
                                  ...prev,
                                  [entry.id]: {
                                    ...draft,
                                    role: val as UserRole,
                                  },
                                }))
                              }
                              ariaLabel="Peran email"
                              options={[
                                { value: 'pml', label: 'PML' },
                                { value: 'supervisor', label: 'Supervisor (Hanya Lihat)' },
                                { value: 'admin', label: 'Admin' },
                              ]}
                            />
                          </td>
                          <td className="py-3 px-4 min-w-[230px]">
                            <RoundedSelect
                              searchable
                              disabled={draft.role !== 'pml'}
                              value={draft.role === 'pml' ? draft.officerName : ''}
                              onChange={(val) =>
                                setEmailDrafts((prev) => ({
                                  ...prev,
                                  [entry.id]: {
                                    ...draft,
                                    officerName: val,
                                  },
                                }))
                              }
                              placeholder={
                                draft.role !== 'pml'
                                  ? 'Tidak perlu mapping'
                                  : knownPmlNames.length > 0
                                  ? 'Pilih nama PML...'
                                  : 'Belum ada PML di dataset'
                              }
                              ariaLabel={`Mapping nama PML untuk ${entry.email}`}
                              className="w-full max-w-xs"
                              options={(() => {
                                const opts: { value: string; label: string; hint?: string }[] = [
                                  {
                                    value: '',
                                    label:
                                      knownPmlNames.length > 0
                                        ? '— Pilih nama PML —'
                                        : 'Belum ada data PML',
                                  },
                                  ...knownPmlNames.map((name) => ({
                                    value: name,
                                    label: name,
                                  })),
                                ];
                                if (
                                  draft.role === 'pml' &&
                                  draft.officerName &&
                                  !knownPmlNames.some(
                                    (n) =>
                                      n.toLowerCase() ===
                                      draft.officerName.toLowerCase()
                                  )
                                ) {
                                  opts.splice(1, 0, {
                                    value: draft.officerName,
                                    label: draft.officerName,
                                    hint: '(tersimpan)',
                                  });
                                }
                                return opts;
                              })()}
                            />
                          </td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {!isBootstrap && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveAllowedEmailRow(entry)}
                                    className="px-3 py-1.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold cursor-pointer"
                                  >
                                    Simpan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteAllowedEmail(entry)}
                                    title="Cabut akses email"
                                    className="p-1.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION 6: ADMIN SQL SCRIPT VAULT (Atom-Style Code Window + Supabase CRUD) */}
      {section === 'sql_scripts' && (
        <SqlScriptsPanel userProfile={userProfile} />
      )}

      {/* Strict 15-Second + Code Confirmation Modal for Quarter Soft/Permanent Delete */}
      <QuarterDeleteModal
        quarter={deleteTarget?.quarter ?? null}
        mode={deleteTarget?.mode ?? 'soft'}
        busy={quarterBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteQuarter}
      />
    </div>
  );
}
