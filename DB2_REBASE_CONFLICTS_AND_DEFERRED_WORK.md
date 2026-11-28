# DB2 rebase: conflicts, adaptations and deferred work

Rebase of `feat/db2-target-mvp` onto upstream `main` (`08f1153604`, workspace version `8.0.0-rc.25`).

The rebase was done twice. The first was onto `f23d6c1700`. `main` then gained `08f1153604` (public-API compatibility CI, PR #31217), and the branch was rebased again with no textual conflicts. The hashes in this document are the final ones.

## 1. Git state and commit map

| Role | Ref | Hash |
| --- | --- | --- |
| Upstream base | `main` / `origin/main` | `08f1153604` (previous base `f23d6c1700`) |
| Original feature tip (backup, untouched) | `backup/feat-db2-target-mvp-pre-rebase` | `94fc99e6b7` |
| Old branch on the remote (untouched) | `kunal/feat/db2-target-mvp` | `94fc99e6b7` |
| Last code commit (pushed to `kunal/feat/db2-target-mvp`) | `feat/db2-target-mvp` | `ac9fc480ff`; later docs-only commits may follow, see `git log` |
| Fork `main` (`kunal/main`) | `kunal/main` | `08f1153604` |

| Original | Final (on `08f1153604`) | Subject |
| --- | --- | --- |
| `21cc54589e` | `52d5ae7037` | Db2 driver, adapter, target packages |
| `c79f3fcc90` | `3b4b141168` | ORM client stack and public shells |
| `2e835d63a0` | `e93a61c873` | PSL authoring slot, normalizers, schema verifier, pack export |
| `96662a89ea` | `5890bb6434` | Driver rewrite on `ibm_db` Pool, narrowed to 4 MVP codecs |
| `94fc99e6b7` | `035b40124b` | Live-Db2 integration test harness |
| (new) | `2503e9e6aa` | Adapt Db2 packages to upstream layout (rc.25) and ADR 254 |
| (new) | `d43913cd4f` | This document |
| (new) | `34aa834be4` | `api.txt` for the two DB2 shells (required by `08f1153604`) |
| (new) | `ac9fc480ff` | Release-plan fixtures list the two DB2 shells |

First-rebase hashes (superseded): `5bdc5f9ec6`, `9dd566e649`, `9642da514a`, `dc56dff2ef`, `45b77c1e28`, `2503e9e6aa`, `530b5703ee`. They exist only in the local reflog and are not on any remote.

Design choice: the five original commits were replayed with only their *textual* conflicts resolved. Everything required by upstream's architectural changes was put into one new commit (`2503e9e6aa`). The replayed commits therefore do not build on their own (they use the old directory layout and old codec API); only the tip is consistent. If per-commit buildability matters, fold `2503e9e6aa` back into the earlier commits with an interactive rebase (requires approval).

## 2. Textual conflicts (stopped the rebase)

### 2.1 `pnpm-lock.yaml`
- **Upstream:** new lockfile for rc.25 (MySQL/MariaDB packages, other dependency changes).
- **DB2 change:** importers for the DB2 packages and `ibm_db` + its transitive dependencies.
- **Resolution:** took upstream's file as the base, then regenerated with `pnpm install` once the manifests were final. Result vs `main`: only additions (+676 lines, 0 removed in the lockfile hunk). `ibm_db` resolves to `4.1.1`.
- **Preserved:** all upstream lock entries; all DB2 importers.
- **Deferred:** none.

### 2.2 `packages/0-shared/publish-surface/src/shells.ts`
- **Upstream:** added shell definitions for MySQL/MariaDB.
- **DB2 change:** `@prisma/orm-db2` and `@prisma/orm-target-db2` shell definitions.
- **Resolution:** kept both sets. DB2 entries were then fixed for the new `defineShellConfig`/`checkShellManifest` rules (see 4.4).
- **Deferred:** none.

### 2.3 `pnpm-workspace.yaml`
- **Upstream:** `allowBuilds` entry for `mongodb-memory-server`.
- **DB2 change:** `allowBuilds` entry for `ibm_db` (native addon build).
- **Resolution:** merged both: `ibm_db@4.1.1: true` and `mongodb-memory-server: true`.
- **Deferred:** none.

## 3. Semantic conflicts (no git conflict, but the code no longer fit)

### 3.1 Directory restructure
- **Upstream:** targets moved from `packages/3-targets/{3-targets,6-adapters,7-drivers}/<x>` and `packages/3-extensions/<x>` to `packages/3-targets/<x>/{1-target,2-adapter,3-driver,9-facade}`.
- **DB2 change:** lived in the old layout.
- **Resolution (`git mv`, history preserved):**

| Old path | New path | Package |
| --- | --- | --- |
| `packages/3-targets/3-targets/db2` | `packages/3-targets/db2/1-target` | `@internal/target-db2` |
| `packages/3-targets/6-adapters/db2` | `packages/3-targets/db2/2-adapter` | `@internal/adapter-db2` |
| `packages/3-targets/7-drivers/db2` | `packages/3-targets/db2/3-driver` | `@internal/driver-db2` |
| `packages/3-extensions/db2` | `packages/3-targets/db2/9-facade` | `@internal/db2` |

- All package versions bumped to `8.0.0-rc.25`. 25 globs added to `architecture.config.json` (pure insertions after the last sqlite entry). `pnpm lint:deps` passes.
- **Preserved:** all code, tests, history.

### 3.2 ADR 254 codec / data-type / authoring API (`1-target`)
- **Upstream:** `Codec`/`CodecDescriptor` are classes (`CodecImpl`, `CodecDescriptorImpl`) with `toWire`/`fromWire`/`toDataTypeValue`/`fromDataTypeValue`; data types are declared with `sqlDataType(...)` (`packages/2-sql-family/1-core/contract/src/sql-data-type.ts`) with `texts`/claims; authoring and descriptor meta expose `dataTypes`.
- **DB2 original:** functional `Db2*Codec` objects with `encode`/`decode`/`encodeJson`/`decodeJson`, `targetTypes` metadata, `db2AuthoringFieldPresets`.
- **Resolution:**
  - `data-types.ts`: `sqlDataType` entries for all Db2 types. Only one `written` text is allowed per placeholder set, so `char` and `int` aliases are claims-only (`{ text: 'char' }`, `{ text: 'int' }`).
  - `codecs.ts`: `CodecImpl`/`CodecDescriptorImpl` subclasses for **varchar, integer, bigint, boolean**.
  - `authoring.ts`, `descriptor-meta.ts`, `descriptor-meta-runtime.ts` ported (adds `dataTypes`). Constructor names: `@db2.Varchar`, `@db2.Integer`, `@db2.Bigint`, `@db2.Boolean`.
- **Preserved:** the 4 MVP codecs (the only ones the original driver-rewrite commit `96662a89ea` kept), identity/codec IDs, PSL authoring slot, normalizers, schema verifier, pack export.
- **Deferred:** see section 6.

### 3.3 Adapter (`2-adapter`)
- **Upstream:** the SQL AST renderer now dispatches over `select`/`insert`/`update`/`delete` parts and takes `AnyExpression` rather than the old `SelectAst`.
- **Resolution:** `adapter.ts` `renderParts` dispatches the four statement kinds; `codec-lookup.ts`, `sql-renderer.ts` and `runtime-adapter.ts` aligned. Positional `?` placeholders, double-quote identifier escaping and pagination lowering are retained.
- **Deferred:** migration planner/runner (never existed in the original branch either).

### 3.4 Driver (`3-driver`)
- **Upstream:** the SQL transaction interface requires `savepoint()`.
- **Resolution:** added `Db2Transaction.savepoint`, a `Db2Savepoint` class and helpers `execSavepointStatement` / `openDb2Savepoint` in `src/db2-driver.ts`, using `SAVEPOINT <name> ON ROLLBACK RETAIN CURSORS`, `RELEASE SAVEPOINT`, `ROLLBACK TO SAVEPOINT`.
- **Caveat:** written from Db2 LUW SQL semantics; **never executed against a live Db2** (see section 7). Needs an integration test in `test/integration/04-transaction.test.ts`.

### 3.5 Facade (`9-facade`)
- **Upstream:** `Db2Binding.nativeModule` is required; `buildNamespacedEnums` takes a codec-ref lookup function.
- **Resolution (`src/runtime/db2.ts`):** `Db2ConnectionInput` plus a lazy `loadIbmDb()` (dynamic `import('ibm_db')`) passed as `nativeModule`; `buildNamespacedEnums(codecId => context.contractCodecs.forCodecRef({ codecId }))`. `ibm_db` added to facade dependencies.

## 4. Repository-policy adaptations

### 4.1 `architecture.config.json`
Every source file must match exactly one glob. 25 DB2 globs added; `lint-architecture-registration` reports 2199 files, each matching one glob.

### 4.2 Publish surface
`levels.ts`, `shells.ts` and the tests `levels.test.ts`, `published-manifests.test.ts`, `release-plan-packages.test.ts` updated for the two DB2 shells. `orm-framework/test/all-shells-tarball.test.ts`: DB2 shells added to `uncoveredElsewhere`.

### 4.3 Documentation
Added README for `1-target` and `9-facade`; added `Responsibilities` sections to `2-adapter` and `3-driver`; shell READMEs got the required `**Maturity level: Early Access.**` banner.

### 4.4 Shell manifest rules
- Repository URL is `https://github.com/prisma/orm.git` (it was a fork URL).
- Shell `arktype` range `^2.2.9`; `ibm_db: ^4.0.1` in the shell dependencies.
- `prisma-orm-extension` keyword on `@prisma/orm-db2` and `@internal/db2`.
- Removed the `@prisma/orm-toolchain` peer from `orm-target-db2`.

## 4b. Second upstream move: public API compatibility CI (`08f1153604`, PR #31217)

- **Upstream:** adds `scripts/public-api/api-compat.mjs`, `api-examples.mjs`, `.github/workflows/api-changes.yml`, `packages/9-public/AGENTS.md`, `docs/Public API Compatibility.md`, ADR 336, and `api-breaks.json` for the existing published packages. `pnpm api:check` requires an `api.txt` beside every published package.
- **Impact on DB2:** the two DB2 shells had no `api.txt`, so `pnpm api:check` failed.
- **Resolution:** `pnpm api:update` generated `packages/9-public/@prisma/orm-db2/api.txt` and `packages/9-public/@prisma/orm-target-db2/api.txt` (commit `34aa834be4`). Only these two lists changed; the other 22 are unchanged. `pnpm api:check` then reports "all 24 lists match the build".
- **Review note for maintainers:** both lists are large and expose internal-looking types (for example `IbmDbDatabase`, `IbmDbModule` appear as `(not exported)` lines). Per `packages/9-public/AGENTS.md`, every new line is something that must be kept until the next major version. The DB2 shells are Early Access, so a PR description needs an `## API changes` section naming the added exports. Consider narrowing the shells' re-exports before opening a PR upstream.
- **Not done:** `api-breaks.json` (not needed for a new package) and the `## API changes` PR-description section (there is no PR yet).
- **Facade test dependency:** `packages/3-targets/db2/9-facade/vitest.config.ts` imports `@repo/test-utils`. The package was declared but the workspace symlink in `node_modules` was stale after the move (pointed one directory too shallow). `pnpm install` re-linked it; the facade has no test files (`--passWithNoTests`).

## 4c. Release-plan fixtures

`scripts/release-plan-workspace.test.ts` compares `node scripts/print-release-plan.ts [version]` with `scripts/fixtures/release-plan/{root,8.0.1,8.1.0}.txt`. Adding two published shells changed that output, so 3 tests failed. Fix (commit `ac9fc480ff`): add the `@prisma/orm-db2` and `@prisma/orm-target-db2` rows to each fixture, in alphabetical position, with `<root>` substituted in `root.txt`. After this the file passes 8/8.

## 5. Upstream impact

`git diff --name-only main...HEAD` outside DB2 paths touches only: `architecture.config.json`, publish-surface (`levels.ts`, `shells.ts`, 3 tests), `orm-framework/test/all-shells-tarball.test.ts`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`. All are additive registrations. **No file under `packages/1-framework` changed.**

## 6. Deferred or incomplete functionality

| Item | Original | Why deferred | Reimplementation approach |
| --- | --- | --- | --- |
| Codecs and authoring for `Char`, `Clob`, `Decimal`, `Date`, `Time`, `Timestamp`, `Blob` (`Smallint`, `Real`, `Double` were implemented afterwards in `ed87bbfdc1`) | Data types exist in `data-types.ts`; codecs were already narrowed away in `96662a89ea` | The original branch itself only shipped 4 codecs. `db2Decimal`, `db2Date`, `db2Time`, `db2Timestamp`, `db2Blob` data types use placeholder string readers | For each type add a `CodecImpl` subclass + `CodecDescriptorImpl` in `codecs.ts` (model on sqlite `packages/3-targets/sqlite/1-target/src/core/codecs.ts`), register in `descriptor-meta*.ts`, add `@db2.<Type>` constructor in `authoring.ts`, replace the placeholder readers with real `fromDataTypeValue`. Decimal: keep as string on the wire to avoid float loss. Dates: `ibm_db` returns strings; parse in `fromWire`. |
| Codec `targetTypes` metadata | Present in the old codec objects | ADR 254 replaced it with data-type `texts` | Nothing to do unless a consumer needs it; data types now carry the mapping. |
| `db2AuthoringFieldPresets` | Old authoring export | Removed by the upstream authoring API | Presets now come from `authoring.ts` constructors; re-add per-type presets there if required. |
| Old `encode`/`decode`/`encodeJson`/`decodeJson` | Old codec shape | Replaced by `toWire`/`fromWire`/`fromDataTypeValue`/`toDataTypeValue` | Already mapped for the 4 MVP codecs. |
| `exports/codec-types.ts` | Manual phantom `CodecTypes` map (`traits: never`) | Works, but not derived | Switch to `ExtractCodecTypes<typeof codecs>` as sqlite does once more codecs land. |
| Migration planner/runner | Not present originally | Out of MVP scope | Model on `packages/3-targets/sqlite/1-target` migration planner; needs Db2 DDL lowering (`GENERATED ALWAYS AS IDENTITY`, `REORG` after `ALTER`). |
| `contract-psl` hooks, init contribution, config, static and contract builders in the facade | Not present originally | Out of MVP scope | Copy the sqlite/mysql facade structure in `9-facade/src` and wire the Db2 target pack. |
| `prepack` skills sync and `api-breaks.json` for DB2 shells | Not present originally | Not required for lint/tests | Follow `@prisma/orm-sqlite` shell. `api.txt` itself is done (`34aa834be4`). |
| `sync-package-skills.ts` / `package-skills.test.ts` entries | Not present | Test passes without | Add when skills are written. |
| `module-identity.test.ts` entries | Not present | Requires a per-facade `contract-validation-error` witness | Add once the facade exports the witness. |
| `transactionOptions` / isolation levels | Not present | MVP | Map to Db2 `SET CURRENT ISOLATION` or `ibm_db` isolation options in `beginTransaction`. |
| `scripts/run-tests.mjs` in `3-driver` | Patches `ibm_db@4.0.1` dylib paths | Installed version is `4.1.1`, whose addon already uses `@loader_path`; the patch is a no-op | Update or delete the patching logic after confirming on a clean install. |
| Per-commit buildability | Original commits built individually | All adaptations are in `2503e9e6aa` | Optional interactive rebase to distribute fixes into earlier commits. |

## 7. Validation actually performed

Environment: macOS arm64. The shell default is Node v25.0.0 (satisfies `engines.node >=24`). `dependency-cruiser` refuses Node 25 (supports `^22||^24||>=26`), so `pnpm lint:deps` and the pre-commit hook were run with Node v22.23.2 first on `PATH`. Installing Node 24 via nvm would remove this workaround.

Results on the final tip (`ac9fc480ff`, base `08f1153604`):

| Check | Result |
| --- | --- |
| `pnpm build` (whole repo) | 111/111 tasks successful (47 cached) |
| `pnpm lint:deps` | Passed: 2199 files matched, 3686 modules, no violations |
| `pnpm lint:manifests` | Passed (24 publishable packages) |
| `pnpm api:check` | Passed, 24/24 lists (after adding the 2 DB2 lists) |
| Typecheck, 4 DB2 packages | Passed |
| `1-target` tests | 21/21 |
| `2-adapter` tests | 4/4 |
| `3-driver` unit tests (`DB2_DSN` unset) | 15/15 |
| `3-driver` full `pnpm test` (with `DB2_DSN`) | 19 passed, 2 failed, 43 skipped. Failures are connection timeouts (`SQL30081N`, 30 s). **Environmental: live Db2 unreachable.** The 64 live tests from `94fc99e6b7` were not re-run. |
| `9-facade` tests | No test files (`--passWithNoTests`) |
| `publish-surface` tests | 176/176 |
| `pnpm test:scripts` (1174 tests) | 3 release-plan failures fixed (see 4c); 5 `git tag` failures are environmental: the global git config has `tag.gpgsign=true`. With `env GIT_CONFIG_GLOBAL=/dev/null`, `check-upgrade-coverage`, `publish-packages-utils` and `release-plan-workspace` pass 98/98 |
| `orm-framework` `all-shells-tarball` / `module-identity` | **Failed** at `pnpm install`: "High-risk trust downgrade for @vercel/detect-agent@1.2.7" (not DB2-related) |
| Ratchets (no-bare-cast, no-bare-throw) | delta 0 |
| Biome (lint-staged on every commit) | Passed |

Not done: tests-first for the adaptation (it was driven by typecheck/lint failures); full-repo `pnpm test`; full-repo typecheck.

## 7b. Work after the rebase (not part of the rebase itself)

| Commit | Change |
| --- | --- |
| `23944beef6` | 5 mock unit tests for `Db2Transaction.savepoint` / `Db2Savepoint` (driver unit file 15 -> 20); 2 live savepoint tests in `04-transaction.test.ts` (unrun) |
| `ed87bbfdc1` | `Db2SmallintCodec`, `Db2RealCodec`, `Db2DoubleCodec` + descriptors, `@db2.Smallint\|Real\|Double`, `CodecTypes` entries, `orm-target-db2/api.txt` regenerated, live `06-numeric-codecs.test.ts` (unrun). `1-target` tests 21 -> 34 |

Both were checked with whole-repo `pnpm build` (111/111), `api:check` (24/24), `lint:deps`, `lint:manifests`. Neither is pushed as of 2026-11-28.

## 8. Push log and manual actions

Pushed to the fork `kunal` (`git@github.com:KunalGolaIBM/orm.git`) only; nothing was pushed to `origin` (`prisma/orm`).
- `git push kunal main:main`: `50de232d35..08f1153604` (fast-forward).
- `git push --force-with-lease=feat/db2-target-mvp:94fc99e6b7... kunal feat/db2-target-mvp`: `94fc99e6b7...ac9fc480ff` (forced update, lease-guarded).

Remaining:
1. Run the live Db2 suite from a network that can reach the Db2 host (or a local Db2 container) to validate savepoints, `loadIbmDb` and the 64 integration tests.
2. Install Node 24 via nvm so `pnpm lint:deps` and the git hooks work without a PATH workaround.
3. Decide whether to fold `2503e9e6aa` into the earlier commits (needs another lease-guarded force push).
4. Before an upstream PR: review the size of both `api.txt` files and write the `## API changes` section.
5. Context notes for the next session: `../context/state/current-state.md`, `../context/handoffs/latest-handoff.md`, `../context/plans/next-session-prompt.md`.
