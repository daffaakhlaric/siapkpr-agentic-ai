// Alat untuk Jennie (Fase 3). Semua alat baca mengambil angka dan tanggal dari data program (program-summary), bukan dari model.
// Hasilnya sudah berformat bahasa Indonesia ("18 Des 2026", "Rp 10.000.000") supaya validator bisa mencocokkan angka jawaban.
// Tidak ada alat yang mengubah uang, program, atau dokumen. Alat catatan hanya mengembalikan "efek" yang dijalankan pemanggil.
import type { ToolDef } from "../../llm";
import { canUse } from "../../agents/registry";
import { documentList, missingDocuments } from "../agent/playbook-engine";
import { rupiah, tanggal } from "../agent/text";
import type { Customer } from "../agent/types";
import { primaryKind, programLabels, programView } from "../program-summary";

export type KnowledgeHit = { id: string; text: string };
export type ToolContext = {
  /** agen yang menjalankan alat; alat di luar daftar putih registri ditolak. Bawaan: pendamping_nasabah. */
  agent?: string;
  customer: Customer;
  today: string;
  /** basis pengetahuan yang SUDAH disetujui admin (Fase 3B). Tanpa ini, pertanyaan produk diserahkan ke admin. */
  knowledge?: (question: string) => Promise<KnowledgeHit[]>;
};
export type ToolEffect = { type: "promise"; date: string } | { type: "admin"; reason: string };
export type ToolResult = { output: Record<string, unknown>; effect?: ToolEffect };

const obj = (properties: Record<string, unknown> = {}, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });

export const toolDefs: ToolDef[] = [
  { name: "status_program", description: "Jenis, status, dan posisi program nasabah (bulan ke berapa dari berapa, setoran terverifikasi).", input_schema: obj() },
  { name: "jadwal_berikutnya", description: "Tanggal dan nominal pembayaran berikutnya yang harus dilakukan nasabah.", input_schema: obj() },
  { name: "progres_tabungan", description: "DP yang sudah terkumpul, target, persen, dan sisanya.", input_schema: obj() },
  { name: "tugas_milestone", description: "Tugas program bulan ini dan mana yang sudah selesai.", input_schema: obj() },
  { name: "dokumen_kurang", description: "Dokumen pengajuan yang masih kurang.", input_schema: obj() },
  { name: "status_surat", description: "Surat pernyataan yang menunggu tanda tangan nasabah atau verifikasi tim.", input_schema: obj() },
  { name: "status_pembayaran", description: "Pembayaran terverifikasi terakhir dan jumlah bukti yang masih menunggu verifikasi.", input_schema: obj() },
  { name: "status_slik_ringkas", description: "Ringkasan jumlah pinjaman dalam program dan yang sudah lunas. Tanpa nama pemberi pinjaman, Kol, atau nominal.", input_schema: obj() },
  { name: "cari_pengetahuan", description: "Cari jawaban pertanyaan produk atau layanan di basis pengetahuan yang disetujui admin. Kosong berarti serahkan ke admin.", input_schema: obj({ pertanyaan: { type: "string", maxLength: 300 } }, ["pertanyaan"]) },
  { name: "catat_janji_bayar", description: "Catat tanggal yang dijanjikan nasabah untuk membayar. Hanya mencatat dan membuat tugas untuk admin.", input_schema: obj({ tanggal: { type: "string", description: "YYYY-MM-DD" } }, ["tanggal"]) },
  { name: "minta_admin", description: "Serahkan ke tim admin dengan alasan singkat, bila di luar kemampuan atau datanya tidak ada.", input_schema: obj({ alasan: { type: "string", maxLength: 200 } }, ["alasan"]) },
  { name: "jawab", description: "Kirim jawaban akhir ke nasabah. fakta_dipakai berisi nama alat yang hasilnya dipakai pada jawaban.", input_schema: obj({ teks: { type: "string", maxLength: 600 }, fakta_dipakai: { type: "array", items: { type: "string" } } }, ["teks"]) },
];
/** Alat yang hanya membaca. */
export const READ_TOOLS: ReadonlySet<string> = new Set(["status_program", "jadwal_berikutnya", "progres_tabungan", "tugas_milestone", "dokumen_kurang", "status_surat", "status_pembayaran", "status_slik_ringkas", "cari_pengetahuan"]);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Buang nama pemberi pinjaman dan Kol dari teks apa pun yang keluar dari alat. */
export function scrub(text: string, customer: Customer): string {
  const state: any = customer.state;
  const lenders = new Set<string>();
  for (const o of state?.obligations ?? []) if (o?.lender) lenders.add(String(o.lender));
  for (const p of state?.programs ?? []) for (const f of p?.terms?.facilities ?? []) if (f?.lender) lenders.add(String(f.lender));
  let out = text;
  for (const name of [...lenders].sort((a, b) => b.length - a.length)) if (name.trim().length >= 3) out = out.replace(new RegExp(escapeRe(name.trim()), "gi"), "pinjaman");
  return out.replace(/\(?\bkol(?:ekt[ai]bilitas)?\s*[:=]?\s*[1-5]\b\)?/gi, "").replace(/\s{2,}/g, " ");
}

const none = (why: string) => ({ tidak_ada: why });

