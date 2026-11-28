/**
 * Db2 target codecs (ADR 254 codec model).
 *
 * Codecs: `varchar`, `integer`, `bigint`, `boolean`, `smallint`, `real`, `double`. Each codec is a {@link CodecImpl} subclass
 * paired with a {@link CodecDescriptorImpl} subclass that names the codec id, the data type the
 * codec converts values of, and its traits. The wire and application values are the ones the
 * original (pre-ADR 254) Db2 codecs produced, so the driver contract is unchanged:
 *
 * - `db2/varchar@1`: `string` ⇄ `string`
 * - `db2/integer@1`: `number` ⇄ `number`
 * - `db2/bigint@1`:  `bigint` ⇄ decimal `string` (ibm_db returns large integers as strings)
 * - `db2/boolean@1`: `boolean` ⇄ `boolean` (also reads `0`/`1`)
 * - `db2/smallint@1`: `number` ⇄ `number` (also reads integer text)
 * - `db2/real@1`, `db2/double@1`: `number` ⇄ `number` (also reads numeric text; JSON writes a
 *   non-finite value as the text `NaN`, `Infinity` or `-Infinity`)
 * - `db2/char@1`: `string` ⇄ `string` (Db2 pads CHAR with blanks; the codec strips them on read)
 * - `db2/clob@1`: `string` ⇄ `string`
 * - `db2/decimal@1`: decimal `string` ⇄ decimal `string`. `ibm_db` returns a DECIMAL column as a
 *   JavaScript `number`, which loses digits past 15, so the adapter casts a decimal column to
 *   `VARCHAR` in a projection and the codec reads that exact text.
 * - `db2/date@1`, `db2/time@1`, `db2/timestamp@1`: `string` ⇄ `string`, in the text Db2 prints
 *   (`2024-03-05`, `13:45:59`, `2024-03-05 13:45:59.123456`). A timestamp carries no time zone.
 * - `db2/blob@1`: `Uint8Array` ⇄ an explicit binary `ibm_db` parameter on write (a bare `Buffer`
 *   is refused with SQL0301N) and a `Buffer` on read.
 */

import type { JsonValue } from '@internal/contract/types';
import {
  type AnyCodecDescriptor,
  type CodecCallContext,
  CodecDescriptorImpl,
  CodecImpl,
  type CodecInstanceContext,
  type DataTypeValue,
  decimalTextBigintLiteral,
  decimalTextNumberLiteral,
  floatNumberLiteral,
  floatToJson,
  readJsonFloat,
  renderTsLiteral,
} from '@internal/framework-components/codec';
import { structuredError } from '@internal/utils/structured-error';
import {
  DB2_BIGINT_CODEC_ID,
  DB2_BLOB_CODEC_ID,
  DB2_BOOLEAN_CODEC_ID,
  DB2_CHAR_CODEC_ID,
  DB2_CLOB_CODEC_ID,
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
import {
  db2Bigint,
  db2Blob,
  db2Boolean,
  db2Char,
  db2CharacterLengthParams,
  db2CharLengthParams,
  db2Clob,
  db2Date,
  db2Decimal,
  db2DecimalParams,
  db2Double,
  db2Integer,
  db2Real,
  db2Smallint,
  db2Time,
  db2Timestamp,
  db2TimestampParams,
  db2Varchar,
} from './data-types';

export type Db2VarcharParams = { readonly length?: number };

export class Db2VarcharCodec extends CodecImpl<
  typeof DB2_VARCHAR_CODEC_ID,
  readonly ['equality', 'order', 'textual'],
  string,
  string
> {
  async toWire(value: string, _ctx: CodecCallContext): Promise<string> {
    return value;
  }
  async fromWire(wire: string, _ctx: CodecCallContext): Promise<string> {
    return String(wire);
  }
  fromDataTypeValue(value: DataTypeValue<string>): string {
    return value.value;
  }
  toDataTypeValue(input: string): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2VarcharDescriptor extends CodecDescriptorImpl<Db2VarcharParams> {
  override readonly dataType = db2Varchar.id;
  override readonly codecId = DB2_VARCHAR_CODEC_ID;
  override readonly traits = ['equality', 'order', 'textual'] as const;
  override readonly paramsSchema = db2CharacterLengthParams;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return renderTsLiteral(value);
  }
  override factory(params: Db2VarcharParams): (ctx: CodecInstanceContext) => Db2VarcharCodec {
    return () => new Db2VarcharCodec(this, db2Varchar, params);
  }
}

export const db2VarcharDescriptor = new Db2VarcharDescriptor();

export class Db2IntegerCodec extends CodecImpl<
  typeof DB2_INTEGER_CODEC_ID,
  readonly ['equality', 'order', 'numeric'],
  number,
  number
> {
  async toWire(value: number, _ctx: CodecCallContext): Promise<number> {
    return value;
  }
  async fromWire(wire: number, _ctx: CodecCallContext): Promise<number> {
    return typeof wire === 'number' ? wire : Number.parseInt(String(wire), 10);
  }
  fromDataTypeValue(value: DataTypeValue<number>): number {
    return value.value;
  }
  toDataTypeValue(input: number): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2IntegerDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Integer.id;
  override readonly codecId = DB2_INTEGER_CODEC_ID;
  override readonly traits = ['equality', 'order', 'numeric'] as const;
  override readonly paramsSchema = undefined;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return decimalTextNumberLiteral(value);
  }
  override factory(): (ctx: CodecInstanceContext) => Db2IntegerCodec {
    return () => new Db2IntegerCodec(this, db2Integer);
  }
}

