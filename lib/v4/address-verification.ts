// Address verification (V4.10).
//
// STATUS: the real address-verification service has been requested but is NOT activated yet.
// Until it is, this module runs a deterministic DUMMY provider: it never calls an external
// service, never bills, and its coordinates are made up from the address text. Every result is
// labelled `dummy: true` so no screen or report can mistake it for a verified result.
//
// To switch to the real service later: implement `AddressProvider` (async geocode) and call
// `verifyAddresses(input, provider)` from the API route, then store the returned check in the
// same `address_check` field. Scoring code does not change.

export type GeoPoint = { lat: number; lng: number };
export type PlaceKind = "home" | "office" | "project";
export type VerifiedPlace = {
  kind: PlaceKind;
  input: string;
  point: GeoPoint;
  source: "dummy" | "manual" | "provider";
};
export type AddressDistances = {
  /** Current home to office, straight line, km, one decimal. */
  home_to_office_km: number | null;
  /** Wanted project house to office, straight line, km, one decimal. */
  project_to_office_km: number | null;
  /** Current home to wanted project house, straight line, km, one decimal. */
  home_to_project_km: number | null;
};
export type AddressCheck = {
  version: "address-check-v1";
  provider: "dummy" | "live";
  /** True while the real service is not activated. */
  dummy: boolean;
  status: "verified" | "partial" | "unverified";
  places: Partial<Record<PlaceKind, VerifiedPlace>>;
  distances: AddressDistances;
  notes: string[];
};
export type AddressInput = {
  home_address?: string;
  office_address?: string;
  project_address?: string;
  /** Known coordinates (for example picked on a map) win over geocoding. */
  points?: Partial<Record<PlaceKind, GeoPoint>>;
};
export interface AddressProvider {
  name: "dummy" | "live";
  geocode(address: string): Promise<GeoPoint | null>;
}
export type AddressMode = "dummy" | "live";
export type GeoBasis = "home_to_office" | "project_to_office" | "both";

export const addressNotActivated =
  "Layanan address verification belum diaktifkan. Jarak belum dapat dihitung.";
export class AddressVerificationNotActivatedError extends Error {
  constructor() {
    super(addressNotActivated);
    this.name = "AddressVerificationNotActivatedError";
  }
}

/** ADDRESS_VERIFICATION_MODE: "dummy" (default) or "live" (provider not wired yet). */
export function addressMode(raw: string | undefined = process.env.ADDRESS_VERIFICATION_MODE): AddressMode {
  return raw === "live" ? "live" : "dummy";
}
/** GEOLOCATION_BASIS: which distance feeds the geolocation score. Default: current home to office. */
export function geoBasis(raw: string | undefined = process.env.GEOLOCATION_BASIS): GeoBasis {
  return raw === "project_to_office" || raw === "both" ? raw : "home_to_office";
}

const EARTH_KM = 6371.0088;
const rad = (n: number) => (n * Math.PI) / 180;
export const roundKm = (n: number) => Math.round(n * 10) / 10;
/** Straight-line (great-circle) distance in km, one decimal. Road distance is longer. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.lat - a.lat),
    dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return roundKm(2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h))));
}
const validPoint = (p: any): p is GeoPoint =>
  !!p &&
  Number.isFinite(p.lat) &&
  Number.isFinite(p.lng) &&
  Math.abs(p.lat) <= 90 &&
  Math.abs(p.lng) <= 180;

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
function fnv1a(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
/**
 * DUMMY geocoder. The same address always gives the same point, inside a Jabodetabek box.
 * Returns null for text too short to be an address.
 */
export function dummyGeocode(address: string | undefined): GeoPoint | null {
  const text = normalize(address || "");
  if (text.length < 8) return null;
  const u = fnv1a(text, 1) / 0xffffffff,
    v = fnv1a(text, 2) / 0xffffffff;
  return {
    lat: Math.round((-6.55 + u * 0.45) * 1e5) / 1e5,
    lng: Math.round((106.65 + v * 0.5) * 1e5) / 1e5,
  };
}
export const dummyProvider: AddressProvider = {
  name: "dummy",
  geocode: async (address) => dummyGeocode(address),
};

const kinds: [PlaceKind, keyof AddressInput][] = [
  ["home", "home_address"],
  ["office", "office_address"],
  ["project", "project_address"],
];
function assemble(
  provider: "dummy" | "live",
  input: AddressInput,
  found: Partial<Record<PlaceKind, { point: GeoPoint; source: VerifiedPlace["source"] }>>,
): AddressCheck {
  const places: AddressCheck["places"] = {};
  const notes: string[] = [];
  for (const [kind, field] of kinds) {
    const hit = found[kind];
    const text = String(input[field] ?? "").trim();
    if (hit) places[kind] = { kind, input: text, point: hit.point, source: hit.source };
    else if (text) notes.push(`Alamat ${label[kind]} terlalu singkat atau tidak dikenali.`);
  }
  const d = (a?: PlaceKind, b?: PlaceKind) =>
    a && b && places[a] && places[b] ? haversineKm(places[a]!.point, places[b]!.point) : null;
  const distances: AddressDistances = {
    home_to_office_km: d("home", "office"),
    project_to_office_km: d("project", "office"),
    home_to_project_km: d("home", "project"),
  };
  if (!input.project_address && !input.points?.project)
    notes.push("Alamat rumah proyek belum diisi. Jarak proyek ke kantor belum dihitung.");
  if (provider === "dummy")
    notes.push("Layanan address verification belum aktif. Koordinat dan jarak berasal dari layanan dummy.");
  const status: AddressCheck["status"] =
    places.home && places.office ? "verified" : places.home || places.office ? "partial" : "unverified";
  return { version: "address-check-v1", provider, dummy: provider === "dummy", status, places, distances, notes };
}
const label: Record<PlaceKind, string> = { home: "rumah saat ini", office: "kantor", project: "rumah proyek" };

/** Synchronous check used when the service is dummy. In "live" mode nothing is called. */
export function runAddressCheck(
  input: AddressInput,
  opts: { mode?: AddressMode } = {},
): AddressCheck {
  const mode = opts.mode ?? addressMode();
  if (mode === "live")
    return {
      version: "address-check-v1",
      provider: "live",
      dummy: false,
      status: "unverified",
      places: {},
      distances: { home_to_office_km: null, project_to_office_km: null, home_to_project_km: null },
      notes: [addressNotActivated],
    };
  const found: Parameters<typeof assemble>[2] = {};
  for (const [kind, field] of kinds) {
    const manual = input.points?.[kind];
    if (validPoint(manual)) found[kind] = { point: manual, source: "manual" };
    else {
      const point = dummyGeocode(input[field] as string | undefined);
      if (point) found[kind] = { point, source: "dummy" };
    }
  }
  return assemble("dummy", input, found);
}

/** Async entry point for a real provider. The dummy provider is the default. */
export async function verifyAddresses(
  input: AddressInput,
  provider: AddressProvider = dummyProvider,
): Promise<AddressCheck> {
  const found: Parameters<typeof assemble>[2] = {};
  for (const [kind, field] of kinds) {
    const manual = input.points?.[kind];
    if (validPoint(manual)) found[kind] = { point: manual, source: "manual" };
    else if (String(input[field] ?? "").trim()) {
      const point = await provider.geocode(String(input[field]));
      if (point && validPoint(point))
        found[kind] = { point, source: provider.name === "dummy" ? "dummy" : "provider" };
    }
  }
  return assemble(provider.name, input, found);
}