function view(c: Customer, today: string) {
  const kind = primaryKind(c.state);
  const v = kind ? programView(c.state, kind, today) : null;
  return kind && v ? { kind, v } : null;
}

const validDate = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

export async function runTool(name: string, input: unknown, ctx: ToolContext): Promise<ToolResult> {
  const { customer: c, today } = ctx;
  if (!canUse(ctx.agent ?? "pendamping_nasabah", name)) return { output: { error: `Alat ${String(name).slice(0, 40)} tidak tersedia.` } };
  const args = (input && typeof input === "object" ? input : null) as Record<string, unknown> | null;
  const fin = (output: Record<string, unknown>, effect?: ToolEffect): ToolResult => ({ output: JSON.parse(scrub(JSON.stringify(output), c)), ...(effect ? { effect } : {}) });
  const x = view(c, today);

  switch (name) {
    case "status_program": {
      if (!x) return fin(none("Nasabah belum punya program."));
      const status = x.v.program.status === "active" ? "aktif" : x.v.program.status === "completed" ? "selesai" : "draf (belum aktif)";
      return fin({ jenis: programLabels[x.kind], status, bulan_ke: x.v.currentMonth, total_bulan: x.v.months.length, setoran_terverifikasi: x.v.paidRows, total_setoran: x.v.rows.length });
    }
    case "jadwal_berikutnya": {
      if (!x || x.v.program.status !== "active" || !x.v.next) return fin(none("Tidak ada pembayaran berikutnya yang terjadwal (program belum aktif atau semua sudah terpenuhi)."));
      return fin({ tanggal: tanggal(x.v.next.due), nominal: rupiah(x.v.next.total), setoran_ke: x.v.next.month });
    }
    case "progres_tabungan": {
      if (!x || x.v.target === null) return fin(none("Tidak ada target tabungan DP pada program nasabah."));
      return fin({ terkumpul: rupiah(x.v.collected), target: rupiah(x.v.target), persen: `${x.v.collectedPct}%`, sisa: rupiah(Math.max(0, x.v.target - x.v.collected)) });
    }
    case "tugas_milestone": {
      if (!x || x.v.program.status !== "active") return fin(none("Tidak ada program aktif."));
      const month = x.v.months.find((m) => m.n === x.v.currentMonth);
      if (!month) return fin(none("Tidak ada tugas bulan ini."));
      return fin({ bulan_ke: month.n, jatuh_tempo: tanggal(month.due), tugas: month.tasks.map((t) => ({ tugas: t.label, selesai: t.done })) });
    }
    case "dokumen_kurang": {
      const gaps = missingDocuments(c, today, true);
      return fin(gaps.length ? { kurang: documentList(gaps) } : { lengkap: true });
    }
    case "status_surat": {
      const open = ((c.state as any)?.declarations ?? []) as { status: string; template?: { title?: string } }[];
      const titles = (...s: string[]) => open.filter((d) => s.includes(d.status)).map((d) => String(d.template?.title ?? "Surat pernyataan"));
      return fin({ menunggu_tanda_tangan: titles("awaiting_signature", "rejected"), menunggu_verifikasi: titles("signed") });
    }
    case "status_pembayaran": {
      const pays = ((c.state as any)?.payments ?? []) as { status: string; date: string; amount: number }[];
      const last = pays.filter((p) => p.status === "verified").sort((a, b) => b.date.localeCompare(a.date))[0];
      return fin({ terakhir_terverifikasi: last ? `${tanggal(last.date)}, ${rupiah(last.amount)}` : null, menunggu_verifikasi: pays.filter((p) => p.status === "pending").length });
    }
    case "status_slik_ringkas": {
      const obl = ((c.state as any)?.obligations ?? []) as { closed?: boolean }[];
      return fin({ pinjaman_dalam_program: obl.length, sudah_lunas: obl.filter((o) => o.closed).length });
    }
    case "cari_pengetahuan": {
      const q = typeof args?.pertanyaan === "string" ? args.pertanyaan.slice(0, 300) : "";
      const hits = q && ctx.knowledge ? (await ctx.knowledge(q).catch(() => [])).slice(0, 3) : [];
      return fin(hits.length ? { hasil: hits } : { hasil: [], catatan: "Tidak ada di basis pengetahuan yang disetujui. Jangan menebak: serahkan ke admin dengan minta_admin." });
    }
    case "catat_janji_bayar": {
      const date = args?.tanggal;
      if (!validDate(date)) return { output: { error: "Tanggal harus berformat YYYY-MM-DD." } };
      if ((date as string) < today || (date as string) > addDays(today, 60)) return { output: { error: "Tanggal janji harus antara hari ini dan 60 hari ke depan." } };
      return fin({ dicatat: true, tanggal: tanggal(date as string) }, { type: "promise", date: date as string });
    }
    case "minta_admin": {
      const reason = typeof args?.alasan === "string" ? args.alasan.trim().slice(0, 200) : "";
      if (!reason) return { output: { error: "Isi alasan singkat." } };
      return { output: { diteruskan: true }, effect: { type: "admin", reason } };
    }
    case "jawab":
      return { output: { error: "jawab dikerjakan pemanggil percakapan." } };
    default:
      return { output: { error: `Alat ${String(name).slice(0, 40)} tidak tersedia.` } };
  }
}
