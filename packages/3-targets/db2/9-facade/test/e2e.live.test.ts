/**
 * End-to-end proof against a live Db2: a contract (as `prisma contract emit` writes it) goes into
 * `db2({ contractJson })`, the ORM and the SQL builder lower to Db2 SQL, and the driver runs it.
 * Skipped unless `DB2_DSN` is set.
 */

import type { SqlQueryPlan } from '@internal/sql-relational-core/plan';
import { blindCast } from '@internal/utils/casts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import db2 from '../src/runtime/db2';

// A JSON contract has no static model types, so the test reads the ORM through a small structural view.
interface LooseCollection {
  create(data: Record<string, unknown>): Promise<unknown>;
  where(filter: Record<string, unknown>): LooseCollection;
  first(): Promise<unknown>;
  update(data: Record<string, unknown>): Promise<unknown>;
  upsert(input: {
    create: Record<string, unknown>;
    update: Record<string, unknown>;
    conflictOn?: Record<string, unknown>;
  }): Promise<unknown>;
  createAndCount(
    data: readonly Record<string, unknown>[],
    options?: { onConflict: 'skip'; conflictOn?: readonly string[] },
  ): Promise<number>;
  delete(): Promise<unknown>;
  orderBy(pick: (m: { id: { asc(): unknown; desc(): unknown } }) => unknown): LooseCollection;
  select(...fields: string[]): LooseCollection;
  limit(count: number): LooseCollection;
  include(relation: string): LooseCollection;
  all(): { toArray(): Promise<readonly Record<string, unknown>[]> };
  aggregate(
    build: (agg: LooseAggregate) => Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
}
interface LooseAggregate {
  count(): unknown;
  countBigInt(): unknown;
  sum(field: string): unknown;
  sumBigInt(field: string): unknown;
  avg(field: string): unknown;
  min(field: string): unknown;
  max(field: string): unknown;
}
type LooseOrm = Record<'User' | 'Post', LooseCollection>;
const looseOrm = (orm: unknown): LooseOrm =>
  blindCast<LooseOrm, 'the ORM collections of the e2e contract have these members'>(orm);
interface LooseSqlTable {
  select(...columns: string[]): {
    where(
      predicate: (
        fields: Record<string, unknown>,
        fns: { eq(a: unknown, b: unknown): unknown },
      ) => unknown,
    ): { build(): SqlQueryPlan };
  };
}

const DB2_DSN = process.env['DB2_DSN'];
const USERS = 'e2e_users';
const POSTS = 'e2e_posts';

const scalar = (codecId: string, nullable = false) => ({
  codecId,
  dataType: codecId.replace(/@\d+$/, ''),
  nullable,
});
const field = (codecId: string, nullable = false) => ({
  many: false,
  nullable,
  type: { codecId, kind: 'scalar' },
});

const contractJson = {
  schemaVersion: '1',
  targetFamily: 'sql',
  target: 'db2',
  profileHash: 'e2e-profile',
  roots: {
    users: { model: 'User', namespace: '__unbound__' },
    posts: { model: 'Post', namespace: '__unbound__' },
  },
  domain: {
    namespaces: {
      __unbound__: {
        models: {
          User: {
            fields: {
              id: field('db2/integer@1'),
              name: field('db2/varchar@1'),
              email: field('db2/varchar@1'),
              balance: field('db2/decimal@1'),
              active: field('db2/boolean@1'),
              joined: field('db2/timestamp@1'),
            },
            relations: {
              posts: {
                cardinality: '1:N',
                on: { localFields: ['id'], targetFields: ['userId'] },
                to: { model: 'Post', namespace: '__unbound__' },
              },
            },
            storage: {
              fields: {
                id: { column: 'id' },
                name: { column: 'name' },
                email: { column: 'email' },
                balance: { column: 'balance' },
                active: { column: 'active' },
                joined: { column: 'joined' },
              },
              namespaceId: '__unbound__',
              table: USERS,
            },
          },
          Post: {
            fields: {
              id: field('db2/integer@1'),
              title: field('db2/varchar@1'),
              userId: field('db2/integer@1'),
              views: field('db2/bigint@1'),
            },
            relations: {},
            storage: {
              fields: {
                id: { column: 'id' },
                title: { column: 'title' },
                userId: { column: 'user_id' },
                views: { column: 'views' },
              },
              namespaceId: '__unbound__',
              table: POSTS,
            },
          },
        },
      },
    },
  },
  storage: {
    storageHash: 'e2e-storage',
    namespaces: {
      __unbound__: {
        id: '__unbound__',
        entries: {
          table: {
            [USERS]: {
              columns: {
                id: scalar('db2/integer@1'),
                name: scalar('db2/varchar@1'),
                email: scalar('db2/varchar@1'),
                balance: scalar('db2/decimal@1'),
                active: scalar('db2/boolean@1'),
                joined: scalar('db2/timestamp@1'),
              },
              foreignKeys: [],
              indexes: [],
              primaryKey: { columns: ['id'] },
              uniques: [],
            },
            [POSTS]: {
              columns: {
                id: scalar('db2/integer@1'),
                title: scalar('db2/varchar@1'),
                user_id: scalar('db2/integer@1'),
                views: scalar('db2/bigint@1'),
              },
              foreignKeys: [],
              indexes: [],
              primaryKey: { columns: ['id'] },
              uniques: [],
            },
          },
        },
      },
    },
  },
  capabilities: {
    sql: { orderBy: true, limit: true, insertOnConflictSkip: true, insertOnConflictTarget: true },
  },
  extensions: {},
  meta: {},
};

describe.skipIf(!DB2_DSN)('db2() client end to end (live Db2)', () => {
  const db = db2({ contractJson, connectionString: DB2_DSN ?? '', verifyMarker: false });

  // DDL goes through a separate native connection: the ORM runtime only runs contract-bound plans.
  const exec = async (sql: string) => {
    const loaded: { readonly default?: unknown } = await import('ibm_db');
    const ibmdb = blindCast<
      {
        openSync(dsn: string): { querySync(sql: string): unknown; closeSync(): void };
      },
      'the ibm_db default export provides openSync/querySync/closeSync, used only to run test DDL'
    >(loaded.default);
    const conn = ibmdb.openSync(DB2_DSN ?? '');
    try {
      conn.querySync(sql);
    } finally {
      conn.closeSync();
    }
  };

  beforeAll(async () => {
    await db.connect();
    for (const table of [POSTS, USERS]) await exec(`DROP TABLE "${table}"`).catch(() => undefined);
    await exec(
      `CREATE TABLE "${USERS}" ("id" INTEGER NOT NULL PRIMARY KEY, "name" VARCHAR(50) NOT NULL, "email" VARCHAR(100) NOT NULL, "balance" DECIMAL(10,2) NOT NULL, "active" BOOLEAN NOT NULL, "joined" TIMESTAMP NOT NULL)`,
    );
    await exec(
      `CREATE TABLE "${POSTS}" ("id" INTEGER NOT NULL PRIMARY KEY, "title" VARCHAR(100) NOT NULL, "user_id" INTEGER NOT NULL, "views" BIGINT NOT NULL)`,
    );
  }, 60_000);

  afterAll(async () => {
    for (const table of [POSTS, USERS]) await exec(`DROP TABLE "${table}"`).catch(() => undefined);
    await db.close();
  }, 60_000);

  it('creates rows through the ORM and reads them back with exact types', async () => {
    const ada = await looseOrm(db.orm).User.create({
      id: 1,
      name: 'Ada',
      email: 'ada@example.com',
      balance: '0.50',
      active: true,
      joined: '2024-03-05 13:45:59.123456',
    });
    expect(ada).toMatchObject({ id: 1, name: 'Ada', balance: '0.50', active: true });
    const found = await looseOrm(db.orm).User.where({ email: 'ada@example.com' }).first();
    expect(found).toMatchObject({
      id: 1,
      name: 'Ada',
      balance: '0.50',
      active: true,
      joined: '2024-03-05 13:45:59.123456',
    });
  });

  it('updates, filters, orders and limits', async () => {
    await looseOrm(db.orm).User.create({
      id: 2,
      name: 'Grace',
      email: 'grace@example.com',
      balance: '10.00',
      active: false,
      joined: '2024-04-01 00:00:00.000000',
    });
    await looseOrm(db.orm).User.where({ id: 2 }).update({ balance: '12.25' });
    const ordered = await looseOrm(db.orm)
      .User.orderBy((u) => u.id.desc())
      .select('id', 'balance')
      .limit(1)
      .all()
      .toArray();
    expect(ordered).toEqual([{ id: 2, balance: '12.25' }]);
  });

  it('runs the SQL builder', async () => {
    const users = blindCast<
      LooseSqlTable,
      'the e2e_users table proxy has select().where().build()'
    >(Reflect.get(db.sql, USERS));
    const rows = await db
      .query(
        users
          .select('id', 'name')
          .where((f, fns) => fns.eq(f['id'], 1))
          .build(),
      )
      .toArray();
    expect(rows).toEqual([{ id: 1, name: 'Ada' }]);
  });

  it('includes related rows with a 1:N relation (bigint round trip)', async () => {
    await looseOrm(db.orm).Post.create({
      id: 1,
      title: 'Hello',
      userId: 1,
      views: 9007199254740993n,
    });
    const withPosts = await looseOrm(db.orm).User.where({ id: 1 }).include('posts').first();
    expect(Reflect.get(withPosts ?? {}, 'posts')).toEqual([
      { id: 1, title: 'Hello', userId: 1, views: 9007199254740993n },
    ]);
  });

  it('commits a transaction and rolls one back', async () => {
    await db.transaction(async (tx) => {
      await looseOrm(tx.orm).Post.create({ id: 2, title: 'Committed', userId: 1, views: 1n });
    });
    await expect(
      db.transaction(async (tx) => {
        await looseOrm(tx.orm).Post.create({ id: 3, title: 'Rolled back', userId: 1, views: 1n });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const titles = (
      await looseOrm(db.orm)
        .Post.orderBy((p) => p.id.asc())
        .select('title')
        .all()
        .toArray()
    ).map((p) => p['title']);
    expect(titles).toEqual(['Hello', 'Committed']);
  });

  it('aggregates: count, sum, avg, min, max with exact result types', async () => {
    const orm = looseOrm(db.orm);
    const totals = await orm.User.aggregate((agg) => ({
      n: agg.count(),
      big: agg.countBigInt(),
      idSum: agg.sum('id'),
      idAvg: agg.avg('id'),
      balanceSum: agg.sum('balance'),
      balanceAvg: agg.avg('balance'),
      nameMin: agg.min('name'),
      joinedMax: agg.max('joined'),
      activeMin: agg.min('active'),
    }));
    expect(totals).toEqual({
      n: 2,
      big: 2n,
      idSum: 3,
      idAvg: 1.5,
      balanceSum: '12.75',
      balanceAvg: '6.37500000000000000000000',
      nameMin: 'Ada',
      joinedMax: '2024-04-01 00:00:00.000000',
      activeMin: false,
    });
    const views = await looseOrm(db.orm).Post.aggregate((agg) => ({
      total: agg.sum('views'),
      widened: agg.sumBigInt('views'),
      top: agg.max('views'),
    }));
    expect(views).toEqual({
      // 2^53 + 1 from the first post, plus 1 from the committed one: exact past 2^53.
      total: 9007199254740994n,
      widened: 9007199254740994n,
      top: 9007199254740993n,
    });
  });

  it('aggregates over no rows: count is 0 and the others are null', async () => {
    const none = await looseOrm(db.orm)
      .User.where({ id: 999 })
      .aggregate((agg) => ({ n: agg.count(), s: agg.sum('id'), m: agg.min('name') }));
    expect(none).toEqual({ n: 0, s: null, m: null });
  });

  it('upserts: creates a missing row, then updates it on the same key', async () => {
    const user = {
      id: 50,
      name: 'Upsert',
      email: 'upsert@example.com',
      balance: '1.00',
      active: true,
      joined: '2024-05-06 07:08:09.123456',
    };
    const created = await looseOrm(db.orm).User.upsert({
      create: user,
      update: { name: 'Changed' },
      conflictOn: { id: 50 },
    });
    expect(created).toMatchObject({ id: 50, name: 'Upsert', balance: '1.00' });

    const updated = await looseOrm(db.orm).User.upsert({
      create: user,
      update: { name: 'Changed', balance: '2.50' },
      conflictOn: { id: 50 },
    });
    expect(updated).toMatchObject({ id: 50, name: 'Changed', balance: '2.50' });
    expect(
      await looseOrm(db.orm)
        .User.where({ id: 50 })
        .aggregate((a) => ({ n: a.count() })),
    ).toEqual({
      n: 1,
    });
  });

  it('createAndCount with onConflict skip inserts only the rows that do not collide', async () => {
    const row = (id: number, name: string) => ({
      id,
      name,
      email: `${name}@example.com`,
      balance: '0.00',
      active: false,
      joined: '2024-01-01 00:00:00.000000',
    });
    await looseOrm(db.orm).User.create(row(60, 'first'));
    const added = await looseOrm(db.orm).User.createAndCount(
      [row(60, 'dupe'), row(61, 'fresh'), row(62, 'fresh2')],
      { onConflict: 'skip', conflictOn: ['id'] },
    );
    expect(added).toBe(2);
    expect(await looseOrm(db.orm).User.where({ id: 60 }).first()).toMatchObject({ name: 'first' });
    expect(await looseOrm(db.orm).User.where({ id: 61 }).first()).toMatchObject({ name: 'fresh' });
  });

  it('deletes', async () => {
    await looseOrm(db.orm).Post.where({ id: 2 }).delete();
    expect(await looseOrm(db.orm).Post.where({ id: 2 }).first()).toBeNull();
  });
});
