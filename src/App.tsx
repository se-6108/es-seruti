import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { AdminTab } from './components/AdminTab';
import { AuthGate } from './components/AuthGate';
import { OverviewTab } from './components/OverviewTab';
import { RoundedSelect } from './components/RoundedSelect';
import { SessionTimeoutModal } from './components/SessionTimeoutModal';
import { VerityLogo } from './components/VerityLogo';
import { WorkbenchTab, type WorkbenchFilterState } from './components/WorkbenchTab';
import { mergeWithOfficialSerutiGuides } from './data/officialSerutiGuides';
import {
  broadcastSessionLogout,
  clearSessionMeta,
  evaluateOrInitSession,
  getSessionExpiredMessage,
  useSessionTimeout,
  type LogoutBroadcastReason,
  type SessionExpirationReason,
} from './hooks/useSessionTimeout';
import { useTheme } from './hooks/useTheme';
import {
  formatSupabaseError,
  getSupabaseOAuthRedirectUrl,
  isSupabaseConfigured,
  supabase,
} from './lib/supabase';
import {
  ensureUserProfile,
  fetchQuarterWorkspaceData,
  fetchQuarters,
  purgeExpiredDeletedQuarters,
  subscribeQuarterSentinel,
  UnregisteredEmailError,
} from './lib/serutiService';
import { escapeHtml, showToast, veritySwal } from './lib/swal';
import {
  formatQuarterDisplayLabel,
  getRoleLabel,
  type AnomalyGuide,
  type AnomalyRecord,
  type AppTab,
  type OfficerAllocation,
  type QuarterPeriod,
  type UserProfile,
} from './types/seruti';

const DEFAULT_FILTERS: WorkbenchFilterState = {
  search: '',
  pml: '',
  pcl: '',
  nks: '',
  namaKrt: '',
  anomalyCode: '',
  kecamatan: '',
  status: 'all',
};

