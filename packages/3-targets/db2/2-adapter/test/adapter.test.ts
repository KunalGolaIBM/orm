import {
  ColumnRef,
  ProjectionItem,
  SelectAst,
  TableSource,
} from '@internal/sql-relational-core/ast';
import { db2CodecDescriptors } from '@internal/target-db2/codecs';
import { describe, expect, it } from 'vitest';
import { db2RawCodecInfererImpl, renderLoweredDb2AstSql } from '../src/core/adapter';
import db2RuntimeAdapterDescriptor from '../src/exports/adapter';
import {
  buildDb2ExecuteRequest,
  renderDb2Identifier,
  renderLoweredDb2Sql,
} from '../src/exports/sql-renderer';

describe('@internal/adapter-db2', () => {
  it('renders identifiers quoted per Db2 standard', () => {
    expect(renderDb2Identifier('USERS')).toBe('"USERS"');
    expect(renderDb2Identifier('user"table')).toBe('"user""table"');
  });

  it('renders lowered Db2 SQL with pagination (limit and offset)', () => {
    const base = 'SELECT * FROM USERS WHERE ACTIVE = ?';

    // No limit/offset
    expect(renderLoweredDb2Sql(base)).toBe(base);

    // Limit only
    expect(renderLoweredDb2Sql(base, { limit: 10 })).toBe(
      'SELECT * FROM USERS WHERE ACTIVE = ? FETCH FIRST 10 ROWS ONLY',
    );

    // Limit and offset
    expect(renderLoweredDb2Sql(base, { limit: 10, offset: 20 })).toBe(
      'SELECT * FROM USERS WHERE ACTIVE = ? OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY',
    );
  });

  it('constructs SqlExecuteRequest properly', () => {
    const request = buildDb2ExecuteRequest('SELECT * FROM USERS WHERE ID = ?', [1], { limit: 1 });
    expect(request.sql).toBe('SELECT * FROM USERS WHERE ID = ? FETCH FIRST 1 ROWS ONLY');
    expect(request.params).toEqual([1]);
  });

  it('provides adapter descriptor and creates runtime adapter instance', () => {
    const adapter = db2RuntimeAdapterDescriptor.create();
    expect(adapter.familyId).toBe('sql');
    expect(adapter.targetId).toBe('db2');
    expect(adapter.quoteIdentifier('ITEMS')).toBe('"ITEMS"');
  });
});

describe('decimal projection', () => {
  const lower = (projection: ProjectionItem[]): string =>
    renderLoweredDb2AstSql(
      SelectAst.from(TableSource.named('ITEMS')).withProjection(projection),
      undefined,
    ).sql;

  it('casts a decimal column to VARCHAR so ibm_db returns its exact digits', () => {
    const sql = lower([
      ProjectionItem.of('price', ColumnRef.of('ITEMS', 'price'), {
        codecId: 'db2/decimal@1',
        typeParams: { precision: 10, scale: 2 },
      }),
    ]);
    expect(sql).toBe('SELECT CAST("ITEMS"."price" AS VARCHAR(34)) AS "price" FROM "ITEMS"');
  });

  it('leaves a column of any other codec as it is', () => {
    const sql = lower([
      ProjectionItem.of('id', ColumnRef.of('ITEMS', 'id'), { codecId: 'db2/integer@1' }),
    ]);
    expect(sql).toBe('SELECT "ITEMS"."id" FROM "ITEMS"');
  });
});

describe('raw SQL codec inference', () => {
  it('maps every inferred value to a registered Db2 codec', () => {
    const registered = new Set(db2CodecDescriptors.map((descriptor) => descriptor.codecId));
    for (const value of [1, 1.5, 10n, true, 'text']) {
      expect(registered.has(db2RawCodecInfererImpl.inferCodec(value))).toBe(true);
    }
  });

  it('reads a non-integer number as a double', () => {
    expect(db2RawCodecInfererImpl.inferCodec(1.5)).toBe('db2/double@1');
  });
});
