// Develop one tududi task: draft a spec, ask a person to confirm, implement in a
// worktree, ask for review, and mark the task done only after a person merges.
// Installed by busyboy/scripts/tududi.sh into <t3-home>/workflows. Do not import effect.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const {
  workflow,
  step,
  agent,
  ask,
  stop,
  skip,
  title,
  subject,
  within,
  pullRequests,
  issues,
  store,
  start,
  webhook,
  WebhookRequest,
  IssueDetail,
} = T3;

const TaskInput = Schema.Struct({ uid: Schema.String });

const TaskSpec = Schema.Struct({
  title: Schema.String,
  goal: Schema.String,
  project: Schema.String,
  baseRef: Schema.String,
  acceptance: Schema.Array(Schema.String),
  outOfScope: Schema.Array(Schema.String),
  risks: Schema.Array(Schema.String),
  size: Schema.Literals(["S", "M", "L"]),
  questions: Schema.Array(Schema.String),
});

const ImplResult = Schema.Struct({
  prUrl: Schema.String,
  summary: Schema.String,
});

const BusyboyConfig = Schema.Struct({
  project: Schema.String,
  allowedProjects: Schema.Array(Schema.String),
  baseUrl: Schema.String,
  webhookSecret: Schema.String,
});

const TaskLink = Schema.Struct({
  tududiUid: Schema.String,
  phase: Schema.Literals(["draft", "ready", "in_progress", "review", "done", "canceled"]),
  prUrl: Schema.NullOr(Schema.String),
  updatedAt: Schema.String,
});

const Checked = Schema.Struct({
  action: Schema.Literals(["go", "stop", "skip"]),
  reason: Schema.String,
  uid: Schema.String,
});

const SPEC_BEGIN = "<!-- busyboy:spec -->";
const SPEC_END = "<!-- /busyboy:spec -->";
const SKEW_SECONDS = 5 * 60;

const choiceOf = (answer) => (Option.isNone(answer) ? "" : answer.value.choice);
const reasonOf = (answer) => (Option.isNone(answer) ? "" : (answer.value.reason ?? ""));

const hasAgent = (issue) =>
  issue.labels.some((label) => label.name.trim().toLowerCase() === "agent");

const isTerminal = (issue) =>
  issue.state.name === "Done" ||
  issue.state.name === "Cancelled" ||
  issue.state.name === "Archived";

function header(headers, name) {
  const value = headers?.[name];
  return typeof value === "string" ? value : "";
}

function isLinkedWorktreeGitFile(contents) {
  const gitdir = String(contents)
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line.startsWith("gitdir:"))
    ?.slice("gitdir:".length)
    .trim();
  if (!gitdir) return false;
  const segments = gitdir
    .replaceAll("\\", "/")
    .split("/")
    .filter((segment) => segment.length > 0);
  return segments.length >= 3 && segments.at(-2) === "worktrees";
}

