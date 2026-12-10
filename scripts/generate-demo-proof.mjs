import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {mkdir,writeFile} from 'node:fs/promises';
const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),page=doc.addPage([595,842]);
page.drawText('BUKTI SINTETIS - DEMO SIAPKPR',{x:48,y:750,size:20,font:bold,color:rgb(.03,.48,.5)});
const lines=['BUKAN BUKTI TRANSFER ATAU REKENING KORAN NYATA','Referensi: DEMO-D-001','Tanggal contoh: 11 November 2026','Pengirim: Nasabah Fiktif D','Bank: Bank Demo','Nominal contoh: Rp 500.000','Status: menunggu verifikasi simulasi','Dokumen ini hanya untuk pengujian unggah, akses dokumen,','dan alur verifikasi pada mode demo. Tidak ada dana dipindahkan.'];
lines.forEach((line,i)=>page.drawText(line,{x:48,y:695-i*32,size:i===0?11:12,font:i===0?bold:font}));
await mkdir('public/demo',{recursive:true});await writeFile('public/demo/bukti-sintetis.pdf',await doc.save());
