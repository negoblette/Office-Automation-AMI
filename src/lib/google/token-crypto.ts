// Kunci refresh token Google (Workload, 2026-12-17). Kuncinya, GOOGLE_TOKEN_KEY, hanya dipasang di WORKER: aplikasi web
// menyimpan / menghapus baris token tetapi tidak pernah bisa membukanya (sama dengan pembagian rahasia hardening Tahap 4 —
// worker tidak memegang kunci data, aplikasi tidak memegang rahasia Google). AES-256-GCM, IV acak 12 byte; format
// "g1:<iv>:<data>:<tag>" (base64url).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { GoogleError } from "./errors";

const FORMAT = /^g1:([A-Za-z0-9_-]{16}):([A-Za-z0-9_-]+):([A-Za-z0-9_-]{22})$/;

function tokenKey(): Buffer {
  const key = Buffer.from(process.env.GOOGLE_TOKEN_KEY ?? "", "base64");
  if (key.length !== 32) throw new GoogleError("GOOGLE_TOKEN_KEY di worker belum diisi atau bukan 32 byte (base64)");
  return key;
}

export function sealToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return `g1:${iv.toString("base64url")}:${data.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}`;
}

export function openToken(sealed: string): string {
  const match = FORMAT.exec(sealed);
  if (!match) throw new GoogleError("Token Google tersimpan rusak — hubungkan ulang di Setting → Engineer");
  const [, iv, data, tag] = match;
  const decipher = createDecipheriv("aes-256-gcm", tokenKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  try {
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new GoogleError("Token Google tidak bisa dibuka (GOOGLE_TOKEN_KEY berubah?) — hubungkan ulang di Setting → Engineer");
  }
}
