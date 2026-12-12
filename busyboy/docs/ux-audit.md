# Busyboy and T3 UX

Each area names T3's flow, busyboy's flow, and the decision. Reuse means busyboy calls the existing T3 code. Align means the same behavior with busyboy's routes and Korean copy. Keep means the approved shell look, or T3 has no piece that fits inside a card.

## 1. Keyboard

T3 binds commands in `packages/shared/src/keybindings.ts` and dispatches them from `apps/web/src/shortcuts/dispatcher.ts`. `apps/web/src/shortcuts/chatRouteCommands.ts` handles `chat.new`. `apps/web/src/components/AppSidebarLayout.tsx` handles `sidebar.toggle`, `navigation.back`, and `navigation.forward`. The composer handles send and newline inside `apps/web/src/components/chat/ChatComposer.tsx`. Escape inside the command palette is `apps/web/src/shortcuts/commandPaletteCommands.ts`. The palette itself is `apps/web/src/components/CommandPalette.tsx`, opened with `commandPalette.toggle`.

Busyboy had its own Ctrl+N listener in `busyboy/packages/shell/src/ShellApp.tsx` and a search button that only called `dispatchCommandPalette`. The rail did not use `sidebar.toggle`.

Decision: reuse. On `/`, `/m`, and `/tasks`, `chat.new` and `chat.newLocal` open the new-project dialog, and `thread.next` / `thread.previous` move through the director and projects. The palette, Escape inside it, send, and newline stay on T3's composer and palette. `sidebar.toggle` still drives T3's sidebar, which this shell does not show, so it is not remapped onto the rail.

## 2. Navigation

T3 thread URLs are `/_chat/$environmentId/$threadId` (`apps/web/src/routes/_chat.$environmentId.$threadId.tsx`). A missing thread is replaced with `/` in `apps/web/src/components/ThreadRouteView.tsx`. Back and forward are `navigation.back` and `navigation.forward`.

Busyboy routes are `/` (home and `#director`), `/m/$projectId`, `/m/$projectId/w/$threadId`, `/tasks`, and `/tasks/$todoUid` (`apps/web/src/routes/_chat.m.$projectId.tsx`, `_chat.tasks.tsx`). `parseShellPath` in `busyboy/packages/shell/src/model.ts` reads them. The open project is remembered in `lastProjectId` and shown again on `/`.

Decision: align. A missing project or worker replaces the URL with home or the manager and toasts, the same as `ThreadRouteView`. History back and forward stay T3's commands. The director stays on `#director` because adding a route would fork the generated route tree for one hash the shell already reloads.

## 3. Loading and streaming

T3 shows composer banners from `apps/web/src/components/chat/useSystemComposerBanners.tsx`, streams through `ChatMarkdown`, and marks a thread working from `threadRuntimeIsActive` in `apps/web/src/busyboy/ShellLayout.tsx`. Skeletons live in sidebar lists, not in the composer.

Busyboy shows "매니저 준비 중" on the row and a card while the manager thread is created. Assistant text uses `ChatMarkdown` with `isStreaming`. The task list renders an empty list until `listReady`.

Decision: reuse the banners by passing `useSystemComposerBanners` into `ChatComposer`. Keep the preparing row and the empty card. A sidebar skeleton would replace the approved row. Handoff progress stays the needs-you and working copy in the task detail, which is the status the suite asserts.

## 4. Connection and provider health

T3's reconnect, offline, and server-update copy is the banner hook above. Provider setup is `apps/web/src/routes/_chat.settings.providers.tsx`. A provider that fails a turn becomes a command error, formatted by `thrownErrorMessage` in `packages/client-runtime/src/errors/translatable.ts`. Pairing is the `/pair` route, already required before `_chat` renders (`apps/web/src/routes/_chat.tsx`).

Busyboy previously passed `bannerItems={[]}` and `onOpenProviderSetup` did nothing. Claude exit 127 is that provider binary missing. The composer already receives `providerStatuses` from `resolveProvidersForCwd`, so a missing provider disables send the way T3 does.

Decision: reuse. Banners render in the shell composer. Provider setup opens `/settings/providers`. Turn failures toast `thrownErrorMessage`. Pairing stays T3's screen. There is no separate busyboy provider page.

## 5. Destructive actions

T3 archives a thread and offers undo from `apps/web/src/hooks/showThreadUndoNotice.ts`. The toast action slot is `additionalActions` on `apps/web/src/components/ui/toast.tsx`. Project delete is a settings flow, not a one-click row.

Busyboy archives and pins with `updateProject`. There is no remove-project or cancel-handoff command in the shell.

Decision: align archive with the toast undo slot. The undo calls the same `updateProject` with `archived: false`. Pin still toasts. Keep the absence of delete and cancel-handoff: T3's project delete is a different settings surface, and the handoff API has confirm and request-changes, not a cancel.

## 6. Composer

