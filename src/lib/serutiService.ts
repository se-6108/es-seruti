import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  encodeGuideExplanation,
  OFFICIAL_SERUTI_GUIDES,
} from '../data/officialSerutiGuides';
import type {
  ParsedAllocationRow,
  ParsedAllowedEmailRow,
  ParsedAnomalyRow,
  ParsedGuideRow,
} from './excelEngine';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  compareAnomaliesByRuta,
  FIELD_LIMITS,
  isValidEmailFormat,
  normalizeEmail,
  normalizeNks,
  normalizeNksLoose,
  normalizeRole,
  sanitizeMultiline,
  sanitizeStr,
  toSafeDocId,
  type AllowedEmailEntry,
  type AnomalyGuide,
  type AnomalyRecord,
  type AnomalyStatus,
  type OfficerAllocation,
  type QuarterCode,
  type QuarterPeriod,
  type UserProfile,
  type UserRole,
} from '../types/seruti';

const QUARTER_ORDER: Record<QuarterCode, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
};

const BATCH_CHUNK_SIZE = 380;

export class UnregisteredEmailError extends Error {
  email: string;
  constructor(email: string) {
    super(
      `Email ${email} belum didaftarkan oleh Admin Es Serut-I. Hubungi Admin untuk mendaftarkan email Google Anda beserta peran (PML / Supervisor / Admin).`
    );
    this.name = 'UnregisteredEmailError';
    this.email = email;
  }
}

type BatchOp =
  | { type: 'set'; ref: DocumentReference; data: Record<string, unknown> }
  | { type: 'update'; ref: DocumentReference; data: Record<string, unknown> }
  | { type: 'delete'; ref: DocumentReference };

async function commitBatchedOps(
  ops: BatchOp[],
  pathLabel: string,
  onProgress?: (pct: number) => void
): Promise<void> {
  if (ops.length === 0) {
    onProgress?.(100);
    return;
  }
  const totalChunks = Math.ceil(ops.length / BATCH_CHUNK_SIZE);
  for (let i = 0; i < totalChunks; i++) {
    const slice = ops.slice(i * BATCH_CHUNK_SIZE, (i + 1) * BATCH_CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of slice) {
      if (op.type === 'set') {
        batch.set(op.ref, op.data);
      } else if (op.type === 'update') {
        batch.update(op.ref, op.data);
      } else {
        batch.delete(op.ref);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, pathLabel);
    }
    onProgress?.(Math.round(((i + 1) / totalChunks) * 100));
  }
}

/**
 * Verifies the Google-authenticated user against Admin's `allowedEmails` allowlist
 * (or the bootstrap Admin email) and synchronizes their role (`admin` | `pml` | `supervisor`)
 * and mapped PML `officerName`.
 */
