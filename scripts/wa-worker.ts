// Worker WhatsApp, proses terpisah dari server web: npx tsx scripts/wa-worker.ts
// Env (nama): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, INTEGRATION_ENCRYPTION_KEY, WA_ORG_ID, WA_WORKER_TOKEN,
// WA_WORKER_PORT, WA_TRANSPORT, WA_ADMIN_NUMBER, WA_AGENT_USER_ID, AI_API_KEY, AI_BASE_URL, AI_MODEL. Lihat docs/AGEN-WA.md.
import { createServer } from "node:http";
import { optedIn } from "../lib/v4/agent/tools";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import * as nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { classifyText } from "../lib/ai";
import { aiEnv } from "../lib/v4/agent/ai-config";
import { BaileysTransport } from "../lib/v4/agent/baileys";
import { dispatch, fastCycle, handleInbound, plan, queueMessage, latencySink } from "../lib/v4/agent/engine";
import { releaseProspects } from "../lib/v4/companion/prospect";
import { handlePortalEntry } from "../lib/v4/companion/portal-flow";
import { bankFromText } from "../lib/v4/portal-bank";
import { listingFromText } from "../lib/v4/companion/portal-listings";
import { tick } from "../lib/v4/agent/playbook-engine";
import { intents, normalizePhone } from "../lib/v4/agent/inbound";
import { emptyReading, parseProof } from "../lib/v4/agent/proof";
import { tesseractOcr } from "../lib/v4/agent/ocr";
import { llmChat } from "../lib/llm";
import type { ConversationDeps } from "../lib/v4/companion/conversation-intake";
import { readEvidence } from "../lib/v4/companion/document-evidence";
import { aiMilestones } from "../lib/v4/companion/milestones-ai";
import { aiStatementCategories } from "../lib/v4/companion/statement-ai";
import type { DocumentDeps } from "../lib/v4/companion/document-intake";
import { ocrAllPages } from "../lib/v4/statement-ocr";
import { wibDate } from "../lib/v4/agent/policy";
import { createBiRunner } from "../lib/v4/agent/bi-runner";
import { SupabaseStore } from "../lib/v4/agent/supabase-store";
import { SimSession } from "../lib/v4/agent/sim-session";
import { simCommand } from "../lib/v4/agent/simulator";
import { CloudApiTransport, MockTransport, type WhatsAppTransport } from "../lib/v4/agent/transport";
import type { TransportName } from "../lib/v4/agent/types";

((nextEnv as any).default ?? nextEnv).loadEnvConfig(process.cwd());
const env = process.env;
const url = env.NEXT_PUBLIC_SUPABASE_URL,
  key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY,
  org = env.WA_ORG_ID,
  token = env.WA_WORKER_TOKEN,
  port = Number(env.WA_WORKER_PORT) || 3101;
if (!url || !key || !org || !token || token.length < 24 || !env.INTEGRATION_ENCRYPTION_KEY)
  throw new Error("Isi NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, INTEGRATION_ENCRYPTION_KEY, WA_ORG_ID, dan WA_WORKER_TOKEN (minimal 24 karakter).");

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const store = new SupabaseStore(db, org);
// Satu nomor WhatsApp untuk beberapa organisasi (mis. demo Bank BRI memakai nomor SiapKPR). Organisasi pertama (WA_ORG_ID) memegang sesi dan pilihan transport;
// WA_EXTRA_ORG_IDS (dipisah koma) hanya menambah antrean kirim, siklus agen, dan pencocokan pesan masuk lewat nomor nasabah masing-masing.
const portalOrg = env.WA_PORTAL_ORG_ID?.trim() || null;
// Portal BTN (demo, nomor WhatsApp sama): organisasi sendiri; bank dikenali dari teks pesan portal ("KPR BTN").
const portalBtnOrg = env.WA_PORTAL_BTN_ORG_ID?.trim() || null;
const portalOrgOf = (text: string | null | undefined) => (bankFromText(text) === "btn" ? portalBtnOrg : portalOrg);
const isPortalOrg = (o: string) => !!o && (o === portalOrg || o === portalBtnOrg);
const extraOrgs = (env.WA_EXTRA_ORG_IDS || "").split(",").map((v) => v.trim()).filter((v) => v && v !== org);
const stores = [{ org, store }, ...extraOrgs.map((o) => ({ org: o, store: new SupabaseStore(db, o) }))];
// Pengguna agen per organisasi: organisasi utama memakai WA_AGENT_USER_ID, lainnya admin organisasi pertama yang ditemukan.
const agentUsers = new Map<string, string | undefined>([[org, env.WA_AGENT_USER_ID]]);
async function agentUserOf(o: string) {
  if (agentUsers.has(o)) return agentUsers.get(o);
  const { data } = await db.from("organization_members").select("user_id").eq("organization_id", o).eq("role", "organization_admin").limit(1).maybeSingle();
  agentUsers.set(o, data?.user_id as string | undefined);
  return agentUsers.get(o);
}
// Gerbang kirim sungguhan ada di env worker: tanpa WA_TRANSPORT (atau "mock"), pilihan di halaman admin diabaikan.
const allowed: TransportName = env.WA_TRANSPORT === "baileys" || env.WA_TRANSPORT === "cloud-api" ? env.WA_TRANSPORT : "mock";

