# @internal/adapter-db2

Prisma ORM 8 IBM Db2 adapter package providing dialect lowering, SQL rendering, and codec registry for Db2 LUW.

## Responsibilities

- **Dialect lowering** (`src/core/adapter.ts`, `src/core/sql-renderer.ts`): renders the SQL AST for Db2 LUW with positional `?` placeholders, double-quoted identifiers and `OFFSET … ROWS FETCH NEXT … ROWS ONLY` pagination.
- **Codec lookup** (`src/core/codec-lookup.ts`): resolves codecs from the target's descriptors.
- **Runtime adapter** (`src/core/runtime-adapter.ts`): the `SqlRuntimeAdapterDescriptor<'db2'>` the runtime instantiates.
