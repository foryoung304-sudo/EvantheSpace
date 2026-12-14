import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const port = process.env.E2E_PORT || "3221";
const testPassphrase = process.env.E2E_TEST_PASSPHRASE || "m1-e2e-synthetic-passphrase";
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "evanthe-e2e-"));
const dbDir = path.join(tempRoot, "pglite-db");
const filesDir = path.join(tempRoot, "private-files");
fs.mkdirSync(filesDir, { recursive: true });

const env = {
  ...process.env,
  DATABASE_URL: `pglite://${dbDir}`,
  PRIVATE_STORAGE_DIR: filesDir,
  APP_ORIGIN: `http://127.0.0.1:${port}`,
  ALLOW_INSECURE_LOCAL_COOKIE: "1",
  NEXT_TELEMETRY_DISABLED: "1",
};

// Initialize single owner via the real host CLI (piped stdin, never argv/env password).
await new Promise((resolve, reject) => {
  const init = spawn(process.execPath, ["scripts/cli.mjs", "init-owner", "--tz", "Asia/Shanghai"], {
    env,
    stdio: ["pipe", "inherit", "inherit"],
  });
  init.stdin.end(`${testPassphrase}\n`);
  init.on("exit", (code) => {
    if (code === 0) resolve();
    else reject(new Error(`init-owner exited with code ${code}`));
  });
  init.on("error", reject);
});

const server = spawn(process.execPath, ["scripts/next.mjs", "start", "--port", port], {
  env,
  stdio: "inherit",
});

function cleanup() {
  try {
    server.kill();
  } catch {}
  try {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  } catch {}
}

process.on("SIGINT", () => {
  cleanup();
  process.exit(0);
});
process.on("SIGTERM", () => {
  cleanup();
  process.exit(0);
});
server.on("exit", (code) => {
  cleanup();
  process.exit(code ?? 0);
});