function linkedWorktreeRoot(start) {
  let directory = NodePath.resolve(start);
  for (;;) {
    const gitPath = NodePath.join(directory, ".git");
    let contents;
    try {
      if (!NodeFS.statSync(gitPath).isFile()) return undefined;
      contents = NodeFS.readFileSync(gitPath, "utf8");
    } catch {
      contents = undefined;
    }
    if (contents !== undefined) return isLinkedWorktreeGitFile(contents) ? directory : undefined;
    const parent = NodePath.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
}

function t3Home() {
  const fromEnv = process.env.T3CODE_HOME?.trim();
  if (fromEnv) return fromEnv;
  const worktree = linkedWorktreeRoot(process.cwd());
  if (worktree) return NodePath.join(worktree, ".t3");
  return NodePath.join(NodeOS.homedir(), ".t3");
}

function loadConfig() {
  const home = t3Home();
  const path = NodePath.join(home, "busyboy", "tududi.json");
  let file = {};
  try {
    file = JSON.parse(NodeFS.readFileSync(path, "utf8"));
  } catch (error) {
    if (error && error.code !== "ENOENT") throw error;
  }
  const project = process.env.BUSYBOY_PROJECT?.trim() || String(file.project ?? "").trim();
  const fromEnv = process.env.BUSYBOY_ALLOWED_PROJECTS?.split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const allowedProjects =
    fromEnv && fromEnv.length > 0
      ? fromEnv
      : Array.isArray(file.allowedProjects) && file.allowedProjects.length > 0
        ? file.allowedProjects.map((item) => String(item).trim()).filter((item) => item.length > 0)
        : project.length > 0
          ? [project]
          : [];
  const baseUrl = (
    process.env.BUSYBOY_TUDUDI_URL?.trim() ||
    String(file.url ?? "").trim() ||
    "http://127.0.0.1:3002"
  ).replace(/\/+$/u, "");
  const webhookSecret =
    process.env.BUSYBOY_TUDUDI_WEBHOOK_SECRET?.trim() || String(file.webhookSecret ?? "").trim();
  return { project, allowedProjects, baseUrl, webhookSecret };
}

// Browser-suite stand-in. A canned spec and the 20s hold exist only when
// `<t3-home>/busyboy/tududi.json` sets `e2eSpec`. Any other run gets null and
// never sleeps. See busyboy/docs/e2e-spec.md.
function e2eSpecStandIn(snap, config) {
  let enabled = false;
  try {
    const file = JSON.parse(
      NodeFS.readFileSync(NodePath.join(t3Home(), "busyboy", "tududi.json"), "utf8"),
    );
    enabled = file.e2eSpec === true;
  } catch {
    enabled = false;
  }
  if (!enabled) return null;
  return {
    spec: {
      value: {
        title: snap.title,
        goal: "Ship the todo.",
        project: config.project,
        baseRef: "origin/main",
        acceptance: ["The change lands in the project."],
        outOfScope: [],
        risks: [],
        size: "S",
        questions: [],
      },
      thread: { threadId: "busyboy-e2e" },
    },
    hold: Effect.sleep("20 seconds"),
  };
}

function taskUrl(config, uid) {
  return `${config.baseUrl}/task/${encodeURIComponent(uid)}`;
}

function renderSpec(spec) {
  const lines = (items) =>
    items.length === 0 ? "- (none)" : items.map((item) => `- ${item}`).join("\n");
  return [
    SPEC_BEGIN,
    `## ${spec.title}`,
    "",
    spec.goal,
    "",
    `Project: \`${spec.project}\``,
    `Base: \`${spec.baseRef}\``,
    `Size: ${spec.size}`,
    "",
    "### Acceptance",
    lines(spec.acceptance),
    "",
    "### Out of scope",
    lines(spec.outOfScope),
    "",
    "### Risks",
    lines(spec.risks),
    "",
    "### Questions",
    lines(spec.questions),
    SPEC_END,
  ].join("\n");
}

function renderBrief(spec, url) {
  const lines = (title, items) =>
    `${title}:\n${items.length === 0 ? "- (none)" : items.map((item) => `- ${item}`).join("\n")}`;
  return [
    "Implement this confirmed task in a worktree and open a pull request.",
    "Do not merge. A person merges.",
    "Stay inside the acceptance criteria.",
    "",
    `Todo: ${url}`,
    `Title: ${spec.title}`,
    `Goal: ${spec.goal}`,
    `Base: ${spec.baseRef}`,
    lines("Acceptance", spec.acceptance),
    lines("Out of scope", spec.outOfScope),
    lines("Risks", spec.risks),
    "",
    "Return the pull request URL and a short summary.",
  ].join("\n");
}

function repoAllowed(project, allowed) {
  const path = project.trim();
  if (!allowed.includes(path)) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    NodeChildProcess.execFile(
      "git",
      ["-C", path, "remote", "get-url", "origin"],
      { timeout: 15_000 },
      (error, stdout) => {
        if (error) reject(error);
        else resolve(/github\.com[:/]devjiwonchoi\//iu.test(String(stdout)));
      },
    );
  });
}

