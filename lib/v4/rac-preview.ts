// Pratinjau skor kategori RAC dari profil (tanpa model terpublikasi): dipakai wizard dan matriks di tab Skor
// saat skor resmi belum dihitung. Bukan skor final; sumber dan model resmi tetap menentukan.
import { ageOn, categoryScore, geolocationKmScore } from "./simple-rac";

export type RacPreview = Record<"age" | "marital" | "education" | "geolocation" | "dual_income" | "dependents" | "digital" | "occupation", number | null>;

export function racPreview(data: { application?: string; borrower: any }, today: string, maritalFallback?: string | null): RacPreview {
  const p = data.borrower || {};
  const age = ageOn(p.birth_date || p.manual_birth_date, today);
  const km = p.address_check?.distances?.home_to_office_km;
  const geo = typeof km === "number" ? geolocationKmScore(km) : typeof p.distance_minutes === "number" ? categoryScore("geolocation", p.distance_minutes) : null;
  const digital = categoryScore("digital", p.paylater_uses != null || p.ewallet_uses != null ? { paylater_uses: p.paylater_uses, ewallet_uses: p.ewallet_uses } : p.digital_footprint);
  return {
    age: age === null ? null : categoryScore("age", age),
    marital: categoryScore("marital", p.marital || maritalFallback),
    education: categoryScore("education", p.education),
    geolocation: geo,
    dual_income: categoryScore("dual_income", data.application),
    dependents: categoryScore("dependents", p.dependent_category),
    digital,
    // Stabilitas pekerjaan: pita bidang usaha (satu-satunya sub-indikator dengan pita di lembar bobot); skor gabungan resmi menunggu rumus BTN.
    occupation: p.business_category ? categoryScore("business", p.business_category) : null,
  };
}
