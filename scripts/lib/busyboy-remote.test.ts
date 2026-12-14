import { describe, expect, it } from "vite-plus/test";

import {
  bookmarkFromLogLine,
  caffeinateArgs,
  describeRemoteAccess,
  fallbackReason,
  planRemoteAccess,
  REMOTE_DEV_ARGS,
} from "./busyboy-remote.ts";

const tailnet = {
  available: true as const,
  running: true,
  magicDnsName: "macbook.tailnet.ts.net",
  httpsServeEnabled: true,
  webPort: 5733,
};

describe("planRemoteAccess", () => {
  it("bookmarks MagicDNS https and leaves the pairing token out", () => {
    const plan = planRemoteAccess(tailnet);
    expect(plan).toEqual({
      kind: "tailnet",
      bookmarkUrl: "https://macbook.tailnet.ts.net:5733/",
    });
    const text = describeRemoteAccess(plan);
    expect(text).toContain("https://macbook.tailnet.ts.net:5733/");
    expect(text).not.toContain("token=");
    expect(text).not.toMatch(/100\.\d+\.\d+\.\d+/u);
  });

  it("keeps a bookmark when an older tailscale omits the https capability", () => {
    expect(planRemoteAccess({ ...tailnet, httpsServeEnabled: null, running: null }).kind).toBe(
      "tailnet",
    );
  });

  it("refuses a raw tailnet address", () => {
    expect(planRemoteAccess({ ...tailnet, magicDnsName: "100.64.1.2" })).toEqual({
      kind: "local",
      reason: "no-magicdns",
    });
    const text = describeRemoteAccess(planRemoteAccess({ ...tailnet, httpsServeEnabled: false }));
    expect(text).toContain("https://login.tailscale.com/admin/dns");
    expect(text).toContain("Starting on this Mac only.");
    expect(text).not.toMatch(/100\.\d+\.\d+\.\d+/u);
  });

  it("names a missing or logged-out tailscale install", () => {
    expect(
      describeRemoteAccess(planRemoteAccess({ available: false, reason: "not-installed" })),
    ).toContain("tailscale up");
    expect(
      describeRemoteAccess(
        planRemoteAccess({
          available: false,
          reason: fallbackReason({
            _tag: "TailscaleCommandExitError",
            stderrDiagnostic: "not-logged-in",
          }),
        }),
      ),
    ).toContain("logged out of Tailscale");
    expect(fallbackReason({ _tag: "TailscaleCommandSpawnError" })).toBe("not-installed");
    expect(
      fallbackReason({ _tag: "TailscaleCommandExitError", stderrDiagnostic: "not-running" }),
    ).toBe("not-running");
  });
});

describe("remote command args", () => {
  it("starts dev --share and caffeinate without a secret", () => {
    expect(REMOTE_DEV_ARGS).toEqual(["dev", "--share"]);
    expect(caffeinateArgs(4242)).toEqual(["-i", "-w", "4242"]);
    expect([...REMOTE_DEV_ARGS, ...caffeinateArgs(1)].join(" ")).not.toContain("token");
  });

  it("reads the share URL and ignores a pairing URL", () => {
    expect(
      bookmarkFromLogLine(
        "\u001b[32m[dev-runner] shared on tailnet: https://macbook.tailnet.ts.net:5733/\u001b[0m",
      ),
    ).toBe("https://macbook.tailnet.ts.net:5733/");
    expect(
      bookmarkFromLogLine("  pairingUrl: https://macbook.tailnet.ts.net:5733/pair#token=secret"),
    ).toBeNull();
    expect(bookmarkFromLogLine("shared on tailnet: https://100.64.1.2:5733/")).toBeNull();
    expect(bookmarkFromLogLine("See https://doc.rust-lang.org/ for cargo")).toBeNull();
  });
});
