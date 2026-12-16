// Bank di balik portal rumah demo. Portal BRI (/portalbri) dan BTN (/portalbtn) memakai alur Jennie yang sama dan satu nomor WhatsApp;
// bank dikenali dari teks pesan portal ("Saya mau ajukan KPR BTN") dan disimpan di status portal prospek.
export type PortalBank = "bri" | "btn";
export const BANKS: Record<PortalBank, { name: string; short: string; caps: string; path: string; source: string; color: [number, number, number]; accent: [number, number, number] }> = {
  bri: { name: "Bank BRI", short: "BRI", caps: "BANK BRI", path: "KPR BRI", source: "Portal rumah BRI: nasabah memulai percakapan", color: [0, 0.32, 0.612], accent: [0.953, 0.439, 0.129] },
  btn: { name: "Bank BTN", short: "BTN", caps: "BANK BTN", path: "KPR BTN", source: "Portal rumah BTN: nasabah memulai percakapan", color: [0.031, 0.318, 0.937], accent: [0.898, 0.125, 0.18] },
};
/** BTN hanya bila pesan menyebutnya; selain itu BRI (perilaku semula). */
export const bankFromText = (text: string | null | undefined): PortalBank => (/\bBTN\b/i.test(text || "") ? "btn" : "bri");
export const bankOf = (st: { bank?: PortalBank } | null | undefined) => BANKS[st?.bank ?? "bri"];
/** Organisasi demo BTN dikenali dari namanya ("Bank BTN Demo"). Organisasi "Bank BTN" yang sudah ada (portal bank) tidak ikut karena memakai kerangka lain. */
export const isBtnDemoOrg = (name: string | null | undefined) => /\bbtn\b/i.test(name || "") && /\bdemo\b/i.test(name || "");
