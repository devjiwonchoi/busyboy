# Busyboy end-to-end tests

`pnpm test:e2e:busyboy` starts an isolated dev server and drives the real UI. CI runs that command. The desktop project uses 1440×900 and signs in with the desktop bearer. The mobile project uses an iPhone 14 viewport in Chromium and runs `mobile.spec.ts`. The suite opens T3's chat shell, checks assistant reply bubbles, switches to `/tasks`, creates a task, and opens the manager thread. One mobile test pairs from the server's pairing URL. A request to `/api/busyboy/*` without the bearer token fails the suite. Recorded permission prompts are answered with the Approve button in the composer. The only workflow shortcut is `e2eSpec` in the isolated tududi config. `e2eSpecStandIn` then supplies a canned task spec, and after confirm it waits 20 seconds so this suite can see the needs-you state clear. That helper does nothing unless the flag is set. See `busyboy/docs/e2e-spec.md`.

A Claude or Codex reply stays out of CI. That file is not collected unless you opt in. Sign in with that CLI first, then run only that test so Replay is turned off for the server:

```
BUSYBOY_E2E_REAL_PROVIDER=1 pnpm test:e2e:busyboy -- -g "real provider"
```

The canned Replay line "This turn is a replay." does not pass that test. An empty thread does not pass it either.
