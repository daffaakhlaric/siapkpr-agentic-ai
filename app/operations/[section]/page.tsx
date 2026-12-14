import {V2Shell} from '@/components/v2/shell';
import {V4Report} from '@/components/v4/report';
import {BankHistory,BankAlerts,BankVip,BankInsights,BankTokens,BankAudit,BankLengkapi} from '@/components/bank/bank-pages';
import {RescoreSchedule} from '@/components/bank/program-pages';
import {WhatsAppPage} from '@/components/bank/agent-pages';
import {CompanionPage} from '@/components/bank/companion-page';
import {ProjectPage} from '@/components/bank/project-page';
import {SimulatorPage} from '@/components/bank/simulator-page';
import {ReportHub} from '@/components/bank/report-hub';
import {DocumentsPage} from '@/components/bank/documents-page';
import {MejaAnalisPage} from '@/components/bank/meja-analis';
import {InboxPage} from '@/components/bank/inbox-page';
import {redirect} from 'next/navigation';
import {leadHref} from '@/lib/v4/navigation';
// Halaman bank (menu sidebar Bank BTN). Bagian lain memakai laporan V4 bersama.
const bankPages:Record<string,()=>React.ReactNode>={history:()=><BankHistory/>,alerts:()=><BankAlerts/>,vip:()=><BankVip/>,insights:()=><BankInsights/>,tokens:()=><BankTokens/>,audit:()=><BankAudit/>,lengkapi:()=><BankLengkapi/>,rescore:()=><RescoreSchedule/>,companion:()=><CompanionPage/>,whatsapp:()=><WhatsAppPage/>,proofs:()=><DocumentsPage/>,documents:()=><DocumentsPage/>,projects:()=><ProjectPage/>,simulator:()=><SimulatorPage/>,dashboard:()=><ReportHub/>,reports:()=><ReportHub/>,inbox:()=><InboxPage/>,analis:()=><MejaAnalisPage/>};
export default async function Page({params,searchParams}:{params:Promise<{section:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}){const {section}=await params,q=await searchParams;if(typeof q.lead_id==='string')redirect(leadHref(q.lead_id,section));
  // Agen AI dan Pusat otomasi digabung menjadi Agen pendamping; alamat lama dialihkan.
  if(section==='agent')redirect('/operations/companion');if(section==='automation')redirect('/operations/companion?tab=aturan');
 return <V2Shell>{bankPages[section]?bankPages[section]():<V4Report section={section}/>}</V2Shell>}