export const db2IntegerDescriptor = new Db2IntegerDescriptor();

/**
 * `ibm_db` returns a BIGINT as a decimal string, so the wire value is `string` and the application
 * value is `bigint`. The data type stores digit text, which holds every 64-bit integer exactly.
 */
export class Db2BigintCodec extends CodecImpl<
  typeof DB2_BIGINT_CODEC_ID,
  readonly ['equality', 'order', 'numeric'],
  string,
  bigint
> {
  async toWire(value: bigint, _ctx: CodecCallContext): Promise<string> {
    return value.toString();
  }
  async fromWire(wire: string, _ctx: CodecCallContext): Promise<bigint> {
    return BigInt(String(wire));
  }
  fromDataTypeValue(value: DataTypeValue<string>): bigint {
    // The data type's reader has already range-checked the digit text; the codec only converts it.
    return BigInt(value.value);
  }
  toDataTypeValue(input: bigint): DataTypeValue {
    return this.dataTypeValueOf(input.toString());
  }
}

export class Db2BigintDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Bigint.id;
  override readonly codecId = DB2_BIGINT_CODEC_ID;
  override readonly traits = ['equality', 'order', 'numeric'] as const;
  override readonly paramsSchema = undefined;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return decimalTextBigintLiteral(value);
  }
  override factory(): (ctx: CodecInstanceContext) => Db2BigintCodec {
    return () => new Db2BigintCodec(this, db2Bigint);
  }
}

export const db2BigintDescriptor = new Db2BigintDescriptor();

export class Db2BooleanCodec extends CodecImpl<
  typeof DB2_BOOLEAN_CODEC_ID,
  readonly ['equality', 'boolean'],
  boolean | number | string,
  boolean
> {
  async toWire(value: boolean, _ctx: CodecCallContext): Promise<boolean> {
    return value;
  }
  async fromWire(wire: boolean | number | string, _ctx: CodecCallContext): Promise<boolean> {
    if (typeof wire === 'boolean') return wire;
    if (typeof wire === 'number') return wire === 1;
    return String(wire) === 'true' || String(wire) === '1';
  }
  fromDataTypeValue(value: DataTypeValue<boolean>): boolean {
    return value.value;
  }
  toDataTypeValue(input: boolean): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2BooleanDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Boolean.id;
  override readonly codecId = DB2_BOOLEAN_CODEC_ID;
  override readonly traits = ['equality', 'boolean'] as const;
  override readonly paramsSchema = undefined;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return renderTsLiteral(value);
  }
  override factory(): (ctx: CodecInstanceContext) => Db2BooleanCodec {
    return () => new Db2BooleanCodec(this, db2Boolean);
  }
}

