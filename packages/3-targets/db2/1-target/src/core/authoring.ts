import type { AuthoringTypeNamespace } from '@internal/framework-components/authoring';
import {
  DB2_BIGINT_CODEC_ID,
  DB2_BOOLEAN_CODEC_ID,
  DB2_DOUBLE_CODEC_ID,
  DB2_INTEGER_CODEC_ID,
  DB2_REAL_CODEC_ID,
  DB2_SMALLINT_CODEC_ID,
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
 * Only the Db2 types that have a codec are exposed. The remaining types (Decimal, Date, Time,
 * Timestamp, Clob, Blob, Char) will be added once their codecs, wire-type mappings, and integration
 * tests are in place.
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
} as const satisfies AuthoringTypeNamespace;
