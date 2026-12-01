"use client";

import { Check, CircleDot, Loader2, Mail, MapPin, Pencil, Phone, Plus, Presentation, Trash2, Users, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Controller, useFormContext, useWatch } from "react-hook-form";
import { DateInputField, SelectInputField, TextareaField, TextInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { fieldDescriptionId, FormField } from "@/components/form/form-field";
import { SelectField } from "@/components/form/select-field";
import { useFeedback } from "@/components/shared/feedback";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SalesActivityType } from "@/generated/prisma/enums";
import { formatDate, formatDateTime, formatTime, toJakartaIsoDate } from "@/lib/format";
import { isActivityOverdue, SALES_ACTIVITY_STATUS_LABEL, SALES_ACTIVITY_STATUS_VARIANT, SALES_ACTIVITY_TYPE_LABEL } from "@/lib/sales";
import type { ActivityFormOptions, ActivityRow } from "@/lib/services/sales-activity";
import { cn } from "@/lib/utils";
import { completeActivitySchema, salesActivitySchema } from "@/lib/validators/sales";
import { cancelActivityAction, completeActivityAction, deleteActivityAction, saveActivityAction } from "./actions";

const TYPE_ICON: Record<SalesActivityType, LucideIcon> = {
  CALL: Phone,
  MEETING: Users,
  VISIT: MapPin,
  EMAIL: Mail,
  DEMO: Presentation,
  OTHER: CircleDot,
};

const typeOptions = (Object.keys(SALES_ACTIVITY_TYPE_LABEL) as SalesActivityType[]).map((type) => ({ value: type, label: SALES_ACTIVITY_TYPE_LABEL[type] }));
const statusOptions = [
  { value: "PLANNED", label: "Rencana (belum dilakukan)" },
  { value: "DONE", label: "Selesai (sudah dilakukan)" },
];
const NONE = "__none__";

export type ActivityPrefill = { customerId?: string; contactId?: string; opportunityId?: string };

/** Customer → contact & opportunity disaring per customer; memilih opportunity mengisi contact-nya bila contact kosong. */
function ActivityFields({ options }: { options: ActivityFormOptions }) {
  const form = useFormContext();
  const customerId = useWatch({ control: form.control, name: "customerId" }) as string;
  const status = useWatch({ control: form.control, name: "status" }) as string;
  const contacts = options.contacts.filter((c) => c.customerId === customerId);
  const opportunities = options.opportunities.filter((o) => o.customerId === customerId);
  const errors = form.formState.errors as Record<string, { message?: string } | undefined>;

  const optionalSelect = (name: "contactId" | "opportunityId", list: { value: string; label: string }[], emptyLabel: string, onPick?: (value: string) => void) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <SelectField
          id={name}
          options={[{ value: NONE, label: emptyLabel }, ...list]}
          value={(field.value as string) || NONE}
          disabled={!customerId}
          aria-invalid={errors[name] ? true : undefined}
          aria-describedby={fieldDescriptionId(name)}
          onChange={(value) => {
            const next = value === NONE || !value ? "" : value;
            field.onChange(next);
            onPick?.(next);
          }}
        />
      )}
    />
  );

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectInputField name="type" label="Jenis" required options={typeOptions} />
        <SelectInputField name="status" label="Status" required options={statusOptions} />
      </div>
      <TextInputField name="subject" label="Judul" required placeholder="mis. Presentasi solusi backup ke tim IT" autoComplete="off" />
      <div className="grid gap-4 sm:grid-cols-2">
        <DateInputField name="date" label="Tanggal" required />
        <TextInputField name="time" label="Jam" type="time" required />
      </div>
      <FormField label="Customer" htmlFor="customerId" required error={errors.customerId?.message}>
        <Controller
          control={form.control}
          name="customerId"
          render={({ field }) => (
            <SelectField
              id="customerId"
              options={options.customers}
              value={(field.value as string) || null}
              placeholder="Pilih customer…"
              aria-invalid={errors.customerId ? true : undefined}
              aria-describedby={fieldDescriptionId("customerId")}
              onChange={(value) => {
                if ((value ?? "") !== field.value) {
                  form.setValue("contactId", "");
                  form.setValue("opportunityId", "");
                }
                field.onChange(value ?? "");
              }}
            />
          )}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Contact" htmlFor="contactId" error={errors.contactId?.message} hint={!customerId ? "Pilih customer dulu" : undefined}>
          {optionalSelect("contactId", contacts, "Tanpa contact")}
        </FormField>
        <FormField label="Opportunity" htmlFor="opportunityId" error={errors.opportunityId?.message} hint={!customerId ? "Pilih customer dulu" : undefined}>
          {optionalSelect("opportunityId", opportunities, "Tanpa opportunity", (value) => {
            const contactId = options.opportunities.find((o) => o.value === value)?.contactId;
            if (contactId && !form.getValues("contactId") && contacts.some((c) => c.value === contactId)) form.setValue("contactId", contactId);
          })}
        </FormField>
      </div>
      {options.owners && <SelectInputField name="ownerId" label="Sales pemilik" required options={options.owners} />}
      <TextareaField name="notes" label="Agenda / catatan" rows={2} />
      {status === "DONE" && <TextareaField name="result" label="Hasil aktivitas" required rows={3} placeholder="mis. Customer minta penawaran revisi minggu depan" />}
    </>
  );
}

