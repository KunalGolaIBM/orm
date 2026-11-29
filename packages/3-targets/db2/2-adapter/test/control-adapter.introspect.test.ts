import { PrimaryKey } from '@internal/sql-schema-ir/types';
import { db2DataTypes } from '@internal/target-db2/data-types';
import { describe, expect, it } from 'vitest';
import { Db2ControlAdapter } from '../src/core/control-adapter';

type Row = Record<string, unknown>;

/** A control driver that answers each SYSCAT query by the catalog view it names. */
function catalogDriver(catalog: {
  tables?: Row[];
  columns?: Row[];
  keys?: Row[];
  references?: Row[];
  indexes?: Row[];
  indexColumns?: Row[];
}) {
  const sent: string[] = [];
  return {
    sent,
    familyId: 'sql' as const,
    targetId: 'db2' as const,
    async query<R = Row>(sql: string): Promise<{ rows: R[] }> {
      sent.push(sql);
      const view = /FROM SYSCAT\.(\w+)/i.exec(sql)?.[1]?.toUpperCase();
      const rows: Record<string, Row[] | undefined> = {
        TABLES: catalog.tables,
        COLUMNS: catalog.columns,
        KEYCOLUSE: catalog.keys,
        REFERENCES: catalog.references,
        INDEXES: catalog.indexes,
        INDEXCOLUSE: catalog.indexColumns,
      };
      return { rows: (view === undefined ? [] : (rows[view] ?? [])) as R[] };
    },
    async close() {},
  };
}

const adapter = () => new Db2ControlAdapter(db2DataTypes);

const column = (name: string, over: Row = {}): Row => ({
  TABNAME: 'USERS',
  COLNAME: name,
  COLNO: 0,
  TYPENAME: 'INTEGER',
  LENGTH: 4,
  SCALE: 0,
  NULLS: 'N',
  DEFAULT: null,
  IDENTITY: 'N',
  ...over,
});

