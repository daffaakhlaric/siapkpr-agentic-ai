'use client';
import {useState} from 'react';
import type {FinancialDocument} from '@/lib/v4/financial-documents';
export function DocumentMetadata({document,disabled,save}:{document:FinancialDocument;disabled:boolean;save:(metadata:Record<string,unknown>)=>Promise<void>}){
 const [value,setValue]=useState<Record<string,any>>({...document.metadata});
 const fields=document.kind==='statement'?[['bank','Bank'],['employee','Pemilik rekening'],['opening','Saldo awal','number'],['closing','Saldo akhir','number'],['incoming','Total kredit','number'],['outgoing','Total debit','number']]:document.kind==='salary'?[['employee','Nama karyawan'],['employer','Pemberi kerja'],['net','Gaji bersih','number'],['payment_date','Tanggal pembayaran','date']]:[['employee','Nama pemilik'],['notes','Keterangan']];
 return <details><summary>Lengkapi metadata tanpa mengunggah ulang</summary><p>Periksa nilai terhadap dokumen asli. Menyimpan metadata tidak memverifikasi dokumen.</p><fieldset disabled={disabled}><div className="ws-fields">{fields.map(([key,label,type])=><label key={key}>{label}<input type={type||'text'} min={type==='number'?0:undefined} value={value[key]??''} onChange={e=>setValue({...value,[key]:type==='number'?(e.target.value===''?null:Number(e.target.value)):e.target.value})}/></label>)}</div><button className="btn btn-outline" onClick={()=>void save(value)}>Simpan metadata untuk review</button></fieldset></details>
}
