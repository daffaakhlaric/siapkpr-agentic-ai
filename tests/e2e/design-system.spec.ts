import {test,expect} from '@playwright/test';
import {emptyState} from '../../lib/v4/engine';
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
        case "provider-leads":
          body = {data:[{lead_id:'provider-1',borrower_name:'Nasabah Sintetis',kolektibilitas:1,kol_terburuk:2,sales_name:'Tim SiapKPR',internal:{id:'synthetic-lead',rac:78,completeness:60}},{lead_id:'provider-2',borrower_name:'Nasabah Kedua',kolektibilitas:5,kol_terburuk:5}],pagination:{total:2}};
          break;
        case "intake-options": body={project_ids:['synthetic-project'],company_id:'synthetic-company'}; break;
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

test('SiapKPR responsive list, filter, detail link and KTP modal',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await mockedWorkspace(page);await page.setViewportSize({width:1440,height:1000});await page.goto('/leads');
 await expect(page.locator('.ds-desktop-leads').getByText('Nasabah Sintetis',{exact:true})).toBeVisible();
 await expect(page.locator('.ds-desktop-leads').getByRole('link',{name:'Lengkapi data'})).toHaveAttribute('href','/leads/synthetic-lead?tab=financial');
 await page.screenshot({path:'artifacts/design-leads-desktop.png',fullPage:true});
 await page.getByRole('button',{name:/KOL 3–5/}).click();
 await expect(page.locator('.ds-desktop-leads').getByText('Nasabah Sintetis',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:/^Semua/}).click();
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('.ds-lead-cards').getByText('Nasabah Sintetis',{exact:true})).toBeVisible();
 await expect(page.locator('.ds-desktop-leads')).toBeHidden();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'artifacts/design-leads-mobile.png',fullPage:true});
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'Tambah lead',exact:true}).click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await expect(page.getByRole('navigation',{name:'Tahapan proses'})).toContainText('Review identitas');
 await page.screenshot({path:'artifacts/design-ktp-wizard.png',fullPage:true});
 expect(errors).toEqual([]);
});
test('SiapKPR detail and financial step layout',async({page})=>{
 await page.setViewportSize({width:1440,height:1000});await page.goto('/demo/v43');
 await page.screenshot({path:'artifacts/design-detail.png',fullPage:true});
 await page.goto('/demo/v43?tab=financial');
 await expect(page.getByRole('navigation',{name:'Tahapan kelengkapan'})).toBeVisible();
 await page.screenshot({path:'artifacts/design-scoring-wizard.png',fullPage:true});
});

