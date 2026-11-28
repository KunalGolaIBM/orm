import { describe, expect, it } from 'vitest';
import { db2AuthoringTypes } from '../src/core/authoring';
import {
  db2CodecDescriptors,
  db2DoubleDescriptor,
  db2RealDescriptor,
  db2SmallintDescriptor,
} from '../src/core/codecs';
import { db2Double, db2Real, db2Smallint } from '../src/core/data-types';
import { db2TargetDescriptorMeta } from '../src/core/descriptor-meta';

const ctx = {};

describe('db2/smallint@1', () => {
  const codec = db2SmallintDescriptor.factory()({} as never);

  it('is registered with an authoring constructor', () => {
    expect(db2CodecDescriptors.map((d) => d.codecId)).toContain('db2/smallint@1');
    expect(db2AuthoringTypes.Smallint.output.codecId).toBe('db2/smallint@1');
    expect(db2SmallintDescriptor.dataType).toBe(db2Smallint.id);
  });

  it('round-trips numbers on the wire', async () => {
    expect(await codec.toWire(-32768, ctx)).toBe(-32768);
    expect(await codec.fromWire(32767, ctx)).toBe(32767);
  });

  it('reads integer text the driver may return', async () => {
    expect(await codec.fromWire('12' as never, ctx)).toBe(12);
  });

  it('converts to and from the data type value', () => {
    const value = codec.toDataTypeValue(5);
    expect(value.value).toBe(5);
    expect(codec.fromDataTypeValue(db2Smallint.valueFrom(5, {}))).toBe(5);
  });

  it('refuses a JSON value outside the 16-bit range', () => {
    expect(() => db2Smallint.valueFrom(40000, {})).toThrow();
    expect(() => db2Smallint.valueFrom(-32769, {})).toThrow();
  });
});

describe('db2/real@1 and db2/double@1', () => {
  it('are registered with authoring constructors', () => {
    expect(db2CodecDescriptors.map((d) => d.codecId)).toEqual(
      expect.arrayContaining(['db2/real@1', 'db2/double@1']),
    );
    expect(db2AuthoringTypes.Real.output.codecId).toBe('db2/real@1');
    expect(db2AuthoringTypes.Double.output.codecId).toBe('db2/double@1');
    expect(db2RealDescriptor.dataType).toBe(db2Real.id);
    expect(db2DoubleDescriptor.dataType).toBe(db2Double.id);
  });

  for (const descriptor of [db2RealDescriptor, db2DoubleDescriptor]) {
    describe(descriptor.codecId, () => {
      const codec = descriptor.factory()({} as never);

      it('writes and reads finite numbers', async () => {
        expect(await codec.toWire(1.5, ctx)).toBe(1.5);
        expect(await codec.fromWire(-2.25, ctx)).toBe(-2.25);
      });

      it('reads the numeric text the driver may return', async () => {
        expect(await codec.fromWire('3.5' as never, ctx)).toBe(3.5);
      });

      it('writes infinities as JSON text and reads them back', () => {
        expect(codec.toDataTypeValue(Number.POSITIVE_INFINITY).value).toBe('Infinity');
        expect(codec.fromDataTypeValue(codec.toDataTypeValue(Number.NEGATIVE_INFINITY))).toBe(
          Number.NEGATIVE_INFINITY,
        );
      });
    });
  }
});

describe('descriptor meta', () => {
  it('lists every data type, including the new ones', () => {
    const ids = db2TargetDescriptorMeta.dataTypes.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['db2/smallint', 'db2/real', 'db2/double']));
  });
});
