import { Clock, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  WARNING_WINDOW_MS,
  type SessionTimeoutWarning,
} from '../hooks/useSessionTimeout';

interface SessionTimeoutModalProps {
  warning: SessionTimeoutWarning | null;
  onExtend: () => void;
  onDismissAbsolute: () => void;
  onSignOut: () => Promise<void>;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function SessionTimeoutModal({
  warning,
  onExtend,
  onDismissAbsolute,
  onSignOut,
}: SessionTimeoutModalProps) {
  if (!warning) return null;

  const isIdle = warning.reason === 'idle';
  const totalWindowSec = Math.max(1, Math.round(WARNING_WINDOW_MS / 1000));
  const remainingPct = Math.min(
    100,
    Math.max(0, Math.round((warning.remainingSeconds / totalWindowSec) * 100))
  );

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-timeout-title"
      aria-describedby="session-timeout-desc"
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-md rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-white dark:bg-[#0D1826] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-amber-100 dark:border-amber-900/60 bg-amber-50/75 dark:bg-amber-950/30 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/60 border border-amber-200 dark:border-amber-700 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0 mt-0.5">
            {isIdle ? <Clock className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />}
          </div>
          <div className="space-y-0.5">
            <h3
              id="session-timeout-title"
              className="text-sm font-bold text-slate-900 dark:text-white"
            >
              {isIdle
                ? 'Sesi Login Akan Segera Berakhir'
                : 'Batas Sesi Harian 24 Jam Hampir Tercapai'}
            </h3>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              {isIdle
                ? 'Tidak terdeteksi aktivitas selama hampir 12 jam.'
                : 'Demi keamanan data, sesi login dibatasi maksimal 24 jam.'}
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <p
            id="session-timeout-desc"
            className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed"
          >
            {isIdle
              ? 'Untuk menjaga keamanan akun dan data SERUTI, Anda akan dikeluarkan secara otomatis saat hitungan mundur habis. Klik Perpanjang Sesi jika Anda masih bekerja.'
              : 'Segera simpan catatan atau perubahan yang sedang dikerjakan. Setelah waktu habis, Anda akan diminta login ulang dengan Google untuk membuka sesi 24 jam baru.'}
          </p>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#08101A] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-600 dark:text-slate-300">
                Keluar otomatis dalam
              </span>
              <span className="font-data text-base font-bold tabular-nums text-amber-700 dark:text-amber-400">
                {formatCountdown(warning.remainingSeconds)}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-500 transition-all duration-700 ease-linear"
                style={{ width: `${remainingPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#09121F] flex flex-wrap items-center justify-end gap-2">
          {isIdle ? (
            <>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#132235] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar Sekarang
              </button>
              <button
                type="button"
                onClick={onExtend}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Perpanjang Sesi (+12 Jam)
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onDismissAbsolute}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#132235] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                Tutup &amp; Simpan Catatan
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Login Ulang Sekarang
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
