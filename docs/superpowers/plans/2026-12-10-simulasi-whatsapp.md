# Simulasi agen lewat WhatsApp: rencana implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin memulai simulasi agen dari halaman Simulasi chat. Nomor agen (worker production) mengirim pesan templat ke `WA_ADMIN_NUMBER`, admin membalas dari HP, dan simulator memori menanggapi dua arah, mulai dari tahap minta dokumen.

**Architecture:** `Simulator` yang ada mendapat tahap `onboarding` (daftar dokumen kurang, penerimaan dokumen) dan opsi kanal. Kelas `SimSession` di worker memegang satu simulator, membungkus transport sungguhan dengan `SimTransport` (hanya ke nomor admin, prefiks `[SIMULASI] `), dan menerima pesan masuk dari nomor admin. Web meneruskan perintah ke worker lewat `workerCall("sim")`.

**Tech Stack:** TypeScript, Next.js route handler, worker Node (`scripts/wa-worker.ts`), `node:test` lewat `npx tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-10-simulasi-whatsapp-design.md`

## Global Constraints
- Isi pesan hanya dari templat (`lib/v4/agent/text.ts`). AI hanya lewat hook `llm` / `classifyText`.
- Simulasi tidak menulis ke database. Hanya `MemoryStore` simulator yang dipakai.
- Pesan simulasi hanya boleh ke `WA_ADMIN_NUMBER`, diawali `[SIMULASI] `.
- Templat produksi yang ada tidak diubah isinya. Tambahan hanya `doc_received`, `doc_which`, `docs_complete`.
- Satu sesi WhatsApp per worker; berakhir setelah 2 jam tanpa aktivitas; jeda 1–3 detik antar pesan simulasi.
- Hanya `organization_admin` (sama dengan route simulasi sekarang).
- Tidak ada repo git: langkah "commit" diganti salinan berkas yang diubah ke `tmp/sim-wa-backup/<task>/` (ekstensi `.bak`) sebelum diubah.
- Jangan menjalankan `npm run build` saat `npm run dev` hidup (folder `.next` bentrok).

## Review Focus
- Pesan dari nomor admin saat **tidak** ada sesi: tetap ke produksi seperti sekarang (diabaikan bila bukan nasabah). Test di Task 4.
- Nomor admin ditulis beda format (`08…` vs `628…`, ada spasi): tetap dikenali sebagai admin. Test di Task 4.
- Foto tanpa keterangan saat onboarding dan AI tidak tersedia (`llm` undefined atau galat): agen mengirim `doc_which`, tidak macet. Test di Task 2.
- Worker restart atau sesi kedaluwarsa saat halaman terbuka: web menampilkan "Sesi simulasi sudah berakhir. Mulai ulang." dan tidak galat. Test di Task 5.
- Mulai simulasi WhatsApp saat worker mock atau belum terhubung, atau `WA_ADMIN_NUMBER` kosong: ditolak dengan pesan jelas. Test di Task 4.

---

### Task 1: Pengenalan dokumen dan templat baru

**Files:**
- Create: `lib/v4/agent/doc-intake.ts`
- Modify: `lib/v4/agent/text.ts` (tambah 3 templat di `defaultTemplates`)
- Test: `tests/agent-doc-intake.test.ts`

**Interfaces:**
- Produces:
  - `type DocItem = { key: string; label: string }`, dengan `key` = label huruf kecil tanpa bulan, mis. `"rekening koran"`.
  - `docItems(gaps: string[]): DocItem[]`: mengelompokkan gaps (format `"Rekening koran 2026-09"` atau `"Slip gaji"`) per label, urutan pertama muncul. `label` memakai `documentList([...gaps label itu])`, mis. `"rekening koran (Sep 2026, Okt 2026)"`.
  - `matchDocument(caption: string, remaining: DocItem[]): DocItem | null`: kata kunci tanpa huruf besar/kecil. `rekening|rek koran|mutasi|bank statement` → rekening koran; `slip|gaji|payslip` → slip gaji; `ktp|e-ktp|identitas` → ktp; `npwp` → npwp; `keterangan kerja|sk kerja|surat kerja` → surat keterangan kerja; `nib|izin usaha` → nib. Hanya mengembalikan item yang ada di `remaining`; selain itu null.
  - Templat:
    - `doc_received`: `hello + "{dokumen} sudah kami terima. Masih kurang: {sisa}. Kirim ke chat ini ya."`
    - `doc_which`: `hello + "berkas ini dokumen apa? Contoh: {contoh}."`
    - `docs_complete`: `hello + "berkas Anda sudah lengkap. Tim kami lanjut memeriksa dan mengabari langkah berikutnya."`
    - Ketiganya tanpa sufiks STOP, karena merupakan balasan.

