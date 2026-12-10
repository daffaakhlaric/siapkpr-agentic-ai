# SIAPKPR brand implementation — 10 November 2026

Original source: `C:/Users/Daffa Akhlaric/Downloads/download.png`.
Public asset: `public/brand/siapkpr-logo.png`. SHA-256 comparison matches the source. Transparent PNG, 191 × 40 pixels; no recoloring, cropping, redrawing, or enlargement. White clear-space container on the dark sidebar.

Pixel sampling (alpha > 240): dominant teal RGB 27/143/140 (#1B8F8C), secondary teal 29/153/150 (#1D9996), saturated orange 255/108/13 (#FF6C0D). The image includes shading and antialiasing, so it is not a flat three-color mark. Supporting UI shades #087C80 and #063E43 are derived design choices, not claimed exact source swatches.

Semantic tokens: `app/brand.css`. Inter is locally served through @fontsource/inter. Shared shell, original logo component, buttons, form states, tables, chart styling, and responsive breakpoints apply to login, dashboard, leads, intake/OCR review, BI checking, lead detail and its financial tabs, RAC, saving, rent, debt, agents, reports and settings. Topbar provides links to customer search, task reminders and profile settings; no fabricated notification counts.

Verified:
- Production build and TypeScript pass.
- Logo source hash unchanged.
- Calculated contrast: white primary-button text 4.99:1; sidebar navigation 8.83:1; secondary text on white 5.91:1; primary text on background 14.30:1.
- Mobile login retains a logo; responsive sidebar/content rules retained; focus-visible and reduced-motion rules supplied.
- No backend or SkorPintar contract changes.

Pending visual QA: Browser Use URL policy rejected access to the existing preview tab (a data-URL connection-error page). Dashboard, Leads, Add Lead and Lead Detail screenshots were not captured. No claim of screenshot review, complete accessibility audit, or observed mobile rendering is made. Lead Detail also requires an existing lead; this branding task creates no production test lead.
