import {emptyState} from '../../lib/v4/engine';
import {test,expect} from '@playwright/test';
test('Credit Application Score does not relabel raw provider score as calculated result',async({page})=>{
 await page.goto('/demo/v43?tab=bi');const card=page.getByRole('region',{name:'Credit Application Score',exact:true});await expect(card).toBeVisible();await expect(card.getByText('Belum dapat dihitung',{exact:true})).toBeVisible();await expect(card.getByText('Bobot per pengajuan',{exact:true})).toHaveCount(3);await expect(card.getByText('Skor asli SkorPintar: 68',{exact:true})).toBeVisible();await card.getByText('Lihat data yang diperlukan (3)',{exact:true}).click();await expect(card.getByText('Jumlah pengajuan: Beragunan: ditolak',{exact:true})).toBeVisible();await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.screenshot({path:'artifacts/credit-application-pending.png',fullPage:true});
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
              score: 0,
              last_bi_result:{responseData:{creditReport:{contractsHistory:{credit:{grantedCredit:Array.from({length:9},(_,i)=>({commonData:{cbcontractCode:String(i),startDate:new Date().toISOString().slice(0,10),providerCodeDesc:'Synthetic creditor'},collaterals:{collateralsSummary:{collateralsCounter:0}}})),notGrantedCredit:[]}}}}},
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

test('CAS reads source history, shows 10/100 simulation and preserves provider zero',async({page})=>{
 await mockedWorkspace(page);await page.goto('/leads/synthetic-lead?tab=bi');const card=page.getByRole('region',{name:'Credit Application Score',exact:true});await expect(card.locator('.ds-credit-score-value strong')).toHaveText('10');await expect(card.getByText('/ 100 · simulasi indikatif',{exact:true})).toBeVisible();await expect(card.getByText('Skor asli SkorPintar: 0',{exact:true})).toBeVisible();await card.getByText('Rincian history yang digunakan (9)',{exact:true}).click();await expect(card.getByText('Synthetic creditor',{exact:true})).toHaveCount(9);await page.screenshot({path:'artifacts/credit-application-calculated.png',fullPage:true});
});
