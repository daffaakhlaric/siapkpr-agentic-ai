"use client";
// Dua tingkat: tab grup bergaris bawah, sub-tab berbentuk pil. Panah memindahkan fokus; Enter/Spasi membuka
// (supaya menekan panah tidak menambah riwayat browser).
import { useEffect, useRef } from "react";
import type { State } from "@/lib/v4/engine";
import { activePrograms, detailGroups, groupBadges, groupTabs, nextIndex, resolveTab } from "@/lib/v4/detail-nav";
import { Button, Notice } from "./ui";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

function arrows(e: React.KeyboardEvent<HTMLElement>) {
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const to = nextIndex(e.key, items.indexOf(e.target as HTMLButtonElement), items.length);
  if (to === null) return;
  e.preventDefault();
  items[to].focus();
}

import type { Group } from "@/lib/v4/detail-nav";
export function DetailNav({ leadId, tab, state, onTab, groups = detailGroups }: { leadId: string; tab: string; state: State | null; onTab: (t: string) => void; groups?: Group[] }) {
  const current = resolveTab(tab, groups);
  const badges = groupBadges(state, today());
  const subs = groupTabs(current.group, state, current.tab);
  const key = (group: string) => `siapkpr-tab:${leadId}:${group}`;
  // Di layar sempit, tab aktif digeser agar terlihat. Hanya baris tab yang bergulir, bukan halaman.
  const nav = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const row of nav.current?.querySelectorAll<HTMLElement>("[role=tablist]") ?? []) {
      const on = row.querySelector<HTMLElement>("[aria-selected=true]");
      if (!on) continue;
      const a = on.getBoundingClientRect(), b = row.getBoundingClientRect();
      if (a.left < b.left) row.scrollLeft -= b.left - a.left + 8;
      else if (a.right > b.right) row.scrollLeft += a.right - b.right + 8;
    }
  }, [current.tab]);
  const go = (group: string, id: string) => {
    try { sessionStorage.setItem(key(group), id); } catch {}
    if (id !== current.tab) onTab(id);
  };
  /** Sub-tab terakhir di grup itu pada sesi ini, atau yang pertama. */
  const openGroup = (id: string) => {
    const group = groups.find((g) => g.id === id)!;
    if (group.id === current.group.id) return;
    let last: string | null = null;
    try { last = sessionStorage.getItem(key(id)); } catch {}
    const tabs = groupTabs(group, state);
    go(id, tabs.find((t) => t.id === last)?.id ?? tabs[0].id);
  };
  // Draf atau program selesai bukan "belum ada program".
  const noProgram = current.group.id === "program" && !activePrograms(state).length && !(state?.programs || []).some((p) => p.status === "completed");
  return (
    <div className="bk-dnav bk-noprint" ref={nav}>
      <div className="bk-dnav-groups" role="tablist" aria-label="Bagian detail nasabah" onKeyDown={arrows}>
        {groups.map((g) => {
          const on = g.id === current.group.id;
          const badge = badges[g.id];
          return (
            <button key={g.id} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} className={on ? "on" : ""} onClick={() => openGroup(g.id)}>
              {g.label}
              {badge && <span className={"bk-dnav-badge " + badge.tone} title={badge.text}><span aria-hidden="true">{badge.n}</span><span className="sr-only">{badge.text}</span></span>}
            </button>
          );
        })}
      </div>
      {subs.length > 1 && (
        <div className="bk-dnav-subs" role="tablist" aria-label={`Sub-bagian ${current.group.label}`} onKeyDown={arrows}>
          {subs.map((t) => {
            const on = t.id === current.tab;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} className={[on && "on", t.dim && "dim"].filter(Boolean).join(" ")} onClick={() => go(current.group.id, t.id)}>
                {t.label}
                {t.note && <small>· {t.note}</small>}
              </button>
            );
          })}
        </div>
      )}
      {noProgram && (
        <Notice tone="info">
          Nasabah ini belum menjalankan program. Susun program Save to Own (tabungan DP dan pelunasan utang berjalan bersamaan):{" "}
          <Button size="sm" variant="secondary" onClick={() => go("program", "sto")}>Susun Save to Own</Button>
        </Notice>
      )}
    </div>
  );
}
