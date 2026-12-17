// npm run sim:wa-live -- login [--phone 62...]   tautkan sesi penguji (QR di terminal, atau kode pairing bila --phone)
// npm run sim:wa-live -- run [--only W01] [--dir tests/wa-live/skenario]   jalankan skenario ke WA_TEST_TARGET
// npm run sim:wa-live -- --stop   hentikan run yang sedang berjalan (juga Ctrl+C)
// Wajib: ALLOW_WA_LIVE_TEST=1, WA_TEST_ALLOWLIST, WA_TEST_TARGET; menolak bila NODE_ENV=production. Lihat docs/PENGUJI-WA-RENCANA.md.
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { Guard, GuardError, loadConfig, mask } from "./wa-live/guard";
import { runScenario, writeReport, type Result, type Scenario } from "./wa-live/runner";
import { BaileysLiveClient } from "./wa-live/baileys-client";

const STOP = ".wa-live/STOP";
const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const has = (n: string) => process.argv.includes(n);

async function loadScenarios(dir: string, only?: string): Promise<Scenario[]> {
  const out: Scenario[] = [];
  for (const f of (await readdir(dir)).filter((x) => x.endsWith(".json")).sort()) out.push(...JSON.parse(await readFile(join(dir, f), "utf8")));
  return only ? out.filter((s) => only.split(",").some((o) => s.id.startsWith(o.trim()))) : out;
}
async function compare(base: string, runId: string, now: Result[]) {
  const runs = existsSync(base) ? (await readdir(base)).filter((d) => d !== runId && existsSync(join(base, d, "hasil.jsonl"))).sort() : [];
  const prev = runs.at(-1);
  if (!prev) return "# Perbandingan\n\nBelum ada run sebelumnya.\n";
  const old: Result[] = (await readFile(join(base, prev, "hasil.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  const med = (rs: Result[]) => { const a = rs.flatMap((r) => r.langkah.map((l) => l.balasan[0]?.ms).filter((x): x is number => x != null)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] / 1000 : null; };
  const lines = now.map((r) => { const o = old.find((x) => x.id === r.id); return `- ${r.id}: ${o ? (o.lulus === r.lulus ? (r.lulus ? "tetap lulus" : "tetap gagal") : r.lulus ? "BERUBAH: gagal → lulus" : "BERUBAH: lulus → gagal") : "baru"}`; });
  return `# Perbandingan dengan ${prev}\n\nBalasan pertama (median): ${med(old)?.toFixed(1) ?? "-"} dtk → ${med(now)?.toFixed(1) ?? "-"} dtk\n\n${lines.join("\n")}\n`;
}
function zip(dir: string, out: string) {
  if (process.platform === "win32") execFileSync("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${dir}\\*' -DestinationPath '${out}' -Force`], { stdio: "ignore" });
  else execFileSync("zip", ["-qr", out, "."], { cwd: dir, stdio: "ignore" });
}

async function main() {
  if (has("--stop")) { await mkdir(".wa-live", { recursive: true }); await writeFile(STOP, new Date().toISOString()); console.log("Permintaan berhenti dikirim. Run yang berjalan akan berhenti di langkah berikutnya."); return; }
  const cmd = process.argv.find((a, i) => i >= 2 && !a.startsWith("--") && process.argv[i - 1] !== "--phone" && process.argv[i - 1] !== "--only" && process.argv[i - 1] !== "--dir");
  const cfg = loadConfig();
  const client = new BaileysLiveClient();
  if (cmd === "login") {
    await client.connect({ pairingPhone: arg("--phone"), target: cfg.target, onQr: async (qr) => { const mod = "qrcode"; const q: any = await import(mod); console.log(await (q.default ?? q).toString(qr, { type: "terminal", small: true })); console.log("Pindai di WhatsApp: Perangkat tertaut > Tautkan perangkat."); }, onCode: (c) => console.log(`Kode pairing: ${c}\nMasukkan di WhatsApp: Perangkat tertaut > Tautkan dengan nomor telepon.`) });
    console.log("Sesi penguji tertaut dan tersimpan di .wa-live/auth (jangan dibagikan atau dikomit).");
    await client.close(); process.exit(0);
  }
  if (cmd !== "run") { console.log("Perintah: login | run | --stop"); process.exit(2); }
  if (!existsSync(".wa-live/auth")) throw new GuardError("Belum ada sesi penguji. Jalankan: npm run sim:wa-live -- login");
  await rm(STOP, { force: true });
  const scenarios = await loadScenarios(arg("--dir") ?? "tests/wa-live/skenario", arg("--only"));
  if (!scenarios.length) throw new GuardError("Tidak ada skenario yang cocok.");
  const guard = new Guard(cfg);
  const halt = () => guard.stop();
  process.on("SIGINT", halt);
  const poll = setInterval(() => { if (existsSync(STOP)) halt(); }, 1000);
  await client.connect({ target: cfg.target });
  console.log(`Terhubung. Target ${mask(cfg.target)}, ${scenarios.length} skenario.`);
  const results: Result[] = [];
  for (const sc of scenarios) {
    if (guard.stopped) break;
    try {
      const r = await runScenario(sc, client, guard, cfg.target);
      results.push(r);
      console.log(`${r.lulus ? "lulus" : "GAGAL"}  ${r.id}${r.masalah.length ? "  — " + r.masalah.join("; ") : ""}`);
    } catch (e) { if (e instanceof GuardError) { console.log(e.message); break; } throw e; }
    await client.wait(5000); // jeda antar skenario
  }
  clearInterval(poll);
  const runId = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const base = "tests/wa-live/hasil", dir = join(base, runId);
  await writeReport(dir, runId, results, cfg.target);
  await writeFile(join(dir, "perbandingan.md"), await compare(base, runId, results));
  try { zip(dir, join(base, `${runId}.zip`)); await rename(join(base, `${runId}.zip`), join(dir, "bundel.zip")); } catch { console.log("Bundel zip gagal dibuat (alat zip tidak tersedia); laporan tetap ada."); }
  console.log(`Laporan: ${dir}`);
  await client.close();
  process.exit(results.some((r) => !r.lulus) ? 1 : 0);
}
import { rename } from "node:fs/promises";
main().catch((e) => { console.error(e instanceof GuardError ? e.message : "Galat: " + (e instanceof Error ? e.message : String(e))); process.exit(2); });
