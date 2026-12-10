// Rencana pemulihan setoran: hitungan tetap, bukan karangan model. Tanggal akhir tidak diundur; sisa target dibagi rata
// ke jadwal yang belum lewat. Hanya usulan: jadwal program tidak diubah oleh fungsi ini.
type Savings = { collected: number; target: number; rows: { due: string; status: string }[] };

const nextMonth = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
};

export function recoveryPlan(saving: Savings | null, today: string) {
  if (!saving) return null;
  const remaining = Math.max(0, saving.target - saving.collected);
  if (!remaining || !saving.rows.some((r) => r.status === "overdue")) return null;
  const upcoming = saving.rows.filter((r) => r.status !== "paid" && r.due >= today).map((r) => r.due);
  const dates = upcoming.length ? upcoming : [nextMonth(today)];
  // Dibulatkan ke atas ke ribuan supaya target tetap tercapai.
  return { count: dates.length, amount: Math.ceil(remaining / dates.length / 1000) * 1000, first: dates[0], last: dates.at(-1)!, remaining };
}
