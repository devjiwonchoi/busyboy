# Browser-suite spec stand-in

`develop-todo` asks an agent to draft a spec, then waits for a person to confirm it. The Playwright suite has no model that can call `t3_submit_output`, so the isolated server writes `e2eSpec: true` in `<t3-home>/busyboy/tududi.json`.

`e2eSpecStandIn` in `busyboy/workflows/develop-todo.ts` is the only place that reads that flag. When it is true, the workflow uses a canned spec and, after the confirm step, runs the `e2e-hold` step: a 20 second sleep so the suite can see the needs-you state clear. The canned spec and the sleep are created only inside that helper, and only when the flag is set.

A normal `tududi.json` without `e2eSpec` takes the real agent path. It does not sleep.
