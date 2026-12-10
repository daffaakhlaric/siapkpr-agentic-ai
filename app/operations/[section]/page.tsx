import {V2Shell} from '@/components/v2/shell';
import {V4Report} from '@/components/v4/report';
import {BankHistory,BankAlerts,BankVip,BankInsights,BankTokens,BankAudit,BankLengkapi} from '@/components/bank/bank-pages';
import {RescoreSchedule} from '@/components/bank/program-pages';
import {AgentPage,WhatsAppPage} from '@/components/bank/agent-pages';
import {ProofPage} from '@/components/bank/proof-page';
import {ProjectPage} from '@/components/bank/project-page';
import {SimulatorPage} from '@/components/bank/simulator-page';
import {DashboardPage} from '@/components/bank/admin-dashboard';
import {ReportPage} from '@/components/bank/admin-report';
import {AutomationPage} from '@/components/bank/automation';
import {InboxPage} from '@/components/bank/inbox-page';
import {redirect} from 'next/navigation';
import {leadHref} from '@/lib/v4/navigation';
// Halaman bank (menu sidebar Bank BTN). Bagian lain memakai laporan V4 bersama.
const bankPages:Record<string,()=>React.ReactNode>={history:()=><BankHistory/>,alerts:()=><BankAlerts/>,vip:()=><BankVip/>,insights:()=><BankInsights/>,tokens:()=><BankTokens/>,audit:()=><BankAudit/>,lengkapi:()=><BankLengkapi/>,rescore:()=><RescoreSchedule/>,agent:()=><AgentPage/>,whatsapp:()=><WhatsAppPage/>,proofs:()=><ProofPage/>,projects:()=><ProjectPage/>,simulator:()=><SimulatorPage/>,dashboard:()=><DashboardPage/>,reports:()=><ReportPage/>,automation:()=><AutomationPage/>,inbox:()=><InboxPage/>};
export default async function Page({params,searchParams}:{params:Promise<{section:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}){const {section}=await params,q=await searchParams;if(typeof q.lead_id==='string')redirect(leadHref(q.lead_id,section));return <V2Shell>{bankPages[section]?bankPages[section]():<V4Report section={section}/>}</V2Shell>}
