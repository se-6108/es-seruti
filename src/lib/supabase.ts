import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const isSupabaseConfigured = Boolean(
  rawUrl &&
    rawAnonKey &&
    /^https?:\/\//i.test(rawUrl) &&
    !rawUrl.includes('YOUR_SUPABASE') &&
    !rawAnonKey.includes('YOUR_SUPABASE')
);

/**
 * Singleton Supabase browser client.
 * Uses ONLY the public `anon` key; all access enforcement happens server-side via PostgreSQL RLS.
 */
export const supabase: SupabaseClient = createClient(
  isSupabaseConfigured ? rawUrl : 'https://placeholder.supabase.co',
  isSupabaseConfigured ? rawAnonKey : 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  }
);

/**
 * Returns the clean redirect URL for Google OAuth (works on both localhost and GitHub Pages subpaths).
 */
export function getSupabaseOAuthRedirectUrl(): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}`;
}

/**
 * Converts Supabase / PostgREST errors into clear, actionable Indonesian messages
 * including graceful guidance if a Supabase Free Plan database is waking from 7-day auto-pause.
 */
export function formatSupabaseError(error: unknown, fallback = 'Gagal memproses data di Supabase.'): string {
  if (!error) return fallback;
  const msg =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message || '')
      : String(error);

  const lower = msg.toLowerCase();
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('fetch failed') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('timeout')
  ) {
    return 'Tidak dapat terhubung ke server Supabase. Jika aplikasi tidak diakses lebih dari 7 hari (auto-pause), buka Dashboard Supabase lalu klik tombol "Restore" (tunggu 1–2 menit) dan coba muat ulang.';
  }
  if (lower.includes('row-level security') || lower.includes('permission denied') || lower.includes('42501')) {
    return 'Akses ditolak oleh kebijakan keamanan (RLS) Supabase. Pastikan akun email Anda terdaftar dengan peran yang sesuai dan periode triwulan tidak dikunci.';
  }
  if (lower.includes('relation') && lower.includes('does not exist')) {
    return 'Tabel database belum tersedia di Supabase. Jalankan skrip supabase/schema.sql di Supabase SQL Editor terlebih dahulu.';
  }
  return msg || fallback;
}
