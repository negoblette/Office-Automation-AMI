/** Error Google yang pesannya aman ditampilkan ke Admin (tanpa token, isi respons, atau detail teknis). */
export class GoogleError extends Error {}

/** Akses ke akun Google dicabut / kedaluwarsa: sinkron berhenti sampai Admin menghubungkan ulang. */
export class GoogleAccessRevokedError extends GoogleError {}
