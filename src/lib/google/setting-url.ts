// Alamat & cookie untuk alur "Hubungkan Google" (Workload, 2026-12-17), dipakai route /api/google/calendar/*.
import { NextResponse } from "next/server";
import { OAUTH_COOKIE, OAUTH_COOKIE_MAX_AGE, OAUTH_COOKIE_PATH } from "./oauth";

/** Status yang dibawa kembali ke Setting → Engineer (`?google=`). */
export const CONNECT_STATUSES = ["menghubungkan", "dibatalkan", "tidak-valid", "gagal", "belum-diatur"] as const;
export type ConnectStatus = (typeof CONNECT_STATUSES)[number];

const appUrl = () => new URL(process.env.APP_URL || "http://localhost:3000");

/** Cookie `Secure` bila aplikasi dibuka lewat HTTPS (produksi). */
const secureCookie = () => appUrl().protocol === "https:";

export function settingRedirect(status: ConnectStatus): NextResponse {
  const response = NextResponse.redirect(new URL(`/setting/engineer?google=${status}#google-calendar`, appUrl()), 303);
  // Cookie pengikat sekali pakai: selalu dihapus saat kembali ke Setting.
  response.cookies.set(OAUTH_COOKIE, "", { httpOnly: true, secure: secureCookie(), sameSite: "lax", path: OAUTH_COOKIE_PATH, maxAge: 0 });
  return response;
}

export function googleRedirect(url: string, cookie: string): NextResponse {
  const response = NextResponse.redirect(url, 303);
  // SameSite=Lax: ikut terkirim saat Google mengalihkan kembali (navigasi GET), tidak pada permintaan dari situs lain.
  response.cookies.set(OAUTH_COOKIE, cookie, { httpOnly: true, secure: secureCookie(), sameSite: "lax", path: OAUTH_COOKIE_PATH, maxAge: OAUTH_COOKIE_MAX_AGE });
  return response;
}
