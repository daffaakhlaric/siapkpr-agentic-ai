// Ingatan per nasabah (Fase 3D): fakta yang disebut nasabah sendiri, dipakai Jennie untuk konteks.
// Bukan sumber angka uang: nominal dan jadwal selalu dari data program. Hal sensitif (kesehatan, agama, politik) tidak disimpan.
export type FactKind = "nama_panggilan" | "tanggal_gajian" | "jam_disukai" | "janji" | "kendala" | "kanal";
export type Fact = { id: string; kind: FactKind; value: string; at: string; source: "nasabah" | "admin" };

export const factLabels: Record<FactKind, string> = { nama_panggilan: "Nama panggilan", tanggal_gajian: "Tanggal gajian", jam_disukai: "Jam yang disukai", janji: "Janji", kendala: "Kendala", kanal: "Kanal pilihan" };

/** Topik yang tidak boleh disimpan isinya. Cukup dicatat bahwa nasabah menyebut kendala pribadi. */
const SENSITIVE = /sakit|penyakit|operasi|rumah sakit|kanker|diabetes|depresi|stres|hamil|meninggal|wafat|agama|gereja|masjid|pengajian|partai|pemilu|politik|capres|pilkada|cerai|selingkuh/i;
export const isSensitive = (text: string) => SENSITIVE.test(text);

const MAX_FACTS = 30;
const clean = (v: string) => v.replace(/\s+/g, " ").trim().slice(0, 120);

/** Mengambil fakta dari satu pesan nasabah. Aturan sederhana dan hati-hati; tidak memakai model. */
export function extractFacts(text: string, now: Date): Omit<Fact, "id">[] {
  const t = (text ?? "").trim();
  if (!t || t.length > 600) return [];
  const at = now.toISOString();
  const out: Omit<Fact, "id">[] = [];
  const add = (kind: FactKind, value: string) => out.push({ kind, value: clean(value), at, source: "nasabah" });
  let m = t.match(/panggil\s+(?:saya|aku)\s+([A-Za-z]{2,20})/i);
  if (m) add("nama_panggilan", m[1][0].toUpperCase() + m[1].slice(1).toLowerCase());
  m = t.match(/gajian\s+(?:saya\s+)?(?:tiap\s+|setiap\s+|biasanya\s+)?(?:tanggal|tgl)\s*(\d{1,2})/i);
  if (m && +m[1] >= 1 && +m[1] <= 31) add("tanggal_gajian", `tanggal ${+m[1]}`);
  m = t.match(/(?:lebih\s+enak|sebaiknya|paling\s+enak|bisa)\s+(?:dihubungi\s+)?(?:jam|pukul)\s*(\d{1,2})(?:[.:](\d{2}))?\s*(pagi|siang|sore|malam)?/i);
  if (m && +m[1] <= 24) add("jam_disukai", `jam ${m[1]}${m[2] ? ":" + m[2] : ""}${m[3] ? " " + m[3].toLowerCase() : ""}`);
  m = t.match(/(?:transfer|bayar|setor|tf)\s+(hari\s+)?(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|besok|lusa)/i);
  if (m) add("janji", `bayar ${m[2].toLowerCase()}`);
  if (/(telepon|telpon|ditelpon|ditelepon)\s+(aja|saja)|lebih\s+suka\s+(ditelepon|telepon|telpon)/i.test(t)) add("kanal", "telepon");
  else if (/(chat|wa|whatsapp)\s+(aja|saja)|jangan\s+(telepon|telpon)/i.test(t)) add("kanal", "chat");
  if (!out.length && /\b(phk|dirumahkan|kehilangan pekerjaan|usaha sepi|gaji (dipotong|telat)|kena musibah|ditipu)\b/i.test(t)) add("kendala", "menyebut kendala pribadi");
  if (isSensitive(t) && !out.some((f) => f.kind === "kendala")) add("kendala", "menyebut kendala pribadi");
  // Fakta lain dalam pesan yang sensitif tidak disimpan.
  return isSensitive(t) ? out.filter((f) => f.kind === "kendala") : out;
}

/** Fakta baru menggantikan fakta jenis yang sama (kecuali janji dan kendala yang menumpuk, dibatasi). */
export function mergeFacts(current: Fact[], incoming: Omit<Fact, "id">[], newId: () => string = () => Math.random().toString(36).slice(2, 10)): Fact[] {
  let facts = [...current];
  for (const f of incoming) {
    if (f.kind !== "janji" && f.kind !== "kendala") facts = facts.filter((x) => x.kind !== f.kind);
    else if (facts.some((x) => x.kind === f.kind && x.value === f.value)) continue;
    facts.push({ ...f, id: newId() });
  }
  return facts.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_FACTS);
}

/** Ringkasan teks untuk Jennie; selalu diberi label supaya tidak dianggap sumber angka uang. */
export const memoryForPrompt = (facts: Fact[]) => facts.slice(0, 12).map((f) => `${factLabels[f.kind]}: ${f.value}`).join("; ");
