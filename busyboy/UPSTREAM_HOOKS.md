# Upstream hooks

busyboy syncs T3 Code by squash 3-way merge (`t3code-base`, `scripts/sync-t3code.ts`).
Custom code lives under `busyboy/`. These are the only upstream files v1 changes.
Re-apply them if a sync conflicts.

| File                                            | Change                                                                      |
| ----------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm-workspace.yaml`                           | workspace glob `busyboy/packages/*`                                         |
| `apps/server/package.json`                      | dependency `@busyboy/tududi`                                                |
| `apps/server/src/issue/IssueTrackerRegistry.ts` | `STANDALONE_TRACKERS` entry for `tududi`                                    |
| `apps/server/src/server.ts`                     | import `@busyboy/tududi/sidecar` and `Layer.provideMerge` it on `runServer` |

`pnpm-lock.yaml` changes because the workspace package was added. It is generated.

The sidecar layer is a no-op until `<baseDir>/busyboy/tududi.json` or `BUSYBOY_TUDUDI_DIR` names a tududi checkout. `baseDir` is the server's T3 home (`ServerConfig.baseDir`): `~/.t3`, or `<worktree>/.t3` when dev starts from a linked worktree. A normal T3 start does not spawn anything.
