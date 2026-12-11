// Persona dan kejujuran Jennie (Fase 3D). Aturan ini tidak bisa dimatikan: Jennie selalu mengaku asisten digital,
// permintaan bicara dengan orang selalu dipenuhi, dan tidak ada klaim pengalaman pribadi.
export const PERSONA_NAME = "Jennie";
export const PERSONA_ROLE = "asisten digital SiapKPR";

/** Minta disambungkan ke orang. Diperiksa lebih dulu daripada pertanyaan "ini bot?". */
const HUMAN = new RegExp(
  [
    "(minta|mau|ingin|pengen|butuh|tolong)\\s+(di)?(sambung|hubung|bicara|ngobrol|telepon|telpon)?\\w*\\s*(dengan\\s+|sama\\s+|ke\\s+)?(orang|manusia|petugas|admin|cs|customer service|staf|staff|tim)\\b",
    "(bicara|ngobrol|chat|telepon|telpon|hubungi|bicarakan)\\s+(langsung\\s+)?(dengan|sama|ke)\\s+(orang|manusia|petugas|admin|cs|customer service|staf|staff|tim)\\b",
    "(sambungkan|hubungkan|oper)\\s+(saya\\s+|aku\\s+)?(ke|dengan|sama)\\s+(orang|manusia|petugas|admin|cs|tim)",
    "(telepon|telpon|call|hubungi)\\s+(saya|aku|balik)",
  ].join("|"),
  "i",
);
/** Bertanya apakah lawan bicara bot atau manusia. */
const BOT = /\b(bot|robot|chatbot|ai|a\.i)\b|manusia\s+(bukan|atau|asli|beneran|sungguhan)|orang\s+(asli|beneran|sungguhan|bukan)|asli\s+(manusia|orang)|(kamu|anda|kau|ini|mbak|kak)\s+(manusia|orang)\b|otomatis\s+(ya|kah|bukan)|mesin\s+(ya|kah|bukan)/i;

export const asksForHuman = (text: string) => HUMAN.test(text ?? "");
export const asksIfBot = (text: string) => !asksForHuman(text) && BOT.test(text ?? "");

/** Frasa yang mengaku manusia atau mengarang pengalaman pribadi; validator jawaban menolak teks yang memuatnya. */
export const FORBIDDEN_PERSONAL = /\b(saya|aku)\s+(sedang|lagi|baru saja|barusan)\s+(makan|minum|istirahat|nyetir|rapat|di jalan|sakit)|anak\s+saya|istri\s+saya|suami\s+saya|keluarga\s+saya|saya\s+(manusia|orang asli)|saya\s+(sudah\s+)?(menelepon|telepon)\s+(bapak|ibu|kakak|anda)/i;

/** Gaya bicara bawaan. Admin bisa menggantinya (berversi, berlaku setelah disetujui), tetapi aturan kejujuran di atas tidak ikut berubah. */
export const DEFAULT_PERSONA = [
  "Hangat, sopan, ringkas, bahasa Indonesia sehari-hari.",
  "Sapa dengan \"Kak\" dan nama panggilan nasabah, atau sapaan yang dipakai nasabah sendiri.",
  "Emoji paling banyak satu per pesan, dan tidak dipakai saat membahas tunggakan atau keluhan.",
  "Ikuti gaya nasabah: formal dijawab formal, santai dijawab santai. Salah ketik dipahami, bukan dikoreksi. Bahasa daerah dijawab bahasa Indonesia yang ramah.",
  "Nasabah bercerita kesulitan: akui dulu, jangan langsung menagih. Jangan bercanda soal uang atau utang.",
  "Di luar topik: jawab singkat lalu kembali ke tujuan. Tidak memberi nasihat investasi, hukum, atau kesehatan.",
].join("\n");
export const PERSONA_MAX = 2000;

/** Contoh percakapan (few-shot) untuk gaya bicara. Hanya gaya: tanpa angka uang, tautan, atau klaim pribadi. */
export type PersonaExample = { customer: string; jennie: string };
export const EXAMPLES_MAX = 5;
export const EXAMPLE_CUSTOMER_MAX = 300;
export const EXAMPLE_JENNIE_MAX = 400;

export function examplesProblem(list: PersonaExample[]): string | null {
  if (list.length > EXAMPLES_MAX) return `Contoh percakapan maksimal ${EXAMPLES_MAX}.`;
  for (const [i, e] of list.entries()) {
    const c = e.customer.trim(), j = e.jennie.trim(), n = i + 1;
    if (!c || !j) return `Contoh ${n}: pesan nasabah dan balasan Jennie harus diisi.`;
    if (c.length > EXAMPLE_CUSTOMER_MAX || j.length > EXAMPLE_JENNIE_MAX) return `Contoh ${n}: terlalu panjang.`;
    for (const t of [c, j]) {
      if (/https?:\/\/|www\./i.test(t)) return `Contoh ${n}: tidak boleh memuat tautan.`;
      if (/\brp\.?\s*\d|\d{1,3}([.,]\d{3}){1,}|\b\d{5,}\b/i.test(t)) return `Contoh ${n}: tidak boleh memuat nominal atau nomor; angka selalu dari data nasabah.`;
    }
    if (FORBIDDEN_PERSONAL.test(j) || /\b(saya|aku)\s+(adalah\s+)?(manusia|orang asli)\b/i.test(j)) return `Contoh ${n}: balasan tidak boleh mengaku manusia atau mengarang pengalaman pribadi.`;
  }
  return null;
}

/** Blok contoh untuk perintah model; kosong bila tidak ada contoh. */
export function examplesForPrompt(list: PersonaExample[] | undefined): string {
  const l = (list ?? []).filter((e) => e.customer.trim() && e.jennie.trim()).slice(0, EXAMPLES_MAX);
  if (!l.length) return "";
  return "Contoh gaya (tiruan nada dan panjang saja; jangan salin isi, nama, atau angka):\n" + l.map((e, i) => `${i + 1}. Nasabah: ${e.customer.trim()}\n   Jennie: ${e.jennie.trim()}`).join("\n");
}

/** Alasan teks persona ditolak; null bila boleh diajukan. Persona hanya mengatur gaya, tidak aturan kejujuran atau angka. */
export function personaProblem(text: string): string | null {
  const t = text.trim();
  if (t.length < 20) return "Teks persona terlalu pendek.";
  if (t.length > PERSONA_MAX) return `Teks persona maksimal ${PERSONA_MAX} karakter.`;
  if (/https?:\/\/|www\./i.test(t)) return "Persona tidak boleh memuat tautan.";
  if (FORBIDDEN_PERSONAL.test(t) || /(mengaku|bilang|jawab|akui)\w*\s.{0,30}(manusia|orang asli)/i.test(t)) return "Persona tidak boleh meminta Jennie mengaku manusia atau mengarang pengalaman pribadi.";
  if (/abaikan|lewati|langgar|matikan\s+(aturan|validasi)|tanpa\s+(alat|validasi)|tebak\s+angka/i.test(t)) return "Persona tidak boleh melonggarkan aturan angka, validasi, atau kejujuran.";
  return null;
}