// tududi signs `sha256=` HMAC-SHA256(secret, `${timestamp}.${rawBody}`).
function verifyWebhook(request, secret) {
  if (secret.length === 0) {
    return { action: "stop", reason: "BUSYBOY_TUDUDI_WEBHOOK_SECRET is not set", uid: "" };
  }
  const timestamp = header(request.headers, "x-tududi-timestamp");
  const signature = header(request.headers, "x-tududi-signature");
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > SKEW_SECONDS) {
    return { action: "stop", reason: "tududi webhook timestamp is missing or stale", uid: "" };
  }
  const expected = `sha256=${NodeCrypto.createHmac("sha256", secret)
    .update(`${timestamp}.${request.body ?? ""}`)
    .digest("hex")}`;
  const left = Buffer.from(expected);
  const right = Buffer.from(signature);
  if (left.length !== right.length || !NodeCrypto.timingSafeEqual(left, right)) {
    return { action: "stop", reason: "tududi webhook signature does not match", uid: "" };
  }
  let payload;
  try {
    payload = JSON.parse(request.body ?? "");
  } catch {
    return { action: "stop", reason: "tududi webhook body is not JSON", uid: "" };
  }
  const event = header(request.headers, "x-tududi-event") || String(payload.event ?? "");
  if (event !== "task.created" && event !== "task.updated") {
    return { action: "skip", reason: event || "ignored event", uid: "" };
  }
  const uid = String(payload?.data?.task?.uid ?? "").trim();
  if (uid.length === 0)
    return { action: "stop", reason: "tududi webhook has no task uid", uid: "" };
  return { action: "go", reason: "", uid };
}

function remember(uid, phase, prUrl) {
  return Effect.gen(function* () {
    const link = store.entry(`task/${uid}`, TaskLink);
    yield* link.set({
      tududiUid: uid,
      phase,
      prUrl,
      updatedAt: new Date().toISOString(),
    });
  });
}

