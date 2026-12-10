"use client";
import {useEffect,useRef,useState} from "react";
import {IntakeStart} from "./intake-start";
import {IntakeWizard} from "./intake";
import type {Lead} from "@/lib/v2/contracts";

export function IntakeModal({onClose}:{onClose:()=>void}) {
 const dialog=useRef<HTMLDialogElement>(null);
 const [lead,setLead]=useState<Lead>(),[busy,setBusy]=useState(false);
 useEffect(()=>{const el=dialog.current;el?.showModal();const old=document.body.style.overflow;document.body.style.overflow="hidden";return()=>{el?.close();document.body.style.overflow=old}},[]);
 function close(){if(!busy)onClose()}
 return <dialog ref={dialog} className="v2-intake-dialog" aria-label="Tambah lead dan review OCR" onCancel={e=>{e.preventDefault();close()}}>
  <div className="v2-intake-dialog-header"><strong>Tambah Lead</strong><button type="button" className="btn btn-outline" aria-label="Tutup popup" disabled={busy} onClick={close}>Tutup</button></div>
  <div className="v2-intake-dialog-body">{lead?<IntakeWizard lead={lead} onClose={onClose}/>:<IntakeStart onReady={value=>{setBusy(false);setLead(value)}} onBusy={setBusy}/>}</div>
 </dialog>;
}
