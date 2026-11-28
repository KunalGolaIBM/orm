import { type as arktype } from 'arktype';
import { describe, expect, it } from 'vitest';
import { db2AuthoringTypes } from '../src/core/authoring';
import {
  db2BlobDescriptor,
  db2CharDescriptor,
  db2ClobDescriptor,
  db2CodecDescriptors,
  db2DateDescriptor,
  db2DecimalDescriptor,
  db2TimeDescriptor,
  db2TimestampDescriptor,
} from '../src/core/codecs';
import {
  db2Blob,
  db2Char,
  db2CharLengthParams,
  db2Clob,
  db2DataTypes,
  db2Date,
  db2Decimal,
  db2DecimalParams,
  db2Time,
  db2Timestamp,
  db2TimestampParams,
} from '../src/core/data-types';

const ctx = {};
const instanceCtx = {} as never;

const writtenTexts = (dataType: { readonly sql: { readonly texts: ReadonlyArray<unknown> } }) =>
  dataType.sql.texts.flatMap((entry) =>
    typeof entry === 'object' && entry !== null && 'written' in entry && entry.written === true
      ? [Reflect.get(entry, 'text')]
      : [],
  );

describe('registration', () => {
  it('registers a codec and an authoring constructor for each new type', () => {
    expect(db2CodecDescriptors.map((d) => d.codecId)).toEqual(
      expect.arrayContaining([
        'db2/char@1',
        'db2/clob@1',
        'db2/decimal@1',
        'db2/date@1',
        'db2/time@1',
        'db2/timestamp@1',
        'db2/blob@1',
      ]),
    );
    expect(db2AuthoringTypes.Char.output.codecId).toBe('db2/char@1');
    expect(db2AuthoringTypes.Clob.output.codecId).toBe('db2/clob@1');
    expect(db2AuthoringTypes.Decimal.output.codecId).toBe('db2/decimal@1');
    expect(db2AuthoringTypes.Date.output.codecId).toBe('db2/date@1');
    expect(db2AuthoringTypes.Time.output.codecId).toBe('db2/time@1');
    expect(db2AuthoringTypes.Timestamp.output.codecId).toBe('db2/timestamp@1');
    expect(db2AuthoringTypes.Blob.output.codecId).toBe('db2/blob@1');
    expect(db2DataTypes.map((t) => t.id)).toEqual(
      expect.arrayContaining(['db2/char', 'db2/clob', 'db2/decimal', 'db2/date', 'db2/time']),
    );
  });

  it('points each descriptor at its data type', () => {
    expect(db2CharDescriptor.dataType).toBe(db2Char.id);
    expect(db2ClobDescriptor.dataType).toBe(db2Clob.id);
    expect(db2DecimalDescriptor.dataType).toBe(db2Decimal.id);
    expect(db2DateDescriptor.dataType).toBe(db2Date.id);
    expect(db2TimeDescriptor.dataType).toBe(db2Time.id);
    expect(db2TimestampDescriptor.dataType).toBe(db2Timestamp.id);
    expect(db2BlobDescriptor.dataType).toBe(db2Blob.id);
  });
});

describe('db2/char@1', () => {
  const codec = db2CharDescriptor.factory({ length: 5 })(instanceCtx);

  it('strips the blank padding Db2 adds on read', async () => {
    expect(await codec.fromWire('ab   ', ctx)).toBe('ab');
    expect(await codec.fromWire('abcde', ctx)).toBe('abcde');
  });

  it('writes the text as given', async () => {
    expect(await codec.toWire('ab', ctx)).toBe('ab');
  });

  it('round-trips through the data type value', () => {
    expect(codec.toDataTypeValue('ab').value).toBe('ab');
    expect(codec.fromDataTypeValue(db2Char.valueFrom('ab', { length: 5 }))).toBe('ab');
  });

  it('writes character(n) as its type text', () => {
    expect(writtenTexts(db2Char)).toEqual(['character', 'character({length})']);
  });

  it('keeps the length within the Db2 limit of 254 for CHAR', () => {
    expect(db2CharLengthParams({ length: 254 })).not.toBeInstanceOf(arktype.errors);
    expect(db2CharLengthParams({ length: 255 })).toBeInstanceOf(arktype.errors);
  });
});

