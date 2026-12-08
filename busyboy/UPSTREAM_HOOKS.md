# Upstream hooks

busyboy syncs T3 Code by squash 3-way merge (`t3code-base`, `scripts/sync-t3code.ts`).
Custom code lives under `busyboy/`. These are the only upstream files v1 changes.
Re-apply them if a sync conflicts.

| File                                            | Change                                                                                                                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm-workspace.yaml`                           | workspace glob `busyboy/packages/*`                                                                                                                                           |
| `knip.jsonc`                                    | `busyboy/packages/*` keeps package entry exports, so task view packages are not flagged before the server imports them                                                        |
| `vite.config.ts`                                | formatter ignores `busyboy/packages/taskview/src/contract.ts` so the shared contract stays byte-for-byte                                                                      |
| `apps/server/package.json`                      | dependencies `@busyboy/tududi`, `@busyboy/taskview`, and `@busyboy/taskview-handoff`                                                                                          |
| `apps/server/src/issue/IssueTrackerRegistry.ts` | `STANDALONE_TRACKERS` entry for `tududi`                                                                                                                                      |
| `apps/server/src/server.ts`                     | import `@busyboy/tududi/sidecar`, `Layer.provideMerge` it on `runServer`, and a second layer that turns workflows on once and connects the tududi tracker after `/api/health` |
| `apps/server/src/server.ts`                     | import `./busyboy/taskviewRoute.ts`, merge `BusyboyTaskView.layer` into `layerMakeRoutes`, and provide `BusyboyTaskView.serviceLayer` with the runtime                        |
| `apps/server/src/busyboy/taskviewRoute.ts`      | new file. GET `/ws/busyboy/taskview`. `serviceLayer` uses `wireTaskViewHandoff` instead of `stubLayers`                                                                       |
| `apps/server/src/busyboy/taskviewHandoff.ts`    | new file. Project `busyboy:manager` thread, develop-todo, and spec ask answers                                                                                                |
| `apps/server/src/serverRuntimeStartup.ts`       | after the cwd bootstrap thread is launched or found, tag it `busyboy:manager` and rename a "New thread"                                                                       |
| `apps/web/package.json`                         | dependency `@busyboy/taskview-ui`                                                                                                                                             |
| `apps/web/src/index.css`                        | `@source` so Tailwind keeps classes from `busyboy/packages/taskview-ui`                                                                                                       |
| `apps/web/src/routes/tasks.tsx`                 | `/tasks` renders `@busyboy/taskview-ui` with `createTaskViewClient`                                                                                                           |
| `apps/web/src/routeTree.gen.ts`                 | generated registration for `/tasks`                                                                                                                                           |

`apps/server/src/busyboy/taskviewRoute.ts` is new rather than an edit of an upstream file. It is listed because a T3 sync will not recreate it, and `server.ts` will not compile without it.

`pnpm-lock.yaml` changes because workspace packages were added (`@busyboy/tududi`, `@busyboy/taskview`, `@busyboy/taskview-handoff`). It is generated.

The sidecar layer is a no-op until `<baseDir>/busyboy/tududi.json` or `BUSYBOY_TUDUDI_DIR` names a tududi checkout. `baseDir` is the server's T3 home (`ServerConfig.baseDir`): `~/.t3`, or `<worktree>/.t3` when dev starts from a linked worktree. A normal T3 start does not spawn tududi.

The connect layer in the same file runs on every start. It turns workflows on once, recorded by `<baseDir>/busyboy/workflows-defaulted`, and leaves a later Settings change alone. After tududi answers `/api/health` it creates the local user if needed, stores the API token in `<baseDir>/busyboy/credentials.json` (mode 600), and connects the tracker. When `project` is a registered T3 project, that project is bound to scope `all`.