const session = {
  async load() {
    const { data, error } = await db.from("wa_session").select("session_cipher").eq("organization_id", org).maybeSingle();
    if (error) throw new Error("Sesi WhatsApp gagal dibaca. Pastikan migrasi 202612090001 sudah diterapkan.");
    return (data?.session_cipher as string) || null;
  },
  async save(session_cipher: string | null) {
    const { error } = await db.from("wa_session").upsert({ organization_id: org, session_cipher }, { onConflict: "organization_id" });
    if (error) console.error("Sesi WhatsApp gagal disimpan.");
  },
};

const readProofFor = (org: string) => async (image: { bytes: Uint8Array; mime: string }, leadId: string) => {
  let path: string | null = `${org}/${leadId}/${randomUUID()}`;
  const up = await db.storage.from("lead-documents").upload(path, image.bytes, { contentType: image.mime });
  if (up.error) path = null;
  else {
    const doc = await db.from("v2_documents").insert({ organization_id: org, lead_id: leadId, path, name: "bukti-bayar-whatsapp.jpg", mime: image.mime, size: image.bytes.length, category: "payment_proof", sha256: createHash("sha256").update(image.bytes).digest("hex") });
    if (doc.error) {
      console.error("Bukti bayar gagal didaftarkan sebagai dokumen.");
      await db.storage.from("lead-documents").remove([path]);
      path = null; // tanpa dokumen tidak boleh divalidasi otomatis
    }
  }
  try {
    const { text, confidence } = await tesseractOcr(image.bytes);
    return { ...parseProof(text), confidence, path };
  } catch {
    return { ...emptyReading, path };
  }
};

let transport: WhatsAppTransport = new MockTransport();
let transportName: TransportName = "mock";
let inbox: Promise<unknown> = Promise.resolve();
// Router dokumen: isi berkas dibaca dengan teks PDF, OCR foto, dan OCR PDF pindaian. Model hanya bila docAi menyala (document-intake memeriksanya).
const documentDeps: DocumentDeps = {
  evidence: (bytes, mime, name) => readEvidence(bytes, mime, name, { ocr: tesseractOcr, ocrPdf: (b) => ocrAllPages(b) }),
  categorize: async (rows) => aiStatementCategories(rows, await aiSettings()),
  llmKind: async (masked) => classifyText(masked, ["statement", "salary", "employment", "ktp", "kk", "nib", "other"] as const, await aiSettings()),
};
// Percakapan Jennie dengan alat (Fase 3). Hanya Claude; tanpa kunci atau penyedia lain llmChat tidak memanggil apa pun dan templat lama berjalan.
const conversationDeps: ConversationDeps = {
  model: async (req) => {
    const r = await llmChat(await aiSettings(), { system: req.system, messages: req.messages, tools: req.tools, maxTokens: 700, cacheSystem: true });
    return r.ok ? { blocks: r.blocks, stop: r.stop } : null;
  },
};
const classify = async (text: string) => (await classifyText(text, intents.filter((i) => i !== "stop"), await aiSettings())) ?? "other";
// Simulasi lewat WhatsApp: nomor admin berperan sebagai nasabah karangan. Tidak menulis database (lihat sim-session.ts).
const simSession = new SimSession({
  transport: () => transport,
  transportName: () => transportName,
  adminPhone: normalizePhone(env.WA_ADMIN_NUMBER || ""),
  inboundDeps: { llm: classify },
  pickDocument: async (caption, labels) => (caption.trim() ? classifyText(caption, labels, await aiSettings()) : null),
  ocrProof: async (image) => {
    const { text } = await tesseractOcr(image.bytes);
    const p = parseProof(text);
    return { amount: p.amount ?? null, date: p.date ?? null };
  },
});

