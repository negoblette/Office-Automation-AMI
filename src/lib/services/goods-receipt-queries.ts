// Query halaman Penerimaan Barang (2026-11-20). Tanggal sebagai ISO string (aman ke client).
import type { AssetCategory, AssetOwnership, DemoLoanStatus, Prisma, PrismaClient, ReturnCondition } from "@/generated/prisma/client";
import type { SelectOption } from "@/components/form/select-field";
import { DEMO_LOAN_STATUS_LABEL, isProblemCondition } from "@/lib/demo-loan";
import { toJakartaIsoDate } from "@/lib/format";
import { INVENTORY_DIVISIONS, rackLocationLabel } from "@/lib/inventory";
import { heldLoanItemWhere } from "./demo-loan-hold";

const personName = (user: { email: string; employee: { fullName: string } | null }) => user.employee?.fullName ?? user.email;

/**
 * Alasan unit belum bisa dikembalikan karena masih tertahan peminjaman. Peminjaman Perlu Tindak Lanjut dibedakan
 * (2026-12-08): unit yang sudah kembali tinggal diselesaikan di halaman peminjamannya (Selesaikan Unit yang Sudah
 * Kembali), yang sedang diverifikasi menunggu approval, sisanya masih ditindaklanjuti.
 */
function busyLoanLabel(item: {
  returnCondition: ReturnCondition | null;
  resolvedCondition: ReturnCondition | null;
  releaseItems: unknown[];
  loan: { status: DemoLoanStatus; borrowerName: string; number: string };
}): string {
  const where = `${item.loan.borrowerName} · ${item.loan.number}`;
  if (item.loan.status !== "FOLLOW_UP") return `${DEMO_LOAN_STATUS_LABEL[item.loan.status]} · ${item.loan.borrowerName}`;
  if (item.releaseItems.length) return `Menunggu verifikasi pengembalian sebagian · ${where}`;
  if (isProblemCondition(item.returnCondition) && !item.resolvedCondition) return `Masih ditindaklanjuti · ${where}`;
  return `Sudah kembali, belum diselesaikan di peminjaman · ${where}`;
}

export type GoodsReceiptRow = {
  id: string;
  hafNumber: string;
  ownership: AssetOwnership;
  ownerName: string;
  contactName: string;
  receivedDate: string;
  picName: string;
  preparedByName: string;
  unitCount: number;
  /** Unit yang sudah dikembalikan ke principal / distributor (2026-11-20). */
  returnedCount: number;
  /** "Switch 24 port ×2 · SFP+ (10G)" */
  unitSummary: string;
};

/** Semua unit penerimaan: yang masih tertaut + yang sudah dikembalikan (unitnya bisa sudah pindah ke penerimaan lain). */
function receiptUnitIds(receipt: { assets: { id: string }[]; returns: { items: { assetId: string }[] }[] }) {
  const returned = new Set(receipt.returns.flatMap((goodsReturn) => goodsReturn.items.map((item) => item.assetId)));
  return { total: new Set([...receipt.assets.map((asset) => asset.id), ...returned]).size, returned: returned.size };
}

