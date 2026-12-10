import {readFile,writeFile} from 'node:fs/promises';import {extractStatementPdf} from '../lib/v4/statement-pdf';
async function main(){const parsed=await extractStatementPdf(new Uint8Array(await readFile('C:/Users/Daffa Akhlaric/Downloads/SIAPKPR_Dummy_Rekening_Koran_6_Bulan.pdf')));await writeFile('artifacts/v49/extracted-dummy.json',JSON.stringify(parsed,null,2));console.log(JSON.stringify({pages:parsed.pages.length,count:parsed.original.length,failed:parsed.unrecognized.length,periods:parsed.periods},null,2));

}main();
