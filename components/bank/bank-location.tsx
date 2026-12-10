"use client";
// Tab Lokasi: tiga titik peta (rumah, kantor, proyek).
// 1) Validasi lokasi nomor HP di titik rumah dan kantor (layanan verifikasi alamat: pita jarak terdekat A–G).
// 2) Jarak dan perkiraan waktu tempuh rumah/kantor ke proyek (perkiraan dari garis lurus, nilai sementara).
// 3) Skor geolokasi RAC (pita jarak, bobot 2%).
import type { State } from "@/lib/v4/engine";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { geolocationBandLabel, geolocationKmScore, geolocationProvisional, geolocationWeight } from "@/lib/v4/simple-rac";
import { minutesText, ROAD_FACTOR, SPEED_KMH, travelEstimate } from "@/lib/v4/travel-estimate";
import { Badge, Card, Empty, Grid, Notice, Provisional } from "./ui";
import { useVendorChecks, VendorRunButton } from "./bank-verify";
import { distanceBands } from "@/lib/v4/vendor/address";

type Pt = { lat: number; lng: number };
const fmtKm = (n: number | null | undefined) => (typeof n === "number" ? n.toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " km" : "—");
const fmtCoord = (p?: Pt) => (p ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : "—");
const sourceText = (s?: string) => (s === "manual" ? "titik peta" : s === "provider" ? "layanan alamat" : "ditebak dari teks (contoh)");
const haversine = (a?: Pt, b?: Pt) => {
  if (!a || !b) return null;
  const r = (x: number) => (x * Math.PI) / 180, R = 6371;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 10) / 10;
};

function Schematic({ home, office, project, km }: { home?: Pt; office?: Pt; project?: Pt; km: { ho: number | null; hp: number | null; op: number | null } }) {
  const pts = [home, office, project].filter(Boolean) as Pt[];
  if (pts.length < 2) return <Empty title="Butuh minimal dua titik">Pilih titik rumah, kantor, dan proyek di peta pada form pengajuan.</Empty>;
  const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
  const minLat = Math.min(...lats), minLng = Math.min(...lngs);
  const span = Math.max(Math.max(...lats) - minLat, Math.max(...lngs) - minLng, 0.01);
  const xy = (p: Pt) => ({ x: 70 + ((p.lng - minLng) / span) * 360, y: 215 - ((p.lat - minLat) / span) * 170 });
  const H = home && xy(home), O = office && xy(office), P = project && xy(project);
  const line = (a: typeof H, b: typeof H, color: string, k: number | null, dash: string) =>
    a && b && (
      <g>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth="2" strokeDasharray={dash} />
        {k !== null && <text x={(a.x + b.x) / 2 + 6} y={(a.y + b.y) / 2 - 6} fontSize="12" fontWeight="700" fill={color}>{fmtKm(k)}</text>}
      </g>
    );
  const dot = (q: typeof H, color: string, label: string) =>
    q && (
      <g>
        <circle cx={q.x} cy={q.y} r="20" fill={color} opacity=".12" />
        <circle cx={q.x} cy={q.y} r="7" fill={color} />
        <text x={q.x + 12} y={q.y - 10} fontSize="12" fontWeight="600" fill="#0b1f4b">{label}</text>
      </g>
    );
  return (
    <svg viewBox="0 0 500 250" width="100%" role="img" aria-label="Skema posisi rumah, kantor, dan proyek" style={{ background: "#f5f8ff", borderRadius: 14 }}>
      {line(H, O, "#0851ef", km.ho, "6 5")}
      {line(H, P, "#b7791f", km.hp, "2 4")}
      {line(O, P, "#5a6783", km.op, "2 4")}
      {dot(H, "#0f7a55", "Rumah")}
      {dot(O, "#0851ef", "Kantor")}
      {dot(P, "#b7791f", "Proyek")}
      <text x="470" y="30" fontSize="12" fill="#5a6783">U ↑</text>
    </svg>
  );
}

