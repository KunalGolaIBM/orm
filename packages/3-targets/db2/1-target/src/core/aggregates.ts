/**
 * Db2's built-in aggregate result matrix, as descriptors.
 *
 * Every result type below was read off a live Db2 LUW 12.1 (`CREATE TABLE ... AS (SELECT <aggregate>(<column>) ...) WITH NO DATA`, then `SYSCAT.COLUMNS`), not inferred from the input codec. Db2's rules are not uniform:
 *
 * - `SUM` over `SMALLINT` and `INTEGER` stays `INTEGER` and raises `SQL0802N` past 2^31 instead of widening; over `BIGINT` it stays `BIGINT`; over `REAL` and `DOUBLE` it is `DOUBLE`; over `DECIMAL(p,s)` it is `DECIMAL(31,s)`.
 * - `AVG` over an integer type is an integer, so `AVG(1, 2)` is `1`. That truncation is never what an application means, so `avg` over an integer computes `AVG(CAST(x AS DOUBLE))`. `AVG` over `DECIMAL` is `DECIMAL(31,23)`.
 * - `COUNT` is `INTEGER` and raises `SQL0802N` past 2^31; `COUNT_BIG` is `DECIMAL(31,0)`, so `countBigInt` casts it to `BIGINT`.
 * - `MIN`/`MAX` return the input type, but Db2 refuses them over `CLOB` and `BLOB` (`SQL0245N`), so no descriptor claims those pairs. `MIN`/`MAX` over `BOOLEAN` is accepted.
 * - `ibm_db` returns a `DECIMAL` as a JS `number` (15 digits), so every aggregate whose result is a decimal is cast to `VARCHAR(40)` in its lowering hook and read as exact decimal text by the decimal codec.
 *
 * Descriptors name codecs exactly rather than by trait: the `textual` trait would also claim `CLOB`, which Db2 cannot compare.
 */

import type { SqlAggregateLowering } from '@internal/sql-relational-core/aggregate-descriptor-registry';
import type { AggregateFn } from '@internal/sql-relational-core/ast';
import {
  AggregateExpr,
  CastExpr,
  FunctionCallExpr,
  LiteralExpr,
} from '@internal/sql-relational-core/ast';
import {
  DB2_BIGINT_CODEC_ID,
  DB2_BOOLEAN_CODEC_ID,
  DB2_CHAR_CODEC_ID,
  DB2_DATE_CODEC_ID,
  DB2_DECIMAL_CODEC_ID,
  DB2_DOUBLE_CODEC_ID,
  DB2_INTEGER_CODEC_ID,
  DB2_REAL_CODEC_ID,
  DB2_SMALLINT_CODEC_ID,
  DB2_TIME_CODEC_ID,
  DB2_TIMESTAMP_CODEC_ID,
  DB2_VARCHAR_CODEC_ID,
} from './codec-ids';

/** `SUM` over these keeps the input's own width in Db2 (`SMALLINT` and `INTEGER` give `INTEGER`). */
const NARROW_INTEGER_CODECS = [DB2_SMALLINT_CODEC_ID, DB2_INTEGER_CODEC_ID] as const;
const INTEGER_CODECS = [...NARROW_INTEGER_CODECS, DB2_BIGINT_CODEC_ID] as const;
const FLOAT_CODECS = [DB2_REAL_CODEC_ID, DB2_DOUBLE_CODEC_ID] as const;

/** Codecs whose `MIN`/`MAX` returns a value of the input's own type, with nothing to convert. */
const ORDERED_CODECS = [
  ...INTEGER_CODECS,
  ...FLOAT_CODECS,
  DB2_VARCHAR_CODEC_ID,
  DB2_CHAR_CODEC_ID,
  DB2_DATE_CODEC_ID,
  DB2_TIME_CODEC_ID,
  DB2_TIMESTAMP_CODEC_ID,
  DB2_BOOLEAN_CODEC_ID,
] as const;

/** Decimal text wide enough for `DECIMAL(31,23)`, the widest result an aggregate produces. */
const DECIMAL_TEXT = 'VARCHAR(40)';

/** `CAST(<aggregate>(expr) AS VARCHAR(40))`: the exact digits of a decimal result, which `ibm_db` would otherwise return as a lossy `number`. */
const decimalText =
  (operation: AggregateFn): SqlAggregateLowering =>
  ({ expr }) =>
    CastExpr.as(new AggregateExpr(operation, expr), DECIMAL_TEXT);

/** `CAST(COUNT_BIG(expr) AS BIGINT)`: `COUNT_BIG` is a `DECIMAL(31,0)`, which the bigint codec reads only after the cast. */
const countBigAsBigint: SqlAggregateLowering = ({ expr }) =>
  CastExpr.as(FunctionCallExpr.of('COUNT_BIG', [expr ?? LiteralExpr.of(1)]), 'BIGINT');