/** Tambah / ubah aktivitas. `prefill` dari halaman contact/opportunity mengisi customer, contact, dan opportunity. */
export function ActivityDialog({
  activity,
  options,
  prefill,
  defaultOwnerId,
  trigger,
}: {
  activity?: ActivityRow;
  options: ActivityFormOptions;
  prefill?: ActivityPrefill;
  defaultOwnerId?: string;
  trigger?: React.ReactElement;
}) {
  const nextHour = useMemo(() => {
    const hour = Math.min(new Date().getHours() + 1, 23);
    return `${String(hour).padStart(2, "0")}:00`;
  }, []);
  return (
    <FormDialog
      wide
      trigger={
        trigger ??
        (activity ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Ubah ${activity.subject}`} title="Ubah">
            <Pencil />
          </Button>
        ) : (
          <Button size="lg">
            <Plus aria-hidden /> Tambah Aktivitas
          </Button>
        ))
      }
      title={activity ? "Ubah Aktivitas" : "Tambah Aktivitas"}
      description={activity ? undefined : "Rencana yang lewat waktunya ditandai terlambat sampai diisi hasilnya."}
      schema={salesActivitySchema}
      defaults={{
        type: activity?.type ?? "VISIT",
        subject: activity?.subject ?? "",
        date: activity?.date ?? toJakartaIsoDate(),
        time: activity?.time ?? nextHour,
        customerId: activity?.customer.id ?? prefill?.customerId ?? "",
        contactId: activity?.contact?.id ?? prefill?.contactId ?? "",
        opportunityId: activity?.opportunity?.id ?? prefill?.opportunityId ?? "",
        ownerId: activity?.ownerId ?? defaultOwnerId ?? "",
        status: activity?.status === "DONE" ? "DONE" : "PLANNED",
        notes: activity?.notes ?? "",
        result: activity?.result ?? "",
      }}
      submitLabel="Simpan"
      successMessage={activity ? "Aktivitas diperbarui" : "Aktivitas ditambahkan"}
      action={(values) => saveActivityAction(activity?.id ?? null, values)}
    >
      <ActivityFields options={options} />
    </FormDialog>
  );
}

function CompleteActivityDialog({ activity }: { activity: ActivityRow }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm">
          <Check aria-hidden /> Selesai
        </Button>
      }
      title="Tandai Selesai"
      description={activity.subject}
      schema={completeActivitySchema}
      defaults={{ result: "" }}
      submitLabel="Simpan Hasil"
      successMessage="Aktivitas ditandai selesai"
      action={(values) => completeActivityAction(activity.id, values)}
    >
      <TextareaField name="result" label="Hasil aktivitas" required rows={4} placeholder="mis. Customer setuju demo lanjutan, minta penawaran 3 unit" />
    </FormDialog>
  );
}

function RowAction({ label, icon: Icon, tone, run, confirmTitle }: { label: string; icon: LucideIcon; tone?: "danger"; run: () => Promise<{ ok: boolean; error?: string }>; confirmTitle: string }) {
  const router = useRouter();
  const { confirm, notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      disabled={pending}
      onClick={async () => {
        if (!(await confirm({ title: confirmTitle, confirmLabel: label, tone }))) return;
        startTransition(async () => {
          const result = await run();
          if (result.ok) {
            notify(`${label} berhasil`);
            router.refresh();
          } else notify(result.error ?? "Gagal", "danger");
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Icon />}
    </Button>
  );
}

function ActivityItem({ activity, options, showOwner, now }: { activity: ActivityRow; options: ActivityFormOptions; showOwner: boolean; now: Date }) {
  const Icon = TYPE_ICON[activity.type];
  const overdue = isActivityOverdue(activity, now);
  const linkOrText = (item: { id: string; label: string; deletedAt: Date | null } | null, href: string) =>
    item ? (
      item.deletedAt ? (
        <span>{item.label}</span>
      ) : (
        <Link href={href} className="hover:underline">
          {item.label}
        </Link>
      )
    ) : null;

  return (
    <li className={cn("flex gap-3 px-4 py-4 sm:px-5", activity.status === "CANCELLED" && "opacity-60")}>
      <span
        className={cn(
          "mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl",
          overdue ? "bg-red-soft text-red-deep" : activity.status === "DONE" ? "bg-green-soft text-green-deep" : "bg-panel text-ink-2",
        )}
        title={SALES_ACTIVITY_TYPE_LABEL[activity.type]}
      >
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="font-semibold">{activity.subject}</p>
          {overdue ? (
            <StatusBadge variant="danger">Terlambat</StatusBadge>
          ) : (
            <StatusBadge variant={SALES_ACTIVITY_STATUS_VARIANT[activity.status]}>{SALES_ACTIVITY_STATUS_LABEL[activity.status]}</StatusBadge>
          )}
        </div>
        <p className={cn("text-sm", overdue ? "font-semibold text-danger" : "text-muted-foreground")}>
          {SALES_ACTIVITY_TYPE_LABEL[activity.type]} · {formatDate(activity.scheduledAt, "weekday")}, {formatTime(activity.scheduledAt)}
          {showOwner && ` · ${activity.ownerName}`}
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-2 text-sm text-ink-2">
          <span>{activity.customer.name}</span>
          {activity.contact && <span>· {linkOrText({ id: activity.contact.id, label: activity.contact.fullName, deletedAt: activity.contact.deletedAt }, `/sales/contact/${activity.contact.id}`)}</span>}
          {activity.opportunity && (
            <span>
              · {linkOrText({ id: activity.opportunity.id, label: activity.opportunity.name, deletedAt: activity.opportunity.deletedAt }, `/sales/opportunity/${activity.opportunity.id}`)}
            </span>
          )}
        </p>
        {activity.notes && <p className="mt-1.5 text-sm whitespace-pre-line text-muted-foreground">{activity.notes}</p>}
        {activity.result && (
          <p className="mt-1.5 rounded-lg bg-green-soft/60 px-3 py-2 text-sm whitespace-pre-line text-foreground">
            <span className="font-semibold">Hasil: </span>
            {activity.result}
            {activity.completedAt && <span className="block text-xs text-muted-foreground">Dicatat {formatDateTime(activity.completedAt)}</span>}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-start">
        {activity.status === "PLANNED" && <CompleteActivityDialog activity={activity} />}
        <div className="flex">
          <ActivityDialog activity={activity} options={options} />
          {activity.status === "PLANNED" && <RowAction label="Batalkan" icon={X} confirmTitle={`Batalkan "${activity.subject}"?`} run={() => cancelActivityAction(activity.id)} />}
          <RowAction label="Hapus" icon={Trash2} tone="danger" confirmTitle={`Hapus aktivitas "${activity.subject}"?`} run={() => deleteActivityAction(activity.id)} />
        </div>
      </div>
    </li>
  );
}

const STATUS_FILTER = [
  { value: "OPEN", label: "Rencana" },
  { value: "DONE", label: "Selesai" },
  { value: "CANCELLED", label: "Batal" },
  { value: "ALL", label: "Semua status" },
];

/**
 * Daftar aktivitas (kartu). `filters` = pencarian + filter status/jenis/sales (halaman Aktivitas); tanpa itu dipakai
 * ringkas di halaman contact/opportunity.
 */
export function ActivityList({
  rows,
  options,
  filters = false,
  emptyText = "Belum ada aktivitas.",
}: {
  rows: ActivityRow[];
  options: ActivityFormOptions;
  filters?: boolean;
  emptyText?: string;
}) {
  const [now] = useState(() => new Date());
  const [status, setStatus] = useState(filters ? "OPEN" : "ALL");
  const [type, setType] = useState("ALL");
  const [owner, setOwner] = useState("ALL");
  const [query, setQuery] = useState("");
  const showOwner = Boolean(options.owners);

  const visible = rows.filter((row) => {
    if (status === "OPEN" && row.status !== "PLANNED") return false;
    if (status !== "OPEN" && status !== "ALL" && row.status !== status) return false;
    if (type !== "ALL" && row.type !== type) return false;
    if (owner !== "ALL" && row.ownerId !== owner) return false;
    const text = `${row.subject} ${row.customer.name} ${row.contact?.fullName ?? ""} ${row.opportunity?.name ?? ""} ${row.notes ?? ""} ${row.result ?? ""}`.toLowerCase();
    return !query.trim() || text.includes(query.trim().toLowerCase());
  });

  return (
    <div className="flex flex-col gap-3">
      {filters && (
        <div className="flex flex-wrap gap-2">
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari judul, customer, contact, hasil…" className="w-full sm:w-72" aria-label="Cari aktivitas" />
          <SelectField options={STATUS_FILTER} value={status} onChange={(value) => setStatus(value ?? "OPEN")} className="w-40" aria-label="Filter status" />
          <SelectField options={[{ value: "ALL", label: "Semua jenis" }, ...typeOptions]} value={type} onChange={(value) => setType(value ?? "ALL")} className="w-44" aria-label="Filter jenis" />
          {options.owners && (
            <SelectField options={[{ value: "ALL", label: "Semua sales" }, ...options.owners]} value={owner} onChange={(value) => setOwner(value ?? "ALL")} className="w-48" aria-label="Filter sales" />
          )}
        </div>
      )}
      {visible.length === 0 ? (
        <p className="rounded-2xl bg-card px-5 py-8 text-center text-sm text-muted-foreground shadow-card">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-border rounded-2xl bg-card shadow-card">
          {visible.map((activity) => (
            <ActivityItem key={activity.id} activity={activity} options={options} showOwner={showOwner} now={now} />
          ))}
        </ul>
      )}
    </div>
  );
}
