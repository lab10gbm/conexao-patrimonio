# Security Specification — Patrimônio 10º GBM Firestore Rules

## 1. Data Invariants
1. **Strict Ownership & Parent Gate**: Every subcollection document (`assetOverrides`, `colorRules`, `siscomLinks`, `preferences`) MUST belong to an existing `/users/{userId}` workspace whose `ownerId == request.auth.uid`, and every child document MUST set `ownerId == request.auth.uid` (immutable on update).
2. **Verified Identity**: All reads and writes require an authenticated, email-verified user (`request.auth != null && request.auth.token.email_verified == true`).
3. **No PII Exposure**: `/users/{userId}` stores only `ownerId`, `displayName`, `createdAt`, `updatedAt` (no email, phone, or address) and is strictly readable only by the owner (`request.auth.uid == userId`).
4. **No Blanket Reads**: Every `allow list` rule explicitly enforces `existing().ownerId == request.auth.uid` and verifies parent ownership.
5. **Path Hardening**: All single-document path IDs (`userId`, `overrideId`, `ruleId`, `linkId`, `prefId`) MUST satisfy `isValidId()` (`^[a-zA-Z0-9_-]+$`, 1–128 chars).
6. **Strict Schema & Bounds**: Every string field enforces `.size()` limits verbatim from `firebase-blueprint.json`; arrays enforce `.size()` limits and index-0 element type checks; shadow/ghost fields are rejected via `hasOnly(...)`.
7. **Temporal Integrity**: `createdAt == request.time` on create (immutable on update) and `updatedAt == request.time` on create and update.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated read** on `/users/alice/assetOverrides/2192`.
2. **Unverified email write** (`email_verified: false`) creating `/users/alice`.
3. **Cross-user read** (`bob` reading `/users/alice/assetOverrides/2192`).
4. **Identity spoofing** (`alice` creating `/users/alice/assetOverrides/2192` with `ownerId: "bob"`).
5. **Orphaned subcollection write** (`alice` creating `/users/alice/assetOverrides/2192` when `/users/alice` does not exist).
6. **Shadow / Ghost field injection** (`alice` creating `/users/alice/assetOverrides/2192` with extra field `isAdmin: true`).
7. **ID poisoning** (`alice` writing `/users/alice/assetOverrides/../../etc/passwd` or 200-char ID).
8. **Value poisoning / Resource exhaustion** (`alice` writing `observations` of length 2500 > 2000).
9. **Invalid hex pattern** (`alice` creating `/users/alice/colorRules/c1` with `hex: "not-a-color"`).
10. **Immutable field tampering** (`alice` updating `createdAt` or `ownerId` on an existing override).
11. **Timestamp spoofing** (`alice` creating a `siscomLink` with client timestamp instead of `request.time`).
12. **Unbounded array poisoning** (`alice` writing `disabledBuiltinIds` with 25 elements > 20 or non-string element `[123]`).
