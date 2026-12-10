// Surat Pernyataan (SP) Kesanggupan Mengikuti Program Menabung untuk Save to Own terpadu (admin SiapKPR).
// Naskah mengikuti contoh SP dari pemilik SiapKPR (10 Des 2026); nama bank dan developer diisi dari rencana program.
import type { Program } from "./engine";
import type { Template } from "./declarations";
import type { StoRow } from "./sto-plan";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
/** Nomor surat: 035/SPKK/SiapKPR/IX/2026. */
export function spNumber(seq: number, date: string): string {
  return `${String(seq).padStart(3, "0")}/SPKK/SiapKPR/${ROMAN[Number(date.slice(5, 7)) - 1]}/${date.slice(0, 4)}`;
}

/** Penanda posisi tabel milestone di dalam naskah. */
export const MILESTONE_MARK = "[[MILESTONE]]";
export const STO_SP_TITLE = "Surat Pernyataan Kesanggupan Mengikuti Program Menabung";

export const stoTemplate = (): Template => ({
  id: "builtin-sto-1",
  type: "sto" as any,
  version: "sto-sp-1",
  title: STO_SP_TITLE,
  legal_approved: true,
  review_reference: "Naskah dari contoh SP pemilik SiapKPR (10 Des 2026)",
  body: [
    "Menyatakan bersedia untuk ikut serta dengan Program Menabung di {{bank}}, kerja sama antara PT. Melayani Sepenuh Hati (SiapKPR) dengan {{bank}} dan {{developer}}. Dengan ini menyatakan menyanggupi untuk melaksanakan dan memenuhi hal-hal pencapaian dengan rincian di bawah ini:",
    MILESTONE_MARK,
    "- Saya berkewajiban melaksanakan dan memenuhi seluruh hal-hal di atas, sesuai jadwal yang ditentukan untuk dapat direkomendasikan ke tahap realisasi KPR.",
    "- Saya dengan ini menyatakan, mengetahui, memahami dan menyetujui bahwa pemenuhan seluruh tahapan dan kewajiban sebagaimana diatur di atas merupakan syarat material dalam proses persiapan pengajuan KPR.",
    "- Saya mengetahui dan menyetujui, bahwa setiap kegagalan untuk memenuhi, tidak melaksanakan, atau pelanggaran terhadap satu atau lebih tahapan maupun kewajiban yang disebutkan di atas, dapat mengakibatkan permohonan KPR saya tidak memenuhi persyaratan {{bank}}, sehingga {{bank}} berhak untuk tidak memberikan persetujuan atas permohonan KPR dimaksud.",
    "- Atas kondisi tersebut, Saya tidak akan mengajukan tuntutan, gugatan atau klaim dalam bentuk apapun kepada PT. Melayani Sepenuh Hati (SiapKPR) yang timbul semata-mata akibat tidak dipenuhinya tahapan atau kewajiban tersebut.",
    "- Pilihan hunian atau rumah atau fasilitas KPR hanya terikat dengan perumahan {{developer}} dan tidak diperkenankan pindah ke developer / pengembang lain.",
    "- Saya menyetujui, pada saat pengajuan KPR disetujui oleh {{bank}}, maka saya harus melunasi uang Down Payment (uang muka) dan segala Biaya Administrasi yang timbul ke perumahan {{developer}} sebelum menempati rumah.",
    "- Segala informasi, dokumen dan data yang saya berikan kepada PT. Melayani Sepenuh Hati (SiapKPR) adalah benar, sah, dan sesuai dengan keadaan yang sebenarnya. Apabila di kemudian hari ditemukan ketidakbenaran atau pemalsuan, saya bersedia menerima segala konsekuensi hukum serta sanksi yang berlaku sesuai dengan ketentuan perundang-undangan.",
    "- Saya memahami bahwa penundaan atau penolakan KPR yang semata-mata disebabkan pelanggaran kewajiban saya atau ketidakbenaran informasi yang diberikan oleh saya, bukan merupakan kegagalan layanan SiapKPR.",
  ].join("\n"),
});

const rp = (n: number) => "Rp " + n.toLocaleString("id-ID");

/** Nomor urut pinjaman di SP (sesuai bulan lunasnya): facility "owner:id" -> 1, 2, ... Dipakai juga di salinan chat dan pesan agen. */
export function stoDebtNumbers(program: Program): Map<string, number> {
  const first = new Map<string, number>();
  for (const r of program.schedule as any as StoRow[]) for (const d of r.debts || []) if (!first.has(d.facility)) first.set(d.facility, r.month);
  const keys = ((program.terms?.facilities || []) as { owner: string; id: string }[]).map((f) => `${f.owner}:${f.id}`);
  keys.sort((a, b) => (first.get(a) ?? 99) - (first.get(b) ?? 99));
  return new Map(keys.map((k, i) => [k, i + 1]));
}

/** Isian SP dari rencana program; `base` adalah isian identitas yang sudah ada (smart document). */
export function stoSpFields(program: Program, base: Record<string, string>, extra: { salary?: number | null } = {}): Record<string, string> {
  const t = program.terms || {};
  const bank = String(t.bank || "").trim();
  const numbers = stoDebtNumbers(program);
  const facilities = [...(t.facilities || [])].sort((a: any, b: any) => (numbers.get(`${a.owner}:${a.id}`) ?? 99) - (numbers.get(`${b.owner}:${b.id}`) ?? 99));
  const income = Number(base.income) || extra.salary || 0;
  return {
    ...base,
    salary: income ? rp(income) : "",
    debts: facilities.map((f: any, i: number) => `${i + 1}. Pinjaman ${f.lender}, baki debet ${rp(f.outstanding)}`).join("\n"),
    program_name: `Program Menabung ${bank.toUpperCase()}`.trim(),
    period: `${program.schedule.length} Bulan`,
    bank,
    developer: String(t.developer || "").trim(),
  };
}
