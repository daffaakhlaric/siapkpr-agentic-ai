// Uji asap layanan verifikasi (BERBAYAR). Dijalankan PEMILIK di terminalnya sendiri, bukan di tes otomatis.
// Satu panggilan per layanan yang tersambung (saat ini: Multiplatform detection v11), memakai NIK dan nomor contoh
// dari dokumentasi vendor (bukan orang sungguhan). Kunci dibaca dari environment dan tidak pernah dicetak.
//
// Pakai:
//   ADVANCE_ACCESS_KEY=... ADVANCE_SECRET_KEY=... node scripts/vendor-smoke.mjs --ya
// Opsional: ADVANCE_API_BASE (bawaan https://api.advance.ai), SMOKE_NIK, SMOKE_PHONE (bawaan: contoh dokumentasi).
import { createHash } from "node:crypto";

const base = (process.env.ADVANCE_API_BASE || "https://api.advance.ai").replace(/\/$/, "");
const accessKey = process.env.ADVANCE_ACCESS_KEY, secretKey = process.env.ADVANCE_SECRET_KEY;
// Contoh yang tercetak di dokumentasi vendor (bukan data orang sungguhan).
const nik = process.env.SMOKE_NIK || "1234567890123456";
const phone = process.env.SMOKE_PHONE || "+6281241472136";
if (!accessKey || !secretKey) {
  console.error("Isi ADVANCE_ACCESS_KEY dan ADVANCE_SECRET_KEY di environment terminal (bukan di file).");
  process.exit(1);
}
if (!process.argv.includes("--ya")) {
  console.error("PERINGATAN: panggilan ini BERBAYAR (Multiplatform detection: SUCCESS dan NO_QUERY_RECORD ditagih).\nJalankan ulang dengan --ya bila setuju.");
  process.exit(1);
}
async function post(path, body, token) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { "X-ACCESS-TOKEN": token } : {}) }, body: JSON.stringify(body), signal: ctrl.signal });
    return { http: r.status, json: await r.json().catch(() => null) };
  } finally {
    clearTimeout(t);
  }
}
const timestamp = Date.now();
const signature = createHash("sha256").update(`${accessKey}${secretKey}${timestamp}`).digest("hex");
const tok = await post("/openapi/auth/ticket/v1/generate-token", { accessKey, timestamp, signature, periodSecond: "600" });
console.log(`Token: HTTP ${tok.http} code=${tok.json?.code} pricing=${tok.json?.pricingStrategy} transactionId=${tok.json?.transactionId ?? "-"}`);
if (tok.json?.code !== "SUCCESS") process.exit(1);
const mp = await post("/openapi/default-detection/v11/multi-platform", { idNumber: nik, phoneNumber: phone, includeSelf: "exclude" }, tok.json.data.token);
const features = mp.json?.data && typeof mp.json.data === "object" ? Object.keys(mp.json.data).filter((k) => /^GD_X_\d+$/.test(k)).length : 0;
console.log(`Multiplatform detection: HTTP ${mp.http} code=${mp.json?.code} pricing=${mp.json?.pricingStrategy} transactionId=${mp.json?.transactionId ?? "-"} fitur=${features}`);
console.log("Validasi nomor HP, Profil perusahaan pemberi kerja, Verifikasi alamat: belum tersambung (lihat docs/VENDOR-VERIFICATION.md).");
