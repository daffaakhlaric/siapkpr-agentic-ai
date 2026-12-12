// Memeriksa kontras pasangan teks pada token --ds-* di app/siapkpr-ds.css (WCAG: minimal 4,5:1).
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../app/siapkpr-ds.css", import.meta.url), "utf8");
const block = css.slice(css.indexOf(".bk-app.portal-siapkpr {"), css.indexOf("/* Variabel lama"));
const t = Object.fromEntries([...block.matchAll(/--ds-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]));
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const pairs = [];
for (const ink of ["ink", "ink-2", "ink-3"]) for (const bg of ["canvas", "surface", "surface-2", "sunken"]) pairs.push([ink, bg]);
for (const k of ["success", "warning", "danger", "info"]) pairs.push([`${k}-text`, `${k}-soft`]);
pairs.push(["attention-text", "attention-soft"], ["accent-text", "accent-soft"], ["brand-ink", "brand-soft"]);
let bad = 0;
for (const [fg, bg] of pairs) { const r = ratio(t[fg], t[bg]); const ok = r >= 4.5; if (!ok) bad++; console.log(`${ok ? "OK " : "GAGAL"} ${fg} di atas ${bg}: ${r.toFixed(2)}:1`); }
const white = ratio("#ffffff", t.brand); console.log(`${white >= 4.5 ? "OK " : "GAGAL"} putih di atas brand: ${white.toFixed(2)}:1`); if (white < 4.5) bad++;
process.exit(bad ? 1 : 0);
