"use client";
import { useState } from "react";
import { Plus, Check, FileText, CalendarDays } from "lucide-react";
import { api, useRows } from "@/lib/v2/client";
import { rupiah } from "@/lib/utils";
import { savingForecast, rentalCredit } from "@/lib/v2/calculations";
import {
  Field,
  RecordForm,
  UploadField,
  Status,
  Empty,
  useAction,
  Feedback,
  OpenDocument,
} from "./common";
export const fields: Record<string, Field[]> = {
  financial: [
    { key: "income", label: "Pendapatan utama / bulan", type: "number" },
    {
      key: "additional_income",
      label: "Pendapatan tambahan",
      type: "number",
      value: 0,
    },
    { key: "expenses", label: "Biaya rumah tangga", type: "number" },
    { key: "installments", label: "Cicilan berjalan / bulan", type: "number" },
    {
      key: "dependents",
      label: "Jumlah tanggungan",
      type: "number",
      step: "1",
    },
    { key: "employment", label: "Pekerjaan" },
    {
      key: "savings_reported",
      label: "Saldo tabungan dilaporkan",
      type: "number",
      value: 0,
    },
    {
      key: "commitments",
      label: "Komitmen finansial lain / bulan",
      type: "number",
      value: 0,
    },
  ],
  saving: [
    { key: "property", label: "Properti tujuan" },
    { key: "price", label: "Harga properti", type: "number", min: 1 },
    { key: "target", label: "Target DP", type: "number", min: 1 },
    { key: "monthly", label: "Tabungan bulanan", type: "number", min: 1 },
    { key: "start_date", label: "Mulai tabungan", type: "date" },
  ],
  debt: [
    { key: "facility_reference", label: "Referensi fasilitas pada hasil BI" },
    { key: "lender", label: "Institusi pemberi kredit" },
    { key: "balance", label: "Saldo terutang", type: "number" },
    {
      key: "monthly",
      label: "Target pembayaran bulanan",
      type: "number",
      min: 1,
    },
    {
      key: "priority",
      label: "Prioritas",
      options: [
        { value: "high", label: "Tinggi" },
        { value: "medium", label: "Sedang" },
        { value: "low", label: "Rendah" },
      ],
    },
    { key: "due_date", label: "Tenggat pembayaran", type: "date" },
  ],
  rent: [
    { key: "property", label: "Properti sewa" },
    { key: "start_date", label: "Mulai kontrak", type: "date" },
    {
      key: "months",
      label: "Durasi (bulan)",
      type: "number",
      min: 1,
      max: 120,
      step: "1",
    },
    { key: "monthly_rent", label: "Sewa bulanan", type: "number", min: 1 },
    {
      key: "credit_percent",
      label: "Kredit sewa menjadi DP (%)",
      type: "number",
      min: 0,
      max: 100,
      value: 0,
    },
    {
      key: "conversion_price",
      label: "Harga konversi kepemilikan",
      type: "number",
      min: 1,
    },
  ],
  mortgage: [
    { key: "price", label: "Harga properti", type: "number", min: 1 },
    { key: "down_payment", label: "DP", type: "number" },
    {
      key: "annual_rate",
      label: "Asumsi bunga tahunan (%)",
      type: "number",
      min: 0,
      max: 100,
    },
    {
      key: "months",
      label: "Tenor (bulan)",
      type: "number",
      min: 1,
      max: 480,
      step: "1",
    },
    { key: "income", label: "Pendapatan yang diakui / bulan", type: "number" },
    {
      key: "existing_installments",
      label: "Cicilan berjalan / bulan",
      type: "number",
    },
  ],
  task: [
    { key: "title", label: "Judul tugas" },
    { key: "description", label: "Deskripsi" },
    { key: "assignee", label: "Petugas" },
    {
      key: "priority",
      label: "Prioritas",
      options: [
        { value: "medium", label: "Sedang" },
        { value: "high", label: "Tinggi" },
        { value: "low", label: "Rendah" },
      ],
    },
    { key: "due_date", label: "Jatuh tempo", type: "date" },
    {
      key: "recurrence",
      label: "Pengulangan",
      options: [
        { value: "none", label: "Tidak berulang" },
        { value: "monthly", label: "Bulanan" },
      ],
    },
  ],
};
const maps: Record<string, string> = {
  financial: "lead_profiles",
  saving: "saving_plans",
  debt: "debt_recovery_plans",
  rent: "rent_to_own_contracts",
  mortgage: "mortgage_simulations",
  task: "tasks",
};
const labels: Record<string, string> = {
  financial: "Profil finansial",
  saving: "Save to Own",
  debt: "Pemulihan utang",
  rent: "Rent to Own",
  mortgage: "Simulasi KPR",
  task: "Tugas nasabah",
};
export function ProgramPanel({
  kind,
  leadId,
}: {
  kind: keyof typeof maps;
  leadId: string;
}) {
  const a = useAction(),
    q = useRows(maps[kind], leadId),
    [form, setForm] = useState(false),
    [contract, setContract] = useState(""),
    [paymentFor, setPaymentFor] = useState<string | null>(null),
    [evidencePath, setEvidence] = useState(""),
    [taskFor, setTaskFor] = useState<string | null>(null);
  const paymentResource =
    kind === "saving"
      ? "saving_transactions"
      : kind === "debt"
        ? "debt_payments"
        : "rent_payments";
  const payments = useRows(paymentResource, leadId),
    schedules = useRows(
      kind === "saving" ? "saving_milestones" : "rent_payment_schedules",
      leadId,
    );
  const rows = q.data?.rows || [];
  const showPayments = ["saving", "debt", "rent"].includes(kind);
  return (
    <>
      <div className="v2-section-head">
        <div>
          <h2>{labels[kind]}</h2>
          <p>
            {kind === "mortgage"
              ? "Estimasi anuitas internal dengan asumsi bunga tetap. Bukan penawaran bank."
              : kind === "financial"
                ? "Data yang dilaporkan dan bukti verifikasi disimpan terpisah."
                : kind === "rent"
                  ? "Hanya persentase kredit sewa pada kontrak yang dihitung sebagai DP."
                  : "Rencana dan transaksi terhubung ke nasabah ini."}
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setForm(true)}>
          <Plus size={15} />
          {kind === "financial"
            ? "Perbarui profil"
            : "Tambah " + (kind === "task" ? "tugas" : "rencana")}
        </button>
      </div>
      <Feedback a={a} />
      {q.error && <div className="v2-error">{q.error.message}</div>}
      {form && kind === "rent" && !contract && (
        <section className="v2-panel v2-pad">
          <UploadField
            leadId={leadId}
            label="Unggah kontrak sebelum membuat program sewa"
            onUploaded={setContract}
          />
          <button className="v2-link" onClick={() => setForm(false)}>
            Batal
          </button>
        </section>
      )}
      {form && (kind !== "rent" || contract) && (
        <RecordForm
          title={labels[kind]}
          fields={fields[kind].map((f) => ({
            ...f,
            value:
              kind === "financial"
                ? (rows[0]?.data[f.key] ?? f.value)
                : f.value,
          }))}
          onClose={() => setForm(false)}
          onSave={async (data) => {
            await api(
              {
                action: "record",
                lead_id: leadId,
                kind,
                data: {
                  ...data,
                  ...(kind === "rent" ? { contract_path: contract } : {}),
                  ...(kind === "task" ? { requires_evidence: true } : {}),
                },
              },
              "POST",
            );
            await a.run(async () => true, "Data tersimpan.");
          }}
        />
      )}
      {rows.map((r) => {
        const paid =
          payments.data?.rows.filter((p) => p.data.parent_id === r.id) || [];
        const verified = paid
          .filter((p) => p.status === "verified")
          .reduce((s, p) => s + Number(p.data.amount), 0);
        const d = r.data;
        return (
          <section key={r.id} className="v2-panel v2-pad">
            <div className="v2-section-head">
              <h3>{d.property || d.lender || d.title || labels[kind]}</h3>
              <Status value={r.status} />
            </div>
            {kind === "saving" && (
              <>
                <div className="v2-metrics">
                  <div>
                    <span>Tabungan terverifikasi</span>
                    <b>{rupiah(verified)}</b>
                  </div>
                  <div>
                    <span>Target DP</span>
                    <b>{rupiah(d.target)}</b>
                  </div>
                  <div>
                    <span>Target bulanan</span>
                    <b>{rupiah(d.monthly)}</b>
                  </div>
                  <div>
                    <span>Estimasi sisa waktu</span>
                    <b>
                      {savingForecast(d.target, verified, d.monthly).months}{" "}
                      bulan
                    </b>
                  </div>
                </div>
                <div className="v2-progress">
                  <i
                    style={{
                      width: `${savingForecast(d.target, verified, d.monthly).progress}%`,
                    }}
                  />
                </div>
              </>
            )}
            {kind === "rent" && (
              <>
                <div className="v2-metrics">
                  <div>
                    <span>Sewa bulanan</span>
                    <b>{rupiah(d.monthly_rent)}</b>
                  </div>
                  <div>
                    <span>Periode</span>
                    <b>{d.months} bulan</b>
                  </div>
                  <div>
                    <span>Kredit DP dari pembayaran terverifikasi</span>
                    <b>
                      {rupiah(
                        rentalCredit(
                          paid.map((p) => ({
                            amount: p.data.amount,
                            verified: p.status === "verified",
                          })),
                          d.credit_percent,
                        ),
                      )}
                    </b>
                  </div>
                  <div>
                    <span>Ketentuan kredit sewa</span>
                    <b>{d.credit_percent}%</b>
                  </div>
                </div>
                <OpenDocument leadId={leadId} path={d.contract_path} />
                <div className="v2-button-row">
                  <button
                    className="btn btn-outline"
                    disabled={
                      a.busy ||
                      r.status === "active" ||
                      r.status === "terminated"
                    }
                    onClick={() =>
                      a.run(
                        () =>
                          api(
                            {
                              action: "transition",
                              table: "rent_to_own_contracts",
                              lead_id: leadId,
                              id: r.id,
                              status: "active",
                            },
                            "POST",
                          ),
                        "Kontrak diaktifkan oleh staf.",
                      )
                    }
                  >
                    Aktifkan kontrak
                  </button>
                  <button
                    className="btn btn-outline"
                    disabled={a.busy || r.status === "terminated"}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Akhiri kontrak ini? Riwayat pembayaran tetap disimpan.",
                        )
                      )
                        a.run(
                          () =>
                            api(
                              {
                                action: "transition",
                                table: "rent_to_own_contracts",
                                lead_id: leadId,
                                id: r.id,
                                status: "terminated",
                              },
                              "POST",
                            ),
                          "Kontrak diakhiri.",
                        );
                    }}
                  >
                    Akhiri kontrak
                  </button>
                </div>
              </>
            )}
            {kind === "debt" && (
              <div className="v2-metrics">
                <div>
                  <span>Saldo acuan</span>
                  <b>{rupiah(d.balance)}</b>
                </div>
                <div>
                  <span>Pembayaran terverifikasi</span>
                  <b>{rupiah(verified)}</b>
                </div>
                <div>
                  <span>Target bulanan</span>
                  <b>{rupiah(d.monthly)}</b>
                </div>
                <div>
                  <span>Prioritas</span>
                  <b>{d.priority}</b>
                </div>
                <p>
                  Status lunas tetap memerlukan bukti penyelesaian dan
                  konfirmasi laporan kredit.
                </p>
              </div>
            )}
            {kind === "financial" && (
              <div className="v2-data-grid">
                {fields.financial.map((f) => (
                  <div key={f.key}>
                    <span>{f.label}</span>
                    <b>
                      {f.type === "number" && f.key !== "dependents"
                        ? rupiah(d[f.key])
                        : String(d[f.key] ?? "Belum tersedia")}
                    </b>
                  </div>
                ))}
              </div>
            )}
            {kind === "mortgage" && (
              <>
                <div className="v2-metrics">
                  <div>
                    <span>Pinjaman</span>
                    <b>{rupiah(d.principal)}</b>
                  </div>
                  <div>
                    <span>Cicilan / bulan</span>
                    <b>{rupiah(d.installment)}</b>
                  </div>
                  <div>
                    <span>DBR estimasi</span>
                    <b>
                      {d.dbr === null
                        ? "Tidak tersedia"
                        : `${d.dbr.toFixed(1)}%`}
                    </b>
                  </div>
                  <div>
                    <span>Tenor & bunga</span>
                    <b>
                      {d.months} bln · {d.annual_rate}%
                    </b>
                  </div>
                </div>
                <p className="v2-small">{d.assumption}</p>
              </>
            )}
            {kind === "task" && (
              <>
                <p>{d.description}</p>
                <div className="v2-button-row">
                  <span>
                    {d.assignee} · {d.due_date} ·{" "}
                    {d.recurrence === "monthly" ? "Berulang bulanan" : "Sekali"}
                  </span>
                  <button
                    className="btn btn-outline"
                    disabled={a.busy}
                    onClick={() =>
                      a.run(
                        () =>
                          api(
                            {
                              action: "transition",
                              table: "tasks",
                              lead_id: leadId,
                              id: r.id,
                              status: "in_progress",
                            },
                            "POST",
                          ),
                        "Status tugas diperbarui.",
                      )
                    }
                  >
                    Mulai
                  </button>
                  <button
                    className="btn btn-outline"
                    onClick={() => setTaskFor(r.id)}
                  >
                    Unggah & verifikasi
                  </button>
                </div>
                {taskFor === r.id && (
                  <>
                    <UploadField
                      leadId={leadId}
                      label="Bukti penyelesaian"
                      onUploaded={setEvidence}
                    />
                    <button
                      className="btn btn-primary"
                      disabled={!evidencePath || a.busy}
                      onClick={() =>
                        a.run(
                          () =>
                            api(
                              {
                                action: "transition",
                                table: "tasks",
                                lead_id: leadId,
                                id: r.id,
                                status: "completed",
                                evidence_path: evidencePath,
                              },
                              "POST",
                            ),
                          "Tugas terverifikasi.",
                        )
                      }
                    >
                      Verifikasi penyelesaian
                    </button>
                  </>
                )}
              </>
            )}
            {showPayments && (
              <>
                <div className="v2-section-head">
                  <h4>Riwayat pembayaran</h4>
                  <button
                    className="btn btn-outline"
                    disabled={r.status === "terminated"}
                    onClick={() => {
                      setPaymentFor(r.id);
                      setEvidence("");
                    }}
                  >
                    <Plus size={14} />
                    Catat pembayaran
                  </button>
                </div>
                {paid.map((p) => (
                  <div className="v2-record" key={p.id}>
                    <span>
                      {p.data.paid_at} · <b>{rupiah(p.data.amount)}</b>
                    </span>
                    <Status value={p.status} />
                    <OpenDocument leadId={leadId} path={p.data.evidence_path} />
                    {p.status === "reported" && (
                      <button
                        className="v2-link"
                        disabled={a.busy}
                        onClick={() =>
                          a.run(
                            () =>
                              api(
                                {
                                  action: "transition",
                                  table: paymentResource,
                                  lead_id: leadId,
                                  id: p.id,
                                  status: "verified",
                                },
                                "POST",
                              ),
                            "Bukti pembayaran terverifikasi.",
                          )
                        }
                      >
                        Verifikasi staf
                      </button>
                    )}
                  </div>
                ))}
                {!paid.length && (
                  <p className="v2-small">Belum ada pembayaran tercatat.</p>
                )}
                {["saving", "rent"].includes(kind) && (
                  <details className="v2-schedule">
                    <summary>
                      <CalendarDays size={14} />
                      Jadwal kewajiban
                    </summary>
                    {schedules.data?.rows
                      .filter((s) => s.data.parent_id === r.id)
                      .sort((a, b) => a.data.month - b.data.month)
                      .map((s) => (
                        <div className="v2-record" key={s.id}>
                          <span>Bulan {s.data.month}</span>
                          <span>{s.data.due_date}</span>
                          <b>{rupiah(s.data.amount)}</b>
                          <Status value={s.status} />
                        </div>
                      ))}
                  </details>
                )}
              </>
            )}
          </section>
        );
      })}
      {!rows.length && !q.isLoading && (
        <Empty text="Belum ada rencana atau data pada bagian ini." />
      )}
      {paymentFor && !evidencePath && (
        <section className="v2-panel v2-pad">
          <UploadField
            leadId={leadId}
            label="Unggah bukti pembayaran terlebih dahulu"
            onUploaded={setEvidence}
          />
          <button className="v2-link" onClick={() => setPaymentFor(null)}>
            Batal
          </button>
        </section>
      )}
      {paymentFor && evidencePath && (
        <RecordForm
          title="Catat pembayaran"
          fields={[
            { key: "amount", label: "Nominal", type: "number", min: 1 },
            { key: "paid_at", label: "Tanggal pembayaran", type: "date" },
            ...(kind!=='debt'?[{key:'month',label:'Bulan program',type:'number',min:1,max:120,value:1}]:[]),
          ]}
          onClose={() => setPaymentFor(null)}
          onSave={async (data) => {
            await api(
              {
                action: "record",
                lead_id: leadId,
                kind: `${kind}-payment`,
                data: {
                  ...data,
                  parent_id: paymentFor,
                  evidence_path: evidencePath,
                },
              },
              "POST",
            );
            await a.run(
              async () => true,
              "Pembayaran dilaporkan; menunggu verifikasi.",
            );
          }}
        />
      )}
    </>
  );
}
