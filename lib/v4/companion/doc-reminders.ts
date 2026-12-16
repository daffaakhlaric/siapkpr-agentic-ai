// Pengingat dokumen yang masih kurang: jarang, relevan, bisa dihentikan. Tangga default 1 / 3 / 7 / 14 hari (settings.docReminder.gapsDays),
// paling banyak sebanyak isi tangga. Penjadwal memakai antrean tindakan yang ada (next_attempt_at + dedupe_key), jadi aman dijalankan ulang.
// Bawaan MATI (settings.docReminder.enabled). Daftar yang kurang selalu dari database; model tidak ikut menulis angka.
import { missingDocuments } from "../agent/playbook-engine";
import { wibDate } from "../agent/policy";
import { escalateToAdmin, queueMessage } from "../agent/queue";
import { replyHour } from "../agent/send-time";
import type { AgentStore } from "../agent/store";
import { firstName, optedIn } from "../agent/tools";
import type { AgentAction, Customer, Message, Settings } from "../agent/types";
import { buildSlots, missingSlotGaps } from "./doc-slots";
import { monthLabel } from "./document-router";
import { groupGaps } from "./docs-step";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const wibParts = (d: Date) => { const w = new Date(d.getTime() + 7 * HOUR); return { date: w.toISOString().slice(0, 10), hour: w.getUTCHours() }; };
const atWib = (date: string, hour: number) => new Date(`${date}T${String(hour).padStart(2, "0")}:00:00+07:00`);
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);

/** "besok jam 8 pagi", "lusa", "minggu depan", "nanti malam jam 8": waktu yang dijanjikan nasabah, null bila tidak jelas. Jam di luar jendela kirim digeser oleh penjadwal. */
export function promisedTime(text: string, now: Date): { at: Date; hourGiven: boolean } | null {
  const t = text.toLowerCase();
  if (!/(besok|lusa|minggu depan|nanti (?:malam|sore|siang|pagi)|hari ini|malam ini|sore ini)/.test(t)) return null;
  if (/^\s*nanti\s*[.!]*\s*$/.test(t)) return null;
  const today = wibParts(now).date;
  let date = today;
  if (/lusa/.test(t)) date = addDays(today, 2);
  else if (/besok/.test(t)) date = addDays(today, 1);
  else if (/minggu depan/.test(t)) date = addDays(today, 7);
  const m = /jam\s*(\d{1,2})(?:[.:](\d{2}))?\s*(pagi|siang|sore|malam)?/.exec(t);
  let hour = 10;
  if (m) {
    hour = Number(m[1]);
    if (m[3] === "malam" || m[3] === "sore") { if (hour < 12) hour += 12; }
    else if (m[3] === "siang" && hour < 11) hour += 12;
  } else if (/malam/.test(t)) hour = 19;
  else if (/sore/.test(t)) hour = 16;
  else if (/siang/.test(t)) hour = 12;
  else if (/pagi/.test(t)) hour = 9;
  if (hour > 23) return null;
  return { at: atWib(date, hour), hourGiven: !!m };
}

/** Menggeser waktu ke dalam jendela kirim (default 09.00 sampai 19.00 WIB); di luar jendela pindah ke startHour berikutnya. */
export function inWindow(at: Date, startHour: number, endHour: number): Date {
  const { date, hour } = wibParts(at);
  if (hour >= startHour && hour < endHour) return at;
  return atWib(hour < startHour ? date : addDays(date, 1), startHour);
}

const isLater = /^\s*(nanti|sebentar|tunggu|belum sempat)\b[\s.!,a-z]*$/i;
const short = (m: string) => `${monthLabel(m).slice(0, 3)} ${m.slice(0, 4)}`;
const span = (months: string[]) => (months.length <= 3 ? months.map(short).join(", ") : `${short(months[0])} sampai ${short(months.at(-1)!)}`);
const items = (gaps: string[]) => groupGaps(gaps).slice(0, 3).map((g) => `${g.label.toLowerCase()}${g.months.length ? ` (${span(g.months)})` : ""}`).join(", ");

