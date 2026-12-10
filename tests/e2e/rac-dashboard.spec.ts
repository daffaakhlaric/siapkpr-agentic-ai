import { test, expect } from "@playwright/test";
import { emptyState } from "../../lib/v4/engine";
import { fixture, run, review } from "../fixtures/bank-statements";
import { racWeights } from "../../lib/v4/rac";
async function seed(page: any, state: any) {
  await page.addInitScript((s: any) => {
    if (!sessionStorage.getItem("v47-seeded")) {
      sessionStorage.setItem("siapkpr-v45-synthetic", JSON.stringify(s));
      sessionStorage.setItem("v47-seeded", "1");
    }
  }, state);
  await page.goto("/demo/v43?tab=rac");
  await expect(
    page.getByRole("region", { name: "Dashboard RAC nasabah" }),
  ).toBeVisible();
}
for (const width of [1440, 768, 390])
  test(`V47 partial SLIK-only lead, details, fourteen weights and responsive ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await seed(page, emptyState());
    const panel = page.getByRole("region", { name: "Dashboard RAC nasabah" });
    await expect(
      panel.getByText("Scoring belum tersedia", { exact: true }),
    ).toBeVisible();
    await expect(panel.getByText("68", { exact: true })).toBeVisible();
    await panel
      .getByRole("button", { name: "Lihat Semua 14 Indikator", exact: true })
      .click();
    await expect(panel.locator("tbody tr")).toHaveCount(14);
    await panel
      .getByRole("button", { name: "Detail Usia", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText("36 tahun");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await page.screenshot({
      path: `artifacts/v47/partial-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
test("V47 six verified months, recalculate, inspect history after refresh and card drawer", async ({
  page,
}) => {
  const s = run(fixture(), "statement-score", review);
  await seed(page, s);
  const panel = page.getByRole("region", { name: "Dashboard RAC nasabah" });
  await expect(
    panel.locator(".rac-bank-card").filter({ hasText: "Pola Menabung" }),
  ).toContainText("56");
  await panel
    .locator(".rac-bank-card")
    .filter({ hasText: "Pola Menabung" })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Rasio tabungan bulanan",
  );
  await page.getByRole("button", { name: "Tutup detail indikator" }).click();
  await panel
    .getByRole("button", { name: "Hitung Ulang", exact: true })
    .click();
  await expect(panel.getByRole("status")).toContainText(
    "Snapshot baru tersimpan",
  );
  await panel
    .getByRole("button", { name: "Riwayat Perhitungan", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Lihat snapshot 2", exact: true }),
  ).toBeVisible();
  await page.reload();
  await panel
    .getByRole("button", { name: "Riwayat Perhitungan", exact: true })
    .click();
  await panel
    .getByRole("button", { name: "Lihat snapshot 1", exact: true })
    .click();
  await expect(panel.getByText(/Melihat snapshot historis/)).toBeVisible();
  await page.screenshot({
    path: "artifacts/v47/verified-desktop.png",
    fullPage: true,
  });
});
test("V47 final historical score remains visible and never becomes bank approval", async ({
  page,
}) => {
  const s = emptyState();
  s.scores = [
    {
      version: "synthetic-display-only",
      score: 70,
      data_coverage: 100,
      calculated_at: "2026-11-18T05:00:00Z",
      reviewer: "Penguji sintetis",
      inputs: {},
      details: racWeights.map(([key, , weight]) => ({
        key,
        weight,
        score: 70,
        contribution: (70 * weight) / 100,
        version: "synthetic-display-only",
        source: "Fixture sintetis",
      })),
    },
  ];
  await seed(page, s);
  await expect(
    page.getByRole("img", { name: "Skor RAC 70 dari 100" }),
  ).toBeVisible();
  await expect(
    page.getByText("Penilaian internal tersedia", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/v47/complete-synthetic.png",
    fullPage: true,
  });
});
test("V47 failed calculation preserves previous dashboard and offers retry", async ({
  page,
}) => {
  const s = emptyState();
  (s as any).events = null;
  await seed(page, s);
  await page
    .getByRole("region", { name: "Dashboard RAC nasabah" })
    .getByRole("button", { name: "Hitung Ulang", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Dashboard RAC nasabah" })
      .getByRole("alert"),
  ).toContainText("Perhitungan gagal");
  await expect(
    page.getByRole("button", { name: "Hitung Ulang", exact: true }).first(),
  ).toBeEnabled();
});
import * as nextEnv from "@next/env";
nextEnv.loadEnvConfig(process.cwd());
async function mockedWorkspace(page: any, role = "organization_admin") {
  const ref = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(
      ".",
    )[0],
    expires = Math.floor(Date.now() / 1000) + 3600;
  const encode = (v: any) =>
    Buffer.from(JSON.stringify(v)).toString("base64url");
  const session = {
    access_token:
      encode({ alg: "HS256", typ: "JWT" }) +
      "." +
      encode({
        exp: expires,
        sub: "00000000-0000-4000-8000-000000000001",
        role: "authenticated",
      }) +
      ".synthetic-test-signature",
    refresh_token: "synthetic-only",
    expires_at: expires,
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id: "00000000-0000-4000-8000-000000000001",
      email: "synthetic@example.invalid",
      aud: "authenticated",
    },
  };
  await page
    .context()
    .addCookies([
      {
        name: `sb-${ref}-auth-token`,
        value: "base64-" + encode(session),
        domain: "127.0.0.1",
        path: "/",
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ]);
  await page.route("**/api/**", async (route: any) => {
    const request = route.request(),
      url = new URL(request.url());
    let body: any = {};
    let status = 200;
    if (url.pathname === "/api/v4") {
      if (request.method() === "POST") {
        status = 503;
        body = { error: "Synthetic unavailable service" };
      } else
        body = {
          state: emptyState(),
          role,
          external: {
            value: {
              score: 68,
              borrower_name: "Nasabah Sintetis",
              visible_summary: { kolektabilitas: 1, historical_worst_kol: 2 },
            },
          },
        };
    } else
      switch (url.searchParams.get("resource")) {
        case "workspace":
          body = { role, organization_name: "Organisasi Sintetis" };
          break;
        case "leads":
          body = {
            rows: [
              {
                id: "synthetic-lead",
                name: "Nasabah Sintetis",
                external_id: "synthetic-provider",
              },
            ],
          };
          break;
        case "provider-mapping":
          body = { id: null };
          break;
        case "provider-lead-detail":
          body = {
            lead: { borrower_name: "Nasabah Sintetis", score: 68 },
            credits: { credits: [], visible_summary: {} },
            dbr: {},
          };
          break;
        default:
          body = { rows: [] };
      }
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
}
test("V47 actual lead workspace handles HTTP 503 without losing display; missing DOB and source-only score", async ({
  page,
}) => {
  await mockedWorkspace(page);
  await page.goto("/leads/synthetic-lead?tab=rac");
  const panel = page.getByRole("region", { name: "Dashboard RAC nasabah" });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Detail Usia", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Tanggal lahir belum tersedia",
  );
  await page.keyboard.press("Escape");
  await panel
    .getByRole("button", { name: "Hitung Ulang", exact: true })
    .click();
  await expect(panel.getByRole("alert")).toContainText("Perhitungan gagal");
  await expect(panel.getByText("68", { exact: true })).toBeVisible();
});
test("V47 unmapped provider lead has RAC deep link; auditor cannot recalculate", async ({
  page,
}) => {
  await mockedWorkspace(page, "auditor");
  await page.goto("/leads/provider/synthetic-provider?tab=rac");
  const panel = page.getByRole("region", { name: "Dashboard RAC nasabah" });
  await expect(panel).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Hitung Ulang", exact: true }),
  ).toBeDisabled();
  await expect(
    panel.getByText("Scoring belum tersedia", { exact: true }),
  ).toBeVisible();
});
test("V47 anonymous API request is denied by real backend", async ({
  request,
}) => {
  const response = await request.get("/api/v4?lead_id=synthetic-lead");
  expect(response.status()).toBe(401);
});

test("V47 four verified statement months remain incomplete and do not invent a total score", async ({
  page,
}) => {
  const s = fixture();
  s.financial_documents = s.financial_documents!.slice(0, 4);
  await seed(page, s);
  const panel = page.getByRole("region", { name: "Dashboard RAC nasabah" });
  await expect(
    panel.getByText("4 / 6 bulan terverifikasi", { exact: true }),
  ).toBeVisible();
  await expect(
    panel.locator(".rac-bank-card").filter({ hasText: "Belum tersedia" }),
  ).toHaveCount(4);
  await expect(
    panel.getByRole("img", { name: "Skor belum dapat dihitung" }),
  ).toBeVisible();
});
