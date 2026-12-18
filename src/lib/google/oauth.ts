// Login Google untuk Workload (2026-12-17): OAuth 2.0 kode otorisasi + PKCE, izin HANYA BACA kalender. Dipakai aplikasi web
// (membuat alamat masuk Google & memeriksa `state`) dan worker (menukar kode — `redirect_uri` wajib sama persis). Tidak ada
// panggilan jaringan di sini.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const SCOPES = ["openid", "email", CALENDAR_SCOPE];
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

/** Cookie sementara (10 menit) pengikat permintaan ke Google: `state` + PKCE verifier + id Admin. */
export const OAUTH_COOKIE = "oa_gcal";
export const OAUTH_COOKIE_PATH = "/api/google/calendar";
export const OAUTH_COOKIE_MAX_AGE = 600;

/** Alamat kembali dari Google; harus terdaftar persis sama di Google Cloud (Authorized redirect URI). */
export function googleRedirectUri(): string {
  const base = (process.env.APP_URL ?? "").replace(/\/+$/, "");
  return `${base}/api/google/calendar/callback`;
}

/** Client ID boleh terlihat (ikut di alamat masuk Google); rahasianya (GOOGLE_CLIENT_SECRET) hanya di worker. */
export function googleClientId(): string | null {
  const id = process.env.GOOGLE_CLIENT_ID?.trim();
  return id ? id : null;
}

const randomToken = (bytes: number) => randomBytes(bytes).toString("base64url");

export function createOAuthRequest(userId: string) {
  const state = randomToken(32);
  // RFC 7636: 43–128 karakter.
  const verifier = randomToken(48);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { state, verifier, challenge, cookie: `${state}.${verifier}.${userId}` };
}

export function googleAuthUrl(input: { clientId: string; state: string; challenge: string }): string {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    // Refresh token supaya worker bisa membaca kalender tanpa Admin login lagi; `consent` memastikan token itu diberikan.
    access_type: "offline",
    prompt: "consent select_account",
    state: input.state,
    code_challenge: input.challenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

/** Isi cookie → { state, verifier, userId }; bentuk aneh → null. */
export function parseOAuthCookie(value: string | undefined): { state: string; verifier: string; userId: string } | null {
  const parts = (value ?? "").split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[\w-]{1,128}$/.test(part))) return null;
  const [state, verifier, userId] = parts;
  return { state, verifier, userId };
}

/** Bandingkan `state` tanpa membocorkan panjang kecocokan lewat waktu. */
export function sameState(expected: string, received: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}
