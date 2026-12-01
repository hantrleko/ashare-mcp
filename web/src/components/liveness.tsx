/** Liveness hooks/components: batched intraday sparklines (one request per
 *  refresh), price-change flash, market-status pill (CST). */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type IntradayData } from "../api";
import { marketPhase } from "../lib/market";
import { useApi } from "../hooks/useApi";

export { marketPhase } from "../lib/market";

/** Fetch intraday series for `symbols` in ONE batch request; the useApi
 *  layer handles visibility pausing and the off-hours slowdown. */
export function useSparklines(symbols: string[]): Map<string, IntradayData> {
  const key = symbols.join(",");
  const { data } = useApi(
    `intraday:${key}`,
    async () => {
      if (!key) return {};
      const r = await api.intradayBatch(key.split(","));
      return r.data;
    },
    { interval: 60_000, enabled: key.length > 0 },
  );
  const map = new Map<string, IntradayData>();
  if (data) {
    for (const [s, d] of Object.entries(data)) {
      if (d) map.set(s, d);
    }
  }
  return map;
}

/** Wrapper that flashes its cell background when `value` changes. */
export function PriceFlash({ value, children, className = "" }: {
  value: number | null | undefined; children?: ReactNode; className?: string;
}) {
  const prev = useRef<number | null>(null);
  const [flash, setFlash] = useState<"" | "flash-up" | "flash-down">("");

  useEffect(() => {
    if (value == null || !Number.isFinite(value)) return;
    const old = prev.current;
    prev.current = value;
    if (old != null && value !== old) {
      setFlash(value > old ? "flash-up" : "flash-down");
      const t = setTimeout(() => setFlash(""), 850);
      return () => clearTimeout(t);
    }
  }, [value]);

  return <span className={`${flash} rounded px-0.5 ${className}`}>{children}</span>;
}

export function MarketStatusPill() {
  const [phase, setPhase] = useState(marketPhase());
  useEffect(() => {
    const t = setInterval(() => setPhase(marketPhase()), 30_000);
    return () => clearInterval(t);
  }, []);
  const { data: clock } = useApi("market-clock", () => api.marketClock(), {
    interval: 300_000, marketAware: false,
  });
  const holiday = clock?.is_trading_day ?? null;
  const label = holiday === false ? "休市" : phase.label;
  const live = holiday !== false && phase.label === "交易中";
  return (
    <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-2 py-0.5 text-xs text-muted-foreground">
      <span
        className={`h-1.5 w-1.5 rounded-full ${live ? "bg-success pulse-dot" : "bg-muted-foreground/50"}`}
      />
      {label}
    </span>
  );
}