const summarize = (assets: { deviceName: string }[]) => {
  const counts = new Map<string, number>();
  for (const asset of assets) counts.set(asset.deviceName, (counts.get(asset.deviceName) ?? 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(" · ");
};

const userSelect = { select: { email: true, employee: { select: { fullName: true } } } } as const;

/**
 * Unit yang masih dihitung di penerimaan: belum dihapus, atau keluar karena dikembalikan ke principal. Unit yang DIHAPUS di
 * Daftar Unit (soft delete, bukan dikembalikan) tidak dihitung lagi (2026-11-23, permintaan user).
 */
const countedAsset = { OR: [{ deletedAt: null }, { returnedToOwnerAt: { not: null } }] } satisfies Prisma.AssetWhereInput;

/**
 * Semua penerimaan, terbaru dulu. Semua user Inventaris boleh melihat. Penerimaan yang semua unitnya sudah dihapus tidak
 * ditampilkan (detailnya masih bisa dibuka lewat tautan langsung; nomor HAF-nya tetap terpakai). Penerimaan yang dihapus
 * Admin (2026-12-08) tidak ada sama sekali.
 */
export async function listGoodsReceipts(db: PrismaClient): Promise<GoodsReceiptRow[]> {
  const receipts = await db.goodsReceipt.findMany({
    where: { deletedAt: null },
    orderBy: [{ receivedDate: "desc" }, { createdAt: "desc" }],
    include: {
      pic: { select: { fullName: true } },
      preparedBy: userSelect,
      assets: { where: countedAsset, select: { id: true, deviceName: true }, orderBy: { serialNo: "asc" } },
      returns: { select: { items: { select: { assetId: true, deviceName: true } } } },
    },
  });
  return receipts.flatMap((receipt) => {
    const counts = receiptUnitIds(receipt);
    if (counts.total === 0) return [];
    const linked = new Set(receipt.assets.map((asset) => asset.id));
    const moved = receipt.returns.flatMap((goodsReturn) => goodsReturn.items).filter((item) => !linked.has(item.assetId));
    return {
      id: receipt.id,
      hafNumber: receipt.hafNumber,
      ownership: receipt.ownership,
      ownerName: receipt.ownerName,
      contactName: receipt.contactName,
      receivedDate: toJakartaIsoDate(receipt.receivedDate),
      picName: receipt.pic.fullName,
      preparedByName: personName(receipt.preparedBy),
      unitCount: counts.total,
      returnedCount: counts.returned,
      unitSummary: summarize([...receipt.assets, ...moved]),
    };
  });
}

/**
 * Status unit penerimaan (2026-11-20): AVAILABLE = di AMI & bisa dikembalikan; BUSY = sedang diajukan / dipinjam /
 * ditindaklanjuti / diserahkan ke karyawan (belum bisa dikembalikan); RETURNED = sudah dikembalikan. Unit yang dihapus
 * tidak masuk daftar sama sekali (`deletedCount`).
 */
export type GoodsReceiptUnitStatus =
  | { kind: "AVAILABLE" }
  | { kind: "BUSY"; label: string }
  | { kind: "RETURNED"; date: string; returnNumber: string; returnId: string };

export type GoodsReceiptUnit = {
  id: string;
  deviceName: string;
  serialNo: string | null;
  category: AssetCategory | null;
  location: string | null;
  notes: string | null;
  status: GoodsReceiptUnitStatus;
};

export type GoodsReturnView = {
  id: string;
  /** Nomor form pengembalian: PTF (sejak 2026-12-08) atau HAF (pengembalian lama). */
  number: string;
  returnedDate: string;
  contactName: string;
  returnedByName: string;
  receivedByName: string | null;
  note: string | null;
  preparedByName: string;
  createdAt: string;
  units: { assetId: string; deviceName: string; serialNo: string | null }[];
};

export type GoodsReceiptDetail = Omit<GoodsReceiptRow, "unitSummary"> & {
  senderName: string | null;
  receiverName: string;
  purpose: string | null;
  createdAt: string;
  units: GoodsReceiptUnit[];
  /** Unit penerimaan ini yang sudah dihapus di Daftar Unit (tidak ada di `units`, 2026-11-23). */
  deletedCount: number;
  /** Pengembalian ke principal / distributor, terbaru dulu. */
  returns: GoodsReturnView[];
};

const returnInclude = {
  returnedBy: { select: { fullName: true } },
  preparedBy: userSelect,
  items: { orderBy: { id: "asc" as const } },
} as const;

export async function getGoodsReceipt(db: PrismaClient, id: string): Promise<GoodsReceiptDetail | null> {
  // Yang dihapus Admin (2026-12-08) = tidak ada: detail, Kembalikan, cetak HAF ikut 404.
  const receipt = await db.goodsReceipt.findUnique({
    where: { id, deletedAt: null },
    include: {
      pic: { select: { fullName: true } },
      receiver: { select: { fullName: true } },
      preparedBy: userSelect,
      // Urutan baris saat dicatat (id cuid naik sesuai waktu dibuat).
      assets: {
        orderBy: { id: "asc" },
        include: {
          rack: { select: { name: true } },
          loanItems: {
            where: heldLoanItemWhere(),
            select: {
              returnCondition: true,
              resolvedCondition: true,
              releaseItems: { where: { release: { status: "PENDING" } }, select: { id: true } },
              loan: { select: { status: true, borrowerName: true, number: true } },
            },
            take: 1,
          },
          assignments: { where: { returnedAt: null }, select: { employee: { select: { fullName: true } } }, take: 1 },
        },
      },
      returns: { orderBy: [{ returnedDate: "desc" }, { createdAt: "desc" }], include: returnInclude },
    },
  });
  if (!receipt) return null;
  const returns = receipt.returns.map(toReturnView);
  const returnOf = new Map(returns.flatMap((goodsReturn) => goodsReturn.units.map((unit) => [unit.assetId, goodsReturn] as const)));
  const linked = new Set(receipt.assets.map((asset) => asset.id));
  // Unit yang dihapus di Daftar Unit (bukan dikembalikan) tidak ditampilkan & tidak dihitung lagi (2026-11-23).
  const isDeleted = (asset: { deletedAt: Date | null; returnedToOwnerAt: Date | null }) => Boolean(asset.deletedAt && !asset.returnedToOwnerAt);
  const deletedCount = receipt.assets.filter(isDeleted).length;
  const units: GoodsReceiptUnit[] = receipt.assets.filter((asset) => !isDeleted(asset)).map((asset) => {
    const busyItem = asset.loanItems[0];
    const assignee = asset.assignments[0]?.employee.fullName;
    const goodsReturn = returnOf.get(asset.id);
    const status: GoodsReceiptUnitStatus =
      asset.returnedToOwnerAt && goodsReturn
        ? { kind: "RETURNED", date: goodsReturn.returnedDate, returnNumber: goodsReturn.number, returnId: goodsReturn.id }
        : busyItem
          ? { kind: "BUSY", label: busyLoanLabel(busyItem) }
          : assignee
            ? { kind: "BUSY", label: `Diserahkan ke ${assignee}` }
            : { kind: "AVAILABLE" };
    return {
      id: asset.id,
      deviceName: asset.deviceName,
      serialNo: asset.serialNo,
      category: asset.category,
      location: rackLocationLabel(asset.rack?.name, asset.rackPosition),
      notes: asset.notes,
      status,
    };
  });
  // Unit yang dikembalikan lalu diterima lagi lewat penerimaan lain: tetap tercatat di sini sebagai sudah dikembalikan.
  for (const goodsReturn of returns) {
    for (const unit of goodsReturn.units.filter((item) => !linked.has(item.assetId))) {
      units.push({
        id: unit.assetId,
        deviceName: unit.deviceName,
        serialNo: unit.serialNo,
        category: null,
        location: null,
        notes: null,
        status: { kind: "RETURNED", date: goodsReturn.returnedDate, returnNumber: goodsReturn.number, returnId: goodsReturn.id },
      });
    }
  }
  return {
    id: receipt.id,
    hafNumber: receipt.hafNumber,
    ownership: receipt.ownership,
    ownerName: receipt.ownerName,
    contactName: receipt.contactName,
    receivedDate: toJakartaIsoDate(receipt.receivedDate),
    picName: receipt.pic.fullName,
    preparedByName: personName(receipt.preparedBy),
    unitCount: units.length,
    returnedCount: units.filter((unit) => unit.status.kind === "RETURNED").length,
    deletedCount,
    senderName: receipt.senderName,
    receiverName: receipt.receiver.fullName,
    purpose: receipt.purpose,
    createdAt: receipt.createdAt.toISOString(),
    units,
    returns,
  };
}

function toReturnView(goodsReturn: Prisma.GoodsReturnGetPayload<{ include: typeof returnInclude }>): GoodsReturnView {
  return {
    id: goodsReturn.id,
    number: goodsReturn.number,
    returnedDate: toJakartaIsoDate(goodsReturn.returnedDate),
    contactName: goodsReturn.contactName,
    returnedByName: goodsReturn.returnedBy.fullName,
    receivedByName: goodsReturn.receivedByName,
    note: goodsReturn.note,
    preparedByName: personName(goodsReturn.preparedBy),
    createdAt: goodsReturn.createdAt.toISOString(),
    units: goodsReturn.items.map((item) => ({ assetId: item.assetId, deviceName: item.deviceName, serialNo: item.serialNo })),
  };
}

/** Satu pengembalian + penerimaannya (halaman cetak form pengembalian: PTF, atau HAF untuk pengembalian lama). */
export async function getGoodsReturn(db: PrismaClient, id: string) {
  const goodsReturn = await db.goodsReturn.findUnique({
    where: { id },
    include: { ...returnInclude, receipt: { include: { pic: { select: { fullName: true } } } } },
  });
  // Penerimaannya dihapus Admin (2026-12-08) → pengembaliannya ikut tidak ada.
  if (!goodsReturn || goodsReturn.receipt.deletedAt) return null;
  return {
    ...toReturnView(goodsReturn),
    receipt: {
      id: goodsReturn.receipt.id,
      hafNumber: goodsReturn.receipt.hafNumber,
      ownership: goodsReturn.receipt.ownership,
      ownerName: goodsReturn.receipt.ownerName,
      picName: goodsReturn.receipt.pic.fullName,
    },
  };
}

export type GoodsReceiptFormOptions = {
  /** PIC dari AMI: karyawan aktif Engineer & Sales. */
  pics: SelectOption[];
  /** Penerima: semua karyawan aktif. */
  employees: SelectOption[];
  /** Nama principal / distributor yang pernah dipakai (saran isian, ejaan seragam). */
  owners: string[];
};

export async function getGoodsReceiptFormOptions(db: PrismaClient): Promise<GoodsReceiptFormOptions> {
  const [employees, owners] = await Promise.all([
    db.employee.findMany({ where: { status: "ACTIVE" }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true, position: true, division: true } }),
    // Tanpa unit dari penerimaan yang dihapus Admin (2026-12-08, mis. uji coba) supaya ejaan uji coba tidak jadi saran.
    db.asset.findMany({
      where: { ownerName: { not: null }, OR: [{ receiptId: null }, { receipt: { deletedAt: null } }] },
      distinct: ["ownerName"],
      select: { ownerName: true },
      orderBy: { ownerName: "asc" },
    }),
  ]);
  const option = (employee: { id: string; fullName: string; position: string }) => ({ value: employee.id, label: `${employee.fullName} — ${employee.position}` });
  return {
    pics: employees.filter((employee) => INVENTORY_DIVISIONS.includes(employee.division)).map(option),
    employees: employees.map(option),
    owners: owners.map((row) => row.ownerName!).filter(Boolean),
  };
}
