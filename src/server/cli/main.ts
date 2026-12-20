import fs from "node:fs";
import readline from "node:readline";
import { initOwner, resetOwnerPassword } from "../auth/service";
import { createPortableExport } from "../backup/export";
import { createRecoveryBackup, restoreRecoveryBackup } from "../backup/recovery";
import { getMigrationDatabaseUrl, getPrivateStorageDir } from "../config";
import { createDatabaseHandle } from "../db";
import { applyMigrations } from "../db/migrate";

function readHiddenStdin(promptText: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return new Promise((resolve, reject) => {
      let data = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => {
        data += chunk;
      });
      process.stdin.on("end", () => resolve(data.replace(/\r?\n$/, "")));
      process.stdin.on("error", reject);
    });
  }

  return new Promise((resolve, reject) => {
    process.stdout.write(promptText);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (ch: string) => {
      if (ch === "\u0003") {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        reject(new Error("已取消输入"));
        return;
      }
      if (ch === "\r" || ch === "\n") {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        resolve(value);
        return;
      }
      if (ch === "\u007f" || ch === "\b") {
        value = value.slice(0, -1);
        return;
      }
      value += ch;
    };
    stdin.on("data", onData);
  });
}

async function readConfirmedPassphrase(label: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return readHiddenStdin("");
  }
  const first = await readHiddenStdin(`${label}（输入不回显）：`);
  const second = await readHiddenStdin(`再次确认${label}：`);
  if (first !== second) {
    throw new Error("两次输入的口令不一致");
  }
  return first;
}

function getFlag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1 || index + 1 >= args.length) return undefined;
  return args[index + 1];
}

async function resolveBackupPassphrase(
  args: string[],
  label: string,
  confirmIfTty: boolean,
): Promise<string> {
  const fileFlag = getFlag(args, "--passphrase-file");
  if (fileFlag) {
    if (fileFlag === "-") {
      return readHiddenStdin("");
    }
    const content = fs.readFileSync(fileFlag, "utf8").replace(/\r?\n$/, "");
    if (!content) {
      throw new Error(`口令文件为空: ${fileFlag}`);
    }
    return content;
  }
  return confirmIfTty ? readConfirmedPassphrase(label) : readHiddenStdin(`${label}（输入不回显）：`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") {
    console.log(
      [
        "Evanthe Space 主机维护命令（不接受命令行明文密码参数）：",
        "  migrate                                         执行已审查 SQL 迁移",
        "  init-owner [--tz Asia/Shanghai]                 初始化唯一所有者（终端无回显输入口令）",
        "  reset-password                                  重置所有者口令并注销所有会话",
        "  export --out <path>                             生成加密便携导出包（含 Journal 确认提示）",
        "  backup --out <path> [--passphrase-file <file|->] 生成加密恢复备份包（支持无人值守定时备份）",
        "  restore --in <path> [--passphrase-file <file|->] 在隔离目标库与目录恢复备份并清会话",
      ].join("\n"),
    );
    return;
  }

  const dbUrl = getMigrationDatabaseUrl();
  const handle = await createDatabaseHandle(dbUrl);

  try {
    if (command === "migrate") {
      const result = await applyMigrations(handle);
      console.log(`迁移完成：新应用 ${result.applied.length} 项，已跳过 ${result.skipped.length} 项`);
      return;
    }

    if (command === "init-owner") {
      await applyMigrations(handle);
      const tz = getFlag(args, "--tz") ?? "Asia/Shanghai";
      const passphrase = await readConfirmedPassphrase("所有者登录口令");
      const result = await initOwner(handle.db, passphrase, tz);
      if (!result.created) {
        console.error(result.error ?? "初始化失败");
        process.exitCode = 1;
        return;
      }
      console.log(`唯一所有者账户初始化成功（时区：${tz}）`);
      return;
    }

    if (command === "reset-password") {
      const passphrase = await readConfirmedPassphrase("新口令");
      const result = await resetOwnerPassword(handle.db, passphrase);
      if (!result.ok) {
        console.error(result.error ?? "重置失败");
        process.exitCode = 1;
        return;
      }
      console.log("口令已重置，所有现有会话已失效");
      return;
    }

    if (command === "export") {
      const outPath = getFlag(args, "--out");
      if (!outPath) throw new Error("请通过 --out 指定导出文件路径（仓库外路径）");
      if (process.stdin.isTTY && !args.includes("--confirm-full-export")) {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        const answer = await new Promise<string>((resolve) =>
          rl.question("确认：便携导出包包含全部业务档案、Journal 与未到期信件。输入 YES 继续：", resolve),
        );
        rl.close();
        if (answer.trim() !== "YES") {
          throw new Error("未确认导出，已中止");
        }
      }
      const passphrase = await readConfirmedPassphrase("归档加密口令");
      const res = await createPortableExport(handle.db, getPrivateStorageDir(), outPath, passphrase);
      console.log(
        `便携导出完成：items=${res.itemCount}, files=${res.fileCount}, sha256=${res.sha256}`,
      );
      return;
    }

    if (command === "backup") {
      const outPath = getFlag(args, "--out");
      if (!outPath) throw new Error("请通过 --out 指定备份文件路径（仓库外路径）");
      const passphrase = await resolveBackupPassphrase(args, "备份加密口令", true);
      const res = await createRecoveryBackup(handle.db, getPrivateStorageDir(), outPath, passphrase);
      console.log(
        `恢复备份完成：items=${res.itemCount}, files=${res.fileCount}, sha256=${res.sha256}`,
      );
      return;
    }

    if (command === "restore") {
      const inPath = getFlag(args, "--in");
      if (!inPath) throw new Error("请通过 --in 指定备份文件路径");
      const passphrase = await resolveBackupPassphrase(args, "备份解密口令", false);
      const res = await restoreRecoveryBackup(handle, getPrivateStorageDir(), inPath, passphrase);
      console.log(
        `恢复并核验通过：items=${res.itemCount}, files=${res.fileCount}, sessionsCleared=${res.sessionsCleared}`,
      );
      return;
    }

    throw new Error(`未知命令: ${command}`);
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : "维护命令执行失败";
  console.error(msg);
  process.exitCode = 1;
});
