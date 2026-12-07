/** Local tududi login busyboy creates when backend/.env has no account. */
export const DEDICATED_EMAIL = "busyboy@busyboy.local";

export interface TududiAccount {
  readonly email: string;
  readonly password: string;
  readonly source: "env" | "generated";
}

export interface StoredTududiAccess {
  readonly email?: string;
  readonly password?: string;
  readonly token?: string;
  readonly source?: "env" | "generated";
}

/**
 * Prefer the checkout's backend/.env account. Otherwise reuse a generated
 * busyboy account, or mint one. An existing user's password is never replaced.
 */
export function chooseAccount(input: {
  readonly envEmail: string | undefined;
  readonly envPassword: string | undefined;
  readonly stored: StoredTududiAccess | null;
  readonly generatedPassword: string;
}): TududiAccount {
  const envEmail = input.envEmail?.trim();
  const envPassword = input.envPassword ?? "";
  if (envEmail && envPassword.length > 0) {
    return { email: envEmail, password: envPassword, source: "env" };
  }
  const storedEmail = input.stored?.email?.trim();
  const storedPassword = input.stored?.password ?? "";
  if (input.stored?.source === "generated" && storedEmail && storedPassword.length >= 8) {
    return { email: storedEmail, password: storedPassword, source: "generated" };
  }
  return {
    email: DEDICATED_EMAIL,
    password: input.generatedPassword,
    source: "generated",
  };
}

export function parseEnvFile(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

export function parseStoredAccess(text: string): StoredTududiAccess | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    return {
      ...(typeof record.email === "string" ? { email: record.email } : {}),
      ...(typeof record.password === "string" ? { password: record.password } : {}),
      ...(typeof record.token === "string" ? { token: record.token } : {}),
      ...(record.source === "env" || record.source === "generated"
        ? { source: record.source }
        : {}),
    };
  } catch {
    return null;
  }
}
