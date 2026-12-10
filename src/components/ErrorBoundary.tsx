import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'Terjadi kesalahan tak terduga pada aplikasi.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Es Serut-I ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let displayMsg = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (parsed.error) {
          displayMsg = `${parsed.error} (${parsed.operationType || 'op'} · ${parsed.path || '-'})`;
        }
      } catch {
        // plain string message
      }

      return (
        <div className="min-h-screen bg-[#F5FAFD] dark:bg-[#08101A] flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1826] p-8 space-y-5 shadow-lg shadow-slate-900/5">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Terjadi Gangguan Sinkronisasi Data
              </h1>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Aplikasi mengalami kendala saat membaca atau menyimpan data dari layanan cloud. Silakan muat ulang halaman untuk mencoba kembali.
            </p>
            <pre className="font-data text-xs p-3.5 rounded-xl bg-slate-50 dark:bg-[#08101A] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 overflow-x-auto whitespace-pre-wrap break-words">
              {displayMsg}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