`ChatComposer` owns attachments, slash commands, the model picker, plan mode, and per-thread drafts (`apps/web/src/composerDraftStore.ts`). `ShellComposer` mounts it with `omitControls`, `composerDraftTarget` set to the thread, and pending approvals from `usePendingThreadRequests`.

Decision: keep `omitControls`. The model and effort chrome is the Showcase row the shell was asked to hide. Drafts, send, newline, approvals, and attachments stay the T3 composer. The Korean placeholder passed into the shell is unused because the composer uses T3's own placeholder.

## 7. Session list

T3's sidebar (`apps/web/src/components/Sidebar.tsx`) groups threads, shows working state, relative time, and a context menu.

Busyboy's list is `buildManagerRows` in `busyboy/packages/shell/src/model.ts`. A row shows the snippet, a failed or pending manager, a needs-you dot, and `formatActivityTime`. Pin and archive are buttons in the info panel.

Decision: keep the row. A T3 context menu on the rail would add a control outside the card. `thread.next` and `thread.previous` now move through this list. Working and needs-you stay the dot and the snippet, which are the shell's badges.

## 8. Settings

T3 settings are the `/settings/*` routes, including keybindings and providers. Busyboy's gear navigates to `/settings`, and the route layout leaves that page to T3 (`apps/web/src/routes/_chat.tsx`). Shell prefs (`patchPrefs`: panel, avatar, last project, lift-needs-you) are local UI state in `localStorage`, not server settings. Routine toggles call `serverEnvironment.setScheduledTaskEnabled` and `useUpdateEnvironmentSettings`.

Decision: reuse the settings pages. Keep shell prefs. They are layout, not account settings, and T3 has no field for them.

## 9. Error text

T3 formats command failures with `thrownErrorMessage` (`packages/client-runtime/src/errors/translatable.ts`) after `squashAtomCommandFailure`.

Busyboy used `error.message` in `failureText`. Product sentences live in `shellCopy` (`busyboy/packages/shell/src/model.ts`).

Decision: reuse `thrownErrorMessage` for command failures. Keep `shellCopy` for the shell's own sentences. Those strings are the product voice, not a second error formatter.

## 10. Focus and accessibility

T3 dialogs use `apps/web/src/components/ui/dialog.tsx`, which restores focus when a trigger opened them. The composer textbox is named `Message ${title}`. Toasts render in a region named Notifications (`toast.tsx`).

The new-project dialog is controlled, so it has no trigger to restore. Busyboy focuses the shell textbox when that dialog closes. Rail tiles and the search button keep their aria-labels. The suite looks up the Notifications region.

Decision: align the dialog close. Reuse the dialog, the textbox name, and the toast region.

## 11. Copy

T3 UI copy is English, translated through `gt-react` (`apps/web/src/i18n`). Busyboy chrome is Korean: director, manager, todos, empty cards. The composer placeholder and provider banners are T3's English (or the active catalog).

Decision: keep both. Translating the shell into the catalog would rewrite the approved voice. T3 components keep their own copy so busyboy does not fork the strings.

## 12. Phone and tablet

T3's breakpoints live in `apps/web/src/hooks/useMediaQuery.ts` (`md` is 768, `lg` is 1024). The sidebar treats a phone as `max-width: 767px` (`SIDEBAR_MOBILE_QUERY` in `apps/web/src/components/ui/sidebar.tsx`) and replaces the docked sidebar with a sheet (`Sheet` in `apps/web/src/components/ui/sheet.tsx`). Chat and the sidebar read that same flag. Tablet widths keep a docked, narrower sidebar. There is no separate phone app in the web client.

Busyboy had one rule, `@media (max-width: 1080px)`, which squeezed the session list to 76px and left the chat, info panel, and task detail fighting for the rest. A 390px browser could not open sessions without covering the composer.

Decision: reuse. `ShellLayout` reads `useMediaQuery("max-md")`, the same 767px query. On a phone the session list and the info panel open in T3's sheet, at the same width the mobile sidebar uses (`calc(100vw - var(--spacing) * 3)` in `sidebar.tsx`). A 세션 button in the chat header opens the list. Between 768px and 1023px the session list stays docked and icon-sized, which is T3's `lg` band, not the old 1080px cut. Task lists sit in one horizontal strip under `max-md`, and the task detail covers the screen. The rail, cards, and dark tokens stay.

A phone browser reaches a dev server only when the server is shared. `vp run dev` binds loopback, so a phone on the LAN cannot open it. `vp run dev --share` publishes the web port on Tailscale and prints a pairing URL (`scripts/dev-runner.ts`, `docs/operations/00_development.md`). `--host` with a wildcard serves the LAN. Dev stays single-origin: Vite proxies `/api` and `/ws`, and `VITE_HTTP_URL` must stay unset. `dev:desktop` is pinned to loopback and does not share. Once a phone is paired, busyboy's routes are the same SPA paths (`/`, `/m/$projectId`, `/tasks`). A real phone uses the pairing cookie. The desktop bearer is what the Electron bridge and this suite send. No new remote-access feature was added.
