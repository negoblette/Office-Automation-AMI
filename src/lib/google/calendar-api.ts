// Panggilan ke Google untuk Workload (2026-12-17) — HANYA dipakai worker; aplikasi web tidak punya akses internet di
// produksi. Tanpa library: OAuth 2.0 & Calendar API v3 lewat fetch. Isi respons = data luar yang tidak dipercaya: alamat
// tetap HTTPS ke Google, tanpa pengalihan, batas waktu & ukuran, bentuk dicek zod per item (item aneh dilewati).
import { z } from "zod";
import { GoogleAccessRevokedError, GoogleError } from "./errors";
import { CALENDAR_SCOPE, googleRedirectUri } from "./oauth";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const TIMEOUT_MS = 20_000;
const MAX_RESPONSE_CHARS = 10_000_000;
const MAX_CALENDARS = 500;
/** Lebih dari ini dalam satu jangkauan sinkron → kalender dianggap tidak wajar untuk Workload, sinkronnya dihentikan. */
export const MAX_EVENTS_PER_CALENDAR = 20_000;

function clientCredentials() {
  const id = process.env.GOOGLE_CLIENT_ID?.trim();
  const secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!id || !secret) throw new GoogleError("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET di worker belum diisi");
  return { id, secret };
}

/** Baca isi respons dengan batas ukuran (tidak menampung seluruh isi dulu baru dicek). */
async function readLimited(response: Response): Promise<string> {
  if (Number(response.headers.get("content-length") ?? 0) > MAX_RESPONSE_CHARS) throw new GoogleError("Respons Google terlalu besar");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > MAX_RESPONSE_CHARS) {
      await reader.cancel();
      throw new GoogleError("Respons Google terlalu besar");
    }
  }
  return text + decoder.decode();
}

type GoogleResponse = { status: number; body: unknown };

async function request(url: string, init: RequestInit, what: string): Promise<GoogleResponse> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new GoogleError(`Google tidak bisa dihubungi saat ${what} (jaringan / timeout)`);
  }
  const text = await readLimited(response);
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    if (response.ok) throw new GoogleError(`Google mengirim jawaban yang tidak dikenali saat ${what}`);
  }
  return { status: response.status, body };
}

/** Kode error OAuth ("invalid_grant", …) dari endpoint token. */
const oauthError = (body: unknown) => z.object({ error: z.string() }).safeParse(body).data?.error ?? null;

const tokenSchema = z.object({
  access_token: z.string().min(1).max(4096),
  refresh_token: z.string().min(1).max(4096).optional(),
  scope: z.string().max(2000).optional(),
});

const hasCalendarScope = (scope: string | undefined) => (scope ?? "").split(" ").includes(CALENDAR_SCOPE);

const form = (values: Record<string, string>): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(values),
});

/** Tukar kode dari Google (sekali pakai, berlaku ±10 menit) dengan token. */
export async function exchangeCode(input: { code: string; verifier: string }): Promise<{ accessToken: string; refreshToken: string }> {
  const { id, secret } = clientCredentials();
  const { status, body } = await request(
    TOKEN_URL,
    form({ code: input.code, code_verifier: input.verifier, client_id: id, client_secret: secret, redirect_uri: googleRedirectUri(), grant_type: "authorization_code" }),
    "menukar kode",
  );
  if (status !== 200) {
    const error = oauthError(body);
    if (error === "invalid_grant") throw new GoogleError("Kode dari Google sudah kedaluwarsa atau sudah dipakai — klik Hubungkan lagi");
    if (error === "invalid_client" || error === "unauthorized_client") throw new GoogleError("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET di worker tidak cocok");
    if (error === "redirect_uri_mismatch") throw new GoogleError("APP_URL tidak sama dengan Authorized redirect URI di Google Cloud");
    throw new GoogleError(`Google menolak penukaran kode (HTTP ${status})`);
  }
  const tokens = tokenSchema.safeParse(body);
  if (!tokens.success) throw new GoogleError("Google mengirim token yang tidak dikenali");
  if (!hasCalendarScope(tokens.data.scope)) {
    throw new GoogleError("Izin melihat kalender tidak dicentang saat masuk Google — klik Hubungkan lagi dan centang izinnya");
  }
  if (!tokens.data.refresh_token) throw new GoogleError("Google tidak memberi akses jangka panjang — klik Hubungkan lagi");
  return { accessToken: tokens.data.access_token, refreshToken: tokens.data.refresh_token };
}

