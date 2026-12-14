import { hash, verify } from "@node-rs/argon2";

// OWASP Password Storage Cheat Sheet baseline for Argon2id (algorithm=2, 19 MiB, 2 iterations, parallelism 1).
const ARGON2_OPTIONS = {
  algorithm: 2,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export const MIN_PASSPHRASE_LENGTH = 10;
export const MAX_PASSPHRASE_LENGTH = 256;

export function validatePassphraseStrength(passphrase: string): string | null {
  if (typeof passphrase !== "string") return "口令不能为空";
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    return `口令长度至少为 ${MIN_PASSPHRASE_LENGTH} 个字符`;
  }
  if (passphrase.length > MAX_PASSPHRASE_LENGTH) {
    return `口令长度不能超过 ${MAX_PASSPHRASE_LENGTH} 个字符`;
  }
  if (!passphrase.trim()) {
    return "口令不能全为空白字符";
  }
  return null;
}

export async function hashPassword(passphrase: string): Promise<string> {
  return hash(passphrase, ARGON2_OPTIONS);
}

export async function verifyPassword(storedHash: string, passphrase: string): Promise<boolean> {
  try {
    return await verify(storedHash, passphrase, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

let dummyHashPromise: Promise<string> | null = null;

export async function verifyDummyPassword(passphrase: string): Promise<void> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword("evanthe-dummy-constant-time-pad");
  }
  const dummy = await dummyHashPromise;
  await verifyPassword(dummy, passphrase);
}
