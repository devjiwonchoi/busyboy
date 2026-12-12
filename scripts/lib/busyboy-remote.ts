/** Phone bookmark and Tailscale fallback for `pnpm busyboy:remote`. Sharing itself stays in dev --share. */

import { buildTailscaleHttpsBaseUrl } from "@t3tools/tailscale";

export const REMOTE_DEV_ARGS = ["dev", "--share"] as const;

export type RemoteFallbackReason =
  | "not-installed"
  | "not-logged-in"
  | "not-running"
  | "no-magicdns"
  | "https-disabled"
  | "unavailable";

export type RemoteAccessPlan =
  | { readonly kind: "tailnet"; readonly bookmarkUrl: string }
  | { readonly kind: "local"; readonly reason: RemoteFallbackReason };

const FALLBACK: Record<RemoteFallbackReason, string> = {
  "not-installed":
    "Tailscale is not installed, so the phone has no MagicDNS URL. Install Tailscale, run `tailscale up`, enable HTTPS certificates, then run `pnpm busyboy:remote` again.",
  "not-logged-in":
    "This Mac is logged out of Tailscale, so the phone has no MagicDNS URL. Run `tailscale up`, enable HTTPS certificates, then run `pnpm busyboy:remote` again.",
  "not-running":
    "Tailscale is stopped, so the phone has no MagicDNS URL. Start Tailscale and run `tailscale up`, then run `pnpm busyboy:remote` again.",
  "no-magicdns":
    "This Mac has no MagicDNS name, so the phone has no stable URL. Run `tailscale up` with MagicDNS enabled, then run `pnpm busyboy:remote` again.",
  "https-disabled":
    "HTTPS certificates are off for this tailnet. Enable them at https://login.tailscale.com/admin/dns, then run `pnpm busyboy:remote` again.",
  unavailable:
    "Tailscale did not answer, so the phone has no MagicDNS URL. Check `tailscale status`, then run `pnpm busyboy:remote` again.",
};

export function caffeinateArgs(pid: number): readonly string[] {
  return ["-i", "-w", String(pid)];
}

/** A MagicDNS name is a hostname. An IP is not a bookmark. */
function isDnsName(name: string): boolean {
  return !name.includes(":") && !/^\d+\.\d+\.\d+\.\d+$/u.test(name) && name.includes(".");
}

export function planRemoteAccess(
  input:
    | {
        readonly available: true;
        readonly running: boolean | null;
        readonly magicDnsName: string | null;
        readonly httpsServeEnabled: boolean | null;
        readonly webPort: number;
      }
    | { readonly available: false; readonly reason: RemoteFallbackReason },
): RemoteAccessPlan {
  if (!input.available) {
    return { kind: "local", reason: input.reason };
  }
  if (input.running === false) {
    return { kind: "local", reason: "not-running" };
  }
  const name = input.magicDnsName;
  if (name === null || !isDnsName(name)) {
    return { kind: "local", reason: "no-magicdns" };
  }
  if (input.httpsServeEnabled === false) {
    return { kind: "local", reason: "https-disabled" };
  }
  return {
    kind: "tailnet",
    bookmarkUrl: buildTailscaleHttpsBaseUrl({
      magicDnsName: name,
      servePort: input.webPort,
    }),
  };
}

export function describeRemoteAccess(plan: RemoteAccessPlan): string {
  if (plan.kind === "tailnet") {
    return [
      `Phone bookmark: ${plan.bookmarkUrl}`,
      "Open the pairing URL this command prints once. The phone keeps that session across restarts.",
    ].join("\n");
  }
  return `${FALLBACK[plan.reason]}\nStarting on this Mac only.`;
}

export function fallbackReason(error: unknown): RemoteFallbackReason {
  if (typeof error !== "object" || error === null || !("_tag" in error)) {
    return "unavailable";
  }
  const tag = error._tag;
  const diagnostic = "stderrDiagnostic" in error ? error.stderrDiagnostic : undefined;
  if (tag === "TailscaleCommandSpawnError") return "not-installed";
  if (tag === "TailscaleCommandExitError" && diagnostic === "not-logged-in") {
    return "not-logged-in";
  }
  if (tag === "TailscaleCommandExitError" && diagnostic === "not-running") {
    return "not-running";
  }
  return "unavailable";
}

/** The dev runner's `shared on tailnet` line. Other URLs in the log are not bookmarks. */
export function bookmarkFromLogLine(line: string): string | null {
  const plain = line.replace(/\u001b\[[0-9;]*m/gu, "");
  if (!plain.includes("shared on tailnet")) return null;
  if (plain.includes("token=") || plain.includes("/pair")) return null;
  const match = /https:\/\/[a-z0-9.-]+(?::\d+)?\/?/iu.exec(plain);
  if (match?.[0] === undefined) return null;
  let url: URL;
  try {
    url = new URL(match[0]);
  } catch {
    return null;
  }
  if (url.username.length > 0 || url.password.length > 0 || url.search.length > 0) return null;
  if (url.hash.length > 0 || /^\d+\.\d+\.\d+\.\d+$/u.test(url.hostname)) return null;
  return `${url.origin}/`;
}
