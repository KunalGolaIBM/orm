/**
 * Integration: SMALLINT, REAL and DOUBLE wire types
 *
 * Records what ibm_db returns for the numeric types whose codecs were added after the MVP
 * (`db2/smallint@1`, `db2/real@1`, `db2/double@1`). The codecs accept a `number` or numeric text,
 * so these tests assert that the returned value is convertible without loss rather than pinning
 * the JavaScript type. They have not been run against a live Db2 yet; once they have, tighten the
 * `typeof` assertions to the observed type.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db2Connection, Db2Driver } from '../../src/db2-driver';
import { createConnectedDriver, createTestTable, dropTestTable, skipIfNoDb2 } from './helpers';

const TABLE = 'DB2_TEST_NUMERIC';

describe.skipIf(skipIfNoDb2())('Integration: SMALLINT / REAL / DOUBLE', () => {
  let driver: Db2Driver;
  let conn: Db2Connection;

  beforeAll(async () => {
    driver = await createConnectedDriver();
    conn = await driver.acquireConnection();
    await createTestTable(
      conn,
      `CREATE TABLE ${TABLE} (
        K          VARCHAR(20) NOT NULL,
        V_SMALLINT SMALLINT,
        V_REAL     REAL,
        V_DOUBLE   DOUBLE
      )`,
      TABLE,
    );
  });

  afterAll(async () => {
    await dropTestTable(conn, TABLE);
    await conn.release();
    await driver.close();
  });

  async function insert(key: string, smallint: unknown, real: unknown, double: unknown) {
    await conn.execute({
      sql: `INSERT INTO ${TABLE} (K, V_SMALLINT, V_REAL, V_DOUBLE) VALUES (?, ?, ?, ?)`,
      params: [key, smallint, real, double],
    });
  }

  async function select(key: string): Promise<Record<string, unknown>> {
    const rows: Array<Record<string, unknown>> = [];
    for await (const row of conn.query({
      sql: `SELECT V_SMALLINT, V_REAL, V_DOUBLE FROM ${TABLE} WHERE K = ?`,
      params: [key],
    })) {
      rows.push(row as Record<string, unknown>);
    }
    expect(rows).toHaveLength(1);
    return rows[0] as Record<string, unknown>;
  }

  it('SMALLINT: boundary values roundtrip', async () => {
    await insert('small_min', -32768, 0, 0);
    await insert('small_max', 32767, 0, 0);
    expect(Number((await select('small_min'))['V_SMALLINT'])).toBe(-32768);
    expect(Number((await select('small_max'))['V_SMALLINT'])).toBe(32767);
  });

  it('REAL: a value exactly representable in single precision roundtrips', async () => {
    await insert('real_exact', 0, 1.5, 0);
    expect(Number((await select('real_exact'))['V_REAL'])).toBe(1.5);
  });

  it('DOUBLE: a double-precision value roundtrips', async () => {
    await insert('double_pi', 0, 0, Math.PI);
    expect(Number((await select('double_pi'))['V_DOUBLE'])).toBe(Math.PI);
  });

  it('NULL roundtrip for SMALLINT, REAL and DOUBLE', async () => {
    await insert('nulls', null, null, null);
    const row = await select('nulls');
    expect(row['V_SMALLINT']).toBeNull();
    expect(row['V_REAL']).toBeNull();
    expect(row['V_DOUBLE']).toBeNull();
  });
});
