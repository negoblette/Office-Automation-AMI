"use client";

import { Download, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { useFeedback } from "@/components/shared/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import type { ImportIssue, ImportedVisit } from "@/lib/services/reimburse-import";
import { importReimburseExcelAction } from "./actions";

/**
 * Unggah Excel di form reimburse (2026-12-08): unduh template → isi → unggah → isian masuk ke form (belum disimpan).
 * `onImported` memutuskan mengganti atau menambah isian form; mengembalikan false bila dibatalkan user.
 */
export function ReimbursementImport({ onImported }: { onImported: (visits: ImportedVisit[], lineCount: number) => Promise<boolean> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<ImportIssue[]>([]);
  const { notify } = useFeedback();

  const upload = (file: File) => {
    setError(null);
    startTransition(async () => {
      const formData = new FormData();
      formData.append("file", file);
      const result = await importReimburseExcelAction(formData);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const { visits, issues: found, lineCount } = result.data;
      if (!(await onImported(visits, lineCount))) return;
      setIssues(found);
      notify(
        found.length
          ? `${lineCount} baris dari Excel masuk ke form — ${found.length} baris perlu diperiksa`
          : `${lineCount} baris dari Excel masuk ke form. Periksa lagi sebelum diajukan`,
        found.length ? "info" : "success",
      );
    });
  };

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-card p-5 shadow-card" aria-label="Isi dari Excel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success-soft text-success">
            <FileSpreadsheet className="size-5" aria-hidden />
          </div>
          <div className="text-sm">
            <p className="font-semibold text-foreground">Isi dari Excel</p>
            <p className="text-muted-foreground">Unduh template, isi satu baris per transaksi, lalu unggah. Isian masuk ke form untuk diperiksa sebelum disimpan.</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <a href="/api/reimburse/template" download className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Download aria-hidden /> Unduh Template
          </a>
          <Button type="button" size="sm" disabled={pending} onClick={() => inputRef.current?.click()}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
            Unggah Excel
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            tabIndex={-1}
            aria-label="Pilih file Excel reimburse"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = ""; // file yang sama boleh diunggah ulang
              if (file) upload(file);
            }}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      {issues.length > 0 && (
        <div role="status" className="rounded-xl bg-warning-soft px-4 py-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <p className="font-semibold text-foreground">Perlu diperiksa di form ({issues.length} baris Excel)</p>
            <button type="button" className="text-muted-foreground hover:text-foreground" aria-label="Tutup daftar" onClick={() => setIssues([])}>
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-foreground">
            {issues.map((issue) => (
              <li key={issue.row}>
                <span className="font-medium">Baris {issue.row}:</span> {issue.messages.join("; ")}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
