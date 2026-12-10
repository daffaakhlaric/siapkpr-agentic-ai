import type {StatementTransaction} from './bank-statements';
/** Versi parser. Dinaikkan setiap aturan baca berubah agar rekening koran yang sebelumnya 0 transaksi bisa dibaca ulang. */
export const STATEMENT_PARSER_ID="pdf-columns-idr-v5.4";
export type PdfItem={x:number;y:number;width:number;text:string};
export type StatementPage={page:number;text:string;rows?:{y:number;items:PdfItem[]}[];/** true bila teks hasil OCR (boleh salah baca satu karakter). */ocr?:boolean};
/** Selisih paling banyak satu karakter (ganti, tambah, atau hilang) antara dua deretan angka. */
function nearDigits(a:string,b:string){a=a.replace(/\D/g,'');b=b.replace(/\D/g,'');if(a===b)return true;if(Math.abs(a.length-b.length)>1)return false;let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;if(a.length===b.length)return a.slice(i+1)===b.slice(i+1);return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1)}
/** Perbaikan baris OCR secara langsung (hanya yang pasti): nol yang salah baca terbukti oleh saldo (tepat), dan saldo kosong dihitung dari saldo sebelumnya. */
function chainRepair(P:number|null,d:number,c:number,b:number|null):{debit:number;credit:number;balance:number|null;note:string}{
 let note='';if(P===null)return {debit:d,credit:c,balance:b,note};
 if(d>0&&c>0&&b!==null){if(P-d===b){c=0;note='nol'}else if(P+c===b){d=0;note='nol'}}
 if((d>0)!==(c>0)&&b===null){b=P-d+c;note='saldo'}
 return {debit:d,credit:c,balance:b,note}}
/** Perbaikan OCR dua arah setelah semua baris terbaca: satu angka salah baca diperbaiki hanya bila baris berikutnya membuktikannya. */
function ocrChainPass(tx:StatementTransaction[]){
 const step=(x:StatementTransaction,pb:number)=>pb-(x.direction==='debit'?x.amount:0)+(x.direction==='credit'?x.amount:0);
 for(let i=1;i<tx.length;i++){const a=tx[i-1],t=tx[i],nxt=tx[i+1];if(a.balance==null||t.balance==null)continue;
  const expected=step(t,a.balance);if(expected===t.balance)continue;
  // Saldo baris ini salah baca: baris berikutnya cocok dengan saldo hasil hitung.
  if(nxt&&nxt.balance!=null&&step(nxt,expected)===nxt.balance){t.balance=expected;t.adapter='ocr-chain-repaired';t.parsing_confidence=.7;continue}
  // Nominal baris ini salah baca (selisih satu karakter): saldo baris ini cocok dengan baris berikutnya.
  if(nxt&&nxt.balance!=null&&step(nxt,t.balance)===nxt.balance){const delta=t.balance-a.balance,dir=delta>0?'credit':'debit';if(delta!==0&&dir===t.direction&&nearDigits(String(t.amount),String(Math.abs(delta)))){t.amount=Math.abs(delta);t.adapter='ocr-chain-repaired';t.parsing_confidence=.7}}}}
export type FailedRow={page:number;line:number;text:string;reason:string};
export type PeriodSummary={month:string;opening:number|null;closing:number|null;debit:number;credit:number;reported_debit:number|null;reported_credit:number|null;count:number;reconciled:boolean|null;balance_errors:number};
export const statementAdapters=[{id:'idr-debit-credit-balance',date:/tanggal|\btgl\b|date/i,debit:/^debit|debet|penarikan/i,credit:/^kredit|credit|setoran/i,balance:/^saldo|balance/i}];
const norm=(s:string)=>s.normalize('NFKC').replace(/\u00a0/g,' ').replace(/[\u2010-\u2015\u2212\ufffd]/g,'-').trim();
/** Nominal rupiah: format Indonesia (10.000.000,00), format Inggris (10,000,000.00), atau angka polos. "-" berarti nol. Desimal dibulatkan. */
/** Halaman berformat Inggris (10,000.00): "0.00" dan "250.50" boleh dibaca sebagai desimal. Diatur per halaman oleh parseStatementPages. */
let ENG=false;
export function parseIdr(s:string):number|null{const v=norm(s).replace(/^(?:Rp|IDR)\.?\s*/i,'').replace(/\s/g,'');if(v==='-')return 0;if(v==='')return null;let n:number;
 if(/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(v)||/^\d+,\d{2}$/.test(v))n=Number(v.replace(/\./g,'').replace(',','.'));
 // "12.34" tanpa pemisah ribuan ambigu (12.340 atau 12,34): ditolak, bukan ditebak.
 else if(/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(v))n=Number(v.replace(/,/g,''));
 else if(ENG&&/^\d+\.\d{1,2}$/.test(v))n=Number(v);
 else if(/^\d+$/.test(v))n=Number(v);else return null;
 n=Math.round(n);return Number.isSafeInteger(n)&&n<=1e12?n:null}
