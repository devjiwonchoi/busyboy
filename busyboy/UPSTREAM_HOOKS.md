# Upstream hooks

busyboy syncs T3 Code by squash 3-way merge (`t3code-base`, `scripts/sync-t3code.ts`).
Custom code lives under `busyboy/`. These are the only upstream files v1 changes.
Re-apply them if a sync conflicts.

| File                                                     | Change                                                                                                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm-workspace.yaml`                                    | workspace glob `busyboy/packages/*`                                                                                                                                           |
| `apps/server/package.json`                               | dependency `@busyboy/tududi`                                                                                                                                                  |
| `apps/server/src/issue/IssueTrackerRegistry.ts`          | `STANDALONE_TRACKERS` entry for `tududi`                                                                                                                                      |
| `apps/server/src/server.ts`                              | import `@busyboy/tududi/sidecar`, `Layer.provideMerge` it on `runServer`, and a second layer that turns workflows on once and connects the tududi tracker after `/api/health` |
| `apps/web/package.json`                                  | dependencies `@busyboy/shell`, `@busyboy/taskview`                                                                                                                            |
| `apps/web/src/routes/__root.tsx`                         | `BusyboyShellLayout` in place of `AppSidebarLayout`; home no longer opens the bootstrap thread                                                                                |
| `apps/web/src/routes/_chat.tsx`                          | shell routes render `<Outlet />` so the manager shell owns `/`, `/m`, `/tasks`, and `/settings`                                                                               |
| `apps/web/src/routes/_chat.index.tsx`                    | home no longer starts a draft thread                                                                                                                                          |
| `apps/web/src/components/HostedEmptyState.tsx`           | removed; the shell home replaced its only caller                                                                                                                              |
| `apps/web/src/components/InstallT3Commands.tsx`          | removed with `HostedEmptyState`                                                                                                                                               |
| `apps/web/src/routes/_chat.m.$projectId.tsx`             | manager route                                                                                                                                                                 |
| `apps/web/src/routes/_chat.m.$projectId.w.$threadId.tsx` | worker drill-in route                                                                                                                                                         |
| `apps/web/src/routes/_chat.tasks.tsx`                    | tasks layout outlet                                                                                                                                                           |
| `apps/web/src/routes/_chat.tasks.index.tsx`              | tasks placeholder until the task page replaces it                                                                                                                             |
| `apps/web/src/routes/_chat.tasks.$todoUid.tsx`           | task detail placeholder                                                                                                                                                       |
| `apps/web/src/busyboy/ShellLayout.tsx`                   | wires T3 projects, threads, workflows, and git status into `@busyboy/shell`                                                                                                   |

`pnpm-lock.yaml` changes because the workspace package was added. It is generated.

The sidecar layer is a no-op until `<baseDir>/busyboy/tududi.json` or `BUSYBOY_TUDUDI_DIR` names a tududi checkout. `baseDir` is the server's T3 home (`ServerConfig.baseDir`): `~/.t3`, or `<worktree>/.t3` when dev starts from a linked worktree. A normal T3 start does not spawn tududi.

The connect layer in the same file runs on every start. It turns workflows on once, recorded by `<baseDir>/busyboy/workflows-defaulted`, and leaves a later Settings change alone. After tududi answers `/api/health` it creates the local user if needed, stores the API token in `<baseDir>/busyboy/credentials.json` (mode 600), and connects the tracker. When `project` is a registered T3 project, that project is bound to scope `all`.
