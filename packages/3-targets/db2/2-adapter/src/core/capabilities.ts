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
    // Upserts lower to MERGE, which always needs an ON condition: no targetless conflict clause.
    insertOnConflictSkip: true,
    insertOnConflictTarget: true,
    insertOnConflictWithoutTarget: false,
  },
} as const;
