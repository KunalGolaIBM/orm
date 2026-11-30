/** The SQL capabilities Db2 LUW 12.1 offers through this adapter. */
export const db2AdapterCapabilities = {
  sql: {
    orderBy: true,
    limit: true,
    lateral: false,
    jsonAgg: false,
    returning: false,
    foreignKeys: true,
    enums: false,
    insertOnConflictSkip: false,
    insertOnConflictWithoutTarget: false,
  },
} as const;
