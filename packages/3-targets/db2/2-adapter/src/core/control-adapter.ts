import type { ColumnDefault } from '@internal/contract/types';
import {
  type ContractColumn,
  contractColumns,
  type ReadColumnDefault,
  readColumnDefault,
} from '@internal/family-sql/control';
import { resolveIntrospectedColumnType } from '@internal/family-sql/control-adapter';
import {
  type CodecLookupWithDescriptors,
  codecForRef,
  type DataType,
} from '@internal/framework-components/codec';
import type { SchemaNodeRef } from '@internal/framework-components/control';
import type { SqlControlDriverInstance } from '@internal/sql-contract/types';
import type {
  PrimaryKeyInput,
  SqlColumnIRInput,
  SqlForeignKeyIRInput,
  SqlIndexIRInput,
  SqlReferentialAction,
  SqlUniqueIRInput,
} from '@internal/sql-schema-ir/types';
import { RelationalSchemaNodeKind, SqlSchemaIR, SqlTableIR } from '@internal/sql-schema-ir/types';
import { db2CodecDescriptors } from '@internal/target-db2/codecs';
import { readDb2Default } from '@internal/target-db2/default-normalizer';
import { ifDefined } from '@internal/utils/defined';
import { structuredError } from '@internal/utils/structured-error';

/** The control tables the migration runner keeps in the user's schema. They are not part of the contract, so introspection leaves them out. */
export const DB2_MARKER_TABLE = '_prisma_marker';
export const DB2_LEDGER_TABLE = '_prisma_ledger';

type CatalogRow = Readonly<Record<string, unknown>>;

type DescriptorLookup = Pick<CodecLookupWithDescriptors, 'descriptorFor'>;

const AUTOINCREMENT_DEFAULT: ColumnDefault = { kind: 'function', expression: 'autoincrement()' };

/** The codec descriptors of the target's own codecs: what introspection reads a literal default with when no stack-assembled registry is given. */
function builtinCodecLookup(): DescriptorLookup {
  const byId = new Map(db2CodecDescriptors.map((descriptor) => [descriptor.codecId, descriptor]));
  return { descriptorFor: (codecId) => byId.get(codecId) };
}

function text(row: CatalogRow, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value.trim() : String(value ?? '');
}

function optionalText(row: CatalogRow, key: string): string | undefined {
  const value = row[key];
  return typeof value === 'string' ? value : undefined;
}

function integer(row: CatalogRow, key: string): number {
  return Number(row[key] ?? 0);
}

/** Groups catalog rows by the table they belong to. A `Map` keeps a table named `__proto__` as a key. */
function groupByTable(rows: readonly CatalogRow[]): Map<string, CatalogRow[]> {
  const grouped = new Map<string, CatalogRow[]>();
  for (const row of rows) {
    const table = text(row, 'TABNAME');
    const group = grouped.get(table);
    if (group === undefined) grouped.set(table, [row]);
    else group.push(row);
  }
  return grouped;
}

/** The names of the columns of each key, constraint or index in `rows`, in key order. */
function columnsByName(rows: readonly CatalogRow[], nameKey: string): Map<string, string[]> {
  const ordered = [...rows].sort((a, b) => integer(a, 'COLSEQ') - integer(b, 'COLSEQ'));
  const byName = new Map<string, string[]>();
  for (const row of ordered) {
    const name = text(row, nameKey);
    const columns = byName.get(name);
    if (columns === undefined) byName.set(name, [text(row, 'COLNAME')]);
    else columns.push(text(row, 'COLNAME'));
  }
  return byName;
}

/**
 * The text a column's catalog type prints as, which the data types claim: `varchar(50)`,
 * `character(3)`, `decimal(10,2)`, `timestamp(6)`. A LOB's `LENGTH` is its maximum size, not a
 * parameter, so it is not part of the text.
 */
function catalogTypeText(row: CatalogRow): string {
  const name = text(row, 'TYPENAME').toLowerCase();
  switch (name) {
    case 'varchar':
    case 'character':
      return `${name}(${integer(row, 'LENGTH')})`;
    case 'decimal':
      return `decimal(${integer(row, 'LENGTH')},${integer(row, 'SCALE')})`;
    case 'timestamp':
      return `timestamp(${integer(row, 'SCALE')})`;
    default:
      return name;
  }
}