async function create(name: TransportName): Promise<WhatsAppTransport> {
  if (name === "cloud-api") return new CloudApiTransport();
  if (name !== "baileys") return new MockTransport();
  const moduleName = "baileys"; // nama lewat variabel: paket baru dibutuhkan saat worker memakai Baileys
  const lib: any = await import(moduleName).catch(() => {
    throw new Error("Paket Baileys belum terpasang. Jalankan: npm install baileys qrcode");
  });
  return new BaileysTransport(lib, session);
}
let lastError: string | null = null;
async function use(name: TransportName) {
  if (transport instanceof BaileysTransport) await transport.stop();
  transport = await create(name);
  transportName = name;
  // Segera setelah pesan tiba (sebelum media diunduh dan sebelum antrean): centang biru dan "mengetik" untuk nomor nasabah yang dikenal.
  transport.onArrive?.((from, waId) => {
    const t0 = Date.now();
    void (async () => {
      if (simSession.claims(from)) return;
      const phone = normalizePhone(from);
      if (!phone) return;
      // Hanya nomor yang boleh dihubungi: sudah opt-in, belum STOP, percakapan tidak dijeda.
      let known = false;
      for (const s of stores) if ((await s.store.consentsByPhone(s.store.hashPhone(phone)).catch(() => [])).some((c: any) => optedIn(c) && !c.paused)) { known = true; break; }
      if (!known) return;
      await Promise.all([transport.markRead?.(waId).catch(() => {}), transport.presence?.(phone, "composing", 30_000).catch(() => {})]);
      lat("tiba_ke_tanda_baca", Date.now() - t0);
    })().catch(() => {});
  });
  transport.onMessage((m) => {
    const recvAt = Date.now();
    // satu per satu, supaya dua pesan bersamaan tidak saling menimpa status nasabah
    // Pesan simulasi punya antrean sendiri, supaya jeda kirim simulasi tidak menahan pesan nasabah sungguhan.
    if (simSession.claims(m.from)) {
      void simSession.receive(m).catch(() => console.error("Pesan simulasi gagal diproses."));
      return;
    }
    inbox = inbox.then(async (): Promise<unknown> => {
      // Pesan masuk dicocokkan ke organisasi yang punya nomor itu; tidak ada yang cocok → organisasi utama (diabaikan seperti biasa).
      const phone = normalizePhone(m.from);
      let target = stores[0],
        known = false,
        contactable = false;
      if (phone) for (const s of stores) { const rows = await s.store.consentsByPhone(s.store.hashPhone(phone)).catch(() => []); if (rows.length) { target = s; known = true; contactable = rows.some((c: any) => optedIn(c) && !c.paused); break; } }
      // Nomor baru yang mengirim kode rumah dari portal (WA_PORTAL_ORG_ID, mis. demo Bank BRI) dibuka sebagai prospek di organisasi itu.
      // Nomor yang dikenal atau pesan portal baru: "sedang mengetik" langsung menyala selagi pesan diproses (dimatikan bila tidak dijawab).
      const entryOrg = portalOrgOf(m.text);
      const willReply = !!phone && (contactable || (!!entryOrg && !!listingFromText(m.text || "")));
      if (willReply) void transport.presence?.(phone!, "composing", 30_000).catch(() => {});
      const portal = !known && entryOrg ? stores.find((s) => s.org === entryOrg) : undefined;
      if (portal) dirty.add(portal.org);
      if (portal && (await handlePortalEntry(portal.store, m, new Date(), env.WA_PORTAL_PROJECT_ID && env.WA_PORTAL_COMPANY_ID ? { project_id: env.WA_PORTAL_PROJECT_ID, company_id: env.WA_PORTAL_COMPANY_ID } : undefined).catch(() => false))) {
        await transport.markRead?.(m.wa_id).catch(() => {});
        return "started";
      }
      dirty.add(target.org);
      const h0 = Date.now();
      const r = await handleInbound(target.store, m, new Date(), { llm: classify, readProof: readProofFor(target.org), document: documentDeps, conversation: conversationDeps });
      lat(m.document || m.image ? "proses_berkas" : "proses_pesan", Date.now() - h0);
      lat("tiba_ke_selesai_proses", Date.now() - recvAt);
      // Berkas: balasan (ringkasan gelombang) menyusul setelah jendela tunggu; "mengetik" dijaga sampai terkirim.
      if (willReply && (m.document || m.image) && r !== "ignored" && r !== "duplicate") void transport.presence?.(phone!, "composing", 40_000).catch(() => {});
      // Status dibaca hanya untuk nomor nasabah yang pesannya sudah diproses.
      if (r !== "ignored" && r !== "duplicate") await transport.markRead?.(m.wa_id).catch(() => {});
      else if (willReply) void transport.presence?.(phone!, "paused").catch(() => {});
      return r;
    }).catch(() => console.error("Pesan masuk gagal diproses.")).finally(() => { wake(); for (const o of stores) void flushReplies(o); });
  });
  transport.onReceipt((id, status) => { for (const s of stores) s.store.updateMessageStatus(id, status).catch(() => {}); });
  if (name === "baileys" && (await session.load())) await transport.connect(); // pulihkan sesi setelah restart
}