- [ ] **Step 1: Write the failing test** `tests/agent-doc-intake.test.ts`:
  - `docItems(["Rekening koran 2026-09","Rekening koran 2026-10","Slip gaji 2026-10","KTP"])` → keys `["rekening koran","slip gaji","ktp"]`, label pertama `"rekening koran (Sep 2026, Okt 2026)"`.
  - `matchDocument("ini rek koran bulan lalu", items)?.key === "rekening koran"`; `matchDocument("SLIP GAJI", items)?.key === "slip gaji"`; `matchDocument("foto rumah", items) === null`; `matchDocument("npwp", items) === null` (tidak ada di remaining).
  - `render(defaultTemplates.doc_received, { nama: "Budi", dokumen: "slip gaji", sisa: "KTP" }).body` memuat `"slip gaji sudah kami terima. Masih kurang: KTP"`.
- [ ] **Step 2:** `npx tsx --test tests/agent-doc-intake.test.ts`, harus FAIL (modul belum ada).
- [ ] **Step 3:** Implement `doc-intake.ts` (impor `documentList` dari `./playbook-engine`) dan 3 templat.
- [ ] **Step 4:** Test yang sama harus PASS; `npx tsc --noEmit` bersih.
- [ ] **Step 5:** Salin berkas yang diubah ke `tmp/sim-wa-backup/task1/`.

### Task 2: Tahap onboarding di Simulator

**Files:**
- Modify: `lib/v4/agent/simulator.ts`
- Test: `tests/agent-sim-onboarding.test.ts`

**Interfaces:**
- Consumes: `docItems`, `matchDocument`, `DocItem` (Task 1); `draftMessage`, `queueMessage` (`./queue`); `documentGaps` (`../financial-documents`).
- Produces:
  - `type SimOptions = { phone?: string; stage?: "onboarding" | "program"; transport?: WhatsAppTransport; deps?: InboundDeps; realClock?: boolean }`.
  - `Simulator.create(kind: SimKind, start?: string, opts?: SimOptions)`. Tanpa opts, perilaku sekarang tidak berubah (stage `"program"`, `MockTransport`, telepon `6281200000000`).
  - `stage: "onboarding" | "program"`.
  - Perintah baru di `simCommand`: `{ type: "activate_program" }`.
  - `Simulator.receive(msg: Inbound): Promise<SimView>`: pesan masuk dari kanal nyata (dipakai Task 4).
  - `view()` ditambah `stage` dan `docs: { received: string[]; remaining: string[] }`.

Perilaku:
- Pada `stage: "onboarding"`, customer dibuat tanpa `programs`/`obligations`, dengan profil karyawan sehingga `documentGaps(state, "borrower", today)` tidak kosong. Daftar `remaining = docItems(gaps)` disimpan di simulator.
- Saat create: antrekan `onboarding_docs` dengan `{dokumen}` = label remaining digabung `", "`, lalu `tick()`.
- `receive`/`inbound` saat onboarding dengan `image` atau `document`:
  - catat lewat `store.insertMessage` (`direction: "in"`, body `[foto]`/`[berkas] nama` + keterangan);
  - `item = matchDocument(text, remaining)`. Bila null dan `deps.llm` ada, panggil sekali dengan teks keterangan dan pakai hasil hanya bila berupa key di remaining (llm boleh galat, ditangkap);
  - item ketemu: pindahkan ke `received`, lalu `doc_received` (`sisa` = remaining tersisa) atau `docs_complete` bila habis;
  - tidak ketemu: `doc_which` dengan `contoh` = 3 label pertama remaining.
- Teks tanpa berkas saat onboarding diteruskan ke `handleInbound` seperti sekarang.
- `next_day` saat onboarding: 2 hari simulasi setelah permintaan terakhir dan remaining belum kosong, antrekan `docs_followup` (`dokumen` = remaining).
- `activate_program`: hanya bila remaining kosong (selain itu galat "Berkas belum lengkap."). Isi `programs`/`obligations` seperti customer program sekarang, `stage = "program"`, lalu `tick()` (mengirim `program_welcome`).
- `realClock: true`: `now` mengikuti jam asli plus offset hari yang dimajukan (dipakai worker); default false seperti sekarang.