describe('Db2ControlAdapter.introspect', () => {
  it('introspects an empty database', async () => {
    const schema = await adapter().introspect(catalogDriver({}));
    expect(schema.tables).toEqual({});
  });

  it('reads only user tables of the current schema, skipping the control tables', async () => {
    const driver = catalogDriver({});
    await adapter().introspect(driver);
    const tableQuery = driver.sent.find((sql) => /SYSCAT\.TABLES/i.test(sql)) ?? '';
    expect(tableQuery).toMatch(/TABSCHEMA\s*=\s*CURRENT SCHEMA/i);
    expect(tableQuery).toMatch(/TYPE\s*=\s*'T'/i);
    expect(tableQuery).toContain('_prisma_marker');
    expect(tableQuery).toContain('_prisma_ledger');
  });

  it('introspects columns: type text, nullability and identity', async () => {
    const schema = await adapter().introspect(
      catalogDriver({
        tables: [{ TABNAME: 'USERS' }],
        columns: [
          column('ID', { COLNO: 0, IDENTITY: 'Y' }),
          column('NAME', { COLNO: 1, TYPENAME: 'VARCHAR', LENGTH: 50, NULLS: 'N' }),
          column('BIO', { COLNO: 2, TYPENAME: 'CLOB', LENGTH: 1048576, NULLS: 'Y' }),
        ],
      }),
    );
    const users = schema.tables['USERS'];
    expect(Object.keys(users?.columns ?? {})).toEqual(['ID', 'NAME', 'BIO']);
    expect(users?.columns['ID']?.typeText).toBe('integer');
    expect(users?.columns['ID']?.nullable).toBe(false);
    expect(users?.columns['NAME']?.typeText).toBe('varchar(50)');
    expect(users?.columns['BIO']?.nullable).toBe(true);
  });

  it('resolves each reported type to the data type that claims it, with its parameters', async () => {
    const schema = await adapter().introspect(
      catalogDriver({
        tables: [{ TABNAME: 'USERS' }],
        columns: [
          column('A', { COLNO: 0, TYPENAME: 'VARCHAR', LENGTH: 50 }),
          column('B', { COLNO: 1, TYPENAME: 'CHARACTER', LENGTH: 3 }),
          column('C', { COLNO: 2, TYPENAME: 'DECIMAL', LENGTH: 10, SCALE: 2 }),
          column('D', { COLNO: 3, TYPENAME: 'TIMESTAMP', LENGTH: 10, SCALE: 6 }),
          column('E', { COLNO: 4, TYPENAME: 'TIMESTAMP', LENGTH: 7, SCALE: 0 }),
          column('F', { COLNO: 5, TYPENAME: 'BIGINT', LENGTH: 8 }),
          column('G', { COLNO: 6, TYPENAME: 'BLOB', LENGTH: 2097152 }),
          column('H', { COLNO: 7, TYPENAME: 'DOUBLE', LENGTH: 8 }),
          column('I', { COLNO: 8, TYPENAME: 'XML', LENGTH: 0 }),
        ],
      }),
    );
    const cols = schema.tables['USERS']?.columns ?? {};
    const stored = (name: string) => [cols[name]?.storedType?.id, cols[name]?.storedTypeParams];
    expect(stored('A')).toEqual(['db2/varchar', { length: 50 }]);
    expect(stored('B')).toEqual(['db2/char', { length: 3 }]);
    expect(stored('C')).toEqual(['db2/decimal', { precision: 10, scale: 2 }]);
    expect(stored('D')).toEqual(['db2/timestamp', { precision: 6 }]);
    expect(stored('E')).toEqual(['db2/timestamp', { precision: 0 }]);
    expect(stored('F')).toEqual(['db2/bigint', {}]);
    expect(stored('G')).toEqual(['db2/blob', {}]);
    expect(stored('H')).toEqual(['db2/double', {}]);
    // XML has no data type in this target: the column is still reported, as unresolved.
    expect(cols['I']?.storedType).toBeUndefined();
    expect(cols['I']?.typeText).toBe('xml');
  });

  it('reads defaults: functions, NULL and raw text', async () => {
    const schema = await adapter().introspect(
      catalogDriver({
        tables: [{ TABNAME: 'USERS' }],
        columns: [
          column('CREATED', {
            COLNO: 0,
            TYPENAME: 'TIMESTAMP',
            LENGTH: 10,
            SCALE: 6,
            DEFAULT: 'CURRENT TIMESTAMP',
          }),
          column('DAY', { COLNO: 1, TYPENAME: 'DATE', LENGTH: 4, DEFAULT: 'CURRENT DATE' }),
          column('NOTE', { COLNO: 2, TYPENAME: 'VARCHAR', LENGTH: 5, DEFAULT: 'NULL' }),
          column('WHO', { COLNO: 3, TYPENAME: 'VARCHAR', LENGTH: 30, DEFAULT: 'USER' }),
          column('PLAIN', { COLNO: 4 }),
        ],
      }),
    );
    const cols = schema.tables['USERS']?.columns ?? {};
    expect(cols['CREATED']?.default).toBe('CURRENT TIMESTAMP');
    expect(cols['CREATED']?.resolvedDefault).toEqual({ kind: 'function', expression: 'now()' });
    expect(cols['DAY']?.resolvedDefault).toEqual({ kind: 'function', expression: 'current_date' });
    expect(cols['NOTE']?.resolvedDefault).toEqual({ kind: 'literal', value: null });
    expect(cols['WHO']?.resolvedDefault).toEqual({ kind: 'function', expression: 'USER' });
    expect(cols['PLAIN']?.default).toBeUndefined();
    expect(cols['PLAIN']?.resolvedDefault).toBeUndefined();
  });

  it('marks an identity column with the autoincrement default', async () => {
    const schema = await adapter().introspect(
      catalogDriver({
        tables: [{ TABNAME: 'USERS' }],
        columns: [column('ID', { IDENTITY: 'Y' })],
      }),
    );
    expect(schema.tables['USERS']?.columns['ID']?.resolvedDefault).toEqual({
      kind: 'function',
      expression: 'autoincrement()',
    });
  });

  it('introspects a composite primary key in key order, and unique constraints apart from indexes', async () => {
    const schema = await adapter().introspect(
      catalogDriver({
        tables: [{ TABNAME: 'USERS' }],
        columns: [column('A', { COLNO: 0 }), column('B', { COLNO: 1 }), column('C', { COLNO: 2 })],
        keys: [
          { TABNAME: 'USERS', CONSTNAME: 'PK_USERS', TYPE: 'P', COLNAME: 'B', COLSEQ: 2 },
          { TABNAME: 'USERS', CONSTNAME: 'PK_USERS', TYPE: 'P', COLNAME: 'A', COLSEQ: 1 },
          { TABNAME: 'USERS', CONSTNAME: 'UQ_C', TYPE: 'U', COLNAME: 'C', COLSEQ: 1 },
        ],
      }),
    );
    const users = schema.tables['USERS'];
    expect(users?.primaryKey).toEqual(new PrimaryKey({ columns: ['A', 'B'], name: 'PK_USERS' }));
    expect(users?.uniques.map((u) => [u.name, u.columns])).toEqual([['UQ_C', ['C']]]);
  });

  it('introspects foreign keys with column order, referential actions and the referenced table', async () => {
    const schema = await adapter().introspect(
      catalogDriver({
        tables: [{ TABNAME: 'CHILD' }, { TABNAME: 'PARENT' }],
        columns: [
          column('X', { TABNAME: 'CHILD', COLNO: 0 }),
          column('Y', { TABNAME: 'CHILD', COLNO: 1 }),
          column('A', { TABNAME: 'PARENT', COLNO: 0 }),
          column('B', { TABNAME: 'PARENT', COLNO: 1 }),
        ],
        keys: [
          { TABNAME: 'CHILD', CONSTNAME: 'FK1', TYPE: 'F', COLNAME: 'Y', COLSEQ: 1 },
          { TABNAME: 'CHILD', CONSTNAME: 'FK1', TYPE: 'F', COLNAME: 'X', COLSEQ: 2 },
          { TABNAME: 'PARENT', CONSTNAME: 'PK', TYPE: 'P', COLNAME: 'A', COLSEQ: 1 },
          { TABNAME: 'PARENT', CONSTNAME: 'PK', TYPE: 'P', COLNAME: 'B', COLSEQ: 2 },
        ],
        references: [
          {
            TABNAME: 'CHILD',
            CONSTNAME: 'FK1',
            REFTABNAME: 'PARENT',
            REFKEYNAME: 'PK',
            DELETERULE: 'C',
            UPDATERULE: 'A',
          },
        ],
      }),
    );
    const [fk] = schema.tables['CHILD']?.foreignKeys ?? [];
    expect(fk?.name).toBe('FK1');
    expect(fk?.columns).toEqual(['Y', 'X']);
    expect(fk?.referencedTable).toBe('PARENT');
    expect(fk?.referencedColumns).toEqual(['A', 'B']);
    expect(fk?.onDelete).toBe('cascade');
    expect(fk?.onUpdate).toBeUndefined();
  });

  it.each([
    ['A', undefined],
    ['C', 'cascade'],
    ['N', 'setNull'],
    ['R', 'restrict'],
  ] as const)('maps the delete rule %s to %s', async (rule, expected) => {
    const schema = await adapter().introspect(
      catalogDriver({
        tables: [{ TABNAME: 'CHILD' }],
        columns: [column('X', { TABNAME: 'CHILD' })],
        keys: [
          { TABNAME: 'CHILD', CONSTNAME: 'FK1', TYPE: 'F', COLNAME: 'X', COLSEQ: 1 },
          { TABNAME: 'OTHER', CONSTNAME: 'PK', TYPE: 'P', COLNAME: 'ID', COLSEQ: 1 },
        ],
        references: [
          {
            TABNAME: 'CHILD',
            CONSTNAME: 'FK1',
            REFTABNAME: 'OTHER',
            REFKEYNAME: 'PK',
            DELETERULE: rule,
            UPDATERULE: 'A',
          },
        ],
      }),
    );
    expect(schema.tables['CHILD']?.foreignKeys[0]?.onDelete).toBe(expected);
  });

  it('introspects user indexes, skipping the ones that back a constraint', async () => {
    const schema = await adapter().introspect(
      catalogDriver({
        tables: [{ TABNAME: 'USERS' }],
        columns: [column('A', { COLNO: 0 }), column('B', { COLNO: 1 })],
        indexes: [
          { TABNAME: 'USERS', INDNAME: 'PK_IDX', UNIQUERULE: 'P', SYSTEM_REQUIRED: 1 },
          { TABNAME: 'USERS', INDNAME: 'UQ_IDX', UNIQUERULE: 'U', SYSTEM_REQUIRED: 1 },
          { TABNAME: 'USERS', INDNAME: 'IX_PLAIN', UNIQUERULE: 'D', SYSTEM_REQUIRED: 0 },
          { TABNAME: 'USERS', INDNAME: 'IX_UNIQUE', UNIQUERULE: 'U', SYSTEM_REQUIRED: 0 },
        ],
        indexColumns: [
          { TABNAME: 'USERS', INDNAME: 'IX_PLAIN', COLNAME: 'B', COLSEQ: 2, COLORDER: 'A' },
          { TABNAME: 'USERS', INDNAME: 'IX_PLAIN', COLNAME: 'A', COLSEQ: 1, COLORDER: 'A' },
          { TABNAME: 'USERS', INDNAME: 'IX_UNIQUE', COLNAME: 'A', COLSEQ: 1, COLORDER: 'A' },
        ],
      }),
    );
    const indexes = schema.tables['USERS']?.indexes ?? [];
    expect(indexes.map((i) => [i.name, i.columns, i.unique])).toEqual([
      ['IX_PLAIN', ['A', 'B'], false],
      ['IX_UNIQUE', ['A'], true],
    ]);
  });

  it('keeps a table name such as __proto__ as a key', async () => {
    const schema = await adapter().introspect(
      catalogDriver({ tables: [{ TABNAME: '__proto__' }], columns: [] }),
    );
    expect(Object.keys(schema.tables)).toEqual(['__proto__']);
  });
});
