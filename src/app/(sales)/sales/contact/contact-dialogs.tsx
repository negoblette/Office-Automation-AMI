"use client";

import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { SelectInputField, TextareaField, TextInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { useFeedback } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import type { SalesContactRow } from "@/lib/services/sales-contact";
import { salesContactSchema } from "@/lib/validators/sales";
import { deleteContactAction, saveContactAction } from "./actions";

type Option = { value: string; label: string };

/**
 * Tambah / ubah contact. `owners` hanya untuk Kepala Divisi Sales & Admin (memilih pemilik); staf Sales tidak melihat
 * pilihan ini — contact baru otomatis miliknya.
 */
export function ContactDialog({
  contact,
  customers,
  owners,
  defaultOwnerId,
  trigger,
  openAfterCreate = false,
}: {
  contact?: SalesContactRow;
  customers: Option[];
  owners?: Option[];
  defaultOwnerId?: string;
  trigger?: React.ReactElement;
  /** Setelah contact baru tersimpan, buka halaman detailnya. */
  openAfterCreate?: boolean;
}) {
  const router = useRouter();
  return (
    <FormDialog<typeof salesContactSchema, { id: string }>
      trigger={
        trigger ??
        (contact ? (
          <Button variant="outline" size="lg">
            <Pencil aria-hidden /> Ubah
          </Button>
        ) : (
          <Button size="lg">
            <Plus aria-hidden /> Tambah Contact
          </Button>
        ))
      }
      title={contact ? `Ubah ${contact.fullName}` : "Tambah Contact"}
      description={contact ? undefined : "Customer belum ada di daftar? Tambahkan dulu lewat tombol Tambah Customer."}
      schema={salesContactSchema}
      defaults={{
        customerId: contact?.customer.id ?? "",
        ownerId: contact?.ownerId ?? defaultOwnerId ?? "",
        fullName: contact?.fullName ?? "",
        position: contact?.position ?? "",
        department: contact?.department ?? "",
        phone: contact?.phone ?? "",
        email: contact?.email ?? "",
        notes: contact?.notes ?? "",
      }}
      submitLabel="Simpan"
      successMessage={contact ? "Contact diperbarui" : "Contact ditambahkan"}
      onSuccess={(data) => {
        if (!contact && openAfterCreate) router.push(`/sales/contact/${data.id}`);
      }}
      action={(values) => saveContactAction(contact?.id ?? null, values)}
    >
      <SelectInputField name="customerId" label="Customer" required options={customers} placeholder="Pilih customer…" />
      <TextInputField name="fullName" label="Nama contact" required autoComplete="off" />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInputField name="position" label="Jabatan" placeholder="mis. IT Manager" />
        <TextInputField name="department" label="Departemen" placeholder="mis. IT" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInputField name="phone" label="Telepon / HP" inputMode="tel" placeholder="0812… / 021-…" />
        <TextInputField name="email" label="Email" type="email" inputMode="email" autoComplete="off" />
      </div>
      {owners && <SelectInputField name="ownerId" label="Sales pemilik" required options={owners} hint="Contact hanya terlihat oleh pemiliknya, Kepala Divisi Sales, dan Admin." />}
      <TextareaField name="notes" label="Catatan" rows={3} />
    </FormDialog>
  );
}

export function DeleteContactButton({ contact }: { contact: SalesContactRow }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { confirm, notify } = useFeedback();
  return (
    <Button
      variant="outline"
      size="lg"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({ title: `Hapus contact "${contact.fullName}"?`, confirmLabel: "Hapus", tone: "danger" });
        if (!ok) return;
        startTransition(async () => {
          const result = await deleteContactAction(contact.id);
          if (result.ok) {
            notify("Contact dihapus");
            router.push("/sales/contact");
          } else notify(result.error, "danger");
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />} Hapus
    </Button>
  );
}
