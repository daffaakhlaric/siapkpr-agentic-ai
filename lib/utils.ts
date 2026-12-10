import {clsx,type ClassValue} from 'clsx';
import {twMerge} from 'tailwind-merge';
export const cn=(...inputs:ClassValue[])=>twMerge(clsx(inputs));
export const rupiah=(n:number)=>new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(n);
export const shortMoney=(n:number)=>n>=1e9?`Rp ${(n/1e9).toLocaleString('id-ID',{maximumFractionDigits:1})} M`:n>=1e6?`Rp ${(n/1e6).toLocaleString('id-ID',{maximumFractionDigits:1})} jt`:rupiah(n);