- [ ] **Step 1: Write the failing test** `tests/agent-sim-onboarding.test.ts`:
  - create(`"saving"`, `"2026-12-10"`, `{ stage: "onboarding" }`) → `view().stage === "onboarding"`, transkrip baris pertama dari agen memuat `"Berkas yang kami perlukan"` dan `"rekening koran"`.
  - `receive({ from: "6281200000000", text: "rek koran", wa_id: "x1", document: { bytes: new Uint8Array([1]), mime: "application/pdf", name: "a.pdf" } })` → pesan agen terakhir memuat `"rekening koran"` dan `"sudah kami terima. Masih kurang:"`; `docs.received` memuat label rekening koran.
  - Foto tanpa keterangan, tanpa `deps.llm` → pesan terakhir memuat `"berkas ini dokumen apa?"`.
  - Foto tanpa keterangan dengan `deps.llm = async () => { throw new Error("x") }` → tetap `doc_which`.
  - Kirim semua dokumen lewat keterangan → pesan terakhir memuat `"berkas Anda sudah lengkap"`; `run({type:"activate_program"})` → `stage === "program"` dan pesan terakhir templat `program_welcome`.
  - `run({type:"activate_program"})` sebelum lengkap → reject `/Berkas belum lengkap/`.
  - `next_day` 2 kali tanpa kirim → ada pesan memuat `"kami masih menunggu berkas berikut"`.
  - Regresi: `Simulator.create("saving")` tanpa opts → `stage === "program"`; `tests/agent-journey.test.ts` tetap lulus.
- [ ] **Step 2:** `npx tsx --test tests/agent-sim-onboarding.test.ts` harus FAIL.
- [ ] **Step 3:** Implement sesuai Interfaces dan Perilaku.
- [ ] **Step 4:** Test di atas dan `npx tsx --test tests/agent-journey.test.ts` PASS; `npx tsc --noEmit` bersih.
- [ ] **Step 5:** Salin cadangan ke `tmp/sim-wa-backup/task2/`.

### Task 3: Transport simulasi

**Files:**
- Create: `lib/v4/agent/sim-transport.ts`
- Test: `tests/agent-sim-transport.test.ts`

**Interfaces:**
- Produces: `class SimTransport implements WhatsAppTransport`, konstruktor `(inner: WhatsAppTransport, adminPhone: string, opts?: { delay?: (ms: number) => Promise<void>; random?: () => number })`.
  - `sendText`/`sendDocument`: tolak (`throw new Error("Simulasi hanya boleh mengirim ke nomor admin.")`) bila `normalizePhone(to) !== normalizePhone(adminPhone)`. Teks/caption diberi prefiks `"[SIMULASI] "`. Tunggu `delay(1000 + random()*2000)` sebelum meneruskan ke `inner`.
  - `status()` meneruskan `inner.status()`. `connect`/`disconnect`/`onMessage`/`onReceipt` tidak melakukan apa pun (no-op), karena sesi sungguhan dikelola worker.

- [ ] **Step 1: Write the failing test:** inner `MockTransport` (terhubung), delay instan:
  - kirim ke `"081200000001"` dengan admin `"6281200000001"` → `inner.sent[0].text` diawali `"[SIMULASI] "`;
  - kirim ke nomor lain → reject `/hanya boleh mengirim ke nomor admin/`, `inner.sent` tetap 1;
  - `random = () => 0.5` → delay dipanggil dengan 2000.
- [ ] **Step 2:** Run, harus FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; tsc bersih.
- [ ] **Step 5:** Cadangan `tmp/sim-wa-backup/task3/`.

### Task 4: Sesi simulasi di worker

**Files:**
- Create: `lib/v4/agent/sim-session.ts`
- Modify: `scripts/wa-worker.ts` (rute masuk, endpoint `/sim`, batas body tetap 2000)
- Test: `tests/agent-sim-session.test.ts`

**Interfaces:**
- Consumes: `Simulator.create(kind, start, opts)`, `Simulator.receive`, `Simulator.run`, `view()` (Task 2); `SimTransport` (Task 3).
- Produces: `class SimSession`, konstruktor `(deps: { transport: () => WhatsAppTransport; transportName: () => string; adminPhone: string | null; inboundDeps: InboundDeps; now?: () => number })`.
  - `start(kind: SimKind): Promise<SimView>`: galat `"Isi WA_ADMIN_NUMBER di env worker dulu."` bila adminPhone null; galat `"WhatsApp belum terhubung (transport Baileys). Simulasi di layar tetap bisa dipakai."` bila `transportName() === "mock"` atau `transport().status().state !== "connected"`. Membuat `Simulator.create(kind, undefined, { phone: adminPhone, stage: "onboarding", transport: new SimTransport(transport(), adminPhone), deps: inboundDeps, realClock: true })`. Menggantikan sesi lama.
  - `run(command: SimCommand): Promise<SimView>`, `stop(): void`, `view(): SimView | null`. View berisi `channel: "whatsapp"`, plus `adminLast4`.
  - `claims(from: string): boolean`: true hanya bila sesi aktif (belum kedaluwarsa 2 jam sejak aktivitas terakhir, memakai `now()`) dan `normalizePhone(from) === adminPhone`. Sesi kedaluwarsa dibuang.
  - `receive(msg: Inbound): Promise<void>`: meneruskan ke `sim.receive`, memperbarui waktu aktivitas.
