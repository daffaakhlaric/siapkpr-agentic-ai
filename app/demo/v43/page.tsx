import {Suspense} from 'react';
import {DemoV43} from '@/components/v4/demo-v43';
export default async function Page({searchParams}:{searchParams:Promise<{step?:string}>}){const query=await searchParams;return <Suspense fallback={<p>Memuat demo...</p>}><DemoV43 initialStep={Number(query.step||1)}/></Suspense>}
