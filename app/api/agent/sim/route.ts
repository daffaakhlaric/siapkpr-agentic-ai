// Simulasi percakapan agen untuk admin SiapKPR. Seluruhnya di memori server: tidak ada tulisan database dan
// tidak ada pesan WhatsApp. Sesi hilang bila server dimulai ulang.
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { HttpError, context } from "@/lib/v2/server";
import { isInternal } from "@/lib/v2/portal";
import { Simulator, simCommand } from "@/lib/v4/agent/simulator";
import { simProxy, workerCall } from "@/lib/v4/agent/worker-client";

// Kanal WhatsApp: simulasi berjalan di worker (transport sungguhan ke nomor admin); web hanya meneruskan perintah.
const SIM_TIMEOUT = 90_000;
const proxied = (p: { status: number; body: unknown }) => NextResponse.json(p.body, { status: p.status, headers: { "Cache-Control": "no-store" } });

export const dynamic = "force-dynamic";
// Di globalThis supaya tidak hilang saat modul dimuat ulang di mode pengembangan.
const sessions: Map<string, Simulator> = ((globalThis as any).__siapkprSim ??= new Map());

const ok = (data: unknown) => NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
function fail(error: unknown) {
  if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError) return NextResponse.json({ error: "Isian tidak valid." }, { status: 422 });
  return NextResponse.json({ error: error instanceof Error ? error.message : "Simulasi gagal." }, { status: 422 });
}
async function owner(req: Request) {
  const c = await context(req);
  if (!isInternal(c.role)) throw new HttpError(403, "Simulasi hanya untuk admin SiapKPR.");
  return `${c.org}:${c.user}`;
}

export async function GET(req: Request) {
  try {
    const key = await owner(req);
    if (new URL(req.url).searchParams.get("channel") === "whatsapp") return proxied(simProxy(await workerCall("sim"), "status"));
    const sim = sessions.get(key);
    const pdf = new URL(req.url).searchParams.get("pdf");
    if (!pdf) return ok({ view: sim?.view() ?? null });
    const file = await sim?.attachment(pdf);
    if (!file) throw new HttpError(404, "Surat tidak tersedia.");
    return new Response(Buffer.from(file.bytes), { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } });
  } catch (e) {
    return fail(e);
  }
}

const channel = z.enum(["screen", "whatsapp"]).default("screen");
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), kind: z.enum(["saving", "debt"]), channel }),
  z.object({ action: z.literal("run"), command: simCommand, channel }),
  z.object({ action: z.literal("stop"), channel: z.literal("whatsapp") }),
]);

export async function POST(req: Request) {
  try {
    const key = await owner(req);
    const v = body.parse(await req.json());
    if (v.channel === "whatsapp") {
      const payload = v.action === "start" ? { action: "start", kind: v.kind } : v.action === "run" ? { action: "run", command: v.command } : { action: "stop" };
      return proxied(simProxy(await workerCall("sim", payload, process.env, SIM_TIMEOUT), v.action));
    }
    if (v.action === "start") {
      if (sessions.size >= 20) sessions.delete(sessions.keys().next().value!);
      const sim = await Simulator.create(v.kind);
      sessions.set(key, sim);
      return ok({ view: sim.view() });
    }
    const sim = sessions.get(key);
    if (!sim) throw new HttpError(409, "Sesi simulasi sudah berakhir. Mulai ulang.");
    return ok({ view: await sim.run(v.command) });
  } catch (e) {
    return fail(e);
  }
}