const monthNames=['januari','februari','maret','april','mei','juni','juli','agustus','september','oktober','november','desember'];
const monthEn=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function datePrefix(text:string,year?:string){const m=/^(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-](?:\d{4}|\d{2}))?|\d{1,2}[/-][A-Za-z]{3,9}[/-](?:\d{4}|\d{2})|\d{1,2}\s+[A-Za-z]{3,9}(?:\s+\d{4})?)(?:\s|$)/.exec(text);if(!m)return null;let raw=m[1],date=raw;if(!/^\d{4}-/.test(raw)){const p=raw.split(/[ /-]+/);let [d,mo,y]=p;if(y&&y.length===2)y='20'+y;if(/[A-Za-z]/.test(mo)){const lo=mo.toLowerCase().slice(0,3);let index=monthNames.findIndex(n=>n===mo.toLowerCase()||n.slice(0,3)===lo);if(index<0)index=monthEn.indexOf(lo);if(y&&y.length===2)y='20'+y;if(index<0)return null;mo=String(index+1)}y=y||year||'';date=`${y}-${mo.padStart(2,'0')}-${d.padStart(2,'0')}`;}const valid=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;return {length:m[0].length,date:valid?date:null}}
/** Cadangan untuk format bank lain: ambil token nominal di ujung baris. Penanda CR/DB menentukan arah;
 * tanpa penanda, arah dari selisih terhadap saldo sebelumnya (harus pas). Tidak ada tebakan: bila tidak pas, baris tidak dipakai. */
function balanceFallback(body:string,prev:number|null):{description:string;debit:number;credit:number;balance:number|null;mode:string}|null{
 const toks=body.split(/\s+/);const tail:string[]=[];
 while(toks.length>1){const t=toks[toks.length-1];if(t==='-'||/^(CR|DB|D|K|DR|CREDIT|DEBIT)$/i.test(t)||parseIdr(t)!==null&&/\d/.test(t)&&/[.,]/.test(t)){tail.unshift(toks.pop()!)}else break}
 const description=toks.join(' ').trim();if(!description||!tail.length)return null;
 // Penanda eksplisit: "<nominal> CR|DB [saldo]"
 const mk=tail.findIndex(t=>/^(CR|DB|D|K|DR|CREDIT|DEBIT)$/i.test(t));
 if(mk>0){const amt=parseIdr(tail[mk-1]);if(amt&&amt>0){const isCredit=/^(CR|K|CREDIT)$/i.test(tail[mk]);const rest=tail.slice(mk+1).filter(t=>!/^(CR|DB|D|K|DR)$/i.test(t)&&t!=='-');const bal=rest.length?parseIdr(rest[rest.length-1]):null;return {description,debit:isCredit?0:amt,credit:isCredit?amt:0,balance:bal,mode:'marker-direction'}}}
 const nums=tail.filter(t=>t!=='-'&&!/^[A-Za-z]+$/.test(t)).map(parseIdr).filter((n):n is number=>n!==null);
 if(nums.length<2||prev===null)return null;
 const bal=nums[nums.length-1],cand=nums.slice(0,-1).filter(n=>n>0);if(cand.length!==1)return null;const amt=cand[0];
 if(prev+amt===bal)return {description,debit:0,credit:amt,balance:bal,mode:'balance-delta'};
 if(prev-amt===bal)return {description,debit:amt,credit:0,balance:bal,mode:'balance-delta'};
 return null}
