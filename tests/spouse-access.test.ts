// Akses kredit pasangan: bukti persetujuan di sini, atau BI pasangan yang sudah berhasil di SkorPintar (ringkasan pasangan di detail lead).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const req = createRequire(import.meta.url);
req.cache[req.resolve("server-only")] = { id: "server-only", exports: {}, loaded: true } as never;
process.env.INTEGRATION_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");
const load = async () => ({ ...(await import("../lib/v2/server")), ...(await import("../lib/v2/crypto")) });

type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>) {
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const f: ((r: Row) => boolean)[] = [];
    let ins: Row | null = null;
    const q: any = {
      select: () => q, order: () => q, limit: () => q,
      eq: (k: string, v: unknown) => (f.push((r) => r[k] === v), q),
      is: (k: string, v: unknown) => (f.push((r) => (r[k] ?? null) === v), q),
      gt: (k: string, v: any) => (f.push((r) => r[k] === undefined || r[k] > v), q),
      insert: (r: Row) => ((ins = r), rows.push(r), Promise.resolve({ error: null })),
      maybeSingle: async () => ({ data: rows.filter((r) => f.every((x) => x(r)))[0] ?? null, error: null }),
    };
    return q;
  };
  return { from };
}
const future = new Date(Date.now() + 86_400_000).toISOString();
const ctx = (tables: Record<string, Row[]>) => ({ db: fakeDb(tables), org: "o1", user: "u1", role: "organization_admin" }) as any;

test("tanpa persetujuan di sini dan tanpa hasil pasangan di SkorPintar: ditolak", async () => {
  const { spouseCreditAccess } = await load();
  await assert.rejects(spouseCreditAccess(ctx({}), "L1"), /Persetujuan pasangan/);
});

test("persetujuan pasangan yang berlaku di sini: diizinkan", async () => {
  const { spouseCreditAccess } = await load();
  const t = { customer_consents: [{ organization_id: "o1", lead_id: "L1", subject_type: "co_borrower", data_processing: true, credit_check: true, revoked_at: null, expires_at: future }] };
  await spouseCreditAccess(ctx(t), "L1");
});

test("BI pasangan sudah berhasil di SkorPintar: diizinkan tanpa surat di sini dan dicatat di audit; ringkasan kosong tetap ditolak", async () => {
  const { spouseCreditAccess, encrypt } = await load();
  const snap = (spouse_summary: unknown) => ({ organization_id: "o1", lead_id: "L1", kind: "detail", created_at: "2026-12-11T00:00:00Z", expires_at: future, ciphertext: encrypt({ spouse_summary }) });
  const t: Record<string, Row[]> = { provider_snapshots: [snap({ kolektabilitas: "Kol 1", total_pinjaman_aktif: 34_735_255 })] };
  await spouseCreditAccess(ctx(t), "L1");
  assert.equal(t.v2_audit_logs?.[0]?.action, "spouse-credit:skorpintar-bi-done");
  await assert.rejects(spouseCreditAccess(ctx({ provider_snapshots: [snap({})] }), "L1"), /Persetujuan pasangan/);
  await assert.rejects(spouseCreditAccess(ctx({ provider_snapshots: [snap({ total_pinjaman_aktif: 0 })] }), "L1"), /Persetujuan pasangan/);
});
