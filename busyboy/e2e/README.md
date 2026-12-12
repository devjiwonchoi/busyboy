# Busyboy end-to-end tests

`pnpm test:e2e:busyboy` starts an isolated dev server and drives the real UI with desktop bearer auth on. CI runs that command. The desktop project uses 1440×900. The mobile project uses an iPhone 14 viewport in Chromium and runs `mobile.spec.ts`. A request to `/api/busyboy/*` without the bearer token fails the suite. Recorded permission prompts are answered with the Approve button in the composer. The only workflow shortcut is `e2eSpec` in the isolated tududi config, which supplies a canned task spec so the handoff does not call a provider CLI.

A Claude or Codex reply stays out of CI. That file is not collected unless you opt in. Sign in with that CLI first, then run only that test so Replay is turned off for the server:

```
BUSYBOY_E2E_REAL_PROVIDER=1 pnpm test:e2e:busyboy -- -g "real provider"
```

The canned Replay line "This turn is a replay." does not pass that test. An empty thread does not pass it either.
