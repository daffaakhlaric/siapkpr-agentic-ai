// PDF campuran (mis. KK, buku nikah, dan NPWP digabung): dipecah per halaman menurut isinya, lalu tiap bagian dipetakan sendiri.
// Halaman tanpa petunjuk jenis ikut bagian sebelumnya (lanjutan halaman). Hanya PDF berteks; foto dan PDF pindaian tidak dipecah.
import { PDFDocument } from "pdf-lib";
import { pageKinds, type DocKind, type Evidence } from "./document-router";

export type Part = { kind: DocKind; pages: number[] };

/** Kelompok halaman berurutan per jenis; null bila berkas bukan campuran (kurang dari dua jenis berbeda). */
export function mixedParts(ev: Evidence): Part[] | null {
  if (!ev.isPdf || ev.encrypted || ev.scanned || ev.pages.length < 2) return null;
  const kinds = pageKinds(ev);
  const parts: Part[] = [];
  let lead = -1;
  kinds.forEach((k, i) => {
    const kind = k ?? parts.at(-1)?.kind ?? null;
    if (!kind) { lead = i; return; } // halaman awal tanpa petunjuk: menempel ke bagian pertama
    if (parts.at(-1)?.kind === kind) parts.at(-1)!.pages.push(i);
    else parts.push({ kind, pages: [i] });
  });
  if (lead >= 0 && parts.length) parts[0].pages.unshift(...Array.from({ length: lead + 1 }, (_, i) => i));
  const distinct = new Set(parts.map((p) => p.kind));
  return distinct.size >= 2 ? parts : null;
}

/** PDF baru berisi halaman terpilih. updateMetadata dimatikan supaya bytes sama untuk isi yang sama (deteksi duplikat). */
export async function extractPages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { updateMetadata: false });
  const out = await PDFDocument.create({ updateMetadata: false } as never);
  for (const p of await out.copyPages(src, pages)) out.addPage(p);
  return new Uint8Array(await out.save());
}
