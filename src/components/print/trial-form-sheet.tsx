// Satu lembar Product Trial Form (A4), meniru form kertas AMI. PTF mendata barang yang KELUAR dari AMI (2026-12-08):
// unit yang dipinjamkan ke customer (/cetak/peminjaman/[id], "Lend To :") dan pengembalian barang pinjaman ke principal /
// distributor (/cetak/pengembalian/[id], "Return To :"). Tata letak: kop logo + nomor, kotak Date / PIC / Prepared By
// (+ Trial Periode untuk peminjaman), pihak tujuan + up:, unit per part number (Qty & semua S/N), Remarks, tanda tangan
// Operational / PIC / Item Sender, Received By, alamat kantor. Halaman cetak merender 2 lembar: asli, lalu copy.
import Image from "next/image";
import { Fragment } from "react";
import logo from "@/assets/brand/artha-mitra-logo.png";
import { COMPANY } from "@/lib/company";
import type { LoanItemGroup } from "@/lib/demo-loan";
import { CopyMark } from "./form-copy";

/** Lebar kolom tabel unit: Item · Qty · Part Number / Description · Remarks (Remarks = lebar kolom Received By). */
const COLUMNS = "grid-cols-[13mm_14mm_minmax(0,1fr)_60mm]";

export type TrialFormSheetData = {
  number: string;
  /** Baris kotak kanan atas (label, isi), mis. Date / PIC / Prepared By / Trial Periode. */
  details: [label: string, value: string][];
  /** "Lend To" (peminjaman ke customer) atau "Return To" (pengembalian ke principal / distributor). */
  partyLabel: "Lend To" | "Return To";
  /** Pihak tujuan & kontaknya ("up :"). */
  party: string;
  contact: string;
  /** Unit per part number (jumlah + serial yang ada; unit tanpa S/N ikut dihitung). */
  groups: LoanItemGroup[];
  remarks: string;
  /** Tanda tangan dari AMI, kiri ke kanan (Operational / PIC / Item Sender). */
  signers: { label: string; name: string | null }[];
  receivedByName: string | null;
  /** Tanggal di kotak Received By (sudah diformat bahasa Inggris), atau "" bila ditulis tangan. */
  receivedDate: string;
};

/** `copy` = lembar salinan: tanda "COPY" di atas judul. */
export function TrialFormSheet({ data, copy = false }: { data: TrialFormSheetData; copy?: boolean }) {
  const Title = copy ? "h2" : "h1";

  return (
    // Tinggi cetak sedikit di bawah area A4 (297 − 2×10 mm) supaya pembulatan browser tidak memecah ke lembar berikutnya.
    <article
      aria-label={copy ? "Product Trial Form — copy" : "Product Trial Form — asli"}
      className={`print-trial-form flex min-h-[275mm] flex-col text-[12.5px] leading-snug text-black print:h-[268mm] print:min-h-0 ${copy ? "" : "print:break-after-page"}`}
    >
      <header className="flex items-start justify-between gap-6">
        <Image src={logo} alt="Artha Mitra Interdata" priority={!copy} className="h-auto w-[78mm]" />
        <div className="flex flex-col items-end pt-1 font-serif">
          {copy && <CopyMark />}
          <Title className="text-[25px] leading-none font-bold">Product Trial Form</Title>
          <p className="mt-2 border border-black px-3 py-1 text-[15px] font-bold">
            No. <span className="font-sans tabular-nums">{data.number}</span>
          </p>
        </div>
      </header>

      <table className="mt-6 ml-auto border-collapse border border-black font-serif text-[13px]">
        <tbody>
          {data.details.map(([label, value]) => (
            <tr key={label} className="border-b border-black last:border-b-0">
              <th scope="row" className="border-r border-black px-2 py-1 text-right font-bold whitespace-nowrap">
                {label}
              </th>
              <td className="min-w-[68mm] px-2 py-1 font-sans">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-6 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5">
        <p className="font-serif font-bold">{data.partyLabel} :</p>
        <p className="font-semibold wrap-anywhere">{data.party}</p>
        <p className="text-right font-serif">up :</p>
        <p className="wrap-anywhere">{data.contact}</p>
      </div>

      {/* Tabel unit + tanda tangan: satu kotak bergaris yang mengisi sisa halaman. */}
      <section
        aria-label={data.partyLabel === "Return To" ? "Unit yang dikembalikan" : "Unit yang dipinjamkan"}
        className="mt-5 flex flex-1 flex-col border border-black"
      >
        <div className={`grid ${COLUMNS} border-b border-black text-center font-serif font-bold`}>
          <div className="border-r border-black py-1.5">Item</div>
          <div className="border-r border-black py-1.5">Qty</div>
          <div className="border-r border-black py-1.5">Part Number / Description</div>
          <div className="py-1.5">Remarks</div>
        </div>
        <div className="relative flex-1">
          {/* Garis kolom sampai bawah, berapa pun jumlah unitnya. */}
          <div aria-hidden className={`pointer-events-none absolute inset-0 grid ${COLUMNS}`}>
            <div className="border-r border-black" />
            <div className="border-r border-black" />
            <div className="border-r border-black" />
            <div />
          </div>
          <div className={`relative grid ${COLUMNS}`}>
            <div className="col-span-3 grid grid-cols-subgrid content-start">
              {data.groups.map((group, index) => (
                <Fragment key={group.deviceName}>
                  <p className="py-2 text-center">{index + 1}</p>
                  <p className="py-2 text-center tabular-nums">{group.quantity}</p>
                  <div className="px-3 py-2">
                    <p className="font-semibold">{group.deviceName}</p>
                    {group.serials.map((serial) => (
                      <p key={serial} className="tabular-nums">
                        S/N : {serial}
                      </p>
                    ))}
                  </div>
                </Fragment>
              ))}
            </div>
            <p className="px-3 py-2 wrap-anywhere whitespace-pre-line">{data.remarks}</p>
          </div>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_60mm] border-t border-black">
          <div className="grid grid-cols-3">
            {data.signers.map((signer) => (
              <div key={signer.label} className="flex h-[38mm] flex-col items-center justify-between border-r border-black px-2 pt-1.5 pb-2 text-center">
                <p className="font-serif">{signer.label}</p>
                <p className="min-h-[1.4em] w-full border-t border-dotted border-black/60 pt-1 font-semibold">{signer.name ?? ""}</p>
              </div>
            ))}
          </div>
          <div className="flex h-[38mm] flex-col px-3 pt-1.5 pb-2">
            <p className="text-center font-serif font-bold">Received By,</p>
            <div className="mt-auto grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1.5 font-serif">
              <span className="font-bold">Name</span>
              <span className="border-b border-dotted border-black/60 font-sans">: {data.receivedByName ?? ""}</span>
              <span className="font-bold">Date</span>
              <span className="border-b border-dotted border-black/60 font-sans">: {data.receivedDate}</span>
            </div>
          </div>
        </div>
      </section>

      <footer className="mt-3 text-[11px] leading-tight font-semibold">
        {COMPANY.addressLines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p>Telp. : {COMPANY.phone}</p>
        <p>Fax : {COMPANY.fax}</p>
        <p>E-Mail : {COMPANY.email}</p>
      </footer>
    </article>
  );
}
