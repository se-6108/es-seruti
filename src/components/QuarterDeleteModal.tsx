import { useEffect, useState } from 'react';
import { AlertTriangle, Clock, ShieldAlert, Trash2, X } from 'lucide-react';
import {
  formatQuarterDisplayLabel,
  QUARTER_BACKUP_RETENTION_DAYS,
  type QuarterPeriod,
} from '../types/seruti';

export type QuarterDeleteMode = 'soft' | 'permanent';

interface QuarterDeleteModalProps {
  quarter: QuarterPeriod | null;
  mode: QuarterDeleteMode;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (quarter: QuarterPeriod, mode: QuarterDeleteMode) => Promise<void>;
}

const COUNTDOWN_SECONDS = 15;

export function QuarterDeleteModal({
  quarter,
  mode,
  busy,
  onCancel,
  onConfirm,
}: QuarterDeleteModalProps) {
  const [secondsLeft, setSecondsLeft] = useState(COUNTDOWN_SECONDS);
  const [typedCode, setTypedCode] = useState('');

  const quarterId = quarter?.id ?? null;

  useEffect(() => {
    if (!quarterId) return;
    setSecondsLeft(COUNTDOWN_SECONDS);
    setTypedCode('');

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [quarterId, mode]);

  useEffect(() => {
    if (!quarterId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [quarterId, busy, onCancel]);

  if (!quarter) return null;

  const displayLabel = formatQuarterDisplayLabel(quarter.label);
  const expectedCode = quarter.id.trim().toUpperCase();
  const isCodeMatched = typedCode.trim().toUpperCase() === expectedCode;
  const elapsedPct = Math.min(
    100,
    Math.round(((COUNTDOWN_SECONDS - secondsLeft) / COUNTDOWN_SECONDS) * 100)
  );
  const canConfirm = secondsLeft === 0 && isCodeMatched && !busy;
  const isPermanent = mode === 'permanent';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quarter-delete-modal-title"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-lg rounded-2xl border border-rose-200 dark:border-rose-900/70 bg-white dark:bg-[#0D1826] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-rose-100 dark:border-rose-950/70 bg-rose-50/70 dark:bg-rose-950/30 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0 mt-0.5">
              {isPermanent ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-0.5">
              <h3
                id="quarter-delete-modal-title"
                className="text-sm font-bold text-slate-900 dark:text-white"
              >
                {isPermanent
                  ? `Hapus Permanen ${displayLabel}?`
                  : `Hapus Periode ${displayLabel}?`}
              </h3>
              <p className="text-xs text-rose-700 dark:text-rose-300">
                {isPermanent
                  ? 'Tindakan ini tidak dapat dibatalkan — semua data triwulan akan terhapus selamanya.'
                  : `Data akan dipindahkan ke Backup Terhapus selama ${QUARTER_BACKUP_RETENTION_DAYS} hari sebelum dihapus permanen otomatis.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Affected Data Summary */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#08101A] p-3.5 space-y-1.5">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Ringkasan Data Periode ({quarter.id})
            </p>
            <p className="font-data text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              {quarter.anomalyCount.toLocaleString('id-ID')} anomali ·{' '}
              {quarter.allocationCount.toLocaleString('id-ID')} alokasi ·{' '}
              {quarter.guideCount.toLocaleString('id-ID')} panduan
            </p>
            {!isPermanent && (
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                Selama <strong>{QUARTER_BACKUP_RETENTION_DAYS} hari</strong>, seluruh hasil pemeriksaan PML, alokasi, dan kamus tetap tersimpan aman di daftar <strong>Backup Terhapus</strong> dan bisa dipulihkan kembali kapan saja.
              </p>
            )}
          </div>

          {/* Step 1: 15-Second Safety Countdown Bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                <Clock className="w-3.5 h-3.5 text-rose-500" />
                Langkah 1 · Tunggu Verifikasi Keamanan
              </span>
              <span className="font-data font-bold tabular-nums text-rose-600 dark:text-rose-400">
                {secondsLeft > 0 ? `${secondsLeft} detik lagi` : 'Selesai ✓'}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-700 ease-linear ${
                  secondsLeft === 0
                    ? 'bg-emerald-500'
                    : 'bg-gradient-to-r from-amber-500 to-rose-500'
                }`}
                style={{ width: `${elapsedPct}%` }}
              />
            </div>
          </div>

          {/* Step 2: Type Quarter ID Confirmation */}
          <div className="space-y-1.5">
            <label
              htmlFor="confirm-quarter-code-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Langkah 2 · Ketik kode periode{' '}
              <code className="font-data px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 select-all">
                {expectedCode}
              </code>{' '}
              untuk membuka tombol hapus
            </label>
            <input
              id="confirm-quarter-code-input"
              type="text"
              value={typedCode}
              onChange={(e) => setTypedCode(e.target.value)}
              placeholder={`Ketik ${expectedCode} di sini...`}
              autoComplete="off"
              spellCheck={false}
              className={`w-full px-3.5 py-2.5 rounded-xl border font-data text-xs bg-white dark:bg-[#08101A] text-slate-900 dark:text-white focus:outline-none transition-colors ${
                typedCode.length === 0
                  ? 'border-slate-200 dark:border-slate-700 focus:border-rose-400'
                  : isCodeMatched
                  ? 'border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-500/15'
                  : 'border-rose-300 dark:border-rose-700 focus:border-rose-500'
              }`}
            />
            {typedCode.length > 0 && !isCodeMatched && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400">
                Kode belum sesuai. Pastikan mengetik tepat: <strong>{expectedCode}</strong>
              </p>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#09121F] flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#132235] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => void onConfirm(quarter, mode)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 dark:disabled:text-slate-400 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {busy
              ? 'Memproses...'
              : secondsLeft > 0
              ? `Tunggu ${secondsLeft} detik...`
              : !isCodeMatched
              ? `Ketik ${expectedCode}`
              : isPermanent
              ? 'Hapus Permanen Sekarang'
              : `Hapus & Backup ${QUARTER_BACKUP_RETENTION_DAYS} Hari`}
          </button>
        </div>
      </div>
    </div>
  );
}