export const db2BooleanDescriptor = new Db2BooleanDescriptor();

export class Db2SmallintCodec extends CodecImpl<
  typeof DB2_SMALLINT_CODEC_ID,
  readonly ['equality', 'order', 'numeric'],
  number | string,
  number
> {
  async toWire(value: number, _ctx: CodecCallContext): Promise<number> {
    return value;
  }
  async fromWire(wire: number | string, _ctx: CodecCallContext): Promise<number> {
    return typeof wire === 'number' ? wire : Number.parseInt(wire, 10);
  }
  fromDataTypeValue(value: DataTypeValue<number>): number {
    return value.value;
  }
  toDataTypeValue(input: number): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2SmallintDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Smallint.id;
  override readonly codecId = DB2_SMALLINT_CODEC_ID;
  override readonly traits = ['equality', 'order', 'numeric'] as const;
  override readonly paramsSchema = undefined;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return decimalTextNumberLiteral(value);
  }
  override factory(): (ctx: CodecInstanceContext) => Db2SmallintCodec {
    return () => new Db2SmallintCodec(this, db2Smallint);
  }
}

export const db2SmallintDescriptor = new Db2SmallintDescriptor();

export class Db2RealCodec extends CodecImpl<
  typeof DB2_REAL_CODEC_ID,
  readonly ['equality', 'order', 'numeric'],
  number | string,
  number
> {
  async toWire(value: number, _ctx: CodecCallContext): Promise<number> {
    return value;
  }
  async fromWire(wire: number | string, _ctx: CodecCallContext): Promise<number> {
    return typeof wire === 'number' ? wire : Number(wire);
  }
  fromDataTypeValue(value: DataTypeValue<JsonValue>): number {
    return readJsonFloat(DB2_REAL_CODEC_ID, value.value);
  }
  toDataTypeValue(input: number): DataTypeValue {
    return this.dataTypeValueOf(floatToJson(input));
  }
}

export class Db2RealDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Real.id;
  override readonly codecId = DB2_REAL_CODEC_ID;
  override readonly traits = ['equality', 'order', 'numeric'] as const;
  override readonly paramsSchema = undefined;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return floatNumberLiteral(value);
  }
  override factory(): (ctx: CodecInstanceContext) => Db2RealCodec {
    return () => new Db2RealCodec(this, db2Real);
  }
}

export const db2RealDescriptor = new Db2RealDescriptor();

export class Db2DoubleCodec extends CodecImpl<
  typeof DB2_DOUBLE_CODEC_ID,
  readonly ['equality', 'order', 'numeric'],
  number | string,
  number
> {
  async toWire(value: number, _ctx: CodecCallContext): Promise<number> {
    return value;
  }
  async fromWire(wire: number | string, _ctx: CodecCallContext): Promise<number> {
    return typeof wire === 'number' ? wire : Number(wire);
  }
  fromDataTypeValue(value: DataTypeValue<JsonValue>): number {
    return readJsonFloat(DB2_DOUBLE_CODEC_ID, value.value);
  }
  toDataTypeValue(input: number): DataTypeValue {
    return this.dataTypeValueOf(floatToJson(input));
  }
}

export class Db2DoubleDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Double.id;
  override readonly codecId = DB2_DOUBLE_CODEC_ID;
  override readonly traits = ['equality', 'order', 'numeric'] as const;
  override readonly paramsSchema = undefined;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return floatNumberLiteral(value);
  }
  override factory(): (ctx: CodecInstanceContext) => Db2DoubleCodec {
    return () => new Db2DoubleCodec(this, db2Double);
  }
}

export const db2DoubleDescriptor = new Db2DoubleDescriptor();

