import db2ControlDriverDescriptor, { type Db2ControlDriver } from '@internal/driver-db2/control';
import { db2DataTypes } from '@internal/target-db2/data-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Db2ControlAdapter } from '../../src/core/control-adapter';

const DB2_DSN = process.env['DB2_DSN'];

const PARENT = 'PRISMA_IT_PARENT';
const CHILD = 'PRISMA_IT_CHILD';
const ALL_TYPES = 'PRISMA_IT_TYPES';

describe.skipIf(!DB2_DSN)('Db2ControlAdapter.introspect (live Db2)', () => {
  let driver: Db2ControlDriver;

  const dropAll = async () => {
    for (const table of [CHILD, ALL_TYPES, PARENT]) {
      await driver.query(`DROP TABLE "${table}"`).catch(() => undefined);
    }
  };

  beforeAll(async () => {
    driver = await db2ControlDriverDescriptor.create(DB2_DSN ?? '');
    await dropAll();
    await driver.query(
      `CREATE TABLE "${PARENT}" (
         "ID" INTEGER NOT NULL GENERATED ALWAYS AS IDENTITY,
         "CODE" VARCHAR(20) NOT NULL,
         CONSTRAINT "PK_${PARENT}" PRIMARY KEY ("ID"),
         CONSTRAINT "UQ_${PARENT}_CODE" UNIQUE ("CODE")
       )`,
    );
    await driver.query(
      `CREATE TABLE "${CHILD}" (
         "A" INTEGER NOT NULL,
         "B" INTEGER NOT NULL,
         "PARENT_ID" INTEGER,
         CONSTRAINT "PK_${CHILD}" PRIMARY KEY ("A", "B"),
         CONSTRAINT "FK_${CHILD}_PARENT" FOREIGN KEY ("PARENT_ID") REFERENCES "${PARENT}" ("ID") ON DELETE CASCADE
       )`,
    );
    await driver.query(`CREATE INDEX "IX_${CHILD}_B_A" ON "${CHILD}" ("B", "A")`);
    await driver.query(
      `CREATE TABLE "${ALL_TYPES}" (
         "C_SMALLINT" SMALLINT NOT NULL DEFAULT 7,
         "C_INTEGER" INTEGER,
         "C_BIGINT" BIGINT,
         "C_DECIMAL" DECIMAL(10,2) NOT NULL DEFAULT 1.50,
         "C_REAL" REAL,
         "C_DOUBLE" DOUBLE,
         "C_BOOLEAN" BOOLEAN DEFAULT false,
         "C_CHAR" CHAR(3),
         "C_VARCHAR" VARCHAR(50) DEFAULT 'it''s',
         "C_CLOB" CLOB(1M),
         "C_BLOB" BLOB(1M),
         "C_DATE" DATE DEFAULT CURRENT DATE,
         "C_TIME" TIME,
         "C_TIMESTAMP" TIMESTAMP(6) DEFAULT CURRENT TIMESTAMP,
         "C_TIMESTAMP0" TIMESTAMP(0),
         "C_XML" XML
       )`,
    );
  }, 60_000);

  afterAll(async () => {
    await dropAll();
    await driver.close();
  });

  const introspect = () => new Db2ControlAdapter(db2DataTypes).introspect(driver);

  it('reads the primary key, unique constraint and identity column', async () => {
    const parent = (await introspect()).tables[PARENT];
    expect(parent?.primaryKey?.columns).toEqual(['ID']);
    expect(parent?.primaryKey?.name).toBe(`PK_${PARENT}`);
    expect(parent?.uniques.map((u) => [u.name, u.columns])).toEqual([
      [`UQ_${PARENT}_CODE`, ['CODE']],
    ]);
    expect(parent?.indexes).toEqual([]);
    expect(parent?.columns['ID']?.resolvedDefault).toEqual({
      kind: 'function',
      expression: 'autoincrement()',
    });
  });

  it('reads a composite key, a foreign key with its action, and a user index in key order', async () => {
    const child = (await introspect()).tables[CHILD];
    expect(child?.primaryKey?.columns).toEqual(['A', 'B']);
    const [fk] = child?.foreignKeys ?? [];
    expect(fk?.columns).toEqual(['PARENT_ID']);
    expect(fk?.referencedTable).toBe(PARENT);
    expect(fk?.referencedColumns).toEqual(['ID']);
    expect(fk?.onDelete).toBe('cascade');
    expect(child?.indexes.map((i) => [i.name, i.columns, i.unique])).toEqual([
      [`IX_${CHILD}_B_A`, ['B', 'A'], false],
    ]);
  });

  it('resolves every Db2 column type to its data type with parameters', async () => {
    const cols = (await introspect()).tables[ALL_TYPES]?.columns ?? {};
    const stored = (name: string) => [cols[name]?.storedType?.id, cols[name]?.storedTypeParams];
    expect(stored('C_SMALLINT')).toEqual(['db2/smallint', {}]);
    expect(stored('C_INTEGER')).toEqual(['db2/integer', {}]);
    expect(stored('C_BIGINT')).toEqual(['db2/bigint', {}]);
    expect(stored('C_DECIMAL')).toEqual(['db2/decimal', { precision: 10, scale: 2 }]);
    expect(stored('C_REAL')).toEqual(['db2/real', {}]);
    expect(stored('C_DOUBLE')).toEqual(['db2/double', {}]);
    expect(stored('C_BOOLEAN')).toEqual(['db2/boolean', {}]);
    expect(stored('C_CHAR')).toEqual(['db2/char', { length: 3 }]);
    expect(stored('C_VARCHAR')).toEqual(['db2/varchar', { length: 50 }]);
    expect(stored('C_CLOB')).toEqual(['db2/clob', {}]);
    expect(stored('C_BLOB')).toEqual(['db2/blob', {}]);
    expect(stored('C_DATE')).toEqual(['db2/date', {}]);
    expect(stored('C_TIME')).toEqual(['db2/time', {}]);
    expect(stored('C_TIMESTAMP')).toEqual(['db2/timestamp', { precision: 6 }]);
    expect(stored('C_TIMESTAMP0')).toEqual(['db2/timestamp', { precision: 0 }]);
    expect(cols['C_XML']?.storedType).toBeUndefined();
    expect(cols['C_XML']?.typeText).toBe('xml');
    expect(cols['C_INTEGER']?.nullable).toBe(true);
    expect(cols['C_SMALLINT']?.nullable).toBe(false);
  });

  it('reads defaults as the catalog stores them', async () => {
    const cols = (await introspect()).tables[ALL_TYPES]?.columns ?? {};
    expect(cols['C_DATE']?.resolvedDefault).toEqual({
      kind: 'function',
      expression: 'current_date',
    });
    expect(cols['C_TIMESTAMP']?.resolvedDefault).toEqual({ kind: 'function', expression: 'now()' });
    expect(cols['C_SMALLINT']?.default).toBe('7');
    expect(cols['C_INTEGER']?.default).toBeUndefined();
  });

  it('leaves the control tables out', async () => {
    const schema = await introspect();
    expect(Object.keys(schema.tables)).not.toContain('_prisma_marker');
    expect(Object.keys(schema.tables)).not.toContain('_prisma_ledger');
  });
});
