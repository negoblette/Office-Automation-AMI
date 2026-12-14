import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

type JobEventRow = {
  key: string;
  at: Date;
  actor: string | null;
  text: string;
  tone: "default" | "success" | "danger";
  /** Diisi bila daftarnya memuat beberapa pekerjaan (Dashboard). */
  job?: { id: string; title: string };
};

const TONE = { default: "border-border", success: "border-success", danger: "border-danger" } as const;

/** Riwayat pekerjaan, terbaru di atas. */
export function JobEventList({ events }: { events: JobEventRow[] }) {
  return (
    <ol className="flex flex-col gap-3">
      {events.map((event) => (
        <li key={event.key} className={cn("flex flex-col gap-0.5 border-l-2 pl-4", TONE[event.tone])}>
          {event.job && (
            <Link href={`/engineer/pekerjaan/${event.job.id}`} className="self-start text-sm font-semibold hover:underline">
              {event.job.title}
            </Link>
          )}
          <p className="text-sm break-words">
            {event.actor && <span className="font-semibold">{event.actor} </span>}
            {event.text}
          </p>
          <p className="text-xs text-muted-foreground">{formatDateTime(event.at)}</p>
        </li>
      ))}
    </ol>
  );
}
