// Geokode alamat lewat OpenStreetMap Nominatim (gratis). Server saja, melalui proksi API supaya:
// - kebijakan penggunaan dipatuhi: maks 1 permintaan per detik, User-Agent pengenal umum, hasil di-cache;
// - browser tidak memanggil layanan pihak ketiga langsung.
// Atribusi wajib di UI: "© OpenStreetMap contributors".
export type GeoHit = { lat: number; lng: number; label: string; /** jenis tempat menurut peta (house, road, suburb, city, ...); dipakai agen untuk menilai ketelitian */ kind?: string };
const cache = new Map<string, { at: number; hits: GeoHit[] }>();
let last = 0;
let chain: Promise<unknown> = Promise.resolve();
const norm = (q: string) => q.trim().replace(/\s+/g, " ").slice(0, 300);

/** Antre 1 permintaan per detik ke Nominatim. */
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = Math.max(0, last + 1100 - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    return fn();
  });
  chain = run.catch(() => null);
  return run;
}

export async function geocode(query: string, fetcher: typeof fetch = fetch): Promise<GeoHit[]> {
  const q = norm(query);
  if (q.length < 5) return [];
  const hit = cache.get(q.toLowerCase());
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.hits;
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "jsonv2", countrycodes: "id", limit: "5", addressdetails: "0" });
  const res = await throttled(() => fetcher(url, { headers: { "User-Agent": "SiapKPR-geocoder/1.0", "Accept-Language": "id" }, signal: AbortSignal.timeout(10_000) }));
  if (!res.ok) throw new Error("Pencarian peta gagal (" + res.status + "). Coba lagi atau pilih titik langsung di peta.");
  const rows = (await res.json()) as any[];
  const hits = (Array.isArray(rows) ? rows : [])
    .map((r) => ({ lat: Number(r.lat), lng: Number(r.lon), label: String(r.display_name || "").slice(0, 300), ...(r.addresstype || r.type ? { kind: String(r.addresstype || r.type) } : {}) }))
    .filter((h) => Number.isFinite(h.lat) && Number.isFinite(h.lng));
  cache.set(q.toLowerCase(), { at: Date.now(), hits });
  return hits;
}
