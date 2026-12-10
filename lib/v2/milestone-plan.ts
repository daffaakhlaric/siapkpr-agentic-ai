import {z} from 'zod';
export const milestoneInput = z.object({
 income:z.number().nonnegative(),expenses:z.number().nonnegative(),installments:z.number().nonnegative(),reserve:z.number().nonnegative(),
 target_dp:z.number().nonnegative(),initial_savings:z.number().nonnegative(),monthly_dp:z.number().nonnegative(),months:z.number().int().min(1).max(120),
 debts:z.array(z.object({reference:z.string().min(1),lender:z.string().min(1),balance:z.number().nonnegative()})).max(100)
}).superRefine((v,c)=>{if(new Set(v.debts.map(d=>d.reference)).size!==v.debts.length)c.addIssue({code:'custom',message:'Fasilitas tidak boleh dipilih dua kali.'})});
export function planMilestones(raw:unknown){
 const v=milestoneInput.parse(raw),cash=v.income-v.expenses-v.installments-v.reserve;
 let savings=v.initial_savings;const balances=v.debts.map(d=>({...d}));
 const months=Array.from({length:v.months},(_,i)=>{
   let budget=Math.max(0,cash);const dp=Math.min(budget,v.monthly_dp,Math.max(0,v.target_dp-savings));budget-=dp;savings+=dp;
   const repayments=balances.map(d=>{const amount=Math.min(budget,d.balance);budget-=amount;d.balance-=amount;return {reference:d.reference,lender:d.lender,amount,remaining:d.balance}});
   return {month:i+1,dp,savings,repayments,unallocated:budget};
 });
 return {cash_available:cash,months,dp_shortfall:Math.max(0,v.target_dp-savings),debt_remaining:balances.reduce((s,d)=>s+d.balance,0),assumptions:'Simulasi: pendapatan dan cicilan berjalan tetap; pembayaran tambahan tidak otomatis mengurangi cicilan. Saldo pelunasan harus dikonfirmasi kepada kreditur. Belum termasuk perubahan bunga, biaya, atau pembayaran aktual.'};
}
