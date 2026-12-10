// V4.4 category previews; these never publish or replace an approved RAC model.
export function ageOn(birth: string | undefined, today: string) {
  if (!birth || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) return null;
  const d = new Date(birth + "T00:00:00Z");
  if (
    !Number.isFinite(d.getTime()) ||
    d.toISOString().slice(0, 10) !== birth ||
    birth > today
  )
    return null;
  return (
    Number(today.slice(0, 4)) -
    Number(birth.slice(0, 4)) -
    (today.slice(5) < birth.slice(5) ? 1 : 0)
  );
}

// Geolocation by distance in km (V4.10). Bands come from the RAC source (Sheet1 row 5):
// <10 km = 100, 11-20 km = 75, 25-40 km = 50, >40 km = 25. The source leaves 10-11 km and
// 20-25 km undefined. PROVISIONAL (keputusan pemilik produk, belum disetujui BTN): the gap bands use the
// more conservative neighbouring band (10-11 km = 75, 20-25 km = 50). Override with km_10_11 / km_20_25.
// TODO: replace with BTN's official values and clear geolocationProvisional.
export const geolocationWeight = 2;
export const geolocationGapDefaults = { km_10_11: 75, km_20_25: 50 } as const;
/** True while the score for this distance comes from a provisional gap value, not an RAC source band. */
export const geolocationProvisional = (km: number) => (km >= 10 && km < 11) || (km >= 20 && km < 25);
export type GeolocationInput = {
  basis: "home_to_office" | "project_to_office" | "both";
  home_office_km?: number | null;
  project_office_km?: number | null;
};
const finiteKm = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
const configuredScore = (config: Record<string, unknown>, name: string) =>
  typeof config[name] === "number" &&
  Number.isFinite(config[name]) &&
  Number(config[name]) >= 0 &&
  Number(config[name]) <= 100
    ? Number(config[name])
    : null;
export function geolocationKmScore(km: number, config: Record<string, unknown> = {}): number | null {
  if (!finiteKm(km)) return null;
  if (km < 10) return 100;
  if (km < 11) return configuredScore(config, "km_10_11") ?? geolocationGapDefaults.km_10_11;
  if (km <= 20) return 75;
  if (km < 25) return configuredScore(config, "km_20_25") ?? geolocationGapDefaults.km_20_25;
  if (km <= 40) return 50;
  return 25;
}
export function geolocationBandLabel(km: number): string {
  return km < 10 ? "kurang dari 10 km" : km < 11 ? "10 sampai 11 km (nilai sementara)" : km <= 20 ? "11 sampai 20 km" : km < 25 ? "20 sampai 25 km (nilai sementara)" : km <= 40 ? "25 sampai 40 km" : "lebih dari 40 km";
}
/** Score for a geolocation input object, following the chosen basis. null = cannot be scored yet. */
export function geolocationInputScore(v: GeolocationInput, config: Record<string, unknown> = {}): number | null {
  const home = finiteKm(v.home_office_km) ? geolocationKmScore(v.home_office_km, config) : null;
  const project = finiteKm(v.project_office_km) ? geolocationKmScore(v.project_office_km, config) : null;
  if (v.basis === "project_to_office") return project;
  if (v.basis === "both") return home === null || project === null ? null : (home + project) / 2;
  return home;
}
/** Score, weight and points for display. points = score x weight / 100 (max = weight). */
export function geolocationDetail(v: GeolocationInput, config: Record<string, unknown> = {}, weight = geolocationWeight) {
  const score = geolocationInputScore(v, config);
  const km = v.basis === "project_to_office" ? v.project_office_km : v.home_office_km;
  return {
    basis: v.basis,
    km: finiteKm(km) ? km : null,
    band: finiteKm(km) ? geolocationBandLabel(km) : null,
    score,
    provisional: finiteKm(km) && geolocationProvisional(km),
    weight,
    points: score === null ? null : Math.round(((score * weight) / 100) * 100) / 100,
    reason:
      score !== null
        ? finiteKm(km) && geolocationProvisional(km)
          ? "Jarak berada di celah pita RAC. Memakai nilai sementara, ganti dengan nilai resmi BTN."
          : "Dihitung dari jarak km sesuai pita RAC."
        : "Jarak belum tersedia.",
  };
}
/** Usia: di bawah 21 = 50, 21 sampai 40 = 100 (usia 21 tidak disebut dokumen, dianggap 100), di atas 40 turun 5 poin per tahun dari 100. */
export function ageScore(age: number): number | null {
  if (!Number.isFinite(age) || age < 0) return null;
  if (age < 21) return 50;
  if (age <= 40) return 100;
  if (age < 46) return 75;
  return 25;
}
export type DigitalActivity = { paylater_uses?: number | null; ewallet_uses?: number | null };
/** Jejak digital dari frekuensi pemakaian. PayLater: lebih dari 2 = 50, lebih dari 5 = 25. OVO/GoPay: lebih dari 5 = 75, lebih dari 10 = 50, lebih dari 20 = 25.
 *  Tanpa pemakaian di atas ambang = 100. Skor akhir = yang terendah dari indikator yang diisi. Periode hitung belum ditentukan dokumen. */
