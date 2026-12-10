import type { Metadata } from 'next';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './globals.css';
import './v2.css';
import './brand.css';
import './v43.css';
import './v47.css';
import './design-system.css';
import './btn-theme.css';
import './mutations.css';
import './packages.css';
import './bank-ds.css';
import './siapkpr-ds.css';
export const metadata: Metadata = {title:'SiapKPR — Pusat Kendali',description:'Satu langkah lebih dekat menuju rumah impian. Pusat operasional Saving to Own.'};
export default function RootLayout({children}:{children:React.ReactNode}) {return <html lang="id"><head><link rel="preconnect" href="https://fonts.googleapis.com"/><link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin=""/>{/* Poppins untuk tema Bank BTN, Plus Jakarta Sans untuk admin SiapKPR (design system). */}<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Poppins:wght@400;500;600;700&display=swap"/></head><body>{children}</body></html>}
