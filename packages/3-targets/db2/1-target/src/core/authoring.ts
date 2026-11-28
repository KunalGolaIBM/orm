import type { AuthoringTypeNamespace } from '@internal/framework-components/authoring';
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

/**
 * Db2 target authoring type constructors.
 *
 * These are the PSL-visible type constructor names contributed by the `db2` target (e.g.
 * `@db2.Varchar(255)`). A constructor names a codec and its parameters; the database type name a
 * migration writes comes from the codec's data type (`db2/varchar` writes `varchar({length})`), so
 * there is no `nativeType` here any more (ADR 254).
 *
 * Only the Db2 types that have a codec are exposed.
 */
export const db2AuthoringTypes = {
  Varchar: {
    kind: 'typeConstructor',
    documentation: 'A Db2 VARCHAR(n) column. Decoded as a JavaScript `string`.',
    args: [{ kind: 'value', dataType: 'db2/integer', name: 'length', optional: true }],
    output: {
      codecId: DB2_VARCHAR_CODEC_ID,
      typeParams: { length: { kind: 'arg', index: 0 } },
    },
  },
  Integer: {
    kind: 'typeConstructor',
    documentation: 'A Db2 INTEGER column (32-bit signed). Decoded as a JavaScript `number`.',
    output: { codecId: DB2_INTEGER_CODEC_ID },
  },
  Bigint: {
    kind: 'typeConstructor',
    documentation:
      'A Db2 BIGINT column (64-bit signed). Decoded as a JavaScript `bigint`. ' +
      'Large values that exceed `Number.MAX_SAFE_INTEGER` are returned by ibm_db as strings ' +
      'and converted to `bigint` by the codec.',
    output: { codecId: DB2_BIGINT_CODEC_ID },
  },
  Boolean: {
    kind: 'typeConstructor',
    documentation: 'A Db2 BOOLEAN column. Decoded as a JavaScript `boolean`.',
    output: { codecId: DB2_BOOLEAN_CODEC_ID },
  },
  Smallint: {
    kind: 'typeConstructor',
    documentation: 'A Db2 SMALLINT column (16-bit signed). Decoded as a JavaScript `number`.',
    output: { codecId: DB2_SMALLINT_CODEC_ID },
  },
  Real: {
    kind: 'typeConstructor',
    documentation: 'A Db2 REAL column (single-precision float). Decoded as a JavaScript `number`.',
    output: { codecId: DB2_REAL_CODEC_ID },
  },
  Double: {
    kind: 'typeConstructor',
    documentation:
      'A Db2 DOUBLE column (double-precision float). Decoded as a JavaScript `number`.',
    output: { codecId: DB2_DOUBLE_CODEC_ID },
  },
  Char: {
    kind: 'typeConstructor',
    documentation:
      'A Db2 CHAR(n) column (up to 254). Decoded as a JavaScript `string` with the blank padding removed.',
    args: [{ kind: 'value', dataType: 'db2/integer', name: 'length', optional: true }],
    output: {
      codecId: DB2_CHAR_CODEC_ID,
      typeParams: { length: { kind: 'arg', index: 0 } },
    },
  },
  Clob: {
    kind: 'typeConstructor',
    documentation: 'A Db2 CLOB column. Decoded as a JavaScript `string`.',
    output: { codecId: DB2_CLOB_CODEC_ID },
  },
  Decimal: {
    kind: 'typeConstructor',
    documentation:
      'A Db2 DECIMAL(precision, scale) column (precision up to 31). Decoded as exact decimal text, such as "12.50", because a JavaScript `number` cannot hold 31 digits.',
    args: [
      { kind: 'value', dataType: 'db2/integer', name: 'precision', optional: true },
      { kind: 'value', dataType: 'db2/integer', name: 'scale', optional: true },
    ],
    output: {
      codecId: DB2_DECIMAL_CODEC_ID,
      typeParams: {
        precision: { kind: 'arg', index: 0 },
        scale: { kind: 'arg', index: 1 },
      },
    },
  },
  Date: {
    kind: 'typeConstructor',
    documentation: 'A Db2 DATE column. Decoded as text in the form `2024-03-05`.',
    output: { codecId: DB2_DATE_CODEC_ID },
  },
  Time: {
    kind: 'typeConstructor',
    documentation: 'A Db2 TIME column. Decoded as text in the form `13:45:59`.',
    output: { codecId: DB2_TIME_CODEC_ID },
  },
  Timestamp: {
    kind: 'typeConstructor',
    documentation:
      'A Db2 TIMESTAMP(p) column (p from 0 to 12, default 6). Decoded as text in the form `2024-03-05 13:45:59.123456`. It carries no time zone.',
    args: [{ kind: 'value', dataType: 'db2/integer', name: 'precision', optional: true }],
    output: {
      codecId: DB2_TIMESTAMP_CODEC_ID,
      typeParams: { precision: { kind: 'arg', index: 0 } },
    },
  },
  Blob: {
    kind: 'typeConstructor',
    documentation: 'A Db2 BLOB column. Decoded as a JavaScript `Uint8Array`.',
    output: { codecId: DB2_BLOB_CODEC_ID },
  },
} as const satisfies AuthoringTypeNamespace;
