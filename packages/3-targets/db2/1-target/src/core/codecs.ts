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
import {
  DB2_BIGINT_CODEC_ID,
  DB2_BOOLEAN_CODEC_ID,
  DB2_DOUBLE_CODEC_ID,
  DB2_INTEGER_CODEC_ID,
  DB2_REAL_CODEC_ID,
  DB2_SMALLINT_CODEC_ID,
  DB2_VARCHAR_CODEC_ID,
} from './codec-ids';
import {
  db2Bigint,
  db2Boolean,
  db2CharacterLengthParams,
  db2Double,
  db2Integer,
  db2Real,
  db2Smallint,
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

export const db2CodecDescriptors: ReadonlyArray<AnyCodecDescriptor> = [
  db2VarcharDescriptor,
  db2IntegerDescriptor,
  db2BigintDescriptor,
  db2BooleanDescriptor,
  db2SmallintDescriptor,
  db2RealDescriptor,
  db2DoubleDescriptor,
];
