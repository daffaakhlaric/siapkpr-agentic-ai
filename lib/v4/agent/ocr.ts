// Pembaca foto bukti. Tesseract dengan data bahasa lokal (lib/ocr-data), sama seperti OCR rekening koran: tidak ada unduhan.
import path from "node:path";

export type ProofOcr = (bytes: Uint8Array) => Promise<{ text: string; confidence: number }>;

export const tesseractOcr: ProofOcr = async (bytes) => {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, { langPath: path.join(process.cwd(), "lib", "ocr-data"), gzip: false, cacheMethod: "none" });
  try {
    const { data } = await worker.recognize(Buffer.from(bytes));
    return { text: String(data.text || ""), confidence: Number(data.confidence) || 0 };
  } finally {
    await worker.terminate();
  }
};
