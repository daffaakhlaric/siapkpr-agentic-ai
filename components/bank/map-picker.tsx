"use client";
// Pemilih titik peta dari ubin OpenStreetMap (tanpa pustaka tambahan). Cari alamat lewat proksi server (Nominatim),
// klik peta untuk memindahkan titik. Atribusi OpenStreetMap wajib ditampilkan.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Search, ZoomIn, ZoomOut, Crosshair } from "lucide-react";
import { api } from "@/lib/v2/client";
import { Button, Notice } from "./ui";

export type MapPoint = { lat: number; lng: number; label?: string };
const TILE = 256;
const project = (lat: number, lng: number, z: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  const n = TILE * 2 ** z;
  return { x: ((lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
};
const unproject = (x: number, y: number, z: number) => {
  const n = TILE * 2 ** z;
  const lng = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
};
const JAKARTA = { lat: -6.2, lng: 106.82 };

export function MapPicker({ label, value, onChange, query, autoSearch, height = 280 }: { label: string; value: MapPoint | null | undefined; onChange: (p: MapPoint) => void; query?: string; autoSearch?: boolean; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [z, setZ] = useState(value ? 16 : 11);
  const [center, setCenter] = useState<{ lat: number; lng: number }>(value || JAKARTA);
  const [q, setQ] = useState(query || "");
  const [hits, setHits] = useState<MapPoint[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const autoDone = useRef(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (value) setCenter({ lat: value.lat, lng: value.lng });
  }, [value?.lat, value?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (query !== undefined) setQ(query);
  }, [query]);
  async function search(text = q, pickFirst = false) {
    if (text.trim().length < 5) return setErr("Ketik alamat minimal 5 huruf.");
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ hits: MapPoint[] }>({ resource: "geocode", q: text.trim() });
      setHits(r.hits);
      if (!r.hits.length) setErr("Alamat tidak ditemukan di peta. Persingkat alamat (mis. jalan, kelurahan, kota) atau klik langsung di peta.");
      else {
        setCenter(r.hits[0]);
        setZ(16);
        if (pickFirst) onChange(r.hits[0]);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  // Otomatis: bila alamat sudah diketahui (mis. domisili sama dengan KTP) dan titik belum ada, cari dan pasang titik pertama.
  useEffect(() => {
    if (autoSearch && !value && query && query.trim().length >= 5 && !autoDone.current) {
      autoDone.current = true;
      void search(query, true);
    }
  }, [autoSearch, query, value]); // eslint-disable-line react-hooks/exhaustive-deps

  const c = project(center.lat, center.lng, z);
  const left = c.x - w / 2,
    top = c.y - height / 2;
  const tiles: { x: number; y: number; px: number; py: number }[] = [];
  const max = 2 ** z;
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + w) / TILE); tx++)
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++)
      if (ty >= 0 && ty < max) tiles.push({ x: ((tx % max) + max) % max, y: ty, px: tx * TILE - left, py: ty * TILE - top });
  const marker = value ? project(value.lat, value.lng, z) : null;
  function click(e: React.MouseEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const p = unproject(left + (e.clientX - r.left), top + (e.clientY - r.top), z);
    onChange({ ...p, label: "Dipilih di peta" });
  }
  const pan = (dx: number, dy: number) => setCenter(unproject(c.x + dx, c.y + dy, z));
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <input className="bk-input" aria-label={`Cari ${label} di peta`} placeholder="Cari alamat di peta (jalan, kelurahan, kota)" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search(); } }} />
        <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => void search()}><Search size={14} /> {busy ? "Mencari…" : "Cari"}</Button>
      </div>
      {hits.length > 1 && (
        <ul className="bk-list" aria-label="Hasil pencarian peta">
          {hits.map((h, i) => (
            <li key={i}><button type="button" className="bk-link" style={{ textAlign: "left", fontWeight: 500 }} onClick={() => { onChange(h); setCenter(h); setZ(17); }}>{h.label}</button></li>
          ))}
        </ul>
      )}
      {err && <Notice tone="warn">{err}</Notice>}
      <div ref={box} onClick={click} role="application" aria-label={`Peta ${label}. Klik untuk memilih titik.`} style={{ position: "relative", height, overflow: "hidden", borderRadius: 14, border: "1px solid var(--bk-line-strong)", cursor: "crosshair", background: "#e8eef7" }}>
        {tiles.map((t) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={`${z}-${t.x}-${t.y}-${t.px}`} src={`https://tile.openstreetmap.org/${z}/${t.x}/${t.y}.png`} alt="" draggable={false} style={{ position: "absolute", left: t.px, top: t.py, width: TILE, height: TILE, userSelect: "none", pointerEvents: "none" }} />
        ))}
        {marker && (
          <span aria-hidden="true" style={{ position: "absolute", left: marker.x - left - 11, top: marker.y - top - 30, width: 22, height: 30, pointerEvents: "none" }}>
            <svg viewBox="0 0 24 32" width="22" height="30"><path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 20 12 20s12-11 12-20C24 5.4 18.6 0 12 0z" fill="#e5202e" /><circle cx="12" cy="12" r="5" fill="#fff" /></svg>
          </span>
        )}
        <div style={{ position: "absolute", right: 8, top: 8, display: "grid", gap: 4 }} onClick={(e) => e.stopPropagation()}>
          <button type="button" className="bk-btn secondary sm" aria-label="Perbesar" onClick={() => setZ((v) => Math.min(19, v + 1))}><ZoomIn size={14} /></button>
          <button type="button" className="bk-btn secondary sm" aria-label="Perkecil" onClick={() => setZ((v) => Math.max(3, v - 1))}><ZoomOut size={14} /></button>
          {value && <button type="button" className="bk-btn secondary sm" aria-label="Ke titik terpilih" onClick={() => { setCenter(value); setZ(17); }}><Crosshair size={14} /></button>}
        </div>
        <div style={{ position: "absolute", left: 8, bottom: 8, display: "flex", gap: 4 }} onClick={(e) => e.stopPropagation()}>
          {[["←", -120, 0], ["→", 120, 0], ["↑", 0, -100], ["↓", 0, 100]].map(([t, dx, dy]) => (
            <button key={t as string} type="button" className="bk-btn secondary sm" aria-label={`Geser peta ${t}`} onClick={() => pan(dx as number, dy as number)}>{t}</button>
          ))}
        </div>
        <span style={{ position: "absolute", right: 0, bottom: 0, background: "#ffffffd9", fontSize: 10.5, padding: "2px 6px" }}>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors</span>
      </div>
      <span className="bk-sub">{value ? `Titik: ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}${value.label ? " · " + value.label : ""}` : "Belum ada titik. Cari alamat atau klik peta."}</span>
    </div>
  );
}
