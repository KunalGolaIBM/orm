# @internal/db2

The Db2 client: a lazy `db2({ contract, connectionString })` that wires the framework, the SQL family and the Db2 target, adapter and driver into one client with `sql`, `orm`, `raw`, `enums`, `prepare` and `transaction`.

## Package Classification

- **Domain**: extensions
- **Layer**: adapters
- **Plane**: runtime

## Responsibilities

- **Client composition** (`src/runtime/db2.ts`): builds the execution stack from `@internal/target-db2`, `@internal/adapter-db2` and `@internal/driver-db2`, and exposes the SQL builder, the ORM client, the raw lane, transactions and prepared queries.
- **Lazy native module**: the `ibm_db` addon loads on the first connect, so importing the client never loads the native binary.
- **Public surface**: `@prisma/orm-db2` republishes this package.

## Usage

```ts
import db2 from '@prisma/orm-db2/runtime';

const db = db2({ contract, connectionString: process.env.DB2_DSN });
const rows = await db.orm.User.all();
await db.close();
```
