import { titleFromFolder, type StartProjectIntent } from "./intent.ts";

export interface KnownProject {
  readonly id: string;
  readonly title: string;
  readonly workspaceRoot: string;
}

export interface StartProjectPorts {
  register(input: {
    readonly title: string;
    readonly workspaceRoot: string;
  }): Promise<{ readonly id: string; readonly title: string }>;
  linkTududi(projectId: string, title: string): Promise<boolean>;
  ensureManager(projectId: string, title: string): Promise<string | null>;
}

export interface StartProjectOutcome {
  readonly projectId: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly managerThreadId: string | null;
  readonly tududiLinked: boolean;
  readonly created: boolean;
  readonly reply: string;
  readonly href: string;
  readonly hrefLabel: string;
}

export interface DirectorLine {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly at: string;
  readonly href: string | null;
  readonly hrefLabel: string | null;
}

const LOG_LIMIT = 200;

export function managerHref(projectId: string): string {
  return `/m/${encodeURIComponent(projectId)}`;
}

export function projectReadyReply(input: {
  readonly title: string;
  readonly managerReady: boolean;
  readonly tududiLinked: boolean;
}): string {
  const lead = input.managerReady
    ? `${input.title} 매니저가 준비됐어요.`
    : `${input.title} 프로젝트를 등록했어요. 매니저는 곧 준비돼요.`;
  return input.tududiLinked ? lead : `${lead} tududi는 아직 연결되지 않았어요.`;
}

export function planWorkspace(input: {
  readonly intent: StartProjectIntent;
  readonly home: string;
  readonly cwd: string;
  readonly projectsRoot: string;
}): { readonly title: string; readonly workspaceRoot: string } {
  if (input.intent.folder === null) {
    const title = input.intent.name.trim() || "project";
    return { title, workspaceRoot: normalizePath(join(input.projectsRoot, folderNameFor(title))) };
  }
  const expanded = expandHome(input.intent.folder, input.home);
  const absolute = isAbsolute(expanded) ? expanded : join(input.cwd, expanded);
  return {
    title: titleFromFolder(expanded),
    workspaceRoot: normalizePath(absolute),
  };
}

/** Register or reuse the folder, link tududi, and make sure the manager thread exists. */
export async function runProjectStart(input: {
  readonly intent: StartProjectIntent;
  readonly home: string;
  readonly cwd: string;
  readonly projectsRoot: string;
  readonly projects: readonly KnownProject[];
  readonly ports: StartProjectPorts;
}): Promise<StartProjectOutcome> {
  const workspace = planWorkspace(input);
  const existing = input.projects.find((project) =>
    sameFolder(project.workspaceRoot, workspace.workspaceRoot),
  );
  const project = existing
    ? { id: existing.id, title: existing.title }
    : await input.ports.register({
        title: workspace.title,
        workspaceRoot: workspace.workspaceRoot,
      });
  let tududiLinked = false;
  try {
    tududiLinked = await input.ports.linkTududi(project.id, project.title);
  } catch {
    tududiLinked = false;
  }
  let managerThreadId: string | null = null;
  try {
    managerThreadId = await input.ports.ensureManager(project.id, project.title);
  } catch {
    managerThreadId = null;
  }
  return {
    projectId: project.id,
    title: project.title,
    workspaceRoot: workspace.workspaceRoot,
    managerThreadId,
    tududiLinked,
    created: existing === undefined,
    reply: projectReadyReply({
      title: project.title,
      managerReady: managerThreadId !== null,
      tududiLinked,
    }),
    href: managerHref(project.id),
    hrefLabel: `${project.title} 매니저`,
  };
}

export function exchangeLines(
  existing: readonly DirectorLine[],
  userText: string,
  outcome: Pick<StartProjectOutcome, "reply" | "href" | "hrefLabel">,
  now: string,
  ids: { readonly user: string; readonly assistant: string },
): readonly DirectorLine[] {
  const next = [
    ...existing,
    { id: ids.user, role: "user" as const, text: userText, at: now, href: null, hrefLabel: null },
    {
      id: ids.assistant,
      role: "assistant" as const,
      text: outcome.reply,
      at: now,
      href: outcome.href,
      hrefLabel: outcome.hrefLabel,
    },
  ];
  return next.slice(-LOG_LIMIT);
}

function folderNameFor(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/]+/g, "-")
    .replace(/^\.+/, "")
    .trim();
  const sliced = cleaned.slice(0, 80);
  return sliced.length > 0 ? sliced : "project";
}

function expandHome(folder: string, home: string): string {
  if (folder === "~") return home;
  if (folder.startsWith("~/") || folder.startsWith("~\\")) return join(home, folder.slice(2));
  return folder;
}

function join(root: string, leaf: string): string {
  const base = root.replace(/[\\/]+$/g, "");
  const rest = leaf.replace(/^[\\/]+/g, "");
  return rest.length === 0 ? base : `${base}/${rest}`;
}

function isAbsolute(path: string): boolean {
  return path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);
}

function normalizePath(path: string): string {
  const absolute = path.startsWith("/") || /^[A-Za-z]:/.test(path);
  const drive = /^[A-Za-z]:/.exec(path)?.[0] ?? "";
  const parts: string[] = [];
  for (const part of path.split(/[\\/]+/)) {
    if (part.length === 0 || part === "." || part === drive) continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  const joined = parts.join("/");
  if (drive.length > 0) return `${drive}/${joined}`;
  return absolute ? `/${joined}` : joined;
}

function sameFolder(left: string, right: string): boolean {
  return normalizePath(left) === normalizePath(right);
}
