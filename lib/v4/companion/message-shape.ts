// Bentuk pesan ala chat (Fase 3D): pesan panjang dipecah menjadi 2 sampai 3 gelembung pendek, pembuka bervariasi,
// dan jeda mengetik yang wajar. Tidak mengubah isi, angka, atau urutan kalimat.

/** Memecah di batas kalimat. Pesan pendek tetap satu gelembung; paling banyak 3 gelembung. */
export function splitBubbles(text: string, target = 200, max = 3): string[] {
  const body = text.trim();
  if (body.length <= target * 1.25) return [body];
  // Daftar bernomor atau berpoin tidak boleh terpotong ("6." di satu gelembung, isinya di gelembung lain): satu gelembung utuh.
  if (/^\s*(\d+[.)]|[•\-*])\s/m.test(body)) return [body];
  const sentences = body.split(/(?<=[.!?])\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && (cur + " " + s).length > target && out.length < max - 1) {
      out.push(cur);
      cur = s;
    } else cur = cur ? cur + " " + s : s;
  }
  if (cur) out.push(cur);
  return out;
}

/** Jeda mengetik dalam milidetik, sebanding dengan panjang pesan, dibatasi supaya tidak menahan antrean. */
export const typingDelay = (len: number) => Math.min(3500, Math.max(600, Math.round(len * 25)));

const OPENERS = (n: string) => [`Halo ${n}, `, `Hai ${n}, `, `Halo Kak ${n}, `, `Kak ${n}, `];

/** Mengganti pembuka "Halo {nama}, " dengan variasi yang berbeda dari beberapa pesan keluar terakhir ke nasabah yang sama. */
export function varyOpener(body: string, name: string, previous: string[]): string {
  const first = `Halo ${name}, `;
  if (!name || !body.startsWith(first)) return body;
  const used = new Set(previous.map((p) => OPENERS(name).find((o) => p.startsWith(o)) ?? "").filter(Boolean));
  const list = OPENERS(name);
  const start = previous.length % list.length;
  for (let i = 0; i < list.length; i++) {
    const c = list[(start + i) % list.length];
    if (!used.has(c)) return c + body.slice(first.length);
  }
  return body;
}

export const INTRO = "saya Jennie, asisten digital SiapKPR";
/** Perkenalan pada pesan pertama ke nomor ini. Pesan yang sudah menyebut Jennie atau yang diketik admin tidak diubah. */
export function introduce(body: string, name: string): string {
  if (/jennie/i.test(body)) return body;
  const first = `Halo ${name}, `;
  if (name && body.startsWith(first)) {
    const rest = body.slice(first.length);
    return `${first}${INTRO}. ${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
  }
  return `Halo, ${INTRO}. ${body}`;
}

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
/** Pengingat berikutnya untuk hal yang sama merujuk pengingat sebelumnya ("sebagai tindak lanjut pesan kemarin"). */
export function referToPrevious(body: string, name: string, previousSentAt: string, now: Date): string {
  const days = Math.floor((now.getTime() - Date.parse(previousSentAt)) / 86_400_000);
  const when = days <= 0 ? "tadi" : days === 1 ? "kemarin" : days <= 6 ? `${days} hari lalu` : `tanggal ${new Date(previousSentAt).getDate()} ${MONTHS[new Date(previousSentAt).getMonth()]}`;
  const first = `Halo ${name}, `;
  const link = `sebagai tindak lanjut pesan saya ${when}: `;
  return name && body.startsWith(first) ? first + link + body.slice(first.length) : `${link.charAt(0).toUpperCase()}${link.slice(1)}${body}`;
}
