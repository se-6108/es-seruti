import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FileSpreadsheet,
  Info,
  Layers,
} from 'lucide-react';
import type {
  AnomalyGuide,
  AnomalyRecord,
  QuarterPeriod,
} from '../types/seruti';

interface OverviewTabProps {
  quarter: QuarterPeriod | null;
  anomalies: AnomalyRecord[];
  guides: AnomalyGuide[];
  loading: boolean;
  isAdmin: boolean;
  onJumpToWorkbench: (filters: {
    pml?: string;
    pcl?: string;
    anomalyCode?: string;
    kecamatan?: string;
    status?: 'all' | 'belum_diperiksa' | 'diperbaiki' | 'dibiarkan';
  }) => void;
  onGoToAdmin: () => void;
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
  guides,
  loading,
  isAdmin,
  onJumpToWorkbench,
  onGoToAdmin,
}: OverviewTabProps) {
  const [officerGroupBy, setOfficerGroupBy] = useState<'pml' | 'pcl'>('pml');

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

  const anomalyCodeBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        code: string;
        category: string;
        total: number;
        diperbaiki: number;
        dibiarkan: number;
        selesai: number;
        belum: number;
        pct: number;
      }
    >();
    for (const a of anomalies) {
      const key = (a.anomalyCode || 'LAINNYA').toUpperCase();
      const guide = guideMap.get(key.toLowerCase());
      const item = map.get(key) || {
        code: key,
        category: guide?.anomalyCategory || a.anomalyCategory || 'Validasi SERUTI',
        total: 0,
        diperbaiki: 0,
        dibiarkan: 0,
        selesai: 0,
        belum: 0,
        pct: 0,
      };
      item.total += 1;
      if (a.status === 'diperbaiki') {
        item.diperbaiki += 1;
        item.selesai += 1;
      } else if (a.status === 'dibiarkan') {
        item.dibiarkan += 1;
        item.selesai += 1;
      } else {
        item.belum += 1;
      }
      map.set(key, item);
    }
    return Array.from(map.values())
      .map((item) => ({
        ...item,
        pct: item.total > 0 ? Math.round((item.selesai / item.total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [anomalies, guideMap]);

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

  const maxOfficerTotal = Math.max(1, ...officerRows.slice(0, 8).map((o) => o.total));
  const maxCodeTotal = Math.max(1, ...anomalyCodeBreakdown.map((c) => c.total));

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
        <button
          type="button"
          onClick={() => onJumpToWorkbench({ status: 'belum_diperiksa' })}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          Periksa Belum Dikerjakan ({summary.belum})
          <ArrowUpRight className="w-4 h-4" />
        </button>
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

      {/* Stacked Vertical Bar Charts: Percentage ONLY above bars + Quantity inside segments */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Stacked Bar Chart 1: Progres Petugas */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Grafik Batang Progres Petugas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Persentase capaian di atas batang & kuantitas di dalam segmen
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

          <div className="pt-2 pb-1 px-1">
            <div className="h-56 flex items-end justify-around gap-2.5 border-b border-slate-200 dark:border-slate-800 pb-2">
              {officerRows.slice(0, 8).map((row) => {
                const totalHeightPct = Math.max(22, Math.round((row.total / maxOfficerTotal) * 100));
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
                    title={`${row.name} · Diperbaiki: ${row.diperbaiki} · Dibiarkan: ${row.dibiarkan} · Belum Dikerjakan: ${row.belum} (Capaian ${row.pct.toFixed(1)}%)`}
                    className="flex-1 max-w-[72px] h-full flex flex-col items-center justify-end gap-1.5 group cursor-pointer"
                  >
                    <span className="font-data text-[11px] font-bold text-[#0369A1] dark:text-cyan-300">
                      {row.pct.toFixed(0)}%
                    </span>
                    <div
                      className="w-full max-w-[44px] rounded-t-lg overflow-hidden flex flex-col-reverse bg-slate-100 dark:bg-slate-800 group-hover:opacity-90 transition-opacity"
                      style={{ height: `${totalHeightPct}%` }}
                    >
                      {fixedShare > 0 && (
                        <div
                          className="w-full bg-emerald-500 dark:bg-emerald-500 flex items-center justify-center overflow-hidden"
                          style={{ height: `${fixedShare}%` }}
                        >
                          {fixedShare >= 14 && (
                            <span className="font-data text-[10px] font-bold text-white leading-none">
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
                          {keptShare >= 14 && (
                            <span className="font-data text-[10px] font-bold text-amber-950 leading-none">
                              {row.dibiarkan}
                            </span>
                          )}
                        </div>
                      )}
                      {pendingShare > 0 && (
                        <div
                          className="w-full bg-slate-400 dark:bg-slate-600 flex items-center justify-center overflow-hidden"
                          style={{ height: `${pendingShare}%` }}
                        >
                          {pendingShare >= 14 && (
                            <span className="font-data text-[10px] font-bold text-white leading-none">
                              {row.belum}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex items-start justify-around gap-2.5 pt-2">
              {officerRows.slice(0, 8).map((row) => (
                <span
                  key={row.name}
                  className="flex-1 max-w-[72px] text-[11px] font-medium text-center text-slate-600 dark:text-slate-400 truncate"
                  title={row.name}
                >
                  {row.name.split(' ')[0]}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-medium">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
              Diperbaiki
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-medium">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />
              Dibiarkan
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 font-medium">
              <span className="w-2.5 h-2.5 rounded-sm bg-slate-400 dark:bg-slate-500" />
              Belum Dikerjakan
            </span>
          </div>
        </div>

        {/* Stacked Bar Chart 2: Kode Anomali */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Grafik Batang per Kode Anomali
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Persentase penyelesaian & kuantitas untuk setiap kode anomali
            </p>
          </div>

          <div className="pt-2 pb-1 px-1">
            <div className="h-56 flex items-end justify-around gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
              {anomalyCodeBreakdown.map((item) => {
                const totalHeightPct = Math.max(22, Math.round((item.total / maxCodeTotal) * 100));
                const fixedShare = item.total > 0 ? (item.diperbaiki / item.total) * 100 : 0;
                const keptShare = item.total > 0 ? (item.dibiarkan / item.total) * 100 : 0;
                const pendingShare = item.total > 0 ? (item.belum / item.total) * 100 : 0;

                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => onJumpToWorkbench({ anomalyCode: item.code })}
                    title={`${item.code} (${item.category}) · Diperbaiki: ${item.diperbaiki} · Dibiarkan: ${item.dibiarkan} · Belum Dikerjakan: ${item.belum} (Capaian ${item.pct.toFixed(1)}%)`}
                    className="flex-1 max-w-[68px] h-full flex flex-col items-center justify-end gap-1.5 group cursor-pointer"
                  >
                    <span className="font-data text-[11px] font-bold text-[#0369A1] dark:text-cyan-300">
                      {item.pct.toFixed(0)}%
                    </span>
                    <div
                      className="w-full max-w-[42px] rounded-t-lg overflow-hidden flex flex-col-reverse bg-slate-100 dark:bg-slate-800 group-hover:opacity-90 transition-opacity"
                      style={{ height: `${totalHeightPct}%` }}
                    >
                      {fixedShare > 0 && (
                        <div
                          className="w-full bg-emerald-500 dark:bg-emerald-500 flex items-center justify-center overflow-hidden"
                          style={{ height: `${fixedShare}%` }}
                        >
                          {fixedShare >= 14 && (
                            <span className="font-data text-[10px] font-bold text-white leading-none">
                              {item.diperbaiki}
                            </span>
                          )}
                        </div>
                      )}
                      {keptShare > 0 && (
                        <div
                          className="w-full bg-amber-400 dark:bg-amber-400 flex items-center justify-center overflow-hidden"
                          style={{ height: `${keptShare}%` }}
                        >
                          {keptShare >= 14 && (
                            <span className="font-data text-[10px] font-bold text-amber-950 leading-none">
                              {item.dibiarkan}
                            </span>
                          )}
                        </div>
                      )}
                      {pendingShare > 0 && (
                        <div
                          className="w-full bg-slate-400 dark:bg-slate-600 flex items-center justify-center overflow-hidden"
                          style={{ height: `${pendingShare}%` }}
                        >
                          {pendingShare >= 14 && (
                            <span className="font-data text-[10px] font-bold text-white leading-none">
                              {item.belum}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex items-start justify-around gap-2 pt-2">
              {anomalyCodeBreakdown.map((item) => (
                <span
                  key={item.code}
                  className="flex-1 max-w-[68px] font-data text-[10.5px] font-semibold text-center text-slate-600 dark:text-slate-400 truncate"
                  title={`${item.code} · ${item.category}`}
                >
                  {item.code}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-medium">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
              Diperbaiki
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-medium">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />
              Dibiarkan
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 font-medium">
              <span className="w-2.5 h-2.5 rounded-sm bg-slate-400 dark:bg-slate-500" />
              Belum Dikerjakan
            </span>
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
    </div>
  );
}
