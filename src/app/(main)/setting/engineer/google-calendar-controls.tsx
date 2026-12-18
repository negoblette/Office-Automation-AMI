"use client";

import { Loader2, RefreshCw, Settings2, Unplug } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { useWatch } from "react-hook-form";
import { CheckboxField, SelectInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { useFeedback } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import type { CalendarSettings } from "@/lib/services/workload-calendar";
import { CALENDAR_DETAIL_LABEL, CALENDAR_OWNER_RULE_LABEL, calendarRuleSchema } from "@/lib/validators/workload";
import { disconnectCalendarAction, saveCalendarRuleAction, syncCalendarsNowAction } from "./actions";

type Calendar = CalendarSettings["calendars"][number];
type Engineer = CalendarSettings["engineers"][number];

/** Selama worker menukar kode dari Google: muat ulang halaman tiap 3 detik (paling lama 3 menit). */
export function RefreshWhileConnecting({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > 180_000) clearInterval(timer);
      else router.refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [active, router]);
  return null;
}

export function SyncNowButton() {
  const router = useRouter();
  const { notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="lg"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await syncCalendarsNowAction();
          if (!result.ok) return notify(result.error, "danger");
          notify("Sinkron berjalan di latar — muat ulang halaman sebentar lagi");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />} Sinkron sekarang
    </Button>
  );
}

export function DisconnectButton({ email }: { email: string | null }) {
  const router = useRouter();
  const { confirm, notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="lg"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({
          title: "Putuskan akun Google?",
          description: `${email ?? "Akun ini"} tidak dibaca lagi. Daftar kalender, aturannya, dan semua salinan agenda dihapus dari aplikasi.`,
          confirmLabel: "Putuskan",
          tone: "danger",
        });
        if (!ok) return;
        startTransition(async () => {
          const result = await disconnectCalendarAction();
          if (!result.ok) return notify(result.error, "danger");
          notify(result.data.revoked ? "Akun Google diputuskan" : "Diputuskan. Cabut juga aksesnya di myaccount.google.com/permissions", result.data.revoked ? "success" : "info");
          router.refresh();
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Unplug aria-hidden />} Putuskan
    </Button>
  );
}

/** Pilih engineer hanya saat aturan "Seluruhnya milik satu engineer". */
function OwnerField({ engineers }: { engineers: Engineer[] }) {
  const rule = useWatch({ name: "ownerRule" });
  if (rule !== "FIXED") return null;
  return <SelectInputField name="ownerUserId" label="Engineer" required options={engineers.map((engineer) => ({ value: engineer.id, label: engineer.name }))} />;
}

export function CalendarRuleDialog({ calendar, engineers }: { calendar: Calendar; engineers: Engineer[] }) {
  const { notify } = useFeedback();
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm">
          <Settings2 aria-hidden /> Atur
        </Button>
      }
      title={calendar.name}
      description="Dimatikan → salinan agendanya dihapus dari aplikasi."
      schema={calendarRuleSchema}
      defaults={{
        enabled: calendar.enabled,
        ownerRule: calendar.ownerRule,
        ownerUserId: calendar.ownerUserId ?? "",
        detail: calendar.showTitle ? "title" : "busy",
      }}
      submitLabel="Simpan"
      successMessage={null}
      action={(values) => saveCalendarRuleAction(calendar.id, values)}
      onSuccess={({ queued }) => notify(queued ? "Tersimpan" : "Tersimpan. Sinkron gagal dijalankan — pastikan worker berjalan", queued ? "success" : "info")}
    >
      <CheckboxField name="enabled" label="Dibaca untuk Workload" className="sm:col-span-2" />
      <SelectInputField
        name="ownerRule"
        label="Pemilik agenda"
        required
        options={Object.entries(CALENDAR_OWNER_RULE_LABEL).map(([value, label]) => ({ value, label }))}
      />
      <OwnerField engineers={engineers} />
      <SelectInputField
        name="detail"
        label="Yang ditampilkan"
        required
        hint="Agenda bertanda pribadi selalu hanya jam sibuk."
        options={Object.entries(CALENDAR_DETAIL_LABEL).map(([value, label]) => ({ value, label }))}
      />
    </FormDialog>
  );
}
