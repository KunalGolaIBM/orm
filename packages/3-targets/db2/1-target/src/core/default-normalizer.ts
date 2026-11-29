/**
 * Normalizes Db2 stored default expressions back into the
 * `ColumnDefault` shape the verifier compares against.
 *
 * Lives target-side (mirroring `parseSqliteDefault`) so both the control
 * adapter (`Db2ControlAdapter.introspect`) and the planner / runner
 * schema-verify path can consume it without `target-db2` reaching into
 * `adapter-db2`.
 *
 * Db2 default value representations:
 * - NULL defaults: `NULL`
 * - Integer literals: `42`, `-1`
 * - Decimal literals: `3.14`, `-0.5`
 * - String literals: `'hello'` (single-quoted, `''` escapes a single quote)
 * - Current timestamp: `CURRENT TIMESTAMP`, `CURRENT_TIMESTAMP`
 * - Current date: `CURRENT DATE`, `CURRENT_DATE`
 * - Current time: `CURRENT TIME`, `CURRENT_TIME`
 * - Other expressions: preserved as `kind: 'function'`
 */

import type { ColumnDefault } from '@internal/contract/types';
import type { ReportedBody, ReportedLiteralDefault } from '@internal/family-sql/control';

const NULL_PATTERN = /^NULL$/i;
const INTEGER_PATTERN = /^-?\d+$/;
const DECIMAL_PATTERN = /^-?\d+\.\d+(?:[eE][+-]?\d+)?$/;
const STRING_LITERAL_PATTERN = /^'((?:[^']|'')*)'$/;

/**
 * Strips a single matched wrapping pair of outer parens from `s`.
 * Conservative: only strips when the leading `(` is matched by the trailing `)`
 * so `(a) + (b)` is returned unchanged.
 */
export function stripDb2OuterParens(s: string): string {
  if (!s.startsWith('(') || !s.endsWith(')')) return s;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth += 1;
    else if (s[i] === ')') {
      depth -= 1;
      if (depth === 0 && i < s.length - 1) return s;
    }
  }
  return s.slice(1, -1);
}

export function parseDb2Default(
  rawDefault: string,
  _nativeType?: string,
): ColumnDefault | undefined {
  let trimmed = rawDefault.trim();

  // Strip outer parens to fixpoint.
  while (true) {
    const stripped = stripDb2OuterParens(trimmed).trim();
    if (stripped === trimmed) break;
    trimmed = stripped;
  }

  const lower = trimmed.toLowerCase();

  // Db2 current-timestamp equivalents.
  if (
    lower === 'current timestamp' ||
    lower === 'current_timestamp' ||
    lower === 'current_timestamp()' ||
    lower === 'current timestamp with time zone'
  ) {
    return { kind: 'function', expression: 'now()' };
  }

  // Db2 current-date — maps to a date expression, NOT a timestamp.
  if (lower === 'current date' || lower === 'current_date') {
    return { kind: 'function', expression: 'current_date' };
  }

  // Db2 current-time — maps to a time expression, NOT a timestamp.
  if (lower === 'current time' || lower === 'current_time') {
    return { kind: 'function', expression: 'current_time' };
  }

  if (NULL_PATTERN.test(trimmed)) {
    return { kind: 'literal', value: null };
  }

  if (INTEGER_PATTERN.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return undefined;
    return { kind: 'literal', value: num };
  }

  if (DECIMAL_PATTERN.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return undefined;
    return { kind: 'literal', value: num };
  }

  const stringMatch = trimmed.match(STRING_LITERAL_PATTERN);
  if (stringMatch?.[1] !== undefined) {
    const unescaped = stringMatch[1].replace(/''/g, "'");
    return { kind: 'literal', value: unescaped };
  }

  // Unrecognized expression — preserve as function.
  return { kind: 'function', expression: trimmed };
}

/**
 * The contract-derived side of verify: an authored function default is read
 * through the same parser as an introspected one. Mirrors `sqliteResolveDefault`.
 */
export function db2ResolveDefault(def: ColumnDefault, resolvedNativeType: string): ColumnDefault {
  if (def.kind !== 'function') {
    return def;
  }
  return parseDb2Default(def.expression, resolvedNativeType) ?? def;
}

// ---------------------------------------------------------------------------
// Introspection: SYSCAT.COLUMNS.DEFAULT
// ---------------------------------------------------------------------------