// Waktu per tahap sebagai satu baris JSON (tanpa isi pesan, tanpa nomor): dibaca npm run sim:latensi di produksi lewat log.
const lat = (stage: string, ms: number) => console.log(JSON.stringify({ t: "lat", stage, ms: Math.round(ms) }));
latencySink.fn = lat;

let wasConnected = false;
const nextPlan = new Map<string, number>();
const lastFast = new Map<string, number>();
// Semua pengiriman lewat satu antrean: putaran worker dan jalur cepat balasan tidak boleh mengirim bersamaan (urutan gelembung terjaga).
let sendChain: Promise<unknown> = Promise.resolve();
const dispatchLocked = <T,>(fn: () => Promise<T>): Promise<T> => { const r = sendChain.then(fn, fn); sendChain = r.catch(() => {}); return r; };
// Jalur cepat: begitu pesan nasabah selesai diproses, balasannya langsung dikirim tanpa menunggu putaran worker (yang bisa sedang menjalankan siklus berat).
const flushing = new Set<string>();
async function flushReplies(o: { org: string; store: any }) {
  if (flushing.has(o.org)) return;
  flushing.add(o.org);
  try {
    for (let i = 0; i < 8; i++) {
      const out = await dispatchLocked(() => dispatch(o.store, transport, new Date(), { onlyReplies: true }));
      if (!out) break;
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 500));
    }
  } catch {} finally { flushing.delete(o.org); }
}
/** organisasi yang baru menerima pesan: siklus KTP/SLIK-nya dijalankan pada putaran berikutnya */
const dirty = new Set<string>();
const startAt = Date.now(); // plan pertama setelah restart ditunda 90 detik: menit awal dipakai untuk pesan masuk
async function recordStatus() {
  const s = transport.status();
  const connected = s.state === "connected" && transportName !== "mock";
  for (const o of stores) {
    const { error } = await db.from("wa_session").upsert({ organization_id: o.org, status: s.state, transport: transportName, phone_last4: s.phone?.slice(-4) ?? null, connected_at: s.since ?? null }, { onConflict: "organization_id" });
    if (error) console.error("Status sesi gagal dicatat.");
  }
  if (wasConnected && !connected)
    await queueMessage(store, { lead_id: null, kind: "escalation", trigger: "Sesi WhatsApp", dedupe_key: `wa-down:${new Date().toISOString().slice(0, 13)}`, status: "ditahan", autonomy: "usulan", reason: "Sesi WhatsApp terputus. Periksa halaman Integrasi WhatsApp.", body: null, data: {}, recipient: "admin", reply: false, not_after: wibDate(new Date()) }, new Date());
  wasConnected = connected;
}