export default function App() {
  const { theme, toggleTheme } = useTheme();

  const [authReady, setAuthReady] = useState(false);
  const [minSplashDone, setMinSplashDone] = useState(false);
  const [authUser, setAuthUser] = useState<SupabaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [unregisteredEmail, setUnregisteredEmail] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [workbenchFilters, setWorkbenchFilters] =
    useState<WorkbenchFilterState>(DEFAULT_FILTERS);

  const [quarters, setQuarters] = useState<QuarterPeriod[]>([]);
  const [selectedQuarterId, setSelectedQuarterId] = useState<string>('');
  const [anomalies, setAnomalies] = useState<AnomalyRecord[]>([]);
  const [allocations, setAllocations] = useState<OfficerAllocation[]>([]);
  const [guides, setGuides] = useState<AnomalyGuide[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [hasLoadedWorkspace, setHasLoadedWorkspace] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const [loadedVersion, setLoadedVersion] = useState<number | null>(null);
  const [serverQuarterMeta, setServerQuarterMeta] =
    useState<QuarterPeriod | null>(null);
  const promptedVersionRef = useRef<number | null>(null);
  const appliedPmlAutoFilterUidRef = useRef<string | null>(null);
  const syncedUserIdRef = useRef<string | null>(null);
  const syncingUserIdRef = useRef<string | null>(null);
  const loadedWorkspaceUidRef = useRef<string | null>(null);
  const accountRef = useRef<HTMLDivElement | null>(null);

  const authUserId = authUser?.id ?? null;
  const userProfileUid = userProfile?.uid ?? null;
  const initialLoading = loadingData && !hasLoadedWorkspace;

  const selectedQuarter = useMemo(() => {
    const found = quarters.find((q) => q.id === selectedQuarterId) || null;
    if (serverQuarterMeta && found && serverQuarterMeta.id === found.id) {
      return serverQuarterMeta;
    }
    return found;
  }, [quarters, selectedQuarterId, serverQuarterMeta]);

  const effectiveGuides = useMemo(
    () => mergeWithOfficialSerutiGuides(selectedQuarterId || 'builtin', guides),
    [selectedQuarterId, guides]
  );

  const hasAdminUpdate = Boolean(
    selectedQuarter &&
      loadedVersion !== null &&
      selectedQuarter.dataVersion > loadedVersion
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setMinSplashDone(true), 1750);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthReady(true);
      return;
    }

    let cancelled = false;

    const syncSessionUser = async (user: SupabaseUser | null, event?: string) => {
      if (cancelled) return;

      // On browser tab switch (visibilitychange), Supabase JS re-checks the session and
      // emits TOKEN_REFRESHED / SIGNED_IN with a new user object reference for the same user.
      // Ignore UI/profile reloads for the already-verified user so tables, filters, scroll
      // position, and open inspection modals stay completely intact with zero delay.
      if (
        user &&
        syncedUserIdRef.current === user.id &&
        (event === 'TOKEN_REFRESHED' ||
          event === 'SIGNED_IN' ||
          event === 'INITIAL_SESSION')
      ) {
        return;
      }

      if (!user) {
        syncedUserIdRef.current = null;
        syncingUserIdRef.current = null;
        loadedWorkspaceUidRef.current = null;
        setAuthUser(null);
        setUserProfile(null);
        setUnregisteredEmail(null);
        setQuarters([]);
        setAnomalies([]);
        setAllocations([]);
        setGuides([]);
        setSelectedQuarterId('');
        setLoadedVersion(null);
        setServerQuarterMeta(null);
        setHasLoadedWorkspace(false);
        setActiveTab('overview');
        appliedPmlAutoFilterUidRef.current = null;
        setAuthReady(true);
        return;
      }

      // Prevent duplicate back-to-back profile sync (e.g. getSession + INITIAL_SESSION)
      if (syncingUserIdRef.current === user.id) {
        return;
      }

      // Enforce hybrid session expiration (12h idle / 24h max) before loading workspace data
      const sessionCheck = evaluateOrInitSession(user);
      if (sessionCheck.expired) {
        syncedUserIdRef.current = null;
        syncingUserIdRef.current = null;
        loadedWorkspaceUidRef.current = null;
        clearSessionMeta();
        broadcastSessionLogout(sessionCheck.reason);
        setSessionNotice(getSessionExpiredMessage(sessionCheck.reason));
        setAuthUser(null);
        setUserProfile(null);
        setAuthReady(true);
        void supabase.auth.signOut();
        return;
      }

      syncingUserIdRef.current = user.id;

      setAuthUser((prev) => (prev?.id === user.id ? prev : user));

      try {
        const profile = await ensureUserProfile(user);
        if (cancelled) return;
        syncedUserIdRef.current = user.id;
        setUserProfile(profile);
        setUnregisteredEmail(null);
        setAuthError(null);
        setSessionNotice(null);
      } catch (err) {
        if (cancelled) return;
        syncedUserIdRef.current = null;
        setUserProfile(null);
        if (err instanceof UnregisteredEmailError) {
          setUnregisteredEmail(err.email);
          setAuthError(null);
        } else {
          setUnregisteredEmail(null);
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Gagal memuat profil akun. Pastikan email Google terverifikasi.'
          );
        }
      } finally {
        if (syncingUserIdRef.current === user.id) {
          syncingUserIdRef.current = null;
        }
        if (!cancelled) setAuthReady(true);
      }
    };

    void supabase.auth.getSession().then(({ data }) => {
      void syncSessionUser(data.session?.user ?? null, 'INITIAL_SESSION');
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      void syncSessionUser(session?.user ?? null, event);
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Auto-apply PML filter once when a PML user signs in so their own anomalies are ready immediately
  useEffect(() => {
    if (!userProfile) return;
    if (userProfile.role !== 'admin' && activeTab === 'admin') {
      setActiveTab('overview');
    }
    if (appliedPmlAutoFilterUidRef.current !== userProfile.uid) {
      appliedPmlAutoFilterUidRef.current = userProfile.uid;
      if (userProfile.role === 'pml' && userProfile.officerName) {
        setWorkbenchFilters({
          ...DEFAULT_FILTERS,
          pml: userProfile.officerName,
        });
      } else {
        setWorkbenchFilters(DEFAULT_FILTERS);
      }
    }
  }, [userProfile, activeTab]);

  const loadWorkspace = useCallback(
    async (preferredQuarterId?: string) => {
      if (!authUserId || !userProfileUid) return;
      setLoadingData(true);
      try {
        // Best-effort auto-purge of soft-deleted quarters older than 30 days
        void purgeExpiredDeletedQuarters();

        const quarterList = await fetchQuarters();
        setQuarters(quarterList);

        const visibleQuarterList = quarterList.filter(
          (q) => !q.deletedAt && !q.isHidden
        );
        const nonDeletedList = quarterList.filter((q) => !q.deletedAt);
        const selectionPool =
          visibleQuarterList.length > 0 ? visibleQuarterList : nonDeletedList;

        const targetQuarter =
          (preferredQuarterId
            ? selectionPool.find((q) => q.id === preferredQuarterId)
            : undefined) ||
          selectionPool.find((q) => q.isActive) ||
          selectionPool[0] ||
          null;

        if (!targetQuarter) {
          setSelectedQuarterId('');
          setServerQuarterMeta(null);
          setLoadedVersion(null);
          setAnomalies([]);
          setAllocations([]);
          setGuides([]);
          setHasLoadedWorkspace(true);
          return;
        }

        setSelectedQuarterId(targetQuarter.id);
        setServerQuarterMeta(targetQuarter);

        const data = await fetchQuarterWorkspaceData(targetQuarter.id);
        setAnomalies(data.anomalies);
        setAllocations(data.allocations);
        setGuides(data.guides);
        setLoadedVersion(targetQuarter.dataVersion);
        promptedVersionRef.current = targetQuarter.dataVersion;
        setLastSyncedAt(new Date());
        setHasLoadedWorkspace(true);
      } catch (err) {
        await veritySwal({
          icon: 'error',
          title: 'Gagal Memuat Data Triwulan',
          text: formatSupabaseError(err, 'Terjadi kesalahan koneksi ke server Supabase.'),
        });
      } finally {
        setLoadingData(false);
      }
    },
    [authUserId, userProfileUid]
  );

  useEffect(() => {
    if (!authReady || !authUserId || !userProfileUid) return;
    if (loadedWorkspaceUidRef.current === userProfileUid) return;
    loadedWorkspaceUidRef.current = userProfileUid;
    void loadWorkspace();
  }, [authReady, authUserId, userProfileUid, loadWorkspace]);

  useEffect(() => {
    if (!authReady || !authUserId || !userProfileUid || !selectedQuarterId) return;
    const unsub = subscribeQuarterSentinel(selectedQuarterId, (liveMeta) => {
      if (!liveMeta) return;
      setServerQuarterMeta(liveMeta);
      setQuarters((prev) =>
        prev.map((q) => (q.id === liveMeta.id ? liveMeta : q))
      );
    });
    return unsub;
  }, [authReady, authUserId, userProfileUid, selectedQuarterId]);

  useEffect(() => {
    if (!hasAdminUpdate || !selectedQuarter) return;
    if (promptedVersionRef.current === selectedQuarter.dataVersion) return;
    promptedVersionRef.current = selectedQuarter.dataVersion;

    void veritySwal({
      icon: 'info',
      title: 'Admin Memperbarui Data Triwulan',
      html: `<div class="text-left text-xs leading-relaxed space-y-2">
        <p><strong>${escapeHtml(selectedQuarter.label)}</strong> baru saja diperbarui ke versi <span class="font-data font-semibold">v${selectedQuarter.dataVersion}</span>.</p>
        <p class="opacity-80">Perubahan: ${escapeHtml(selectedQuarter.lastAdminAction)} (oleh ${escapeHtml(selectedQuarter.lastAdminUpdateBy)})</p>
        <p>Muat ulang data sekarang agar daftar anomali, alokasi petugas, dan panduan perbaikan Anda tetap sinkron.</p>
      </div>`,
      confirmButtonText: 'Muat Ulang Data Sekarang',
      showCancelButton: true,
      cancelButtonText: 'Nanti',
    }).then((res) => {
      if (res.isConfirmed) {
        void loadWorkspace(selectedQuarter.id);
      }
    });
  }, [hasAdminUpdate, selectedQuarter, loadWorkspace]);

  const handleSignIn = async () => {
    if (!isSupabaseConfigured) return;
    setSigningIn(true);
    setAuthError(null);
    setSessionNotice(null);
    clearSessionMeta();
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getSupabaseOAuthRedirectUrl(),
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (error) {
        setAuthError(formatSupabaseError(error, 'Login Google dibatalkan atau gagal.'));
        setSigningIn(false);
      }
    } catch (err) {
      setAuthError(formatSupabaseError(err, 'Login Google dibatalkan atau gagal.'));
      setSigningIn(false);
    }
  };

  const handleSignOut = useCallback(async () => {
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
    setSessionNotice(null);
    clearSessionMeta();
    broadcastSessionLogout('manual');
    await supabase.auth.signOut();
    void showToast('info', 'Anda telah keluar dari Es Serut-I.');
  }, []);

  const handleSessionExpired = useCallback(async (reason: SessionExpirationReason) => {
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
    setSessionNotice(getSessionExpiredMessage(reason));
    clearSessionMeta();
    broadcastSessionLogout(reason);
    await supabase.auth.signOut();
    void showToast(
      'info',
      reason === 'absolute'
        ? 'Sesi mencapai batas 24 jam. Silakan masuk kembali.'
        : 'Sesi berakhir setelah 12 jam tidak aktif. Silakan masuk kembali.'
    );
  }, []);

  const handleRemoteLogout = useCallback((reason: LogoutBroadcastReason) => {
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
    if (reason === 'idle' || reason === 'absolute') {
      setSessionNotice(getSessionExpiredMessage(reason));
    }
    void supabase.auth.signOut();
  }, []);

  const {
    warning: sessionWarning,
    extendSession,
    dismissAbsoluteWarning,
  } = useSessionTimeout({
    userId: userProfileUid,
    lastSignInAt: authUser?.last_sign_in_at,
    onExpire: (reason) => {
      void handleSessionExpired(reason);
    },
    onRemoteLogout: handleRemoteLogout,
  });

  const handleExtendSession = useCallback(() => {
    extendSession();
    void showToast('success', 'Sesi login berhasil diperpanjang 12 jam.');
  }, [extendSession]);

  const handleSwitchQuarter = async (nextQuarterId: string) => {
    if (!nextQuarterId || nextQuarterId === selectedQuarterId) return;
    setWorkbenchFilters({
      ...DEFAULT_FILTERS,
      pml:
        userProfile?.role === 'pml' && userProfile.officerName
          ? userProfile.officerName
          : '',
    });
    await loadWorkspace(nextQuarterId);
  };

  const handleRecordUpdated = (updated: AnomalyRecord) => {
    setAnomalies((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
  };

  const handleJumpToWorkbench = (partial: {
    pml?: string;
    pcl?: string;
    nks?: string;
    namaKrt?: string;
    anomalyCode?: string;
    kecamatan?: string;
    status?: 'all' | 'belum_diperiksa' | 'diperbaiki' | 'dibiarkan';
  }) => {
    setWorkbenchFilters({
      search: '',
      pml: partial.pml || '',
      pcl: partial.pcl || '',
      nks: partial.nks || '',
      namaKrt: partial.namaKrt || '',
      anomalyCode: partial.anomalyCode || '',
      kecamatan: partial.kecamatan || '',
      status: partial.status || 'all',
    });
    setActiveTab('workbench');
  };

  if (!authReady || !minSplashDone) {
    return (
      <div className="min-h-screen bg-[#F5FAFD] dark:bg-[#08101A] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-5 max-w-md text-center">
          {/* Animated Shaved-Ice Emblem Stage */}
          <div className="relative w-24 h-24 flex items-center justify-center" aria-hidden="true">
            {/* Rotating dashed frost ring */}
            <svg
              viewBox="0 0 96 96"
              className="absolute inset-0 w-24 h-24 text-[#0284C7]/35 dark:text-cyan-400/35 es-animate-ring"
              fill="none"
            >
              <circle
                cx="48"
                cy="48"
                r="43"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeDasharray="10 8 4 8"
                strokeLinecap="round"
              />
            </svg>

            {/* Drifting ice crystal flakes */}
            <svg
              viewBox="0 0 16 16"
              className="w-3.5 h-3.5 text-sky-400 dark:text-cyan-300 absolute top-2 left-3 es-animate-flake-a"
              fill="currentColor"
            >
              <path d="M8 1L9.6 6.4L15 8L9.6 9.6L8 15L6.4 9.6L1 8L6.4 6.4L8 1Z" />
            </svg>
            <svg
              viewBox="0 0 16 16"
              className="w-3 h-3 text-[#0284C7] dark:text-sky-300 absolute top-3 right-2.5 es-animate-flake-b"
              fill="currentColor"
            >
              <path d="M8 1L9.6 6.4L15 8L9.6 9.6L8 15L6.4 9.6L1 8L6.4 6.4L8 1Z" />
            </svg>
            <svg
              viewBox="0 0 16 16"
              className="w-2.5 h-2.5 text-cyan-500 dark:text-cyan-200 absolute bottom-4 right-3 es-animate-flake-c"
              fill="currentColor"
            >
              <rect x="4" y="4" width="8" height="8" rx="2" transform="rotate(45 8 8)" />
            </svg>

            {/* Gently bobbing Es Serut-I bowl icon */}
            <div className="es-animate-bowl">
              <svg
                width="54"
                height="54"
                viewBox="0 0 40 40"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="drop-shadow-sm"
              >
                <rect width="40" height="40" rx="12" fill="#0284C7" />
                <path
                  d="M27.2 14.8L31.4 9.2"
                  stroke="#BAE6FD"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                />
                <path
                  d="M11 22C11 16.477 15.029 12 20 12C24.971 12 29 16.477 29 22H11Z"
                  fill="#E0F2FE"
                />
                <path
                  d="M12.6 18.6C14.1 14.7 16.8 12.4 20 12.4C23.2 12.4 25.9 14.7 27.4 18.6C25.9 17.5 24.4 19.2 22.8 18.1C21.2 17 19.7 19.3 18 18.2C16.3 17.1 14.4 19.2 12.6 18.6Z"
                  fill="#38BDF8"
                />
                <circle cx="17.3" cy="20" r="1.15" fill="#0284C7" />
                <circle cx="22.8" cy="19.8" r="1.15" fill="#0284C7" />
                <path
                  d="M10.2 22.2H29.8L27.5 27.6C27.1 28.5 26.2 29.1 25.2 29.1H14.8C13.8 29.1 12.9 28.5 12.5 27.6L10.2 22.2Z"
                  fill="#FFFFFF"
                />
                <path
                  d="M15.8 31.2H24.2"
                  stroke="#BAE6FD"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>

          {/* Centered Brand Wordmark & Tagline (No duplicate icon, high-contrast capital I) */}
          <VerityLogo size="xl" showIcon={false} showTagline centered />

          {/* Smooth sliding ice-blue loading track */}
          <div className="w-56">
            <div className="h-1.5 w-full rounded-full bg-sky-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-sky-400 via-[#0284C7] to-cyan-400 es-animate-progress" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isSupabaseConfigured || !authUser || !userProfile) {
    return (
      <AuthGate
        onSignIn={handleSignIn}
        onSignOut={authUser ? handleSignOut : undefined}
        unregisteredEmail={unregisteredEmail}
        supabaseUnconfigured={!isSupabaseConfigured}
        signingIn={signingIn}
        errorMsg={authError}
        sessionNotice={sessionNotice}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const isAdmin = userProfile.role === 'admin';
  const selesaiCount = anomalies.filter((a) => a.status !== 'belum_diperiksa').length;

  const navItems: { key: AppTab; label: string; adminOnly?: boolean }[] = [
    { key: 'overview', label: 'Rekap & Progres' },
    { key: 'workbench', label: 'Pemeriksaan Anomali' },
    { key: 'admin', label: 'Halaman Admin', adminOnly: true },
  ];

  const visibleNavItems = navItems.filter((item) => !item.adminOnly || isAdmin);

  const userInitials = (userProfile.displayName || userProfile.email)
    .split(' ')
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const visibleDropdownQuarters = quarters
    .filter((q) => !q.deletedAt && !q.isHidden)
    .sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (b.year !== a.year) return b.year - a.year;
      return b.id.localeCompare(a.id);
    });

  const quarterOptions = visibleDropdownQuarters.map((q) => ({
    value: q.id,
    label: formatQuarterDisplayLabel(q.label),
    liveDot: q.isActive,
    liveLabel: q.isActive ? 'Aktif' : undefined,
  }));

  const roleBadgeClass =
    userProfile.role === 'admin'
      ? 'border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 text-[#0369A1] dark:text-sky-300'
      : userProfile.role === 'supervisor'
      ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
      : 'border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300';

  return (
    <div className="min-h-screen bg-[#F5FAFD] dark:bg-[#08101A] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Es Serut-I Header with Italic Tagline + Raised Folder-Tab Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0D1826]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-3 pb-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 -ml-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              aria-label="Menu navigasi"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="cursor-pointer focus:outline-none text-left min-w-0"
            >
              <VerityLogo size="md" showTagline taglineClassName="hidden xl:block" />
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {quarterOptions.length > 0 && (
              <div className="hidden sm:block w-56 lg:w-64">
                <RoundedSelect
                  value={selectedQuarterId}
                  onChange={(val) => void handleSwitchQuarter(val)}
                  options={quarterOptions}
                  menuAlign="right"
                  ariaLabel="Pilih periode triwulan"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => void loadWorkspace(selectedQuarterId || undefined)}
              disabled={loadingData}
              title="Sync Data Server"
              aria-label="Sync Data Server"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#132235] hover:bg-sky-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#0284C7] dark:text-sky-400 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync Data Server</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Tema Terang' : 'Tema Gelap'}
              aria-label="Ubah tema terang atau gelap"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#132235] hover:bg-sky-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Desktop Account Dropdown (moved inside mobile burger drawer on < md screens) */}
            <div className="relative hidden md:block" ref={accountRef}>
              <button
                type="button"
                onClick={() => setAccountMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#132235] hover:bg-sky-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <span className="w-6 h-6 rounded-lg bg-[#0284C7] text-white text-[11px] font-semibold inline-flex items-center justify-center">
                  {userInitials}
                </span>
                <span className="hidden xl:inline text-xs font-medium text-slate-800 dark:text-slate-200 max-w-[120px] truncate">
                  {userProfile.officerName || userProfile.displayName}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {accountMenuOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1826] shadow-xl p-3 space-y-3 z-50">
                  <div className="px-2 py-1 space-y-1.5 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {userProfile.displayName}
                    </p>
                    <p className="font-data text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {userProfile.email}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${roleBadgeClass}`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        {getRoleLabel(userProfile.role)}
                      </span>
                      {userProfile.officerName && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          {userProfile.officerName}
                        </span>
                      )}
                    </div>
                    {selectedQuarter && (
                      <p className="font-data text-[11px] text-slate-400 pt-0.5">
                        Data v{loadedVersion ?? selectedQuarter.dataVersion}
                        {lastSyncedAt
                          ? ` · Sync ${lastSyncedAt.toLocaleTimeString('id-ID', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : ''}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Keluar Akun
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Desktop Raised Folder-Tab Navigation Strip (Active Tab Blue in Light Mode) */}
        <div className="hidden md:block max-w-[1440px] mx-auto px-4 sm:px-6">
          <nav
            aria-label="Navigasi Utama"
            className="inline-flex items-end bg-slate-100/95 dark:bg-[#08101A] border border-b-0 border-slate-200/80 dark:border-slate-800 rounded-t-2xl px-1.5 pt-1.5 -mb-px"
          >
            {visibleNavItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`relative px-5 pt-2.5 pb-3 inline-flex flex-col items-center justify-center rounded-t-xl text-xs transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#EFF9FF] dark:bg-[#132235] text-[#0284C7] dark:text-sky-300 font-semibold shadow-xs border-x border-t border-sky-200/90 dark:border-sky-800/60'
                      : 'text-slate-500 dark:text-slate-400 font-medium hover:text-[#0284C7] dark:hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span>{item.label}</span>
                    {item.key === 'workbench' && anomalies.length > 0 && (
                      <span
                        className={`font-data text-[11px] ${
                          active
                            ? 'text-[#0369A1] dark:text-cyan-300 font-bold'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        ({selesaiCount}/{anomalies.length})
                      </span>
                    )}
                  </span>
                  <span
                    className={`mt-1.5 h-[3px] rounded-full transition-all ${
                      active
                        ? 'w-9 bg-[#0284C7] dark:bg-sky-400 opacity-100'
                        : 'w-0 bg-transparent opacity-0'
                    }`}
                  />
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Top-Level Mobile Sidebar Drawer (Outside <header> so backdrop-blur never clips fixed height) */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi dan profil akun"
          className="md:hidden fixed inset-0 z-50 h-[100dvh] flex"
        >
          <button
            type="button"
            aria-label="Tutup menu navigasi"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px] cursor-pointer"
          />
          <aside className="relative z-10 w-[84%] max-w-[310px] h-[100dvh] bg-white dark:bg-[#0D1826] border-r border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col justify-between p-4 overflow-y-auto es-animate-drawer">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <VerityLogo size="sm" />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Tutup sidebar"
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Account Profile Card inside Mobile Sidebar */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#09121F] p-3 space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-[#0284C7] text-white text-xs font-bold inline-flex items-center justify-center shrink-0">
                    {userInitials}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {userProfile.displayName}
                    </p>
                    <p className="font-data text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {userProfile.email}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${roleBadgeClass}`}
                  >
                    <ShieldCheck className="w-3 h-3" />
                    {getRoleLabel(userProfile.role)}
                  </span>
                  {userProfile.officerName && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 truncate max-w-full">
                      {userProfile.officerName}
                    </span>
                  )}
                </div>
                {selectedQuarter && (
                  <p className="font-data text-[10.5px] text-slate-400">
                    Data v{loadedVersion ?? selectedQuarter.dataVersion}
                    {lastSyncedAt
                      ? ` · Sync ${lastSyncedAt.toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : ''}
                  </p>
                )}
              </div>

              {quarterOptions.length > 0 && (
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 px-1">
                    Periode Triwulan
                  </span>
                  <RoundedSelect
                    value={selectedQuarterId}
                    onChange={(val) => {
                      void handleSwitchQuarter(val);
                      setMobileMenuOpen(false);
                    }}
                    options={quarterOptions}
                    ariaLabel="Pilih periode triwulan"
                  />
                </div>
              )}

              <nav aria-label="Menu Mobile" className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 px-1">
                  Navigasi
                </span>
                <div className="flex flex-col gap-1 pt-0.5">
                  {visibleNavItems.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.key);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                        activeTab === item.key
                          ? 'bg-[#0284C7] text-white'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.key === 'workbench' && anomalies.length > 0 && (
                        <span
                          className={`font-data text-[11px] ${
                            activeTab === item.key ? 'text-sky-100' : 'text-slate-400'
                          }`}
                        >
                          {selesaiCount}/{anomalies.length}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </nav>
            </div>

            <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/35 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar Akun
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Admin Reload Guard Banner */}
      {hasAdminUpdate && selectedQuarter && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-amber-950 dark:text-amber-200">
                Admin memperbarui data {selectedQuarter.label} (v{loadedVersion} → v
                {selectedQuarter.dataVersion})
              </p>
              <p className="text-amber-800 dark:text-amber-300">
                {selectedQuarter.lastAdminAction} · Muat ulang data sekarang agar tidak terjadi konflik sinkronisasi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadWorkspace(selectedQuarter.id)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Muat Ulang Sekarang
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'overview' && (
          <OverviewTab
            quarter={selectedQuarter}
            anomalies={anomalies}
            allocations={allocations}
            guides={effectiveGuides}
            loading={initialLoading}
            isAdmin={isAdmin}
            onJumpToWorkbench={handleJumpToWorkbench}
            onGoToAdmin={() => setActiveTab('admin')}
          />
        )}

        {activeTab === 'workbench' && (
          <WorkbenchTab
            quarter={selectedQuarter}
            anomalies={anomalies}
            guides={effectiveGuides}
            userProfile={userProfile}
            loading={initialLoading}
            hasAdminUpdate={hasAdminUpdate}
            onReloadNow={() => loadWorkspace(selectedQuarterId || undefined)}
            onRecordUpdated={handleRecordUpdated}
            filters={workbenchFilters}
            onChangeFilters={setWorkbenchFilters}
          />
        )}

        {activeTab === 'admin' && isAdmin && (
          <AdminTab
            userProfile={userProfile}
            quarters={quarters}
            selectedQuarter={selectedQuarter}
            anomalies={anomalies}
            allocations={allocations}
            guides={guides}
            effectiveGuides={effectiveGuides}
            onRefreshAll={loadWorkspace}
          />
        )}
      </main>

      <footer className="shrink-0 w-full border-t border-slate-200/80 dark:border-slate-800/80 bg-white/70 dark:bg-[#0D1826]/70">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 text-right text-xs text-slate-500 dark:text-slate-400">
          BPS Kabupaten Kapuas Hulu &copy; 2026
        </div>
      </footer>

      <SessionTimeoutModal
        warning={sessionWarning}
        onExtend={handleExtendSession}
        onDismissAbsolute={dismissAbsoluteWarning}
        onSignOut={handleSignOut}
      />
    </div>
  );
}
