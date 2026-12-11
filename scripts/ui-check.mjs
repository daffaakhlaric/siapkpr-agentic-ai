// Screenshot halaman bank untuk dibandingkan dengan mockup (docs/mockup). Butuh `npm run dev` berjalan.
// Pakai: UI_CHECK_EMAIL=admin@btn.co.id UI_CHECK_PASSWORD=... UI_CHECK_PREFIX=sesudah node scripts/ui-check.mjs [halaman...]
// Password hanya dibaca dari environment, tidak disimpan.
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import nextEnv from "@next/env";

const base = process.env.UI_CHECK_BASE || "http://127.0.0.1:3000";
const email = process.env.UI_CHECK_EMAIL || "admin@btn.co.id";
const password = process.env.UI_CHECK_PASSWORD;
const prefix = process.env.UI_CHECK_PREFIX || "sesudah";
const width = Number(process.env.UI_CHECK_WIDTH || 1440);
const outDir = process.env.UI_CHECK_DIR || "docs/ui-check";
if (!password) throw new Error("Isi UI_CHECK_PASSWORD.");

// Cari satu lead milik organisasi akun ini untuk halaman detail (lewat API aplikasi, bukan service role).
nextEnv.loadEnvConfig(process.cwd(), false, { info: () => {}, error: console.error });
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const { data: session, error } = await sb.auth.signInWithPassword({ email, password });
if (error) throw new Error("Login gagal: " + error.message);
const leads = await fetch(base + "/api/v2?resource=leads&limit=5", { headers: { authorization: "Bearer " + session.session.access_token } }).then((r) => r.json());
// Lead untuk halaman detail: utamakan draf uji ("Draf"/"Draft"), bukan nasabah sungguhan.
async function allLeadsFirstAsync(prefix) {
  const all = await fetch(base + "/api/v2?resource=leads&limit=100", { headers: { authorization: "Bearer " + session.session.access_token } }).then((r) => r.json());
  return all.rows?.find((r) => r.id.startsWith(prefix))?.id;
}
// UI_CHECK_LEAD: awalan id lead tertentu (mis. nasabah uji); bawaan draf uji pertama.
const lead = (process.env.UI_CHECK_LEAD && (await allLeadsFirstAsync(process.env.UI_CHECK_LEAD))) || (leads.rows?.find((r) => /^draf/i.test(r.name)) || leads.rows?.[0])?.id;
// Nama nasabah sungguhan disamarkan di screenshot (tanpa data pribadi). Draf uji dibiarkan.
const allLeads = await fetch(base + "/api/v2?resource=leads&limit=100", { headers: { authorization: "Bearer " + session.session.access_token } }).then((r) => r.json());
// Nama dari SkorPintar (tab "Dari SkorPintar", 3 halaman pertama) juga disamarkan.
const provider = [];
for (const p of ["1", "2", "3"]) {
  const res = await fetch(base + `/api/v2?resource=provider-leads&page=${p}&bi=false`, { headers: { authorization: "Bearer " + session.session.access_token } }).then((r) => r.json()).catch(() => ({}));
  const list = res.data || res.rows || [];
  for (const r of Array.isArray(list) ? list : []) provider.push(r.borrower_name, r.customer_name, r.name, r.full_name, r.sales_name, r.assigned_sales_name);
}
const realNames = [...new Set([...(allLeads.rows || []).map((r) => r.name), ...provider].filter((n) => typeof n === "string" && n.trim().length > 2 && !/^draf/i.test(n)))].sort((a, b) => b.length - a.length);

