import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  Hash,
  Home,
  Lock,
  MapPin,
  Search,
  Tag,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { exportAnomaliesFile } from '../lib/excelEngine';
import { submitAnomalyDecision } from '../lib/serutiService';
import { promptCsvDelimiter, showToast, veritySwal } from '../lib/swal';
import {
  canEditAnomaly,
  compareAnomaliesByRuta,
  FIELD_LIMITS,
  formatWebSerutiNote,
  getStatusLabel,
  parseDynamicValuePairs,
  stripWebSerutiPrefix,
  type AnomalyGuide,
  type AnomalyRecord,
  type AnomalyStatus,
  type QuarterPeriod,
  type UserProfile,
} from '../types/seruti';
import { parseGuideExplanation } from '../data/officialSerutiGuides';
import { RoundedSelect } from './RoundedSelect';

export interface WorkbenchFilterState {
  search: string;
  pml: string;
  pcl: string;
  anomalyCode: string;
  kecamatan: string;
  nks: string;
  namaKrt: string;
  status: 'all' | AnomalyStatus;
}

interface WorkbenchTabProps {
  quarter: QuarterPeriod | null;
  anomalies: AnomalyRecord[];
  guides: AnomalyGuide[];
  userProfile: UserProfile;
  loading: boolean;
  hasAdminUpdate: boolean;
  onReloadNow: () => Promise<void>;
  onRecordUpdated: (updated: AnomalyRecord) => void;
  filters: WorkbenchFilterState;
  onChangeFilters: (next: WorkbenchFilterState) => void;
}

interface RutaGroup {
  key: string;
  nks: string;
  noRuta: string;
  namaKrt: string;
  kecamatan: string;
  desa: string;
  pmlName: string;
  pplName: string;
  items: AnomalyRecord[];
  selesaiCount: number;
  belumCount: number;
  diperbaikiCount: number;
  dibiarkanCount: number;
}

const RUTA_PAGE_SIZE = 35;

