// Membuat public/portalbtn.html dari public/portalbri.html: portal rumah demo yang sama, bermerek Bank BTN (warna dan logo BTN,
// pesan WhatsApp "KPR BTN" supaya Jennie mengenali bank). Jalankan ulang setiap portalbri.html berubah: node scripts/make-portalbtn.mjs
import { readFileSync, writeFileSync } from "node:fs";
const src = readFileSync("public/portalbri.html", "utf8");
const COLORS = { "#00529C": "#0851EF", "#F37021": "#E5202E", "#FF6C0D": "#E5202E", "#B4500B": "#A60F16", "#E6EFF8": "#EEF4FF" };
const LOGO = '<img src="/brand/btn-logo.png" alt="BTN" style="height:30px;width:auto;display:block"/>';
// Gambar rumah (data URI) dilewati supaya isinya tidak berubah.
const parts = src.split(/(data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+)/);
const out = parts.map((p, i) => {
  if (i % 2 === 1) return p;
  let t = p.replace(/<span class="tg" style="background:#00529C;color:#fff">BRI<\/span>/, LOGO);
  for (const [a, b] of Object.entries(COLORS)) t = t.split(a).join(b).split(a.toLowerCase()).join(b);
  return t.replace(/\bBRI\b/g, "BTN");
}).join("");
if (/\bBRI\b/.test(out.split(/(data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+)/).filter((_, i) => i % 2 === 0).join(""))) throw new Error("Masih ada teks BRI.");
writeFileSync("public/portalbtn.html", out);
console.log("OK public/portalbtn.html", out.length, "byte");
