"use client";

import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useTransition } from "react";
import { TextInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import type { SelectOption } from "@/components/form/select-field";
import { useFeedback } from "@/components/shared/feedback";
import { DataTable, dataTableColumnHelper } from "@/components/table/data-table";
import { Button } from "@/components/ui/button";
import { itemCategoryLabel } from "@/lib/sales";
import type { CatalogItemRow } from "@/lib/services/sales-catalog";
import { salesCatalogItemSchema } from "@/lib/validators/sales";
import { BrandField, ItemTypeFields, ItemVendorField } from "../item-type-fields";
import { deleteCatalogItemAction, saveCatalogItemAction } from "./actions";

type Options = { vendors: SelectOption[]; hardwareTypes: string[]; brands: string[] };

export function CatalogItemDialog({ item, options }: { item?: CatalogItemRow; options: Options }) {
  // Vendor yang sudah dihapus dari master tetap tampil supaya item bisa disimpan tanpa menggantinya.
  const vendors =
    item?.vendor && !options.vendors.some((vendor) => vendor.value === item.vendor!.id)
      ? [...options.vendors, { value: item.vendor.id, label: `${item.vendor.name} (sudah dihapus dari master)` }]
      : options.vendors;
  return (
    <FormDialog
      wide
      trigger={
        item ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Ubah ${item.name}`} title="Ubah">
            <Pencil />
          </Button>
        ) : (
          <Button size="lg">
            <Plus aria-hidden /> Tambah Item
          </Button>
        )
      }
      title={item ? "Ubah Item" : "Tambah Item"}
      description={item ? "Opportunity yang sudah memakai item ini tidak ikut berubah." : undefined}
      schema={salesCatalogItemSchema}
      defaults={{
        name: item?.name ?? "",
        brand: item?.brand ?? "",
        sku: item?.sku ?? "",
        category: item?.category ?? "HARDWARE",
        licenseTerm: item?.licenseTerm ?? "",
        serviceProvider: item?.serviceProvider ?? "",
        hardwareType: item?.hardwareType ?? "",
        // Services Internal: vendornya dikunci ke AMI oleh server.
        vendorId: item?.serviceProvider === "LOCAL_AMI" ? "" : (item?.vendor?.id ?? ""),
      }}
      submitLabel="Simpan"
      successMessage={item ? "Item diperbarui" : "Item ditambahkan"}
      action={(values) => saveCatalogItemAction(item?.id ?? null, values)}
    >
      <TextInputField name="name" label="Nama barang / jasa" required autoComplete="off" placeholder="mis. Lisensi Microsoft 365 E3" />
      <div className="grid gap-4 sm:grid-cols-2">
        <BrandField name="brand" brands={options.brands} />
        <TextInputField name="sku" label="SKU" autoComplete="off" placeholder="Opsional" />
        <ItemTypeFields prefix="" hardwareTypes={options.hardwareTypes} />
      </div>
      <ItemVendorField prefix="" vendors={vendors} />
    </FormDialog>
  );
}

function DeleteButton({ item }: { item: CatalogItemRow }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { confirm, notify } = useFeedback();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Hapus ${item.name}`}
      title="Hapus"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({ title: `Hapus "${item.name}" dari Database Item?`, description: "Opportunity yang sudah memakainya tidak berubah.", confirmLabel: "Hapus", tone: "danger" });
        if (!ok) return;
        startTransition(async () => {
          const result = await deleteCatalogItemAction(item.id);
          if (result.ok) {
            notify("Item dihapus");
            router.refresh();
          } else notify(result.error, "danger");
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Trash2 />}
    </Button>
  );
}

const col = dataTableColumnHelper<CatalogItemRow>();

export function CatalogTable({ rows, options }: { rows: CatalogItemRow[]; options: Options }) {
  const columns = useMemo(
    () =>
      col.columns([
        col.accessor("name", { header: "Nama barang / jasa", cell: ({ getValue }) => <span className="font-semibold">{getValue()}</span> }),
        col.accessor((row) => row.brand ?? "", { id: "brand", header: "Brand", cell: ({ getValue }) => getValue() || "—" }),
        col.accessor((row) => row.sku ?? "", { id: "sku", header: "SKU", cell: ({ getValue }) => <span className="font-mono text-sm">{getValue() || "—"}</span> }),
        col.accessor((row) => itemCategoryLabel(row), { id: "type", header: "Jenis" }),
        col.accessor((row) => row.vendor?.name ?? "", { id: "vendor", header: "Distributor / vendor", cell: ({ getValue }) => getValue() || "—" }),
        col.accessor((row) => row.createdByName ?? "", { id: "createdBy", header: "Dibuat oleh", cell: ({ getValue }) => <span className="whitespace-nowrap">{getValue() || "—"}</span> }),
        col.display({
          id: "actions",
          header: () => <span className="sr-only">Aksi</span>,
          cell: ({ row }) =>
            row.original.canManage && (
              <div className="flex justify-end gap-1">
                <CatalogItemDialog item={row.original} options={options} />
                <DeleteButton item={row.original} />
              </div>
            ),
        }),
      ]),
    [options],
  );
  return <DataTable columns={columns} data={rows} getRowId={(row) => row.id} searchPlaceholder="Cari item…" rowNoun="item" emptyMessage="Belum ada item." />;
}
