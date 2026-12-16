/**
 * Firestore Security Rules Test Specification (Dirty Dozen Adversarial Suite)
 * Run against Firebase Emulator Suite (@firebase/rules-unit-testing)
 */
export const DIRTY_DOZEN_CASES = [
  { name: 'Unauthenticated read of private billing account', path: 'users/u1/private/account', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email create on users', path: 'users/u1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user read of private billing account', path: 'users/u1/private/account', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Self-assigned admin role on create', path: 'users/u1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field injection (isSuperuser)', path: 'users/u1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin self-activation of paid subscriptionStatus', path: 'users/u1/private/account', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Orphaned billing record without parent user doc', path: 'users/u99/private/account', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-owner uid spoof on workspace', path: 'users/u1/workspaces/default', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Oversized displayName > 120 chars', path: 'users/u1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Client-forged createdAt timestamp', path: 'users/u1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Unbounded appliances array > 25 items', path: 'users/u1/workspaces/default', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Blanket collection list on users by member', path: 'users', op: 'list', expected: 'PERMISSION_DENIED' },
] as const;
