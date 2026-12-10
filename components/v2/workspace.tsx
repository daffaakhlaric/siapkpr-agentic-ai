"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Plus,
  Plug,
  RefreshCw,
  ArrowRight,
  ShieldCheck,
  Download,
  CalendarDays,
  Columns3,
  List,
} from "lucide-react";
import { api, useRows } from "@/lib/v2/client";
import {
  Title,
  Status,
  RecordForm,
  useAction,
  Feedback,
  Empty,
} from "./common";
import { ScoringAdmin } from "./scoring";
import { agents } from "./lead-detail";
import { Overview } from "./overview";
const sectionNames: Record<string, string> = {
  projects: "Proyek",
  bi: "BI Checking",
  saving: "Save to Own",
  rent: "Rent to Own",
  debt: "Pemulihan Utang",
  readiness: "Kesiapan KPR",
  agents: "Agen AI",
  tasks: "Tugas & Otomasi",
  journey: "Perjalanan Nasabah",
  reports: "Laporan",
  integrations: "Integrasi",
  settings: "Pengaturan",
};
export function WorkspacePage({ section }: { section: string }) {
  if (section === "rac") return <ScoringAdmin />;
  if (section === "integrations") return <Integrations />;
  if (section === "projects") return <Projects />;
  if (section === "tasks") return <Tasks />;
  if (section === "settings") return <Settings />;
  if (section === "reports") return <Overview />;
  return <ContextList section={section} />;
}
function Integrations() {
  const a = useAction(),
    q = useQuery({
      queryKey: ["v2", "connection"],
      queryFn: () => api({ resource: "connection" }),
    }),
    [origin, setOrigin] = useState("https://api.beta.skorpintar.com"),
    [token, setToken] = useState(""),
    [profile, setProfile] = useState<any>(null);
  return (
    <>
      <Title
        title="Integrasi"
        description="Hubungkan sumber data kredit melalui connector server yang terkontrol."
      />
      <Feedback a={a} />
      <div className="v2-two-columns">
        <section className="v2-panel v2-pad">
          <div className="v2-section-head">
            <h3>
              <Plug size={19} />
              SkorPintar Open API
            </h3>
            <Status
              value={q.data?.credential_configured ? "active" : "draft"}
            />
          </div>
          <p className="v2-small">
            Token dienkripsi di server dan tidak disimpan di browser. Origin
            harus memakai HTTPS; konfigurasi internal HTTP hanya melalui
            environment server yang eksplisit.
          </p>
          {q.error && <div className="v2-error">{q.error.message}</div>}
          {q.data?.connection?.source === "environment" && (
            <p className="v2-small">
              Token environment aktif untuk organisasi ini. Ubah token melalui
              .env.local pada server, lalu restart aplikasi. Konfigurasi
              environment diprioritaskan.
            </p>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const result = await a.run(
                () => api({ action: "connection", origin, token }, "POST"),
                "Koneksi disimpan dengan token terenkripsi.",
              );
              if (result) setToken("");
            }}
          >
            <label>
              Origin API
              <input
                type="url"
                required
                value={origin}
                placeholder="https://api.beta.skorpintar.com"
                onChange={(e) => setOrigin(e.target.value)}
              />
            </label>
            <label>
              JWT / service token
              <input
                type="password"
                autoComplete="off"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
            <button className="btn btn-primary" disabled={a.busy}>
              Simpan / rotasi token
            </button>
          </form>
          {q.data?.connection && (
            <p className="v2-small">
              Tersimpan: {q.data.connection.origin} · rotasi{" "}
              {new Date(q.data.connection.rotated_at).toLocaleString("id-ID")}
            </p>
          )}
          <button
            className="btn btn-outline"
            disabled={a.busy || !q.data?.credential_configured}
            onClick={async () => {
              const r = await a.run(
                () => api({ action: "connection-test" }, "POST"),
                "Profil dan saldo token berhasil dibaca.",
              );
              if (r) setProfile(r.profile);
            }}
          >
            <RefreshCw size={14} />
            Uji koneksi baca-saja
          </button>
        </section>
        <section className="v2-panel v2-pad">
          <h3>Kontrak integrasi</h3>
          <p>
            Draft → KTP & persetujuan → GLAIR → review OCR → BI Checking → hasil
            → finalisasi.
          </p>
          <div className="v2-notice">
            Konfirmasi OCR belum mendukung payload koreksi pada dokumentasi yang
            diberikan. Struktur normalisasi fasilitas juga menunggu spesifikasi.
            Tidak ada pemeriksaan berbayar saat menguji koneksi.
          </div>
          <h4>Profil & token proyek</h4>
          {profile ? (
            <>
              <p>Company ID: {profile.company_id || "Tidak tersedia"}</p>
              {profile.project_bi_tokens?.map((p: any) => (
                <div className="v2-record" key={p.project_id}>
                  <span>{p.project_id}</span>
                  <b>{p.total_remaining_tokens} token</b>
                </div>
              ))}
            </>
          ) : (
            <Empty text="Jalankan uji baca-saja untuk memeriksa akses proyek." />
          )}
        </section>
      </div>
    </>
  );
}
function Projects() {
  const q = useRows("projects"),
    a = useAction(),
    [form, setForm] = useState(false);
  return (
    <>
      <Title
        title="Proyek"
        description="Pemetaan proyek dan perusahaan mitra SkorPintar."
      >
        <button className="btn btn-primary" onClick={() => setForm(true)}>
          <Plus size={15} />
          Tambahkan proyek
        </button>
      </Title>
      <Feedback a={a} />
      <div className="v2-project-grid">
        {q.data?.rows.map((p) => (
          <section className="v2-panel v2-pad" key={p.id}>
            <h3>{p.name}</h3>
            <p className="v2-small">ID provider {p.external_id}</p>
            <p className="v2-small">Perusahaan {p.company_id}</p>
            <Link className="v2-link" href="/leads/new">
              Tambah lead <ArrowRight size={14} />
            </Link>
          </section>
        ))}
      </div>
      {!q.data?.rows.length && (
        <Empty text="Belum ada proyek. Gunakan ID yang tercantum pada profil koneksi SkorPintar." />
      )}
      {form && (
        <RecordForm
          title="Pemetaan proyek"
          fields={[
            { key: "name", label: "Nama proyek" },
            { key: "external_id", label: "ID proyek SkorPintar" },
            { key: "company_id", label: "ID perusahaan SkorPintar" },
          ]}
          onClose={() => setForm(false)}
          onSave={async (data) => {
            await api({ action: "project", ...data }, "POST");
            await a.run(async () => true, "Proyek ditambahkan.");
          }}
        />
      )}
    </>
  );
}
function Tasks() {
  const q = useRows("tasks"),
    reminders = useRows("reminders"),
    a = useAction(),
    [view, setView] = useState("list"),
    [date, setDate] = useState("");
  const rows = q.data?.rows || [];
  return (
    <>
      <Title
        title="Tugas & Otomasi"
        description="Tugas dibuat dari profil lead atau usulan agen yang telah disetujui."
      >
        <Link className="btn btn-primary" href="/leads">
          Pilih lead untuk tugas
          <ArrowRight size={15} />
        </Link>
      </Title>
      <Feedback a={a} />
      <div className="v2-view-switch">
        {[
          ["list", "Daftar", List],
          ["kanban", "Kanban", Columns3],
          ["calendar", "Kalender", CalendarDays],
        ].map(([v, l, Icon]: any) => (
          <button
            key={v}
            className={view === v ? "selected" : ""}
            onClick={() => setView(v)}
          >
            <Icon size={15} />
            {l}
          </button>
        ))}
      </div>
      {view === "kanban" ? (
        <div className="v2-kanban">
          {["pending", "in_progress", "overdue", "completed"].map((status) => (
            <section key={status}>
              <h3>
                <Status value={status} />
              </h3>
              {rows
                .filter((t) => t.status === status)
                .map((t) => (
                  <Link
                    key={t.id}
                    href={`/leads/${t.lead_id}`}
                    className="v2-panel v2-pad"
                  >
                    <b>{t.data.title}</b>
                    <small>
                      {t.data.due_date} · {t.data.assignee}
                    </small>
                  </Link>
                ))}
            </section>
          ))}
        </div>
      ) : (
        <section className="v2-panel v2-pad">
          {view === "calendar" && (
            <label>
              Pilih tanggal
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          )}
          {rows
            .filter(
              (t) => view !== "calendar" || !date || t.data.due_date === date,
            )
            .map((t) => (
              <Link
                className="v2-record"
                href={`/leads/${t.lead_id}`}
                key={t.id}
              >
                <div>
                  <b>{t.data.title}</b>
                  <small>
                    {t.data.assignee} · {t.data.due_date} · {t.data.recurrence}
                  </small>
                </div>
                <Status value={t.status} />
                <ArrowRight size={14} />
              </Link>
            ))}
          {!rows.length && <Empty text="Belum ada tugas organisasi." />}
        </section>
      )}
      <section className="v2-panel v2-pad">
        <h3>Kotak keluar pengingat</h3>
        <p className="v2-small">
          Cron membuat pengingat deduplikat. Pesan dikirim manual melalui kanal
          yang Anda pilih.
        </p>
        {reminders.data?.rows.map((r) => (
          <div className="v2-record" key={r.id}>
            <p>{r.data.message}</p>
            <Status value={r.status} />
            <button
              className="v2-link"
              onClick={() =>
                a.run(
                  () => navigator.clipboard.writeText(r.data.message),
                  "Pesan disalin.",
                )
              }
            >
              Salin
            </button>
          </div>
        ))}
        {!reminders.data?.rows.length && (
          <Empty text="Belum ada pengingat terjadwal." />
        )}
      </section>
    </>
  );
}
function ContextList({ section }: { section: string }) {
  const q = useRows("leads"),
    a = useAction();
  const titles = sectionNames[section];
  if (!titles) return <Empty text="Halaman tidak ditemukan." />;
  const filtered =
    q.data?.rows.filter((l) =>
      section === "saving"
        ? l.program_status === "saving_active"
        : section === "rent"
          ? l.program_status === "rent_active"
          : section === "debt"
            ? l.journey_status === "credit_improvement"
            : true,
    ) || [];
  return (
    <>
      <Title
        title={titles}
        description="Buka profil nasabah untuk meninjau data dan menjalankan tindakan dalam konteks lead."
      />
      {section === "agents" && (
        <div className="v2-agents">
          {agents.map(([key, label]) => (
            <div className="v2-panel v2-pad" key={key}>
              <h3>{label}</h3>
              <p className="v2-small">
                Analisis dan usulan tugas, dengan persetujuan manusia.
              </p>
            </div>
          ))}
        </div>
      )}
      <section className="v2-panel v2-pad">
        <h3>
          {section === "journey" ? "Tahap perjalanan" : "Nasabah terkait"}
        </h3>
        {filtered.map((l) => (
          <Link className="v2-record" key={l.id} href={`/leads/${l.id}`}>
            <div>
              <b>{l.name}</b>
              <small>{l.assigned_sales || "Sales belum ditugaskan"}</small>
            </div>
            <Status
              value={
                section === "journey"
                  ? l.journey_status
                  : section === "bi"
                    ? l.intake_status
                    : l.program_status
              }
            />
            <ArrowRight size={15} />
          </Link>
        ))}
        {!filtered.length && (
          <Empty text="Belum ada nasabah pada bagian ini. Mulai dari Nasabah & Leads." />
        )}
      </section>
    </>
  );
}
function Settings() {
  const q = useQuery({
    queryKey: ["v2", "workspace"],
    queryFn: () => api({ resource: "workspace" }),
  });
  return (
    <>
      <Title
        title="Pengaturan"
        description="Identitas organisasi, akses akun, dan pengelolaan data."
      />
      <section className="v2-panel v2-pad">
        <h3>{q.data?.organization_name}</h3>
        <div className="v2-data-grid">
          <div>
            <span>Organisasi</span>
            <b>{q.data?.organization_id}</b>
          </div>
          <div>
            <span>Peran akun</span>
            <b>{q.data?.role}</b>
          </div>
          <div>
            <span>Dokumen</span>
            <b>Storage privat · URL 60 detik</b>
          </div>
          <div>
            <span>Snapshot provider</span>
            <b>AES-256-GCM · retensi 365 hari</b>
          </div>
        </div>
        <p className="v2-small">
          Akun dan keanggotaan dikelola administrator melalui Supabase. Rotasi
          kunci enkripsi server dilakukan melalui environment dengan versi kunci
          sebelumnya tetap tersedia selama migrasi data.
        </p>
        <Link className="v2-link" href="/workspace/integrations">
          Kelola koneksi SkorPintar
          <ArrowRight size={14} />
        </Link>
      </section>
    </>
  );
}