// Kunci dan model AI diatur dari halaman Agen AI (terenkripsi di database); env hanya cadangan. Dibaca ulang tiap menit.
let aiCache: { at: number; env: Record<string, string | undefined> } | null = null;
async function aiSettings() {
  if (!aiCache || Date.now() - aiCache.at > 60_000) aiCache = { at: Date.now(), env: await aiEnv(store) };
  return aiCache.env;
}

// Tidur yang bisa dibangunkan: pesan masuk membangunkan putaran seketika dan menyalakan mode cepat 90 detik (periksa tiap 1,5 detik),
// supaya balasan tidak menunggu putaran 10 detik. Pesan proaktif tetap memakai jeda acak; balasan atas pesan nasabah hanya jeda singkat.
let hotUntil = 0;
let wakeUp: (() => void) | null = null;
const wake = () => { hotUntil = Date.now() + 90_000; wakeUp?.(); };
const nap = (ms: number) => new Promise<void>((r) => { const t = setTimeout(() => { wakeUp = null; r(); }, ms); wakeUp = () => { clearTimeout(t); wakeUp = null; r(); }; });
async function loop() {
  for (;;) {
    let wait = Date.now() < hotUntil ? 1_500 : 10_000;
    try {
      const settings = await store.settings();
      await store.loadAgentActor(env.WA_AGENT_USER_ID);
      const wanted = allowed === "mock" ? "mock" : settings.transport;
      if (wanted !== transportName) await use(wanted);
      // Worker mock (mis. di laptop) tidak menulis apa pun: database dipakai bersama server.
      if (allowed !== "mock") await recordStatus();
      // Siklus tiap organisasi memakai nomor yang sama; pengirimnya satu per putaran (jeda kirim berlaku bersama).
      // URUTAN: kirim dulu (murah: satu kueri per organisasi), baru siklus berat. Dulu tiap putaran menjalankan siklus semua organisasi lebih dulu
      // (puluhan kueri ke database), sehingga satu balasan bisa menunggu 15 sampai 50 detik.
      let sentWait: number | null = null;
      const ready: { o: (typeof stores)[number]; ss: typeof settings }[] = [];
      for (const o of stores) {
        const st = o.store;
        const ss = o.org === org ? settings : await st.settings();
        if (o.org !== org) await st.loadAgentActor(await agentUserOf(o.org));
        ready.push({ o, ss });
        // Mock tidak pernah menandai pesan sebagai terkirim di database sungguhan.
        if (transportName !== "mock" || (ss.mode !== "normal" && allowed !== "mock")) {
          const out = await dispatchLocked(() => dispatch(st, transport, new Date()));
          if (out) { sentWait = Math.max(sentWait ?? 0, out.reply ? 500 + Math.random() * 500 : 1000 * (ss.jitterMin + Math.random() * Math.max(0, ss.jitterMax - ss.jitterMin))); break; }
        }
      }
      // Siklus (plan, KTP/SLIK, prospek baru) hanya bila tidak ada yang baru terkirim; pesan berikutnya tidak menunggu siklus.
      if (sentWait === null) for (const { o, ss } of ready) {
        const st = o.store;
        const hot = Date.now() < hotUntil;
        const isDirty = dirty.delete(o.org);
        const agentUser = await agentUserOf(o.org);
        // Cadangan demo (OCR KTP lokal + hasil BI contoh bila SkorPintar error) hanya untuk organisasi portal; matikan dengan WA_DEMO_FALLBACK=0.
        const bi = agentUser ? createBiRunner(db, o.org, agentUser, undefined, { fallback: isPortalOrg(o.org) && env.WA_DEMO_FALLBACK !== "0" }) : undefined;
        // Siklus berat (plan) ditunda selama percakapan berlangsung (mode cepat) supaya tidak menahan balasan; kerjanya tetap menyusul setelah 90 detik sepi.
        if (allowed !== "mock" && Date.now() >= (nextPlan.get(o.org) ?? startAt + 90_000) && !hot) {
          await plan(st, new Date(), { bi, milestones: async (input) => aiMilestones(input, await aiSettings()) });
          // Tabel playbook boleh belum ada: pengingat biasa tetap jalan.
          await tick(st, new Date()).catch((e) => console.error(e instanceof Error ? e.message : "Playbook gagal."));
          nextPlan.set(o.org, Date.now() + 15 * 60_000);
          lastFast.set(o.org, Date.now());
        } else if (allowed !== "mock" && ss.enabled && (!hot || isDirty || Date.now() - (lastFast.get(o.org) ?? 0) >= 20_000)) {
          // KTP, hasil SLIK, dan pertanyaan profil tidak menunggu siklus 15 menit. Saat percakapan ramai: hanya organisasi yang baru menerima pesan, atau tiap 20 detik.
          await fastCycle(st, new Date(), { bi });
          lastFast.set(o.org, Date.now());
        }
        // Prospek baru dibuka segera (tanpa menunggu siklus plan 15 menit). Batas harian, jam tenang, dan persetujuan legal tetap berlaku.
        if (allowed !== "mock" && ss.enabled && (!hot || isDirty)) await releaseProspects(st, new Date()).catch(() => {});
      }
      if (sentWait !== null) wait = sentWait;
      lastError = null;
    } catch (e) {
      lastError = e instanceof Error ? e.message : "Galat worker.";
      console.error(lastError);
      wait = 30_000;
    }
    await nap(wait);
  }
}