// UI_CHECK_SET=admin: halaman portal admin SiapKPR (organization_admin).
const adminPages = [
  ["dashboard", "/operations/dashboard"],
  ["nasabah", "/leads"],
  ["pengajuan-baru", "/leads/new"],
  ["bukti-bayar", "/operations/proofs"],
  ["jadwal-rescore", "/operations/rescore"],
  ["master-proyek", "/operations/projects"],
  ["laporan", "/operations/reports"],
  ["companion", "/operations/companion"],
  ["companion-nasabah", "/operations/companion?tab=nasabah"],
  ["companion-dokumen", "/operations/companion?tab=dokumen"],
  ["companion-aturan", "/operations/companion?tab=aturan"],
  ["companion-pengaturan", "/operations/companion?tab=pengaturan"],
  ["whatsapp", "/operations/whatsapp"],
  ["lengkapi", "/operations/lengkapi"],
  ["simulasi", "/operations/simulator"],
  ["inbox", "/operations/inbox"],
  ...(lead
    ? ["overview", "verifikasi", "documents", "lokasi", "bi", "financial", "skor", "rac", "simulasi", "rescore", "sto", "cicilan", "menabung", "pembayaran", "percakapan", "activity"].map((t) => ["detail-" + t, `/leads/${lead}?tab=${t}`]).concat([["inbox-thread", `/operations/inbox?lead=${lead}`]])
    : []),
];
const bankPages = [
  ["antrean", "/leads"],
  ["pengajuan-baru", "/leads/new"],
  ["lengkapi", "/operations/lengkapi"],
  ["riwayat", "/operations/history"],
  ["insight", "/operations/insights"],
  ["vip", "/operations/vip"],
  ["peringatan", "/operations/alerts"],
  ["token", "/operations/tokens"],
  ["audit", "/operations/audit"],
  ...(lead
    ? [
        ["detail-ringkasan", `/leads/${lead}`],
        ["detail-verifikasi", `/leads/${lead}?tab=verifikasi`],
        ["detail-lokasi", `/leads/${lead}?tab=lokasi`],
        ["detail-slik", `/leads/${lead}?tab=bi`],
        ["detail-keuangan", `/leads/${lead}?tab=financial`],
        ["detail-skor", `/leads/${lead}?tab=skor`],
        ["detail-rac", `/leads/${lead}?tab=rac`],
        ["detail-simulasi", `/leads/${lead}?tab=simulasi`],
        ["detail-riwayat", `/leads/${lead}?tab=activity`],
        // Langkah 2 (hasil OCR KTP) sengaja tidak di-screenshot: berisi data identitas lengkap.
        ["form-langkah-4", `/leads/new?lead=${lead}&step=4`],
        ["form-langkah-6", `/leads/new?lead=${lead}&step=6`],
        ["form-langkah-7", `/leads/new?lead=${lead}&step=7`],
        ["form-langkah-8", `/leads/new?lead=${lead}&step=8`],
      ]
    : []),
];
const pages = process.env.UI_CHECK_SET === "admin" ? adminPages : bankPages;
const only = process.argv.slice(2);
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text().slice(0, 200)); });
await page.goto(base + "/login", { waitUntil: "networkidle", timeout: 180000 });
await page.fill("input[name=email]", email);
await page.fill("input[type=password]", password);
await page.locator("form button:not([type=button])").last().click();
await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 });
for (const [name, url] of pages) {
  if (only.length && !only.includes(name)) continue;
  await page.goto(base + url, { waitUntil: "networkidle", timeout: 180000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.evaluate((names) => {
    const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
    const map = names.map((n, i) => [n, "Nasabah Contoh " + (i + 1), initials(n)]);
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      let t = node.nodeValue || "";
      for (const [n, alias, ini] of map) { t = t.split(n).join(alias); if (t.trim() === ini) t = t.replace(ini, "NC"); }
      t = t.replace(/\b\d{16}\b/g, "••••••••••••••••");
      // Nomor HP (08…, 628…, +628…) juga disamarkan.
      t = t.replace(/(\+?62|0)8[\d\s-]{7,14}\d/g, "08••••••••");
      node.nodeValue = t;
    }
  }, realNames);
  await page.screenshot({ path: `${outDir}/${prefix}-${name}.png`, fullPage: true });
  console.log("OK", name);
}
console.log("galat halaman:", errors.length ? errors : "tidak ada");
await browser.close();
