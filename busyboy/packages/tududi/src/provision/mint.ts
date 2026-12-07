// @effect-diagnostics extendsNativeError:off -- The server log shows this message, which never includes the token or password.
export class TududiProvisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TududiProvisionError";
  }
}

export interface FetchResponse {
  readonly status: number;
  readonly headers: { getSetCookie?: () => string[] };
  text(): Promise<string>;
}

export type ProvisionFetch = (url: string, init?: RequestInit) => Promise<FetchResponse>;

/** Keeps express-session's `connect.sid` across the csrf, login, and API-key calls. */
export class CookieJar {
  private readonly cookies = new Map<string, string>();

  store(response: FetchResponse): void {
    const lines = response.headers.getSetCookie?.() ?? [];
    for (const line of lines) {
      const pair = line.split(";", 1)[0] ?? "";
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

/**
 * Fresh login satisfies tududi's recent-auth check. The session id changes on
 * login, so the CSRF token is read again before the API key is created.
 */
export async function mintApiToken(
  fetchImpl: ProvisionFetch,
  origin: string,
  email: string,
  password: string,
): Promise<string> {
  const jar = new CookieJar();
  const base = origin.replace(/\/+$/u, "");
  const send = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    const cookie = jar.header();
    if (cookie.length > 0) headers.set("cookie", cookie);
    const response = await fetchImpl(`${base}${path}`, { ...init, headers });
    jar.store(response);
    return response;
  };
  const csrf = async () => {
    const response = await send("/api/csrf-token");
    if (response.status !== 200) {
      throw new TududiProvisionError("tududi did not issue a CSRF token.");
    }
    const body = JSON.parse(await response.text()) as { csrfToken?: unknown };
    if (typeof body.csrfToken !== "string" || body.csrfToken.length === 0) {
      throw new TududiProvisionError("tududi did not issue a CSRF token.");
    }
    return body.csrfToken;
  };
  const first = await csrf();
  const login = await send("/api/login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-csrf-token": first },
    body: JSON.stringify({ email, password }),
  });
  if (login.status !== 200) {
    throw new TududiProvisionError("tududi rejected the local login.");
  }
  const second = await csrf();
  const created = await send("/api/profile/api-keys", {
    method: "POST",
    headers: { "content-type": "application/json", "x-csrf-token": second },
    body: JSON.stringify({ name: "busyboy" }),
  });
  if (created.status !== 201) {
    throw new TududiProvisionError("tududi did not create an API token.");
  }
  const body = JSON.parse(await created.text()) as { token?: unknown };
  if (typeof body.token !== "string" || !body.token.startsWith("tt_")) {
    throw new TududiProvisionError("tududi did not create an API token.");
  }
  return body.token;
}

export async function tokenWorks(
  fetchImpl: ProvisionFetch,
  origin: string,
  token: string,
): Promise<boolean> {
  const response = await fetchImpl(`${origin.replace(/\/+$/u, "")}/api/v1/profile`, {
    headers: { authorization: `Bearer ${token}` },
  });
  return response.status === 200;
}
