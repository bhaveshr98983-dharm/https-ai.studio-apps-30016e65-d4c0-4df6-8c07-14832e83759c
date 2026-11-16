# Security Specification & Red-Team Audit Plan

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}` and its subcollections (`lotRules`, `brokerAccounts`, `trades`) is strictly readable and writable only by the authenticated owner (`request.auth.uid == userId`) with verified email (`request.auth.token.email_verified == true`).
2. **No Cross-User Leakage**: Blanket `list` or `get` queries across `/users` are denied. Subcollection `list` operations explicitly verify `resource.data.userId == request.auth.uid`.
3. **Referential Integrity**: A `TradeEntry` in `/users/{userId}/trades/{tradeId}` cannot be created unless its `accountId` references an existing `BrokerAccount` at `/users/{userId}/brokerAccounts/{accountId}`.
4. **Immutable Ownership & Timestamps**: `uid` / `userId` and `createdAt` are immutable after creation. All `createdAt` and `updatedAt` fields must equal `request.time`.
5. **Strict Schema & Bounds**: Unknown fields ("ghost fields") are rejected via `keys().hasAll(...) && keys().hasOnly(...)` on `create` and `affectedKeys().hasOnly(...)` on `update`. All string lengths, enums, and numeric ranges are enforced.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read of `/users/userA/brokerAccounts/acc1` -> DENIED (`request.auth == null`).
2. Authenticated `userB` reading `/users/userA/brokerAccounts/acc1` -> DENIED (`uid != userId`).
3. Unverified email user writing `/users/userA` -> DENIED (`email_verified != true`).
4. Creating `/users/userA` with ghost field `isAdmin: true` -> DENIED (`keys().hasOnly(...)`).
5. Creating `/users/userA/trades/t1` with spoofed `userId: "userB"` -> DENIED (`data.userId == request.auth.uid`).
6. Creating `/users/userA/trades/t1` referencing non-existent `accountId: "fake_acc"` -> DENIED (`exists(...)` fails).
7. Creating `/users/userA/brokerAccounts/acc1` with client-forged `createdAt` -> DENIED (`createdAt == request.time`).
8. Updating `/users/userA/trades/t1` while mutating `createdAt` or `userId` -> DENIED (immutable check + `affectedKeys().hasOnly(...)`).
9. Creating `/users/userA/trades/t1` with 2KB string in `notes` (> 300 chars) -> DENIED (`notes.size() <= 300`).
10. Creating `/users/userA/brokerAccounts/acc1` with `dailyTargetPercent: 250` (> 100) -> DENIED (range guard).
11. Creating `/users/userA/trades/bad$id!` with invalid path ID -> DENIED (`isValidId`).
12. Querying `list` on `/users/userA/trades` as `userB` -> DENIED (`isOwner(userId)` + `resource.data.userId == request.auth.uid`).
