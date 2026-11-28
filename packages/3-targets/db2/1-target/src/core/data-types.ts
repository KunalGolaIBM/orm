/**
 * The data types the Db2 target owns (ADR 254).
 *
 * MVP scope: the four types that have a codec and live integration tests (`varchar`, `integer`,
 * `bigint`, `boolean`) plus the types Db2 introspection and the verifier need to name. Each type
 * declares the texts a migration writes and the catalog prints, so the family writes and compares
 * type names without any Db2-specific branching.
 */

import type { JsonValue } from '@internal/contract/types';
import {
  type Cast,
  castUnchanged,
  type DataType,
  type DataTypeParams,
  type DataTypeReader,
  INT32_RANGE,
  INT64_RANGE,
  readJsonBoolean,
  readJsonFloat,
  readJsonInteger,
  readJsonIntegerText,
  readJsonMatching,
  readJsonString,
  refuseJsonValue,
  refuseWrongShape,
} from '@internal/framework-components/codec';
import { type SqlTypeText, sqlDataType } from '@internal/sql-contract/data-type';
import { type as arktype } from 'arktype';

const writtenAndCatalog = (text: string): SqlTypeText => ({ text, written: true, catalog: true });
const written = (text: string): SqlTypeText => ({ text, written: true });

/** Digit text of an integer, which is how `db2/bigint` stores a value so that 64 bits survive JSON. */
const asDigitText: Cast = (value) =>
  typeof value === 'number' ? String(value) : refuseWrongShape(value, 'a number');

/** The length of `varchar` and `char`: Db2 LUW allows up to 32672 bytes for VARCHAR. */
export const db2CharacterLengthParams = arktype({
  'length?': 'number.integer >= 1 & number.integer <= 32672',
});

/** The length of `char`: Db2 LUW allows up to 254 bytes for CHAR. */
export const db2CharLengthParams = arktype({
  'length?': 'number.integer >= 1 & number.integer <= 254',
});

export const db2Varchar = sqlDataType('db2/varchar', {
  params: db2CharacterLengthParams,
  texts: [writtenAndCatalog('varchar'), writtenAndCatalog('varchar({length})')],
  read: (json) => readJsonString('db2/varchar', json),
});