export type Db2CharParams = { readonly length?: number };

/** `ibm_db` returns CHAR(n) padded with blanks to n. Db2 ignores trailing blanks when it compares CHAR, so the codec strips them. */
export class Db2CharCodec extends CodecImpl<
  typeof DB2_CHAR_CODEC_ID,
  readonly ['equality', 'order', 'textual'],
  string,
  string
> {
  async toWire(value: string, _ctx: CodecCallContext): Promise<string> {
    return value;
  }
  async fromWire(wire: string, _ctx: CodecCallContext): Promise<string> {
    return String(wire).replace(/ +$/, '');
  }
  fromDataTypeValue(value: DataTypeValue<string>): string {
    return value.value;
  }
  toDataTypeValue(input: string): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2CharDescriptor extends CodecDescriptorImpl<Db2CharParams> {
  override readonly dataType = db2Char.id;
  override readonly codecId = DB2_CHAR_CODEC_ID;
  override readonly traits = ['equality', 'order', 'textual'] as const;
  override readonly paramsSchema = db2CharLengthParams;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return renderTsLiteral(value);
  }
  override factory(params: Db2CharParams): (ctx: CodecInstanceContext) => Db2CharCodec {
    return () => new Db2CharCodec(this, db2Char, params);
  }
}

export const db2CharDescriptor = new Db2CharDescriptor();

/** A CLOB offers `textual` only: Db2 does not compare or order large objects the way it does CHAR and VARCHAR. */
export class Db2ClobCodec extends CodecImpl<
  typeof DB2_CLOB_CODEC_ID,
  readonly ['textual'],
  string,
  string
> {
  async toWire(value: string, _ctx: CodecCallContext): Promise<string> {
    return value;
  }
  async fromWire(wire: string, _ctx: CodecCallContext): Promise<string> {
    return String(wire);
  }
  fromDataTypeValue(value: DataTypeValue<string>): string {
    return value.value;
  }
  toDataTypeValue(input: string): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2ClobDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Clob.id;
  override readonly codecId = DB2_CLOB_CODEC_ID;
  override readonly traits = ['textual'] as const;
  override readonly paramsSchema = undefined;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return renderTsLiteral(value);
  }
  override factory(): (ctx: CodecInstanceContext) => Db2ClobCodec {
    return () => new Db2ClobCodec(this, db2Clob);
  }
}

export const db2ClobDescriptor = new Db2ClobDescriptor();

export type Db2DecimalParams = { readonly precision?: number; readonly scale?: number };

const WRITABLE_DECIMAL_TEXT = /^-?\d+(?:\.\d+)?$/;
const READABLE_DECIMAL_TEXT = /^(-?)(\d*)(?:\.(\d+))?$/;

function decimalFailure(
  code: 'RUNTIME.ENCODE_FAILED' | 'RUNTIME.DECODE_FAILED',
  detail: string,
  received: unknown,
): never {
  throw structuredError(code, `${DB2_DECIMAL_CODEC_ID} ${detail}`, {
    meta: { codecId: DB2_DECIMAL_CODEC_ID, received: String(received) },
  });
}

/**
 * The text Db2 returns for a decimal, as decimal text with a leading zero: `CAST(.5 AS VARCHAR)` is `.50` and `-.50` for a negative. A `number` is what `ibm_db` returns for an uncast column; it holds 15 significant digits, so the codec reads it only where its text is plain decimal digits.
 */
function decimalTextFromWire(wire: string | number): string {
  const text = typeof wire === 'number' ? String(wire) : wire;
  const match = READABLE_DECIMAL_TEXT.exec(text);
  if (match === null || (match[2] === '' && match[3] === undefined)) {
    return decimalFailure(
      'RUNTIME.DECODE_FAILED',
      'wire value must be decimal text, such as "12.50"; cast a DECIMAL column to VARCHAR so ibm_db returns its exact digits',
      wire,
    );
  }
  const [, sign = '', whole = '', fraction] = match;
  const digits = whole === '' ? '0' : whole;
  return fraction === undefined ? `${sign}${digits}` : `${sign}${digits}.${fraction}`;
}

