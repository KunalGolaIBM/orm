import { UNBOUND_NAMESPACE_ID } from '@internal/framework-components/ir';
import { describe, expect, it } from 'vitest';
import { db2AuthoringTypes } from '../src/core/authoring';
import { db2CodecDescriptors } from '../src/core/codecs';
import { db2Bigint, db2Boolean, db2Integer, db2Varchar } from '../src/core/data-types';
import { parseDb2Default } from '../src/core/default-normalizer';
import { db2TargetDescriptorMeta } from '../src/core/descriptor-meta';
import { normalizeDb2NativeType } from '../src/core/native-type-normalizer';

describe('normalizeDb2NativeType', () => {
  it('lowercases and trims', () => {
    expect(normalizeDb2NativeType('VARCHAR')).toBe('varchar');
    expect(normalizeDb2NativeType('  TIMESTAMP  ')).toBe('timestamp');
    expect(normalizeDb2NativeType('INTEGER')).toBe('integer');
  });

  it('strips precision annotations', () => {
    expect(normalizeDb2NativeType('VARCHAR(255)')).toBe('varchar');
    expect(normalizeDb2NativeType('DECIMAL(10, 2)')).toBe('decimal');
    expect(normalizeDb2NativeType('CHAR(1)')).toBe('char');
  });

  it('handles already-normalized types', () => {
    expect(normalizeDb2NativeType('bigint')).toBe('bigint');
    expect(normalizeDb2NativeType('boolean')).toBe('boolean');
  });
});

describe('parseDb2Default', () => {
  it('parses NULL', () => {
    expect(parseDb2Default('NULL')).toEqual({ kind: 'literal', value: null });
    expect(parseDb2Default('null')).toEqual({ kind: 'literal', value: null });
  });

  it('parses integer literals', () => {
    expect(parseDb2Default('42')).toEqual({ kind: 'literal', value: 42 });
    expect(parseDb2Default('-1')).toEqual({ kind: 'literal', value: -1 });
    expect(parseDb2Default('0')).toEqual({ kind: 'literal', value: 0 });
  });

  it('parses decimal literals', () => {
    expect(parseDb2Default('3.14')).toEqual({ kind: 'literal', value: 3.14 });
    expect(parseDb2Default('-0.5')).toEqual({ kind: 'literal', value: -0.5 });
  });

  it('parses string literals', () => {
    expect(parseDb2Default("'hello'")).toEqual({ kind: 'literal', value: 'hello' });
    expect(parseDb2Default("'it''s'")).toEqual({ kind: 'literal', value: "it's" });
    expect(parseDb2Default("''")).toEqual({ kind: 'literal', value: '' });
  });

  it('parses CURRENT TIMESTAMP variants as now()', () => {
    expect(parseDb2Default('CURRENT TIMESTAMP')).toEqual({ kind: 'function', expression: 'now()' });
    expect(parseDb2Default('CURRENT_TIMESTAMP')).toEqual({ kind: 'function', expression: 'now()' });
    expect(parseDb2Default('current timestamp')).toEqual({ kind: 'function', expression: 'now()' });
  });

  it('parses CURRENT DATE as current_date (not now())', () => {
    expect(parseDb2Default('CURRENT DATE')).toEqual({
      kind: 'function',
      expression: 'current_date',
    });
    expect(parseDb2Default('current_date')).toEqual({
      kind: 'function',
      expression: 'current_date',
    });
  });

  it('parses CURRENT TIME as current_time (not now())', () => {
    expect(parseDb2Default('CURRENT TIME')).toEqual({
      kind: 'function',
      expression: 'current_time',
    });
    expect(parseDb2Default('current_time')).toEqual({
      kind: 'function',
      expression: 'current_time',
    });
  });

  it('strips outer parens to fixpoint', () => {
    expect(parseDb2Default('(42)')).toEqual({ kind: 'literal', value: 42 });
    expect(parseDb2Default('((42))')).toEqual({ kind: 'literal', value: 42 });
  });

  it('preserves unrecognized expressions as function', () => {
    expect(parseDb2Default('NEXTVAL FOR myseq')).toEqual({
      kind: 'function',
      expression: 'NEXTVAL FOR myseq',
    });
  });
});

/** The text a migration writes for the data type the constructor's codec converts values of. */
function writtenTypeOf(codecId: string, dataTypes: ReadonlyArray<typeof db2Varchar>): string {
  const descriptor = db2CodecDescriptors.find((c) => c.codecId === codecId);
  const dataType = dataTypes.find((t) => t.id === descriptor?.dataType);
  return dataType?.sql.texts.find((t) => t.written === true)?.text ?? '';
}

const writtenDataTypes = [db2Varchar, db2Integer, db2Bigint, db2Boolean];

describe('db2AuthoringTypes', () => {
  it('exports exactly the type constructors that have a codec', () => {
    expect(Object.keys(db2AuthoringTypes)).toEqual([
      'Varchar',
      'Integer',
      'Bigint',
      'Boolean',
      'Smallint',
      'Real',
      'Double',
      'Char',
      'Clob',
      'Decimal',
      'Date',
      'Time',
      'Timestamp',
      'Blob',
    ]);
  });

  it('Varchar maps to db2/varchar@1', () => {
    expect(db2AuthoringTypes.Varchar.kind).toBe('typeConstructor');
    expect(db2AuthoringTypes.Varchar.output.codecId).toBe('db2/varchar@1');
    expect(writtenTypeOf('db2/varchar@1', writtenDataTypes)).toBe('varchar');
  });

  it('Integer maps to db2/integer@1', () => {
    expect(db2AuthoringTypes.Integer.kind).toBe('typeConstructor');
    expect(db2AuthoringTypes.Integer.output.codecId).toBe('db2/integer@1');
    expect(writtenTypeOf('db2/integer@1', writtenDataTypes)).toBe('integer');
  });

  it('Bigint maps to db2/bigint@1', () => {
    expect(db2AuthoringTypes.Bigint.kind).toBe('typeConstructor');
    expect(db2AuthoringTypes.Bigint.output.codecId).toBe('db2/bigint@1');
    expect(writtenTypeOf('db2/bigint@1', writtenDataTypes)).toBe('bigint');
  });

  it('Boolean maps to db2/boolean@1', () => {
    expect(db2AuthoringTypes.Boolean.kind).toBe('typeConstructor');
    expect(db2AuthoringTypes.Boolean.output.codecId).toBe('db2/boolean@1');
    expect(writtenTypeOf('db2/boolean@1', writtenDataTypes)).toBe('boolean');
  });
});

describe('db2TargetDescriptorMeta', () => {
  it('has correct identity fields', () => {
    expect(db2TargetDescriptorMeta.kind).toBe('target');
    expect(db2TargetDescriptorMeta.familyId).toBe('sql');
    expect(db2TargetDescriptorMeta.targetId).toBe('db2');
    expect(db2TargetDescriptorMeta.id).toBe('db2');
  });

  it('has authoring slot with types', () => {
    expect(db2TargetDescriptorMeta.authoring.type).toBe(db2AuthoringTypes);
  });

  it('defaultNamespaceId is UNBOUND_NAMESPACE_ID', () => {
    expect(db2TargetDescriptorMeta.defaultNamespaceId).toBe(UNBOUND_NAMESPACE_ID);
  });
});
