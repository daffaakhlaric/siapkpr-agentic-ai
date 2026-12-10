// Pembacaan balasan nasabah. Aturan kata kunci didahulukan (stop, keluhan, keringanan); sisanya boleh dibantu LLM.
export const intents = ["stop", "relief", "complaint", "ask_schedule", "ask_amount", "ask_tasks", "ask_upload", "ask_document", "ask_progress", "paid_claim", "promise", "greeting", "ack", "other"] as const;
export type Intent = (typeof intents)[number];

export function classify(text: string): Intent {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (/^(stop|berhenti|unsubscribe)[.!]*$/.test(t)) return "stop";
  if (/keringanan|restruktur|reschedul|mundur|diundur|undur|tunda|ditunda|ubah jadwal|ganti (jadwal|tanggal)|belum (ada|punya) (uang|dana)|tidak (sanggup|mampu)|ga(k)? (sanggup|mampu|bisa bayar)|\bphk\b|dipecat|sakit|meninggal|musibah|kecelakaan/.test(t)) return "relief";
  if (/kecewa|marah|komplain|keluhan|protes|penipu|tipu|lapor|ojk|ganggu|jangan (hubungi|kirim)|kesal|parah|brengsek|anjing|bangsat/.test(t)) return "complaint";
  const asks = [
    /(cara|gimana|bagaimana|di ?mana).*(unggah|upload|kirim).*bukti|(unggah|upload|kirim) bukti.*(cara|gimana|bagaimana|di ?mana)/.test(t) && "ask_upload",
    /kapan|jatuh tempo|tanggal berapa|jadwal/.test(t) && "ask_schedule",
    /berapa/.test(t) && /bayar|setor|tabung|nominal|cicil|angsur/.test(t) && "ask_amount",
    /tugas|milestone/.test(t) && "ask_tasks",
  ].filter(Boolean) as Intent[];
  if (asks.length === 1) return asks[0];
  if (!asks.length) {
    if (/surat|pernyataan|\bttd\b|tanda ?tangan|dokumen/.test(t)) return "ask_document";
    if (/terkumpul|tertabung|progres|progress|(sisa|tinggal|kurang) berapa|total tabungan/.test(t)) return "ask_progress";
    if (/(besok|lusa|nanti|minggu depan|sore ini|malam ini).*(bayar|transfer|setor|\btf\b|ttd|tanda ?tangan)|(bayar|transfer|setor|\btf\b).*(besok|lusa|nanti|minggu depan)/.test(t)) return "promise";
    if (/(sudah|udah|udh|barusan|baru saja|tadi).*(bayar|transfer|setor|\btf\b)|(bayar|transfer|setor|\btf\b).*(sudah|udah|udh|barusan|tadi)/.test(t)) return "paid_claim";
    if (/^(halo+|hallo|hai|hi|pagi|siang|sore|malam|selamat (pagi|siang|sore|malam)|assalamu'?alaikum|permisi)([\s,.!?]+(kak|min|pak|bu|admin))?[\s.!?]*$/.test(t)) return "greeting";
  }
  if (!asks.length && t.length <= 60 && /^((ok(e|ay)?|siap|baik|iya|ya|noted|terima ?kasih|makasih|thanks)[\s,.!]*)+(pak|bu|kak|min|ya)?[\s.!]*$/.test(t)) return "ack";
  return "other";
}

/** Nomor Indonesia ke bentuk 62xxxxxxxxxx; null bila tidak masuk akal. */
export function normalizePhone(raw: string): string | null {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("0")) d = "62" + d.slice(1);
  else if (d.startsWith("8")) d = "62" + d;
  return /^628\d{7,12}$/.test(d) ? d : null;
}
