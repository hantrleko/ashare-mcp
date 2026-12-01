/** K-line chart with MA/BOLL/indicator panes, cost line, order markers. */
import {
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  createSeriesMarkers,
  type MouseEventParams,
} from "lightweight-charts";
import {
  type Bar,
  type Order,
} from "../../api";
import {
  boll,
  macd,
  rsi,
  sma,
  toPts,
} from "../../indicators";
import {
  useChart,
  useSeriesEffect,
} from "../../components/chart";
import {
  DOWN,
  UP,
} from "../../format";
import {
  cssVar,
  onThemeChange,
} from "../../theme";
export type Indicator = "none" | "macd" | "rsi";

export function KChart({ bars, ind, boll: showBoll, onHover, cost, orders }: {
  bars: Bar[]; ind: Indicator; boll: boolean;
  onHover: (b: Bar | null) => void;
  cost?: number | null; orders?: Order[];
}) {
  const paneH = ind === "none" ? 0 : 120;
  const { ref, chart } = useChart({ height: 420 + paneH });

  // useSeriesEffect removes every series on cleanup — toggling indicators,
  // BOLL or refreshing orders never stacks duplicates. Height is driven by
  // the container div below: autoSize follows it when paneH changes.
  useSeriesEffect(chart, (c) => {
    let offAccent: (() => void) | undefined;
    const up = UP, down = DOWN;
    const candle = c.addSeries(CandlestickSeries, {
      upColor: up, downColor: down, borderUpColor: up, borderDownColor: down,
      wickUpColor: up, wickDownColor: down,
    });
    candle.setData(bars.map((b) => ({
      time: b.date, open: b.open, high: b.high, low: b.low, close: b.close,
    })));
    const vol = c.addSeries(HistogramSeries, {
      priceScaleId: "vol", priceFormat: { type: "volume" },
    });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    vol.setData(bars.map((b) => ({
      time: b.date, value: b.volume,
      color: b.close >= b.open ? "rgba(239,83,80,0.4)" : "rgba(38,166,154,0.4)",
    })));
    // position overlay: dashed avg-cost line + buy/sell markers
    if (cost != null && cost > 0) {
      candle.createPriceLine({
        price: cost, color: "#f0b90b", lineWidth: 1, lineStyle: 2,
        axisLabelVisible: true,
        title: `持仓成本 ${cost.toFixed(2)}`,
      });
    }
    if (orders && orders.length) {
      const barDates = [...new Set(bars.map((b) => b.date))].sort();
      const markers = orders.flatMap((o) => {
        const d = String(o.time).slice(0, 10);
        // map to the last bar on/before the order date (non-trading days roll back)
        let t = "";
        for (const bd of barDates) { if (bd <= d) t = bd; else break; }
        if (!t) return [];
        const buy = o.side === "buy";
        return [{
          time: t,
          position: buy ? "belowBar" as const : "aboveBar" as const,
          color: buy ? up : down,
          shape: buy ? "arrowUp" as const : "arrowDown" as const,
          text: `${o.shares}`,
        }];
      }).sort((a, b) => a.time.localeCompare(b.time));
      if (markers.length) createSeriesMarkers(candle, markers);
    }
    // MAs
    for (const [n, mc] of [[5, "#f0b90b"], [20, "#7b7ff2"], [60, "#aab2c0"]] as const) {
      const s = c.addSeries(LineSeries, { color: mc, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      s.setData(toPts(bars, sma(bars, n)));
    }
    if (showBoll) {
      const b = boll(bars);
      for (const [vals, bc] of [[b.upper, "#c084fc"], [b.mid, "#f0b90b"], [b.lower, "#c084fc"]] as const) {
        const s = c.addSeries(LineSeries, { color: bc as string, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });
        s.setData(toPts(bars, vals as (number | null)[]));
      }
    }
    if (ind === "macd") {
      const m = macd(bars);
      const dif = c.addSeries(LineSeries, { color: "#f0b90b", lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 1);
      dif.setData(toPts(bars, m.dif));
      const dea = c.addSeries(LineSeries, { color: cssVar("--color-accent"), lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 1);
      dea.setData(toPts(bars, m.dea));
      offAccent = onThemeChange(() =>
        dea.applyOptions({ color: cssVar("--color-accent") }));
      const hist = c.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, 1);
      hist.setData(bars.flatMap((b, i) =>
        m.hist[i] == null ? [] : [{
          time: b.date, value: m.hist[i]!,
          color: m.hist[i]! >= 0 ? "rgba(239,83,80,0.6)" : "rgba(38,166,154,0.6)",
        }]));
    } else if (ind === "rsi") {
      const r = c.addSeries(LineSeries, { color: "#c084fc", lineWidth: 1, priceLineVisible: false }, 1);
      r.setData(toPts(bars, rsi(bars)));
    }
    const onMove = (p: MouseEventParams) => {
      const t = p.time as string | undefined;
      onHover(t ? bars.find((b) => b.date === t) ?? null : null);
    };
    c.subscribeCrosshairMove(onMove);
    c.timeScale().fitContent();
    return () => { offAccent?.(); c.unsubscribeCrosshairMove(onMove); };
  }, [bars, ind, showBoll, cost, orders]);

  return (
    <div ref={ref} style={{ height: 420 + paneH }}
         className="w-full min-w-0 overflow-hidden transition-[height] duration-200" />
  );
}

/* ---------- quick trade ---------- */

