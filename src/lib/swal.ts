import Swal, { type SweetAlertOptions } from 'sweetalert2';

function getThemeColors() {
  const isDark = document.documentElement.classList.contains('dark');
  return {
    background: isDark ? '#111827' : '#FFFFFF',
    color: isDark ? '#F1F5F9' : '#0F172A',
    confirmButtonColor: isDark ? '#0284C7' : '#0060BA',
    cancelButtonColor: isDark ? '#334155' : '#64748B',
  };
}

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function veritySwal(options: SweetAlertOptions) {
  const colors = getThemeColors();
  return Swal.fire({
    background: colors.background,
    color: colors.color,
    confirmButtonColor: colors.confirmButtonColor,
    cancelButtonColor: colors.cancelButtonColor,
    customClass: {
      popup:
        'verity-swal-popup border border-slate-200 dark:border-slate-700/80 shadow-2xl',
      title: 'verity-swal-title',
      actions: 'verity-swal-actions',
      confirmButton: 'rounded-xl px-4 py-2 text-xs font-semibold',
      cancelButton: 'rounded-xl px-4 py-2 text-xs font-medium',
    },
    ...options,
  });
}

export function showToast(
  icon: 'success' | 'info' | 'warning' | 'error',
  title: string
) {
  const colors = getThemeColors();
  return Swal.fire({
    toast: true,
    position: 'bottom-end',
    showConfirmButton: false,
    timer: 2400,
    timerProgressBar: true,
    icon,
    title,
    background: colors.background,
    color: colors.color,
    customClass: {
      popup:
        'rounded-xl border border-slate-200 dark:border-slate-700 shadow-lg text-xs',
    },
  });
}

const CSV_DELIM_STORAGE_KEY = 'verityq_csv_delimiter';

export async function promptCsvDelimiter(
  actionTitle = 'Pilih Pemisah Kolom CSV'
): Promise<',' | ';' | null> {
  const saved = (localStorage.getItem(CSV_DELIM_STORAGE_KEY) as ',' | ';' | null) || ';';
  const res = await veritySwal({
    title: actionTitle,
    html: `<p class="text-xs opacity-80 leading-relaxed">Sesuaikan pemisah kolom (delimiter) agar file CSV terbuka rapi di Excel perangkat Anda.</p>`,
    input: 'radio',
    inputValue: saved,
    inputOptions: {
      ';': 'Titik Koma ( ; ) — Direkomendasikan untuk Excel Indonesia',
      ',': 'Koma ( , ) — Standar Internasional / Google Sheets',
    },
    showCancelButton: true,
    confirmButtonText: 'Unduh CSV',
    cancelButtonText: 'Batal',
  });

  if (!res.isConfirmed || !res.value) return null;
  const chosen: ',' | ';' = res.value === ',' ? ',' : ';';
  try {
    localStorage.setItem(CSV_DELIM_STORAGE_KEY, chosen);
  } catch {
    // ignore storage errors
  }
  return chosen;
}
