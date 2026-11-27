# @internal/target-db2

IBM Db2 LUW target pack for Prisma 8.

## Package Classification

- **Domain**: extensions
- **Layer**: targets
- **Plane**: multi-plane (runtime, migration, authoring)

## Purpose

Provides the Db2 target descriptors for the runtime and control planes, the Db2 data types and scalar codecs, and the pack ref for contract authoring.

## Responsibilities

- **Data types** (`src/core/data-types.ts`): declares the Db2 data types with `sqlDataType` ([ADR 254](../../../../docs/architecture%20docs/adrs/ADR%20254%20-%20Data%20types%20and%20casts.md)). Each type names the texts a migration writes and the catalog prints, so the SQL family compares type names without any Db2-specific branching.
- **Codecs** (`src/core/codecs.ts`): MVP scope is `db2/varchar@1`, `db2/integer@1`, `db2/bigint@1` and `db2/boolean@1`. `ibm_db` returns a `BIGINT` as a decimal string, so the bigint codec's wire value is a string and its application value is a `bigint`.
- **Authoring** (`src/core/authoring.ts`): PSL type constructors (`@db2.Varchar(n)`, `@db2.Integer`, `@db2.Bigint`, `@db2.Boolean`) that name those codecs and their parameters.
- **Normalizers and verifier**: `default-normalizer`, `native-type-normalizer` and `Db2SchemaVerifier` bring the catalog's defaults and type texts to the contract's normal form.
- **Contract serializer** (`src/core/db2-contract-serializer.ts`): `Db2ContractSerializer` validates and serializes a Db2 contract.
- **Descriptors** (`src/core/descriptor-meta*.ts`, `src/core/runtime-target.ts`): target identity (`familyId: 'sql'`, `targetId: 'db2'`) for the runtime and control planes.

## Entry points

- `./runtime`: runtime target descriptor
- `./control`: control-plane target descriptor
- `./pack`: authoring pack ref
- `./codecs`, `./codec-ids`, `./codec-types`, `./data-types`, `./default-normalizer`, `./native-type-normalizer`

## Not yet implemented

The Db2 MVP has no migration planner or runner, and no codecs for `char`, `clob`, `decimal`, `date`, `time`, `timestamp` or `blob`. Those data types are declared so introspection can name them. See `DB2_REBASE_CONFLICTS_AND_DEFERRED_WORK.md` at the repository root.
