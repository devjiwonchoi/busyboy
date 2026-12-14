// Busyboy harness checks that oxlint does not express:
// hardcoded version-manager or user-home paths, secrets passed as process
// arguments, the runtime-mode literal, and `void` promises with no catch.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const ROOT = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "../..");
const ROOTS = ["busyboy", "apps/server/src/busyboy", "apps/web/src/busyboy"];
const SKIP = new Set([
  "busyboy/scripts/check-hygiene.mjs",
  "busyboy/scripts/check-upstream-hooks.mjs",
]);
const SOURCE = new Set([".ts", ".tsx", ".mjs", ".js", ".sh"]);

const versionManager = new RegExp(String.raw`(?:^|[^\w])(?:\.nvm|\.fnm|fnm_multishell)(?:$|[^\w])`);
const userHome = /(?:^|[^A-Za-z0-9_])(?:\/Users\/|\/home\/[A-Za-z0-9._-]+)/;
const runtimeMode = /(["'`])full-access\1/;
const SPAWN = /\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync)\s*\(/g;
const SECRET_ARG = /\b(?:password|webhookSecret)\b|\btt_/;

function walk(dir, out) {
  if (!NodeFS.existsSync(dir)) return;
  for (const entry of NodeFS.readdirSync(dir, { withFileTypes: true })) {
    // `.vendor` is the gitignored tududi checkout, not busyboy source.
    if (entry.name === "node_modules" || entry.name === "output" || entry.name === ".vendor") {
      continue;
    }
    const full = NodePath.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
      continue;
    }
    if (!SOURCE.has(NodePath.extname(entry.name))) continue;
    const relative = NodePath.relative(ROOT, full);
    if (SKIP.has(relative)) continue;
    out.push(relative);
  }
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, (line) => line.replace(/[^\n]/g, " "));
}

function readCall(source, openParen) {
  let depth = 0;
  let quote = null;
  for (let index = openParen; index < source.length; index += 1) {
    const char = source[index];
    if (quote !== null) {
      if (char === "\\") {
        index += 1;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (char === "(") depth += 1;
    else if (char === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(openParen + 1, index);
    }
  }
  return null;
}

function splitArgs(args) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  for (let index = 0; index < args.length; index += 1) {
    const char = args[index];
    if (quote !== null) {
      if (char === "\\") {
        index += 1;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") depth += 1;
    else if (char === ")" || char === "]" || char === "}") depth -= 1;
    else if (char === "," && depth === 0) {
      parts.push(args.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(args.slice(start));
  return parts;
}

function lineOf(source, index) {
  return source.slice(0, index).split("\n").length;
}

function statementFrom(source, index) {
  let depth = 0;
  let quote = null;
  for (let cursor = index; cursor < source.length; cursor += 1) {
    const char = source[cursor];
    if (quote !== null) {
      if (char === "\\") {
        cursor += 1;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") depth += 1;
    else if (char === ")" || char === "]" || char === "}") {
      if (depth === 0) return source.slice(index, cursor);
      depth -= 1;
    } else if (char === ";" && depth === 0) return source.slice(index, cursor);
  }
  return source.slice(index);
}

function thenHandlesRejection(statement) {
  const marker = ".then(";
  let from = 0;
  while (from < statement.length) {
    const start = statement.indexOf(marker, from);
    if (start < 0) return false;
    const args = readCall(statement, start + marker.length - 1);
    if (args !== null && splitArgs(args).length >= 2) return true;
    from = start + marker.length;
  }
  return false;
}

const files = [];
for (const root of ROOTS) walk(NodePath.join(ROOT, root), files);

const problems = [];

for (const relative of files) {
  const source = NodeFS.readFileSync(NodePath.join(ROOT, relative), "utf8");
  const code = stripComments(source);
  const lines = code.split("\n");
  lines.forEach((line, index) => {
    if (versionManager.test(line) || userHome.test(line)) {
      problems.push(`${relative}:${index + 1} hardcoded nvm, fnm, or user-home path`);
    }
    if (runtimeMode.test(line)) {
      problems.push(
        `${relative}:${index + 1} use DEFAULT_RUNTIME_MODE from @t3tools/contracts instead of "full-access"`,
      );
    }
  });

  for (const match of code.matchAll(SPAWN)) {
    const open = match.index + match[0].length - 1;
    const args = readCall(code, open);
    if (args === null) continue;
    const second = splitArgs(args)[1] ?? "";
    if (SECRET_ARG.test(second)) {
      problems.push(`${relative}:${lineOf(code, match.index)} secret passed as a process argument`);
    }
  }

  if (
    relative.endsWith(".tsx") &&
    (relative.startsWith("busyboy/packages/") || relative.startsWith("apps/web/src/busyboy/"))
  ) {
    for (const match of source.matchAll(/<(button|input|textarea)(?=[\s>/])/g)) {
      const prior = source.slice(Math.max(0, match.index - 400), match.index);
      if (prior.includes("busyboy-native-control")) continue;
      problems.push(
        `${relative}:${lineOf(source, match.index)} use the injected T3 ${match[1]} instead of a raw element`,
      );
    }
  }

  if (!relative.startsWith("busyboy/") || !relative.endsWith(".tsx")) continue;
  for (const match of code.matchAll(/(?:^|[^.\w$])void\s+/g)) {
    const start = match.index + match[0].length - "void ".length;
    // `: void` and `=> void` are types, not floating calls.
    const before = code.slice(Math.max(0, start - 4), start);
    if (/:\s*$/.test(before) || before.includes("=>")) continue;
    const statement = statementFrom(code, start);
    if (statement.includes(".catch(") || thenHandlesRejection(statement)) continue;
    problems.push(
      `${relative}:${lineOf(code, start)} void promise has no catch. Surface the error.`,
    );
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
