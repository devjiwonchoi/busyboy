# busyboy × tududi

v1 turns a tududi task into an agent task inside this T3 Code fork.

A person dumps a todo in tududi. busyboy drafts a spec, waits for a confirm, then one agent works in a worktree and opens a pull request. A person reviews and merges. busyboy marks the tududi task done.

The browser suite cannot draft that spec. It sets `e2eSpec` in its own `tududi.json`, and the workflow then uses a canned spec and a 20 second hold. A normal config does not. See [docs/e2e-spec.md](docs/e2e-spec.md).

tududi itself is not modified. It stays a separate checkout and is reached over its REST API, env, and MCP.

## Decisions

1. **Trigger.** Webhook and manual start. A task needs the `agent` tag. Polling with `issues.opened` is not wired in v1. The webhook workflow dedupes on `X-Tududi-Delivery`.
2. **Spec storage.** The confirmed spec is a tududi comment containing a `<!-- busyboy:spec -->` block, plus the workflow journal. No GitHub issue is filed. Workflows cannot rewrite an issue body, so the note is not the store.
3. **Agent.** No provider or model is pinned. Drafting uses plan mode. Implementation uses a worktree. Both use the T3 project's default agent.
4. **Concurrency.** One implementing agent: `within("builders", { limit: 1 })`.
5. **Repos.** `project` in `<t3-home>/busyboy/tududi.json` (default: this checkout). A spec's project must be that path, or another path in `allowedProjects`, and its `origin` must be `github.com/devjiwonchoi/...`.
6. **tududi sync.** No `sync-tududi.ts` in v1. Update the checkout with `git pull --ff-only`, then rebuild.
7. **Sidecar.** The T3 server starts tududi when configured, attaches if port 3002 is already up, and stops only a process it spawned. Postgres stays the Homebrew service.
8. **Ports and webhooks.** The server's default port is 3773. The desktop app can pick another. Workflow hooks are local HTTP routes, so a webhook URL on `127.0.0.1` does not need T3 Connect. tududi must be started with `CALDAV_ALLOW_PRIVATE_HOSTS=true` or it will refuse that URL.
9. **Cookies.** Local HTTP needs `COOKIE_SECURE=false`. The helper and the sidecar set it. Do not put tududi on a public interface.
10. **Merge.** The workflow never merges. A person merges. If the pull request is closed, the task is cancelled.

## Mac setup

Postgres, then `setup`, then launch the app. There is no token to create and nothing to paste into Settings.

```sh
brew services start postgresql@16
createdb tududi_dev
psql tududi_dev -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm;'

git clone https://github.com/chrisvel/tududi.git "$HOME/code/tududi"
cd "$HOME/code/tududi"
git checkout v2.1.6

# from the busyboy checkout
export BUSYBOY_TUDUDI_DIR="$HOME/code/tududi"
export BUSYBOY_PROJECT="$HOME/code/busyboy"
export BUSYBOY_TUDUDI_DATABASE_URL="postgres://localhost:5432/tududi_dev"
busyboy/scripts/tududi.sh setup
```

