import { NextResponse } from "next/server";
import {
  context,
  write,
  lead,
  connector,
  latestSnapshot,
  snapshot,
  insert,
  audit,
  HttpError,
} from "@/lib/v2/server";
import { statementSchema, isActiveFacility } from "@/lib/v2/statement";
import { renderStatement } from "@/lib/v2/statement-pdf";
import { z } from "zod";
export const runtime = "nodejs";
function failure(e: unknown) {
  return NextResponse.json(
    {
      error:
        e instanceof z.ZodError
          ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
          : e instanceof Error
            ? e.message
            : "Dokumen gagal dibuat",
    },
    { status: e instanceof HttpError ? e.status : 422 },
  );
}
export async function GET(req: Request) {
  try {
    const c = await context(req),
      id = z.uuid().parse(new URL(req.url).searchParams.get("lead_id"));
    await lead(c, id);
    await audit(c, "statement:read", id);
    const saved = await latestSnapshot(c, id, "statement-form");
    return NextResponse.json(saved, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: Request) {
  try {
    const c = await context(req);
    write(c);
    const raw = await req.text();
    if (raw.length > 150000) throw new HttpError(413, "Form terlalu besar.");
    const v = statementSchema.parse(JSON.parse(raw));
    const l = await lead(c, v.lead_id);
    if (v.facilities.length) {
      if (!l.external_id)
        throw new HttpError(422, "Lead belum terhubung ke BI.");
      const provider = await connector(c);
      const current = await provider.credits(l.external_id, "borrower");
      for (const f of v.facilities) {
        const match = current.credits.find(
          (r) => String(r.credit_id) === f.reference,
        );
        if (!match || !isActiveFacility(match.status))
          throw new HttpError(
            422,
            "Fasilitas yang dipilih tidak lagi aktif. Muat ulang hasil BI.",
          );
        f.status = String(match.status);
        if (String(match.organisasi) !== f.lender)
          throw new HttpError(422, "Institusi fasilitas tidak sesuai data BI.");
      }
    }
    const bytes = await renderStatement(v),
      path = `${c.org}/${v.lead_id}/sp-${crypto.randomUUID()}.pdf`;
    const stored = await c.db.storage
      .from("lead-documents")
      .upload(path, bytes, { contentType: "application/pdf", upsert: false });
    if (stored.error) throw new HttpError(500, "PDF gagal disimpan.");
    const document = await insert(c, "v2_documents", {
      lead_id: v.lead_id,
      path,
      name: `SP-${v.number.replace(/[^a-zA-Z0-9-]/g, "-")}.pdf`,
      mime: "application/pdf",
      size: bytes.length,
      category: "statement-draft",
    });
    await snapshot(c, v.lead_id, "statement-form", {
      ...v,
      document_id: document.id,
      document_path: path,
      generated_at: new Date().toISOString(),
    });
    await audit(c, "statement:generated-draft", v.lead_id, document.id);
    return NextResponse.json(
      { path, id: document.id },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}