export function LocationTab({ state, leadId, canWrite = false }: { state: State; leadId: string; canWrite?: boolean }) {
  const vq = useVendorChecks(leadId);
  const av: any = vq.data?.services.find((x) => x.key === "address");
  const ran = av && av.status !== "pending" ? (av.summary as any) : null;
  const e = initialEnrichment(state);
  const b: any = e.borrower;
  const c: any = b.address_check;
  if (!c)
    return <Empty title="Titik lokasi belum diisi">Pilih titik rumah (langkah 3), kantor (langkah 4), dan proyek (langkah 7) di peta, lalu simpan.</Empty>;
  // Titik dari hasil cek alamat; bila kosong (cek lama atau mode live), pakai titik peta yang dipilih di form.
  const pt = (k: string): Pt | undefined => c.places?.[k]?.point || b[k + "_point"] || undefined;
  const home = pt("home"), office = pt("office"), project = pt("project");
  const km = { ho: haversine(home, office) ?? c.distances?.home_to_office_km ?? null, hp: haversine(home, project) ?? c.distances?.home_to_project_km ?? null, op: haversine(office, project) ?? c.distances?.project_to_office_km ?? null };

  // 1) Validasi lokasi nomor HP
  const verdictBadge = (v?: string) => (v === "match" ? <Badge tone="green">Cocok</Badge> : v === "review" ? <Badge tone="amber">Perlu telaah</Badge> : v === "mismatch" ? <Badge tone="red">Tidak cocok</Badge> : <Badge tone="grey">Belum ada</Badge>);
  const phoneRow = (k: "home" | "office", label: string) => {
    const r = ran?.[k] as { band?: string; verdict?: string; message?: string } | undefined;
    const p = c.places?.[k];
    return (
      <tr key={k}>
        <td><b>{label}</b><small>{p?.input || (k === "home" ? b.home_address : b.address) || "Alamat belum diisi"}</small></td>
        <td className="bk-mono">{fmtCoord(pt(k))}<small>{p ? sourceText(p.source) : pt(k) ? "titik peta" : "titik belum dipilih"}</small></td>
        <td>{r?.band ? <b>{`Pita ${r.band}`}</b> : "—"}<small>{r?.band ? distanceBands[r.band]?.label + " dari titik" : r?.message || "Belum dijalankan"}</small></td>
        <td>{verdictBadge(r?.band ? r.verdict : undefined)}</td>
      </tr>
    );
  };

  // 2) Jarak dan waktu tempuh
  const routes: [string, number | null][] = [["Rumah ke proyek", km.hp], ["Kantor ke proyek", km.op], ["Rumah ke kantor", km.ho]];

  // 3) Skor geolokasi
  const geoRow = (label: string, k: number | null, used: boolean) => {
    const score = k === null ? null : geolocationKmScore(k);
    return (
      <tr key={label}>
        <td><b>{label}</b><small>{used ? "dasar skor" : "pembanding"}</small></td>
        <td className="num">{fmtKm(k)}</td>
        <td>{k === null ? "—" : geolocationBandLabel(k)} {k !== null && geolocationProvisional(k) && <Provisional title="Celah pita RAC: nilai sementara, ganti dengan nilai resmi BTN." />}</td>
        <td className="num">{score ?? "—"}</td>
        <td className="num">{score === null ? "—" : ((score * geolocationWeight) / 100).toLocaleString("id-ID")}</td>
      </tr>
    );
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {c.dummy && <Notice tone="warn">Sebagian titik masih ditebak dari teks alamat (data contoh). Pilih titik rumah, kantor, dan proyek di peta pada form agar hasil memakai koordinat sebenarnya.</Notice>}

      <Card
        title="Validasi lokasi nomor HP"
        sub="Apakah nomor HP pemohon tercatat berada di atau dekat titik rumah dan kantor. Hasil berupa jarak terdekat antara lokasi nomor HP dan titik."
        action={<span style={{ display: "flex", gap: 8, alignItems: "center" }}>{ran?.sample && <Badge tone="amber">data contoh</Badge>}<Provisional title="Batas sementara: pita A–B (≤ 500 m) cocok, C–E perlu telaah, F–G tidak cocok. Menunggu ketetapan BTN." /></span>}
        flush
      >
        <div className="bk-table-wrap">
          <table className="bk-table bk-check-table">
            <thead><tr><th>Titik</th><th>Koordinat</th><th>Jarak lokasi nomor HP</th><th>Hasil</th></tr></thead>
            <tbody>
              {phoneRow("home", "Rumah · domisili")}
              {phoneRow("office", "Kantor · tempat kerja")}
              <tr>
                <td><b>Domisili sama dengan KTP</b><small>ditandai petugas di form</small></td>
                <td />
                <td>{b.domicile_same_as_ktp ? "Sama" : "Berbeda atau belum ditandai"}</td>
                <td>{b.domicile_same_as_ktp ? <Badge tone="green">Sama</Badge> : <Badge tone="grey">Telaah</Badge>}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div style={{ padding: "4px 20px 16px", display: "grid", gap: 10 }}>
          <div>
            <b style={{ fontSize: 13 }}>Keterangan pita jarak (closestDistance)</b>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
              {([["A", "0 – 250 m"], ["B", "251 – 500 m"], ["C", "501 – 750 m"], ["D", "751 – 1000 m"], ["E", "1001 – 2000 m"], ["F", "2001 – 4000 m"], ["G", "> 4000 m"]] as const).map(([k, v]) => <span key={k} className="bk-sub" style={{ border: "1px solid var(--bk-line)", borderRadius: 8, padding: "4px 10px" }}><b>{k}</b>: {v}</span>)}
            </div>
            <span className="bk-sub">Pita menunjukkan jarak terdekat antara lokasi nomor HP dan titik alamat yang dicek.</span>
          </div>
          <span className="bk-sub">
            Periode pengamatan: dokumen resmi layanan tidak menyebut rentang waktu data lokasi (misalnya 3 atau 6 bulan terakhir) dan tidak punya parameter untuk memilihnya. Sampai rentangnya dikonfirmasi ke penyedia layanan, baca hasil ini sebagai “pernah tercatat di dekat titik”, bukan “hadir dalam 3/6 bulan terakhir”.
          </span>
          {(ran as any)?.fallback_reason && <Notice tone="warn">Layanan lokasi live belum bisa dipakai ({String((ran as any).fallback_reason).slice(0, 120)}). Hasil di atas adalah <b>data contoh</b>.</Notice>}
          {canWrite && <div><VendorRunButton leadId={leadId} kind="address" label="Jalankan validasi lokasi" hasResult={!!av && ["done", "no_record"].includes(av.status)} sample={av?.sample} /></div>}
        </div>
      </Card>

      <Card
        title="Jarak dan waktu tempuh ke proyek"
        sub="Dari titik peta. Jarak jalan dan waktu tempuh adalah perkiraan, bukan hasil rute sebenarnya."
        action={<Provisional title={`Sementara: jarak jalan = garis lurus × ${ROAD_FACTOR.toLocaleString("id-ID")}; motor ${SPEED_KMH.motor} km/jam, mobil ${SPEED_KMH.car} km/jam rata-rata. Menunggu ketetapan BTN atau layanan rute yang disetujui.`} />}
        flush
      >
        <div className="bk-table-wrap">
          <table className="bk-table bk-check-table">
            <thead><tr><th>Rute</th><th className="num">Garis lurus</th><th className="num">Perkiraan jarak jalan</th><th className="num">Motor</th><th className="num">Mobil</th></tr></thead>
            <tbody>
              {routes.map(([label, k]) => {
                const t = travelEstimate(k);
                return (
                  <tr key={label}>
                    <td><b>{label}</b></td>
                    <td className="num">{fmtKm(k)}</td>
                    <td className="num">{t ? "± " + fmtKm(t.roadKm) : "—"}</td>
                    <td className="num">{t ? "± " + minutesText(t.motorMin) : "—"}</td>
                    <td className="num">{t ? "± " + minutesText(t.carMin) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="bk-sub" style={{ padding: "8px 20px 0" }}>
          Sumber titik: {(["home", "office", "project"] as const).map((k) => { const s = c.places?.[k]?.source; return `${({ home: "Rumah", office: "Kantor", project: "Proyek" })[k]} ${s === "dummy" ? "= tebakan dari teks alamat (data contoh, jarak tidak valid)" : s ? "= titik peta" : "= belum ada"}`; }).join(" · ")}. Jarak valid hanya bila ketiganya dipilih di peta.
        </p>
        {!project && <p className="bk-sub" style={{ padding: "0 20px 16px" }}>Titik proyek belum dipilih. Isi di form pengajuan langkah 7 (Properti dan cicilan).</p>}
      </Card>

      <Grid cols={2}>
        <Card title="Posisi rumah, kantor, dan proyek" sub="Skema posisi relatif dari koordinat, bukan peta jalan.">
          <Schematic home={home} office={office} project={project} km={km} />
        </Card>
        <Card title="Skor geolokasi" sub={`Pita jarak RAC, bobot ${geolocationWeight}%. Dasar skor: rumah saat ini ke kantor.`} action={c.dummy ? <Badge tone="amber">data contoh</Badge> : undefined} flush>
          <div className="bk-table-wrap">
            <table className="bk-table bk-check-table">
              <thead><tr><th>Jarak</th><th className="num">Km</th><th>Pita</th><th className="num">Skor</th><th className="num">Poin</th></tr></thead>
              <tbody>
                {geoRow("Rumah ke kantor", km.ho, true)}
                {geoRow("Proyek ke kantor", km.op, false)}
              </tbody>
            </table>
          </div>
          <p className="bk-sub" style={{ padding: "0 20px 16px" }}>Kurang dari 10 km = 100 · 11–20 km = 75 · 25–40 km = 50 · lebih dari 40 km = 25. Celah 10–11 km dan 20–25 km memakai nilai sementara.</p>
        </Card>
      </Grid>
    </div>
  );
}