export function reminderText(step: number, nama: string, gaps: string[], variant = 0): string {
  const list = items(gaps);
  const n = groupGaps(gaps).length;
  const more = n > 3 ? " dan lainnya" : "";
  const T: string[][] = [
    [`Halo Kak ${nama}, dokumennya tinggal ${n} jenis lagi: ${list}${more}. Kirim fotonya di sini kapan saja ya.`, `Kak ${nama}, tinggal ${list}${more} yang belum masuk. Kirim saja ke chat ini kapan saja ya.`],
    [`Halo Kak ${nama}, kalau bingung cara mendapatkan ${list}${more}, saya bisa kirim contoh formatnya. Mau? Atau kirim saja berkasnya di sini.`, `Kak ${nama}, masih kurang ${list}${more}. Mau saya kirim contoh formatnya biar lebih mudah?`],
    [`Kak ${nama}, masih ada ${n} jenis dokumen yang kurang (${list}${more}). Kalau perlu waktu, balas NANTI ya, saya tunggu.`, `Halo Kak ${nama}, ${list}${more} masih kami tunggu. Kalau perlu waktu dulu, balas NANTI saja.`],
    [`Kak ${nama}, ini pengingat terakhir dari saya untuk ${list}${more}. Kalau lebih mudah, balas BANTU dan petugas kami akan menghubungi Kakak.`, `Halo Kak ${nama}, terakhir dari saya: ${list}${more} masih belum masuk. Balas BANTU kalau mau dihubungi petugas kami.`],
  ];
  const row = T[Math.min(step, T.length) - 1];
  return row[variant % row.length];
}
export const promiseText = (nama: string, gaps: string[]) => `Halo Kak ${nama}, sesuai janji tadi, saya ingatkan ya: masih kurang ${items(gaps)}. Kirim fotonya di sini kapan saja.`;

export type Plan = { lead_id: string; step: number; kind: "tangga" | "janji"; due: Date; scheduled: Date; body: string; reason: string };
type Ctx = { settings: Settings; now: Date; messages: Message[]; actions: AgentAction[]; gaps: string[]; customer: Customer; nama: string };

/** Pengingat berikutnya untuk satu nasabah, atau null (belum waktunya, tidak ada yang kurang, sudah mencapai batas, atau sedang menunggu bank/sistem). */
export function planReminder(c: Ctx): Plan | null {
  const cfg = c.settings.docReminder;
  const { customer, now } = c;
  const lead = customer.lead_id;
  if (!cfg.enabled || !c.gaps.length) return null;
  const mine = c.actions.filter((a) => a.lead_id === lead);
  // Hanya nasabah yang sudah diajak mengumpulkan dokumen (permintaan atau ringkasan gelombang pernah terkirim).
  const asked = mine.filter((a) => a.sent_at && !a.data.reminder && (a.data.docs === true || a.data.wave === true));
  if (!asked.length) return null;
  const inbound = c.messages.filter((m) => m.lead_id === lead && m.direction === "in");
  const real = inbound.filter((m) => !isLater.test(m.body));
  const latest = (xs: (string | null | undefined)[]) => Math.max(0, ...xs.filter(Boolean).map((x) => Date.parse(x!)));
  const base = latest([...real.map((m) => m.at), ...asked.map((a) => a.sent_at)]);
  if (!base) return null;
  const sent = mine.filter((a) => a.data.reminder && a.sent_at && Date.parse(a.sent_at) > base).sort((a, b) => a.sent_at!.localeCompare(b.sent_at!));
  const open = mine.some((a) => a.data.reminder && ["disetujui", "mengirim", "diusulkan"].includes(a.status));
  if (open) return null;
  const step = sent.length + 1;
  if (step > cfg.gapsDays.length) return null; // batas tercapai; penanganan "tertunda" ada di reminderCycle

  // Janji nasabah menimpa tangga: satu pengingat pada waktu yang dipahami.
  const promise = [...real].reverse().map((m) => ({ m, p: promisedTime(m.body, new Date(m.at)) })).find((x) => x.p && x.m.at > (sent.at(-1)?.sent_at ?? ""));
  if (promise?.p && !sent.some((s) => s.data.reminder_kind === "janji" && Date.parse(s.sent_at!) > Date.parse(promise.m.at))) {
    const due = promise.p.at;
    const scheduled = inWindow(due, cfg.startHour, cfg.endHour);
    return { lead_id: lead, step, kind: "janji", due, scheduled, body: promiseText(c.nama, c.gaps), reason: "Nasabah menjanjikan waktu; satu pengingat pada waktu itu, tangga standar ditahan." };
  }
  // Janji yang waktunya belum tiba menahan tangga; "nanti" menunda sesuai pauseDays.
  const later = inbound.filter((m) => isLater.test(m.body) && Date.parse(m.at) > base).map((m) => Date.parse(m.at) + cfg.pauseDays * DAY);
  const prev = sent.at(-1) ? Date.parse(sent.at(-1)!.sent_at!) : base;
  let due = prev + cfg.gapsDays[step - 1] * DAY;
  due = Math.max(due, ...later);
  if (now.getTime() < due - 1) return null;
  // Jam kirim: kebiasaan jam balasan nasabah bila ada datanya, selain itu 10.00; selalu di dalam jendela.
  const habit = replyHour(real.map((m) => m.at), { ...c.settings, quietStart: `${String(cfg.endHour + 1).padStart(2, "0")}:00`, quietEnd: `${String(cfg.startHour - 1).padStart(2, "0")}:00` });
  const hour = Math.min(cfg.endHour - 1, Math.max(cfg.startHour, habit ?? 10));
  let at = new Date(Math.max(due, now.getTime()));
  const { date } = wibParts(at);
  const slot = atWib(date, hour);
  at = slot.getTime() >= at.getTime() ? slot : inWindow(at, cfg.startHour, cfg.endHour);
  if (wibParts(at).hour >= cfg.endHour || wibParts(at).hour < cfg.startHour) at = inWindow(at, cfg.startHour, cfg.endHour);
  return { lead_id: lead, step, kind: "tangga", due: new Date(due), scheduled: at, body: reminderText(step, c.nama, c.gaps, lead.length + step), reason: `Pengingat ${step} dari ${cfg.gapsDays.length}` };
}