/** `CAST(SUM(expr) AS BIGINT)` over an integer input: widened before it is summed, so the total cannot overflow an `INTEGER`. */
const sumWidenedToBigint: SqlAggregateLowering = ({ expr }) =>
  new AggregateExpr('sum', expr === undefined ? undefined : CastExpr.as(expr, 'BIGINT'));

/** `AVG(CAST(expr AS DOUBLE))`: Db2's `AVG` over an integer truncates to an integer, so the mean is computed in floating point. */
const avgAsDouble: SqlAggregateLowering = ({ expr }) =>
  new AggregateExpr('avg', expr === undefined ? undefined : CastExpr.as(expr, 'DOUBLE'));

const named = <
  const Operation extends string,
  const CodecId extends string,
  const ResultId extends string,
>(
  operation: Operation,
  codecId: CodecId,
  resultId: ResultId,
) =>
  ({
    operation,
    input: { kind: 'codec', codecId },
    output: { kind: 'codec', codecId: resultId },
    nullable: true,
  }) as const;

const namedVia = <
  const Operation extends string,
  const CodecId extends string,
  const ResultId extends string,
>(
  operation: Operation,
  codecId: CodecId,
  resultId: ResultId,
  lower: SqlAggregateLowering,
) => ({ ...named(operation, codecId, resultId), lower }) as const;

const preserved = <const Operation extends 'min' | 'max', const CodecId extends string>(
  operation: Operation,
  codecId: CodecId,
) =>
  ({
    operation,
    input: { kind: 'codec', codecId },
    output: { kind: 'self' },
    nullable: true,
  }) as const;

const preservedDecimal = <const Operation extends 'min' | 'max'>(operation: Operation) =>
  ({
    operation,
    input: { kind: 'codec', codecId: DB2_DECIMAL_CODEC_ID },
    output: { kind: 'self' },
    nullable: true,
    lower: decimalText(operation),
  }) as const;

/**
 * Every aggregate overload the Db2 target contributes. The adapter lists these on `types.aggregateDescriptors`, from where emission derives result types and the runtime builds its resolution registry.
 */
export const db2AggregateDescriptors = [
  // `count` is an `INTEGER` whether it counts rows or non-null values, so it is input-agnostic. Past 2^31 Db2 raises `SQL0802N`; `countBigInt` is the escape hatch.
  {
    operation: 'count',
    input: { kind: 'any' },
    output: { kind: 'codec', codecId: DB2_INTEGER_CODEC_ID },
    nullable: false,
    emptyResultWire: 0,
  },
  {
    operation: 'countBigInt',
    input: { kind: 'any' },
    output: { kind: 'codec', codecId: DB2_BIGINT_CODEC_ID },
    nullable: false,
    emptyResultWire: '0',
    lower: countBigAsBigint,
  },

  // `sum`: the narrow integers stay `INTEGER` (Db2's own rule, overflow is `SQL0802N`), `BIGINT` stays `BIGINT`. `sumBigInt` widens before summing, so it is offered over every integer input.
  ...NARROW_INTEGER_CODECS.map((codecId) => named('sum', codecId, DB2_INTEGER_CODEC_ID)),
  named('sum', DB2_BIGINT_CODEC_ID, DB2_BIGINT_CODEC_ID),
  ...INTEGER_CODECS.map((codecId) =>
    namedVia('sumBigInt', codecId, DB2_BIGINT_CODEC_ID, sumWidenedToBigint),
  ),
  // `SUM` over `REAL` is a `DOUBLE`.
  ...FLOAT_CODECS.map((codecId) => named('sum', codecId, DB2_DOUBLE_CODEC_ID)),
  {
    operation: 'sum',
    input: { kind: 'codec', codecId: DB2_DECIMAL_CODEC_ID },
    output: { kind: 'codec', codecId: DB2_DECIMAL_CODEC_ID },
    nullable: true,
    lower: decimalText('sum'),
  },

  // `avg` is a `DOUBLE` for every integer and float input, and an exact decimal for a decimal.
  ...INTEGER_CODECS.map((codecId) => namedVia('avg', codecId, DB2_DOUBLE_CODEC_ID, avgAsDouble)),
  ...FLOAT_CODECS.map((codecId) => named('avg', codecId, DB2_DOUBLE_CODEC_ID)),
  {
    operation: 'avg',
    input: { kind: 'codec', codecId: DB2_DECIMAL_CODEC_ID },
    output: { kind: 'codec', codecId: DB2_DECIMAL_CODEC_ID },
    nullable: true,
    lower: decimalText('avg'),
  },

  // `min`/`max` return a value of the input type. A `CLOB` and a `BLOB` have no descriptor: Db2 refuses to compare them.
  ...ORDERED_CODECS.map((codecId) => preserved('min', codecId)),
  ...ORDERED_CODECS.map((codecId) => preserved('max', codecId)),
  preservedDecimal('min'),
  preservedDecimal('max'),
] as const;
