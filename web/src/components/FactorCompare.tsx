/** Factor-result comparison: snapshot up to 3 finished runs and view their
 *  key metrics side by side with the long-short curves overlaid.
 *  Snapshots live in sessionStorage — they survive navigation within the
 *  tab but don't pretend to be permanent research records. */
import { LineSeries } from "lightweight-charts";
import { X } from "lucide-react";
import type { FactorResult } from "../api";
import { useChart, useSeriesEffect } from "./chart";
import { fmtPct, signedClass } from "../format";
import { toDay } from "./bt_shared";
import { cssVar } from "../theme";
import { SERIES } from "../lib/palette";

const KEY = "ashare.factorcompare";

export interface CompareSnap {
  id: string;
  label: string;
  mode: string;
  icMean: number | null;
  icT: number | null;
  lsAnn: number | null;
  lsNav: { date: string; nav: number }[];
}

export function loadSnaps(): CompareSnap[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (Array.isArray(v)) return v;
  } catch { /* fall through */ }
  return [];
}

function saveSnaps(snaps: CompareSnap[]) {
  try { sessionStorage.setItem(KEY, JSON.stringify(snaps)); } catch { /* */ }
}

/** Build a snapshot from a finished result. */
export function snapshotOf(res: FactorResult): CompareSnap {
  const p = res.params ?? {};
  const factor = (p.factor as string) ?? "composite";
  const pool = p.universe === "custom" ? "自定义" : `前${p.universe_size ?? "?"}`;
  const freq = { M: "月度", W: "周度" }[p.freq as string] ?? (p.freq as string) ?? "";
  const mode = res.universe.mode === "pit" ? "按当时" : "按今天";
  return {
    id: `${Date.now()}`,
    label: `${factor} · ${pool} · ${freq} · ${mode}`,
    mode,
    icMean: res.rank_ic_summary?.mean ?? null,
    icT: res.rank_ic_summary?.t ?? null,
    lsAnn: res.quantile_annual?.["LS"] ?? null,
    lsNav: (res.quantile_nav?.["LS"] ?? []).map((pt) => ({ date: pt.date, nav: pt.nav })),
  };
}

/** Add a snapshot, keeping at most 3 (oldest dropped). Returns the new list. */
export function addSnap(snap: CompareSnap): CompareSnap[] {
  const snaps = [...loadSnaps(), snap].slice(-3);
  saveSnaps(snaps);
  return snaps;
}

export function ComparePanel({ snaps, onChange }: {
  snaps: CompareSnap[];
  onChange: (snaps: CompareSnap[]) => void;
}) {
  if (!snaps.length) return null;
  const remove = (id: string) => {
    const next = snaps.filter((s) => s.id !== id);
    saveSnaps(next);
    onChange(next);
  };
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 pr-3 font-medium">对比项</th>
              {snaps.map((s) => (
                <th key={s.id} className="py-1 pr-3 font-medium">
                  <span className="inline-flex items-center gap-1">
                    {s.label}
                    <button type="button" aria-label={`移除 ${s.label}`}
                      onClick={() => remove(s.id)}
                      className="cursor-pointer text-muted-foreground/60 hover:text-foreground">
                      <X className="size-3" />
                    </button>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="num">
            {([
              ["选股方式", (s: CompareSnap) => s.mode, false],
              ["RankIC 均值", (s: CompareSnap) => s.icMean?.toFixed(4) ?? "—", true],
              ["t 值", (s: CompareSnap) => s.icT?.toFixed(2) ?? "—", true],
              ["多空年化", (s: CompareSnap) =>
                s.lsAnn == null ? "—" : fmtPct(s.lsAnn * 100), true],
            ] as [string, (s: CompareSnap) => string, boolean][]).map(([label, fn, numeric]) => (
              <tr key={label} className="border-t border-border/50">
                <td className="py-1.5 pr-3 text-muted-foreground">{label}</td>
                {snaps.map((s) => {
                  const v = fn(s);
                  return (
                    <td key={s.id} className={`py-1.5 pr-3 ${
                      numeric ? signedClass(parseFloat(v) || 0) : ""}`}>
                      {v}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <LsOverlay snaps={snaps} />
      <p className="text-xs text-muted-foreground/70">
        多空曲线各自归一到起点 1，仅保存在当前标签页（sessionStorage）
      </p>
    </div>
  );
}

function LsOverlay({ snaps }: { snaps: CompareSnap[] }) {
  const { ref, chart } = useChart({ height: 220 });
  useSeriesEffect(chart, (c) => {
    snaps.forEach((snap, i) => {
      if (!snap.lsNav.length) return;
      const base = snap.lsNav[0].nav || 1;
      const color = i === 0 ? cssVar("--color-accent") : SERIES[(i + 1) % SERIES.length];
      const s = c.addSeries(LineSeries, {
        color, lineWidth: 2, title: snap.label,
        priceLineVisible: false,
      });
      s.setData(snap.lsNav.map((pt) => ({
        time: toDay(pt.date), value: pt.nav / base,
      })));
    });
    c.timeScale().fitContent();
  }, [snaps]);
  return <div ref={ref} className="w-full min-w-0 overflow-hidden" />;
}
