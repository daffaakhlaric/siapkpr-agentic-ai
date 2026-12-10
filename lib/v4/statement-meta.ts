// Nama bank, pemilik rekening, dan 4 digit akhir nomor rekening dari kepala rekening koran (halaman awal).
// Hanya yang jelas terbaca; selain itu kosong (petugas mengisi). Tidak ada tebakan dari konteks lain.
export type StatementMeta = { bank?: string; holder?: string; account_last4?: string };

const banks: [RegExp, string][] = [
  [/BANK\s+CENTRAL\s+ASIA|\bBCA\b|MyBCA|REKENING\s+TAHAPAN/i, "BCA"],
  [/BANK\s+RAKYAT\s+INDONESIA|\bBRI\b|BRIMO|Melayani\s+Dengan\s+Setulus\s+Hati/i, "BRI"],
  [/BANK\s+MANDIRI|\bMANDIRI\b|LIVIN/i, "Mandiri"],
  [/BANK\s+NEGARA\s+INDONESIA|\bBNI\b/i, "BNI"],
  [/BANK\s+TABUNGAN\s+NEGARA|\bBTN\b/i, "BTN"],
  [/BANK\s+SYARIAH\s+INDONESIA|\bBSI\b/i, "BSI"],
  [/CIMB\s+NIAGA|\bCIMB\b/i, "CIMB Niaga"],
  [/BANK\s+PERMATA|\bPERMATA\b/i, "Permata"],
  [/BANK\s+DANAMON|\bDANAMON\b/i, "Danamon"],
  [/\bOCBC\b/i, "OCBC"],
  [/BANK\s+JAGO|\bJAGO\b/i, "Jago"],
  [/BANK\s+MEGA|\bMEGA\b/i, "Mega"],
  [/\bMAYBANK\b/i, "Maybank"],
  [/BANK\s+PANIN|\bPANIN\b/i, "Panin"],
];
const nameWord = "[A-Z][A-Z.'-]{1,}";
const nameRe = new RegExp("^(" + nameWord + "(?:\\s+" + nameWord + "){0,5})");

export function extractStatementMeta(pages: { text: string }[]): StatementMeta {
  const head = pages.slice(0, 2).map((p) => p.text).join("\n");
  const out: StatementMeta = {};
  for (const [re, name] of banks) if (re.test(head)) { out.bank = name; break; }
  const lines = head.split(/\r?\n/).map((l) => l.trim());
  // Nomor rekening: "NO. REKENING : 2520908431", "No. Rekening + 737101014263539", "Nomor Rekening: ..."
  const acct = /(?:NO\.?|NOMOR)\s*REKENING\s*[:+=\-]?\s*([0-9][0-9 .-]{5,24})/i.exec(head);
  if (acct) {
    const digits = acct[1].replace(/\D/g, "");
    if (digits.length >= 6) out.account_last4 = digits.slice(-4);
  }
  // Pemilik: baris sebelum "NO. REKENING" pada kolom yang sama (BCA), atau baris setelah "Kepada Yth." (BRI), atau "Nama : ...".
  for (let i = 0; i < lines.length && !out.holder; i++) {
    const l = lines[i];
    const same = /^(.+?)\s+(?:NO\.?|NOMOR)\s*REKENING\b/i.exec(l);
    if (same) { const m = nameRe.exec(same[1].trim()); if (m && m[1].length >= 4) { out.holder = m[1]; break; } }
    if (/^Kepada\s+Yth/i.test(l)) {
      const after = l.replace(/^Kepada\s+Yth\.?\s*\/?\s*(?:To)?\s*[:.]?\s*/i, "");
      for (const c of [after, lines[i + 1] || "", lines[i + 2] || ""]) { const m = nameRe.exec(c.trim()); if (m && m[1].length >= 4 && !/STATEMENT|TRANSAKSI|PERIODE|TANGGAL/.test(m[1])) { out.holder = m[1]; break; } }
    }
    const nm = /^(?:Nama(?:\s+Nasabah|\s+Pemilik)?|Name|Account\s+Name)\s*[:\-]\s*(.+)$/i.exec(l);
    if (nm) { const m = nameRe.exec(nm[1].trim().toUpperCase()); if (m && m[1].length >= 4) out.holder = m[1]; }
  }
  return out;
}