export class Db2DecimalCodec extends CodecImpl<
  typeof DB2_DECIMAL_CODEC_ID,
  readonly ['equality', 'order', 'numeric'],
  string | number,
  string
> {
  async toWire(value: string, _ctx: CodecCallContext): Promise<string> {
    if (typeof value !== 'string' || !WRITABLE_DECIMAL_TEXT.test(value)) {
      return decimalFailure(
        'RUNTIME.ENCODE_FAILED',
        'value must be decimal text without an exponent, such as "12.50"',
        value,
      );
    }
    return value;
  }
  async fromWire(wire: string | number, _ctx: CodecCallContext): Promise<string> {
    return decimalTextFromWire(wire);
  }
  fromDataTypeValue(value: DataTypeValue<string>): string {
    return value.value;
  }
  toDataTypeValue(input: string): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2DecimalDescriptor extends CodecDescriptorImpl<Db2DecimalParams> {
  override readonly dataType = db2Decimal.id;
  override readonly codecId = DB2_DECIMAL_CODEC_ID;
  override readonly traits = ['equality', 'order', 'numeric'] as const;
  override readonly paramsSchema = db2DecimalParams;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return renderTsLiteral(value);
  }
  override factory(params: Db2DecimalParams): (ctx: CodecInstanceContext) => Db2DecimalCodec {
    return () => new Db2DecimalCodec(this, db2Decimal, params);
  }
}

export const db2DecimalDescriptor = new Db2DecimalDescriptor();

export class Db2DateCodec extends CodecImpl<
  typeof DB2_DATE_CODEC_ID,
  readonly ['equality', 'order'],
  string,
  string
> {
  async toWire(value: string, _ctx: CodecCallContext): Promise<string> {
    return db2Date.valueFrom(value, {}).value;
  }
  async fromWire(wire: string, _ctx: CodecCallContext): Promise<string> {
    return db2Date.valueFrom(String(wire), {}).value;
  }
  fromDataTypeValue(value: DataTypeValue<string>): string {
    return value.value;
  }
  toDataTypeValue(input: string): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2DateDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Date.id;
  override readonly codecId = DB2_DATE_CODEC_ID;
  override readonly traits = ['equality', 'order'] as const;
  override readonly paramsSchema = undefined;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return renderTsLiteral(value);
  }
  override factory(): (ctx: CodecInstanceContext) => Db2DateCodec {
    return () => new Db2DateCodec(this, db2Date);
  }
}

export const db2DateDescriptor = new Db2DateDescriptor();

export class Db2TimeCodec extends CodecImpl<
  typeof DB2_TIME_CODEC_ID,
  readonly ['equality', 'order'],
  string,
  string
> {
  async toWire(value: string, _ctx: CodecCallContext): Promise<string> {
    return db2Time.valueFrom(value, {}).value;
  }
  async fromWire(wire: string, _ctx: CodecCallContext): Promise<string> {
    return db2Time.valueFrom(String(wire), {}).value;
  }
  fromDataTypeValue(value: DataTypeValue<string>): string {
    return value.value;
  }
  toDataTypeValue(input: string): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2TimeDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Time.id;
  override readonly codecId = DB2_TIME_CODEC_ID;
  override readonly traits = ['equality', 'order'] as const;
  override readonly paramsSchema = undefined;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return renderTsLiteral(value);
  }
  override factory(): (ctx: CodecInstanceContext) => Db2TimeCodec {
    return () => new Db2TimeCodec(this, db2Time);
  }
}

export const db2TimeDescriptor = new Db2TimeDescriptor();

export type Db2TimestampParams = { readonly precision?: number };

/** A TIMESTAMP has no time zone, so a value that carries one (`Z` or an offset) is refused rather than silently reinterpreted. */
export class Db2TimestampCodec extends CodecImpl<
  typeof DB2_TIMESTAMP_CODEC_ID,
  readonly ['equality', 'order'],
  string,
  string