const DB2_DELETE_RULES: Readonly<Record<string, SqlReferentialAction>> = {
  A: 'noAction',
  C: 'cascade',
  N: 'setNull',
  R: 'restrict',
};

/** Maps a `SYSCAT.REFERENCES` rule letter to the referential action, leaving the default (`NO ACTION`) unset. */
function referentialAction(rule: string): SqlReferentialAction | undefined {
  const action = DB2_DELETE_RULES[rule.trim().toUpperCase()];
  if (action === undefined) {
    throw structuredError(
      'CONTRACT.INTROSPECTION_UNSUPPORTED',
      `Unknown Db2 referential action rule: "${rule}". Expected one of: A (no action), C (cascade), N (set null), R (restrict).`,
      { meta: { rule } },
    );
  }
  return action === 'noAction' ? undefined : action;
}

/**
 * The referenced table's chain in the flat (single-schema) tree this introspection builds: the
 * root (`SqlSchemaIR`, fixed `'database'` id) followed by the table's own id.
 */
function flatTableDependsOn(tableName: string): SchemaNodeRef {
  return [
    { nodeKind: RelationalSchemaNodeKind.schema, id: 'database' },
    { nodeKind: RelationalSchemaNodeKind.table, id: tableName },
  ];
}

/** The chains from a table-child object (foreign key, index, unique, primary key) to each of the own columns it is built on. */
function flatColumnDependsOn(tableName: string, columns: readonly string[]): SchemaNodeRef[] {
  return columns.map((column) => [
    ...flatTableDependsOn(tableName),
    { nodeKind: RelationalSchemaNodeKind.column, id: `column:${column}` },
  ]);
}

/** Stores `value` as an own key of `target`, so a name the database returns, such as `__proto__`, is a key rather than the prototype. */
function defineOwn<Value>(target: Record<string, Value>, key: string, value: Value): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/**
 * The control-plane adapter for Db2 LUW. Introspection reads the `SYSCAT` catalog views of the
 * connection's current schema.
 */
export class Db2ControlAdapter {
  readonly familyId = 'sql' as const;
  readonly targetId = 'db2' as const;

  private readonly declaredDataTypes: readonly DataType[];
  private readonly codecLookup: DescriptorLookup;

  /** `declaredDataTypes` are the stack's data types in assembly order, which introspection resolves each column's reported type over. */
  constructor(
    declaredDataTypes: readonly DataType[],
    codecLookup: DescriptorLookup = builtinCodecLookup(),
  ) {
    this.declaredDataTypes = declaredDataTypes;
    this.codecLookup = codecLookup;
  }

  /**
   * Reads a column's reported default: a function or SQL NULL as itself, and a literal with the column's codec, when the contract declares the column. A literal of a column the contract does not declare keeps only its raw text.
   */
  private async readReportedDefault(
    rawDefault: string,
    typeName: string,
    column: ContractColumn | undefined,
  ): Promise<ReadColumnDefault | { readonly resolvedDefault?: ColumnDefault }> {
    const reported = readDb2Default(rawDefault, typeName);
    if (reported.kind === 'function') return { resolvedDefault: reported };
    if (reported.kind === 'null') return { resolvedDefault: { kind: 'literal', value: null } };
    const codec = column === undefined ? undefined : codecForRef(this.codecLookup, column.codecRef);
    if (codec === undefined) return {};
    const expression = column?.defaultExpression;
    const written = expression === undefined ? undefined : readDb2Default(expression, typeName);
    return readColumnDefault(
      codec,
      { literal: reported.literal, raw: rawDefault },
      expression !== undefined && written?.kind === 'literal'
        ? { literal: written.literal, expression }
        : undefined,
    );
  }

