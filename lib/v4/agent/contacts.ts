// Nomor HP di data nasabah otomatis menjadi kontak WhatsApp (keputusan produk 8 Des 2026: tanpa pencatatan manual).
// STOP / opt-out tidak pernah dibuka kembali oleh sinkronisasi ini.
import { initialEnrichment } from "../enrichment";
import { normalizePhone } from "./inbound";
import { wibDate } from "./policy";
import { change } from "./queue";
import type { AgentStore } from "./store";
import { optedIn } from "./tools";
import type { Customer } from "./types";

export const AUTO_SOURCE = "Otomatis dari data nasabah";
export const HELD_NO_OPTIN = "Nomor belum opt-in atau sudah berhenti.";

export function customerPhone(c: Customer) {
  try {
    return c.state ? normalizePhone(String(initialEnrichment(c.state)?.borrower?.phone || "")) : null;
  } catch {
    return null;
  }
}

export async function syncContacts(store: AgentStore, now: Date) {
  const [customers, consents] = await Promise.all([store.customers(), store.consents()]);
  let changed = 0;
  for (const c of customers) {
    const phone = customerPhone(c);
    const current = consents.find((x) => x.lead_id === c.lead_id);
    // Nomor yang dicatat admin secara manual tidak ditimpa.
    if (!phone || (current && (current.source !== AUTO_SOURCE || current.phone === phone))) continue;
    const hash = store.hashPhone(phone);
    const stopped = (await store.consentsByPhone(hash)).find((x) => x.opted_out_at)?.opted_out_at ?? null;
    await store.saveConsent(
      current
        ? { ...current, phone, phone_hash: hash, opted_out_at: current.opted_out_at ?? stopped }
        : { lead_id: c.lead_id, phone, phone_hash: hash, opted_in_at: now.toISOString(), opted_out_at: stopped, source: AUTO_SOURCE, paused: false, paused_reason: null },
    );
    await store.audit({ actor: "agen", lead_id: c.lead_id, action_id: null, kind: "opt_in", body: null, reason: AUTO_SOURCE, result: current ? "nomor diperbarui" : "kontak dibuat" });
    changed++;
  }
  // Pesan yang tertahan karena nomor belum menjadi kontak dilepas lagi begitu nomornya opt-in (bila belum lewat waktunya).
  const today = wibDate(now),
    ready = new Map((await store.consents()).filter((x) => optedIn(x) && !x.paused).map((x) => [x.lead_id, x]));
  for (const a of await store.actions())
    if (a.status === "ditahan" && a.recipient === "customer" && a.reason === HELD_NO_OPTIN && a.lead_id && ready.has(a.lead_id) && (!a.not_after || a.not_after >= today))
      // Yang butuh persetujuan admin kembali ke antrean persetujuan, bukan langsung dikirim.
      await change(store, a, { status: "disetujui", autonomy: "otomatis", reason: null });
  return changed;
}
