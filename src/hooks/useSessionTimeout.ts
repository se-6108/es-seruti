import { useCallback, useEffect, useRef, useState } from 'react';

export const IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000; // 12 jam tanpa aktivitas
export const ABSOLUTE_TIMEOUT_MS = 24 * 60 * 60 * 1000; // Maksimal 24 jam sejak login
export const WARNING_WINDOW_MS = 2 * 60 * 1000; // Peringatan 2 menit sebelum keluar
const ACTIVITY_THROTTLE_MS = 30 * 1000; // Pembaruan aktivitas ringan maks 1x / 30 detik
const NORMAL_POLL_MS = 15 * 1000;
const WARNING_POLL_MS = 1000;

const SESSION_META_STORAGE_KEY = 'es_seruti_session_guard_v1';
const LOGOUT_SIGNAL_STORAGE_KEY = 'es_seruti_session_logout_v1';

export type SessionExpirationReason = 'idle' | 'absolute';
export type LogoutBroadcastReason = SessionExpirationReason | 'manual';

export interface SessionTimeoutWarning {
  reason: SessionExpirationReason;
  remainingSeconds: number;
}

interface StoredSessionMeta {
  uid: string;
  startedAt: number;
  lastActivityAt: number;
}

function parseSignInTimestamp(raw?: string | null): number | null {
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function readSessionMeta(): StoredSessionMeta | null {
  try {
    const raw = window.localStorage.getItem(SESSION_META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSessionMeta>;
    if (
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      typeof parsed.startedAt !== 'number' ||
      !Number.isFinite(parsed.startedAt) ||
      typeof parsed.lastActivityAt !== 'number' ||
      !Number.isFinite(parsed.lastActivityAt)
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      startedAt: parsed.startedAt,
      lastActivityAt: parsed.lastActivityAt,
    };
  } catch {
    return null;
  }
}

function writeSessionMeta(meta: StoredSessionMeta): void {
  try {
    window.localStorage.setItem(SESSION_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota or private-mode restriction
  }
}

export function clearSessionMeta(): void {
  try {
    window.localStorage.removeItem(SESSION_META_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function broadcastSessionLogout(reason: LogoutBroadcastReason): void {
  try {
    window.localStorage.setItem(
      LOGOUT_SIGNAL_STORAGE_KEY,
      JSON.stringify({ reason, at: Date.now() })
    );
  } catch {
    // Ignore storage errors
  }
}

export function getSessionExpiredMessage(reason: SessionExpirationReason): string {
  if (reason === 'absolute') {
    return 'Sesi login Anda telah mencapai batas maksimal keamanan 24 jam. Silakan masuk kembali dengan akun Google Anda untuk melanjutkan.';
  }
  return 'Sesi login Anda telah berakhir otomatis karena tidak ada aktivitas selama lebih dari 12 jam. Silakan masuk kembali dengan akun Google Anda.';
}

/**
 * Evaluates an authenticated user's hybrid session (12h idle + 24h absolute) on startup/login.
 * Initializes fresh timestamps on new Google sign-ins and flags already-expired sessions
 * immediately so stale browser tabs cannot access data without re-authenticating.
 */
export function evaluateOrInitSession(user: {
  id: string;
  last_sign_in_at?: string | null;
}): { expired: false } | { expired: true; reason: SessionExpirationReason } {
  const now = Date.now();
  const signInMs = parseSignInTimestamp(user.last_sign_in_at);
  const existing = readSessionMeta();

  const isValidExisting =
    existing !== null &&
    existing.uid === user.id &&
    existing.startedAt <= now + 60_000 &&
    existing.lastActivityAt <= now + 60_000;

  if (isValidExisting && existing) {
    // If Supabase reports a newer Google login than our cached session start, treat as fresh sign-in
    if (signInMs !== null && signInMs > existing.startedAt + 5_000) {
      writeSessionMeta({
        uid: user.id,
        startedAt: Math.min(signInMs, now),
        lastActivityAt: now,
      });
      return { expired: false };
    }

    if (now - existing.startedAt >= ABSOLUTE_TIMEOUT_MS) {
      return { expired: true, reason: 'absolute' };
    }
    if (now - existing.lastActivityAt >= IDLE_TIMEOUT_MS) {
      return { expired: true, reason: 'idle' };
    }
    return { expired: false };
  }

  // No local session metadata yet (or account switched): honor Supabase sign-in timestamp for 24h cap
  if (signInMs !== null && now - signInMs >= ABSOLUTE_TIMEOUT_MS) {
    return { expired: true, reason: 'absolute' };
  }

  writeSessionMeta({
    uid: user.id,
    startedAt: signInMs !== null && signInMs <= now ? signInMs : now,
    lastActivityAt: now,
  });
  return { expired: false };
}

interface UseSessionTimeoutOptions {
  userId: string | null;
  lastSignInAt?: string | null;
  onExpire: (reason: SessionExpirationReason) => void;
  onRemoteLogout: (reason: LogoutBroadcastReason) => void;
}

/**
 * Monitors hybrid session timeout (12h idle + 24h absolute) uniformly across all roles
 * with cross-tab synchronization, a 2-minute warning window, and zero disruption on tab switches.
 */
export function useSessionTimeout({
  userId,
  lastSignInAt,
  onExpire,
  onRemoteLogout,
}: UseSessionTimeoutOptions) {
  const [warning, setWarning] = useState<SessionTimeoutWarning | null>(null);

  const onExpireRef = useRef(onExpire);
  const onRemoteLogoutRef = useRef(onRemoteLogout);
  const warningOpenRef = useRef(false);
  const dismissedAbsoluteRef = useRef(false);
  const lastActivityWriteRef = useRef(0);
  const expireTriggeredRef = useRef(false);

  onExpireRef.current = onExpire;
  onRemoteLogoutRef.current = onRemoteLogout;
  warningOpenRef.current = warning !== null;

  const evaluateNow = useCallback(() => {
    if (!userId || expireTriggeredRef.current) return;

    const now = Date.now();
    let meta = readSessionMeta();
    if (!meta || meta.uid !== userId) {
      const signInMs = parseSignInTimestamp(lastSignInAt);
      meta = {
        uid: userId,
        startedAt: signInMs !== null && signInMs <= now ? signInMs : now,
        lastActivityAt: now,
      };
      writeSessionMeta(meta);
    }

    const absoluteRemainingMs = ABSOLUTE_TIMEOUT_MS - (now - meta.startedAt);
    const idleRemainingMs = IDLE_TIMEOUT_MS - (now - meta.lastActivityAt);

    if (absoluteRemainingMs <= 0) {
      expireTriggeredRef.current = true;
      setWarning(null);
      onExpireRef.current('absolute');
      return;
    }

    if (idleRemainingMs <= 0) {
      expireTriggeredRef.current = true;
      setWarning(null);
      onExpireRef.current('idle');
      return;
    }

    // Pick whichever limit is closer if within the 2-minute warning window
    const minRemainingMs = Math.min(absoluteRemainingMs, idleRemainingMs);
    if (minRemainingMs <= WARNING_WINDOW_MS) {
      const reason: SessionExpirationReason =
        absoluteRemainingMs <= idleRemainingMs ? 'absolute' : 'idle';

      if (reason === 'absolute' && dismissedAbsoluteRef.current) {
        setWarning(null);
        return;
      }

      const remainingSeconds = Math.max(1, Math.ceil(minRemainingMs / 1000));
      setWarning((prev) =>
        prev &&
        prev.reason === reason &&
        prev.remainingSeconds === remainingSeconds
          ? prev
          : { reason, remainingSeconds }
      );
    } else {
      dismissedAbsoluteRef.current = false;
      setWarning((prev) => (prev === null ? prev : null));
    }
  }, [userId, lastSignInAt]);

  const extendSession = useCallback(() => {
    if (!userId) return;
    const now = Date.now();
    const existing = readSessionMeta();
    const signInMs = parseSignInTimestamp(lastSignInAt);
    const startedAt =
      existing && existing.uid === userId
        ? existing.startedAt
        : signInMs !== null && signInMs <= now
        ? signInMs
        : now;

    writeSessionMeta({
      uid: userId,
      startedAt,
      lastActivityAt: now,
    });
    lastActivityWriteRef.current = now;
    setWarning(null);
  }, [userId, lastSignInAt]);

  const dismissAbsoluteWarning = useCallback(() => {
    dismissedAbsoluteRef.current = true;
    setWarning(null);
  }, []);

  // Reset guard flags whenever user changes or logs out
  useEffect(() => {
    expireTriggeredRef.current = false;
    dismissedAbsoluteRef.current = false;
    if (!userId) {
      setWarning(null);
      return;
    }
    evaluateNow();
  }, [userId, evaluateNow]);

  // Lightweight throttled user-activity tracker + visibilitychange + cross-tab storage sync
  useEffect(() => {
    if (!userId) return;

    const recordActivity = () => {
      // Do not auto-dismiss an already visible 2-minute warning on incidental pointer/scroll;
      // the user explicitly clicks "Perpanjang Sesi" so they notice the prompt.
      if (warningOpenRef.current || expireTriggeredRef.current) return;

      const now = Date.now();
      if (now - lastActivityWriteRef.current < ACTIVITY_THROTTLE_MS) return;

      const existing = readSessionMeta();
      if (existing && existing.uid === userId) {
        // Guard: if already expired while waking up, expire instead of silently extending
        if (
          now - existing.startedAt >= ABSOLUTE_TIMEOUT_MS ||
          now - existing.lastActivityAt >= IDLE_TIMEOUT_MS
        ) {
          evaluateNow();
          return;
        }
        writeSessionMeta({
          ...existing,
          lastActivityAt: now,
        });
      } else {
        const signInMs = parseSignInTimestamp(lastSignInAt);
        writeSessionMeta({
          uid: userId,
          startedAt: signInMs !== null && signInMs <= now ? signInMs : now,
          lastActivityAt: now,
        });
      }
      lastActivityWriteRef.current = now;
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        evaluateNow();
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === LOGOUT_SIGNAL_STORAGE_KEY && e.newValue) {
        try {
          const payload = JSON.parse(e.newValue) as { reason?: LogoutBroadcastReason };
          const reason: LogoutBroadcastReason =
            payload.reason === 'idle' ||
            payload.reason === 'absolute' ||
            payload.reason === 'manual'
              ? payload.reason
              : 'manual';
          if (!expireTriggeredRef.current) {
            expireTriggeredRef.current = true;
            setWarning(null);
            onRemoteLogoutRef.current(reason);
          }
        } catch {
          // Ignore malformed storage events
        }
        return;
      }

      if (e.key === SESSION_META_STORAGE_KEY) {
        evaluateNow();
      }
    };

    window.addEventListener('pointerdown', recordActivity, { passive: true });
    window.addEventListener('keydown', recordActivity, { passive: true });
    window.addEventListener('scroll', recordActivity, { passive: true, capture: true });
    window.addEventListener('touchstart', recordActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('pointerdown', recordActivity);
      window.removeEventListener('keydown', recordActivity);
      window.removeEventListener('scroll', recordActivity, true);
      window.removeEventListener('touchstart', recordActivity);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId, lastSignInAt, evaluateNow]);

  // Adaptive polling: 15s during normal use, 1s during the final 2-minute countdown
  const isWarningActive = warning !== null;
  useEffect(() => {
    if (!userId) return;
    const intervalMs = isWarningActive ? WARNING_POLL_MS : NORMAL_POLL_MS;
    const timer = window.setInterval(evaluateNow, intervalMs);
    return () => window.clearInterval(timer);
  }, [userId, isWarningActive, evaluateNow]);

  return {
    warning,
    extendSession,
    dismissAbsoluteWarning,
  };
}
