# Security Specification — Relay Auth & User Profiles

## 1. Data Invariants
1. Every document in `/users/{userId}` MUST have `uid == request.auth.uid` and `userId == request.auth.uid`.
2. `/users/{userId}` contains PII (`email`); only the owning verified user may read or write it. Collection `list` queries are strictly forbidden.
3. No extra/shadow fields are allowed on create (`hasOnly`) or update (`affectedKeys().hasOnly`).
4. `uid`, `email`, and `createdAt` are immutable after creation; updates may only modify `displayName` and `updatedAt`.
5. Timestamps (`createdAt`, `updatedAt`) MUST equal `request.time`.
6. Document IDs must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
7. Write operations require `request.auth.token.email_verified == true`.
8. Unmatched paths fall through to the global default-deny rule.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated read**: `GET /users/user123` with `auth: null` -> `PERMISSION_DENIED`.
2. **Cross-user read (PII leak)**: `GET /users/alice` with `auth.uid: "bob"` -> `PERMISSION_DENIED`.
3. **Collection list scraping**: `LIST /users` with `auth.uid: "alice"` -> `PERMISSION_DENIED`.
4. **Unverified email write**: `CREATE /users/alice` with `email_verified: false` -> `PERMISSION_DENIED`.
5. **Identity spoofing**: `CREATE /users/alice` with `auth.uid: "bob"` and `data.uid: "alice"` -> `PERMISSION_DENIED`.
6. **Shadow field on create**: `CREATE /users/alice` including `isAdmin: true` -> `PERMISSION_DENIED`.
7. **Shadow field on update**: `UPDATE /users/alice` including `role: "admin"` -> `PERMISSION_DENIED`.
8. **Immutable field mutation**: `UPDATE /users/alice` changing `createdAt` or `email` -> `PERMISSION_DENIED`.
9. **Client-forged timestamp**: `CREATE /users/alice` with `createdAt: "2020-01-01T00:00:00Z"` -> `PERMISSION_DENIED`.
10. **Oversized string poisoning**: `CREATE /users/alice` with `displayName` of 500 characters -> `PERMISSION_DENIED`.
11. **ID poisoning**: `CREATE /users/bad$id..with..chars` -> `PERMISSION_DENIED`.
12. **Missing required field / wrong type**: `CREATE /users/alice` with `displayName: 12345` or missing `email` -> `PERMISSION_DENIED`.