function statusChipClasses(status: AnomalyStatus): string {
  switch (status) {
    case 'diperbaiki':
      return 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300';
    case 'dibiarkan':
      return 'border-amber-200 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300';
    default:
      return 'border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300';
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.focus();
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function WorkbenchTab({
  quarter,
  anomalies,
  guides,
  userProfile,
  loading,
  hasAdminUpdate,
  onReloadNow,
  onRecordUpdated,
  filters,
  onChangeFilters,
}: WorkbenchTabProps) {
  const [page, setPage] = useState(1);
  const [activeRutaKey, setActiveRutaKey] = useState<string | null>(null);
  const [activeAnomalyId, setActiveAnomalyId] = useState<string | null>(null);

  const [decision, setDecision] = useState<'diperbaiki' | 'dibiarkan' | null>(null);
  const [rawNote, setRawNote] = useState('');
  const [saving, setSaving] = useState(false);

  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);

  const guideMap = useMemo(
    () => new Map(guides.map((g) => [g.anomalyCode.toLowerCase(), g])),
    [guides]
  );

  // Separate dropdown option sets for PML, PCL, Kode Anomali, Wilayah, NKS, and Nama KRT
  const filterOptions = useMemo(() => {
    const pmls = new Set<string>();
    const pcls = new Set<string>();
    const codes = new Set<string>();
    const kecs = new Set<string>();
    const nksSet = new Set<string>();
    const krtSet = new Set<string>();

    for (const a of anomalies) {
      if (a.pmlName) pmls.add(a.pmlName);
      if (a.pplName) pcls.add(a.pplName);
      if (a.anomalyCode) codes.add(a.anomalyCode.toUpperCase());
      if (a.kecamatan) kecs.add(a.kecamatan);
      if (a.nks) nksSet.add(a.nks);
      if (a.namaKrt) krtSet.add(a.namaKrt);
    }
    return {
      pmls: Array.from(pmls).sort((a, b) => a.localeCompare(b, 'id')),
      pcls: Array.from(pcls).sort((a, b) => a.localeCompare(b, 'id')),
      codes: Array.from(codes).sort((a, b) =>
        a.localeCompare(b, 'id', { numeric: true })
      ),
      kecs: Array.from(kecs).sort((a, b) => a.localeCompare(b, 'id')),
      nksList: Array.from(nksSet).sort((a, b) =>
        a.localeCompare(b, 'id', { numeric: true })
      ),
      namaKrtList: Array.from(krtSet).sort((a, b) => a.localeCompare(b, 'id')),
    };
  }, [anomalies]);

  // Filter and sort naturally by NKS -> NuRT (1..10) -> Kode Anomali
  const filteredRows = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return anomalies
      .filter((a) => {
        if (filters.status !== 'all' && a.status !== filters.status) return false;
        if (filters.pml && a.pmlName.toLowerCase() !== filters.pml.toLowerCase()) {
          return false;
        }
        if (filters.pcl && a.pplName.toLowerCase() !== filters.pcl.toLowerCase()) {
          return false;
        }
        if (
          filters.anomalyCode &&
          a.anomalyCode.toUpperCase() !== filters.anomalyCode.toUpperCase()
        ) {
          return false;
        }
        if (filters.kecamatan && a.kecamatan !== filters.kecamatan) return false;
        if (filters.nks && a.nks !== filters.nks) return false;
        if (filters.namaKrt && a.namaKrt !== filters.namaKrt) return false;
        if (q) {
          const hay = `${a.nks} ${a.kodeWilayah} ${a.noRuta} ${a.namaKrt} ${a.kecamatan} ${a.desa} ${a.anomalyCode} ${a.anomalyDescription} ${a.variableName} ${a.initialValue} ${a.pmlName} ${a.pplName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(compareAnomaliesByRuta);
  }, [anomalies, filters]);

  // Group filtered anomalies by 1 Ruta (NKS + NuRT), already naturally sorted NKS -> NuRT 1..10
  const rutaGroups = useMemo<RutaGroup[]>(() => {
    const map = new Map<string, RutaGroup>();
    for (const row of filteredRows) {
      const key = `${row.nks}__${row.noRuta}`;
      let group = map.get(key);
      if (!group) {
        group = {
          key,
          nks: row.nks,
          noRuta: row.noRuta,
          namaKrt: row.namaKrt,
          kecamatan: row.kecamatan,
          desa: row.desa,
          pmlName: row.pmlName,
          pplName: row.pplName,
          items: [],
          selesaiCount: 0,
          belumCount: 0,
          diperbaikiCount: 0,
          dibiarkanCount: 0,
        };
        map.set(key, group);
      }
      group.items.push(row);
      if (row.status === 'diperbaiki') {
        group.diperbaikiCount += 1;
        group.selesaiCount += 1;
      } else if (row.status === 'dibiarkan') {
        group.dibiarkanCount += 1;
        group.selesaiCount += 1;
      } else {
        group.belumCount += 1;
      }
    }
    return Array.from(map.values());
  }, [filteredRows]);

  const filteredSummary = useMemo(() => {
    let selesai = 0;
    for (const r of filteredRows) {
      if (r.status !== 'belum_diperiksa') selesai += 1;
    }
    return {
      total: filteredRows.length,
      selesai,
      belum: filteredRows.length - selesai,
      rutaCount: rutaGroups.length,
    };
  }, [filteredRows, rutaGroups.length]);

  const totalPages = Math.max(1, Math.ceil(rutaGroups.length / RUTA_PAGE_SIZE));

  useEffect(() => {
    setPage(1);
    setActiveRutaKey(null);
    setActiveAnomalyId(null);
  }, [filters, quarter?.id]);

  const paginatedRutas = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * RUTA_PAGE_SIZE;
    return rutaGroups.slice(start, start + RUTA_PAGE_SIZE);
  }, [rutaGroups, page, totalPages]);

  const activeRuta = useMemo(
    () => (activeRutaKey ? rutaGroups.find((g) => g.key === activeRutaKey) || null : null),
    [rutaGroups, activeRutaKey]
  );

  const activeRecord = useMemo(() => {
    if (!activeRuta) return null;
    if (activeAnomalyId) {
      const exact = activeRuta.items.find((i) => i.id === activeAnomalyId);
      if (exact) return exact;
    }
    return (
      activeRuta.items.find((i) => i.status === 'belum_diperiksa') ||
      activeRuta.items[0] ||
      null
    );
  }, [activeRuta, activeAnomalyId]);

  const activeRutaPos = activeRuta
    ? rutaGroups.findIndex((g) => g.key === activeRuta.key) + 1
    : 0;

  const activeGuide = activeRecord
    ? guideMap.get(activeRecord.anomalyCode.toLowerCase()) || null
    : null;

  const parsedActiveGuide = useMemo(
    () => (activeGuide ? parseGuideExplanation(activeGuide.anomalyExplanation) : null),
    [activeGuide]
  );

  const dynamicPairs = useMemo(
    () => (activeRecord ? parseDynamicValuePairs(activeRecord.initialValue) : []),
    [activeRecord]
  );

  const editPerm = useMemo(() => {
    if (!activeRecord) return { allowed: false, reason: '' };
    return canEditAnomaly(userProfile, activeRecord, Boolean(quarter?.isLocked));
  }, [userProfile, activeRecord, quarter?.isLocked]);

  const formattedStandardNote = activeRecord
    ? formatWebSerutiNote(activeRecord.anomalyCode, rawNote)
    : '';

  const savedNotesInActiveRuta = useMemo(() => {
    if (!activeRuta) return [];
    return activeRuta.items
      .filter((item) => item.status === 'dibiarkan' && item.confirmationNote.trim())
      .map((item) => item.confirmationNote.trim());
  }, [activeRuta]);

  const syncFormToRecord = (row: AnomalyRecord) => {
    setDecision(
      row.status === 'diperbaiki' || row.status === 'dibiarkan'
        ? row.status
        : null
    );
    setRawNote(stripWebSerutiPrefix(row.anomalyCode, row.confirmationNote || ''));
  };

  const openRuta = (group: RutaGroup, specificAnomaly?: AnomalyRecord) => {
    const target =
      specificAnomaly ||
      group.items.find((i) => i.status === 'belum_diperiksa') ||
      group.items[0];
    if (!target) return;
    setActiveRutaKey(group.key);
    setActiveAnomalyId(target.id);
    syncFormToRecord(target);
  };

  const selectAnomalyInRuta = (row: AnomalyRecord) => {
    setActiveAnomalyId(row.id);
    syncFormToRecord(row);
  };

  const stepRuta = (delta: -1 | 1) => {
    if (!activeRuta || rutaGroups.length === 0) return;
    const currentIdx = rutaGroups.findIndex((g) => g.key === activeRuta.key);
    const nextIdx = Math.min(rutaGroups.length - 1, Math.max(0, currentIdx + delta));
    const nextGroup = rutaGroups[nextIdx];
    if (!nextGroup) return;
    openRuta(nextGroup);
    const targetPage = Math.floor(nextIdx / RUTA_PAGE_SIZE) + 1;
    if (targetPage !== page) setPage(targetPage);
  };

  useEffect(() => {
    if (!activeRutaKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveRutaKey(null);
        setActiveAnomalyId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeRutaKey]);

  const handleChooseDecision = (next: 'diperbaiki' | 'dibiarkan') => {
    if (!editPerm.allowed) return;
    setDecision(next);
    if (next === 'dibiarkan') {
      setTimeout(() => noteInputRef.current?.focus(), 40);
    }
  };

  const handleSaveDecision = async () => {
    if (!activeRecord || !activeRuta || !quarter) return;

    if (!editPerm.allowed) {
      await veritySwal({
        icon: 'info',
        title: 'Mode Lihat Saja',
        text: editPerm.reason || 'Anda tidak memiliki hak edit untuk anomali ini.',
      });
      return;
    }

    if (hasAdminUpdate) {
      const res = await veritySwal({
        icon: 'warning',
        title: 'Ada Pembaruan Data dari Admin',
        text: 'Admin baru saja memperbarui data triwulan ini. Muat ulang data terlebih dahulu agar perubahan Anda tidak tertimpa.',
        confirmButtonText: 'Muat Ulang Data',
        showCancelButton: true,
        cancelButtonText: 'Nanti',
      });
      if (res.isConfirmed) {
        setActiveRutaKey(null);
        setActiveAnomalyId(null);
        await onReloadNow();
      }
      return;
    }

    if (!decision) {
      await veritySwal({
        icon: 'info',
        title: 'Pilih Status Terlebih Dahulu',
        text: 'Silakan pilih status "Diperbaiki" atau "Dibiarkan" sebelum menyimpan konfirmasi.',
      });
      return;
    }

    let finalNoteToStore = '';

    if (decision === 'diperbaiki') {
      const confirmFix = await veritySwal({
        icon: 'question',
        title: 'Pastikan Sudah Diubah di Web SERUTI',
        html: `<div class="text-left text-xs leading-relaxed space-y-2">
          <p>Konfirmasi untuk <strong>NKS ${escapeHtml(activeRecord.nks)} · NuRT ${escapeHtml(activeRecord.noRuta)} · ${escapeHtml(activeRecord.anomalyCode.toUpperCase())}</strong>:</p>
          <p class="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 font-medium">Apakah Anda memastikan nilai anomali ini sudah benar-benar diubah dan diperbaiki langsung pada platform <strong>Web SERUTI</strong>?</p>
        </div>`,
        showCancelButton: true,
        confirmButtonText: 'Ya, Sudah Diubah di Web SERUTI',
        cancelButtonText: 'Belum, Kembali',
      });
      if (!confirmFix.isConfirmed) return;
      finalNoteToStore = '';
    } else {
      const cleanedRaw = rawNote.trim();
      if (cleanedRaw.length < FIELD_LIMITS.NOTE_MIN_DIBIARKAN) {
        await veritySwal({
          icon: 'warning',
          title: 'Catatan Wajib Diisi',
          text: 'Untuk status "Dibiarkan", wajib menuliskan penjelasan lapangan (minimal 3 karakter).',
        });
        noteInputRef.current?.focus();
        return;
      }

      finalNoteToStore = formatWebSerutiNote(activeRecord.anomalyCode, cleanedRaw);

      const confirmKeep = await veritySwal({
        icon: 'info',
        title: 'Konfirmasi & Salin Format Blok Catatan',
        html: `<div class="text-left text-xs leading-relaxed space-y-2.5">
          <p>Catatan Anda telah dikonversi ke format standar blok catatan <strong>Web SERUTI</strong>:</p>
          <div class="p-3 rounded-xl bg-slate-500/10 border border-slate-400/30 font-data text-xs font-semibold break-words select-all">${escapeHtml(finalNoteToStore)}</div>
          <p class="opacity-80">Klik tombol di bawah untuk menyimpan status <strong>Dibiarkan</strong> sekaligus menyalin teks di atas ke clipboard Anda.</p>
        </div>`,
        showCancelButton: true,
        confirmButtonText: 'Simpan & Salin ke Clipboard',
        cancelButtonText: 'Batal',
      });
      if (!confirmKeep.isConfirmed) return;
    }

    setSaving(true);
    try {
      const actorLabel =
        userProfile.officerName?.trim() ||
        userProfile.displayName ||
        userProfile.email;

      await submitAnomalyDecision({
        anomalyId: activeRecord.id,
        status: decision,
        correctedValue: '',
        confirmationNote: finalNoteToStore,
        confirmedBy: actorLabel,
        confirmedByUid: userProfile.uid,
      });

      const patched: AnomalyRecord = {
        ...activeRecord,
        status: decision,
        correctedValue: '',
        confirmationNote: finalNoteToStore,
        confirmedBy: actorLabel,
        confirmedByUid: userProfile.uid,
      };
      onRecordUpdated(patched);

      // Look for the next pending anomaly inside the SAME Ruta so PML never has to close & reopen!
      const nextPendingInSameRuta = activeRuta.items.find(
        (item) => item.id !== activeRecord.id && item.status === 'belum_diperiksa'
      );

      if (decision === 'dibiarkan') {
        const copied = await copyTextToClipboard(finalNoteToStore);
        await veritySwal({
          icon: 'success',
          title: copied ? 'Tersimpan & Sudah Disalin ke Clipboard!' : 'Status Dibiarkan Tersimpan',
          html: `<div class="text-left text-xs leading-relaxed space-y-2">
            <div class="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 font-data text-xs font-semibold break-words select-all">${escapeHtml(finalNoteToStore)}</div>
            <p>${
              copied
                ? 'Teks format catatan sudah berada di <strong>clipboard</strong> dan siap langsung di-<strong>paste (Ctrl+V)</strong> pada blok catatan Web SERUTI.'
                : 'Salin teks di atas secara manual lalu tempelkan pada blok catatan Web SERUTI.'
            }</p>
          </div>`,
          confirmButtonText: nextPendingInSameRuta
            ? `Lanjut ${nextPendingInSameRuta.anomalyCode.toUpperCase()} di Ruta Ini`
            : 'Siap, Selesai',
        });
      } else {
        void showToast(
          'success',
          `NKS ${activeRecord.nks} · NuRT ${activeRecord.noRuta} (${activeRecord.anomalyCode.toUpperCase()}) terkonfirmasi Diperbaiki.`
        );
      }

      if (nextPendingInSameRuta) {
        selectAnomalyInRuta(nextPendingInSameRuta);
      } else if (filters.status === 'belum_diperiksa') {
        // Active Ruta is now completely done under the 'Belum Dikerjakan' filter
        setActiveRutaKey(null);
        setActiveAnomalyId(null);
      }
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Menyimpan Konfirmasi',
        text:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat menyimpan ke Firestore.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopySavedNote = async (note: string, customMsg?: string) => {
    const ok = await copyTextToClipboard(note);
    void showToast(
      ok ? 'success' : 'warning',
      ok
        ? customMsg || 'Format catatan disalin ke clipboard — siap paste di Web SERUTI.'
        : 'Gagal menyalin otomatis, salin teks secara manual.'
    );
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    if (!quarter || filteredRows.length === 0) {
      void showToast('warning', 'Tidak ada baris data untuk diexport.');
      return;
    }
    if (format === 'csv') {
      const delimiter = await promptCsvDelimiter('Pilih Pemisah Kolom Export CSV');
      if (!delimiter) return;
      exportAnomaliesFile(filteredRows, guides, quarter.label, 'csv', delimiter);
      void showToast(
        'success',
        `Export ${filteredRows.length} baris ke .csv (${delimiter === ';' ? 'Titik Koma' : 'Koma'}) berhasil (Format Text).`
      );
      return;
    }
    exportAnomaliesFile(filteredRows, guides, quarter.label, 'xlsx');
    void showToast(
      'success',
      `Export ${filteredRows.length} baris ke .xlsx (Format Text, angka 0 awal terjaga) berhasil.`
    );
  };

  const isSupervisor = userProfile.role === 'supervisor';
  const isPmlUser = userProfile.role === 'pml';

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726]" />
        <div className="h-96 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Row with Chip Summary */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Pemeriksaan Anomali per Rumah Tangga
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 font-data font-semibold text-indigo-700 dark:text-indigo-300">
              <Home className="w-3 h-3" />
              {filteredSummary.rutaCount} Ruta (Urut NKS → NuRT 1–10)
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 font-data font-semibold text-[#0369A1] dark:text-sky-300">
              Sudah Dikerjakan: {filteredSummary.selesai}/{filteredSummary.total}
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 font-data font-semibold text-rose-700 dark:text-rose-300">
              Belum Dikerjakan: {filteredSummary.belum}
            </span>
            {isSupervisor && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] text-slate-600 dark:text-slate-300 font-semibold">
                <Eye className="w-3 h-3 text-indigo-500" />
                Mode Supervisor (Hanya Lihat)
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV (, / ;)
          </button>
          <button
            type="button"
            onClick={() => void handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel (Text)
          </button>
        </div>
      </div>

      {/* Multi-Dimensional Filter Panel with PML, PCL, Kode Anomali, Wilayah, NKS & Nama KRT */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-2.5">
          <div className="xl:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => onChangeFilters({ ...filters, search: e.target.value })}
              placeholder="Cari NKS, NuRT, Nama KRT, kode..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20 focus:border-[#0284C7]"
            />
          </div>

          {/* Primary Dropdown: PML */}
          <RoundedSelect
            className="xl:col-span-3"
            value={filters.pml}
            onChange={(val) => onChangeFilters({ ...filters, pml: val })}
            searchable
            ariaLabel="Filter PML"
            options={[
              { value: '', label: 'Semua PML' },
              ...filterOptions.pmls.map((name) => ({
                value: name,
                label: name,
                hint:
                  isPmlUser &&
                  userProfile.officerName.toLowerCase() === name.toLowerCase()
                    ? '· Anda'
                    : undefined,
              })),
            ]}
          />

          {/* Secondary Dropdown: PCL */}
          <RoundedSelect
            className="xl:col-span-2"
            value={filters.pcl}
            onChange={(val) => onChangeFilters({ ...filters, pcl: val })}
            searchable
            ariaLabel="Filter PCL"
            options={[
              { value: '', label: 'Semua PCL' },
              ...filterOptions.pcls.map((name) => ({ value: name, label: name })),
            ]}
          />

          <RoundedSelect
            className="xl:col-span-3"
            value={filters.anomalyCode}
            onChange={(val) => onChangeFilters({ ...filters, anomalyCode: val })}
            searchable
            ariaLabel="Filter kode anomali"
            options={[
              { value: '', label: 'Semua Kode Anomali' },
              ...filterOptions.codes.map((code) => ({ value: code, label: code })),
            ]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <RoundedSelect
            value={filters.kecamatan}
            onChange={(val) => onChangeFilters({ ...filters, kecamatan: val })}
            searchable
            ariaLabel="Filter wilayah"
            options={[
              { value: '', label: 'Semua Wilayah' },
              ...filterOptions.kecs.map((kec) => ({ value: kec, label: kec })),
            ]}
          />

          <RoundedSelect
            value={filters.nks}
            onChange={(val) => onChangeFilters({ ...filters, nks: val })}
            searchable
            ariaLabel="Filter NKS"
            options={[
              { value: '', label: 'Semua NKS' },
              ...filterOptions.nksList.map((nks) => ({ value: nks, label: `NKS ${nks}` })),
            ]}
          />

          <RoundedSelect
            value={filters.namaKrt}
            onChange={(val) => onChangeFilters({ ...filters, namaKrt: val })}
            searchable
            ariaLabel="Filter Nama KRT"
            options={[
              { value: '', label: 'Semua Nama KRT' },
              ...filterOptions.namaKrtList.map((krt) => ({ value: krt, label: krt })),
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
            {(
              [
                ['all', 'Semua'],
                ['belum_diperiksa', 'Belum Dikerjakan'],
                ['diperbaiki', 'Diperbaiki'],
                ['dibiarkan', 'Dibiarkan'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => onChangeFilters({ ...filters, status: val })}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filters.status === val
                    ? 'bg-[#0284C7] text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isPmlUser && userProfile.officerName && (
              <button
                type="button"
                onClick={() =>
                  onChangeFilters({
                    ...filters,
                    pml:
                      filters.pml.toLowerCase() ===
                      userProfile.officerName.toLowerCase()
                        ? ''
                        : userProfile.officerName,
                  })
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                  filters.pml.toLowerCase() ===
                  userProfile.officerName.toLowerCase()
                    ? 'border-[#0284C7] bg-sky-50 dark:bg-sky-950/40 text-[#0369A1] dark:text-cyan-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                {filters.pml.toLowerCase() === userProfile.officerName.toLowerCase()
                  ? `PML Saya: ${userProfile.officerName} (Klik untuk Lihat Semua PML)`
                  : `Filter PML Saya (${userProfile.officerName})`}
              </button>
            )}
            {(filters.search ||
              filters.pml ||
              filters.pcl ||
              filters.anomalyCode ||
              filters.kecamatan ||
              filters.nks ||
              filters.namaKrt ||
              filters.status !== 'all') && (
              <button
                type="button"
                onClick={() =>
                  onChangeFilters({
                    search: '',
                    pml: '',
                    pcl: '',
                    anomalyCode: '',
                    kecamatan: '',
                    nks: '',
                    namaKrt: '',
                    status: 'all',
                  })
                }
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Per-Ruta Grouped Table Sorted Strictly by NKS -> NuRT (1..10) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] overflow-hidden">
        {paginatedRutas.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Tidak ada ruta anomali pada filter ini
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ubah filter PML/PCL, status, atau klik Reset untuk melihat seluruh data.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-sky-50/60 dark:bg-[#09121F] text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4 text-center whitespace-nowrap">NKS</th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">NuRT</th>
                  <th className="py-3 px-3 whitespace-nowrap">SLS / KRT & Wilayah</th>
                  <th className="py-3 px-3 whitespace-nowrap">Daftar Anomali Ruta (Klik Kode)</th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">Progres Ruta</th>
                  <th className="py-3 px-3 whitespace-nowrap">PML & PCL</th>
                  <th className="py-3 px-4 text-center whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {paginatedRutas.map((group) => {
                  const firstItem = group.items[0];
                  const perm = canEditAnomaly(
                    userProfile,
                    firstItem,
                    Boolean(quarter?.isLocked)
                  );
                  const allDone = group.belumCount === 0;
                  const rutaNotes = group.items
                    .filter((i) => i.status === 'dibiarkan' && i.confirmationNote.trim())
                    .map((i) => i.confirmationNote.trim());

                  return (
                    <tr
                      key={group.key}
                      onClick={() => openRuta(group)}
                      className="hover:bg-sky-50/45 dark:hover:bg-slate-800/45 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-data text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                          {group.nks}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/70 font-data text-xs font-bold text-[#0369A1] dark:text-cyan-300">
                          {group.noRuta}
                        </span>
                      </td>
                      <td className="py-3 px-3 min-w-[180px]">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {group.namaKrt}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {group.kecamatan} · {group.desa}
                        </div>
                      </td>
                      <td className="py-3 px-3 min-w-[240px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {group.items.map((item) => {
                            const pairs = parseDynamicValuePairs(item.initialValue);
                            const artChip = pairs.find((p) =>
                              /^r301$/i.test(p.key)
                            );
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openRuta(group, item);
                                }}
                                title={`${item.anomalyCode.toUpperCase()} · ${getStatusLabel(item.status)} · ${item.initialValue}`}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-data text-[11px] font-semibold transition-transform hover:scale-[1.03] cursor-pointer ${statusChipClasses(
                                  item.status
                                )}`}
                              >
                                <span>{item.anomalyCode.toUpperCase()}</span>
                                {artChip && (
                                  <span className="opacity-75 text-[10px]">
                                    (ART {artChip.value})
                                  </span>
                                )}
                                {item.status !== 'belum_diperiksa' && (
                                  <Check className="w-3 h-3" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                        {rutaNotes.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleCopySavedNote(
                                rutaNotes.join('\n'),
                                `${rutaNotes.length} catatan blok Web SERUTI untuk NuRT ${group.noRuta} disalin ke clipboard.`
                              );
                            }}
                            className="mt-1.5 inline-flex items-center gap-1 text-[10.5px] font-medium text-[#0284C7] dark:text-cyan-400 hover:underline cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            Salin {rutaNotes.length > 1 ? `Semua (${rutaNotes.length}) ` : ''}Catatan Ruta
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border font-data text-[11px] font-bold ${
                            allDone
                              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {group.selesaiCount}/{group.items.length}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {group.pmlName}
                          </span>
                          {!perm.allowed && (
                            <span
                              title={perm.reason}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-500 dark:text-slate-400"
                            >
                              <Eye className="w-2.5 h-2.5" />
                              Lihat
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          PCL: {group.pplName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openRuta(group);
                          }}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                            perm.allowed
                              ? 'border-sky-200 dark:border-sky-700/80 bg-sky-50 dark:bg-sky-950/40 hover:bg-[#0284C7] hover:text-white hover:border-[#0284C7] dark:hover:bg-sky-600 text-[#0369A1] dark:text-cyan-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {perm.allowed ? 'Periksa Ruta' : 'Lihat Detail'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Client Pagination */}
        {rutaGroups.length > RUTA_PAGE_SIZE && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#09121F] flex items-center justify-between gap-4 text-xs">
            <span className="font-data text-slate-500 dark:text-slate-400">
              Halaman {Math.min(page, totalPages)} / {totalPages} · {rutaGroups.length} ruta ({filteredRows.length} anomali)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] disabled:opacity-40 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] disabled:opacity-40 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Auto-Sized Zero-Scroll Per-Ruta Multi-Anomaly Examination Popup */}
      {activeRuta && activeRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/60 backdrop-blur-[2px]"
          onClick={() => {
            setActiveRutaKey(null);
            setActiveAnomalyId(null);
          }}
        >
          <div
            className="w-[96vw] max-w-5xl max-h-[95dvh] rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#F5FAFD] dark:bg-[#08101A] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Row 1: Ruta Header + Prev/Next Ruta Switcher */}
            <div className="px-4 sm:px-5 py-3 bg-white dark:bg-[#0D1726] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 font-data text-[11px] font-bold text-slate-800 dark:text-slate-200">
                  <Hash className="w-3 h-3 text-slate-400" />
                  NKS {activeRuta.nks}
                </span>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 font-data text-[11px] font-bold text-[#0369A1] dark:text-cyan-300">
                  NuRT {activeRuta.noRuta}
                </span>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate max-w-[240px] sm:max-w-[340px]">
                  {activeRuta.namaKrt}
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 font-data text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {activeRuta.selesaiCount}/{activeRuta.items.length} selesai
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => stepRuta(-1)}
                  disabled={activeRutaPos <= 1}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 text-slate-700 dark:text-slate-200 cursor-pointer"
                  title="Ruta sebelumnya"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-data text-xs font-semibold text-slate-600 dark:text-slate-300 px-1.5">
                  Ruta {activeRutaPos}/{rutaGroups.length}
                </span>
                <button
                  type="button"
                  onClick={() => stepRuta(1)}
                  disabled={activeRutaPos >= rutaGroups.length}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 text-slate-700 dark:text-slate-200 cursor-pointer"
                  title="Ruta berikutnya"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveRutaKey(null);
                    setActiveAnomalyId(null);
                  }}
                  className="p-1.5 ml-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Tutup popup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Row 2: Per-Ruta Multi-Anomaly Switcher Strip (Finish all anomalies of 1 Ruta without closing!) */}
            <div className="px-4 sm:px-5 py-2 bg-slate-50/90 dark:bg-[#0A1320] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                  Anomali di Ruta ini ({activeRuta.items.length}):
                </span>
                {activeRuta.items.map((item) => {
                  const isSelected = item.id === activeRecord.id;
                  const pairs = parseDynamicValuePairs(item.initialValue);
                  const artChip = pairs.find((p) => /^r301$/i.test(p.key));
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectAnomalyInRuta(item)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-data text-[11px] font-semibold transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#0284C7] border-[#0284C7] text-white shadow-xs'
                          : statusChipClasses(item.status)
                      }`}
                    >
                      <Tag className="w-3 h-3" />
                      <span>{item.anomalyCode.toUpperCase()}</span>
                      {artChip && (
                        <span className="opacity-85 text-[10px]">
                          ART {artChip.value}
                        </span>
                      )}
                      {item.status !== 'belum_diperiksa' && (
                        <Check className="w-3 h-3" />
                      )}
                    </button>
                  );
                })}
              </div>

              {savedNotesInActiveRuta.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    void handleCopySavedNote(
                      savedNotesInActiveRuta.join('\n'),
                      `${savedNotesInActiveRuta.length} catatan blok Web SERUTI untuk Ruta ini disalin ke clipboard.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-[11px] font-semibold text-[#0369A1] dark:text-cyan-300 transition-colors cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Salin Semua Catatan Ruta ({savedNotesInActiveRuta.length})
                </button>
              )}
            </div>

            {/* Compact 2-Column Body — Auto-Sized to Fit Viewport Without Scroll */}
            <div className="p-3.5 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-3.5 overflow-y-auto lg:overflow-visible">
              {/* LEFT COLUMN: Metadata Chips + Dynamic Column Values (Q16 & Future Anomalies) + Official Guide */}
              <div className="lg:col-span-6 flex flex-col gap-3 min-w-0">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      <MapPin className="w-3 h-3 text-[#0284C7] dark:text-cyan-400" />
                      {activeRecord.kecamatan} · {activeRecord.desa}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 text-[11px] font-semibold text-[#0369A1] dark:text-sky-300">
                      <User className="w-3 h-3" />
                      PML: {activeRecord.pmlName}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      PCL: {activeRecord.pplName}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${statusChipClasses(
                        activeRecord.status
                      )}`}
                    >
                      {getStatusLabel(activeRecord.status)}
                    </span>
                  </div>

                  {/* Dynamic Column Chips (e.g. Q16: r301=3, r306=21, r307=8, r456k3=0 or any future columns!) */}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    {dynamicPairs.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {dynamicPairs.map((pair, idx) => (
                          <span
                            key={`${pair.key}-${idx}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 font-data text-[11px]"
                          >
                            <span className="font-semibold text-rose-700 dark:text-rose-300">
                              {pair.key}:
                            </span>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {pair.value}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 font-data text-[11px] font-semibold text-[#0369A1] dark:text-sky-300">
                          {activeRecord.variableName}
                        </span>
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 font-data text-xs font-bold text-rose-700 dark:text-rose-300">
                          {activeRecord.initialValue}
                        </span>
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                    {activeRecord.anomalyDescription}
                  </p>
                </div>

                {/* Official Guide */}
                <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-[#EFF9FF] dark:bg-[#0C1D2E] p-3.5 space-y-2 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#0369A1] dark:text-cyan-300">
                      <BookOpen className="w-3.5 h-3.5" />
                      Keterangan & Instruksi Resmi ({activeRecord.anomalyCode.toUpperCase()})
                    </div>
                    {activeGuide?.anomalyCategory && (
                      <span className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-[#08101A] border border-sky-200/80 dark:border-sky-800/60 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                        {activeGuide.anomalyCategory}
                      </span>
                    )}
                  </div>
                  {activeGuide && parsedActiveGuide ? (
                    <div className="space-y-2 text-[11.5px] leading-snug max-h-[25dvh] overflow-y-auto pr-1">
                      {parsedActiveGuide.validationRule && (
                        <div className="rounded-lg border border-sky-200/90 dark:border-sky-800/70 bg-white/85 dark:bg-[#08101A] px-2.5 py-1.5">
                          <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#0369A1] dark:text-sky-400">
                            Rule / Logika Validasi
                          </span>
                          <code className="font-data text-[11px] font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {parsedActiveGuide.validationRule}
                          </code>
                        </div>
                      )}
                      <p className="text-slate-700 dark:text-slate-200">
                        <strong className="text-slate-900 dark:text-white">
                          Keterangan:
                        </strong>{' '}
                        {parsedActiveGuide.explanation}
                      </p>
                      <div className="pt-1.5 border-t border-sky-200/80 dark:border-sky-800/60 text-slate-800 dark:text-slate-200 whitespace-pre-line">
                        <strong className="block mb-0.5 text-slate-900 dark:text-white">
                          Instruksi Perbaikan:
                        </strong>
                        {activeGuide.repairInstruction}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Belum ada panduan instruksi untuk kode{' '}
                      <span className="font-data font-semibold">
                        {activeRecord.anomalyCode.toUpperCase()}
                      </span>
                      . Admin dapat menambahkannya di menu Kamus Anomali.
                    </p>
                  )}
                </div>
              </div>

              {/* RIGHT COLUMN: Role & Ownership-Protected 2-Status Confirmation Panel */}
              <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-3.5 flex flex-col justify-between gap-3">
                <div className="space-y-3">
                  {!editPerm.allowed && (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-3 py-2.5 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                      <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{editPerm.reason}</span>
                    </div>
                  )}

                  {/* Status Decision Cards */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={!editPerm.allowed}
                      onClick={() => handleChooseDecision('diperbaiki')}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                        decision === 'diperbaiki'
                          ? 'border-emerald-600 dark:border-emerald-400 bg-emerald-50 dark:bg-emerald-950/45'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                          Diperbaiki
                        </span>
                        {decision === 'diperbaiki' && (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        Sudah diubah di Web SERUTI
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={!editPerm.allowed}
                      onClick={() => handleChooseDecision('dibiarkan')}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                        decision === 'dibiarkan'
                          ? 'border-amber-500 dark:border-amber-400 bg-amber-50 dark:bg-amber-950/45'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                          Dibiarkan
                        </span>
                        {decision === 'dibiarkan' && (
                          <Check className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        Wajib catatan & auto-format
                      </p>
                    </button>
                  </div>

                  {decision === null ? (
                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-[#08101A] p-4 space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                        <AlertCircle className="w-4 h-4 text-[#0284C7] dark:text-sky-400 shrink-0" />
                        Belum Ada Status Dipilih
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        Silakan pilih <strong className="text-emerald-700 dark:text-emerald-300">Diperbaiki</strong> jika nilai sudah diubah di Web SERUTI, atau pilih <strong className="text-amber-700 dark:text-amber-300">Dibiarkan</strong> jika sesuai kondisi lapangan untuk membuat format blok catatan otomatis.
                      </p>
                    </div>
                  ) : decision === 'diperbaiki' ? (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-[#0B221B] p-4 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        Tidak Perlu Mengisi Catatan
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        Perubahan dan perbaikan isian dilakukan langsung pada platform{' '}
                        <strong className="text-slate-900 dark:text-white">
                          Web SERUTI
                        </strong>
                        . Klik tombol <strong>Simpan Konfirmasi</strong> setelah Anda memastikan nilai sudah diperbaiki di Web SERUTI.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            Alasan / Penjelasan Lapangan{' '}
                            <span className="text-rose-600 dark:text-rose-400 font-bold">
                              (Wajib)
                            </span>
                          </label>
                          <span className="font-data text-[10px] text-slate-400">
                            {rawNote.length}/{FIELD_LIMITS.NOTE_MAX - 30}
                          </span>
                        </div>
                        <textarea
                          ref={noteInputRef}
                          rows={3}
                          disabled={!editPerm.allowed}
                          maxLength={FIELD_LIMITS.NOTE_MAX - 30}
                          value={rawNote}
                          onChange={(e) => setRawNote(e.target.value)}
                          placeholder="Contoh: memang tidak ada ruta yang masih bersekolah"
                          className={`w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-[#08101A] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 resize-none disabled:opacity-60 ${
                            rawNote.trim().length < FIELD_LIMITS.NOTE_MIN_DIBIARKAN
                              ? 'border-amber-400 dark:border-amber-500'
                              : 'border-slate-200 dark:border-slate-700'
                          }`}
                        />
                        {editPerm.allowed &&
                          rawNote.trim().length < FIELD_LIMITS.NOTE_MIN_DIBIARKAN && (
                            <p className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              Minimal 3 karakter untuk mengonversi ke format blok catatan Web SERUTI.
                            </p>
                          )}
                      </div>

                      <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-[#EFF9FF] dark:bg-[#0C1D2E] p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#0369A1] dark:text-cyan-300">
                            Format Blok Catatan Web SERUTI (Siap Copas)
                          </span>
                          {formattedStandardNote && (
                            <button
                              type="button"
                              onClick={() => void handleCopySavedNote(formattedStandardNote)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] dark:text-cyan-400 hover:underline cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              Salin
                            </button>
                          )}
                        </div>
                        <p className="font-data text-xs font-semibold text-slate-900 dark:text-white break-words">
                          {formattedStandardNote ||
                            `#${activeRecord.anomalyCode.toUpperCase()} : (ketik penjelasan di atas)`}
                        </p>
                      </div>
                    </div>
                  )}

                  {activeRecord.confirmedBy && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Terakhir dikonfirmasi oleh{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {activeRecord.confirmedBy}
                      </strong>
                    </p>
                  )}
                </div>

                {/* Action Footer */}
                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveRutaKey(null);
                      setActiveAnomalyId(null);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Tutup
                  </button>
                  {editPerm.allowed && (
                    <button
                      type="button"
                      disabled={saving || !decision}
                      onClick={() => void handleSaveDecision()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {saving
                        ? 'Menyimpan...'
                        : !decision
                        ? 'Pilih Status Terlebih Dahulu'
                        : decision === 'dibiarkan'
                        ? 'Simpan & Salin Format Catatan'
                        : 'Simpan Konfirmasi Diperbaiki'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