export function digitalActivityScore(v: DigitalActivity): number | null {
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
  const parts: number[] = [];
  if (ok(v.paylater_uses)) parts.push(v.paylater_uses > 5 ? 25 : v.paylater_uses > 2 ? 50 : 100);
  if (ok(v.ewallet_uses)) parts.push(v.ewallet_uses > 20 ? 25 : v.ewallet_uses > 10 ? 50 : v.ewallet_uses > 5 ? 75 : 100);
  return parts.length ? Math.min(...parts) : null;
}
export function categoryScore(
  key: string,
  value: unknown,
  config: Record<string, unknown> = {},
): number | null {
  const configured = (name: string) =>
    typeof config[name] === "number" &&
    Number.isFinite(config[name]) &&
    Number(config[name]) >= 0 &&
    Number(config[name]) <= 100
      ? Number(config[name])
      : null;
  const maps: Record<string, Record<string, number>> = {
    marital: { single: 100, widowed: 75, married: 50 },
    education: { postgraduate: 100, bachelor: 75, highschool: 50, basic: 25 },
    // Aturan indikator (dokumen INDICATOR): pemerintahan/pendidikan/well-known = 100, manufaktur/teknologi = 50,
    // start-up/pertambangan/pelaut/profil risiko tinggi = 25. Kunci "1".."4" adalah data lama dan tetap terbaca.
    business: { gov_edu_bluechip: 100, manufacture_tech: 50, high_risk: 25, "1": 100, "2": 75, "3": 50, "4": 25 },
    employee: { permanent: 100, contract: 50 },
    dual_income: { joint: 100, individual: 75 },
    dependents: { none: 100, spouse1: 75, spouse2: 50, spouse3: 25 },
    digital: { yes: 100, no: 0 },
  };
  if (
    key === "geolocation" &&
    value !== null &&
    typeof value === "object" &&
    "basis" in (value as object)
  )
    return geolocationInputScore(value as GeolocationInput, config);
  if (key === "digital" && value !== null && typeof value === "object") return digitalActivityScore(value as DigitalActivity);
  if (maps[key])
    return (
      maps[key][String(value)] ??
      (key === "dependents" ? configured("dependents_" + String(value)) : null)
    );
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    return null;
  if (key === "age") return ageScore(value);
  if (key === "geolocation")
    return value === 120
      ? configured("distance_120")
      : value < 30
        ? 100
        : value <= 60
          ? 75
          : value < 120
            ? 50
            : 25;
  if (key === "tenure") return value > 5 ? 100 : value >= 3 ? 50 : 25;
  return null;
}
export function employmentYears(start: string | undefined, today: string) {
  if (!start || ageOn(start, today) === null) return null;
  const anniversary = Number(today.slice(0, 4)) - Number(start.slice(0, 4));
  return (
    anniversary +
    (today.slice(5) > start.slice(5)
      ? 0.001
      : today.slice(5) < start.slice(5)
        ? -0.001
        : 0)
  );
}

/** Status perkawinan KTP ("KAWIN", "BELUM KAWIN", "CERAI HIDUP/MATI") ke kunci RAC. Tidak dikenal -> null. */
export function maritalFromKtp(v: unknown): "single" | "married" | "widowed" | null {
  const t = String(v ?? "").toLowerCase();
  return /belum/.test(t) ? "single" : /cerai|janda|duda/.test(t) ? "widowed" : /kawin|menikah/.test(t) ? "married" : null;
}
