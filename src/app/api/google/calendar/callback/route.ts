import type { NextRequest } from "next/server";
import { getReadyUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { OAUTH_COOKIE, parseOAuthCookie, sameState } from "@/lib/google/oauth";
import { settingRedirect } from "@/lib/google/setting-url";
import { enqueueJob } from "@/lib/mail/queue";
import { CALENDAR_CONNECT_QUEUE, type CalendarConnectJob, markConnecting, recordConnectFailure } from "@/lib/services/workload-calendar";
import { textResponse } from "@/lib/xlsx-response";

/** Kode otorisasi Google: huruf, angka, dan beberapa tanda baca saja. */
const CODE = /^[\w\-./~]{10,512}$/;

/**
 * Kembali dari halaman masuk Google (2026-12-17). `state` harus sama dengan cookie yang dibuat untuk Admin yang SAMA (cegah
 * CSRF / kode dari sesi lain). Kodenya tidak ditukar di sini — aplikasi web tidak punya akses internet & rahasia Google —
 * melainkan dikirim ke worker (`calendar.connect`); Setting menampilkan "Sedang menghubungkan" sampai worker selesai.
 */
export async function GET(request: NextRequest) {
  const user = await getReadyUser();
  if (!user) return textResponse("Silakan login terlebih dahulu", 401);
  if (user.role !== "ADMIN") return textResponse("Hanya Admin yang bisa menghubungkan Google Calendar", 403);

  const stored = parseOAuthCookie(request.cookies.get(OAUTH_COOKIE)?.value);
  const params = request.nextUrl.searchParams;
  if (!stored || stored.userId !== user.id || !sameState(stored.state, params.get("state") ?? "")) return settingRedirect("tidak-valid");

  if (params.has("error")) {
    await recordConnectFailure(prisma, user.id, params.get("error") === "access_denied" ? "Dibatalkan di halaman Google" : "Google menolak permintaan masuk");
    return settingRedirect("dibatalkan");
  }
  const code = params.get("code") ?? "";
  if (!CODE.test(code)) return settingRedirect("tidak-valid");

  await markConnecting(prisma, user.id);
  const job: CalendarConnectJob = { code, verifier: stored.verifier, requestedBy: user.id, requestedAt: new Date().toISOString() };
  try {
    await enqueueJob(CALENDAR_CONNECT_QUEUE, job);
  } catch (error) {
    console.error("[calendar.connect] gagal masuk antrian", error);
    await recordConnectFailure(prisma, user.id, "Gagal mengirim ke worker — pastikan worker berjalan, lalu hubungkan lagi");
    return settingRedirect("gagal");
  }
  return settingRedirect("menghubungkan");
}
