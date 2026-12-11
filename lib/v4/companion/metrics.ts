// Kinerja agen (Fase 6): angka dihitung dari data yang sudah dicatat (aksi agen, pesan, dokumen, pembayaran). Fungsi murni.
// Angka yang belum bisa dihitung jujur bernilai null dengan alasan, bukan dikarang.
import type { AgentAction, Consent, Customer, Message } from "../agent/types";

const DAY = 86_400_000;
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)] : null);
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);

export type Metric = { value: number | null; n: number; note?: string };
export const GATE = { pemetaan: 95, jawaban: 90, hari: 14, minSampel: 20 } as const;

export type Metrics = {
  docs: { total: Metric; withoutAdmin: Metric; suggestionAccuracy: Metric };
  conversation: { answers: Metric; firstPass: Metric };
  onTime: { before: Metric; after: Metric };
  letterDays: Metric;
  graduation: { graduated: number; completed: number; rate: Metric };
  existing: { total: number; optedIn: number; pending: number; stopped: number };
  gate: { pemetaan: { status: "lolos" | "belum"; reason: string }; jawaban: { status: "belum"; reason: string } };
  unavailable: string[];
};

export function computeMetrics(i: { actions: AgentAction[]; messages: Message[]; customers: Customer[]; consents: Consent[]; graduated: string[]; now: Date; isPembukaan: (c: Consent) => boolean }): Metrics {
  const docs = i.actions.filter((a) => a.kind === ("doc_route" as AgentAction["kind"]) && a.data.state !== "bayangan");
  const mapped = docs.filter((a) => a.data.state === "dipetakan");
  const byAdmin = mapped.filter((a) => a.data.admin);
  const accepted = byAdmin.filter((a) => a.data.admin_accepted === true).length;
  const conv = i.actions.filter((a) => a.kind === "conversation" && typeof a.data.first_pass === "boolean");

  // Setoran tepat waktu sebelum vs sesudah agen aktif (pesan keluar pertama ke nasabah itu), per pembayaran terverifikasi.
  const firstOut = new Map<string, string>();
  for (const m of i.messages) if (m.direction === "out" && m.author === "agent" && (!firstOut.has(m.lead_id) || m.at < firstOut.get(m.lead_id)!)) firstOut.set(m.lead_id, m.at);
  const bucket = { before: { ok: 0, n: 0 }, after: { ok: 0, n: 0 } };
  for (const c of i.customers)
    for (const p of c.state?.programs ?? [])
      for (const pay of (c.state?.payments ?? []).filter((x) => x.program === p.id && x.status === "verified")) {
        const due = (p.schedule as { month: number; due: string }[]).find((r) => r.month === pay.month)?.due;
        if (!due) continue;
        const start = firstOut.get(c.lead_id);
        const b = start && pay.date >= start.slice(0, 10) ? bucket.after : bucket.before;
        b.n++;
        if (pay.date <= due) b.ok++;
      }

  const letter: number[] = [];
  for (const c of i.customers)
    for (const d of c.state?.declarations ?? []) {
      const signed = d.history.find((h) => h.action === "declaration-signed");
      if (signed && ["saving", "recovery", "sto"].includes(d.type)) letter.push((Date.parse(signed.at) - Date.parse(d.created_at)) / DAY);
    }

  const completed = i.customers.filter((c) => (c.state?.programs ?? []).length && (c.state?.programs ?? []).every((p) => p.status === "completed")).length;
  const graduated = i.graduated.length;

  const shadow = i.actions.filter((a) => a.kind === ("doc_route" as AgentAction["kind"]) && a.data.state === "bayangan").map((a) => a.created_at).sort()[0];
  const shadowDays = shadow ? Math.floor((i.now.getTime() - Date.parse(shadow)) / DAY) : 0;
  const acc = pct(accepted, byAdmin.length);
  const pemetaan: Metrics["gate"]["pemetaan"] = !shadow
    ? { status: "belum", reason: "Belum pernah dijalankan di mode bayangan." }
    : shadowDays < GATE.hari ? { status: "belum", reason: `Baru ${shadowDays} hari di mode bayangan (butuh ${GATE.hari}).` }
    : byAdmin.length < GATE.minSampel ? { status: "belum", reason: `Sampel keputusan admin baru ${byAdmin.length} (butuh ${GATE.minSampel}).` }
    : (acc ?? 0) < GATE.pemetaan ? { status: "belum", reason: `Kesesuaian ${acc}% di bawah ambang ${GATE.pemetaan}%.` }
    : { status: "lolos", reason: `Kesesuaian ${acc}% dari ${byAdmin.length} keputusan, ${shadowDays} hari di mode bayangan.` };

  return {
    docs: {
      total: { value: docs.length, n: docs.length },
      withoutAdmin: { value: pct(mapped.length - byAdmin.length, mapped.length), n: mapped.length, note: "dipetakan otomatis atau lewat jawaban nasabah, tanpa admin" },
      suggestionAccuracy: { value: acc, n: byAdmin.length, note: "saran agen yang sama dengan pilihan admin di antrean Dokumen masuk" },
    },
    conversation: { answers: { value: conv.length, n: conv.length }, firstPass: { value: pct(conv.filter((a) => a.data.first_pass === true).length, conv.length), n: conv.length, note: "jawaban lolos validator pada percobaan pertama" } },
    onTime: { before: { value: pct(bucket.before.ok, bucket.before.n), n: bucket.before.n }, after: { value: pct(bucket.after.ok, bucket.after.n), n: bucket.after.n } },
    letterDays: { value: median(letter) === null ? null : Math.round(median(letter)! * 10) / 10, n: letter.length, note: "median hari dari surat dibuat sampai ditandatangani" },
    graduation: { graduated, completed, rate: { value: pct(graduated, completed), n: completed } },
    existing: { total: i.consents.length, optedIn: i.consents.filter((c) => !!c.opted_in_at && !c.opted_out_at).length, pending: i.consents.filter((c) => i.isPembukaan(c)).length, stopped: i.consents.filter((c) => !!c.opted_out_at).length },
    gate: { pemetaan, jawaban: { status: "belum", reason: "Belum ada pencatatan persetujuan admin atas jawaban agen; ambang 90% belum bisa diukur." } },
    unavailable: ["Waktu dokumen masuk sampai terpetakan (waktu pemetaan tidak dicatat)", "Waktu ke lulus (tanggal lulus tidak dicatat)", "Corong prospek (menu Prospek belum ada)", "Biaya model per nasabah (token model tidak dicatat)"],
  };
}
