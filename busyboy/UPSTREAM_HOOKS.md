# Upstream hooks

busyboy syncs T3 Code by squash 3-way merge (`t3code-base`, `scripts/sync-t3code.ts`).
Custom code lives under `busyboy/`. These are the only upstream files v1 changes.
Re-apply them if a sync conflicts.

| File                                                     | Change                                                                                                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm-workspace.yaml`                                    | workspace glob `busyboy/packages/*`                                                                                                                                           |
| `knip.jsonc`                                             | `busyboy/packages/*` keeps package entry exports, so task view packages are not flagged before the server imports them                                                        |
| `vite.config.ts`                                         | formatter ignores `busyboy/packages/taskview/src/contract.ts` so the shared contract stays byte-for-byte                                                                      |
| `apps/server/package.json`                               | dependencies `@busyboy/tududi`, `@busyboy/director`, `@busyboy/taskview`, and `@busyboy/taskview-handoff`                                                                     |
| `apps/server/src/issue/IssueTrackerRegistry.ts`          | `STANDALONE_TRACKERS` entry for `tududi`                                                                                                                                      |
| `apps/server/src/server.ts`                              | import `@busyboy/tududi/sidecar`, `Layer.provideMerge` it on `runServer`, and a second layer that turns workflows on once and connects the tududi tracker after `/api/health` |
| `apps/server/src/server.ts`                              | import `./busyboy/taskviewRoute.ts`, merge `BusyboyTaskView.layer` into `layerMakeRoutes`, and provide `BusyboyTaskView.serviceLayer` with the runtime                        |
| `apps/server/src/server.ts`                              | merge the director HTTP routes and ensure the `busyboy:director` thread after startup                                                                                         |
| `apps/server/src/busyboy/director.ts`                    | new file. Director thread and the project-start command                                                                                                                       |
| `apps/server/src/busyboy/directorRoute.ts`               | new file. `GET/POST /api/busyboy/director`                                                                                                                                    |
| `apps/server/src/busyboy/taskviewRoute.ts`               | new file. GET `/ws/busyboy/taskview`. `serviceLayer` uses `wireTaskViewHandoff` instead of `stubLayers`                                                                       |
| `apps/server/src/busyboy/taskviewHandoff.ts`             | new file. Project `busyboy:manager` thread, develop-todo, and spec ask answers                                                                                                |
| `apps/server/src/serverRuntimeStartup.ts`                | after the cwd bootstrap thread is launched or found, tag it `busyboy:manager` and rename a "New thread"                                                                       |
| `apps/web/package.json`                                  | dependencies `@busyboy/shell`, `@busyboy/taskview`, `@busyboy/taskview-ui`                                                                                                    |
| `apps/web/src/components/ChatMarkdown.tsx`               | optional `appearance` so the always-dark shell can request the dark code highlighter                                                                                          |
| `apps/web/src/busyboy/ShellLayout.tsx`                   | shell host, markdown replies, folder-only projects, and the director thread                                                                                                   |
| `apps/web/src/index.css`                                 | `@source` so Tailwind keeps classes from `busyboy/packages/taskview-ui`                                                                                                       |
| `apps/web/src/routes/__root.tsx`                         | `BusyboyShellLayout` in place of `AppSidebarLayout`; home no longer opens the bootstrap thread                                                                                |
| `apps/web/src/routes/_chat.tsx`                          | shell routes render `<Outlet />` so the manager shell owns `/`, `/m`, `/tasks`, and `/settings`                                                                               |
| `apps/web/src/routes/_chat.index.tsx`                    | home no longer starts a draft thread                                                                                                                                          |
| `apps/web/src/components/HostedEmptyState.tsx`           | removed; the shell home replaced its only caller                                                                                                                              |
| `apps/web/src/components/InstallT3Commands.tsx`          | removed with `HostedEmptyState`                                                                                                                                               |
| `apps/web/src/routes/_chat.m.$projectId.tsx`             | manager route                                                                                                                                                                 |
| `apps/web/src/routes/_chat.m.$projectId.w.$threadId.tsx` | worker drill-in route                                                                                                                                                         |
| `apps/web/src/routes/_chat.tasks.tsx`                    | tasks layout outlet                                                                                                                                                           |
| `apps/web/src/routes/_chat.tasks.index.tsx`              | `/tasks` renders the task list inside the shell                                                                                                                               |
| `apps/web/src/routes/_chat.tasks.$todoUid.tsx`           | task detail route inside the shell                                                                                                                                            |
| `apps/web/src/routeTree.gen.ts`                          | generated registration for the shell routes, including `/tasks`                                                                                                               |

`apps/server/src/busyboy/taskviewRoute.ts`, `apps/server/src/busyboy/taskviewHandoff.ts`, `apps/server/src/busyboy/director.ts`, `apps/server/src/busyboy/directorRoute.ts`, and `apps/web/src/busyboy/ShellLayout.tsx` are new rather than edits of upstream files. They are listed because a T3 sync will not recreate them.

`pnpm-lock.yaml` changes because workspace packages were added (`@busyboy/tududi`, `@busyboy/taskview`, `@busyboy/taskview-ui`, `@busyboy/taskview-handoff`, `@busyboy/shell`). It is generated.

The sidecar layer is a no-op until `<baseDir>/busyboy/tududi.json` or `BUSYBOY_TUDUDI_DIR` names a tududi checkout. `baseDir` is the server's T3 home (`ServerConfig.baseDir`): `~/.t3`, or `<worktree>/.t3` when dev starts from a linked worktree. A normal T3 start does not spawn tududi.

The connect layer in the same file runs on every start. It turns workflows on once, recorded by `<baseDir>/busyboy/workflows-defaulted`, and leaves a later Settings change alone. After tududi answers `/api/health` it creates the local user if needed, stores the API token in `<baseDir>/busyboy/credentials.json` (mode 600), and connects the tracker. When `project` is a registered T3 project, that project is bound to scope `all`.