/** Token akses baru (berlaku ±1 jam) dari refresh token. */
export async function refreshAccessToken(refreshToken: string): Promise<string> {
  const { id, secret } = clientCredentials();
  const { status, body } = await request(TOKEN_URL, form({ refresh_token: refreshToken, client_id: id, client_secret: secret, grant_type: "refresh_token" }), "memperbarui akses");
  if (status !== 200) {
    if (oauthError(body) === "invalid_grant") {
      throw new GoogleAccessRevokedError("Akses Google sudah dicabut atau kedaluwarsa — hubungkan ulang di Setting → Engineer");
    }
    throw new GoogleError(`Google menolak memperbarui akses (HTTP ${status})`);
  }
  const tokens = tokenSchema.safeParse(body);
  if (!tokens.success) throw new GoogleError("Google mengirim token yang tidak dikenali");
  if (tokens.data.scope !== undefined && !hasCalendarScope(tokens.data.scope)) {
    throw new GoogleAccessRevokedError("Izin melihat kalender sudah dicabut — hubungkan ulang di Setting → Engineer");
  }
  return tokens.data.access_token;
}

/** Cabut refresh token di Google (saat diputuskan / ganti akun). Gagal tidak menghentikan apa pun. */
export async function revokeToken(token: string): Promise<boolean> {
  const { status } = await request(REVOKE_URL, form({ token }), "mencabut akses");
  return status === 200;
}

async function getJson(url: string, accessToken: string, what: string): Promise<GoogleResponse> {
  return request(url, { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } }, what);
}

function failure(status: number, what: string): GoogleError {
  if (status === 401) return new GoogleAccessRevokedError("Akses Google ditolak — hubungkan ulang di Setting → Engineer");
  if (status === 403 || status === 404) return new GoogleError(`Tidak bisa ${what}: tidak dibagikan lagi ke akun ini atau sudah dihapus`);
  if (status === 429) return new GoogleError(`Google membatasi permintaan saat ${what} — dicoba lagi di sinkron berikutnya`);
  return new GoogleError(`Google gagal saat ${what} (HTTP ${status})`);
}

/** Email akun Google yang baru dihubungkan. */
export async function fetchAccountEmail(accessToken: string): Promise<string> {
  const { status, body } = await getJson(USERINFO_URL, accessToken, "membaca akun");
  if (status !== 200) throw failure(status, "membaca akun");
  const email = z.object({ email: z.email().max(254) }).safeParse(body);
  if (!email.success) throw new GoogleError("Google tidak memberi email akun — pastikan izin email dicentang");
  return email.data.email.toLowerCase();
}

export type GoogleCalendarItem = { id: string; name: string; color: string | null };