- Worker:
  - `transport.onMessage`: bila `simSession.claims(m.from)`, pesan masuk ke antrean `inbox` yang sama tetapi memanggil `simSession.receive(m)`; selain itu `handleInbound` produksi seperti sekarang.
  - HTTP:
    - `GET /sim` → `{ view, available: { ok: boolean, reason?: string, adminLast4 } }`;
    - `POST /sim` `{ action:"start", kind }` / `{ action:"run", command }` / `{ action:"stop" }`;
    - galat menjadi 422 `{ error }`.
  - `adminPhone` dari `normalizePhone(env.WA_ADMIN_NUMBER || "")`, `inboundDeps` sama dengan produksi (`llm` classifyText, `readProof`).

- [ ] **Step 1: Write the failing test** `tests/agent-sim-session.test.ts`, dengan transport `MockTransport` terhubung, nama `"baileys"`, admin `"6281200000001"`, jam tiruan:
  - `claims("081200000001")` false sebelum start; setelah `start("saving")` → true untuk `"081200000001"` dan `"+62 812-0000-0001"`, false untuk `"6281299999999"`;
  - pesan agen pertama terkirim ke admin dan diawali `"[SIMULASI] "`;
  - `start` dengan `adminPhone: null` → reject `/WA_ADMIN_NUMBER/`; `transportName: () => "mock"` → reject `/belum terhubung/`;
  - jam maju 2 jam + 1 menit → `claims` false dan `view()` null.
- [ ] **Step 2:** Run, harus FAIL.
- [ ] **Step 3:** Implement `sim-session.ts`, lalu sambungkan ke `scripts/wa-worker.ts`.
- [ ] **Step 4:** Test PASS; `npx tsc --noEmit` bersih.
- [ ] **Step 5:** Cadangan `tmp/sim-wa-backup/task4/`.

### Task 5: API web meneruskan ke worker

**Files:**
- Modify: `lib/v4/agent/worker-client.ts` (`command` menerima `"sim"`), `app/api/agent/sim/route.ts`
- Test: `tests/agent-sim-route.test.ts` (uji fungsi murni `simProxy`)

**Interfaces:**
- Consumes: endpoint worker `/sim` (Task 4).
- Produces:
  - `workerCall("sim", body?)`.
  - Route `POST` menerima `{ action:"start", kind, channel?: "screen" | "whatsapp" }`, `{ action:"run", command, channel? }`, `{ action:"stop", channel:"whatsapp" }`. `channel` bawaan `"screen"` (perilaku sekarang).
  - `GET ?channel=whatsapp` → `{ view, available }` dari worker.
  - Fungsi murni `simProxy(reply: WorkerReply): { status: number; body: unknown }` di `lib/v4/agent/worker-client.ts`:
    - worker tidak terjangkau → 503 `{ error: reply.error }`;
    - `view` null untuk `run` → 409 `{ error: "Sesi simulasi sudah berakhir. Mulai ulang." }`.

- [ ] **Step 1: Write the failing test:** `simProxy({ reachable:false, error:"Worker WhatsApp tidak berjalan." })` → 503 dengan pesan itu; `simProxy({ reachable:true, view:null }, "run")` → 409 `/sudah berakhir/`; `simProxy({ reachable:true, view:{ stage:"onboarding" } })` → 200.
- [ ] **Step 2:** Run, harus FAIL.
- [ ] **Step 3:** Implement; pemeriksaan peran `isInternal` tetap sama untuk kedua kanal.
- [ ] **Step 4:** PASS; tsc bersih.
- [ ] **Step 5:** Cadangan `tmp/sim-wa-backup/task5/`.

### Task 6: Halaman Simulasi chat

**Files:**
- Modify: `components/bank/simulator-page.tsx`
- Test: verifikasi visual (screenshot `scripts/ui-check.mjs` dengan `UI_CHECK_SET=admin` + halaman `/operations/simulator`, ditambahkan ke `adminPages`)

**Interfaces:**
- Consumes: route Task 5 (`channel`), `SimView.stage`, `docs`, `channel`, `available`.