describe('db2/clob@1', () => {
  const codec = db2ClobDescriptor.factory()(instanceCtx);

  it('round-trips text', async () => {
    expect(await codec.toWire('héllo', ctx)).toBe('héllo');
    expect(await codec.fromWire('héllo', ctx)).toBe('héllo');
    expect(codec.toDataTypeValue('héllo').value).toBe('héllo');
    expect(codec.fromDataTypeValue(db2Clob.valueFrom('héllo', {}))).toBe('héllo');
  });
});

describe('db2/decimal@1', () => {
  const codec = db2DecimalDescriptor.factory({ precision: 10, scale: 3 })(instanceCtx);

  it('reads exact decimal text unchanged', async () => {
    expect(await codec.fromWire('12345678901234567890.1234567891', ctx)).toBe(
      '12345678901234567890.1234567891',
    );
  });

  it('adds the leading zero Db2 leaves out of CAST text', async () => {
    expect(await codec.fromWire('.500', ctx)).toBe('0.500');
    expect(await codec.fromWire('-.50', ctx)).toBe('-0.50');
    expect(await codec.fromWire('.00', ctx)).toBe('0.00');
  });

  it('reads a number the driver returned for an uncast column', async () => {
    expect(await codec.fromWire(0.5 as never, ctx)).toBe('0.5');
  });

  it('refuses a wire value that is not a decimal', async () => {
    await expect(codec.fromWire('abc', ctx)).rejects.toThrow();
  });

  it('writes decimal text and refuses anything else', async () => {
    expect(await codec.toWire('0.500', ctx)).toBe('0.500');
    expect(await codec.toWire('-12', ctx)).toBe('-12');
    await expect(codec.toWire('1e5', ctx)).rejects.toThrow();
    await expect(codec.toWire('abc', ctx)).rejects.toThrow();
  });

  it('spells a stored value with exactly the column scale', () => {
    expect(db2Decimal.valueFrom('12.5', { precision: 5, scale: 2 }).value).toBe('12.50');
    expect(db2Decimal.valueFrom('7', { precision: 5, scale: 0 }).value).toBe('7');
  });

  it('refuses a value that does not fit the precision and scale', () => {
    expect(() => db2Decimal.valueFrom('1234.5', { precision: 5, scale: 2 })).toThrow();
    expect(() => db2Decimal.valueFrom('1.234', { precision: 5, scale: 2 })).toThrow();
    expect(() => db2Decimal.valueFrom('abc', {})).toThrow();
  });

  it('writes decimal, decimal(p) and decimal(p,s) as type texts', () => {
    expect(writtenTexts(db2Decimal)).toEqual([
      'decimal',
      'decimal({precision})',
      'decimal({precision},{scale})',
    ]);
  });

  it('keeps precision within the Db2 limit of 31 and scale within the precision', () => {
    expect(db2DecimalParams({ precision: 31, scale: 10 })).not.toBeInstanceOf(arktype.errors);
    expect(db2DecimalParams({ precision: 32 })).toBeInstanceOf(arktype.errors);
    expect(db2DecimalParams({ precision: 5, scale: 6 })).toBeInstanceOf(arktype.errors);
    expect(db2DecimalParams({ scale: 2 })).toBeInstanceOf(arktype.errors);
  });
});

describe('db2/date@1', () => {
  const codec = db2DateDescriptor.factory()(instanceCtx);

  it('reads and writes calendar dates as text', async () => {
    expect(await codec.fromWire('2024-03-05', ctx)).toBe('2024-03-05');
    expect(await codec.toWire('2024-03-05', ctx)).toBe('2024-03-05');
  });

  it('refuses a malformed date', async () => {
    await expect(codec.toWire('2024-3-5', ctx)).rejects.toThrow();
    await expect(codec.toWire('2024-13-01', ctx)).rejects.toThrow();
    await expect(codec.fromWire('garbage', ctx)).rejects.toThrow();
  });

  it('stores only a real date', () => {
    expect(() => db2Date.valueFrom('2024-02-30', {})).toThrow();
    expect(db2Date.valueFrom('2024-02-29', {}).value).toBe('2024-02-29');
  });
});

