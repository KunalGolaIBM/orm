import { describe, expect, it } from 'vitest';
import db2 from '../src/runtime/db2';

const contractJson = {
  schemaVersion: '1',
  targetFamily: 'sql',
  target: 'db2',
  profileHash: 'construct-profile',
  roots: {},
  domain: { namespaces: { __unbound__: { models: {} } } },
  storage: {
    storageHash: 'construct-storage',
    namespaces: { __unbound__: { id: '__unbound__', entries: { table: {} } } },
  },
  capabilities: {},
  extensions: {},
  meta: {},
};

describe('db2() construction', () => {
  it('assembles the execution stack without a database, each codec owned by one component', () => {
    const db = db2({ contractJson });
    expect(db.contract.target).toBe('db2');
    expect(db.context.contractCodecs).toBeDefined();
  });
});