const calendarListSchema = z.object({
  items: z.array(z.unknown()).max(MAX_CALENDARS).default([]),
  nextPageToken: z.string().max(2000).optional(),
});
const calendarSchema = z.object({
  id: z.string().min(1).max(1024),
  summary: z.string().max(500).optional(),
  summaryOverride: z.string().max(500).optional(),
  backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

/** Semua kalender yang bisa DIBACA isinya oleh akun itu (termasuk yang disembunyikan dari daftar di Google Calendar). */
export async function listCalendars(accessToken: string): Promise<GoogleCalendarItem[]> {
  const calendars: GoogleCalendarItem[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(`${CALENDAR_API}/users/me/calendarList`);
    url.search = new URLSearchParams({
      minAccessRole: "reader",
      showHidden: "true",
      maxResults: "250",
      fields: "items(id,summary,summaryOverride,backgroundColor),nextPageToken",
      ...(pageToken ? { pageToken } : {}),
    }).toString();
    const { status, body } = await getJson(url.toString(), accessToken, "membaca daftar kalender");
    if (status !== 200) throw failure(status, "membaca daftar kalender");
    const page = calendarListSchema.safeParse(body);
    if (!page.success) throw new GoogleError("Daftar kalender dari Google tidak dikenali");
    for (const raw of page.data.items) {
      const item = calendarSchema.safeParse(raw);
      if (!item.success) continue;
      calendars.push({ id: item.data.id, name: cleanText(item.data.summaryOverride ?? item.data.summary ?? item.data.id, 200) || item.data.id, color: item.data.backgroundColor ?? null });
    }
    if (calendars.length > MAX_CALENDARS) throw new GoogleError("Kalender di akun Google terlalu banyak");
    pageToken = page.data.nextPageToken;
  } while (pageToken);
  return calendars;
}

const timeSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTime: z.string().max(40).optional(),
});

const eventSchema = z.object({
  id: z.string().min(1).max(1024),
  etag: z.string().max(200).optional(),
  status: z.string().max(20).optional(),
  summary: z.string().max(5000).optional(),
  start: timeSchema,
  end: timeSchema,
  transparency: z.string().max(20).optional(),
  visibility: z.string().max(20).optional(),
  colorId: z.string().max(10).optional(),
  eventType: z.string().max(40).optional(),
  creator: z.object({ email: z.string().max(254).optional() }).optional(),
  attendees: z
    .array(z.object({ email: z.string().max(254).optional(), responseStatus: z.string().max(20).optional(), resource: z.boolean().optional() }))
    .max(1000)
    .optional(),
});

export type GoogleEvent = z.infer<typeof eventSchema>;

const eventPageSchema = z.object({
  items: z.array(z.unknown()).max(2500).default([]),
  nextPageToken: z.string().max(2000).optional(),
});

/**
 * Agenda yang bersinggungan dengan [timeMin, timeMax), agenda berulang dipecah per kejadian, yang dibatalkan tidak ikut.
 * Hanya isian yang dipakai yang diminta (`fields`). Item yang bentuknya aneh dilewati.
 */
export async function listEvents(accessToken: string, calendarId: string, range: { timeMin: Date; timeMax: Date }): Promise<GoogleEvent[]> {
  const events: GoogleEvent[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(`${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`);
    url.search = new URLSearchParams({
      singleEvents: "true",
      showDeleted: "false",
      timeMin: range.timeMin.toISOString(),
      timeMax: range.timeMax.toISOString(),
      timeZone: "Asia/Jakarta",
      maxResults: "2500",
      fields: "items(id,etag,status,summary,start,end,transparency,visibility,colorId,eventType,creator(email),attendees(email,responseStatus,resource)),nextPageToken",
      ...(pageToken ? { pageToken } : {}),
    }).toString();
    const { status, body } = await getJson(url.toString(), accessToken, "membaca agenda");
    if (status !== 200) throw failure(status, "membaca agenda kalender ini");
    const page = eventPageSchema.safeParse(body);
    if (!page.success) throw new GoogleError("Agenda dari Google tidak dikenali");
    for (const raw of page.data.items) {
      const event = eventSchema.safeParse(raw);
      if (event.success) events.push(event.data);
    }
    if (events.length > MAX_EVENTS_PER_CALENDAR) throw new GoogleError(`Agenda di kalender ini lebih dari ${MAX_EVENTS_PER_CALENDAR} — sinkron dihentikan`);
    pageToken = page.data.nextPageToken;
  } while (pageToken);
  return events;
}

/** Teks dari Google untuk disimpan / ditampilkan: tanpa karakter kontrol, spasi dirapikan, dipotong. */
export function cleanText(value: string, max: number): string {
  return [...value]
    .map((char) => {
      const code = char.charCodeAt(0);
      return code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029 ? " " : char;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
