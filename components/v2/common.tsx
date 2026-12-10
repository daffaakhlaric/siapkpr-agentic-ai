"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { X, Plus, FileText, ArrowUpRight } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { api, upload } from "@/lib/v2/client";
export function Title({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="v2-title">
      <div>
        <span className="v2-kicker">SIAPKPR COMMAND CENTER</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div>{children}</div>
    </div>
  );
}
export function Status({ value }: { value: string }) {
  const labels: Record<string, string> = {
    draft: "Draft",
    published: "Finalisasi selesai",
    ocr_review: "Review OCR",
    ocr_confirmed: "OCR dikonfirmasi",
    bi_completed: "BI selesai",
    none: "Belum terdaftar",
    saving_active: "Tabungan aktif",
    rent_active: "Sewa aktif",
    new_lead: "Lead baru",
    reported: "Dilaporkan",
    verified: "Terverifikasi",
    pending: "Belum dimulai",
    completed: "Selesai",
    active: "Aktif",
    overdue: "Terlambat",
    incomplete: "Belum lengkap",
    approved: "Disetujui",
    rejected: "Ditolak",
    uncertain: "Perlu rekonsiliasi",
    processing: "Diproses",
    failed: "Gagal",
    succeeded: "Berhasil",
    in_progress: "Dikerjakan",
    queued: "Antrean",
    terminated: "Diakhiri",
  };
  return (
    <span className={`v2-status s-${value}`}>
      {labels[value] || value.replaceAll("_", " ")}
    </span>
  );
}
export function Empty({ text = "Belum ada data." }: { text?: string }) {
  return (
    <div className="v2-empty">
      <FileText size={28} />
      <p>{text}</p>
    </div>
  );
}
export function useAction() {
  const qc = useQueryClient(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  async function run<T>(fn: () => Promise<T>, success?: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await fn();
      if (success) setMessage(success);
      await qc.invalidateQueries({ queryKey: ["v2"] });
      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tindakan gagal.");
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, message, run, setError };
}
export function Feedback({ a }: { a: ReturnType<typeof useAction> }) {
  return (
    <>
      {a.error && (
        <div className="v2-error" role="alert">
          {a.error}
        </div>
      )}
      {a.message && (
        <div className="v2-success" role="status">
          {a.message}
        </div>
      )}
    </>
  );
}
export type Field = {
  key: string;
  label: string;
  type?: string;
  value?: string | number;
  options?: { value: string; label: string }[];
  required?: boolean;
  min?: number;
  max?: number;
  step?: string;
};
export function RecordForm({
  title,
  fields,
  onSave,
  onClose,
}: {
  title: string;
  fields: Field[];
  onSave: (data: any) => Promise<unknown>;
  onClose: () => void;
}) {
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm();
  const [error, setError] = useState("");
  return (
    <div className="v2-modal-backdrop">
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="v2-modal"
      >
        <header>
          <h2>{title}</h2>
          <button aria-label="Tutup" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <form
          onSubmit={handleSubmit(async (data) => {
            try {
              await onSave(data);
              onClose();
            } catch (e) {
              setError(e instanceof Error ? e.message : "Gagal menyimpan");
            }
          })}
        >
          <div className="v2-form-grid">
            {fields.map((f) => (
              <label key={f.key}>
                {f.label}
                {f.options ? (
                  <select {...register(f.key)} defaultValue={f.value}>
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={f.type || "text"}
                    defaultValue={f.value}
                    required={f.required !== false}
                    min={f.min ?? (f.type === "number" ? 0 : undefined)}
                    max={f.max}
                    step={f.step || (f.type === "number" ? "any" : undefined)}
                    {...register(f.key, { valueAsNumber: f.type === "number" })}
                  />
                )}
              </label>
            ))}
          </div>
          {error && <div className="v2-error">{error}</div>}
          <footer>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Batal
            </button>
            <button className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? "Menyimpan…" : "Simpan"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
export function UploadField({
  leadId,
  label,
  onUploaded,
  accept = ".pdf,.png,.jpg,.jpeg,.webp",
}: {
  leadId: string;
  label: string;
  onUploaded: (path: string) => void;
  accept?: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [name, setName] = useState("");
  return (
    <label>
      {label}
      <input
        type="file"
        accept={accept}
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setBusy(true);
          setError("");
          try {
            const result = await upload(file, leadId);
            onUploaded(result.path);
            setName(file.name);
          } catch (e) {
            setError(e instanceof Error ? e.message : "Upload gagal");
          } finally {
            setBusy(false);
          }
        }}
      />
      <small>
        {busy
          ? "Mengunggah…"
          : name
            ? "Tersimpan: " + name
            : "Penyimpanan privat · maksimal 10 MB"}
      </small>
      {error && <span className="v2-error">{error}</span>}
    </label>
  );
}
export function OpenDocument({
  leadId,
  path,
}: {
  leadId: string;
  path: string;
}) {
  const a = useAction();
  return (
    <>
      <button
        className="v2-link"
        disabled={a.busy}
        onClick={() =>
          a.run(async () => {
            const r = await api(
              { action: "document-url", lead_id: leadId, path },
              "POST",
            );
            window.open(r.url, "_blank", "noopener,noreferrer");
          })
        }
      >
        <FileText size={14} />
        Lihat bukti <ArrowUpRight size={12} />
      </button>
      <Feedback a={a} />
    </>
  );
}
