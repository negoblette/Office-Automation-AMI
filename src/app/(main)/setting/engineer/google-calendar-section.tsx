import { Link2, Loader2 } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import type { ConnectStatus } from "@/lib/google/setting-url";
import { formatDateTime } from "@/lib/format";
import type { CalendarSettings } from "@/lib/services/workload-calendar";
import { cn } from "@/lib/utils";
import { CALENDAR_DETAIL_LABEL, CALENDAR_OWNER_RULE_LABEL } from "@/lib/validators/workload";
import { CalendarRuleDialog, DisconnectButton, RefreshWhileConnecting, SyncNowButton } from "./google-calendar-controls";

const CONNECT_PATH = "/api/google/calendar/connect";
const TH = "px-3 py-2 text-left font-semibold";
const TD = "px-3 py-2.5 align-top";

/** Pesan sekali tampil setelah kembali dari Google; selebihnya status dibaca dari database. */
const FLASH: Partial<Record<ConnectStatus, string>> = {
  "tidak-valid": "Permintaan tidak valid atau sudah kedaluwarsa — klik Hubungkan lagi.",
};

function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
      {children}
    </p>
  );
}

/** Setting → Engineer → Google Calendar (Workload, 2026-12-17): akun yang dihubungkan, kalender yang dibaca & aturannya. */
export function GoogleCalendarSection({ settings, status }: { settings: CalendarSettings; status: ConnectStatus | null }) {
  const { configured, connection, calendars, engineers } = settings;
  const connected = Boolean(connection?.connected);
  const flash = status ? FLASH[status] : undefined;

  return (
    <section id="google-calendar" className="flex scroll-mt-24 flex-col gap-4 rounded-2xl bg-card p-5 shadow-card sm:p-6" aria-labelledby="google-calendar-title">
      <RefreshWhileConnecting active={Boolean(connection?.connecting)} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="google-calendar-title" className="font-semibold">
            Google Calendar (Workload)
          </h2>
          {connected ? (
            <>
              <p className="mt-1 text-lg font-semibold break-all">{connection!.email}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Dihubungkan {connection!.connectedByName ?? "Admin"} · {formatDateTime(connection!.connectedAt)} · hanya baca
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {connection!.lastSyncAt ? `Sinkron terakhir ${formatDateTime(connection!.lastSyncAt)}` : "Belum pernah sinkron"} · otomatis tiap menit
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">Belum ada akun Google yang dihubungkan.</p>
          )}
        </div>
        {configured && !connection?.connecting && (
          <div className="flex flex-wrap gap-2">
            {connected && <SyncNowButton />}
            <a href={CONNECT_PATH} className={buttonVariants({ variant: connected ? "outline" : "default", size: "lg" })}>
              <Link2 aria-hidden /> {connected ? "Ganti akun" : "Hubungkan Google"}
            </a>
            {connection && <DisconnectButton email={connection.email} />}
          </div>
        )}
      </div>

      {!configured && <p className="text-sm text-muted-foreground">Belum diatur di server (GOOGLE_CLIENT_ID kosong) — diisi Tim IT, lihat docs/07-DEPLOYMENT.md §4.6.</p>}
      {connection?.connecting && (
        <p role="status" className="flex items-center gap-2 text-sm font-semibold">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Sedang menghubungkan akun Google…
        </p>
      )}
      {flash && <ErrorBox>{flash}</ErrorBox>}
      {!connection?.connecting && connection?.stalled && <ErrorBox>Worker tidak menyelesaikan penghubungan — pastikan worker berjalan, lalu hubungkan lagi.</ErrorBox>}
      {!connection?.connecting && connection?.lastError && (
        <ErrorBox>
          {connection.lastError}
          {connection.lastErrorAt && <span className="text-xs"> · sejak {formatDateTime(connection.lastErrorAt)}</span>}
        </ErrorBox>
      )}

      {connected &&
        (calendars.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada kalender yang terlihat. Bagikan kalender tim ke {connection!.email} dengan izin &quot;Lihat semua detail acara&quot;, lalu Sinkron sekarang.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-xs text-muted-foreground uppercase">
                <tr className="border-b border-border">
                  <th className={TH}>Kalender</th>
                  <th className={TH}>Dibaca</th>
                  <th className={TH}>Pemilik agenda</th>
                  <th className={TH}>Ditampilkan</th>
                  <th className={cn(TH, "text-right")} title="Agenda yang tersimpan di aplikasi">
                    Agenda
                  </th>
                  <th className={TH}>Sinkron</th>
                  <th className={TH}>
                    <span className="sr-only">Aksi</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {calendars.map((calendar) => (
                  <tr key={calendar.id}>
                    <td className={TD}>
                      <span className="flex items-start gap-2">
                        <span className="mt-1 size-3 shrink-0 rounded-[3px] bg-ink-3" style={calendar.color ? { backgroundColor: calendar.color } : undefined} aria-hidden />
                        <span className="min-w-0 break-words">
                          {calendar.name}
                          {!calendar.available && <span className="block text-xs text-danger">Tidak terlihat lagi oleh akun ini</span>}
                        </span>
                      </span>
                    </td>
                    <td className={TD}>
                      <StatusBadge variant={calendar.enabled ? "success" : "neutral"}>{calendar.enabled ? "Ya" : "Tidak"}</StatusBadge>
                    </td>
                    <td className={TD}>
                      {CALENDAR_OWNER_RULE_LABEL[calendar.ownerRule]}
                      {calendar.ownerName && <span className="block text-xs text-muted-foreground">{calendar.ownerName}</span>}
                    </td>
                    <td className={TD}>{CALENDAR_DETAIL_LABEL[calendar.showTitle ? "title" : "busy"]}</td>
                    <td className={cn(TD, "text-right tabular-nums")}>{calendar.enabled ? calendar.events : "—"}</td>
                    <td className={cn(TD, "text-xs")}>
                      {calendar.lastError ? (
                        <span className="text-danger">{calendar.lastError}</span>
                      ) : calendar.enabled ? (
                        calendar.lastSyncAt ? (
                          formatDateTime(calendar.lastSyncAt)
                        ) : (
                          <span className="text-muted-foreground">Menunggu sinkron</span>
                        )
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={cn(TD, "text-right")}>
                      <CalendarRuleDialog calendar={calendar} engineers={engineers} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  );
}
