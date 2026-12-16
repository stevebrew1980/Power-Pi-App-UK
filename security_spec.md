# VirtaPi Firestore Security Specification

## 1. Data Invariants
1. A user profile at `/users/{userId}` can only be created by the verified owner (`request.auth.uid == userId && email_verified == true`) and non-admins cannot self-assign `role: "admin"`.
2. Private PII & billing entitlements at `/users/{userId}/private/account` cannot exist without a parent `/users/{userId}` profile (`existsAfter` / `exists` Master Gate), and non-admins cannot elevate `planTier` or `subscriptionStatus` to `"active"`.
3. Workspace configurations at `/users/{userId}/workspaces/default` are strictly bounded (`appliances.size() <= 25`) and owned by `userId`.
4. All document IDs (`userId`, `workspaceId`) match `^[a-zA-Z0-9_\-]+$` with max length 128, and all timestamps (`createdAt`, `updatedAt`) match `request.time`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read of `/users/u1/private/account` -> PERMISSION_DENIED
2. Unverified email (`email_verified: false`) create on `/users/u1` -> PERMISSION_DENIED
3. Non-owner read of `/users/u1/private/account` as `u2` -> PERMISSION_DENIED
4. Self-escalation create on `/users/u1` with `role: "admin"` -> PERMISSION_DENIED
5. Shadow field injection on `/users/u1` (`isSuperuser: true`) -> PERMISSION_DENIED
6. Self-activation update on `/users/u1/private/account` setting `subscriptionStatus: "active"` as non-admin -> PERMISSION_DENIED
7. Orphaned billing doc create on `/users/u99/private/account` without `/users/u99` -> PERMISSION_DENIED
8. Cross-owner `uid` spoof on `/users/u1/workspaces/default` (`uid: "u2"`) -> PERMISSION_DENIED
9. Oversized `displayName` (> 120 chars) on `/users/u1` -> PERMISSION_DENIED
10. Client-forged `createdAt` timestamp (`createdAt != request.time`) -> PERMISSION_DENIED
11. Unbounded `appliances` array (> 25 items) on `/users/u1/workspaces/default` -> PERMISSION_DENIED
12. Blanket collection list on `/users` as regular member -> PERMISSION_DENIED
