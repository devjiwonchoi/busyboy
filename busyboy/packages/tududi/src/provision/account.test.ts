import { describe, expect, it } from "@effect/vitest";

import { DEDICATED_EMAIL, chooseAccount } from "./account.ts";

describe("chooseAccount", () => {
  it("reuses backend/.env when both the email and password are set", () => {
    expect(
      chooseAccount({
        envEmail: "jiwon@example.com",
        envPassword: "from-env-secret",
        stored: { email: DEDICATED_EMAIL, password: "generated-secret", source: "generated" },
        generatedPassword: "new-generated-secret",
      }),
    ).toEqual({ email: "jiwon@example.com", password: "from-env-secret", source: "env" });
  });

  it("keeps a generated busyboy account across restarts", () => {
    expect(
      chooseAccount({
        envEmail: undefined,
        envPassword: undefined,
        stored: { email: DEDICATED_EMAIL, password: "generated-secret", source: "generated" },
        generatedPassword: "new-generated-secret",
      }),
    ).toEqual({ email: DEDICATED_EMAIL, password: "generated-secret", source: "generated" });
  });

  it("creates a dedicated account when nothing is saved", () => {
    expect(
      chooseAccount({
        envEmail: "only-email@example.com",
        envPassword: "",
        stored: null,
        generatedPassword: "new-generated-secret",
      }),
    ).toEqual({ email: DEDICATED_EMAIL, password: "new-generated-secret", source: "generated" });
  });
});
