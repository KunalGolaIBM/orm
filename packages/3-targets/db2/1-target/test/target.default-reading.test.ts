import { describe, expect, it } from 'vitest';
import { readDb2Default } from '../src/core/default-normalizer';

const literal = (body: string | number) => ({
  kind: 'literal',
  literal: { kind: 'value', body },
});

describe('readDb2Default: what SYSCAT.COLUMNS.DEFAULT reports', () => {
  it('reads SQL NULL', () => {
    expect(readDb2Default('NULL', 'VARCHAR')).toEqual({ kind: 'null' });
  });

  it('reads the current-value registers as function defaults', () => {
    expect(readDb2Default('CURRENT TIMESTAMP', 'TIMESTAMP')).toEqual({
      kind: 'function',
      expression: 'now()',
    });
    expect(readDb2Default('CURRENT DATE', 'DATE')).toEqual({
      kind: 'function',
      expression: 'current_date',
    });
    expect(readDb2Default('CURRENT TIME', 'TIME')).toEqual({
      kind: 'function',
      expression: 'current_time',
    });
  });

  it('keeps any other expression as a function default, as reported', () => {
    expect(readDb2Default('USER', 'VARCHAR')).toEqual({ kind: 'function', expression: 'USER' });
  });

  it('reads a quoted string, un-doubling quotes', () => {
    expect(readDb2Default("'it''s'", 'VARCHAR')).toEqual(literal("it's"));
    expect(readDb2Default("'ab'", 'CHARACTER')).toEqual(literal('ab'));
    expect(readDb2Default("'x'", 'CLOB')).toEqual(literal('x'));
  });

  it('reads integer numerals as numbers, and as text past the safe range', () => {
    expect(readDb2Default('-5', 'INTEGER')).toEqual(literal(-5));
    expect(readDb2Default('0', 'SMALLINT')).toEqual(literal(0));
    expect(readDb2Default('9007199254740993', 'BIGINT')).toEqual(literal('9007199254740993'));
    expect(readDb2Default('42', 'BIGINT')).toEqual(literal(42));
  });

  it('reads a decimal numeral as text so its scale and digits survive', () => {
    expect(readDb2Default('-1.50', 'DECIMAL')).toEqual(literal('-1.50'));
    expect(readDb2Default('2', 'DECIMAL')).toEqual(literal('2'));
  });

  it('reads a floating-point numeral as a number', () => {
    expect(readDb2Default('1.5', 'DOUBLE')).toEqual(literal(1.5));
    expect(readDb2Default('2', 'REAL')).toEqual(literal(2));
  });

  it('reads a boolean literal as its text', () => {
    expect(readDb2Default('false', 'BOOLEAN')).toEqual(literal('false'));
    expect(readDb2Default('true', 'BOOLEAN')).toEqual(literal('true'));
  });

  it('turns the dotted time and timestamp Db2 stores into the text its codecs read', () => {
    expect(readDb2Default("'13.45.00'", 'TIME')).toEqual(literal('13:45:00'));
    expect(readDb2Default("'2024-01-02-03.04.05.123456'", 'TIMESTAMP')).toEqual(
      literal('2024-01-02 03:04:05.123456'),
    );
    expect(readDb2Default("'2024-01-02-03.04.05'", 'TIMESTAMP')).toEqual(
      literal('2024-01-02 03:04:05'),
    );
    expect(readDb2Default("'2024-01-02'", 'DATE')).toEqual(literal('2024-01-02'));
  });

  it('strips wrapping parentheses and surrounding blanks', () => {
    expect(readDb2Default('  (5)  ', 'INTEGER')).toEqual(literal(5));
  });

  it('keeps a numeral that does not fit its column type as a function default', () => {
    expect(readDb2Default('1+2', 'INTEGER')).toEqual({ kind: 'function', expression: '1+2' });
  });
});
