import { test, expect } from "@playwright/test";
import { fixture, review } from "../fixtures/bank-statements";
const seed = async (page: any, state: any, step: number) => {
  await page.addInitScript(
    ({ state, step }: any) => {
      if (!sessionStorage.getItem("e2e-seeded")) {
        sessionStorage.setItem("siapkpr-v45-synthetic", JSON.stringify(state));
        sessionStorage.setItem(
          "siapkpr-onboarding-step:demo-v43",
          String(step),
        );
        sessionStorage.setItem("e2e-seeded", "1");
      }
    },
    { state, step },
  );
  await page.goto("/demo/v43?tab=financial");
};
test("V46 review four indicators, snapshot persistence, correction invalidation and no console errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const state = fixture();
  state.statement_reviews = [
    {
      ...review,
      id: "synthetic-review",
      at: "2026-11-18T05:00:00Z",
      actor: "Synthetic reviewer",
      verified: true,
      run_ids: state.statement_runs!.map((r) => r.id),
      revision_count: 0,
    } as any,
  ];
  await seed(page, state, 2);
  const panel = page.getByRole("region", {
    name: "Empat indikator rekening koran",
  });
  await expect(
    panel.getByRole("heading", { name: "Scoring Rekening Koran · 55% RAC" }),
  ).toBeVisible();
  await expect(panel.getByText("100.00 / 100", { exact: true })).toBeVisible();
  await expect(panel.getByText("56.00 / 100", { exact: true })).toBeVisible();
  await panel
    .getByRole("button", { name: "Tinjau & Simpan Hasil Scoring" })
    .click();
  await expect(panel.getByRole("status")).toContainText("Hasil tersimpan");
  await page.reload();
  await expect(panel.getByText("96.00 / 100", { exact: true })).toBeVisible();
  await panel.getByText("Riwayat snapshot scoring", { exact: true }).click();
  await expect(panel.getByText(/4\/4 indikator/)).toBeVisible();
  await page.screenshot({path:'artifacts/v46/statement-scoring-desktop.png',fullPage:true});
  await panel.getByText(/Tinjau \/ koreksi 42 transaksi/).click();
  await panel
    .locator("summary")
    .filter({ hasText: "2026-05-10 · income" })
    .click();
  await panel
    .getByLabel("Nominal (Rp)", { exact: true })
    .first()
    .fill("11000000");
  await panel
    .getByLabel("Alasan koreksi", { exact: true })
    .first()
    .fill("Synthetic correction from original");
  await panel.getByRole("button", { name: "Simpan koreksi" }).first().click();
  await expect(
    panel.getByText("Belum dapat dihitung", { exact: true }),
  ).toHaveCount(4);
  expect(errors).toEqual([]);
  await page.screenshot({
    path: "artifacts/v46/statement-review-desktop.png",
    fullPage: true,
  });
});
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
])
  test(`V45/V46 responsive forms ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/demo/v43?tab=financial");
    await page.getByRole("button", { name: /4\. Lihat RAC/ }).click();
    await expect(
      page.getByLabel("Harga Properti (Rp)", { exact: true }),
    ).toBeVisible();
    await page
      .getByLabel("Harga Properti (Rp)", { exact: true })
      .fill("400000000");
    await page
      .getByRole("button", { name: "Debt Recovery", exact: true })
      .click();
    await expect(
      page.getByText("Simulasi Debt Recovery", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Save to Own", exact: true })
      .click();
    await expect(
      page.getByLabel("Harga Properti (Rp)", { exact: true }),
    ).toHaveValue("400000000");
    await page.getByRole("combobox", { name: /^Program/ }).selectOption("12");
    await expect(
      page.getByRole("button", { name: "Simpan Simulasi", exact: true }),
    ).toBeEnabled();
    await page.screenshot({
      path: `artifacts/v46/program-${viewport.width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });

import { PDFDocument, StandardFonts } from "pdf-lib";
test("V45 six PDF uploads keep uploaded and verified statuses separate after refresh", async ({
  page,
}) => {
  await page.goto("/demo/v43?tab=financial");
  await page
    .getByRole("button", { name: "3. Upload dokumen", exact: true })
    .click();
  const card = page
    .locator("article")
    .filter({
      has: page.getByRole("heading", { name: "Rekening Koran", exact: true }),
    })
    .first();
  await card.getByRole("button", { name: "Unggah dokumen" }).click();
  const upload = page.locator(".ws-documents").first();
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage().drawText("Synthetic statement - NOT customer data", { font });
  const bytes = Buffer.from(await pdf.save());
  for (const [i, month] of [
    "2026-05",
    "2026-06",
    "2026-07",
    "2026-08",
    "2026-09",
    "2026-10",
  ].entries()) {
    await upload.locator("input[type=month]").fill(month);
    await upload
      .locator("input[type=file]")
      .setInputFiles({
        name: `synthetic-${month}.pdf`,
        mimeType: "application/pdf",
        buffer: bytes,
      });
    await upload
      .getByRole("button", { name: "Unggah & simpan metadata", exact: true })
      .click();
    await expect(upload.locator(".ws-document-card")).toHaveCount(i + 1);
  }
  await expect(
    page.getByText(
      "6 dari 6 bulan rekening koran tersedia · 0 bulan terverifikasi.",
      { exact: true },
    ),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText(
      "6 dari 6 bulan rekening koran tersedia · 0 bulan terverifikasi.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Belum dapat dihitung", { exact: true }),
  ).toHaveCount(4);
  await page.screenshot({
    path: "artifacts/v46/six-month-upload.png",
    fullPage: true,
  });
});
test("V45 six and twelve month simulation saves schedules and persists without duplicate save", async ({
  page,
}) => {
  await page.goto("/demo/v43?tab=financial");
  await page
    .getByRole("button", { name: "4. Lihat RAC & pilih program", exact: true })
    .click();
  const form = page.getByRole("region", { name: "Form Save to Own" });
  await form
    .getByLabel("Harga Properti (Rp)", { exact: true })
    .fill("400000000");
  await form.getByRole("combobox", { name: /^Program/ }).selectOption("6");
  await form
    .getByRole("button", { name: "Simpan Simulasi", exact: true })
    .click();
  await expect(
    form.getByRole("button", { name: "Simulasi tersimpan", exact: true }),
  ).toBeDisabled();
  await form.getByRole("combobox", { name: /^Program/ }).selectOption("12");
  await form
    .getByRole("button", { name: "Simpan Simulasi", exact: true })
    .click();
  await expect(
    form.getByRole("button", { name: "Simulasi tersimpan", exact: true }),
  ).toBeDisabled();
  const programs = await page.evaluate(() =>
    JSON.parse(
      sessionStorage.getItem("siapkpr-v45-synthetic")!,
    ).programs.filter((p: any) => p.kind === "saving"),
  );
  expect(programs.map((p: any) => p.schedule.length)).toEqual([6, 12]);
  for (const p of programs) {
    expect(p.schedule.reduce((n: number, r: any) => n + r.fee, 0)).toBe(
      8000000,
    );
    expect(p.schedule.reduce((n: number, r: any) => n + r.saving, 0)).toBe(
      20000000,
    );
  }
  await page
    .getByRole("button", { name: "5. Simpan program", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Program tersimpan & milestone",
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Program tersimpan & milestone",
      exact: true,
    }),
  ).toBeVisible();
});