describe('db2/time@1', () => {
  const codec = db2TimeDescriptor.factory()(instanceCtx);

  it('reads and writes times of day as text', async () => {
    expect(await codec.fromWire('13:45:59', ctx)).toBe('13:45:59');
    expect(await codec.toWire('00:00:00', ctx)).toBe('00:00:00');
  });

  it('refuses a malformed time', async () => {
    await expect(codec.toWire('25:00:00', ctx)).rejects.toThrow();
    await expect(codec.toWire('13:45', ctx)).rejects.toThrow();
  });
});

describe('db2/timestamp@1', () => {
  const codec = db2TimestampDescriptor.factory({ precision: 6 })(instanceCtx);

  it('reads the text Db2 prints', async () => {
    expect(await codec.fromWire('2024-03-05 13:45:59.123456', ctx)).toBe(
      '2024-03-05 13:45:59.123456',
    );
    expect(await codec.fromWire('2024-03-05 13:45:59', ctx)).toBe('2024-03-05 13:45:59');
  });

  it('writes an ISO 8601 instant without an offset in the form Db2 prints', async () => {
    expect(await codec.toWire('2024-03-05T13:45:59.123456', ctx)).toBe(
      '2024-03-05 13:45:59.123456',
    );
    expect(await codec.toWire('2024-03-05 13:45:59', ctx)).toBe('2024-03-05 13:45:59');
  });

  it('refuses a value with a time zone, because TIMESTAMP has none', async () => {
    await expect(codec.toWire('2024-03-05T13:45:59Z', ctx)).rejects.toThrow();
    await expect(codec.toWire('2024-03-05T13:45:59+02:00', ctx)).rejects.toThrow();
  });

  it('keeps fraction digits within the column precision', () => {
    expect(
      db2Timestamp.valueFrom('2024-03-05 13:45:59.123456789012', { precision: 12 }).value,
    ).toBe('2024-03-05 13:45:59.123456789012');
    expect(() => db2Timestamp.valueFrom('2024-03-05 13:45:59.1234567', { precision: 6 })).toThrow();
  });

  it('refuses a precision above 12', () => {
    expect(db2TimestampParams({ precision: 12 })).not.toBeInstanceOf(arktype.errors);
    expect(db2TimestampParams({ precision: 13 })).toBeInstanceOf(arktype.errors);
  });

  it('writes timestamp and timestamp(p) as type texts', () => {
    expect(writtenTexts(db2Timestamp)).toEqual(['timestamp', 'timestamp({precision})']);
  });
});

describe('db2/blob@1', () => {
  const codec = db2BlobDescriptor.factory()(instanceCtx);

  it('reads the Buffer ibm_db returns as a Uint8Array', async () => {
    const bytes = await codec.fromWire(Buffer.from([1, 2, 3, 255]), ctx);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([1, 2, 3, 255]);
  });

  it('writes the explicit binary parameter ibm_db needs for a BLOB', async () => {
    const wire = await codec.toWire(new Uint8Array([1, 2, 3, 255]), ctx);
    expect(wire).toMatchObject({ ParamType: 'INPUT', CType: 'BINARY', SQLType: 'BLOB' });
    expect(Array.from(wire.Data)).toEqual([1, 2, 3, 255]);
  });

  it('stores bytes as base64 in the contract', () => {
    const value = codec.toDataTypeValue(new Uint8Array([1, 2, 3, 255]));
    expect(value.value).toBe('AQID/w==');
    expect(Array.from(codec.fromDataTypeValue(db2Blob.valueFrom('AQID/w==', {})))).toEqual([
      1, 2, 3, 255,
    ]);
  });

  it('refuses JSON that is not base64', () => {
    expect(() => db2Blob.valueFrom('not base64!', {})).toThrow();
  });
});
