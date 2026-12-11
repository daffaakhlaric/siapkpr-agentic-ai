// Isi halaman Pusat otomasi, dihitung dari log agen. Fungsi murni; tidak ada angka contoh.
import { z } from "zod";
import { capabilities } from "./policy";
import { proposeRules } from "./corrections";
import { customTriggers, stepSchema, stopEvents, triggerSchema, triggerText, type Playbook, type Run, type StopEvent } from "./playbooks";
import type { AgentAction, Proof, Settings } from "./types";

export type ActionLog = Pick<AgentAction, "id" | "lead_id" | "kind" | "trigger" | "status" | "reason" | "recipient" | "data" | "created_at" | "sent_at">;

const DAY = 86_400_000;
const percent = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);


/** Pembungkus kemampuan agen: perilakunya tetap jalan lewat siklus, jadi tidak ditampilkan sebagai playbook sendiri. */
export const HIDDEN_WRAPPERS = ["pengingat_setoran", "validasi_bukti", "resume_bulanan"] as const;
/** Playbook yang dilebur ke playbook lain di tampilan. Keduanya tetap tersimpan dan berjalan sebagai kode masing-masing. */
const MERGED_INTO: Record<string, string> = { tagih_dokumen: "onboarding" };
const MERGED_NAME: Record<string, string> = { onboarding: "Onboarding dan penagihan dokumen" };

type Shown = { code: string; name: string; triggerText: string; runs: number; result: string; active: boolean; autonomy: string; rules?: string[] };
/** Playbook untuk admin: tanpa pembungkus, dan onboarding digabung dengan penagihan dokumen (tahap onboarding dan berjalan). */
export function visibleBooks<T extends Shown>(books: T[]): (T & { members: string[]; parts: T[] })[] {
  const keep = books.filter((b) => !(HIDDEN_WRAPPERS as readonly string[]).includes(b.code));
  return keep
    .filter((b) => !MERGED_INTO[b.code])
    .map((b) => {
      const parts = [b, ...keep.filter((m) => MERGED_INTO[m.code] === b.code)]; // playbook utama dulu
      if (parts.length === 1) return { ...b, members: [b.code], parts };
      const on = parts.filter((m) => m.active && m.autonomy !== "mati");
      return {
        ...b,
        name: MERGED_NAME[b.code] ?? b.name,
        triggerText: parts.map((m) => m.triggerText).join(" · "),
        runs: parts.reduce((a, m) => a + m.runs, 0),
        result: parts.map((m) => m.result).filter(Boolean).join(" · "),
        active: on.length > 0,
        autonomy: on.length ? on[0].autonomy : "mati",
        rules: [...new Set(parts.flatMap((m) => m.rules ?? []))],
        members: parts.map((m) => m.code),
        parts,
      };
    });
}

export function automationView(input: { books: Playbook[]; actions: ActionLog[]; runs: Run[]; proofs: Pick<Proof, "status" | "received_at">[]; settings: Settings; now: Date; hoursSaved: number }) {
  const since = new Date(input.now.getTime() - 30 * DAY).toISOString();
  const recent = input.actions.filter((a) => a.created_at >= since);
  const outbound = recent.filter((a) => a.recipient === "customer" && a.kind !== "manual");
  const auto = outbound.filter((a) => a.status === "terkirim" && a.data.approved !== true);
  const proofs = input.proofs.filter((p) => p.received_at >= since && p.status !== "ulang");
  const autoProofs = proofs.filter((p) => p.status === "otomatis").length;
  const waiting = input.actions.filter((a) => a.status === "diusulkan");

  const books = input.books.map((b) => {
    const runs = input.runs.filter((r) => r.playbook === b.code && r.created_at >= since);
    let count = runs.length;
    let result = count ? `${runs.filter((r) => r.status === "selesai").length} selesai, ${runs.filter((r) => r.status === "berjalan" || r.status === "menunggu").length} berjalan, ${runs.filter((r) => r.status === "dihentikan" || r.status === "gagal").length} berhenti` : "Belum pernah jalan";
    if (b.handledBy === "payment_proof") {
      count = proofs.length;
      result = count ? `${percent(autoProofs, count)}% divalidasi tanpa admin` : "Belum ada bukti masuk";
    } else if (b.handledBy) {
      const mine = recent.filter((a) => a.kind === b.handledBy);
      count = mine.length;
      result = count ? `${mine.filter((a) => a.status === "terkirim").length} terkirim dari ${count}` : "Belum pernah jalan";
    }
    return { ...b, triggerText: triggerText(b.trigger), runs: count, result };
  });

  const shown = visibleBooks(books);
  const enabled = shown.filter((b) => b.active && b.autonomy !== "mati");
  return {
    cards: {
      active: enabled.length,
      automatic: enabled.filter((b) => b.autonomy === "otomatis").length,
      proposal: enabled.filter((b) => b.autonomy === "usulan").length,
      inactive: shown.length - enabled.length,
      actions: recent.length,
      success: percent(auto.length, outbound.filter((a) => ["terkirim", "gagal", "ditahan", "ditolak"].includes(a.status)).length),
      waiting: waiting.length,
      waitingOld: waiting.filter((a) => input.now.getTime() - Date.parse(a.created_at) > DAY).length,
      hoursSaved: input.hoursSaved,
    },
    books: shown,
    learning: proposeRules(input.actions, input.books, input.now),
  };
}

export const kindName = (a: Pick<AgentAction, "kind" | "data">, books: Pick<Playbook, "code" | "name">[]) =>
  books.find((b) => b.code === a.data.playbook)?.name ?? capabilities.find((c) => c.kind === a.kind)?.label ?? "Tindakan agen";

/** Playbook dari editor. Paket bank wajib melewati persetujuan sebelum tugas pengiriman. */
export const playbookInput = z
  .object({
    code: z.string().regex(/^[a-z0-9_]{3,60}$/).optional(),
    name: z.string().trim().min(3).max(80),
    trigger: triggerSchema,
    stopOn: z.enum(Object.keys(stopEvents) as [StopEvent, ...StopEvent[]]).nullable(),
    steps: z.array(stepSchema).min(1, "Isi minimal satu langkah.").max(20),
    autonomy: z.enum(["otomatis", "usulan", "mati"]),
  })
  .superRefine((v, ctx) => {
    const bank = v.steps.findIndex((s) => s.type === "susun_dokumen" && s.document === "paket_bank");
    if (bank >= 0 && !v.steps.slice(bank + 1).some((s) => s.type === "minta_persetujuan")) ctx.addIssue({ code: "custom", message: "Paket bank harus diikuti langkah minta persetujuan admin." });
    v.steps.forEach((s, i) => {
      if (s.type === "kirim_wa" && !s.template && !s.text) ctx.addIssue({ code: "custom", message: `Langkah ${i + 1}: pesan belum diisi.` });
    });
  });
export { customTriggers };