export function parseStatementPages(pages:StatementPage[]){try{return parseStatementPagesInner(pages)}finally{ENG=false}}
function parseStatementPagesInner(pages:StatementPage[]){
 let runBal:number|null=null;
 const transactions:StatementTransaction[]=[],unrecognized:FailedRow[]=[],summaries:Record<string,{opening:number|null;closing:number|null;debit:number|null;credit:number|null}>={};
 let headerOrder:string[]=[];
 for(const page of pages){ENG=/\d{1,3}(?:,\d{3})+\.\d{2}\b/.test(page.text);const lines=page.rows?.map(r=>({text:r.items.map(i=>i.text).join(' '),items:r.items}))||page.text.split(/\r?\n/).map(text=>({text,items:[] as PdfItem[]}));let columns:{debit:number;credit:number;balance:number}|undefined;const year=/\b(20\d{2})\b/.exec(page.text)?.[1];let summary:{opening:number|null;closing:number|null;debit:number|null;credit:number|null}|undefined,last:StatementTransaction|undefined;let inTable=false;
 // Ringkasan (saldo awal/akhir, mutasi CR/DB) bisa di awal halaman (sebelum transaksi) atau di akhir dokumen (format BCA): yang kedua milik bulan transaksi terakhir.
 const pageStart=transactions.length;const bca=/KETERANGAN\s+CBG\s+MUTASI\s+SALDO|MUTASI\s+CR\s*:/i.test(page.text);
 const sumTarget=()=>{if(transactions.length>pageStart){const mo=transactions.at(-1)!.date.slice(0,7);return {t:(summaries[mo]??={opening:null,closing:null,debit:null,credit:null}),top:false}}return {t:(summary??={opening:null,closing:null,debit:null,credit:null}),top:true}};
 for(let i=0;i<lines.length;i++){const row=lines[i],text=norm(row.text);if(!text)continue;
 const lone=/^(SALDO AWAL|SALDO AKHIR|OPENING BALANCE|BEGINNING BALANCE|CLOSING BALANCE|ENDING BALANCE)\b[^\d]*([\d.,]+)\s*(?:CR|DB)?\s*$/i.exec(text);if(lone){const v=parseIdr(lone[2]);if(v!==null){const s=sumTarget();if(/AWAL|OPENING|BEGINNING/i.test(lone[1])){s.t.opening=v;if(s.top)runBal=v}else s.t.closing=v;}continue}
 // Format BCA: "01/10 SALDO AWAL 266,602,116.81" (berawalan tanggal) dan "MUTASI CR : 428,809,594.80 13" / "MUTASI DB : ... 344".
 const dOpen=/^\d{1,2}[/-]\d{1,2}\s+SALDO AWAL\s+([\d.,]+)\s*$/i.exec(text);if(dOpen){const v=parseIdr(dOpen[1]);if(v!==null){const s=sumTarget();s.t.opening=v;if(s.top)runBal=v;continue}}
 const mut=/^MUTASI\s+(CR|DB)\s*:\s*([\d.,]+)(?:\s+\d+)?\s*$/i.exec(text);if(mut){const v=parseIdr(mut[2]);if(v!==null){const s=sumTarget();if(/CR/i.test(mut[1]))s.t.credit=v;else s.t.debit=v;continue}}
 if(/SALDO AWAL.*TOTAL (?:DEBIT|DEBET).*TOTAL KREDIT.*SALDO AKHIR/i.test(text)){const vals=lines[i+1]?.text.match(/Rp\.?\s*[\d.,]+/gi)?.map(parseIdr);if(vals?.length===4)summary={opening:vals[0],debit:vals[1],credit:vals[2],closing:vals[3]};continue}
 // Ringkasan bulan tanpa judul yang bisa dipercaya (mis. hasil OCR): empat nominal yang cocok secara hitungan (awal - debit + kredit = akhir).
 if(transactions.length&&!datePrefix(text,year)){const mv=(text.match(/\d{1,3}(?:[.,]\d{3})*[.,]\d{2}\b/g)||[]).map(parseIdr);if(mv.length===4&&mv.every(v=>v!==null)){let [a,b,c,d]=mv as number[];const mo=transactions.at(-1)!.date.slice(0,7);const ok=(e:number,x:number)=>e===x||(!!page.ocr&&nearDigits(String(e),String(x)));const A=ok(a-b+c,d),B=!A&&ok(a+b-c,d);if((A||B)&&!summaries[mo]){if(A)d=a-b+c;else d=a+b-c;summaries[mo]=A?{opening:a,debit:b,credit:c,closing:d}:{opening:a,credit:b,debit:c,closing:d};continue}}}
 // Hasil OCR: saldo awal pada ringkasan rusak (hanya tiga nominal). Saldo awal = saldo akhir bulan sebelumnya, dan hitungan harus cocok.
 if(page.ocr&&transactions.length&&!datePrefix(text,year)){const mv3=(text.match(/\d{1,3}(?:[.,]\d{3})*[.,]\d{2}\b/g)||[]).map(parseIdr);const prevClose=Object.values(summaries).at(-1)?.closing??null;const mo3=transactions.at(-1)!.date.slice(0,7);if(mv3.length===3&&mv3.every(v=>v!==null)&&prevClose!==null&&!summaries[mo3]){const [b3,c3,d3]=mv3 as number[];if(prevClose-b3+c3===d3){summaries[mo3]={opening:prevClose,debit:b3,credit:c3,closing:d3};continue}if(prevClose+b3-c3===d3){summaries[mo3]={opening:prevClose,credit:b3,debit:c3,closing:d3};continue}}}
 const adapter=statementAdapters.find(a=>a.date.test(text)&&text.split(/\s+/).some(v=>a.debit.test(v))&&text.split(/\s+/).some(v=>a.credit.test(v))&&text.split(/\s+/).some(v=>a.balance.test(v)));
 if(adapter){
  const find=(re:RegExp)=>row.items.find(x=>re.test(norm(x.text)))?.x;
  const d=find(/^(debit|debet|penarikan)/i),c=find(/^(kredit|credit|setoran)/i),b=find(/^(saldo|balance)/i);if(d!==undefined&&c!==undefined&&b!==undefined)columns={debit:d-8,credit:c-8,balance:b-8};
  headerOrder=[...text.matchAll(/\b(DEBIT|DEBET|KREDIT|CREDIT|SALDO|BALANCE)\b/gi)].map(m=>/DEBIT|DEBET/i.test(m[1])?'debit':/KREDIT|CREDIT/i.test(m[1])?'credit':'balance');inTable=true;last=undefined;continue;
 }
 const prefix=datePrefix(text,year);
 if(prefix){if(!prefix.date){unrecognized.push({page:page.page,line:i+1,text:row.text,reason:'Tanggal tidak valid atau tahun tidak tersedia'});last=undefined;continue}
 let description='',debit:number|null=null,credit:number|null=null,balance:number|null=null,mode='';
 if(columns&&row.items.length){const col=columns;const cells={debit:[] as string[],credit:[] as string[],balance:[] as string[]};const desc: string[]=[];for(const token of row.items){if(token.x>=col.balance)cells.balance.push(token.text);else if(token.x>=col.credit)cells.credit.push(token.text);else if(token.x>=col.debit)cells.debit.push(token.text);else desc.push(token.text)}description=norm(desc.join(' ')).slice(prefix.length).trim();debit=parseIdr(cells.debit.join(''));credit=parseIdr(cells.credit.join(''));balance=parseIdr(cells.balance.join(''));mode='column-positions';}
 if(debit===null||credit===null||!mode){const body=text.slice(prefix.length).trim();const direct=/^(.+?)\s+([\d.,]+)\s+(CR|DB|CREDIT|DEBIT|KREDIT)$/i.exec(body);if(direct){const amount=parseIdr(direct[2]);description=direct[1];debit=/DB|DEBIT/i.test(direct[3])?amount:0;credit=/CR|CREDIT|KREDIT/i.test(direct[3])?amount:0;mode='explicit-direction'}else{const table=/^(.+?)\s+([\d.,]+|-)\s+([\d.,]+|-)\s+([\d.,]+)\s*$/.exec(body);if(table&&headerOrder.length===3){description=table[1];const v=Object.fromEntries(headerOrder.map((k,j)=>[k,parseIdr(table[j+2])]));debit=v.debit;credit=v.credit;balance=v.balance;mode='generic-header-columns'}}}
 if(page.ocr&&debit!=null&&credit!=null&&mode==='generic-header-columns'){const r=chainRepair(runBal,debit,credit,balance);if(r.note){debit=r.debit;credit=r.credit;balance=r.balance;mode='ocr-chain-repaired'}}
 if(debit==null||credit==null||!description||!((debit>0&&credit===0)||(credit>0&&debit===0))){const fb=balanceFallback(text.slice(prefix.length).trim(),runBal);if(fb){description=fb.description;debit=fb.debit;credit=fb.credit;balance=fb.balance;mode=fb.mode}}
 // Format BCA: debit selalu bertanda DB; nominal tanpa tanda adalah kredit. Total bulan (MUTASI CR/DB) dan saldo harian memeriksa hasilnya.
 if(bca&&(debit==null||credit==null||!description||!((debit>0&&credit===0)||(credit>0&&debit===0)))){const m=/^(.+?)\s+(\d{1,3}(?:,\d{3})*\.\d{2})(?:\s+(\d{1,3}(?:,\d{3})*\.\d{2}))?\s*$/.exec(text.slice(prefix.length).trim());if(m){const amt=parseIdr(m[2]);if(amt&&amt>0){description=m[1];credit=amt;debit=0;balance=m[3]?parseIdr(m[3]):null;mode='bca-credit-no-marker'}}}
 if(debit==null||credit==null||!description||!((debit>0&&credit===0)||(credit>0&&debit===0))){unrecognized.push({page:page.page,line:i+1,text:row.text,reason:'Kolom nominal/arah transaksi ambigu; tinjau sumber'});last=undefined;continue}
 const t:StatementTransaction={id:`p${page.page}-l${i+1}`,date:prefix.date,description:description.slice(0,2000),amount:credit>0?credit:debit,direction:credit>0?'credit':'debit',reference:'',excluded:false,category:'unknown',due_date:null,evidence:'',minimum_only:null,page:page.page,line:i+1,original_text:row.text,parsing_confidence:mode==='column-positions'?.98:mode==='ocr-chain-repaired'?.7:.85,balance,adapter:mode};transactions.push(t);last=t;if(balance!=null)runBal=balance;const month=t.date.slice(0,7);if(summary&&!summaries[month])summaries[month]=summary;continue;
 }
 // Format BCA: baris lanjutan (nama pihak lawan, tujuan) menempel pada transaksi sebelumnya di halaman yang sama; dipakai untuk menebak kategori.
 if(bca&&last&&text.length<80&&last.description.length<400&&!/^(TANGGAL\s*:|HALAMAN|REKENING|PERIODE|MATA UANG|CATATAN|CBG|SALDO|MUTASI|BERSAMBUNG|MYBCA|NO\.|\d{1,8}$)/i.test(text)){last.description=(last.description+' '+text).slice(0,2000);continue}
 if(inTable&&last&&columns&&row.items.length&&row.items.every(t=>t.x>70&&t.x<columns!.debit)&&!/SIMULASI|DOKUMEN|Catatan|Halaman|TEST DATA/i.test(text)){last.description=(last.description+' '+text).slice(0,2000);last.original_text+='\n'+row.text;continue}
 if(inTable&&/^\d{1,2}[/-]/.test(text))unrecognized.push({page:page.page,line:i+1,text:row.text,reason:'Baris tanggal tidak dikenali'});
 }
 }
 if(pages.some(p=>p.ocr))ocrChainPass(transactions);
 // Saldo awal bulan yang tidak tercetak: turunkan dari saldo baris pertama (saldo - mutasi), hanya bila baris itu punya saldo.
 for(const mo of new Set(transactions.map(t=>t.date.slice(0,7)))){if(summaries[mo]?.opening==null){const r0=transactions.find(t=>t.date.startsWith(mo));if(r0&&r0.balance!=null){const o=r0.balance-(r0.direction==='credit'?r0.amount:-r0.amount);if(o>=0)summaries[mo]={...(summaries[mo]??{closing:null,debit:null,credit:null}),opening:o}}}}
 const periods:PeriodSummary[]=[...new Set(transactions.map(t=>t.date.slice(0,7)))].sort().map(month=>{const rows=transactions.filter(t=>t.date.startsWith(month)),source=summaries[month];const debit=rows.filter(t=>t.direction==='debit').reduce((n,t)=>n+t.amount,0),credit=rows.filter(t=>t.direction==='credit').reduce((n,t)=>n+t.amount,0);const tol=Math.ceil(rows.length/100)+1;let balance=source?.opening??null,errors=0;for(const t of rows){if(balance!==null){balance+=t.direction==='credit'?t.amount:-t.amount;if(t.balance!=null&&Math.abs(balance-t.balance)>tol)errors++;}if(t.balance!=null)balance=t.balance}
 const known=source?.opening!=null&&source?.closing!=null;const reconciled=known?Math.abs(source!.opening!+credit-debit-source!.closing!)<=tol&&errors===0&&(source?.debit==null||Math.abs(source.debit-debit)<=tol)&&(source?.credit==null||Math.abs(source.credit-credit)<=tol):null;
 return {month,opening:source?.opening??null,closing:source?.closing??rows.at(-1)?.balance??null,debit,credit,reported_debit:source?.debit??null,reported_credit:source?.credit??null,count:rows.length,reconciled,balance_errors:errors};});
 return {transactions,unrecognized,periods,warning:transactions.length?`${transactions.length} transaksi pada ${periods.length} periode. ${unrecognized.length} baris perlu ditinjau. Klasifikasi dan verifikasi tetap wajib.`:'Tidak ada tabel transaksi yang dikenali. Tinjau baris sumber; nilai tidak diperkirakan.'};
}
