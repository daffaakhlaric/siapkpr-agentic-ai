// Pilihan isian wizard Lengkapi Data. SATU sumber untuk wizard (components/v4/simple-onboarding.tsx), obrolan profil, dan alat
// Jennie (lib/v4/companion/wizard-fill.ts). Data murni, aman diimpor dari komponen klien. Mengubah pilihan di sini mengubah semuanya;
// tes tests/wizard-choices.test.ts menjaga skema alat tetap sama dengan pilihan wizard.
export type Choice = [value: string, label: string];

export const WIZARD_CHOICES = {
  marital: [["single", "Belum menikah"], ["widowed", "Janda / Duda"], ["married", "Menikah"]],
  education: [["postgraduate", "S2 / S3"], ["bachelor", "S1"], ["highschool", "SMA / SMK"], ["basic", "SD / SMP"]],
  business_category: [
    ["gov_edu_bluechip", "Pemerintahan, pendidikan, atau perusahaan well-known (bluechip)"],
    ["manufacture_tech", "Manufaktur atau teknologi"],
    ["high_risk", "Start-up, pertambangan, pelaut, atau profil risiko tinggi"],
  ],
  employee_type: [["permanent", "Tetap"], ["contract", "Kontrak"], ["business", "Pemilik usaha"]],
  dependent_category: [["none", "Tidak ada"], ["spouse1", "Pasangan + 1 anak"], ["spouse2", "Pasangan + 2 anak"], ["spouse3", "Pasangan + 3 anak"], ["other", "Komposisi lainnya — perlu konfigurasi"]],
  digital_footprint: [["yes", "Ada"], ["no", "Tidak ada"]],
  application: [["individual", "Sendiri"], ["joint", "Bersama pasangan"]],
} as const satisfies Record<string, readonly Choice[]>;

/** Kunci kategori lama yang masih diterima skema untuk data lama, tetapi tidak pernah ditawarkan atau ditulis agen. */
export const LEGACY_BUSINESS_CHOICES: Choice[] = [["1", "Kategori lama 1 (data lama)"], ["2", "Kategori lama 2 (data lama)"], ["3", "Kategori lama 3 (data lama)"], ["4", "Kategori lama 4 (data lama)"]];

export type ChoiceField = keyof typeof WIZARD_CHOICES;
export const choiceKeys = (field: ChoiceField): string[] => WIZARD_CHOICES[field].map(([v]) => v);

/** Pilihan untuk dropdown wizard: bidang usaha ditambah kategori lama agar data lama tetap tampil. */
export const wizardSelectChoices = (): Record<string, Choice[]> => ({
  ...(Object.fromEntries(Object.entries(WIZARD_CHOICES).map(([k, v]) => [k, v.map(([a, b]) => [a, b] as Choice)])) as Record<string, Choice[]>),
  business_category: [...WIZARD_CHOICES.business_category.map(([a, b]) => [a, b] as Choice), ...LEGACY_BUSINESS_CHOICES],
});

/** Isian "employment" (teks) yang diturunkan dari employee_type, persis seperti wizard. */
export const employmentLabel = (employeeType: string | undefined | null): string =>
  employeeType === "business" ? "Wiraswasta" : employeeType === "permanent" ? "Karyawan Tetap" : employeeType === "contract" ? "Karyawan Kontrak" : "";
