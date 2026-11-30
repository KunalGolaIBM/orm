import { db2AdapterContractContributions } from './contract-contributions';

export const db2AdapterDescriptorMeta = {
  kind: 'adapter',
  familyId: 'sql',
  targetId: 'db2',
  id: 'db2',
  version: '0.0.1',
  capabilities: db2AdapterContractContributions.capabilities,
  types: {
    aggregateDescriptors: db2AdapterContractContributions.types.aggregateDescriptors,
  },
} as const;