> {
  async toWire(value: string, _ctx: CodecCallContext): Promise<string> {
    return db2Timestamp.valueFrom(value, this.dataTypeParams).value;
  }
  async fromWire(wire: string, _ctx: CodecCallContext): Promise<string> {
    return db2Timestamp.valueFrom(String(wire), this.dataTypeParams).value;
  }
  fromDataTypeValue(value: DataTypeValue<string>): string {
    return value.value;
  }
  toDataTypeValue(input: string): DataTypeValue {
    return this.dataTypeValueOf(input);
  }
}

export class Db2TimestampDescriptor extends CodecDescriptorImpl<Db2TimestampParams> {
  override readonly dataType = db2Timestamp.id;
  override readonly codecId = DB2_TIMESTAMP_CODEC_ID;
  override readonly traits = ['equality', 'order'] as const;
  override readonly paramsSchema = db2TimestampParams;
  override renderValueLiteral(value: JsonValue): string | undefined {
    return renderTsLiteral(value);
  }
  override factory(params: Db2TimestampParams): (ctx: CodecInstanceContext) => Db2TimestampCodec {
    return () => new Db2TimestampCodec(this, db2Timestamp, params);
  }
}

export const db2TimestampDescriptor = new Db2TimestampDescriptor();

/** The explicit binary parameter `ibm_db` needs to bind a BLOB; a bare `Buffer` is refused with SQL0301N. */
export type Db2BlobParameter = {
  readonly ParamType: 'INPUT';
  readonly CType: 'BINARY';
  readonly SQLType: 'BLOB';
  readonly Data: Buffer;
};

export class Db2BlobCodec extends CodecImpl<
  typeof DB2_BLOB_CODEC_ID,
  readonly ['equality'],
  Db2BlobParameter | Uint8Array,
  Uint8Array
> {
  async toWire(value: Uint8Array, _ctx: CodecCallContext): Promise<Db2BlobParameter> {
    return {
      ParamType: 'INPUT',
      CType: 'BINARY',
      SQLType: 'BLOB',
      Data: Buffer.from(value.buffer, value.byteOffset, value.byteLength),
    };
  }
  async fromWire(wire: Db2BlobParameter | Uint8Array, _ctx: CodecCallContext): Promise<Uint8Array> {
    // A copy, so a pooled Buffer's shared memory never aliases the value the application keeps.
    return Uint8Array.from(wire instanceof Uint8Array ? wire : wire.Data);
  }
  fromDataTypeValue(value: DataTypeValue<string>): Uint8Array {
    return Uint8Array.from(Buffer.from(value.value, 'base64'));
  }
  toDataTypeValue(input: Uint8Array): DataTypeValue {
    return this.dataTypeValueOf(Buffer.from(input).toString('base64'));
  }
}

export class Db2BlobDescriptor extends CodecDescriptorImpl<void> {
  override readonly dataType = db2Blob.id;
  override readonly codecId = DB2_BLOB_CODEC_ID;
  override readonly traits = ['equality'] as const;
  override readonly paramsSchema = undefined;
  override factory(): (ctx: CodecInstanceContext) => Db2BlobCodec {
    return () => new Db2BlobCodec(this, db2Blob);
  }
}

export const db2BlobDescriptor = new Db2BlobDescriptor();

export const db2CodecDescriptors: ReadonlyArray<AnyCodecDescriptor> = [
  db2VarcharDescriptor,
  db2IntegerDescriptor,
  db2BigintDescriptor,
  db2BooleanDescriptor,
  db2SmallintDescriptor,
  db2RealDescriptor,
  db2DoubleDescriptor,
  db2CharDescriptor,
  db2ClobDescriptor,
  db2DecimalDescriptor,
  db2DateDescriptor,
  db2TimeDescriptor,
  db2TimestampDescriptor,
  db2BlobDescriptor,
];
