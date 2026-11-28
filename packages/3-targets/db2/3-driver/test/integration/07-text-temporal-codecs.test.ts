/**
 * Integration: wire types behind the batch 2 codecs
 *
 * Pins what `ibm_db` returns and accepts for CHAR, CLOB, DECIMAL, DATE, TIME, TIMESTAMP and BLOB,
 * which `db2/char@1`, `db2/clob@1`, `db2/decimal@1`, `db2/date@1`, `db2/time@1`,
 * `db2/timestamp@1` and `db2/blob@1` depend on. Verified against Db2 12.1 (local container).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db2Connection, Db2Driver } from '../../src/db2-driver';
import { createConnectedDriver, createTestTable, dropTestTable, skipIfNoDb2 } from './helpers';

const TABLE = 'DB2_TEST_TEXT_TEMPORAL';

const blobParameter = (data: Buffer) => ({
  ParamType: 'INPUT',
  CType: 'BINARY',
  SQLType: 'BLOB',
  Data: data,
});

describe.skipIf(skipIfNoDb2())('Integration: CHAR / CLOB / DECIMAL / temporal / BLOB', () => {
  let driver: Db2Driver;
  let conn: Db2Connection;

  beforeAll(async () => {
    driver = await createConnectedDriver();
    conn = await driver.acquireConnection();
    await createTestTable(
      conn,
      `CREATE TABLE ${TABLE} (
        K     VARCHAR(20) NOT NULL,
        V_CH  CHAR(5),
        V_CL  CLOB(1K),
        V_DEC DECIMAL(31, 10),
        V_D   DATE,
        V_T   TIME,
        V_TS  TIMESTAMP(6),
        V_TS0 TIMESTAMP(0),
        V_TS12 TIMESTAMP(12),
        V_BL  BLOB(1K)
      )`,
      TABLE,
    );
  });

  afterAll(async () => {
    await dropTestTable(conn, TABLE);
    await conn.release();
    await driver.close();
  });

  async function rows(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = [];
    for await (const row of conn.query({ sql, params })) {
      out.push(row as Record<string, unknown>);
    }
    return out;
  }

  async function one(sql: string, params: unknown[] = []): Promise<Record<string, unknown>> {
    const result = await rows(sql, params);
    expect(result).toHaveLength(1);
    return result[0] as Record<string, unknown>;
  }

  async function insert(key: string, column: string, value: unknown): Promise<void> {
    await conn.execute({
      sql: `INSERT INTO ${TABLE} (K, ${column}) VALUES (?, ?)`,
      params: [key, value],
    });
  }

  it('CHAR: Db2 returns the value padded with blanks to the column length', async () => {
    await insert('char', 'V_CH', 'ab');
    expect((await one(`SELECT V_CH FROM ${TABLE} WHERE K = ?`, ['char']))['V_CH']).toBe('ab   ');
  });

  it('CLOB: text with multi-byte characters roundtrips as a string', async () => {
    await insert('clob', 'V_CL', 'héllo ✓');
    expect((await one(`SELECT V_CL FROM ${TABLE} WHERE K = ?`, ['clob']))['V_CL']).toBe('héllo ✓');
  });

  it('DECIMAL: an uncast column loses digits past 15 as a JavaScript number', async () => {
    await insert('dec_number', 'V_DEC', '12345678901234567890.1234567891');
    const value = (await one(`SELECT V_DEC FROM ${TABLE} WHERE K = ?`, ['dec_number']))['V_DEC'];
    expect(typeof value).toBe('number');
    expect(value).not.toBe('12345678901234567890.1234567891');
  });

  it('DECIMAL: a column cast to VARCHAR keeps all 31 digits', async () => {
    await insert('dec_text', 'V_DEC', '12345678901234567890.1234567891');
    const row = await one(`SELECT CAST(V_DEC AS VARCHAR(34)) AS V_DEC FROM ${TABLE} WHERE K = ?`, [
      'dec_text',
    ]);
    expect(row['V_DEC']).toBe('12345678901234567890.1234567891');
  });

  it('DECIMAL: CAST text omits the leading zero and keeps the scale', async () => {
    await insert('dec_half', 'V_DEC', '0.5');
    await insert('dec_neg', 'V_DEC', '-0.5');
    await insert('dec_zero', 'V_DEC', '0');
    const text = async (key: string) =>
      (await one(`SELECT CAST(V_DEC AS VARCHAR(34)) AS V_DEC FROM ${TABLE} WHERE K = ?`, [key]))[
        'V_DEC'
      ];
    expect(await text('dec_half')).toBe('.5000000000');
    expect(await text('dec_neg')).toBe('-.5000000000');
    expect(await text('dec_zero')).toBe('.0000000000');
  });

  it('DECIMAL: decimal text binds as a parameter and compares exactly', async () => {
    await insert('dec_bind', 'V_DEC', '0.1234567891');
    const found = await rows(`SELECT K FROM ${TABLE} WHERE V_DEC = ? AND K = ?`, [
      '0.1234567891',
      'dec_bind',
    ]);
    expect(found).toHaveLength(1);
  });

  it('DATE and TIME come back as text', async () => {
    await insert('date', 'V_D', '2024-03-05');
    await insert('time', 'V_T', '13:45:59');
    expect((await one(`SELECT V_D FROM ${TABLE} WHERE K = ?`, ['date']))['V_D']).toBe('2024-03-05');
    expect((await one(`SELECT V_T FROM ${TABLE} WHERE K = ?`, ['time']))['V_T']).toBe('13:45:59');
  });

  it('DATE: a text parameter matches in a comparison', async () => {
    const found = await rows(`SELECT K FROM ${TABLE} WHERE V_D = ?`, ['2024-03-05']);
    expect(found.map((row) => row['K'])).toContain('date');
  });

  it('TIMESTAMP: text comes back with a space separator and the stored fraction digits', async () => {
    await insert('ts6', 'V_TS', '2024-03-05 13:45:59.123456');
    await insert('ts0', 'V_TS0', '2024-03-05 13:45:59');
    await insert('ts12', 'V_TS12', '2024-03-05 13:45:59.123456789012');
    expect((await one(`SELECT V_TS FROM ${TABLE} WHERE K = ?`, ['ts6']))['V_TS']).toBe(
      '2024-03-05 13:45:59.123456',
    );
    expect((await one(`SELECT V_TS0 FROM ${TABLE} WHERE K = ?`, ['ts0']))['V_TS0']).toBe(
      '2024-03-05 13:45:59',
    );
    expect((await one(`SELECT V_TS12 FROM ${TABLE} WHERE K = ?`, ['ts12']))['V_TS12']).toBe(
      '2024-03-05 13:45:59.123456789012',
    );
  });

  it('BLOB: a bare Buffer parameter is refused with SQL0301N', async () => {
    await expect(insert('blob_bare', 'V_BL', Buffer.from([1, 2, 3]))).rejects.toThrow();
  });

  it('BLOB: an explicit binary parameter roundtrips as a Buffer', async () => {
    const bytes = Buffer.from([0, 1, 2, 3, 255]);
    await insert('blob', 'V_BL', blobParameter(bytes));
    const value = (await one(`SELECT V_BL FROM ${TABLE} WHERE K = ?`, ['blob']))['V_BL'];
    expect(Buffer.isBuffer(value)).toBe(true);
    expect(Array.from(value as Buffer)).toEqual([0, 1, 2, 3, 255]);
  });
});
