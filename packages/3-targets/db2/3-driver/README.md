# @internal/driver-db2

Prisma ORM 8 IBM Db2 driver package using `ibm_db`.

## Responsibilities

- **Connection lifecycle** (`src/db2-driver.ts`): `Db2Driver` opens an `ibm_db.Pool`, acquires one connection per request and closes the pool on `close()`.
- **Execution**: `query`, `execute` and `explain` over the `ibm_db` Promise API, with parameter binding.
- **Transactions**: `beginTransaction`, `commit`, `rollback` and `savepoint` (`SAVEPOINT … ON ROLLBACK RETAIN CURSORS`, `RELEASE SAVEPOINT`, `ROLLBACK TO SAVEPOINT`).
- **Error normalization** (`src/normalize-error.ts`): maps `ibm_db` errors to Prisma driver errors.
- **Type bridge** (`src/ibm-db-wrapper.ts`): the minimal `ibm_db` interfaces the driver needs, so the package type-checks without the native binary.
