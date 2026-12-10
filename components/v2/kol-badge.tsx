export function KolBadge({value}:{value:unknown}) {
 const match=String(value??'').trim().match(/^(?:kol\s*)?([1-5])$/i);
 if(!match)return <span className="kol-badge kol-unknown">—</span>;
 const n=Number(match[1]);
 return <span className={`kol-badge kol-${n}`}>Kol {n}</span>;
}
