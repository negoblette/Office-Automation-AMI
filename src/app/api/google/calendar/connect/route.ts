import { getReadyUser } from "@/lib/auth/guards";
import { createOAuthRequest, googleAuthUrl, googleClientId } from "@/lib/google/oauth";
import { googleRedirect, settingRedirect } from "@/lib/google/setting-url";
import { textResponse } from "@/lib/xlsx-response";

/**
 * Admin: mulai menghubungkan akun Google untuk Workload (Setting → Engineer, 2026-12-17). Membuat `state` + PKCE, menyimpannya
 * di cookie sementara, lalu mengalihkan ke halaman masuk Google (izin hanya baca kalender).
 */
export async function GET() {
  const user = await getReadyUser();
  if (!user) return textResponse("Silakan login terlebih dahulu", 401);
  if (user.role !== "ADMIN") return textResponse("Hanya Admin yang bisa menghubungkan Google Calendar", 403);
  const clientId = googleClientId();
  if (!clientId) return settingRedirect("belum-diatur");
  const request = createOAuthRequest(user.id);
  return googleRedirect(googleAuthUrl({ clientId, state: request.state, challenge: request.challenge }), request.cookie);
}
