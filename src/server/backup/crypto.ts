import crypto from "node:crypto";

const MAGIC = Buffer.from("EVSP01", "ascii"); // 6 bytes
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  if (!passphrase || passphrase.length < 8) {
    throw new Error("归档加密口令长度至少为 8 个字符");
  }
  return crypto.scryptSync(passphrase, salt, KEY_LEN, { N: 16_384, r: 8, p: 1 });
}

export function encryptEnvelope(plaintext: Buffer, passphrase: string): Buffer {
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(MAGIC);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, salt, iv, tag, encrypted]);
}

export function decryptEnvelope(archive: Buffer, passphrase: string): Buffer {
  const minLen = MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN;
  if (!Buffer.isBuffer(archive) || archive.length < minLen) {
    throw new Error("归档文件已损坏或格式无效");
  }
  if (!archive.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("未知的归档头标识");
  }
  let offset = MAGIC.length;
  const salt = archive.subarray(offset, offset + SALT_LEN);
  offset += SALT_LEN;
  const iv = archive.subarray(offset, offset + IV_LEN);
  offset += IV_LEN;
  const tag = archive.subarray(offset, offset + TAG_LEN);
  offset += TAG_LEN;
  const ciphertext = archive.subarray(offset);

  const key = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error("归档解密失败：口令错误或文件被篡改");
  }
}
