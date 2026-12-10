// Admin SiapKPR tidak memakai paket/token; yang dipilih adalah tipe nasabah. Di server tetap disimpan sebagai
// check_package supaya isian dan pemeriksaan usaha (KYB) ikut berlaku untuk pengusaha.
export type CustomerType = "pekerja" | "pengusaha";
export const customerTypes: [CustomerType, string][] = [["pekerja", "Pekerja"], ["pengusaha", "Pengusaha"]];
export const packageForType = (t: CustomerType) => (t === "pengusaha" ? ("kyb" as const) : ("standard" as const));
export const typeFromPackage = (p: unknown): CustomerType | null => (p === "kyb" || p === "full" ? "pengusaha" : p === "standard" || p === "ots" ? "pekerja" : null);
export const typeLabel = (p: unknown) => ({ pekerja: "Pekerja", pengusaha: "Pengusaha" })[typeFromPackage(p) as CustomerType] || "Belum dipilih";
