import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FileSpreadsheet,
  Info,
  Layers,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import type {
  AnomalyGuide,
  AnomalyRecord,
  OfficerAllocation,
  QuarterPeriod,
} from '../types/seruti';

interface OverviewTabProps {
  quarter: QuarterPeriod | null;
  anomalies: AnomalyRecord[];
  allocations: OfficerAllocation[];
  guides: AnomalyGuide[];
  loading: boolean;
  isAdmin: boolean;
  onJumpToWorkbench: (filters: {
    pml?: string;
    pcl?: string;
    nks?: string;
    anomalyCode?: string;
    kecamatan?: string;
    status?: 'all' | 'belum_diperiksa' | 'diperbaiki' | 'dibiarkan';
  }) => void;
  onGoToAdmin: () => void;
}

const ANOMALY_PALETTE = [
  {
    bar: 'bg-sky-600 dark:bg-sky-500',
    swatch: 'bg-sky-600 dark:bg-sky-500',
    text: 'text-white',
  },
  {
    bar: 'bg-indigo-600 dark:bg-indigo-500',
    swatch: 'bg-indigo-600 dark:bg-indigo-500',
    text: 'text-white',
  },
  {
    bar: 'bg-emerald-600 dark:bg-emerald-500',
    swatch: 'bg-emerald-600 dark:bg-emerald-500',
    text: 'text-white',
  },
  {
    bar: 'bg-amber-400 dark:bg-amber-400',
    swatch: 'bg-amber-400 dark:bg-amber-400',
    text: 'text-amber-950',
  },
  {
    bar: 'bg-rose-600 dark:bg-rose-500',
    swatch: 'bg-rose-600 dark:bg-rose-500',
    text: 'text-white',
  },
  {
    bar: 'bg-violet-600 dark:bg-violet-500',
    swatch: 'bg-violet-600 dark:bg-violet-500',
    text: 'text-white',
  },
  {
    bar: 'bg-teal-600 dark:bg-teal-500',
    swatch: 'bg-teal-600 dark:bg-teal-500',
    text: 'text-white',
  },
  {
    bar: 'bg-orange-500 dark:bg-orange-500',
    swatch: 'bg-orange-500 dark:bg-orange-500',
    text: 'text-white',
  },
  {
    bar: 'bg-cyan-400 dark:bg-cyan-400',
    swatch: 'bg-cyan-400 dark:bg-cyan-400',
    text: 'text-cyan-950',
  },
  {
    bar: 'bg-fuchsia-600 dark:bg-fuchsia-500',
    swatch: 'bg-fuchsia-600 dark:bg-fuchsia-500',
    text: 'text-white',
  },
  {
    bar: 'bg-lime-400 dark:bg-lime-400',
    swatch: 'bg-lime-400 dark:bg-lime-400',
    text: 'text-lime-950',
  },
  {
    bar: 'bg-slate-600 dark:bg-slate-500',
    swatch: 'bg-slate-600 dark:bg-slate-500',
    text: 'text-white',
  },
] as const;

const ALLOC_PAGE_SIZE = 10;

function normalizeNksKey(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const stripped = trimmed.replace(/^0+/, '');
  return stripped || '0';
}

interface OfficerStats {
  name: string;
  total: number;
  diperbaiki: number;
  dibiarkan: number;
  belum: number;
  selesai: number;
  pct: number;
}

