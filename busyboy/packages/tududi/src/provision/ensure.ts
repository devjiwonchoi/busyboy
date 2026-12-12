// @effect-diagnostics nodeBuiltinImport:off -- The local credential file is mode 600 and user-create is a child process.
import * as NodeCrypto from "node:crypto";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  chooseAccount,
  parseEnvFile,
  parseStoredAccess,
  type StoredTududiAccess,
  type TududiAccount,
} from "./account.ts";
import { mintApiToken, tokenWorks, type ProvisionFetch } from "./mint.ts";

export interface TududiAccess {
  readonly token: string;
  readonly baseUrl: string;
  readonly email: string;
}

/** The account start.sh should create, decided before the process is spawned. */
export function prepareAccount(home: string, tududiDir: string): TududiAccount {
  const storedPath = NodePath.join(home, "busyboy", "credentials.json");
  const stored = readStored(storedPath);
  const envText = readText(NodePath.join(tududiDir, "backend", ".env"));
  const env = envText === null ? {} : parseEnvFile(envText);
  const account = chooseAccount({
    envEmail: env.TUDUDI_USER_EMAIL,
    envPassword: env.TUDUDI_USER_PASSWORD,
    stored,
    generatedPassword: NodeCrypto.randomBytes(24).toString("base64url"),
  });
  if (account.source === "generated") writeStored(storedPath, { ...stored, ...account });
  return account;
}

export async function ensureTududiAccess(input: {
  readonly home: string;
  readonly origin: string;
  readonly tududiDir: string;
  readonly databaseUrl: string | null;
  readonly fetch: ProvisionFetch;
  readonly createUser?: (account: TududiAccount) => Promise<void>;
}): Promise<TududiAccess> {
  const http = input.fetch;
  const origin = input.origin.replace(/\/+$/u, "");
  const storedPath = NodePath.join(input.home, "busyboy", "credentials.json");
  const stored = readStored(storedPath);
  const account = prepareAccount(input.home, input.tududiDir);
  const savedToken = stored?.token;
  if (savedToken?.startsWith("tt_") && (await tokenWorks(http, origin, savedToken))) {
    return { token: savedToken, baseUrl: origin, email: account.email };
  }
  await (input.createUser ?? ((next) => createTududiUser(input, next)))(account);
  const token = await mintApiToken(http, origin, account.email, account.password);
  writeStored(storedPath, {
    email: account.email,
    source: account.source,
    token,
    ...(account.source === "generated" ? { password: account.password } : {}),
  });
  return { token, baseUrl: origin, email: account.email };
}

/** Args stay free of the password. `create-user.mjs` reads it from the environment. */
export function tududiUserCreateSpawn(input: {
  readonly tududiDir: string;
  readonly databaseUrl: string | null;
  readonly account: TududiAccount;
}): {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
} {
  return {
    command: process.execPath,
    args: [NodePath.join(import.meta.dirname, "create-user.mjs")],
    cwd: NodePath.join(input.tududiDir, "backend"),
    env: {
      ...process.env,
      NODE_ENV: "production",
      ...(input.databaseUrl === null ? {} : { DATABASE_URL: input.databaseUrl }),
      BUSYBOY_TUDUDI_USER_EMAIL: input.account.email,
      BUSYBOY_TUDUDI_USER_PASSWORD: input.account.password,
      BUSYBOY_TUDUDI_USER_ADMIN: "true",
    },
  };
}

function createTududiUser(
  input: { readonly tududiDir: string; readonly databaseUrl: string | null },
  account: TududiAccount,
): Promise<void> {
  const launch = tududiUserCreateSpawn({ ...input, account });
  return new Promise((resolve, reject) => {
    const child = NodeChildProcess.spawn(launch.command, [...launch.args], {
      cwd: launch.cwd,
      env: launch.env,
      stdio: "ignore",
    });
    child.once("error", () => {
      reject(new Error("tududi user-create could not be started."));
    });
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error("tududi user-create failed."));
    });
  });
}

function readText(path: string): string | null {
  try {
    return NodeFS.readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function readStored(path: string): StoredTududiAccess | null {
  const text = readText(path);
  return text === null ? null : parseStoredAccess(text);
}

function writeStored(path: string, value: StoredTududiAccess): void {
  NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true, mode: 0o700 });
  NodeFS.writeFileSync(path, `${JSON.stringify(value)}\n`, { mode: 0o600 });
  NodeFS.chmodSync(path, 0o600);
}
