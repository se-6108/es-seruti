import {
  ArrowRight,
  CheckCircle2,
  CopyCheck,
  Database,
  LogOut,
  Moon,
  ShieldAlert,
  Snowflake,
  Sun,
} from 'lucide-react';
import type { ThemeMode } from '../hooks/useTheme';
import { VerityLogo } from './VerityLogo';

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  onSignOut?: () => Promise<void>;
  unregisteredEmail?: string | null;
  supabaseUnconfigured?: boolean;
  signingIn: boolean;
  errorMsg: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function AuthGate({
  onSignIn,
  onSignOut,
  unregisteredEmail,
  supabaseUnconfigured = false,
  signingIn,
  errorMsg,
  theme,
  onToggleTheme,
}: AuthGateProps) {
  return (
    <div className="min-h-screen bg-[#F5FAFD] dark:bg-[#08101A] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full bg-white dark:bg-[#0D1726] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <VerityLogo size="md" showTagline taglineClassName="hidden md:block" />
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#132135] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            aria-label="Ubah tema terang atau gelap"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {theme === 'dark' ? 'Terang' : 'Gelap'}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-7">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg border border-sky-200 dark:border-cyan-800/70 bg-sky-50 dark:bg-cyan-950/40 text-xs font-semibold text-[#0369A1] dark:text-cyan-300">
              <Snowflake className="w-3.5 h-3.5" />
              Platform Konfirmasi Anomali SERUTI BPS
            </div>
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.15] max-w-xl">
              Data Anomali Bikin Darah Tinggi? Ngadem Dulu di{' '}
              <span className="text-[#0284C7] dark:text-cyan-400">Es Serut-I</span>
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-lg">
              Periksa anomali per rumah tangga (NKS → NURT 1–10), konfirmasi perbaikan Web SERUTI, dan hasilkan format catatan standar siap tempel dalam satu tempat yang tenang dan terstruktur.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1 max-w-xl">
            <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-white dark:bg-[#0E1B2B] p-4 space-y-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#0284C7] dark:text-cyan-400" />
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Konfirmasi Tegas
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Status Diperbaiki langsung terkonfirmasi sudah diubah di Web SERUTI.
              </p>
            </div>
            <div className="rounded-xl border border-teal-200 dark:border-teal-800/70 bg-white dark:bg-[#0C1F24] p-4 space-y-1.5">
              <CopyCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Auto-Format Catatan
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Status Dibiarkan otomatis jadi #KODE : catatan & langsung tersalin.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#101A28] p-4 space-y-1.5">
              <Snowflake className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Keamanan RLS Supabase
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Login Google terverifikasi server dengan Row Level Security ketat per peran.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          {supabaseUnconfigured ? (
            <div className="rounded-2xl border border-sky-300 dark:border-sky-800 bg-white dark:bg-[#0D1726] p-7 space-y-4">
              <div className="w-11 h-11 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 flex items-center justify-center text-[#0284C7] dark:text-cyan-400">
                <Database className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  Hubungkan Project Supabase Anda
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Aplikasi sudah siap menggunakan <strong>Supabase PostgreSQL + RLS</strong>. Lengkapi 3 langkah singkat berikut untuk mengaktifkan login dan database Anda:
                </p>
              </div>
              <ol className="text-xs text-slate-700 dark:text-slate-300 space-y-2.5 list-decimal pl-4 leading-relaxed">
                <li>
                  Buka <strong>Supabase Dashboard → SQL Editor</strong>, lalu jalankan seluruh skrip{' '}
                  <code className="font-data px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                    supabase/schema.sql
                  </code>
                  .
                </li>
                <li>
                  Aktifkan <strong>Authentication → Providers → Google</strong> dan daftarkan URL aplikasi (serta URL GitHub Pages Anda) di <strong>URL Configuration → Redirect URLs</strong>.
                </li>
                <li>
                  Pasang variabel{' '}
                  <code className="font-data px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                    VITE_SUPABASE_URL
                  </code>{' '}
                  dan{' '}
                  <code className="font-data px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                    VITE_SUPABASE_ANON_KEY
                  </code>{' '}
                  pada file <code className="font-data">.env</code> / Secrets (jangan pernah memasang <code className="font-data">service_role</code> key di frontend).
                </li>
              </ol>
            </div>
          ) : unregisteredEmail ? (
            <div className="rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-[#0D1726] p-8 space-y-5">
              <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  Email Belum Terdaftar di Es Serut-I
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Akun Google berikut berhasil diverifikasi, tetapi belum didaftarkan oleh Admin pada daftar akses Es Serut-I:
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] px-3.5 py-2.5 font-data text-xs font-semibold text-slate-800 dark:text-slate-200 break-all">
                {unregisteredEmail}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Hubungi Admin SERUTI Anda untuk mendaftarkan email di atas beserta peran (<strong>PML</strong> + nama alokasi PML, <strong>Supervisor</strong>, atau <strong>Admin</strong>). Setelah didaftarkan, silakan masuk kembali.
              </p>

              <div className="flex flex-col gap-2 pt-1">
                {onSignOut && (
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Keluar & Ganti Akun Google
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-8 space-y-6">
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                  Masuk ke Es Serut-I
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Gunakan akun Google yang telah didaftarkan Admin untuk masuk sebagai PML, Supervisor (Hanya Lihat), atau Admin.
                </p>
              </div>

              {errorMsg && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                  {errorMsg}
                </div>
              )}

              <button
                type="button"
                onClick={onSignIn}
                disabled={signingIn}
                className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <span>{signingIn ? 'Mengalihkan ke Google...' : 'Lanjutkan dengan Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-3 border-t border-slate-100 dark:border-slate-800 leading-relaxed">
                Akun PML otomatis tersaring ke alokasi PML miliknya dan dapat memantau anomali PML lain dalam mode lihat saja.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
