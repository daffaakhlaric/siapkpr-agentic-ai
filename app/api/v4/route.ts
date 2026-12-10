import { extractStatementPdf } from "@/lib/v4/statement-pdf";
import { extractDocumentPdf } from "@/lib/v4/document-pdf";
import { maritalFromKtp } from "@/lib/v4/simple-rac";
import { fromPdfText, imageReadout, isReadableKind, ktpFromOcr, type ReadableKind } from "@/lib/v4/document-reading";
import {smartDocument,maskedDocumentPreview} from '@/lib/v4/smart-document';
import {spNumber} from '@/lib/v4/sto-sp';
import {sourceDob,jakartaDate} from "@/lib/v4/birth-date";
import { declarationPdf } from "@/lib/v4/declaration-pdf";
import { insert } from "@/lib/v2/server";
import { NextResponse } from "next/server";
import { latestSnapshot } from "@/lib/v2/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  context,
  spouseCreditAccess,
  lead,
  evidence,
  connector,
  HttpError,
  audit,
} from "@/lib/v2/server";
import { encrypt, decrypt } from "@/lib/v2/crypto";
import { emptyState, transition, State, milestones } from "@/lib/v4/engine";
import { upgradeRules } from "@/lib/v4/rac";
/** Dekripsi state lead dan sesuaikan aturan RAC lama (psikometri disembunyikan 3 Des). */
const openState = (ciphertext: string): State => {
  const s = decrypt(ciphertext) as State;
  return { ...s, rules: upgradeRules(s.rules) };
};
export const runtime = "nodejs";
const response = (v: unknown) =>
  NextResponse.json(v, { headers: { "Cache-Control": "no-store" } });
const databaseError = (e: { code?: string }) =>
  new HttpError(
    503,
    ["42P01", "PGRST205"].includes(e.code || "")
      ? "Schema V4 belum tersedia (" +
          e.code +
          "). Jalankan migrasi sesuai panduan."
      : e.code === "42501"
        ? "Izin database V4 ditolak (42501). Periksa grant service role dan RLS."
        : "Data V4 gagal dimuat (" +
          (e.code || "unknown") +
          "). Periksa koneksi dan schema cache.",
  );
const fail = (e: unknown) =>
  NextResponse.json(
    {
      error:
        e instanceof z.ZodError
          ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
          : e instanceof Error
            ? e.message
            : "Permintaan gagal",
    },
    { status: e instanceof HttpError ? e.status : 422 },
  );
