// Masukan aksi lonceng notifikasi (2026-11-16). Format kunci mengikuti services/notifications.ts; dibatasi ketat supaya
// tabel NotificationDismissal tidak bisa diisi kunci sembarang.
import { z } from "zod";

const ID = /^[\w-]{1,64}$/;

// loandue (Tahap 16.4): id peminjaman + jatuh tempo + tahap ("soon" / "overdue-<minggu ke>").
// holidaychange (2026-11-18): id sinkronisasi (UUID); holidaysync:blocked: tanggal sinkronisasi yang ditahan.
// loanpickup / loannoops (2026-11-19): antrian Pengecekan Unit Operational / peringatan Admin "belum ada Operational".
// loanfollowup (2026-11-20): id peminjaman + minggu ke-n sejak barang tiba.
// Portal Sales (2026-12-01): salesterm:<id termin>:<jatuh tempo> (salesoverdue / salestoday ikut dihapus bersama Aktivitas, 2026-12-11).
// Portal Engineer (2026-12-11): engrequest = antrian permintaan; engassigned / engdone:<id pekerjaan>:<waktu>; engcancelled:<id pekerjaan>;
// enggoods / engsent:<id pekerjaan>:<waktu> = barang pesanan datang / dikirim; engtimer:<id pekerjaan>:<batas>:(soon|overdue).
// ordergoods / orderdelivery (2026-12-11): antrian Operational, pesanan menunggu barang / siap dikirim.
// calendarsync:<waktu gagal> (2026-12-17): sinkron Google Calendar untuk Workload gagal (Admin).
export const NOTIFICATION_KEY =
  /^(approval|loanqueue|loanpickup|loannoops|calendarsync:\d{1,16}|loanfollowup:[\w-]{1,64}:\d{1,4}|rejected:[\w-]{1,64}:\d{1,16}|expiry:(?:doc|cert)-[\w-]{1,64}:\d{4}-\d{2}-\d{2}:(?:expired|week|month)|loandue:[\w-]{1,64}:\d{4}-\d{2}-\d{2}:(?:soon|overdue-\d{1,4})|holidaychange:[\w-]{1,64}|holidaysync:blocked:\d{4}-\d{2}-\d{2}|salesterm:[\w-]{1,64}:\d{4}-\d{2}-\d{2}|ordergoods|orderdelivery|engtimer:[\w-]{1,64}:\d{4}-\d{2}-\d{2}:(?:soon|overdue)|engrequest|eng(?:assigned|done|goods|sent):[\w-]{1,64}:\d{1,16}|engcancelled:[\w-]{1,64})$/;

export const notificationKeySchema = z.string().regex(NOTIFICATION_KEY, "Notifikasi tidak dikenal");

export const dismissNotificationSchema = z.object({
  key: notificationKeySchema,
  /** Antrian approval / antrian peminjaman Operational: id pengajuan yang dilihat user saat lonceng dibuka. */
  seen: z.array(z.string().regex(ID)).max(1000).optional(),
});

export type DismissNotificationInput = z.infer<typeof dismissNotificationSchema>;
