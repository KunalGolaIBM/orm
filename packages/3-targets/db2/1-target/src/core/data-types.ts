/**
 * The data types the Db2 target owns (ADR 254).
 *
 * MVP scope: the four types that have a codec and live integration tests (`varchar`, `integer`,
 * `bigint`, `boolean`) plus the types Db2 introspection and the verifier need to name. Each type
 * declares the texts a migration writes and the catalog prints, so the family writes and compares
 * type names without any Db2-specific branching.
 */

import {
  type Cast,
  castUnchanged,
  type DataType,
  INT32_RANGE,
  INT64_RANGE,
  readJsonBoolean,
  readJsonFloat,
  readJsonInteger,
  readJsonIntegerText,
  readJsonString,
  refuseWrongShape,
} from '@internal/framework-components/codec';
import { type SqlTypeText, sqlDataType } from '@internal/sql-contract/data-type';
import { type as arktype } from 'arktype';

const writtenAndCatalog = (text: string): SqlTypeText => ({ text, written: true, catalog: true });

/** Digit text of an integer, which is how `db2/bigint` stores a value so that 64 bits survive JSON. */
const asDigitText: Cast = (value) =>
  typeof value === 'number' ? String(value) : refuseWrongShape(value, 'a number');

/** The length of `varchar` and `char`: Db2 LUW allows up to 32672 bytes for VARCHAR. */
export const db2CharacterLengthParams = arktype({
  'length?': 'number.integer >= 1 & number.integer <= 32672',
});

export const db2Varchar = sqlDataType('db2/varchar', {
  params: db2CharacterLengthParams,
  texts: [writtenAndCatalog('varchar'), writtenAndCatalog('varchar({length})')],
  read: (json) => readJsonString('db2/varchar', json),
});

export const db2Char = sqlDataType('db2/char', {
  params: db2CharacterLengthParams,
  texts: [
    writtenAndCatalog('character'),
    writtenAndCatalog('character({length})'),
    { text: 'char' },
  ],
  read: (json) => readJsonString('db2/char', json),
  casts: { [db2Varchar.id]: castUnchanged },
});

export const db2Clob = sqlDataType('db2/clob', {
  texts: [writtenAndCatalog('clob')],
  read: (json) => readJsonString('db2/clob', json),
  casts: { [db2Varchar.id]: castUnchanged, [db2Char.id]: castUnchanged },
});

export const db2Smallint = sqlDataType('db2/smallint', {
  texts: [writtenAndCatalog('smallint')],
  read: (json) => readJsonInteger('db2/smallint', json, { min: -32768, max: 32767 }),
});

export const db2Integer = sqlDataType('db2/integer', {
  texts: [writtenAndCatalog('integer'), { text: 'int' }],
  read: (json) => readJsonInteger('db2/integer', json, INT32_RANGE),
  casts: { [db2Smallint.id]: castUnchanged },
});

/** Digit text, which holds every 64-bit integer exactly. */
export const db2Bigint = sqlDataType('db2/bigint', {
  texts: [writtenAndCatalog('bigint')],
  read: (json) => {
    readJsonIntegerText('db2/bigint', json, INT64_RANGE);
    return json;
  },
  casts: { [db2Smallint.id]: asDigitText, [db2Integer.id]: asDigitText },
});

export const db2Decimal = sqlDataType('db2/decimal', {
  texts: [writtenAndCatalog('decimal')],
  read: (json) => readJsonString('db2/decimal', json),
});

export const db2Real = sqlDataType('db2/real', {
  texts: [writtenAndCatalog('real')],
  read: (json) => {
    readJsonFloat('db2/real', json);
    return json;
  },
});

export const db2Double = sqlDataType('db2/double', {
  texts: [writtenAndCatalog('double')],
  read: (json) => {
    readJsonFloat('db2/double', json);
    return json;
  },
});

export const db2Boolean = sqlDataType('db2/boolean', {
  texts: [writtenAndCatalog('boolean')],
  read: (json) => readJsonBoolean('db2/boolean', json),
});

export const db2Blob = sqlDataType('db2/blob', {
  texts: [writtenAndCatalog('blob')],
  read: (json) => readJsonString('db2/blob', json),
});

export const db2Date = sqlDataType('db2/date', {
  texts: [writtenAndCatalog('date')],
  read: (json) => readJsonString('db2/date', json),
});

export const db2Time = sqlDataType('db2/time', {
  texts: [writtenAndCatalog('time')],
  read: (json) => readJsonString('db2/time', json),
});

export const db2Timestamp = sqlDataType('db2/timestamp', {
  texts: [writtenAndCatalog('timestamp')],
  read: (json) => readJsonString('db2/timestamp', json),
});

export const db2DataTypes: readonly DataType[] = [
  db2Varchar,
  db2Char,
  db2Clob,
  db2Smallint,
  db2Integer,
  db2Bigint,
  db2Decimal,
  db2Real,
  db2Double,
  db2Boolean,
  db2Blob,
  db2Date,
  db2Time,
  db2Timestamp,
];