Perilaku UI (gaya design system admin):
- Pilihan kanal segmented: "Di layar" | "Lewat WhatsApp ke nomor admin (•••• {adminLast4})". Opsi WhatsApp nonaktif dengan alasan `available.reason` bila `!available.ok`.
- Sesi WhatsApp:
  - transkrip di-poll tiap 3 detik (`refetchInterval: 3000`);
  - kartu "Dokumen" berisi diterima/kurang;
  - tombol admin: Majukan hari, Ke jatuh tempo berikutnya, **Aktifkan program** (hanya `stage === "onboarding"` dan `remaining` kosong), setujui/tolak usulan, validasi bukti, langkah surat yang ada;
  - **Hentikan simulasi**;
  - tombol peran nasabah (kirim teks/bukti/surat) disembunyikan dan diganti petunjuk "Balas dari WhatsApp nomor admin".
- Sesi berakhir (409): tampil notice dengan tombol Mulai ulang.

- [ ] **Step 1:** Tambah `["simulasi", "/operations/simulator"]` ke `adminPages` di `scripts/ui-check.mjs`.
- [ ] **Step 2:** Implement UI.
- [ ] **Step 3:** `npx tsc --noEmit` dan `npm test` bersih.
- [ ] **Step 4:** Dengan dev server hidup: `node tmp/ds-harness/run-ui-check.mjs sim 1440 simulasi`. Screenshot menunjukkan pilihan kanal; opsi WhatsApp nonaktif di lokal (worker tidak jalan) dengan alasan yang jelas. Tanpa galat halaman.
- [ ] **Step 5:** Cadangan `tmp/sim-wa-backup/task6/`.

### Task 7: Verifikasi akhir dan catatan

**Files:**
- Modify: `docs/AGEN-WA.md` (bagian Simulasi: kanal WhatsApp, syarat, penanda, batas 2 jam)

- [ ] **Step 1:** Hentikan dev server, lalu `npx tsc --noEmit`, `npm test` (semua lulus), dan `npm run build` sukses. Nyalakan lagi dev server.
- [ ] **Step 2:** Perbarui `docs/AGEN-WA.md`.
- [ ] **Step 3:** Laporkan ke pemilik. Deploy hanya setelah pemilik setuju. Uji manual di production mengikuti bagian Pengujian di spec.

### Task 0 (dikerjakan lebih dulu): balasan sesuai konteks, langkah berikutnya, lepas tertahan saat opt-in

**Files:**
- Modify: `lib/v4/agent/text.ts` (templat `consent_yes`, `recovery_yes`, `next_steps`), `lib/v4/agent/engine.ts` (cabang `ack`), `lib/v4/agent/tools.ts` (`nextSteps(c, today): string[]`), `lib/v4/agent/contacts.ts` (lepas tertahan), `lib/v4/agent/playbook-engine.ts` (simpan `template` di `data` tindakan playbook)
- Test: `tests/agent-context-reply.test.ts`

**Interfaces:**
- `nextSteps(c: Customer, today: string): string[]`: butir kalimat tanpa nomor, urutan dokumen, surat, pembayaran, program.
- Templat:
  - `consent_yes`: `"Baik {nama}, perpanjangan persetujuan cek riwayat kredit kami siapkan. Tim kami akan mengirim persetujuan barunya untuk Anda setujui."`
  - `recovery_yes`: `"Terima kasih {nama}, jadwal baru kami catat. Tim kami akan mengonfirmasi rinciannya."`
  - `next_steps`: `"{nama}, langkah berikutnya untuk Anda: {langkah} Kirim atau tanyakan semuanya lewat chat ini ya."` dengan `{langkah}` = `"(1) … (2) …"`.

- [ ] **Step 1: Write the failing tests:**
  - ack setelah `consent_renewal` terkirim 1 jam lalu → tindakan balasan berisi "perpanjangan persetujuan", eskalasi admin berisi "setuju perpanjang", lalu `next_steps`;
  - ack tanpa pesan bertanya dan tanpa langkah → `recorded`, tidak ada tindakan baru;
  - ack dengan dokumen kurang → `next_steps` memuat "rekening koran";
  - ack kedua dalam 24 jam → tidak ada `next_steps` kedua;
  - ack 4 hari setelah `consent_renewal` → tidak dianggap "ya";
  - `syncContacts` pada nasabah dengan tindakan `ditahan` "Nomor belum opt-in…" → status `disetujui`; yang `not_after` sudah lewat tetap `ditahan`.
- [ ] **Step 2:** Run, harus FAIL. **Step 3:** Implement. **Step 4:** Test ini, `tests/agent-*.test.ts`, dan `npm test` PASS; tsc bersih. **Step 5:** Cadangan `tmp/sim-wa-backup/task0/`.
