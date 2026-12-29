/**
 * Phase 0 Security TDD Test Specification for Patrimônio 10º GBM Firestore Rules.
 * Verifies all 12 adversarial ("Dirty Dozen") payloads against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: { uid: string; emailVerified: boolean } | null;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on assetOverrides',
    actor: null,
    operation: 'get',
    path: '/users/alice/assetOverrides/2192',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email creating workspace',
    actor: { uid: 'alice', emailVerified: false },
    operation: 'create',
    path: '/users/alice',
    payload: { ownerId: 'alice', displayName: 'Alice' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user read attempt',
    actor: { uid: 'bob', emailVerified: true },
    operation: 'get',
    path: '/users/alice/assetOverrides/2192',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity spoofing ownerId mismatch',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'create',
    path: '/users/alice/assetOverrides/2192',
    payload: { ownerId: 'bob', inventoryKey: '2192' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned subcollection write without parent workspace',
    actor: { uid: 'newUser', emailVerified: true },
    operation: 'create',
    path: '/users/newUser/assetOverrides/2192',
    payload: { ownerId: 'newUser', inventoryKey: '2192' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow / ghost field injection',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'create',
    path: '/users/alice/assetOverrides/2192',
    payload: { ownerId: 'alice', inventoryKey: '2192', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Path variable ID poisoning (>128 chars)',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'create',
    path: `/users/alice/assetOverrides/${'a'.repeat(150)}`,
    payload: { ownerId: 'alice', inventoryKey: '2192' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Value poisoning observations exceeding 2000 chars',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'update',
    path: '/users/alice/assetOverrides/2192',
    payload: { ownerId: 'alice', inventoryKey: '2192', observations: 'x'.repeat(2500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Invalid hex color pattern on colorRule',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'create',
    path: '/users/alice/colorRules/color-1',
    payload: {
      ownerId: 'alice',
      ruleId: 'color-1',
      hex: 'not-a-color',
      name: 'Invalid',
      description: '',
      category: 'custom',
      sortOrder: 0,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable ownerId modification on update',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'update',
    path: '/users/alice/assetOverrides/2192',
    payload: { ownerId: 'bob', inventoryKey: '2192' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client-spoofed timestamp on siscomLinks create',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'create',
    path: '/users/alice/siscomLinks/siscom-1',
    payload: {
      ownerId: 'alice',
      siscomId: 'siscom-1',
      inventoryKey: '2192',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unbounded array poisoning on workspace preferences',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'create',
    path: '/users/alice/preferences/workspace',
    payload: {
      ownerId: 'alice',
      disabledBuiltinIds: Array.from({ length: 25 }, (_, i) => `id-${i}`),
      hiddenColumnIds: [123],
    },
    expected: 'PERMISSION_DENIED',
  },
];
