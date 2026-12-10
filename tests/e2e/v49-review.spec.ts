import {test,expect} from '@playwright/test';
import {emptyState} from '../../lib/v4/engine';
for(const width of [1440,390])test(`V49 document generator and RAC diagnostics render at ${width}`,async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setViewportSize({width,height:900});
 await page.addInitScript(s=>sessionStorage.setItem('siapkpr-v45-synthetic',JSON.stringify(s)),emptyState());
 await page.goto('/demo/v43?tab=overview&panel=declarations');
 const section=page.locator('section').filter({has:page.getByRole('heading',{name:'Buat Dokumen Nasabah',exact:true})}).last();
 await expect(section.getByRole('heading',{name:'Buat Dokumen Nasabah'})).toBeVisible();
 await expect(section.getByRole('button',{name:'Buat Draf PDF',exact:true})).toBeDisabled();
 await section.getByLabel('Jenis Dokumen').selectOption('saving');
 await expect(section.getByLabel('Program aktif')).toBeVisible();
 await expect(section.getByText('Program aktif: lengkapi', {exact:false})).toBeVisible();
 await page.screenshot({path:`artifacts/v49/documents-${width}.png`,fullPage:true});
 await page.goto('/demo/v43?tab=rac');
 await page.getByText('Lihat Data yang Kurang',{exact:true}).click();
 await expect(page.getByText('Data tersimpan belum otomatis terverifikasi.',{exact:false})).toBeVisible();
 await expect(page.getByText('Formula indikator menunggu persetujuan',{exact:false}).first()).toBeVisible();
 await page.screenshot({path:`artifacts/v49/rac-diagnostics-${width}.png`,fullPage:true});
 expect(errors).toEqual([]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
});

