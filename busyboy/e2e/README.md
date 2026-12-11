# Busyboy end-to-end tests

`pnpm test:e2e:busyboy` starts an isolated dev server and drives the real UI with desktop bearer auth on. CI runs that command. A request to `/api/busyboy/*` without the bearer token fails the suite.

A Claude or Codex reply stays out of CI. The smoke test returns immediately unless you opt in. Sign in with that CLI first, then run only that test so Replay is turned off for the server:

```
BUSYBOY_E2E_REAL_PROVIDER=1 pnpm test:e2e:busyboy -- -g "real provider"
```

The canned Replay line "This turn is a replay." does not pass that test.
