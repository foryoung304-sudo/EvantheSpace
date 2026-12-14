import { spawnSync } from "node:child_process";
import path from "node:path";

const tsxCli = path.resolve(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
const entry = path.resolve(process.cwd(), "src", "server", "cli", "main.ts");
const result = spawnSync(process.execPath, [tsxCli, entry, ...process.argv.slice(2)], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