export async function ensureUserProfile(firebaseUser: User): Promise<UserProfile> {
  const uid = firebaseUser.uid;
  const email = sanitizeStr(firebaseUser.email || '', FIELD_LIMITS.EMAIL_MAX);
  const emailLower = normalizeEmail(email);
  const displayName = sanitizeStr(
    firebaseUser.displayName || emailLower.split('@')[0] || 'Pengguna',
    FIELD_LIMITS.NAME_MAX
  );
  const isBootstrap = emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  let allowedRole: UserRole | null = null;
  let allowedOfficerName = '';

  if (isBootstrap) {
    allowedRole = 'admin';
  } else {
    const allowSnap = await getDoc(doc(db, 'allowedEmails', emailLower));
    if (!allowSnap.exists()) {
      throw new UnregisteredEmailError(emailLower || email);
    }
    const allowData = allowSnap.data() as Omit<AllowedEmailEntry, 'id'>;
    allowedRole = normalizeRole(allowData.role);
    allowedOfficerName = sanitizeStr(allowData.officerName || '', FIELD_LIMITS.NAME_MAX);
  }

  const userRef = doc(db, 'users', uid);

  try {
    // Ensure bootstrap admin also has trusted allowlist & admins grant docs
    if (isBootstrap) {
      const [adminSnap, allowSnap] = await Promise.all([
        getDoc(doc(db, 'admins', uid)),
        getDoc(doc(db, 'allowedEmails', emailLower)),
      ]);
      if (!adminSnap.exists()) {
        await setDoc(doc(db, 'admins', uid), {
          email: emailLower,
          grantedBy: 'bootstrap',
          createdAt: serverTimestamp(),
        });
      }
      if (!allowSnap.exists()) {
        await setDoc(doc(db, 'allowedEmails', emailLower), {
          email: emailLower,
          role: 'admin',
          officerName: '',
          registeredBy: 'bootstrap',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      const normalizedCurrentRole = normalizeRole(data.role);
      const effectiveRole = allowedRole;
      const effectiveOfficer = isBootstrap
        ? data.officerName || ''
        : allowedOfficerName;

      // Keep users/{uid} synchronized with Admin's allowedEmails entry
      if (
        normalizedCurrentRole !== effectiveRole ||
        (data.officerName || '') !== effectiveOfficer ||
        data.displayName !== displayName
      ) {
        await updateDoc(userRef, {
          role: effectiveRole,
          officerName: effectiveOfficer,
          displayName,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        ...data,
        displayName,
        role: effectiveRole,
        officerName: effectiveOfficer,
      };
    }

    const newProfile = {
      uid,
      email: emailLower,
      displayName,
      role: allowedRole,
      officerName: allowedOfficerName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(userRef, newProfile);

    return {
      uid,
      email: emailLower,
      displayName,
      role: allowedRole,
      officerName: allowedOfficerName,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    if (error instanceof UnregisteredEmailError) throw error;
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function fetchAllowedEmails(): Promise<AllowedEmailEntry[]> {
  const path = 'allowedEmails';
  try {
    const snap = await getDocs(
      query(collection(db, path), limit(500))
    );
    return snap.docs
      .map((d) => {
        const raw = d.data() as Omit<AllowedEmailEntry, 'id'>;
        return {
          id: d.id,
          email: raw.email,
          role: normalizeRole(raw.role),
          officerName: raw.officerName || '',
          registeredBy: raw.registeredBy || '',
          createdAt: raw.createdAt || null,
          updatedAt: raw.updatedAt || null,
        };
      })
      .sort((a, b) => a.role.localeCompare(b.role) || a.email.localeCompare(b.email));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertAllowedEmail(params: {
  email: string;
  role: UserRole;
  officerName: string;
  actorUid: string;
  existingEntry?: AllowedEmailEntry | null;
}): Promise<AllowedEmailEntry> {
  const emailLower = normalizeEmail(params.email);
  if (!isValidEmailFormat(emailLower)) {
    throw new Error('Format alamat email Google tidak valid.');
  }
  const cleanOfficer = sanitizeStr(
    params.role === 'pml' ? params.officerName : params.officerName || '',
    FIELD_LIMITS.NAME_MAX
  );
  if (params.role === 'pml' && !cleanOfficer) {
    throw new Error('Untuk peran PML, wajib memilih atau mengisi Nama PML sesuai alokasi.');
  }

  const ref = doc(db, 'allowedEmails', emailLower);
  const path = `allowedEmails/${emailLower}`;

  try {
    if (params.existingEntry) {
      await updateDoc(ref, {
        role: params.role,
        officerName: cleanOfficer,
        registeredBy: sanitizeStr(params.actorUid, FIELD_LIMITS.ID_MAX),
        updatedAt: serverTimestamp(),
      });
    } else {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          role: params.role,
          officerName: cleanOfficer,
          registeredBy: sanitizeStr(params.actorUid, FIELD_LIMITS.ID_MAX),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          email: emailLower,
          role: params.role,
          officerName: cleanOfficer,
          registeredBy: sanitizeStr(params.actorUid, FIELD_LIMITS.ID_MAX),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    return {
      id: emailLower,
      email: emailLower,
      role: params.role,
      officerName: cleanOfficer,
      registeredBy: params.actorUid,
      createdAt: params.existingEntry?.createdAt || null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAllowedEmail(emailId: string): Promise<void> {
  const cleanId = normalizeEmail(emailId);
  if (cleanId === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    throw new Error('Email Admin Utama tidak dapat dihapus.');
  }
  const path = `allowedEmails/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'allowedEmails', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function uploadAllowedEmailsBatch(params: {
  rows: ParsedAllowedEmailRow[];
  existingEntries: AllowedEmailEntry[];
  actorUid: string;
  onProgress?: (pct: number) => void;
}): Promise<{ savedCount: number }> {
  const existingMap = new Map(params.existingEntries.map((e) => [e.id, e]));
  const deduped = new Map<string, ParsedAllowedEmailRow>();
  for (const row of params.rows) {
    deduped.set(normalizeEmail(row.email), row);
  }

  const ops: BatchOp[] = [];
  for (const [emailLower, row] of deduped.entries()) {
    const ref = doc(db, 'allowedEmails', emailLower);
    if (existingMap.has(emailLower)) {
      ops.push({
        type: 'update',
        ref,
        data: {
          role: row.role,
          officerName: sanitizeStr(row.officerName, FIELD_LIMITS.NAME_MAX),
          registeredBy: sanitizeStr(params.actorUid, FIELD_LIMITS.ID_MAX),
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      ops.push({
        type: 'set',
        ref,
        data: {
          email: emailLower,
          role: row.role,
          officerName: sanitizeStr(row.officerName, FIELD_LIMITS.NAME_MAX),
          registeredBy: sanitizeStr(params.actorUid, FIELD_LIMITS.ID_MAX),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  await commitBatchedOps(ops, 'allowedEmails', params.onProgress);
  return { savedCount: deduped.size };
}

export async function fetchAllUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(
      query(collection(db, path), limit(500))
    );
    return snap.docs
      .map((d) => {
        const raw = d.data() as UserProfile;
        return { ...raw, role: normalizeRole(raw.role) };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchQuarters(): Promise<QuarterPeriod[]> {
  const path = 'quarters';
  try {
    const q = query(collection(db, path), where('year', '>=', 2020), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<QuarterPeriod, 'id'>) }))
      .sort((a, b) => {
        if (b.year !== a.year) return b.year - a.year;
        return QUARTER_ORDER[b.quarter] - QUARTER_ORDER[a.quarter];
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Single-Document Version Sentinel Listener (200-User Safe):
 * Subscribes ONLY to quarters/{quarterId} (~500 bytes) to detect Admin dataVersion changes
 * without creating collection-wide fan-out across 200 concurrent devices.
 */
export function subscribeQuarterSentinel(
  quarterId: string,
  onUpdate: (quarter: QuarterPeriod | null) => void
): Unsubscribe {
  const path = `quarters/${quarterId}`;
  return onSnapshot(
    doc(db, 'quarters', quarterId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate({ id: snap.id, ...(snap.data() as Omit<QuarterPeriod, 'id'>) });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function createQuarterPeriod(
  year: number,
  quarter: QuarterCode,
  setAsActive: boolean,
  existingQuarters: QuarterPeriod[],
  actorName: string
): Promise<QuarterPeriod> {
  const quarterId = `${year}-Q${QUARTER_ORDER[quarter]}`;
  const label = `Triwulan ${quarter} ${year}`;
  const path = `quarters/${quarterId}`;

  const ops: BatchOp[] = [];
  if (setAsActive) {
    for (const q of existingQuarters) {
      if (q.isActive && q.id !== quarterId) {
        ops.push({
          type: 'update',
          ref: doc(db, 'quarters', q.id),
          data: {
            isActive: false,
            updatedAt: serverTimestamp(),
          },
        });
      }
    }
  }

  ops.push({
    type: 'set',
    ref: doc(db, 'quarters', quarterId),
    data: {
      year,
      quarter,
      label: sanitizeStr(label, FIELD_LIMITS.LABEL_MAX),
      isActive: setAsActive,
      isLocked: false,
      dataVersion: 1,
      lastAdminAction: sanitizeStr(`Membuat periode ${label}`, FIELD_LIMITS.ADMIN_ACTION_MAX),
      lastAdminUpdateBy: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      allocationCount: 0,
      anomalyCount: 0,
      guideCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  });

  await commitBatchedOps(ops, path);

  // Automatically populate the 21 official SERUTI 2026 anomaly rules (Q1–Q21) into Firestore for this quarter
  const seedOps: BatchOp[] = OFFICIAL_SERUTI_GUIDES.map((seed) => {
    const docId = toSafeDocId(`guide_${quarterId}_${seed.anomalyCode}`, 'guide');
    return {
      type: 'set',
      ref: doc(db, 'anomalyGuides', docId),
      data: {
        quarterId,
        anomalyCode: sanitizeStr(seed.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
        anomalyCategory: sanitizeStr(seed.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
        anomalyExplanation: sanitizeMultiline(
          encodeGuideExplanation(seed.validationRule, seed.explanation),
          FIELD_LIMITS.GUIDE_TEXT_MAX
        ),
        repairInstruction: sanitizeMultiline(
          seed.repairInstruction,
          FIELD_LIMITS.GUIDE_TEXT_MAX
        ),
        priority: 'Sedang',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    };
  });

  await commitBatchedOps(seedOps, 'anomalyGuides');
  try {
    await updateDoc(doc(db, 'quarters', quarterId), {
      guideCount: OFFICIAL_SERUTI_GUIDES.length,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return {
    id: quarterId,
    year,
    quarter,
    label,
    isActive: setAsActive,
    isLocked: false,
    dataVersion: 1,
    lastAdminAction: `Membuat periode ${label}`,
    lastAdminUpdateBy: actorName,
    allocationCount: 0,
    anomalyCount: 0,
    guideCount: OFFICIAL_SERUTI_GUIDES.length,
    createdAt: null,
    updatedAt: null,
  };
}

export async function activateQuarterPeriod(
  target: QuarterPeriod,
  allQuarters: QuarterPeriod[],
  actorName: string
): Promise<void> {
  const ops: BatchOp[] = [];
  for (const q of allQuarters) {
    if (q.id === target.id) {
      ops.push({
        type: 'update',
        ref: doc(db, 'quarters', q.id),
        data: {
          isActive: true,
          dataVersion: q.dataVersion + 1,
          lastAdminAction: sanitizeStr(`Mengaktifkan ${q.label} sebagai kegiatan berjalan`, FIELD_LIMITS.ADMIN_ACTION_MAX),
          lastAdminUpdateBy: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
          updatedAt: serverTimestamp(),
        },
      });
    } else if (q.isActive) {
      ops.push({
        type: 'update',
        ref: doc(db, 'quarters', q.id),
        data: {
          isActive: false,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }
  await commitBatchedOps(ops, `quarters/${target.id}`);
}

export async function toggleQuarterLock(
  quarter: QuarterPeriod,
  actorName: string
): Promise<void> {
  const nextLocked = !quarter.isLocked;
  const path = `quarters/${quarter.id}`;
  try {
    await updateDoc(doc(db, 'quarters', quarter.id), {
      isLocked: nextLocked,
      dataVersion: quarter.dataVersion + 1,
      lastAdminAction: sanitizeStr(
        nextLocked ? `Mengunci input pemeriksaan ${quarter.label}` : `Membuka kembali input ${quarter.label}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      lastAdminUpdateBy: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * On-demand bounded quarter fetch sorted naturally by NKS -> NuRT (1..10) -> Kode Anomali.
 */
export async function fetchQuarterWorkspaceData(quarterId: string): Promise<{
  anomalies: AnomalyRecord[];
  allocations: OfficerAllocation[];
  guides: AnomalyGuide[];
}> {
  try {
    const [anomaliesSnap, allocationsSnap, guidesSnap] = await Promise.all([
      getDocs(query(collection(db, 'anomalies'), where('quarterId', '==', quarterId), limit(3000))),
      getDocs(query(collection(db, 'allocations'), where('quarterId', '==', quarterId), limit(2000))),
      getDocs(query(collection(db, 'anomalyGuides'), where('quarterId', '==', quarterId), limit(500))),
    ]);

    const anomalies = anomaliesSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AnomalyRecord, 'id'>) }))
      .sort(compareAnomaliesByRuta);

    const allocations = allocationsSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<OfficerAllocation, 'id'>) }))
      .sort((a, b) => a.nks.localeCompare(b.nks, 'id', { numeric: true }));

    const guides = guidesSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AnomalyGuide, 'id'>) }))
      .sort((a, b) => a.anomalyCode.localeCompare(b.anomalyCode, 'id', { numeric: true }));

    return { anomalies, allocations, guides };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `quarterWorkspace/${quarterId}`);
  }
}

export async function submitAnomalyDecision(params: {
  anomalyId: string;
  status: Exclude<AnomalyStatus, 'belum_diperiksa'>;
  correctedValue: string;
  confirmationNote: string;
  confirmedBy: string;
  confirmedByUid: string;
}): Promise<void> {
  const cleanedNote = sanitizeMultiline(params.confirmationNote, FIELD_LIMITS.NOTE_MAX);
  if (params.status === 'dibiarkan' && cleanedNote.length < FIELD_LIMITS.NOTE_MIN_DIBIARKAN) {
    throw new Error('Status Dibiarkan wajib menyertakan catatan penjelasan minimal 3 karakter.');
  }

  const path = `anomalies/${params.anomalyId}`;
  try {
    await updateDoc(doc(db, 'anomalies', params.anomalyId), {
      status: params.status,
      correctedValue: sanitizeStr(params.correctedValue, FIELD_LIMITS.VALUE_MAX),
      confirmationNote: cleanedNote,
      confirmedBy: sanitizeStr(params.confirmedBy, FIELD_LIMITS.NAME_MAX),
      confirmedByUid: sanitizeStr(params.confirmedByUid, FIELD_LIMITS.ID_MAX),
      confirmedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function uploadAllocationsBatch(params: {
  quarter: QuarterPeriod;
  rows: ParsedAllocationRow[];
  mode: 'merge' | 'replace';
  syncAnomalies: boolean;
  existingAllocations: OfficerAllocation[];
  existingAnomalies: AnomalyRecord[];
  actorName: string;
  onProgress?: (pct: number) => void;
}): Promise<{ savedCount: number; syncedAnomaliesCount: number }> {
  const { quarter, rows, mode, syncAnomalies, existingAllocations, existingAnomalies, actorName, onProgress } = params;
  const ops: BatchOp[] = [];

  if (mode === 'replace') {
    for (const existing of existingAllocations) {
      ops.push({ type: 'delete', ref: doc(db, 'allocations', existing.id) });
    }
  }

  const existingById = new Map(existingAllocations.map((a) => [a.id, a]));
  const allocLookupByNks = new Map<string, ParsedAllocationRow>();
  const allocLookupByNksLoose = new Map<string, ParsedAllocationRow>();

  const dedupedRows = new Map<string, ParsedAllocationRow>();
  for (const row of rows) {
    const exactKey = normalizeNks(row.nks);
    const looseKey = normalizeNksLoose(row.nks);
    const docId = toSafeDocId(`alloc_${quarter.id}_${exactKey || row.nks}`, 'alloc');
    dedupedRows.set(docId, row);
    if (exactKey) allocLookupByNks.set(exactKey, row);
    if (looseKey) allocLookupByNksLoose.set(looseKey, row);
  }

  for (const [docId, row] of dedupedRows.entries()) {
    const ref = doc(db, 'allocations', docId);
    if (mode === 'merge' && existingById.has(docId)) {
      ops.push({
        type: 'update',
        ref,
        data: {
          kodeWilayah: sanitizeStr(row.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
          nks: sanitizeStr(row.nks, FIELD_LIMITS.NKS_MAX),
          kecamatan: sanitizeStr(row.kecamatan, FIELD_LIMITS.AREA_MAX),
          desa: sanitizeStr(row.desa, FIELD_LIMITS.AREA_MAX),
          pplName: sanitizeStr(row.pplName, FIELD_LIMITS.NAME_MAX),
          pmlName: sanitizeStr(row.pmlName, FIELD_LIMITS.NAME_MAX),
          pplCode: sanitizeStr(row.pplCode, FIELD_LIMITS.CODE_MAX),
          pmlCode: sanitizeStr(row.pmlCode, FIELD_LIMITS.CODE_MAX),
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      ops.push({
        type: 'set',
        ref,
        data: {
          quarterId: quarter.id,
          kodeWilayah: sanitizeStr(row.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
          nks: sanitizeStr(row.nks, FIELD_LIMITS.NKS_MAX),
          kecamatan: sanitizeStr(row.kecamatan, FIELD_LIMITS.AREA_MAX),
          desa: sanitizeStr(row.desa, FIELD_LIMITS.AREA_MAX),
          pplName: sanitizeStr(row.pplName, FIELD_LIMITS.NAME_MAX),
          pmlName: sanitizeStr(row.pmlName, FIELD_LIMITS.NAME_MAX),
          pplCode: sanitizeStr(row.pplCode, FIELD_LIMITS.CODE_MAX),
          pmlCode: sanitizeStr(row.pmlCode, FIELD_LIMITS.CODE_MAX),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  let syncedAnomaliesCount = 0;
  if (syncAnomalies && existingAnomalies.length > 0) {
    for (const anomaly of existingAnomalies) {
      const matched =
        allocLookupByNks.get(normalizeNks(anomaly.nks)) ||
        allocLookupByNksLoose.get(normalizeNksLoose(anomaly.nks));
      if (matched) {
        ops.push({
          type: 'update',
          ref: doc(db, 'anomalies', anomaly.id),
          data: {
            pplName: sanitizeStr(matched.pplName || anomaly.pplName, FIELD_LIMITS.NAME_MAX),
            pmlName: sanitizeStr(matched.pmlName || anomaly.pmlName, FIELD_LIMITS.NAME_MAX),
            kecamatan: sanitizeStr(matched.kecamatan || anomaly.kecamatan, FIELD_LIMITS.AREA_MAX),
            desa: sanitizeStr(matched.desa || anomaly.desa, FIELD_LIMITS.AREA_MAX),
            kodeWilayah: sanitizeStr(matched.kodeWilayah || anomaly.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
            updatedAt: serverTimestamp(),
          },
        });
        syncedAnomaliesCount += 1;
      }
    }
  }

  await commitBatchedOps(ops, 'allocations', onProgress);

  const finalCount =
    mode === 'replace'
      ? dedupedRows.size
      : new Set([...existingAllocations.map((a) => a.id), ...dedupedRows.keys()]).size;

  try {
    await updateDoc(doc(db, 'quarters', quarter.id), {
      allocationCount: finalCount,
      dataVersion: quarter.dataVersion + 1,
      lastAdminAction: sanitizeStr(
        `Upload Alokasi Petugas (${dedupedRows.size} NKS, mode ${mode === 'replace' ? 'Timpa' : 'Gabung'})`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      lastAdminUpdateBy: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quarters/${quarter.id}`);
  }

  return { savedCount: dedupedRows.size, syncedAnomaliesCount };
}

/**
 * Create or update a single Officer Allocation directly from the Admin UI (without file upload),
 * optionally syncing updated PML/PCL/Wilayah fields to all matching anomalies sharing the same NKS.
 */
export async function upsertSingleAllocation(params: {
  quarter: QuarterPeriod;
  existingAllocationId?: string | null;
  nks: string;
  kodeWilayah: string;
  kecamatan: string;
  desa: string;
  pplName: string;
  pmlName: string;
  pplCode?: string;
  pmlCode?: string;
  syncAnomalies: boolean;
  existingAllocations: OfficerAllocation[];
  existingAnomalies: AnomalyRecord[];
  actorName: string;
}): Promise<{ syncedAnomaliesCount: number }> {
  const cleanNks = sanitizeStr(params.nks, FIELD_LIMITS.NKS_MAX);
  const cleanPml = sanitizeStr(params.pmlName, FIELD_LIMITS.NAME_MAX);
  const cleanPpl = sanitizeStr(params.pplName, FIELD_LIMITS.NAME_MAX);
  const cleanKec = sanitizeStr(params.kecamatan, FIELD_LIMITS.AREA_MAX);
  const cleanDesa = sanitizeStr(params.desa, FIELD_LIMITS.AREA_MAX);
  const cleanKodeWil = sanitizeStr(params.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX);
  const cleanPplCode = sanitizeStr(params.pplCode || '', FIELD_LIMITS.CODE_MAX);
  const cleanPmlCode = sanitizeStr(params.pmlCode || '', FIELD_LIMITS.CODE_MAX);

  if (!cleanNks) {
    throw new Error('Nomor Kode Sampel (NKS) wajib diisi.');
  }
  if (!cleanPml && !cleanPpl) {
    throw new Error('Minimal Nama PML atau Nama PCL wajib diisi.');
  }

  const exactKey = normalizeNks(cleanNks);
  const looseKey = normalizeNksLoose(cleanNks);
  const computedId = toSafeDocId(`alloc_${params.quarter.id}_${exactKey || cleanNks}`, 'alloc');
  const targetId = params.existingAllocationId || computedId;
  const ref = doc(db, 'allocations', targetId);

  const ops: BatchOp[] = [];
  const existsInList = params.existingAllocations.some((a) => a.id === targetId);
  let docExists = existsInList;
  if (!docExists) {
    const snap = await getDoc(ref);
    docExists = snap.exists();
  }

  if (docExists) {
    ops.push({
      type: 'update',
      ref,
      data: {
        kodeWilayah: cleanKodeWil,
        nks: cleanNks,
        kecamatan: cleanKec,
        desa: cleanDesa,
        pplName: cleanPpl,
        pmlName: cleanPml,
        pplCode: cleanPplCode,
        pmlCode: cleanPmlCode,
        updatedAt: serverTimestamp(),
      },
    });
  } else {
    ops.push({
      type: 'set',
      ref,
      data: {
        quarterId: params.quarter.id,
        kodeWilayah: cleanKodeWil,
        nks: cleanNks,
        kecamatan: cleanKec,
        desa: cleanDesa,
        pplName: cleanPpl,
        pmlName: cleanPml,
        pplCode: cleanPplCode,
        pmlCode: cleanPmlCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  let syncedAnomaliesCount = 0;
  if (params.syncAnomalies && params.existingAnomalies.length > 0) {
    for (const anomaly of params.existingAnomalies) {
      const matchExact = exactKey && normalizeNks(anomaly.nks) === exactKey;
      const matchLoose = looseKey && normalizeNksLoose(anomaly.nks) === looseKey;
      if (matchExact || matchLoose) {
        ops.push({
          type: 'update',
          ref: doc(db, 'anomalies', anomaly.id),
          data: {
            pplName: sanitizeStr(cleanPpl || anomaly.pplName, FIELD_LIMITS.NAME_MAX),
            pmlName: sanitizeStr(cleanPml || anomaly.pmlName, FIELD_LIMITS.NAME_MAX),
            kecamatan: sanitizeStr(cleanKec || anomaly.kecamatan, FIELD_LIMITS.AREA_MAX),
            desa: sanitizeStr(cleanDesa || anomaly.desa, FIELD_LIMITS.AREA_MAX),
            kodeWilayah: sanitizeStr(cleanKodeWil || anomaly.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
            updatedAt: serverTimestamp(),
          },
        });
        syncedAnomaliesCount += 1;
      }
    }
  }

  await commitBatchedOps(ops, `allocations/${targetId}`);

  const nextIds = new Set(params.existingAllocations.map((a) => a.id));
  nextIds.add(targetId);

  try {
    await updateDoc(doc(db, 'quarters', params.quarter.id), {
      allocationCount: nextIds.size,
      dataVersion: params.quarter.dataVersion + 1,
      lastAdminAction: sanitizeStr(
        `${docExists ? 'Mengubah' : 'Menambah'} Alokasi NKS ${cleanNks}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      lastAdminUpdateBy: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quarters/${params.quarter.id}`);
  }

  return { syncedAnomaliesCount };
}

export async function deleteSingleAllocation(params: {
  quarter: QuarterPeriod;
  allocation: OfficerAllocation;
  existingAllocations: OfficerAllocation[];
  actorName: string;
}): Promise<void> {
  const path = `allocations/${params.allocation.id}`;
  try {
    await deleteDoc(doc(db, 'allocations', params.allocation.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  const nextCount = Math.max(
    0,
    params.existingAllocations.filter((a) => a.id !== params.allocation.id).length
  );

  try {
    await updateDoc(doc(db, 'quarters', params.quarter.id), {
      allocationCount: nextCount,
      dataVersion: params.quarter.dataVersion + 1,
      lastAdminAction: sanitizeStr(
        `Menghapus Alokasi NKS ${params.allocation.nks}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      lastAdminUpdateBy: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quarters/${params.quarter.id}`);
  }
}

export async function uploadGuidesBatch(params: {
  quarter: QuarterPeriod;
  rows: ParsedGuideRow[];
  mode: 'merge' | 'replace';
  existingGuides: AnomalyGuide[];
  actorName: string;
  onProgress?: (pct: number) => void;
}): Promise<{ savedCount: number }> {
  const { quarter, rows, mode, existingGuides, actorName, onProgress } = params;
  const ops: BatchOp[] = [];

  if (mode === 'replace') {
    for (const existing of existingGuides) {
      ops.push({ type: 'delete', ref: doc(db, 'anomalyGuides', existing.id) });
    }
  }

  const existingById = new Map(existingGuides.map((g) => [g.id, g]));
  const dedupedRows = new Map<string, ParsedGuideRow>();
  for (const row of rows) {
    const docId = toSafeDocId(`guide_${quarter.id}_${row.anomalyCode}`, 'guide');
    dedupedRows.set(docId, row);
  }

  for (const [docId, row] of dedupedRows.entries()) {
    const ref = doc(db, 'anomalyGuides', docId);
    if (mode === 'merge' && existingById.has(docId)) {
      ops.push({
        type: 'update',
        ref,
        data: {
          anomalyCode: sanitizeStr(row.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
          anomalyCategory: sanitizeStr(row.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
          anomalyExplanation: sanitizeMultiline(row.anomalyExplanation, FIELD_LIMITS.GUIDE_TEXT_MAX),
          repairInstruction: sanitizeMultiline(row.repairInstruction, FIELD_LIMITS.GUIDE_TEXT_MAX),
          priority: row.priority,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      ops.push({
        type: 'set',
        ref,
        data: {
          quarterId: quarter.id,
          anomalyCode: sanitizeStr(row.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
          anomalyCategory: sanitizeStr(row.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
          anomalyExplanation: sanitizeMultiline(row.anomalyExplanation, FIELD_LIMITS.GUIDE_TEXT_MAX),
          repairInstruction: sanitizeMultiline(row.repairInstruction, FIELD_LIMITS.GUIDE_TEXT_MAX),
          priority: row.priority,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  await commitBatchedOps(ops, 'anomalyGuides', onProgress);

  const finalCount =
    mode === 'replace'
      ? dedupedRows.size
      : new Set([...existingGuides.map((g) => g.id), ...dedupedRows.keys()]).size;

  try {
    await updateDoc(doc(db, 'quarters', quarter.id), {
      guideCount: finalCount,
      dataVersion: quarter.dataVersion + 1,
      lastAdminAction: sanitizeStr(
        `Upload Keterangan & Instruksi Anomali (${dedupedRows.size} kode)`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      lastAdminUpdateBy: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quarters/${quarter.id}`);
  }

  return { savedCount: dedupedRows.size };
}

/**
 * Create or update a single Anomaly Guide (Kamus Keterangan, Logika Validasi & Instruksi Perbaikan).
 */
export async function upsertAnomalyGuide(params: {
  quarter: QuarterPeriod;
  anomalyCode: string;
  anomalyCategory: string;
  validationRule: string;
  explanation: string;
  repairInstruction: string;
  existingGuides: AnomalyGuide[];
  actorName: string;
}): Promise<void> {
  const cleanCode = sanitizeStr(
    params.anomalyCode.trim().toUpperCase(),
    FIELD_LIMITS.ANOMALY_CODE_MAX
  );
  if (!cleanCode) {
    throw new Error('Kode anomali wajib diisi (mis. Q1, Q16, atau Q22).');
  }
  const combinedExplanation = sanitizeMultiline(
    encodeGuideExplanation(params.validationRule, params.explanation),
    FIELD_LIMITS.GUIDE_TEXT_MAX
  );
  const cleanInstruction = sanitizeMultiline(
    params.repairInstruction,
    FIELD_LIMITS.GUIDE_TEXT_MAX
  );
  if (!combinedExplanation || !cleanInstruction) {
    throw new Error('Keterangan anomali dan instruksi perbaikan wajib diisi.');
  }

  const docId = toSafeDocId(`guide_${params.quarter.id}_${cleanCode}`, 'guide');
  const existing = params.existingGuides.find(
    (g) => g.id === docId || g.anomalyCode.toUpperCase() === cleanCode
  );
  const targetId = existing && !existing.id.startsWith('builtin_') ? existing.id : docId;
  const ref = doc(db, 'anomalyGuides', targetId);
  const path = `anomalyGuides/${targetId}`;

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        anomalyCode: cleanCode,
        anomalyCategory: sanitizeStr(
          params.anomalyCategory || 'Validasi SERUTI',
          FIELD_LIMITS.ANOMALY_CATEGORY_MAX
        ),
        anomalyExplanation: combinedExplanation,
        repairInstruction: cleanInstruction,
        priority: 'Sedang',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        quarterId: params.quarter.id,
        anomalyCode: cleanCode,
        anomalyCategory: sanitizeStr(
          params.anomalyCategory || 'Validasi SERUTI',
          FIELD_LIMITS.ANOMALY_CATEGORY_MAX
        ),
        anomalyExplanation: combinedExplanation,
        repairInstruction: cleanInstruction,
        priority: 'Sedang',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  const persistedIds = new Set(
    params.existingGuides.filter((g) => !g.id.startsWith('builtin_')).map((g) => g.id)
  );
  persistedIds.add(targetId);

  try {
    await updateDoc(doc(db, 'quarters', params.quarter.id), {
      guideCount: persistedIds.size,
      dataVersion: params.quarter.dataVersion + 1,
      lastAdminAction: sanitizeStr(
        `Memperbarui kamus anomali ${cleanCode}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      lastAdminUpdateBy: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quarters/${params.quarter.id}`);
  }
}

export async function deleteAnomalyGuide(params: {
  quarter: QuarterPeriod;
  guide: AnomalyGuide;
  existingGuides: AnomalyGuide[];
  actorName: string;
}): Promise<void> {
  if (params.guide.id.startsWith('builtin_')) {
    throw new Error(
      'Panduan bawaan belum tersimpan di database triwulan. Gunakan tombol "Muat Kamus Resmi Q1–Q21" atau Edit terlebih dahulu.'
    );
  }
  const path = `anomalyGuides/${params.guide.id}`;
  try {
    await deleteDoc(doc(db, 'anomalyGuides', params.guide.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  const nextCount = Math.max(
    0,
    params.existingGuides.filter(
      (g) => !g.id.startsWith('builtin_') && g.id !== params.guide.id
    ).length
  );

  try {
    await updateDoc(doc(db, 'quarters', params.quarter.id), {
      guideCount: nextCount,
      dataVersion: params.quarter.dataVersion + 1,
      lastAdminAction: sanitizeStr(
        `Menghapus kamus anomali ${params.guide.anomalyCode}`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      lastAdminUpdateBy: sanitizeStr(params.actorName, FIELD_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quarters/${params.quarter.id}`);
  }
}

export async function seedOfficialGuidesToQuarter(params: {
  quarter: QuarterPeriod;
  existingGuides: AnomalyGuide[];
  mode: 'merge' | 'replace';
  actorName: string;
}): Promise<{ savedCount: number }> {
  const rows: ParsedGuideRow[] = OFFICIAL_SERUTI_GUIDES.map((seed, idx) => ({
    rowIndex: idx + 1,
    anomalyCode: seed.anomalyCode,
    anomalyCategory: seed.anomalyCategory,
    anomalyExplanation: encodeGuideExplanation(seed.validationRule, seed.explanation),
    repairInstruction: seed.repairInstruction,
    priority: 'Sedang',
  }));

  return uploadGuidesBatch({
    quarter: params.quarter,
    rows,
    mode: params.mode,
    existingGuides: params.existingGuides.filter((g) => !g.id.startsWith('builtin_')),
    actorName: params.actorName,
  });
}

export async function uploadAnomaliesBatch(params: {
  quarter: QuarterPeriod;
  rows: ParsedAnomalyRow[];
  mode: 'merge' | 'replace';
  existingAnomalies: AnomalyRecord[];
  actorName: string;
  onProgress?: (pct: number) => void;
}): Promise<{ inserted: number; updated: number }> {
  const { quarter, rows, mode, existingAnomalies, actorName, onProgress } = params;
  const ops: BatchOp[] = [];

  if (mode === 'replace') {
    for (const existing of existingAnomalies) {
      ops.push({ type: 'delete', ref: doc(db, 'anomalies', existing.id) });
    }
  }

  const existingByKey = new Map(
    existingAnomalies.map((a) => [a.recordKey.toLowerCase(), a])
  );

  const dedupedRows = new Map<string, ParsedAnomalyRow>();
  for (const row of rows) {
    dedupedRows.set(row.recordKey.toLowerCase(), row);
  }

  let inserted = 0;
  let updated = 0;

  for (const [keyLower, row] of dedupedRows.entries()) {
    const existing = mode === 'merge' ? existingByKey.get(keyLower) : undefined;
    if (existing) {
      ops.push({
        type: 'update',
        ref: doc(db, 'anomalies', existing.id),
        data: {
          kodeWilayah: sanitizeStr(row.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
          nks: sanitizeStr(row.nks, FIELD_LIMITS.NKS_MAX),
          noRuta: sanitizeStr(row.noRuta, FIELD_LIMITS.NO_RUTA_MAX),
          namaKrt: sanitizeStr(row.namaKrt, FIELD_LIMITS.NAME_MAX),
          kecamatan: sanitizeStr(row.kecamatan, FIELD_LIMITS.AREA_MAX),
          desa: sanitizeStr(row.desa, FIELD_LIMITS.AREA_MAX),
          anomalyCode: sanitizeStr(row.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
          anomalyCategory: sanitizeStr(row.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
          anomalyDescription: sanitizeMultiline(row.anomalyDescription, FIELD_LIMITS.ANOMALY_DESC_MAX),
          variableName: sanitizeStr(row.variableName, FIELD_LIMITS.VARIABLE_NAME_MAX),
          initialValue: sanitizeStr(row.initialValue, FIELD_LIMITS.VALUE_MAX),
          pplName: sanitizeStr(row.pplName, FIELD_LIMITS.NAME_MAX),
          pmlName: sanitizeStr(row.pmlName, FIELD_LIMITS.NAME_MAX),
          updatedAt: serverTimestamp(),
        },
      });
      updated += 1;
    } else {
      const docId = toSafeDocId(`anm_${quarter.id}_${row.recordKey}`, 'anm');
      ops.push({
        type: 'set',
        ref: doc(db, 'anomalies', docId),
        data: {
          quarterId: quarter.id,
          recordKey: sanitizeStr(row.recordKey, FIELD_LIMITS.RECORD_KEY_MAX),
          kodeWilayah: sanitizeStr(row.kodeWilayah, FIELD_LIMITS.KODE_WILAYAH_MAX),
          nks: sanitizeStr(row.nks, FIELD_LIMITS.NKS_MAX),
          noRuta: sanitizeStr(row.noRuta, FIELD_LIMITS.NO_RUTA_MAX),
          namaKrt: sanitizeStr(row.namaKrt, FIELD_LIMITS.NAME_MAX),
          kecamatan: sanitizeStr(row.kecamatan, FIELD_LIMITS.AREA_MAX),
          desa: sanitizeStr(row.desa, FIELD_LIMITS.AREA_MAX),
          anomalyCode: sanitizeStr(row.anomalyCode, FIELD_LIMITS.ANOMALY_CODE_MAX),
          anomalyCategory: sanitizeStr(row.anomalyCategory, FIELD_LIMITS.ANOMALY_CATEGORY_MAX),
          anomalyDescription: sanitizeMultiline(row.anomalyDescription, FIELD_LIMITS.ANOMALY_DESC_MAX),
          variableName: sanitizeStr(row.variableName, FIELD_LIMITS.VARIABLE_NAME_MAX),
          initialValue: sanitizeStr(row.initialValue, FIELD_LIMITS.VALUE_MAX),
          correctedValue: '',
          pplName: sanitizeStr(row.pplName, FIELD_LIMITS.NAME_MAX),
          pmlName: sanitizeStr(row.pmlName, FIELD_LIMITS.NAME_MAX),
          status: 'belum_diperiksa',
          confirmationNote: '',
          confirmedBy: '',
          confirmedByUid: '',
          confirmedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
      inserted += 1;
    }
  }

  await commitBatchedOps(ops, 'anomalies', onProgress);

  const finalCount =
    mode === 'replace'
      ? inserted
      : existingAnomalies.length + inserted;

  try {
    await updateDoc(doc(db, 'quarters', quarter.id), {
      anomalyCount: finalCount,
      dataVersion: quarter.dataVersion + 1,
      lastAdminAction: sanitizeStr(
        `Upload Tarikan Anomali (${inserted} baru, ${updated} diperbarui, mode ${mode === 'replace' ? 'Timpa' : 'Gabung'})`,
        FIELD_LIMITS.ADMIN_ACTION_MAX
      ),
      lastAdminUpdateBy: sanitizeStr(actorName, FIELD_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quarters/${quarter.id}`);
  }

  return { inserted, updated };
}