const authorized = (header = "") => {
  const a = Buffer.from(header),
    b = Buffer.from(`Bearer ${token}`);
  return a.length === b.length && timingSafeEqual(a, b);
};
async function view() {
  const s = transport.status();
  let qrImage: string | null = null;
  if (s.qr) {
    const moduleName = "qrcode";
    try {
      const qr: any = await import(moduleName);
      qrImage = await (qr.default ?? qr).toDataURL(s.qr, { width: 240, margin: 1 });
    } catch {}
  }
  return { transport: transportName, status: { ...s, qr: s.qr ? "1" : null, qrImage, error: s.error ?? lastError } };
}
createServer(async (req, res) => {
  const send = (code: number, data: unknown) => res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(data));
  try {
    if (!authorized(req.headers.authorization)) return send(401, { error: "Token worker salah." });
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 2000) return send(413, { error: "Terlalu besar." });
    }
    if (req.url === "/sim") {
      if (req.method === "GET") return send(200, { view: simSession.view(), available: simSession.available() });
      const body = JSON.parse(raw || "{}");
      try {
        if (body.action === "start") return send(200, { view: await simSession.start(body.kind === "debt" ? "debt" : "saving") });
        if (body.action === "stop") {
          simSession.stop();
          return send(200, { view: null });
        }
        if (body.action === "run") return send(200, { view: await simSession.run(simCommand.parse(body.command)) });
        return send(422, { error: "Perintah simulasi tidak dikenal." });
      } catch (e) {
        return send(422, { error: e instanceof Error ? e.message : "Simulasi gagal." });
      }
    }
    if (req.url === "/link" && req.method === "POST") {
      const { method, phone } = JSON.parse(raw || "{}");
      if (transportName === "mock") return send(409, { error: allowed === "mock" ? "Worker berjalan dengan transport mock. Atur WA_TRANSPORT=baileys di env worker." : "Pilih transport Baileys di halaman Integrasi WhatsApp dulu (worker beralih dalam sekitar 10 detik)." });
      const pairingPhone = method === "pairing" ? normalizePhone(String(phone || "")) : undefined;
      if (method === "pairing" && !pairingPhone) return send(422, { error: "Nomor tidak valid." });
      if (transport.status().state === "connected") return send(409, { error: "Sudah terhubung. Putuskan dulu." });
      if (transport instanceof BaileysTransport) await transport.stop();
      await session.save(null);
      await transport.connect(pairingPhone ? { pairingPhone } : {});
    } else if (req.url === "/unlink" && req.method === "POST") await transport.disconnect();
    else if (req.url !== "/status") return send(404, { error: "Tidak ada." });
    send(200, await view());
  } catch (e) {
    send(500, { error: e instanceof Error ? e.message : "Galat worker." });
  }
}).listen(port, env.WA_WORKER_HOST || "127.0.0.1", () => console.log(`Worker WhatsApp aktif di ${env.WA_WORKER_HOST || "127.0.0.1"}:${port} (transport diizinkan: ${allowed}).`));

process.on("SIGINT", async () => {
  if (transport instanceof BaileysTransport) await transport.stop();
  process.exit(0);
});
void loop();