export async function GET(req: Request) {
  try {
    const c = await context(req),
      id = new URL(req.url).searchParams.get("lead_id");
    if (!id) {
      async function all(table: string, columns: string, order: string) {
        const result: any[] = [];
        for (let offset = 0; ; offset += 500) {
          const { data, error } = await c.db
            .from(table)
            .select(columns)
            .eq("organization_id", c.org)
            .order(order)
            .range(offset, offset + 499);
          if (error) throw databaseError(error);
          result.push(...(data || []));
          if (!data || data.length < 500) return result;
        }
      }
      const [data, leads] = await Promise.all([
        all("v4_journeys", "lead_id,ciphertext", "lead_id"),
        all(
          "leads",
          "id,name,external_id,project_id,intake_status,assigned_sales,updated_at",
          "id",
        ),
      ]);
      const rows = (leads || []).map((l) => ({
        ...l,
        lead_id: l.id,
        state: data?.find((r) => r.lead_id === l.id)
          ? openState(data.find((r) => r.lead_id === l.id)!.ciphertext)
          : emptyState(),
      }));
      await audit(c, "v4:report-read");
      return response({ rows, role: c.role });
    }
    const internalLead = await lead(c, z.uuid().parse(id));
    const { data, error } = await c.db
      .from("v4_journeys")
      .select("ciphertext")
      .eq("organization_id", c.org)
      .eq("lead_id", id)
      .maybeSingle();
    if (error) throw databaseError(error);
    const state = data ? openState(data.ciphertext) : emptyState();
    const {data:project}=await c.db.from('projects').select('name').eq('organization_id',c.org).eq('external_id',internalLead.project_id).maybeSingle();
    const credits=await latestSnapshot(c,id,'credits-borrower');
    await audit(c, "v4:read", id);
    return response({
      state,
      lead: internalLead,
      project_name:project?.name||null,
      credit_summary:(credits?.value as any)?.visible_summary||null,
      external: (await latestSnapshot(c, id, "detail")) || null,
      role: c.role,
      milestones: milestones(
        state,
        new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }),
      ),
    });
  } catch (e) {
    return fail(e);
  }
}
export async function POST(req: Request) {
  try {
    const c = await context(req),
      raw = await req.text();
    if (raw.length > 1000000) throw new HttpError(413, "Payload terlalu besar");
    const b = z
      .object({
        lead_id: z.uuid(),
        expected: z.number().int().nonnegative(),
        id: z.uuid(),
        action: z.string(),
        data: z.record(z.string(), z.unknown()),
      })
      .parse(JSON.parse(raw));
    const l = await lead(c, b.lead_id);
    const { data: prior } = await c.db
      .from("v4_events")
      .select("actor_id,lead_id,action")
      .eq("id", b.id)
      .eq("organization_id", c.org)
      .maybeSingle();
    const { data: row, error } = await c.db
      .from("v4_journeys")
      .select("ciphertext")
      .eq("organization_id", c.org)
      .eq("lead_id", b.lead_id)
      .maybeSingle();
    if (error) throw databaseError(error);
    const state = row ? openState(row.ciphertext) : emptyState();
    if (prior) {
      if (
        prior.actor_id !== c.user ||
        prior.lead_id !== b.lead_id ||
        prior.action !== b.action
      )
        throw new HttpError(409, "Kunci idempotensi tidak sesuai");
      return response({ state, role: c.role });
    }
    if (state.version !== b.expected)
      throw new HttpError(409, "Data berubah. Muat ulang sebelum menyimpan.");
    const proof = async (p: unknown) => {
      if (typeof p !== "string" || !p)
        throw new HttpError(422, "Bukti diperlukan");
      await evidence(c, b.lead_id, p);
      const { data: doc } = await c.db
        .from("v2_documents")
        .select("mime")
        .eq("organization_id", c.org)
        .eq("lead_id", b.lead_id)
        .eq("path", p)
        .single();
      if (
        !doc ||
        !["application/pdf", "image/jpeg", "image/png"].includes(doc.mime)
      )
        throw new HttpError(422, "Gunakan bukti PDF/JPG/PNG");
    };
    if (["enrichment-save", "enrichment-submit"].includes(b.action))
      for (const d of z
        .array(z.object({ path: z.string() }))
        .parse((b.data.data as any)?.statements || []))
        await proof(d.path);
    if(b.action==='financial-document-save'){
      await proof(b.data.path);
      const {data:doc}=await c.db.from('v2_documents').select('mime').eq('organization_id',c.org).eq('lead_id',b.lead_id).eq('path',b.data.path).single();
      if(b.data.kind==='statement'&&doc?.mime!=='application/pdf')throw new HttpError(422,'Rekening koran harus berupa PDF');
    }
    if (b.action === "declaration-generated")
      throw new HttpError(403, "Generasi dokumen hanya melalui server");
    let generated: { path: string; id: string } | null = null;
    let engineAction = b.action;
    let documentSnapshot: ReturnType<typeof smartDocument> | null = null;
    if(['declaration-preview','declaration-auto-create'].includes(b.action)){
      const source=await latestSnapshot(c,b.lead_id,'detail');
      documentSnapshot=smartDocument(state,l,source?.value,b.data);
      if(b.action==='declaration-preview')return response({preview:maskedDocumentPreview(documentSnapshot)});
      if(c.role==='auditor')throw new HttpError(403,'Auditor hanya membaca');
      if(documentSnapshot.missing.length)throw new HttpError(422,'Lengkapi sumber data: '+documentSnapshot.missing.join(', '));
      // SP Save to Own: nomor surat berurutan per organisasi per tahun, diambil saat surat benar-benar dibuat (bukan pratinjau).
      if(documentSnapshot.type==='sto'){
        const {data:seq,error:seqError}=await c.db.rpc('next_sp_number',{p_org:c.org,p_year:Number(documentSnapshot.fields.date.slice(0,4))});
        if(seqError||typeof seq!=='number')throw new HttpError(500,'Nomor surat belum bisa dibuat. Pastikan migrasi nomor SP sudah dijalankan.');
        documentSnapshot.fields.number=spNumber(seq,documentSnapshot.fields.date);
      }
      b.data={type:documentSnapshot.type,program:documentSnapshot.program,fields:documentSnapshot.fields,new_inquiry:documentSnapshot.new_inquiry};
      engineAction='declaration-create';
    }
    if(b.action==='statement-extracted')throw new HttpError(403,'Ekstraksi sumber hanya melalui server');
    // Pembacaan dokumen: hasil baca selalu dihitung server. KTP dari OCR SkorPintar yang sudah ada, lainnya dari teks PDF.
    if(b.action==='financial-document-readout')throw new HttpError(403,'Hasil baca dokumen hanya dari server');
    const readDocument=async(kind:ReadableKind,owner:string,path:string)=>{
      const at=new Date().toISOString(),today=jakartaDate();
      if(kind==='ktp'){
        // Tidak memanggil OCR berbayar lagi: pakai hasil OCR KTP SkorPintar yang sudah tersimpan untuk pihak ini.
        const scopes=owner==='co_borrower'?['co_borrower','ktp_pasangan']:['borrower','ktp'];
        const ocr=await latestSnapshot(c,b.lead_id,'ocr');
        const runs=(Array.isArray(ocr?.value)?ocr!.value:[]) as any[];
        const run=runs.find(r=>scopes.includes(r?.scope)&&r?.extracted_fields&&typeof r.extracted_fields==='object');
        const detail=(await latestSnapshot(c,b.lead_id,'detail'))?.value as any;
        return ktpFromOcr(run?.extracted_fields||(owner==='co_borrower'?detail?.spouse_id_card_extract:detail?.id_card_extract),at,c.user,today);
      }
      await proof(path);
      const {data:file,error:downloadError}=await c.db.storage.from('lead-documents').download(path);
      if(downloadError||!file)throw new HttpError(503,'Dokumen gagal dibaca. Coba lagi.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      const isPdf=bytes.length>4&&bytes[0]===0x25&&bytes[1]===0x50&&bytes[2]===0x44&&bytes[3]===0x46;
      if(!isPdf)return imageReadout(kind,at,c.user);
      try{return fromPdfText(kind,await extractDocumentPdf(kind,bytes),at,c.user)}
      catch(e){console.error('[baca-dokumen]',kind,e instanceof Error?e.message:String(e));return fromPdfText(kind,{status:'needs_ocr',fields:{},missing:[],source:'pdf_text',confidence:0},at,c.user)}
    };
    if(b.action==='financial-document-save'){
      delete (b.data as any).readout;
      const kind=String(b.data.kind||''),owner=String(b.data.owner||'borrower'),path=String(b.data.path||'');
      // Gagal membaca tidak menggagalkan unggah; petugas tetap bisa mengisi manual.
      if(c.role!=='auditor'&&isReadableKind(kind)&&path)try{b.data.readout=await readDocument(kind,owner,path)}catch(e){console.error('[baca-dokumen]',kind,e instanceof Error?e.message:String(e))}
    }
    if(b.action==='financial-document-read'){
      if(c.role==='auditor')throw new HttpError(403,'Auditor hanya membaca');
      const doc=state.financial_documents?.find(d=>d.id===b.data.id&&d.status!=='superseded');
      if(!doc||!isReadableKind(doc.kind))throw new HttpError(422,'Pilih KTP, KK, surat keterangan kerja, atau slip gaji yang tersimpan');
      b.data={id:doc.id,readout:await readDocument(doc.kind,doc.owner,doc.path)};
      engineAction='financial-document-readout';
    }
    if(b.action==='statement-extract'){
      if(c.role==='auditor')throw new HttpError(403,'Auditor hanya membaca');
      const doc=state.financial_documents?.find(d=>d.id===b.data.document_id&&d.kind==='statement'&&d.status!=='superseded');
      if(!doc)throw new HttpError(422,'Pilih rekening koran tersimpan');
      await proof(doc.path);
      const {data:file,error:downloadError}=await c.db.storage.from('lead-documents').download(doc.path);
      if(downloadError||!file)throw new HttpError(503,'Rekening koran gagal dibaca. Coba lagi.');
      try{b.data={document_id:doc.id,reread:!!b.data.reread,...await extractStatementPdf(new Uint8Array(await file.arrayBuffer()))};}catch(e){console.error('[baca-mutasi]',e instanceof Error?e.message:String(e));throw new HttpError(422,'PDF belum dapat diekstrak. Periksa format, enkripsi, atau gunakan PDF dengan teks. Dokumen asli tetap tersimpan.');}
      engineAction='statement-extracted';
    }
    if(b.action==="rac-from-profile"){const identity=await latestSnapshot(c,b.lead_id,"detail");b.data.source_birth_date=sourceDob(identity?.value,jakartaDate());
      // Status perkawinan dari KTP (OCR SkorPintar) dipakai bila profil belum mengisinya.
      const ocr=await latestSnapshot(c,b.lead_id,"ocr");const runs=(Array.isArray(ocr?.value)?ocr!.value:[]) as any[];
      const raw=runs.find(r=>["borrower","ktp"].includes(r?.scope)&&r?.extracted_fields)?.extracted_fields?.marriage_status??(identity?.value as any)?.id_card_extract?.marriage_status??(identity?.value as any)?.id_card_extract?.status_perkawinan;
      b.data.source_marital=maritalFromKtp(raw);}
    if (b.action === "declaration-generate") {
      if (c.role === "auditor")
        throw new HttpError(403, "Auditor hanya membaca");
      const declaration = state.declarations?.find((d) => d.id === b.data.id);
      if (!declaration || declaration.status !== "draft")
        throw new HttpError(422, "Pilih dokumen draf");
      const bytes = await declarationPdf(
          declaration,
          declaration.program_snapshot,
        ),
        path = `${c.org}/${b.lead_id}/declaration-${crypto.randomUUID()}.pdf`;
      const { error: uploadError } = await c.db.storage
        .from("lead-documents")
        .upload(path, bytes, { contentType: "application/pdf", upsert: false });
      if (uploadError) throw new HttpError(500, "PDF gagal disimpan");
      const hash = createHash("sha256").update(bytes).digest("hex");
      try {
        const doc = await insert(c, "v2_documents", {
          lead_id: b.lead_id,
          path,
          name: declaration.template.title + ".pdf",
          mime: "application/pdf",
          size: bytes.length,
          sha256: hash,
          category: "declaration-generated",
        });
        generated = { path, id: doc.id };
      } catch (e) {
        await c.db.storage.from("lead-documents").remove([path]);
        throw e;
      }
      engineAction = "declaration-generated";
      b.data = { id: declaration.id, path, hash };
    }
    if (b.action === "declaration-signed") {
      await proof(b.data.path);
      const { data: file, error } = await c.db.storage
        .from("lead-documents")
        .download(String(b.data.path));
      if (error || !file)
        throw new HttpError(422, "Berkas tanda tangan tidak dapat dibaca");
      b.data.hash = createHash("sha256")
        .update(new Uint8Array(await file.arrayBuffer()))
        .digest("hex");
    }
    if (b.action === "profile-save")
      for (const p of z.array(z.string()).parse(b.data.statements))
        await proof(p);
    if (
      ["obligation-save", "coverage-confirm"].includes(b.action) &&
      b.data.owner === "co_borrower"
    )
      await spouseCreditAccess(c, b.lead_id);
    if (b.action === "obligation-save") {
      await proof(b.data.evidence);
      if (!l.external_id)
        throw new HttpError(422, "Hubungkan lead ke hasil BI terlebih dahulu");
      const owner = z.enum(["borrower", "co_borrower"]).parse(b.data.owner),
        credits = await (await connector(c)).credits(l.external_id, owner);
      const f = credits.credits.find((f) => String(f.credit_id) === b.data.id);
      if (!f)
        throw new HttpError(422, "Fasilitas tidak ditemukan pada BI terkini");
      b.data.lender = String(f.organisasi);
      b.data.kol = Number(String(f.kolektabilitas).replace(/^kol\s*/i, ""));
      b.data.outstanding = Number(f.baki_debit);
      b.data.source = "SkorPintar " + credits.bi_check_run_id;
      b.data.active = !/closed/i.test(String(f.status));
    }
    if (b.action === "coverage-confirm") {
      if (!l.external_id)
        throw new HttpError(422, "Lead belum terhubung ke BI");
      const owner = z.enum(["borrower", "co_borrower"]).parse(b.data.owner);
      const credits = await (await connector(c)).credits(l.external_id, owner);
      if (!credits.bi_check_run_id)
        throw new HttpError(
          422,
          "Referensi pemeriksaan BI belum tersedia; cakupan belum dapat dikonfirmasi",
        );
      const required = credits.credits.filter(
        (f) => !/closed/i.test(String(f.status)),
      );
      if (
        required.some(
          (f) =>
            !state.obligations.some(
              (o) => o.owner === owner && o.id === String(f.credit_id),
            ),
        )
      )
        throw new HttpError(
          422,
          "Catat seluruh fasilitas yang masih menjadi kewajiban dari BI terlebih dahulu",
        );
      b.data = {
        owner,
        evidence:
          "SkorPintar BI " +
          credits.bi_check_run_id +
          "; " +
          required.length +
          " fasilitas",
      };
    }
    if (b.action === "saving-save") {
      if (b.data.initial_verified && Number(b.data.initial) > 0)
        await proof(b.data.initial_evidence);
      if (b.data.fee_basis === "plafond") await proof(b.data.plafond_evidence);
    }
    if (b.action === "debt-save")
      for (const f of z
        .array(z.object({ quote: z.string() }))
        .parse(b.data.facilities))
        await proof(f.quote);
    if (b.action === "payment-save" && b.data.proof) await proof(b.data.proof);
    if (b.action === "creditor-confirm") await proof(b.data.evidence);
    if (b.action === "template-load") {
      const { data: versions, error } = await c.db
        .from("declaration_template_versions")
        .select("id,ciphertext")
        .eq("organization_id", c.org)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw databaseError(error);
      const found = new Map();
      for (const v of versions || []) {
        const t = (decrypt(v.ciphertext) as State).templates?.find(
          (t) => t.id === v.id,
        );
        if (t && !found.has(t.type)) found.set(t.type, t);
      }
      if (!found.size)
        throw new HttpError(422, "Template organisasi belum tersedia");
      b.data = {
        templates: [
          ...(state.templates || []).filter((t) => !found.has(t.type)),
          ...found.values(),
        ],
      };
    }
    if (b.action === "rules-load") {
      const { data: model, error } = await c.db
        .from("v4_model_versions")
        .select("id,ciphertext")
        .eq("organization_id", c.org)
        .eq("status", "published")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error || !model)
        throw new HttpError(422, "Belum ada model organisasi terbit");
      b.data = {
        rules: openState(model.ciphertext).rules,
        model_id: model.id,
      };
    }
    Object.assign(state, {
      onboarding_complete: l.intake_status === "published",
    });
    const at = new Date().toISOString(),
      next = transition(
        state,
        { action: engineAction, data: b.data },
        c.user,
        c.role,
        at,
        b.id,
      );
    if(documentSnapshot){const created=next.declarations?.find(d=>d.id===b.id);if(created)created.source_snapshot={lead_id:b.lead_id,source_versions:documentSnapshot.sources,variables:structuredClone(documentSnapshot.fields),schedule:structuredClone(documentSnapshot.schedule),obligations:structuredClone(documentSnapshot.obligations),created_by:c.user,created_at:at};}
    const hash = (v: string) =>
      createHash("sha256").update(v.trim().toLowerCase()).digest("hex");
    const posted =
      b.action === "payment-verify"
        ? next.payments.find((p) => p.id === b.data.id)
        : null;
    const { error: commitError } = await c.db.rpc("v4_commit", {
      p_org: c.org,
      p_lead: b.lead_id,
      p_user: c.user,
      p_expected: b.expected,
      p_id: b.id,
      p_action: b.action,
      p_cipher: encrypt(next),
      p_reference_hash:
        b.action === "payment-save" ? hash(String(b.data.reference)) : null,
      p_posting: posted
        ? {
            payment_id: posted.id,
            ...posted.allocation,
            amount: posted.amount,
            reconciliation_hash: hash(posted.reconciliation!),
          }
        : null,
    });
    if (commitError) {
      // Alasan sebenarnya hanya di log server (kode, pesan, ukuran data); pengguna menerima pesan umum.
      console.error("[v4_commit]", b.action, commitError.code, commitError.message, "ukuran", Math.round(JSON.stringify(next).length / 1024), "KB");
      if (generated) {
        await c.db.storage.from("lead-documents").remove([generated.path]);
        await c.db
          .from("v2_documents")
          .delete()
          .eq("id", generated.id)
          .eq("organization_id", c.org);
      }
      const dbMsg = String(commitError.message || "");
      if (/Finance\/Admin required/.test(dbMsg)) throw new HttpError(403, "Peran akun ini belum diizinkan memverifikasi di database (butuh peran Finance atau Admin, atau migrasi bank_admin diterapkan). Hubungi admin SiapKPR.");
      if (/Admin required/.test(dbMsg)) throw new HttpError(403, "Aksi ini hanya untuk Admin. Hubungi admin SiapKPR.");
      if (/Write denied/.test(dbMsg)) throw new HttpError(403, "Akun ini tidak punya izin menulis.");
      if (/Snapshot limit/.test(dbMsg)) throw new HttpError(413, "Data lead terlalu besar untuk disimpan. Hubungi admin SiapKPR.");
      throw new HttpError(
        409,
        "Penyimpanan ditolak atau data berubah. Muat ulang dan coba kembali.",
      );
    }
    if (generated) {
      const { data: persisted, error: readError } = await c.db
        .from("v4_journeys")
        .select("ciphertext")
        .eq("organization_id", c.org)
        .eq("lead_id", b.lead_id)
        .single();
      if (readError) throw databaseError(readError);
      const committed = openState(persisted.ciphertext);
      if (
        !committed.declarations?.some(
          (d) => d.generated_path === generated!.path,
        )
      ) {
        await c.db.storage.from("lead-documents").remove([generated.path]);
        await c.db
          .from("v2_documents")
          .delete()
          .eq("id", generated.id)
          .eq("organization_id", c.org);
      }
      return response({ state: committed, role: c.role });
    }
    return response({ state: next, role: c.role });
  } catch (e) {
    return fail(e);
  }
}