/** Dari plan(): jadwalkan pengingat yang sudah waktunya; tandai "tertunda" ke admin setelah tangga habis. Aman diulang. */
export async function reminderCycle(store: AgentStore, now: Date) {
  const settings = await store.settings();
  if (!settings.enabled || !settings.docReminder.enabled) return 0;
  const [customers, messages, actions, prospects] = await Promise.all([store.customers(), store.messages(), store.actions(), store.prospects()]);
  const today = wibDate(now);
  let n = 0;
  for (const c of customers) {
    const consent = await store.consent(c.lead_id);
    if (!optedIn(consent) || consent!.paused) continue; // STOP atau dijeda: tidak ada pesan otomatis
    if (prospects.find((p) => p.lead_id === c.lead_id)?.portal) continue; // prospek portal punya alur dokumen sendiri
    const base = missingDocuments(c, today, true);
    const gaps = settings.docSlotsExtended ? [...base, ...missingSlotGaps(buildSlots(c, today, actions)).filter((g) => !/\d{4}-\d{2}$/.test(g) && !/^(Slip gaji|Rekening koran|Surat keterangan kerja)/i.test(g) && !base.includes(g))] : base;
    const plan = planReminder({ settings, now, messages, actions, gaps, customer: c, nama: firstName(c.name) || "Kak" });
    if (!plan) {
      // tangga habis dan nasabah diam: tandai tertunda untuk admin (sekali per rangkaian)
      const cfg = settings.docReminder;
      const sentSince = actions.filter((a) => a.lead_id === c.lead_id && a.data.reminder && a.sent_at);
      if (gaps.length && sentSince.length >= cfg.gapsDays.length) {
        const last = sentSince.map((a) => a.sent_at!).sort().at(-1)!;
        const lastIn = messages.filter((m) => m.lead_id === c.lead_id && m.direction === "in").map((m) => m.at).sort().at(-1) ?? "";
        if (lastIn < last && now.getTime() - Date.parse(last) >= cfg.gapsDays.at(-1)! * DAY) await escalateToAdmin(store, { lead_id: c.lead_id, key: `docrem-tertunda:${c.lead_id}:${last.slice(0, 10)}`, reason: "Pengajuan tertunda: dokumen belum lengkap setelah seluruh pengingat. Hubungi nasabah atau putuskan langkah berikutnya.", trigger: "Dokumen tertunda" }, now);
      }
      continue;
    }
    const row = await queueMessage(store, {
      lead_id: c.lead_id, kind: "answer_question", trigger: "Pengingat dokumen", dedupe_key: `docrem:${c.lead_id}:${plan.step}:${plan.kind}:${plan.due.getTime()}`, status: "disetujui", autonomy: "otomatis", reason: plan.reason, body: plan.body,
      data: { reminder: true, reminder_step: plan.step, reminder_kind: plan.kind }, recipient: "customer", reply: false, not_after: addDays(wibParts(plan.scheduled).date, 1),
    }, now);
    if (row && row.status === "disetujui") { await store.updateAction(row.id, { next_attempt_at: plan.scheduled.toISOString() }); n++; }
  }
  return n;
}