  async introspect(
    driver: SqlControlDriverInstance<'db2'>,
    contract?: unknown,
  ): Promise<SqlSchemaIR> {
    const contractColumnsOf = contractColumns(contract);
    const rowsOf = async (sql: string): Promise<readonly CatalogRow[]> =>
      (await driver.query<CatalogRow>(sql)).rows;

    // `_prisma_marker` and `_prisma_ledger` belong to the migration runner, not to the contract,
    // so they must not surface as extra tables in strict schema verification.
    const tableRows = await rowsOf(
      `SELECT TABNAME FROM SYSCAT.TABLES
       WHERE TABSCHEMA = CURRENT SCHEMA AND TYPE = 'T'
         AND TABNAME NOT IN ('${DB2_MARKER_TABLE}', '${DB2_LEDGER_TABLE}')
       ORDER BY TABNAME`,
    );
    const columnRows = groupByTable(
      await rowsOf(
        `SELECT TABNAME, COLNAME, COLNO, TYPENAME, LENGTH, SCALE, NULLS, "DEFAULT" AS "DEFAULT", IDENTITY
         FROM SYSCAT.COLUMNS
         WHERE TABSCHEMA = CURRENT SCHEMA
         ORDER BY TABNAME, COLNO`,
      ),
    );
    const keyRows = await rowsOf(
      `SELECT k.TABNAME, k.CONSTNAME, c.TYPE, k.COLNAME, k.COLSEQ
       FROM SYSCAT.KEYCOLUSE k
       JOIN SYSCAT.TABCONST c
         ON c.TABSCHEMA = k.TABSCHEMA AND c.TABNAME = k.TABNAME AND c.CONSTNAME = k.CONSTNAME
       WHERE k.TABSCHEMA = CURRENT SCHEMA
       ORDER BY k.TABNAME, k.CONSTNAME, k.COLSEQ`,
    );
    const referenceRows = groupByTable(
      await rowsOf(
        `SELECT TABNAME, CONSTNAME, REFTABNAME, REFKEYNAME, DELETERULE, UPDATERULE
         FROM SYSCAT.REFERENCES
         WHERE TABSCHEMA = CURRENT SCHEMA
         ORDER BY TABNAME, CONSTNAME`,
      ),
    );
    const indexRows = groupByTable(
      await rowsOf(
        `SELECT TABNAME, INDNAME, UNIQUERULE, SYSTEM_REQUIRED
         FROM SYSCAT.INDEXES
         WHERE TABSCHEMA = CURRENT SCHEMA
         ORDER BY TABNAME, INDNAME`,
      ),
    );
    const indexColumnRows = groupByTable(
      await rowsOf(
        `SELECT i.TABNAME, c.INDNAME, c.COLNAME, c.COLSEQ, c.COLORDER
         FROM SYSCAT.INDEXCOLUSE c
         JOIN SYSCAT.INDEXES i ON i.INDSCHEMA = c.INDSCHEMA AND i.INDNAME = c.INDNAME
         WHERE i.TABSCHEMA = CURRENT SCHEMA AND c.COLORDER <> 'I'
         ORDER BY i.TABNAME, c.INDNAME, c.COLSEQ`,
      ),
    );

    const keysByTable = groupByTable(keyRows);
    const keyColumnsOf = (table: string, type: string): Map<string, string[]> =>
      columnsByName(
        (keysByTable.get(table) ?? []).filter((row) => text(row, 'TYPE') === type),
        'CONSTNAME',
      );

    const tables: Record<string, SqlTableIR> = {};

    for (const tableRow of tableRows) {
      const tableName = text(tableRow, 'TABNAME');

      const columns: Record<string, SqlColumnIRInput> = {};
      const tableColumns = [...(columnRows.get(tableName) ?? [])].sort(
        (a, b) => integer(a, 'COLNO') - integer(b, 'COLNO'),
      );
      for (const row of tableColumns) {
        const columnName = text(row, 'COLNAME');
        const typeName = text(row, 'TYPENAME');
        const rawDefault = optionalText(row, 'DEFAULT');
        const readDefault =
          text(row, 'IDENTITY') === 'Y'
            ? { resolvedDefault: AUTOINCREMENT_DEFAULT }
            : rawDefault === undefined
              ? {}
              : await this.readReportedDefault(
                  rawDefault,
                  typeName,
                  contractColumnsOf.columnOf(undefined, tableName, columnName),
                );
        const typeText = catalogTypeText(row);
        const reportedType = {
          text: typeText,
          kind: undefined,
          schema: undefined,
          name: undefined,
        };
        defineOwn(columns, columnName, {
          name: columnName,
          typeText,
          nullable: text(row, 'NULLS') === 'Y',
          ...ifDefined('default', rawDefault),
          ...readDefault,
          reportedType,
          ...resolveIntrospectedColumnType(reportedType, this.declaredDataTypes),
        });
      }

      const [primaryKeyName, primaryKeyColumns] = [...keyColumnsOf(tableName, 'P')][0] ?? [];
      const primaryKey: PrimaryKeyInput | undefined =
        primaryKeyName === undefined || primaryKeyColumns === undefined
          ? undefined
          : {
              columns: primaryKeyColumns,
              name: primaryKeyName,
              dependsOn: flatColumnDependsOn(tableName, primaryKeyColumns),
            };

      const uniques: SqlUniqueIRInput[] = [...keyColumnsOf(tableName, 'U')].map(
        ([name, uniqueColumns]) => ({
          columns: uniqueColumns,
          name,
          dependsOn: flatColumnDependsOn(tableName, uniqueColumns),
        }),
      );

      const foreignKeyColumns = keyColumnsOf(tableName, 'F');
      const foreignKeys: SqlForeignKeyIRInput[] = (referenceRows.get(tableName) ?? []).map(
        (row) => {
          const name = text(row, 'CONSTNAME');
          const referencedTable = text(row, 'REFTABNAME');
          const referencedKey = text(row, 'REFKEYNAME');
          const referencedColumns = columnsByName(
            (keysByTable.get(referencedTable) ?? []).filter(
              (key) => text(key, 'CONSTNAME') === referencedKey,
            ),
            'CONSTNAME',
          ).get(referencedKey);
          if (referencedColumns === undefined) {
            throw structuredError(
              'CONTRACT.INTROSPECTION_UNSUPPORTED',
              `Foreign key "${name}" of table "${tableName}" references key "${referencedKey}" of "${referencedTable}", which is not in the current schema.`,
              { meta: { table: tableName, foreignKey: name, referencedTable, referencedKey } },
            );
          }
          const ownColumns = foreignKeyColumns.get(name) ?? [];
          return {
            columns: ownColumns,
            name,
            referencedTable,
            referencedColumns,
            ...ifDefined('onDelete', referentialAction(text(row, 'DELETERULE'))),
            ...ifDefined('onUpdate', referentialAction(text(row, 'UPDATERULE'))),
            dependsOn: [
              flatTableDependsOn(referencedTable),
              ...flatColumnDependsOn(tableName, ownColumns),
            ],
          };
        },
      );

      const indexColumns = columnsByName(indexColumnRows.get(tableName) ?? [], 'INDNAME');
      const indexes: SqlIndexIRInput[] = [];
      for (const row of indexRows.get(tableName) ?? []) {
        // Indexes the database builds to back a primary key or unique constraint are the
        // constraint, which is already read above.
        if (integer(row, 'SYSTEM_REQUIRED') !== 0) continue;
        const name = text(row, 'INDNAME');
        const columnsOfIndex = indexColumns.get(name) ?? [];
        indexes.push({
          naming: { kind: 'exact', name },
          columns: columnsOfIndex,
          where: undefined,
          unique: text(row, 'UNIQUERULE') === 'U',
          partial: false,
          type: undefined,
          options: undefined,
          annotations: undefined,
          dependsOn: flatColumnDependsOn(tableName, columnsOfIndex),
        });
      }

      defineOwn(
        tables,
        tableName,
        new SqlTableIR({
          name: tableName,
          columns,
          ...ifDefined('primaryKey', primaryKey),
          foreignKeys,
          uniques,
          indexes,
        }),
      );
    }

    return new SqlSchemaIR({ tables });
  }
}
