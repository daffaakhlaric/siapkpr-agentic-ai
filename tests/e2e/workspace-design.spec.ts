import {test,expect} from '@playwright/test';
for(const width of [1440,390])test(`all customer workspace surfaces ${width}`,async({page})=>{
 test.setTimeout(120000);await page.setViewportSize({width,height:1000});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 for(const [name,query,heading] of [
 ['bi','tab=bi','Fasilitas Kredit'],['rac','tab=rac','RAC'],['saving','tab=program&section=saving','Save to Own'],['debt','tab=program&section=debt','Debt Recovery'],['milestones','tab=milestones','Milestone program'],['activity','tab=activity',''],['documents','tab=documents',''],['declarations','tab=overview&panel=declarations','Buat Dokumen Nasabah']]){
 await page.goto('/demo/v43?'+query);await expect(page.locator('.ws-customer')).toBeVisible();
 if(heading)await expect(page.getByRole('heading').filter({hasText:heading}).first()).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' page overflow').toBe(true);
 if(name==='bi'){await page.getByRole('button',{name:'Rincian Kreditur Fiktif'}).click();await expect(page.getByText('Nomor fasilitas',{exact:true})).toBeVisible();}
 if(name==='declarations')await expect(page.getByRole('region',{name:'Ringkasan pratinjau dokumen'}).or(page.getByLabel('Ringkasan pratinjau dokumen'))).toBeVisible();
 await page.screenshot({path:`artifacts/workspace-${name}-${width}.png`,fullPage:true});
 }
 expect(errors).toEqual([]);
});
