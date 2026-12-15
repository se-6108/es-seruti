import {
  ArrowRight,
  Clock,
  Database,
  LogOut,
  Moon,
  ShieldAlert,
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
  sessionNotice?: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

function GoogleMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.25 14.27a7.2 7.2 0 0 1 0-4.54V6.63H1.25a12 12 0 0 0 0 10.74l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1c.95-2.85 3.61-4.97 6.75-4.97Z"
      />
    </svg>
  );
}

const WORKFLOW_STEPS = [
  {
    num: '01',
    title: 'Anomali tertata per rumah tangga',
    body: 'Daftar kasus sudah diurutkan dari NKS sampai NURT lengkap dengan panduan validasi tiap kode, jadi tidak perlu bolak-balik cari di banyak file.',
  },
  {
    num: '02',
    title: 'Konfirmasi cepat, catatan otomatis rapi',
    body: 'Tandai kasus yang sudah diperbaiki di Web SERUTI, atau isi alasan lapangan agar format catatan #KODE langsung jadi dan siap ditempel.',
  },
  {
    num: '03',
    title: 'Pantau progres tim secara terbuka',
    body: 'Capaian tiap PML, PCL, sampai per kecamatan selalu terbarui agar penyelesaian anomali berjalan tenang dan terarah.',
  },
] as const;

export function AuthGate({
  onSignIn,
  onSignOut,
  unregisteredEmail,
  supabaseUnconfigured = false,
  signingIn,
  errorMsg,
  sessionNotice,
  theme,
  onToggleTheme,
}: AuthGateProps) {
  return (
    <div className="min-h-[100dvh] bg-[#F5FAFD] dark:bg-[#08101A] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="sticky top-0 z-40 shrink-0 w-full bg-white/95 dark:bg-[#0D1726]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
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

      <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-6 py-4 sm:py-5 lg:py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
        {/* Left Column: Loved Headline + Relaxed, Human, Anti-Slop Copy */}
        <div className="lg:col-span-7 space-y-4 lg:space-y-5 es-animate-fade-up">
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#0369A1] dark:text-cyan-400">
              Ruang Kerja Pengecekan Anomali SERUTI
            </p>
            <h1 className="font-editorial text-[clamp(1.65rem,3.1vw,2.65rem)] font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12] max-w-xl">
              Data Anomali Bikin Darah Tinggi? Ngadem Dulu di{' '}
              <span className="text-[#0284C7] dark:text-cyan-400">Es Serut-I</span>
            </h1>
            <p className="text-[13.5px] sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-lg">
              Bantu bereskan anomali SERUTI lebih santai dan tertata. Tinggal buka ruta yang perlu dicek, pastikan perbaikan atau catatan lapangannya, lalu pantau capaian bersama dalam satu tempat.
            </p>
          </div>

          <ol className="divide-y divide-slate-200/80 dark:divide-slate-800/80 border-t border-slate-200/80 dark:border-slate-800/80 max-w-lg">
            {WORKFLOW_STEPS.map((step) => (
              <li key={step.num} className="py-2.5 flex items-start gap-3.5">
                <span className="font-data text-xs font-bold text-[#0284C7] dark:text-cyan-400 pt-0.5 shrink-0">
                  {step.num}
                </span>
                <div className="space-y-0.5">
                  <p className="text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                    {step.title}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-snug">
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        {/* Right Column: Clean Sign-In Card with Animated Google Button */}
        <div className="lg:col-span-5 es-animate-fade-up-delay">
          {supabaseUnconfigured ? (
            <div className="rounded-2xl border border-sky-300 dark:border-sky-800 bg-white dark:bg-[#0D1726] p-6 space-y-3.5">
              <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 flex items-center justify-center text-[#0284C7] dark:text-cyan-400">
                <Database className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  Konfigurasi Database Belum Terpasang
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Lengkapi 3 langkah singkat berikut untuk mengaktifkan login Google dan penyimpanan data:
                </p>
              </div>
              <ol className="text-xs text-slate-700 dark:text-slate-300 space-y-2 list-decimal pl-4 leading-relaxed">
                <li>
                  Jalankan skrip{' '}
                  <code className="font-data px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                    supabase/schema.sql
                  </code>{' '}
                  pada SQL Editor proyek Anda.
                </li>
                <li>
                  Aktifkan penyedia login <strong>Google</strong> dan daftarkan URL aplikasi pada pengaturan Redirect URL.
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
                  pada environment build Anda.
                </li>
              </ol>
            </div>
          ) : unregisteredEmail ? (
            <div className="rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-[#0D1726] p-6 sm:p-7 space-y-4">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  Email Belum Terdaftar di Es Serut-I
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Akun Google berikut belum masuk dalam daftar akses petugas yang didaftarkan oleh Admin:
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] px-3.5 py-2.5 font-data text-xs font-semibold text-slate-800 dark:text-slate-200 break-all">
                {unregisteredEmail}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Silakan hubungi Admin SERUTI agar email Anda didaftarkan beserta peran (<strong>PML</strong>, <strong>Supervisor</strong>, atau <strong>Admin</strong>), lalu coba masuk kembali.
              </p>

              <div className="flex flex-col gap-2 pt-0.5">
                {onSignOut && (
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Keluar &amp; Ganti Akun Google
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-6 sm:p-7 shadow-[0_14px_36px_-24px_rgba(2,132,199,0.28)] space-y-5">
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                  Masuk ke Es Serut-I
                </h2>
                <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  Gunakan akun Google Anda yang sudah didaftarkan Admin untuk mulai memeriksa anomali atau memantau progres.
                </p>
              </div>

              {sessionNotice && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <span>{sessionNotice}</span>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                  {errorMsg}
                </div>
              )}

              <button
                type="button"
                onClick={onSignIn}
                disabled={signingIn}
                className="group relative w-full overflow-hidden inline-flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] active:translate-y-0 hover:-translate-y-0.5 disabled:opacity-60 disabled:hover:translate-y-0 text-white text-sm font-semibold shadow-[0_10px_24px_-10px_rgba(2,132,199,0.7)] hover:shadow-[0_14px_28px_-10px_rgba(2,132,199,0.85)] transition-all duration-200 cursor-pointer"
              >
                {/* Periodic subtle shimmer light sweep */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-transparent via-white/25 to-transparent es-animate-shimmer"
                />

                <span className="relative z-10 w-8 h-8 rounded-lg bg-white shadow-xs inline-flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                  <GoogleMark className="w-[18px] h-[18px]" />
                </span>

                <span className="relative z-10 flex-1 text-center whitespace-nowrap">
                  {signingIn ? 'Mengalihkan ke Google...' : 'Masuk dengan Google'}
                </span>

                <span className="relative z-10 w-8 h-8 rounded-lg bg-white/15 inline-flex items-center justify-center shrink-0">
                  <ArrowRight className="w-4 h-4 es-animate-arrow" />
                </span>
              </button>

              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 pt-3 border-t border-slate-100 dark:border-slate-800 leading-relaxed">
                Akun PML otomatis langsung mengarah ke daftar alokasi miliknya, dan tetap bisa melihat progres petugas lain.
              </p>
            </div>
          )}
        </div>
      </main>

      <footer className="shrink-0 w-full border-t border-slate-200/80 dark:border-slate-800/80 bg-white/75 dark:bg-[#0D1826]/75">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 text-right text-xs text-slate-500 dark:text-slate-400">
          BPS Kabupaten Kapuas Hulu &copy; 2026
        </div>
      </footer>
    </div>
  );
}
