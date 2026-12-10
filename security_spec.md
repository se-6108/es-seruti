# Security Specification — Es Serut-I RBAC & Email Allowlist

## 1. Data Invariants
1. **Verified Email Allowlist Gate**: Only the bootstrap Admin (`fayadh.latsar91@gmail.com`) or a Google-verified email pre-registered by an Admin in `/allowedEmails/{emailLower}` can read workspace collections (`quarters`, `allocations`, `anomalyGuides`, `anomalies`) or create/sync their `/users/{uid}` profile.
2. **Three-Tier RBAC (`admin`, `pml`, `supervisor`)**:
   - `admin`: Full CRUD on `allowedEmails`, `quarters`, `allocations`, `anomalyGuides`, `anomalies`, and `users`.
   - `pml`: Read access to all workspace records; write access ONLY on `anomalies` where `existing().pmlName.lower() == allowedEmails/{emailLower}.officerName.lower()` and the quarter is unlocked.
   - `supervisor`: Strictly read-only access to all workspace records; zero write permissions on `anomalies`, `quarters`, `allocations`, `anomalyGuides`, or `allowedEmails`.
3. **No Self-Escalation / No PML Spoofing**: Users cannot assign themselves a role or arbitrary `officerName` when creating or updating `/users/{uid}`. Role and `officerName` are derived strictly from `/allowedEmails/{emailLower}` (or bootstrap admin).
4. **PII Isolation**: `/allowedEmails/{emailId}` can only be read by `isAdmin()` or by the authenticated user whose verified email matches `emailId`. `/users/{uid}` can only be read by `isOwner(uid)` or `isAdmin()`.
5. **Mandatory Note on `dibiarkan`**: Updating an anomaly to `dibiarkan` strictly requires `confirmationNote.size() >= 3`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unregistered verified Google user attempts `list` on `/anomalies` -> DENIED (`isRegisteredUser()` fails).
2. Unverified email spoofing bootstrap admin email (`email_verified: false`) attempts `get` on `/quarters/2026-Q4` -> DENIED.
3. Registered `pml` ("JULKIPLI") attempts `update` on an anomaly owned by another PML ("PRADONO GIRSANG") -> DENIED (`isPmlOwnerOfAnomaly(existing())` fails).
4. Registered `supervisor` attempts `update` on any anomaly -> DENIED (`role != 'pml'` and `!isAdmin()`).
5. Registered `pml` attempts `create` on `/allowedEmails/hacker@gmail.com` with `role: 'admin'` -> DENIED (`!isAdmin()`).
6. Registered `pml` attempts `get` on `/allowedEmails/other@gmail.com` -> DENIED (PII isolation).
7. Registered `pml` attempts `update` on `/users/{uid}` to change `officerName` to `"PRADONO GIRSANG"` -> DENIED (cannot alter `officerName` or `role` without Admin).
8. Registered `pml` attempts `update` on own anomaly with status `'dibiarkan'` and empty `confirmationNote: ''` -> DENIED (`confirmationNote.size() >= 3`).
9. Registered `pml` attempts shadow-field injection (`extraField: true`) on `/anomalies/{id}` -> DENIED (`keys().hasOnly(...)` + `affectedKeys().hasOnly(...)`).
10. Registered `pml` attempts `update` on own anomaly while `quarters/{quarterId}.isLocked == true` -> DENIED.
11. Registered `pml` attempts `update` on own anomaly with spoofed `confirmedByUid: 'other-uid'` -> DENIED.
12. Unauthenticated or `supervisor` attempts `delete` on `/quarters/2026-Q4` -> DENIED.
