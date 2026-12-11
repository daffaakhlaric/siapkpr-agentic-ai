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