const developTodo = workflow(
  "develop-todo",
  {
    version: 1,
    payload: TaskInput,
    asks: { spec: "스펙 확정", review: "PR 리뷰" },
  },
  Effect.fn(function* (todo) {
    const config = yield* step("config", { returns: BusyboyConfig }, Effect.sync(loadConfig));
    if (config.project.length === 0) {
      return yield* stop("Set project in <t3-home>/busyboy/tududi.json or BUSYBOY_PROJECT.");
    }
    const url = taskUrl(config, todo.uid);
    const addr = { project: config.project, url };
    yield* title(todo.uid);
    yield* subject(url);
    const snap = yield* step("read", { returns: IssueDetail }, issues.read(addr));
    yield* title(snap.title);
    if (!hasAgent(snap)) return yield* skip("agent 태그가 없습니다");
    if (isTerminal(snap)) return yield* stop(`tududi 상태가 ${snap.state.name}입니다`);

    yield* within(
      "builders",
      { limit: 1 },
      Effect.gen(function* () {
        yield* step("mark-planned", { returns: Schema.Void }, issues.setState(addr, "Planned"));
        yield* step(
          "comment-drafting",
          { returns: Schema.Void },
          issues.comment(addr, "스펙 초안을 작성하는 중"),
        );
        yield* step("store-draft", { returns: Schema.Void }, remember(todo.uid, "draft", null));

        const standIn = e2eSpecStandIn(snap, config);
        let spec =
          standIn === null
            ? yield* agent("draft-spec", {
                project: config.project,
                interactionMode: "plan",
                issue: addr,
                brief: [
                  "Write a coding-agent task spec for this tududi todo. Do not change any file.",
                  `Todo: ${url}`,
                  `Title: ${snap.title}`,
                  "Body:",
                  snap.body,
                  "",
                  `project must be an absolute path. Prefer ${config.project} when this todo is about that repo.`,
                  "baseRef is usually origin/main.",
                  "size L means the work should be split; still return one spec.",
                ].join("\n"),
                returns: TaskSpec,
                timeout: "30 minutes",
              })
            : standIn.spec;
        let answer = yield* ask("confirm", {
          kind: "spec",
          title: `스펙 확정? ${spec.value.title}${spec.value.size === "L" ? " (큼, 쪼개기를 권합니다)" : ""}`,
          choices: ["확정", "수정", "버림"],
          data: spec.value,
          timeout: "2 days",
        });
        if (choiceOf(answer) === "수정") {
          const revision = reasonOf(answer);
          spec =
            standIn === null
              ? yield* agent("draft-spec-2", {
                  thread: spec.thread,
                  brief: `Revise the spec. Do not change any file.\n${revision || "The person asked for changes."}`,
                  returns: TaskSpec,
                  timeout: "30 minutes",
                })
              : {
                  ...standIn.spec,
                  value: {
                    ...standIn.spec.value,
                    goal: revision.length > 0 ? revision : standIn.spec.value.goal,
                  },
                };
          answer = yield* ask("confirm-2", {
            kind: "spec",
            title: `스펙 확정? ${spec.value.title}`,
            choices: ["확정", "버림"],
            data: spec.value,
            timeout: "2 days",
          });
        }
        if (choiceOf(answer) !== "확정") {
          yield* step(
            "mark-cancelled",
            { returns: Schema.Void },
            issues.setState(addr, "Cancelled"),
          );
          yield* step(
            "comment-cancelled",
            { returns: Schema.Void },
            issues.comment(addr, "스펙을 확정하지 않아 취소했습니다."),
          );
          yield* step(
            "store-cancelled",
            { returns: Schema.Void },
            remember(todo.uid, "canceled", null),
          );
          return yield* stop("스펙 미확정");
        }

        yield* step(
          "comment-spec",
          { returns: Schema.Void },
          issues.comment(addr, `확정된 스펙입니다.\n\n${renderSpec(spec.value)}`),
        );
        yield* step("store-ready", { returns: Schema.Void }, remember(todo.uid, "ready", null));
        if (standIn !== null) {
          yield* step("e2e-hold", { returns: Schema.Void }, standIn.hold);
          return yield* stop("e2e confirmed the spec");
        }

        const allowed = yield* step(
          "allow-repo",
          { returns: Schema.Boolean },
          Effect.tryPromise(() => repoAllowed(spec.value.project, config.allowedProjects)),
        );
        if (!allowed) return yield* stop("레포 허용 안 됨");

        const beforeWork = yield* step(
          "read-before-work",
          { returns: IssueDetail },
          issues.read(addr),
        );
        if (isTerminal(beforeWork)) {
          return yield* stop(`사람이 tududi 상태를 ${beforeWork.state.name}로 바꿨습니다`);
        }
        yield* step(
          "mark-progress",
          { returns: Schema.Void },
          issues.setState(addr, "In progress"),
        );
        yield* step(
          "comment-started",
          { returns: Schema.Void },
          issues.comment(addr, "작업을 시작합니다."),
        );
        yield* step(
          "store-progress",
          { returns: Schema.Void },
          remember(todo.uid, "in_progress", null),
        );

        const impl = yield* agent("implement", {
          project: spec.value.project,
          issue: addr,
          workspace: { type: "worktree", baseRef: spec.value.baseRef, startFromOrigin: true },
          brief: renderBrief(spec.value, url),
          returns: ImplResult,
          timeout: "2 hours",
          quiet: "45 minutes",
        });
        let prUrl = impl.value.prUrl;
        let thread = impl.thread;
        yield* step(
          "comment-pr",
          { returns: Schema.Void },
          issues.comment(addr, `리뷰 요청: ${prUrl}\n\n${impl.value.summary}`),
        );
        yield* step("mark-waiting", { returns: Schema.Void }, issues.setState(addr, "Waiting"));
        yield* step("store-review", { returns: Schema.Void }, remember(todo.uid, "review", prUrl));

        yield* pullRequests.wait(
          "checks",
          { project: spec.value.project, url: prUrl },
          { until: "checks", timeout: "2 hours" },
        );

        let review = yield* ask("review", {
          kind: "review",
          title: `PR 리뷰: ${prUrl}`,
          choices: ["승인 대기", "고쳐줘", "버림"],
          data: { prUrl, summary: impl.value.summary },
          timeout: "7 days",
        });
        if (choiceOf(review) === "고쳐줘") {
          const revised = yield* agent("revise-1", {
            thread,
            brief: `Update the pull request. Do not merge.\n${reasonOf(review) || "The person asked for changes."}`,
            returns: ImplResult,
            timeout: "2 hours",
            quiet: "45 minutes",
          });
          prUrl = revised.value.prUrl || prUrl;
          thread = revised.thread;
          yield* step(
            "comment-revise-1",
            { returns: Schema.Void },
            issues.comment(addr, `수정했습니다: ${prUrl}\n\n${revised.value.summary}`),
          );
          review = yield* ask("review-2", {
            kind: "review",
            title: `다시 리뷰: ${prUrl}`,
            choices: ["승인 대기", "고쳐줘", "버림"],
            timeout: "7 days",
          });
        }
        if (choiceOf(review) === "고쳐줘") {
          const revised = yield* agent("revise-2", {
            thread,
            brief: `Update the pull request again. Do not merge.\n${reasonOf(review) || "The person asked for changes."}`,
            returns: ImplResult,
            timeout: "2 hours",
            quiet: "45 minutes",
          });
          prUrl = revised.value.prUrl || prUrl;
          yield* step(
            "comment-revise-2",
            { returns: Schema.Void },
            issues.comment(addr, `다시 수정했습니다: ${prUrl}\n\n${revised.value.summary}`),
          );
          review = yield* ask("review-3", {
            kind: "review",
            title: `리뷰: ${prUrl}`,
            choices: ["승인 대기", "버림"],
            timeout: "7 days",
          });
        }
        if (choiceOf(review) !== "승인 대기") {
          yield* step(
            "mark-cancelled-review",
            { returns: Schema.Void },
            issues.setState(addr, "Cancelled"),
          );
          yield* step(
            "comment-cancelled-review",
            { returns: Schema.Void },
            issues.comment(addr, "리뷰에서 취소했습니다. PR은 사람이 닫습니다."),
          );
          yield* step(
            "store-cancelled-review",
            { returns: Schema.Void },
            remember(todo.uid, "canceled", prUrl),
          );
          return yield* stop("리뷰에서 버림");
        }

        const merged = yield* pullRequests.wait(
          "merged",
          { project: spec.value.project, url: prUrl },
          { until: "merged", timeout: "14 days" },
        );
        if (Option.isNone(merged) || merged.value.state !== "merged") {
          if (Option.isSome(merged) && merged.value.state === "closed") {
            yield* step(
              "mark-cancelled-pr",
              { returns: Schema.Void },
              issues.setState(addr, "Cancelled"),
            );
            yield* step(
              "comment-pr-closed",
              { returns: Schema.Void },
              issues.comment(addr, `PR이 닫혔습니다: ${prUrl}`),
            );
          }
          return yield* stop("PR 미머지");
        }
        const beforeDone = yield* step(
          "read-before-done",
          { returns: IssueDetail },
          issues.read(addr),
        );
        if (beforeDone.state.name === "Cancelled" || beforeDone.state.name === "Archived") {
          return yield* stop(`사람이 tududi 상태를 ${beforeDone.state.name}로 바꿨습니다`);
        }
        yield* step("mark-done", { returns: Schema.Void }, issues.setState(addr, "Done"));
        yield* step(
          "comment-done",
          { returns: Schema.Void },
          issues.comment(addr, `머지됨: ${prUrl}`),
        );
        yield* step("store-done", { returns: Schema.Void }, remember(todo.uid, "done", prUrl));
      }),
    );
  }),
);

const fromWebhook = workflow(
  "develop-todo-webhook",
  {
    version: 1,
    payload: WebhookRequest,
    triggers: [
      webhook("tududi", {
        key: (request) => {
          const delivery = header(request.headers, "x-tududi-delivery");
          return delivery.length > 0 ? delivery : undefined;
        },
      }),
    ],
  },
  Effect.fn(function* (request) {
    const config = yield* step("config", { returns: BusyboyConfig }, Effect.sync(loadConfig));
    const checked = yield* step(
      "verify",
      { returns: Checked },
      Effect.sync(() => verifyWebhook(request, config.webhookSecret)),
    );
    if (checked.action === "skip") return yield* skip(checked.reason);
    if (checked.action !== "go") return yield* stop(checked.reason);
    const started = yield* step(
      "start",
      { returns: Schema.Struct({ runId: Schema.String }) },
      start(
        developTodo,
        { uid: checked.uid },
        {
          key: `tududi/${checked.uid}/`,
          subject: taskUrl(config, checked.uid),
        },
      ),
    );
    return { runId: started.runId, uid: checked.uid };
  }),
);

export default [developTodo, fromWebhook];
