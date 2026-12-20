import fs from "node:fs";
import path from "node:path";

/**
 * Storage backend boundary for binary attachment & media blobs.
 * Currently backed by POSIX filesystem (works with Local Docker volumes,
 * GCP Compute Engine Persistent Disks, and Cloud Run GCS FUSE mounts).
 * Future cloud-native object-store drivers (e.g. direct GCS SDK) plug in here
 * without touching any business module or route handler.
 */
export interface BlobBackend {
  readonly driver: "local";
  readonly rootDir: string;
  ensureReady(): void;
  resolvePath(storageKey: string): string;
  writeAtomic(storageKey: string, bytes: Buffer): void;
  readAll(storageKey: string): Buffer;
  statRegularFile(storageKey: string): { size: number; filePath: string } | null;
  removeIfExists(storageKey: string): void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function resolveSafeBlobPath(rootDir: string, storageKey: string): string {
  if (!UUID_RE.test(storageKey)) {
    throw new Error("Invalid storage key");
  }
  const resolvedRoot = path.resolve(rootDir);
  const fullPath = path.resolve(resolvedRoot, storageKey);
  const relative = path.relative(resolvedRoot, fullPath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Path traversal blocked");
  }
  if (fs.existsSync(fullPath)) {
    const stat = fs.lstatSync(fullPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error("Symlink or non-regular file blocked");
    }
  }
  return fullPath;
}

export class LocalFsBlobBackend implements BlobBackend {
  readonly driver = "local" as const;
  readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
  }

  ensureReady(): void {
    fs.mkdirSync(this.rootDir, { recursive: true });
    const stat = fs.lstatSync(this.rootDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error("Private storage root must be a real directory");
    }
  }

  resolvePath(storageKey: string): string {
    return resolveSafeBlobPath(this.rootDir, storageKey);
  }

  writeAtomic(storageKey: string, bytes: Buffer): void {
    this.ensureReady();
    const targetPath = this.resolvePath(storageKey);
    const tmpPath = path.join(this.rootDir, `.tmp-${storageKey}`);
    try {
      fs.writeFileSync(tmpPath, bytes, { flag: "wx", mode: 0o600 });
      fs.renameSync(tmpPath, targetPath);
    } catch (err) {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {}
      }
      throw err;
    }
  }

  readAll(storageKey: string): Buffer {
    return fs.readFileSync(this.resolvePath(storageKey));
  }

  statRegularFile(storageKey: string): { size: number; filePath: string } | null {
    let filePath: string;
    try {
      filePath = this.resolvePath(storageKey);
    } catch {
      return null;
    }
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) return null;
    return { size: stat.size, filePath };
  }

  removeIfExists(storageKey: string): void {
    const targetPath = this.resolvePath(storageKey);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  }
}
