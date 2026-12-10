import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extractStatementPdf} from '../lib/v4/statement-pdf';
import {parseStatementPages} from '../lib/v4/statement-parser';
import {emptyState} from '../lib/v4/engine';
import {run} from './fixtures/bank-statements';
import {statementRows} from '../lib/v4/bank-statements';

test('V49 original six-month PDF matches independently extracted source rows exactly',async()=>{
 const bytes=await readFile('tests/fixtures/pdf/six-month-statement.pdf');
 const expected=JSON.parse(await readFile('tests/fixtures/pdf/six-month-expected.json','utf8'));
 const result=await extractStatementPdf(new Uint8Array(bytes));
 assert.equal(result.pages.length,6);
 assert.equal(result.original.length,85);
 assert.deepEqual(result.original.map(({page,date,description,amount,direction,balance})=>({page,date,description,amount,direction,balance})),expected);
 assert.deepEqual(result.periods.map(p=>p.count),[14,14,14,15,14,14]);
 assert.deepEqual(result.periods.map(p=>p.month),['2026-05','2026-06','2026-07','2026-08','2026-09','2026-10']);
 assert.ok(result.periods.every(p=>p.reconciled===true&&p.balance_errors===0));
 assert.equal(result.unrecognized.length,0);
});

test('V49 generic table handles Indonesian dates and rejects ambiguous financial rows',()=>{
 const result=parseStatementPages([{page:1,text:'Tanggal Keterangan Debit Kredit Saldo\n1 Mei 2026 GAJI - 1.000.000,00 1.000.000,00\n02/05/2026 BELANJA 50.000 - 950.000\n03/05/2026 AMBIGU 10.000 20.000 960.000\n31/02/2026 TANGGAL SALAH - 10.000 970.000'}]);
 assert.equal(result.transactions.length,2);
 assert.equal(result.transactions[0].date,'2026-05-01');
 assert.equal(result.transactions[1].amount,50000);
 assert.equal(result.unrecognized.length,2);
 assert.equal(result.periods[0].reconciled,null);
});

test('V49 replaces failed extraction without deleting history or verifying documents and prevents duplicates',async()=>{
 const parsed=await extractStatementPdf(new Uint8Array(await readFile('tests/fixtures/pdf/six-month-statement.pdf')));
 let state=run(emptyState(),'financial-document-save',{kind:'statement',owner:'borrower',month:'2026-05',path:'synthetic/six.pdf',name:'Synthetic six months',metadata:{}});
 const document_id=state.financial_documents!.at(-1)!.id;
 state=run(state,'statement-extracted',{...parsed,document_id,parser:'pdf-text-idr-v4.6',original:[],periods:[],unrecognized:[]});
 const previous=state.statement_runs!.at(-1)!.id;
 state=run(state,'statement-extracted',{...parsed,document_id});
 assert.equal(state.statement_runs!.length,2);
 assert.equal(state.statement_runs!.at(-1)!.supersedes,previous);
 assert.equal(statementRows(state,'borrower').length,85);
 assert.equal(state.financial_documents![0].periods!.length,6);
 assert.equal(state.financial_documents![0].status,'uploaded');
 assert.throws(()=>run(state,'statement-extracted',{...parsed,document_id}),/sudah diekstrak/);
});

test('V49 manual transcription retains failed source row and refuses duplicate resolution',async()=>{
 const parsed=await extractStatementPdf(new Uint8Array(await readFile('tests/fixtures/pdf/six-month-statement.pdf'))),first=parsed.original[0];
 let state=run(emptyState(),'financial-document-save',{kind:'statement',owner:'borrower',month:'2026-05',path:'synthetic/manual.pdf',name:'Synthetic manual',metadata:{}});
 state=run(state,'statement-extracted',{...parsed,document_id:state.financial_documents![0].id,original:parsed.original.slice(1),unrecognized:[{page:first.page,line:first.line,text:first.original_text!,reason:'Synthetic parser ambiguity'}]});
 const run_id=state.statement_runs![0].id,command={run_id,page:first.page,line:first.line,value:first,reason:'Transcribed from synthetic source PDF'};
 state=run(state,'statement-resolve-row',command);
 assert.equal(state.statement_runs![0].original.length,84);
 assert.equal(state.statement_runs![0].unrecognized!.length,1);
 assert.equal(statementRows(state,'borrower').length,85);
 assert.equal(state.statement_runs![0].resolved_rows![0].transaction.original_text,first.original_text);
 assert.throws(()=>run(state,'statement-resolve-row',command),/sudah ditranskripsikan/);
 assert.equal(state.financial_documents![0].status,'uploaded');
});
