// Pengenalan dokumen pengajuan yang dikirim lewat WhatsApp (dipakai simulasi; siap dipakai ulang untuk nasabah sungguhan).
import { documentList } from "./playbook-engine";

export type DocItem = { key: string; label: string };

/** Gaps dokumentGaps ("Rekening koran 2026-09", "KTP") dikelompokkan per jenis, urutan pertama muncul. */
export function docItems(gaps: string[]): DocItem[] {
  const groups = new Map<string, string[]>();
  for (const g of gaps) {
    const key = g.replace(/ \d{4}-\d{2}$/, "").toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), g]);
  }
  return [...groups].map(([key, list]) => ({ key, label: documentList(list) }));
}

const keywords: [RegExp, RegExp][] = [
  [/rekening koran/, /rekening|rek\.? ?koran|mutasi|bank ?statement/],
  [/slip gaji/, /slip|gaji|payslip/],
  [/ktp/, /\bktp\b|e-?ktp|identitas/],
  [/npwp/, /npwp/],
  [/surat keterangan kerja/, /keterangan kerja|sk kerja|surat kerja/],
  [/nib/, /\bnib\b|izin usaha/],
  [/penghasilan/, /penghasilan|pendapatan|omzet/],
];

/** Jenis dokumen dari keterangan pengirim; hanya mengembalikan yang masih kurang. */
export function matchDocument(caption: string, remaining: DocItem[]): DocItem | null {
  const t = caption.toLowerCase();
  if (!t.trim()) return null;
  for (const [kind, words] of keywords) {
    if (!words.test(t)) continue;
    const hit = remaining.find((r) => kind.test(r.key));
    if (hit) return hit;
  }
  return null;
}