/** What a column's reported default is: a function, SQL NULL, or a literal the column's codec reads. */
export type Db2ReportedDefault =
  | { readonly kind: 'function'; readonly expression: string }
  | { readonly kind: 'null' }
  | { readonly kind: 'literal'; readonly literal: ReportedLiteralDefault };

const SAFE_INTEGER_TEXT = /^[+-]?\d+$/;
const NUMERAL_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
/** Db2 stores a TIME default as `13.45.00` and a TIMESTAMP default as `2024-01-02-03.04.05.123456`. */
const STORED_TIME = /^(\d{2})\.(\d{2})\.(\d{2})$/;
const STORED_TIMESTAMP = /^(\d{4}-\d{2}-\d{2})-(\d{2})\.(\d{2})\.(\d{2})(\.\d+)?$/;

/** The type names `SYSCAT.COLUMNS.TYPENAME` reports for each family of column. */
const EXACT_DECIMAL_TYPES = new Set(['DECIMAL', 'NUMERIC']);
const FLOATING_TYPES = new Set(['REAL', 'DOUBLE', 'FLOAT']);
const INTEGER_TYPES = new Set(['SMALLINT', 'INTEGER', 'BIGINT']);

function integerBody(numeral: string): ReportedBody {
  const asNumber = Number(numeral);
  return Number.isSafeInteger(asNumber) ? asNumber : numeral.replace(/^\+/, '');
}

/** The body a column's codec reads for an unquoted numeral, by the column's type. */
function numeralBody(numeral: string, typeName: string): ReportedBody | undefined {
  if (EXACT_DECIMAL_TYPES.has(typeName)) return numeral;
  if (INTEGER_TYPES.has(typeName))
    return SAFE_INTEGER_TEXT.test(numeral) ? integerBody(numeral) : undefined;
  if (FLOATING_TYPES.has(typeName)) return Number(numeral);
  return undefined;
}

/** The body a column's codec reads for the text of a quoted literal, by the column's type. */
function quotedBody(text: string, typeName: string): string {
  if (typeName === 'TIME') {
    const time = STORED_TIME.exec(text);
    return time === null ? text : `${time[1]}:${time[2]}:${time[3]}`;
  }
  if (typeName === 'TIMESTAMP') {
    const timestamp = STORED_TIMESTAMP.exec(text);
    return timestamp === null
      ? text
      : `${timestamp[1]} ${timestamp[2]}:${timestamp[3]}:${timestamp[4]}${timestamp[5] ?? ''}`;
  }
  return text;
}

/**
 * Reads a column's reported default (`SYSCAT.COLUMNS.DEFAULT`, with `TYPENAME`): a current-value register as a function default, SQL NULL, or a literal whose body this function takes out of the quotes. The body is what the driver would hand `fromWire` for a row of the column, so the column's codec reads it (ADR 254). Any other expression is a function default, kept as reported.
 */
export function readDb2Default(rawDefault: string, typeName: string): Db2ReportedDefault {
  let trimmed = rawDefault.trim();
  while (true) {
    const stripped = stripDb2OuterParens(trimmed).trim();
    if (stripped === trimmed) break;
    trimmed = stripped;
  }
  const type = typeName.trim().toUpperCase();
  const current = parseDb2Default(trimmed, type);
  if (current?.kind === 'literal' && current.value === null) return { kind: 'null' };
  if (current?.kind === 'function' && current.expression !== trimmed) {
    return { kind: 'function', expression: current.expression };
  }
  const quoted = STRING_LITERAL_PATTERN.exec(trimmed)?.[1];
  if (quoted !== undefined) {
    return {
      kind: 'literal',
      literal: { kind: 'value', body: quotedBody(quoted.replace(/''/g, "'"), type) },
    };
  }
  if (type === 'BOOLEAN' && /^(?:true|false)$/i.test(trimmed)) {
    return { kind: 'literal', literal: { kind: 'value', body: trimmed.toLowerCase() } };
  }
  if (NUMERAL_TEXT.test(trimmed)) {
    const body = numeralBody(trimmed.replace(/^\+/, ''), type);
    if (body !== undefined) return { kind: 'literal', literal: { kind: 'value', body } };
  }
  return { kind: 'function', expression: trimmed };
}
