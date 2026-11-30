import type { SqlAggregateDescriptor } from '@internal/sql-relational-core/aggregate-descriptor-registry';
import { db2AggregateDescriptors } from '@internal/target-db2/aggregates';
import { db2AdapterCapabilities } from './capabilities';

/**
 * What this adapter adds to every contract it runs: its capabilities and the aggregate overloads it lists. `prisma contract emit` reads them through the adapter's descriptor, and the TypeScript `defineContract` passes them to the contract build.
 */
export const db2AdapterContractContributions = {
  capabilities: db2AdapterCapabilities,
  types: {
    aggregateDescriptors: db2AggregateDescriptors satisfies ReadonlyArray<SqlAggregateDescriptor>,
  },
} as const;