export const db2Char = sqlDataType('db2/char', {
  params: db2CharLengthParams,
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

/** The precision and scale of `decimal`: Db2 LUW allows a precision of 1 to 31 and a scale from 0 up to the precision. */
export const db2DecimalParams = arktype({
  'precision?': 'number.integer >= 1 & number.integer <= 31',
  'scale?': 'number.integer >= 0 & number.integer <= 31',
}).narrow((params, ctx) => {
  if (params.scale !== undefined && params.precision === undefined) {
    return ctx.reject({ path: ['scale'], message: 'scale requires a precision' });
  }
  if (
    params.scale !== undefined &&
    params.precision !== undefined &&
    params.scale > params.precision
  ) {
    return ctx.reject({ path: ['scale'], message: 'scale must not exceed the precision' });
  }
  return true;
});

/** Decimal text in the one form a contract stores: no exponent, no leading zeros, no minus sign on zero. */
const STORED_DECIMAL_TEXT = /^(?!-0(?:\.0+)?$)-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

/** A parameter a type declares as a whole number, or undefined when the column does not set it. */
function integerParam(params: DataTypeParams, name: string): number | undefined {
  const value = params[name];
  return typeof value === 'number' ? value : undefined;
}

const withoutTrailingZeros = (text: string): string => text.replace(/0+$/, '');

/** Whether decimal text fits `decimal(precision, scale)` without rounding: at most `precision - scale` whole digits and `scale` fraction digits. */
function fitsDecimal(text: string, precision: number, scale: number): boolean {
  const [whole = '', fraction = ''] = text.replace(/^-/, '').split('.');
  const wholeDigits = whole === '0' ? 0 : whole.length;
  return wholeDigits <= precision - scale && withoutTrailingZeros(fraction).length <= scale;
}

const readDecimal: DataTypeReader = (json, params) => {
  if (typeof json !== 'string' || !STORED_DECIMAL_TEXT.test(json)) {
    return refuseJsonValue('db2/decimal', 'a decimal string, as in "12.50"', json);
  }
  const precision = integerParam(params, 'precision');
  if (precision === undefined) return json;
  const scale = integerParam(params, 'scale') ?? 0;
  if (!fitsDecimal(json, precision, scale)) {
    return refuseJsonValue(
      'db2/decimal',
      `a decimal string that decimal(${precision}, ${scale}) stores without rounding`,
      json,
    );
  }
  return json;
};

/** A value of `decimal(precision, scale)` is written with exactly `scale` fraction digits, and none for a scale of 0. */
const spellDecimal = (json: JsonValue, params: DataTypeParams): JsonValue => {
  const precision = integerParam(params, 'precision');
  if (precision === undefined || typeof json !== 'string') return json;
  const scale = integerParam(params, 'scale') ?? 0;
  const [whole = '', fraction = ''] = json.split('.');
  return scale === 0 ? whole : `${whole}.${fraction.slice(0, scale).padEnd(scale, '0')}`;
};

export const db2Decimal = sqlDataType('db2/decimal', {
  params: db2DecimalParams,
  texts: [
    written('decimal'),
    written('decimal({precision})'),
    writtenAndCatalog('decimal({precision},{scale})'),
    { text: 'numeric' },
    { text: 'numeric({precision})' },
    { text: 'numeric({precision},{scale})' },
  ],
  read: readDecimal,
  spell: spellDecimal,
  normalize: (params) =>
    params.precision !== undefined && params.scale === undefined ? { ...params, scale: 0 } : params,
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

const BASE64_TEXT = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** A BLOB's bytes are stored in a contract as base64 text. */
export const db2Blob = sqlDataType('db2/blob', {
  texts: [writtenAndCatalog('blob')],
  read: (json) => readJsonMatching('db2/blob', json, BASE64_TEXT, 'a base64 string'),
  spell: (json) =>
    typeof json === 'string' ? Buffer.from(json, 'base64').toString('base64') : json,
});

const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_TEXT = /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;

const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Whether the digits of `YYYY-MM-DD` name a day of the calendar. Db2 DATE holds years 0001 to 9999. */
function isCalendarDate(text: string): boolean {
  const match = DATE_TEXT.exec(text);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (daysInMonth[month - 1] ?? 0);
}

/** A calendar date as Db2 prints it: `2024-03-05`. */
export const db2Date = sqlDataType('db2/date', {
  texts: [writtenAndCatalog('date')],
  read: (json) =>
    typeof json === 'string' && isCalendarDate(json)
      ? json
      : refuseJsonValue('db2/date', 'a calendar date, as in "2024-03-05"', json),
});

/** A time of day as Db2 prints it: `13:45:59`. Db2 TIME has no fraction of a second. */
export const db2Time = sqlDataType('db2/time', {
  texts: [writtenAndCatalog('time')],
  read: (json) => readJsonMatching('db2/time', json, TIME_TEXT, 'a time of day, as in "13:45:59"'),
});

/** The fractional-second precision of `timestamp`: 0 to 12 digits, 6 by default. */
export const db2TimestampParams = arktype({
  'precision?': 'number.integer >= 0 & number.integer <= 12',
});

const DB2_DEFAULT_TIMESTAMP_PRECISION = 6;
const TIMESTAMP_TEXT = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,12}))?$/;

const readTimestamp: DataTypeReader = (json, params) => {
  const expected = 'a date and time of day with no time zone, as in "2024-03-05 13:45:59.123456"';
  const match = typeof json === 'string' ? TIMESTAMP_TEXT.exec(json) : null;
  if (match === null) return refuseJsonValue('db2/timestamp', expected, json);
  const [, date = '', time = '', fraction = ''] = match;
  const precision = integerParam(params, 'precision') ?? DB2_DEFAULT_TIMESTAMP_PRECISION;
  if (!isCalendarDate(date) || !TIME_TEXT.test(time) || fraction.length > precision) {
    return refuseJsonValue(
      'db2/timestamp',
      `${expected}, with at most ${precision} fraction digits`,
      json,
    );
  }
  return json;
};

/** A timestamp as Db2 prints it, with a space between date and time. The reader also takes the ISO 8601 `T`. */
export const db2Timestamp = sqlDataType('db2/timestamp', {
  params: db2TimestampParams,
  texts: [written('timestamp'), writtenAndCatalog('timestamp({precision})')],
  read: readTimestamp,
  spell: (json) => (typeof json === 'string' ? json.replace('T', ' ') : json),
  normalize: (params) => ({
    ...params,
    precision: params.precision ?? DB2_DEFAULT_TIMESTAMP_PRECISION,
  }),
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