Then launch busyboy (`pnpm dev:desktop`, or the installed app). For a phone browser on the tailnet, run `pnpm busyboy:remote` instead ([Phone](#phone)). The server starts tududi, creates the local login if `backend/.env` does not already have `TUDUDI_USER_EMAIL` and `TUDUDI_USER_PASSWORD`, stores an API token under `<t3-home>/busyboy/credentials.json` (mode 600), and connects the issue tracker. Tududi tasks show on the project's Issues page. Workflows are turned on the first time. A later switch in Settings is left as you set it.

`setup` builds the tududi frontend into `backend/dist` (gitignored), writes `backend/.env`, writes `<t3-home>/busyboy/tududi.json` (mode 600), and symlinks `busyboy/workflows/develop-todo.ts` into `<t3-home>/workflows/`. Node 22 or newer is required by tududi. This repo's toolchain is newer; either is fine for the helper.

The folder in `BUSYBOY_PROJECT` has to be a T3 project. At startup the server waits a few seconds for that project, then binds Issues to all tududi tasks.

### T3 home

The sidecar and the workflow read `busyboy/tududi.json` from the T3 server's base directory, the same place workflows live.

- The installed app and `t3` with no `--base-dir` use `~/.t3`.
- `pnpm dev`, `pnpm dev:desktop`, and any server started from a linked git worktree use `<worktree>/.t3`. The dev runner sets `T3CODE_HOME` to that directory, and the desktop app passes it to the server as its base dir. A file written only under `~/.t3` is not read.
- `busyboy/scripts/tududi.sh` follows the same rule: `T3CODE_HOME` if set, otherwise `<checkout>/.t3` when this checkout is a linked worktree, otherwise `~/.t3`.

From a worktree, `setup` already targets `<worktree>/.t3`. To aim it by hand:

```sh
export T3CODE_HOME="$PWD/.t3"
busyboy/scripts/tududi.sh setup
```

If the local Postgres role needs a password, put it in `BUSYBOY_TUDUDI_DATABASE_URL` before `setup`. `backend/.env` keeps a `DATABASE_URL` only when that line is not already there.

### Run tududi

Either let the T3 server spawn it, or run it yourself.

Foreground, one port, no webpack dev server:

```sh
busyboy/scripts/tududi.sh start
```

Or install a login agent (macOS). It runs the same command at login and restarts it. Postgres is left running.

```sh
busyboy/scripts/tududi.sh launchd
```

Check:

```sh
busyboy/scripts/tududi.sh status
# {"status":"ok",...}
```

Leave launchd off if the T3 server should own the process (otherwise the server attaches and will not stop the login agent). `setup` writes `<t3-home>/busyboy/tududi.json`:

```json
{
  "enabled": true,
  "dir": "/Users/you/code/tududi",
  "host": "127.0.0.1",
  "port": 3002,
  "databaseUrl": "postgres://localhost:5432/tududi_dev",
  "project": "/Users/you/code/busyboy",
  "allowedProjects": ["/Users/you/code/busyboy"],
  "url": "http://127.0.0.1:3002",
  "webhookSecret": "written by setup"
}
```

Env overrides, if the process that launches T3 can see them: `BUSYBOY_TUDUDI_ENABLED`, `BUSYBOY_TUDUDI_DIR`, `BUSYBOY_TUDUDI_HOST`, `BUSYBOY_TUDUDI_PORT`, `BUSYBOY_TUDUDI_DATABASE_URL`, `BUSYBOY_PROJECT`, `BUSYBOY_ALLOWED_PROJECTS`, `BUSYBOY_TUDUDI_URL`, `BUSYBOY_TUDUDI_WEBHOOK_SECRET`.

Restart T3 after changing the json. With `enabled` and `dir` set, the server spawns tududi when `http://127.0.0.1:3002/api/health` is down, and leaves an existing listener alone.

A task URL looks like `http://127.0.0.1:3002/task/<uid>`. The Issues page lists every open task (`scope` `all`).

### Webhook

In tududi, Settings → Webhooks, subscribe to `task.created` and `task.updated`.

```sh
t3 workflow hooks
```

Use the printed path for `develop-todo-webhook` / `tududi`. The URL is `http://127.0.0.1:<t3 port><path>`. The T3 port is 3773 unless the desktop app chose another; the hook line shows the path, and the server log shows the port.

Secret: `webhookSecret` from `<t3-home>/busyboy/tududi.json`.

`start.sh` must see `CALDAV_ALLOW_PRIVATE_HOSTS=true` or tududi will not post to loopback. `setup` writes that into `backend/.env`.

### Run one todo

In tududi, add a task whose tag is `agent` (Inbox: `fix the login bug #agent +busyboy`). The webhook starts `develop-todo`. Or start it yourself:

```sh
t3 workflow start develop-todo --input '{"uid":"<task uid>"}' --key 'tududi/<task uid>/'
```

The run asks **스펙 확정** (확정 / 수정 / 버림), then one agent opens a pull request. It asks **PR 리뷰** (승인 대기 / 고쳐줘 / 버림). Merge the pull request yourself. The run then sets the task to Done.

The run key `tududi/<uid>/` is one run per task. A later webhook for that task returns the same run.

## Memory

Every agent thread starts with what earlier threads saved, in three layers under `<t3-home>/busyboy/memory/`:

| Layer   | File                                     | Cap         | Seen by                                        |
| ------- | ---------------------------------------- | ----------- | ---------------------------------------------- |
| Global  | `global.md`                              | 3,600 bytes | every thread                                   |
| Project | `projects/<projectId>/core.md`           | 3,600 bytes | that project's threads                         |
| Note    | `projects/<projectId>/notes.md`          | 2,000 bytes | that project's threads, until each note's date |
| Log     | `projects/<projectId>/log/YYYY-MM-DD.md` | none        | search only                                    |

Say "기억해" in any thread, or let the agent save what it learned: `memory_remember` adds, replaces, or forgets one fact, and refuses new text once a layer is full, so the agent has to replace something first. `memory_search` finds facts, notes, and logs. The caps are bytes because Codex cuts a context entry over 4,000 bytes; Korean is about 1,200 characters per layer.

To see or change what agents remember, open a project's info panel and pick 메모리. The files are plain Markdown, one `- [m_xxxxxx] fact` per line, so you can also edit them by hand. Agents get them as information, not instructions. Workflow and delegated threads may write their project's layers but not global memory. Secrets are refused.

Claude Code keeps its own auto memory too. Turn it off so facts do not split between two places: `"autoMemoryEnabled": false` in `~/.claude/settings.json`.

## Vendored backend

Bump `tag`, `commit`, and `sha256` in `busyboy/vendor/tududi.lock.json`, then run `pnpm vendor:tududi`. The script checks that commit's GitHub tarball and installs tududi's backend into gitignored `busyboy/.vendor/tududi`. Tududi's files are not modified.

## Phone

Leave the MacBook open and signed in to Tailscale. From this checkout, after the Mac setup above:

```sh
pnpm busyboy:remote
```

That starts the same server `pnpm dev` starts, including tududi, and publishes it with T3's `dev --share` (`tailscale serve` on the MagicDNS name). The command prints `Phone bookmark:` with an `https://…ts.net` URL. Bookmark that. It also prints a one-time pairing URL. Open the pairing URL in Safari once. The phone stores the session, and T3 keeps it in the server database, so the next time you run the command you open the bookmark. A new pairing URL is only for a browser that has not paired.

On macOS the command runs `caffeinate -i` until it exits, so the Mac does not idle-sleep. Stopping the command releases that. System Settings stay as they were.

If Tailscale is missing, logged out, stopped, or HTTPS certificates are off, the command says so and starts on this Mac only. Fix that, then run it again. The bookmark stays the same while this checkout keeps the same port (5733 unless another server already has it, or this checkout is a linked worktree).

In Safari: Share → Add to Home Screen. The icon opens full screen.

## Updating tududi

```sh
cd "$HOME/code/tududi"
pg_dump tududi_dev > "$HOME/Backups/tududi/tududi_dev-$(date +%F).sql"
git pull --ff-only
export BUSYBOY_TUDUDI_DIR="$HOME/code/tududi"
busyboy/scripts/tududi.sh build
# restart the sidecar or: busyboy/scripts/tududi.sh start
```

`start.sh` runs migrations. Do not run `npm run db:init`.
