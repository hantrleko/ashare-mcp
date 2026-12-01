/** lightweight-charts hook — kept separate so the chart lib stays in the
 * lazy vendor_charts chunk and is not loaded by the Home page. */
import { useEffect, useRef, useState } from "react";
import {
  createChart, type IChartApi, type ISeriesApi, type SeriesType,
  type DeepPartial, type ChartOptions,
} from "lightweight-charts";
import { cssVar, onThemeChange, withAlpha } from "../theme";

function chartTheme(): DeepPartial<ChartOptions> {
  return {
    layout: {
      background: { color: "transparent" },
      textColor: cssVar("--color-chart-text"),
      fontFamily: '"Inter Variable", "Segoe UI", "Microsoft YaHei", sans-serif',
    },
    grid: {
      vertLines: { color: withAlpha(cssVar("--color-line"), 0.55) },
      horzLines: { color: withAlpha(cssVar("--color-line"), 0.55) },
    },
    rightPriceScale: { borderColor: cssVar("--color-line") },
    timeScale: { borderColor: cssVar("--color-line"), timeVisible: false },
  };
}

/** Mount a lightweight-charts chart in a div. Returns the chart api via ref callback. */
export function useChart(opts?: DeepPartial<ChartOptions>) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [chart, setChart] = useState<IChartApi | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const c = createChart(ref.current, {
      ...chartTheme(),
      crosshair: { mode: 0 },
      autoSize: true,
      ...opts,
    });
    chartRef.current = c;
    setChart(c);
    const off = onThemeChange(() => c.applyOptions(chartTheme()));
    return () => {
      off();
      c.remove();
      chartRef.current = null;
      setChart(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { ref, chart };
}

/**
 * Run `setup(chart)` whenever deps change. Every series created inside setup
 * is tracked and removed automatically on cleanup, so re-running the effect
 * never stacks duplicate series. Return an extra teardown callback from
 * setup when needed (e.g. unsubscribeCrosshairMove, theme listeners).
 */
export function useSeriesEffect(
  chart: IChartApi | null,
  setup: (chart: IChartApi) => void | (() => void),
  deps: readonly unknown[],
) {
  useEffect(() => {
    if (!chart) return;
    const created: ISeriesApi<SeriesType>[] = [];
    const orig = chart.addSeries.bind(chart);
    const tracked = (...args: Parameters<IChartApi["addSeries"]>) => {
      const s = orig(...args);
      created.push(s as ISeriesApi<SeriesType>);
      return s;
    };
    chart.addSeries = tracked as IChartApi["addSeries"];
    let teardown: void | (() => void);
    try {
      teardown = setup(chart);
    } finally {
      chart.addSeries = orig;
    }
    return () => {
      teardown?.();
      for (const s of created) {
        try { chart.removeSeries(s); } catch { /* chart already disposed */ }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, ...deps]);
}