export function OverviewTab({
  quarter,
  anomalies,
  allocations,
  guides,
  loading,
  isAdmin,
  onJumpToWorkbench,
  onGoToAdmin,
}: OverviewTabProps) {
  const [officerGroupBy, setOfficerGroupBy] = useState<'pml' | 'pcl'>('pml');
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const [allocQuery, setAllocQuery] = useState('');
  const [allocPage, setAllocPage] = useState(1);

  const guideMap = useMemo(
    () => new Map(guides.map((g) => [g.anomalyCode.toLowerCase(), g])),
    [guides]
  );

  const summary = useMemo(() => {
    const total = anomalies.length;
    let diperbaiki = 0;
    let dibiarkan = 0;
    let belum = 0;

    for (const a of anomalies) {
      if (a.status === 'diperbaiki') diperbaiki += 1;
      else if (a.status === 'dibiarkan') dibiarkan += 1;
      else belum += 1;
    }

    const selesai = diperbaiki + dibiarkan;
    const pct = total > 0 ? Math.round((selesai / total) * 1000) / 10 : 0;
    const diperbaikiPct = total > 0 ? Math.round((diperbaiki / total) * 1000) / 10 : 0;
    const dibiarkanPct = total > 0 ? Math.round((dibiarkan / total) * 1000) / 10 : 0;
    const belumPct = total > 0 ? Math.round((belum / total) * 1000) / 10 : 0;

    return {
      total,
      diperbaiki,
      dibiarkan,
      belum,
      selesai,
      pct,
      diperbaikiPct,
      dibiarkanPct,
      belumPct,
    };
  }, [anomalies]);

  const officerRows = useMemo<OfficerStats[]>(() => {
    const map = new Map<string, OfficerStats>();
    for (const a of anomalies) {
      const rawName = officerGroupBy === 'pcl' ? a.pplName : a.pmlName;
      const name = rawName?.trim() || 'Belum Dialokasikan';
      const entry = map.get(name) || {
        name,
        total: 0,
        diperbaiki: 0,
        dibiarkan: 0,
        belum: 0,
        selesai: 0,
        pct: 0,
      };
      entry.total += 1;
      if (a.status === 'diperbaiki') {
        entry.diperbaiki += 1;
        entry.selesai += 1;
      } else if (a.status === 'dibiarkan') {
        entry.dibiarkan += 1;
        entry.selesai += 1;
      } else {
        entry.belum += 1;
      }
      map.set(name, entry);
    }

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        pct: item.total > 0 ? Math.round((item.selesai / item.total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.belum - a.belum || b.total - a.total || a.name.localeCompare(b.name));
  }, [anomalies, officerGroupBy]);

  const anomalyCodeLegend = useMemo(() => {
    const map = new Map<
      string,
      {
        code: string;
        category: string;
        total: number;
      }
    >();
    for (const a of anomalies) {
      const code = (a.anomalyCode || 'LAINNYA').toUpperCase();
      const guide = guideMap.get(code.toLowerCase());
      const existing = map.get(code) || {
        code,
        category: guide?.anomalyCategory || a.anomalyCategory || 'Validasi SERUTI',
        total: 0,
      };
      existing.total += 1;
      map.set(code, existing);
    }

    return Array.from(map.values())
      .sort((a, b) => b.total - a.total || a.code.localeCompare(b.code, undefined, { numeric: true }))
      .map((item, idx) => ({
        ...item,
        palette: ANOMALY_PALETTE[idx % ANOMALY_PALETTE.length],
      }));
  }, [anomalies, guideMap]);

  const codeOrderIndex = useMemo(
    () => new Map(anomalyCodeLegend.map((item, idx) => [item.code, idx])),
    [anomalyCodeLegend]
  );

  const codePaletteMap = useMemo(
    () => new Map(anomalyCodeLegend.map((item) => [item.code, item])),
    [anomalyCodeLegend]
  );

  const officerByAnomalyCode = useMemo(() => {
    const map = new Map<string, { name: string; total: number; counts: Map<string, number> }>();
    for (const a of anomalies) {
      const rawName = officerGroupBy === 'pcl' ? a.pplName : a.pmlName;
      const name = rawName?.trim() || 'Belum Dialokasikan';
      const code = (a.anomalyCode || 'LAINNYA').toUpperCase();
      const entry = map.get(name) || { name, total: 0, counts: new Map<string, number>() };
      entry.total += 1;
      entry.counts.set(code, (entry.counts.get(code) || 0) + 1);
      map.set(name, entry);
    }

    return Array.from(map.values())
      .map((entry) => {
        const segments = Array.from(entry.counts.entries())
          .sort(
            (a, b) =>
              (codeOrderIndex.get(a[0]) ?? 999) - (codeOrderIndex.get(b[0]) ?? 999)
          )
          .map(([code, count]) => {
            const meta = codePaletteMap.get(code);
            return {
              code,
              count,
              category: meta?.category || 'Validasi SERUTI',
              palette: meta?.palette || ANOMALY_PALETTE[0],
            };
          });
        return {
          name: entry.name,
          total: entry.total,
          segments,
        };
      })
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [anomalies, officerGroupBy, codeOrderIndex, codePaletteMap]);

  const maxOfficerTotal = Math.max(1, ...officerByAnomalyCode.map((row) => row.total));

  const anomalyCountByNks = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of anomalies) {
      const key = normalizeNksKey(a.nks);
      if (!key) continue;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [anomalies]);

  const filteredAllocations = useMemo(() => {
    const q = allocQuery.trim().toLowerCase();
    const list = allocations.filter((item) => {
      if (!q) return true;
      return (
        item.nks.toLowerCase().includes(q) ||
        item.kodeWilayah.toLowerCase().includes(q) ||
        item.kecamatan.toLowerCase().includes(q) ||
        item.desa.toLowerCase().includes(q) ||
        item.pplCode.toLowerCase().includes(q) ||
        item.pmlName.toLowerCase().includes(q) ||
        item.pplName.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      const aCount = anomalyCountByNks.get(normalizeNksKey(a.nks)) || 0;
      const bCount = anomalyCountByNks.get(normalizeNksKey(b.nks)) || 0;
      return bCount - aCount || a.nks.localeCompare(b.nks, undefined, { numeric: true });
    });
  }, [allocations, allocQuery, anomalyCountByNks]);

  const totalAllocPages = Math.max(1, Math.ceil(filteredAllocations.length / ALLOC_PAGE_SIZE));
  const safeAllocPage = Math.min(allocPage, totalAllocPages);
  const paginatedAllocations = useMemo(() => {
    const start = (safeAllocPage - 1) * ALLOC_PAGE_SIZE;
    return filteredAllocations.slice(start, start + ALLOC_PAGE_SIZE);
  }, [filteredAllocations, safeAllocPage]);

  const kecamatanBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; total: number; selesai: number; belum: number }>();
    for (const a of anomalies) {
      const name = a.kecamatan?.trim() || 'Tanpa Wilayah';
      const item = map.get(name) || { name, total: 0, selesai: 0, belum: 0 };
      item.total += 1;
      if (a.status === 'belum_diperiksa') item.belum += 1;
      else item.selesai += 1;
      map.set(name, item);
    }
    return Array.from(map.values())
      .sort((a, b) => b.belum - a.belum || b.total - a.total)
      .slice(0, 10);
  }, [anomalies]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-32 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726]"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="h-76 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726]" />
          <div className="h-76 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726]" />
        </div>
      </div>
    );
  }

  if (!quarter) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-12 text-center space-y-4">
        <Layers className="w-8 h-8 text-[#0284C7] dark:text-cyan-400 mx-auto" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Belum Ada Periode Triwulan Aktif
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
          {isAdmin
            ? 'Buat periode Triwulan I, II, III, atau IV pertama di Halaman Admin untuk mulai mengunggah alokasi dan tarikan anomali SERUTI.'
            : 'Menunggu Admin mengaktifkan periode triwulan berjalan dan mengunggah data anomali SERUTI.'}
        </p>
        {isAdmin && (
          <button
            type="button"
            onClick={onGoToAdmin}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Buka Halaman Admin
            <ArrowUpRight className="w-4 h-4" />
          </button>
        )}
      </div>
    );
  }

  if (anomalies.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-12 text-center space-y-5">
        <FileSpreadsheet className="w-8 h-8 text-[#0284C7] dark:text-cyan-400 mx-auto" />
        <div className="space-y-1.5">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Data Anomali {quarter.label} Masih Kosong
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
            {isAdmin
              ? 'Unggah file Alokasi Petugas (NKS), Query Result Tarikan Anomali, dan Keterangan & Instruksi Perbaikan melalui Halaman Admin.'
              : 'Admin belum mengunggah tarikan anomali untuk triwulan ini.'}
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={onGoToAdmin}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Upload Data di Halaman Admin
            <ArrowUpRight className="w-4 h-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Rekap Anomali & Progres Penyelesaian
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg border border-sky-200 dark:border-cyan-800 bg-sky-50 dark:bg-cyan-950/40 text-[#0369A1] dark:text-cyan-300 font-semibold">
              {quarter.label}
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] font-data text-slate-700 dark:text-slate-200 font-semibold">
              Capaian {summary.selesai}/{summary.total} ({summary.pct.toFixed(1)}%)
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-data text-[11px] text-slate-500 dark:text-slate-400">
              v{quarter.dataVersion}
            </span>
          </div>
        </div>
      </div>

      {/* 5 Clean Flat High-Contrast KPI Cards (Crisp in BOTH Light & Dark Modes — Zero Gradient Streak) */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {/* 1. Total Anomali */}
        <button
          type="button"
          onClick={() => onJumpToWorkbench({ status: 'all' })}
          className="relative overflow-hidden text-left rounded-2xl border border-indigo-200 dark:border-indigo-500/35 bg-[#F5F7FF] dark:bg-[#11192E] p-4 sm:p-5 min-h-[122px] flex flex-col justify-between hover:border-indigo-300 dark:hover:border-indigo-400/60 transition-colors cursor-pointer"
        >
          <span className="text-[11px] font-bold tracking-wider uppercase text-indigo-700 dark:text-indigo-300 relative z-10">
            TOTAL ANOMALI
          </span>
          <div className="relative z-10 flex items-baseline flex-wrap gap-x-1.5 mt-3">
            <span className="font-data text-2xl sm:text-3xl font-bold text-indigo-800 dark:text-indigo-100 tracking-tight">
              {summary.total.toLocaleString('id-ID')}
            </span>
          </div>
          <Info className="w-16 h-16 text-indigo-500 opacity-[0.12] dark:opacity-[0.15] absolute -bottom-3 -right-2 pointer-events-none" />
        </button>

        {/* 2. Sudah Dikerjakan */}
        <button
          type="button"
          onClick={() => onJumpToWorkbench({ status: 'all' })}
          className="relative overflow-hidden text-left rounded-2xl border border-sky-200 dark:border-sky-500/35 bg-[#EFF9FF] dark:bg-[#0C1D2E] p-4 sm:p-5 min-h-[122px] flex flex-col justify-between hover:border-sky-300 dark:hover:border-sky-400/60 transition-colors cursor-pointer"
        >
          <span className="text-[11px] font-bold tracking-wider uppercase text-[#0369A1] dark:text-sky-300 relative z-10">
            SUDAH DIKERJAKAN
          </span>
          <div className="relative z-10 mt-2">
            <div className="font-data text-2xl sm:text-3xl font-bold text-[#0369A1] dark:text-sky-100 tracking-tight leading-tight">
              {summary.selesai.toLocaleString('id-ID')}
              <span className="text-base sm:text-lg font-semibold text-sky-600/70 dark:text-sky-400/80">
                /{summary.total.toLocaleString('id-ID')}
              </span>
            </div>
            <div className="font-data text-xs font-bold text-[#0284C7] dark:text-cyan-300 mt-0.5">
              ({summary.pct.toFixed(1)}%)
            </div>
          </div>
          <ClipboardCheck className="w-16 h-16 text-sky-500 opacity-[0.12] dark:opacity-[0.15] absolute -bottom-2.5 -right-2 pointer-events-none" />
        </button>

        {/* 3. Diperbaiki */}
        <button
          type="button"
          onClick={() => onJumpToWorkbench({ status: 'diperbaiki' })}
          className="relative overflow-hidden text-left rounded-2xl border border-emerald-200 dark:border-emerald-500/35 bg-[#EEFCF5] dark:bg-[#0B221B] p-4 sm:p-5 min-h-[122px] flex flex-col justify-between hover:border-emerald-300 dark:hover:border-emerald-400/60 transition-colors cursor-pointer"
        >
          <span className="text-[11px] font-bold tracking-wider uppercase text-emerald-700 dark:text-emerald-300 relative z-10">
            DIPERBAIKI
          </span>
          <div className="relative z-10 flex items-baseline flex-wrap gap-x-1.5 mt-3">
            <span className="font-data text-2xl sm:text-3xl font-bold text-emerald-800 dark:text-emerald-100 tracking-tight">
              {summary.diperbaiki.toLocaleString('id-ID')}
            </span>
            <span className="font-data text-xs font-bold text-emerald-600 dark:text-emerald-300">
              ({summary.diperbaikiPct.toFixed(1)}%)
            </span>
          </div>
          <CheckCircle2 className="w-16 h-16 text-emerald-500 opacity-[0.13] dark:opacity-[0.15] absolute -bottom-3 -right-2 pointer-events-none" />
        </button>

        {/* 4. Dibiarkan */}
        <button
          type="button"
          onClick={() => onJumpToWorkbench({ status: 'dibiarkan' })}
          className="relative overflow-hidden text-left rounded-2xl border border-amber-200 dark:border-amber-500/35 bg-[#FFFBEB] dark:bg-[#231B0E] p-4 sm:p-5 min-h-[122px] flex flex-col justify-between hover:border-amber-300 dark:hover:border-amber-400/60 transition-colors cursor-pointer"
        >
          <span className="text-[11px] font-bold tracking-wider uppercase text-amber-700 dark:text-amber-300 relative z-10">
            DIBIARKAN
          </span>
          <div className="relative z-10 flex items-baseline flex-wrap gap-x-1.5 mt-3">
            <span className="font-data text-2xl sm:text-3xl font-bold text-amber-800 dark:text-amber-100 tracking-tight">
              {summary.dibiarkan.toLocaleString('id-ID')}
            </span>
            <span className="font-data text-xs font-bold text-amber-600 dark:text-amber-300">
              ({summary.dibiarkanPct.toFixed(1)}%)
            </span>
          </div>
          <FileCheck2 className="w-16 h-16 text-amber-500 opacity-[0.14] dark:opacity-[0.15] absolute -bottom-2.5 -right-2 pointer-events-none" />
        </button>

        {/* 5. Belum Dikerjakan */}
        <button
          type="button"
          onClick={() => onJumpToWorkbench({ status: 'belum_diperiksa' })}
          className="col-span-2 md:col-span-1 relative overflow-hidden text-left rounded-2xl border border-rose-200 dark:border-rose-500/35 bg-[#FFF2F4] dark:bg-[#26121A] p-4 sm:p-5 min-h-[122px] flex flex-col justify-between hover:border-rose-300 dark:hover:border-rose-400/60 transition-colors cursor-pointer"
        >
          <span className="text-[11px] font-bold tracking-wider uppercase text-rose-700 dark:text-rose-300 relative z-10">
            BELUM DIKERJAKAN
          </span>
          <div className="relative z-10 flex items-baseline flex-wrap gap-x-1.5 mt-3">
            <span className="font-data text-2xl sm:text-3xl font-bold text-rose-800 dark:text-rose-100 tracking-tight">
              {summary.belum.toLocaleString('id-ID')}
            </span>
            <span className="font-data text-xs font-bold text-rose-600 dark:text-rose-300">
              ({summary.belumPct.toFixed(1)}%)
            </span>
          </div>
          <Clock className="w-16 h-16 text-rose-500 opacity-[0.13] dark:opacity-[0.15] absolute -bottom-3 -right-2 pointer-events-none" />
        </button>
      </section>

      {/* Charts Row: 100% Officer Progress + Horizontal Stacked Anomaly Types by Officer */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Stacked Bar Chart 1: Progres Petugas (100% Uniform Height, High-Contrast Labels) */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Grafik Batang Progres Petugas (100%)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Proporsi 100% seluruh {officerRows.length} {officerGroupBy.toUpperCase()} · capaian di atas &amp; jumlah kasus di dalam segmen
                {officerRows.length > 7 ? ' · geser ke samping' : ''}
              </p>
            </div>
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setOfficerGroupBy('pml')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  officerGroupBy === 'pml'
                    ? 'bg-[#0284C7] text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                PML
              </button>
              <button
                type="button"
                onClick={() => setOfficerGroupBy('pcl')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  officerGroupBy === 'pcl'
                    ? 'bg-[#0284C7] text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                PCL
              </button>
            </div>
          </div>

          <div className="overflow-x-auto pb-2 pt-2 -mx-1 px-1">
            <div className="inline-flex min-w-full items-end justify-around gap-1.5 sm:gap-2">
              {officerRows.map((row) => {
                const fixedShare = row.total > 0 ? (row.diperbaiki / row.total) * 100 : 0;
                const keptShare = row.total > 0 ? (row.dibiarkan / row.total) * 100 : 0;
                const pendingShare = row.total > 0 ? (row.belum / row.total) * 100 : 0;

                return (
                  <button
                    key={row.name}
                    type="button"
                    onClick={() =>
                      onJumpToWorkbench(
                        officerGroupBy === 'pml' ? { pml: row.name } : { pcl: row.name }
                      )
                    }
                    title={`${row.name} (Total: ${row.total}) · Diperbaiki: ${row.diperbaiki} · Dibiarkan: ${row.dibiarkan} · Belum Dikerjakan: ${row.belum} (Capaian ${row.pct.toFixed(1)}%)`}
                    className="w-[74px] sm:w-[82px] shrink-0 flex flex-col items-center group cursor-pointer"
                  >
                    <span className="h-4 mb-1.5 font-data text-[11px] font-bold text-[#0369A1] dark:text-cyan-300 leading-none">
                      {row.pct.toFixed(0)}%
                    </span>
                    <div className="w-full pb-2 border-b border-slate-200 dark:border-slate-800 flex justify-center">
                      <div className="w-[42px] sm:w-[46px] h-52 rounded-t-lg overflow-hidden flex flex-col-reverse bg-slate-100 dark:bg-slate-800 ring-1 ring-inset ring-slate-300/60 dark:ring-slate-700/70 group-hover:opacity-90 transition-opacity">
                        {fixedShare > 0 && (
                          <div
                            className="w-full bg-emerald-600 dark:bg-emerald-500 flex items-center justify-center overflow-hidden"
                            style={{ height: `${fixedShare}%` }}
                          >
                            {fixedShare >= 10 && (
                              <span className="font-data text-[10.5px] font-bold text-white leading-none">
                                {row.diperbaiki}
                              </span>
                            )}
                          </div>
                        )}
                        {keptShare > 0 && (
                          <div
                            className="w-full bg-amber-400 dark:bg-amber-400 flex items-center justify-center overflow-hidden"
                            style={{ height: `${keptShare}%` }}
                          >
                            {keptShare >= 10 && (
                              <span className="font-data text-[10.5px] font-bold text-amber-950 leading-none">
                                {row.dibiarkan}
                              </span>
                            )}
                          </div>
                        )}
                        {pendingShare > 0 && (
                          <div
                            className="w-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center overflow-hidden"
                            style={{ height: `${pendingShare}%` }}
                          >
                            {pendingShare >= 10 && (
                              <span className="font-data text-[10.5px] font-bold text-slate-800 dark:text-slate-100 leading-none">
                                {row.belum}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="mt-2 w-full h-[28px] px-0.5 flex items-start justify-center overflow-hidden">
                      <span
                        className="text-[10px] sm:text-[10.5px] leading-[1.3] font-medium text-center text-slate-700 dark:text-slate-300 group-hover:text-[#0284C7] dark:group-hover:text-cyan-400 line-clamp-2 break-words transition-colors"
                        title={row.name}
                      >
                        {row.name}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1 text-[11px] text-slate-700 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-500" />
              Diperbaiki
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />
              Dibiarkan
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="w-2.5 h-2.5 rounded-sm bg-slate-200 dark:bg-slate-700 border border-slate-300 dark:border-slate-600" />
              Belum Dikerjakan
            </span>
          </div>
        </div>

        {/* Flipped Horizontal Stacked Bar Chart 2: Sebaran Jenis Anomali per Petugas */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Sebaran Jenis Anomali per Petugas ({officerGroupBy.toUpperCase()})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Diurutkan dari total anomali terbanyak · klik segmen warna untuk memfilter
              </p>
            </div>
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setOfficerGroupBy('pml')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  officerGroupBy === 'pml'
                    ? 'bg-[#0284C7] text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                PML
              </button>
              <button
                type="button"
                onClick={() => setOfficerGroupBy('pcl')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  officerGroupBy === 'pcl'
                    ? 'bg-[#0284C7] text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                PCL
              </button>
            </div>
          </div>

          <div className="space-y-2.5 max-h-[268px] overflow-y-auto pr-1">
            {officerByAnomalyCode.map((row) => {
              const rowWidthPct = Math.max(6, (row.total / maxOfficerTotal) * 100);
              return (
                <div key={row.name} className="grid grid-cols-[116px_1fr_36px] sm:grid-cols-[136px_1fr_40px] items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToWorkbench(
                        officerGroupBy === 'pml' ? { pml: row.name } : { pcl: row.name }
                      )
                    }
                    title={`${row.name} (${row.total} anomali)`}
                    className="text-left text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:text-[#0284C7] dark:hover:text-cyan-400 truncate cursor-pointer transition-colors"
                  >
                    {row.name}
                  </button>

                  <div className="h-6 rounded-md bg-slate-100 dark:bg-slate-800/80 overflow-hidden flex items-center">
                    <div
                      className="h-full flex items-stretch rounded-md overflow-hidden"
                      style={{ width: `${rowWidthPct}%` }}
                    >
                      {row.segments.map((seg) => {
                        const segShareOfRow = (seg.count / row.total) * 100;
                        const segShareOfMax = (seg.count / maxOfficerTotal) * 100;
                        const isDimmed = hoveredCode !== null && hoveredCode !== seg.code;
                        return (
                          <button
                            key={seg.code}
                            type="button"
                            onClick={() =>
                              onJumpToWorkbench({
                                ...(officerGroupBy === 'pml'
                                  ? { pml: row.name }
                                  : { pcl: row.name }),
                                anomalyCode: seg.code,
                              })
                            }
                            onMouseEnter={() => setHoveredCode(seg.code)}
                            onMouseLeave={() => setHoveredCode(null)}
                            title={`${row.name} · ${seg.code} (${seg.category}): ${seg.count} kasus`}
                            style={{ width: `${segShareOfRow}%` }}
                            className={`h-full ${seg.palette.bar} ${seg.palette.text} flex items-center justify-center overflow-hidden border-r border-white/25 dark:border-slate-900/35 last:border-r-0 transition-opacity cursor-pointer ${
                              isDimmed ? 'opacity-25' : 'opacity-100 hover:brightness-110'
                            }`}
                          >
                            {segShareOfMax >= 8 && (
                              <span className="font-data text-[10px] font-bold leading-none px-0.5">
                                {seg.count}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <span className="font-data text-xs font-bold text-slate-800 dark:text-slate-100 text-right tabular-nums">
                    {row.total}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Interactive Legend for Anomaly Types */}
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/90 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Legenda Jenis Anomali
              </span>
              <span className="font-data text-[10.5px]">
                {anomalyCodeLegend.length} jenis aktif
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {anomalyCodeLegend.map((item) => {
                const isActive = hoveredCode === item.code;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => onJumpToWorkbench({ anomalyCode: item.code })}
                    onMouseEnter={() => setHoveredCode(item.code)}
                    onMouseLeave={() => setHoveredCode(null)}
                    title={`${item.code} — ${item.category} (${item.total} kasus). Klik untuk memfilter di Tab Pemeriksaan.`}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition-colors cursor-pointer max-w-full ${
                      isActive
                        ? 'border-[#0284C7] dark:border-cyan-400 bg-sky-50 dark:bg-cyan-950/40 text-slate-900 dark:text-white'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${item.palette.swatch}`} />
                    <span className="font-data font-bold shrink-0">{item.code}</span>
                    <span className="text-slate-500 dark:text-slate-400 truncate max-w-[130px]">
                      {item.category}
                    </span>
                    <span className="font-data text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                      ({item.total})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Officer Progress Table (ALL numbers centered!) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Tabel Rekap Progres per Petugas ({officerGroupBy.toUpperCase()})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Klik baris petugas untuk memeriksa kasus yang belum dikerjakan
            </p>
          </div>
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 self-start">
            <button
              type="button"
              onClick={() => setOfficerGroupBy('pml')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                officerGroupBy === 'pml'
                  ? 'bg-[#0284C7] text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Per PML
            </button>
            <button
              type="button"
              onClick={() => setOfficerGroupBy('pcl')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                officerGroupBy === 'pcl'
                  ? 'bg-[#0284C7] text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Per PCL
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-sky-50/60 dark:bg-[#09121F] text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-3 px-5">Nama Petugas ({officerGroupBy.toUpperCase()})</th>
                <th className="py-3 px-3 text-center">Capaian</th>
                <th className="py-3 px-3 text-center">Diperbaiki</th>
                <th className="py-3 px-3 text-center">Dibiarkan</th>
                <th className="py-3 px-3 text-center">Belum Dikerjakan</th>
                <th className="py-3 px-5 text-center w-48">Progres (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {officerRows.map((row) => (
                <tr
                  key={row.name}
                  onClick={() =>
                    onJumpToWorkbench(
                      officerGroupBy === 'pml' ? { pml: row.name } : { pcl: row.name }
                    )
                  }
                  className="hover:bg-sky-50/45 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">
                    {row.name}
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/70 font-data font-semibold text-[#0369A1] dark:text-sky-300">
                      {row.selesai}/{row.total}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center font-data font-medium text-emerald-700 dark:text-emerald-400">
                    {row.diperbaiki}
                  </td>
                  <td className="py-3 px-3 text-center font-data font-medium text-amber-700 dark:text-amber-400">
                    {row.dibiarkan}
                  </td>
                  <td className="py-3 px-3 text-center font-data font-semibold text-rose-600 dark:text-rose-400">
                    {row.belum}
                  </td>
                  <td className="py-3 px-5">
                    <div className="flex items-center justify-center gap-3">
                      <div className="flex-1 h-2 rounded-full bg-rose-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-[#0284C7] dark:bg-sky-500 rounded-full"
                          style={{ width: `${row.pct}%` }}
                        />
                      </div>
                      <span className="font-data font-semibold text-slate-700 dark:text-slate-300 w-10 text-center">
                        {row.pct.toFixed(0)}%
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Kecamatan Progress Summary */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Progres per Kecamatan / Wilayah
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Klik wilayah untuk memfilter langsung di Tab Pemeriksaan
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3.5">
          {kecamatanBreakdown.map((item) => {
            const pct = item.total > 0 ? Math.round((item.selesai / item.total) * 100) : 0;
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => onJumpToWorkbench({ kecamatan: item.name })}
                className="w-full text-left group space-y-1.5 cursor-pointer"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 group-hover:text-[#0284C7] dark:group-hover:text-cyan-400 truncate">
                    {item.name}
                  </span>
                  <span className="font-data text-xs text-slate-600 dark:text-slate-400 shrink-0">
                    <strong className="text-[#0369A1] dark:text-cyan-300">
                      {item.selesai}/{item.total}
                    </strong>{' '}
                    ({pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-rose-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#0284C7] dark:bg-sky-500 rounded-full"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Reference Table: Tabel Alokasi Petugas (Placed Last After Officer & Kecamatan Progress) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#0284C7] dark:text-cyan-400 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Tabel Alokasi Petugas ({allocations.length.toLocaleString('id-ID')} NKS)
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Referensi NKS, wilayah, SLS, PML, dan PCL untuk identifikasi cepat · klik baris untuk filter NKS
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={allocQuery}
              onChange={(e) => {
                setAllocQuery(e.target.value);
                setAllocPage(1);
              }}
              placeholder="Cari NKS, kecamatan, SLS, PML/PCL..."
              className="w-full pl-8 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#09121F] text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7] dark:focus:border-cyan-400 transition-colors"
            />
            {allocQuery && (
              <button
                type="button"
                onClick={() => {
                  setAllocQuery('');
                  setAllocPage(1);
                }}
                aria-label="Hapus pencarian alokasi"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {allocations.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Data alokasi petugas untuk {quarter.label} belum diunggah oleh Admin.
          </div>
        ) : filteredAllocations.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Tidak ada data alokasi yang cocok dengan pencarian &ldquo;{allocQuery}&rdquo;.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-sky-50/60 dark:bg-[#09121F] text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4 whitespace-nowrap">NKS</th>
                    <th className="py-3 px-4">Kecamatan / Desa</th>
                    <th className="py-3 px-4">Nama SLS</th>
                    <th className="py-3 px-4">PML</th>
                    <th className="py-3 px-4">PCL</th>
                    <th className="py-3 px-4 text-center whitespace-nowrap">Anomali</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {paginatedAllocations.map((alloc) => {
                    const anomCount = anomalyCountByNks.get(normalizeNksKey(alloc.nks)) || 0;
                    return (
                      <tr
                        key={alloc.id}
                        onClick={() => onJumpToWorkbench({ nks: alloc.nks })}
                        title={`Klik untuk membuka NKS ${alloc.nks} di Tab Pemeriksaan`}
                        className="hover:bg-sky-50/45 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-data font-semibold text-[#0369A1] dark:text-cyan-300 whitespace-nowrap">
                          {alloc.nks}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {alloc.kecamatan || '—'}
                          </div>
                          {alloc.desa && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {alloc.desa}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 max-w-[220px] truncate" title={alloc.pplCode || undefined}>
                          {alloc.pplCode || '—'}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {alloc.pmlName || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {alloc.pplName || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <span
                            className={`font-data font-bold tabular-nums ${
                              anomCount > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {anomCount}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalAllocPages > 1 && (
              <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800/90 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-data text-[11px]">
                  Menampilkan {(safeAllocPage - 1) * ALLOC_PAGE_SIZE + 1}–
                  {Math.min(safeAllocPage * ALLOC_PAGE_SIZE, filteredAllocations.length)} dari{' '}
                  {filteredAllocations.length.toLocaleString('id-ID')} alokasi
                </span>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeAllocPage <= 1}
                    onClick={() => setAllocPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09121F] text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Sebelumnya
                  </button>
                  <span className="font-data text-[11px] font-semibold px-2 text-slate-700 dark:text-slate-200">
                    {safeAllocPage} / {totalAllocPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeAllocPage >= totalAllocPages}
                    onClick={() => setAllocPage((p) => Math.min(totalAllocPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#09121F] text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Berikutnya
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
