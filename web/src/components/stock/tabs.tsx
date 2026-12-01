/** Stock-page bottom tabs: money flow, financials, statements, peers,
 *  factor snapshot, announcements. */
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  HistogramSeries,
  LineSeries,
} from "lightweight-charts";
import {
  api,
} from "../../api";
import {
  EmptyState,
  ErrorBanner,
  Spinner,
} from "../../components/ui";
import {
  useChart,
  useSeriesEffect,
} from "../../components/chart";
import {
  fmtAmount,
  fmtPct,
  fmtPrice,
  todayYmd,
} from "../../format";
import {
  ArrowDown,
  ArrowUp,
  Star,
} from "lucide-react";
import {
  cssVar,
  withAlpha,
} from "../../theme";
import {
  Input,
} from "@/components/ui/input";
import {
  Seg,
} from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
export function useLoader<T>(fn: () => Promise<{ data: T; source?: string }>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [src, setSrc] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fn();
      setData(r.data);
      setSrc(r.source || "");
      setErr(null);
    } catch (e) { setErr(e); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { load(); }, [load]);
  return { data, err, loading, src, reload: load };
}

export function GenericTable({ rows }: { rows: Record<string, unknown>[] }) {
  const cols = useMemo(() => (rows.length ? Object.keys(rows[0]) : []), [rows]);
  if (!rows.length) return <EmptyState text="暂无数据" />;
  return (
    <div className="max-h-96 overflow-auto">
      <Table className="whitespace-nowrap text-xs">
        <TableHeader className="sticky top-0 bg-card">
          <TableRow className="hover:bg-transparent">
            {cols.map((c) => <TableHead key={c}>{c}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={i} className="hover:bg-muted/50">
              {cols.map((c) => <TableCell key={c} className="num">{cell(r[c])}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function cell(v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "number") return v.toLocaleString("zh-CN", { maximumFractionDigits: 4 });
  return String(v);
}

export function SrcCap({ src }: { src: string }) {
  return src ? <p className="mt-2 text-xs text-muted-foreground">数据源 {src}</p> : null;
}

export function FlowTab({ code }: { code: string }) {
  const { data, err, loading, src, reload } = useLoader(() => api.moneyFlow(code, 30), [code]);
  if (loading) return <Spinner />;
  const key = data?.length
    ? (Object.keys(data[0]).find((k) => k.includes("主力") && k.includes("净")) ??
       Object.keys(data[0]).find((k) => k.includes("净")))
    : undefined;
  return (
    <div>
      <ErrorBanner error={err} onRetry={reload} />
      {data && key && <FlowChart rows={data} kkey={key} />}
      {data && <GenericTable rows={data} />}
      <SrcCap src={src} />
    </div>
  );
}

export function FlowChart({ rows, kkey }: { rows: Record<string, unknown>[]; kkey: string }) {
  const { ref, chart } = useChart({ height: 180 });
  useSeriesEffect(chart, (c) => {
    const s = c.addSeries(HistogramSeries, {});
    const dateKey = Object.keys(rows[0]).find((k) => k.includes("日期") || k === "date") ?? "date";
    s.setData(rows.flatMap((r) => {
      const v = Number(r[kkey]);
      const t = String(r[dateKey] ?? "");
      if (!t || Number.isNaN(v)) return [];
      return [{ time: t.slice(0, 10), value: v, color: v >= 0 ? "rgba(239,83,80,0.7)" : "rgba(38,166,154,0.7)" }];
    }));
    c.timeScale().fitContent();
  }, [rows, kkey]);
  return <div ref={ref} className="mb-3 w-full min-w-0 overflow-hidden" />;
}

export function FinTab({ code }: { code: string }) {
  const [ind, setInd] = useState("按报告期");
  const { data, err, loading, src, reload } = useLoader(
    () => api.financial(code, ind), [code, ind]);
  return (
    <div>
      <div className="mb-2"><Seg options={[["按报告期", "按报告期"], ["按年度", "按年度"], ["按单季", "按单季"], ["累计报告期", "累计报告期"]]} value={ind} onChange={setInd} /></div>
      {loading ? <Spinner /> : (<><ErrorBanner error={err} onRetry={reload} />{data && <FinChart rows={data} />}{data && <GenericTable rows={data} />}<SrcCap src={src} /></>)}
    </div>
  );
}

/** Financial trend chart: revenue & net-profit bars + ROE/GM% lines. */
export function FinChart({ rows }: { rows: Record<string, unknown>[] }) {
  const { ref, chart } = useChart({ height: 240 });
  useSeriesEffect(chart, (c) => {
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    const find = (...pats: string[]) =>
      keys.find((k) => pats.some((p) => k.includes(p)));
    // real payload: East Money field codes (TOTALOPERATEREVE=PARENTNETPROFIT
    // 等), 中文名 fallback
    const dKey = find("REPORT_DATE", "报告期", "截止日期", "日期", "date");
    const revK = find("TOTALOPERATEREVE", "营业总收入", "营业收入");
    const npK = find("PARENTNETPROFIT", "归母净利润", "净利润");
    const roeK = find("ROEJQ", "ROE", "净资产收益率");
    const gmK = find("XSMLL", "销售毛利率", "毛利率");
    if (!dKey || (!revK && !npK && !roeK && !gmK)) return;
    const num = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const data = rows
      .map((r) => ({ r, t: String(r[dKey] ?? "").slice(0, 10) }))
      .filter((x) => x.t)
      .sort((a, b) => a.t.localeCompare(b.t))
      .slice(-12);
    // auto-scale money columns to 亿 when magnitudes look like raw CNY
    const moneyScale = ((k?: string) => {
      if (!k) return 1;
      const vals = data.map((x) => num(x.r[k])).filter((v): v is number => v != null && v > 0);
      if (!vals.length) return 1;
      const med = vals.sort((a, b) => a - b)[Math.floor(vals.length / 2)];
      return med > 1e7 ? 1e-8 : med > 1e5 ? 1e-4 : 1;   // 元→亿 | 万元→亿
    });
    const rs = moneyScale(revK || npK);
    const mk = (k: string | undefined, color: string, scale = 1) => {
      if (!k) return;
      const s = c.addSeries(HistogramSeries, { color, priceFormat: { type: "volume" }, priceScaleId: "money" });
      c.priceScale("money").applyOptions({ scaleMargins: { top: 0.2, bottom: 0.2 }, visible: false });
      s.setData(data.flatMap((x) => {
        const v = num(x.r[k]);
        return v == null ? [] : [{ time: x.t, value: v * scale }];
      }));
    };
    const acc = cssVar("--color-accent");
    mk(revK, withAlpha(acc, 0.75), rs);         // 营业总收入 (亿)
    mk(npK, "rgba(240,185,11,0.85)", rs);        // 归母净利润 (亿)
    c.applyOptions({ leftPriceScale: { visible: true, borderColor: "rgba(148,163,184,0.4)" } });
    const ln = (k: string | undefined, color: string) => {
      if (!k) return;
      const s = c.addSeries(LineSeries, { color, lineWidth: 2, priceScaleId: "left", priceLineVisible: false, lastValueVisible: false });
      s.setData(data.flatMap((x) => {
        const v = num(x.r[k]);
        return v == null ? [] : [{ time: x.t, value: v }];
      }));
    };
    ln(roeK, "#f472b6");                          // ROE %
    ln(gmK, "#06b6d4");                           // 毛利率 %
    c.timeScale().fitContent();
  }, [rows]);
  if (!rows.length) return null;
  return (
    <div className="mb-3">
      <div className="mb-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: "var(--color-accent)" }} />营业总收入(亿)</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: "rgba(240,185,11,0.85)" }} />归母净利润(亿)</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: "#f472b6" }} />ROE%(右轴)</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: "#06b6d4" }} />毛利率%(右轴)</span>
      </div>
      <div ref={ref} className="w-full min-w-0 overflow-hidden" />
    </div>
  );
}

export function StmtTab({ code }: { code: string }) {
  const [type, setType] = useState("income");
  const { data, err, loading, src, reload } = useLoader(
    () => api.statement(code, type), [code, type]);
  return (
    <div>
      <div className="mb-2"><Seg options={[["income", "利润表"], ["balance", "资产负债表"], ["cashflow", "现金流量表"]]} value={type} onChange={setType} /></div>
      {loading ? <Spinner /> : (<><ErrorBanner error={err} onRetry={reload} />{data && <GenericTable rows={data} />}<SrcCap src={src} /></>)}
    </div>
  );
}

export function FactorTab({ code }: { code: string }) {
  const { data, err, loading, src, reload } = useLoader(() => api.factor(code), [code]);
  if (loading) return <Spinner />;
  const f = data ?? {};
  const pct = (k: string) => (f[k] != null ? Number(f[k]) * 100 : null);
  const items: [string, string, number | null][] = [
    ["20日收益", "", pct("ret_20d")], ["60日收益", "", pct("ret_60d")],
    ["120日收益", "", pct("ret_120d")],
    ["年化波动(20d)", "", pct("vol_20d_ann")],
    ["Beta(120d)", "", f.beta_120d != null ? Number(f.beta_120d) : null],
    ["vs MA5", "%", f.vs_ma5_pct != null ? Number(f.vs_ma5_pct) : null],
    ["vs MA20", "%", f.vs_ma20_pct != null ? Number(f.vs_ma20_pct) : null],
    ["vs MA60", "%", f.vs_ma60_pct != null ? Number(f.vs_ma60_pct) : null],
    ["vs MA120", "%", f.vs_ma120_pct != null ? Number(f.vs_ma120_pct) : null],
    ["20日平均换手", "%", f.avg_turnover_20d != null ? Number(f.avg_turnover_20d) : null],
  ];
  return (
    <div>
      <ErrorBanner error={err} onRetry={reload} />
      {data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {items.map(([label, , v]) => (
            <div key={label} className="rounded border border-line bg-panel2 px-3 py-2">
              <div className="text-xs text-muted-foreground">{label}</div>
              <div className={`num text-sm ${v != null && label.startsWith("20日收益") || label.startsWith("60日") || label.startsWith("120日") || label.startsWith("vs") ? (v != null && v > 0 ? "text-up" : v != null && v < 0 ? "text-down" : "") : ""}`}>
                {v == null ? "—" : label === "Beta(120d)" ? v.toFixed(2) : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`}
              </div>
            </div>
          ))}
        </div>
      )}
      {data && <p className="mt-2 text-xs text-muted-foreground">{String(f.bars ?? "")} 根K线 · 数据源 {src}</p>}
    </div>
  );
}

export function AnnTab({ code }: { code: string }) {
  const [day, setDay] = useState("");
  const { data, err, loading, src, reload } = useLoader(
    () => api.announcements(code, day), [code, day]);
  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
        日期(YYYYMMDD，留空=今天)
        <Input
          value={day} onChange={(e) => setDay(e.target.value)} placeholder={todayYmd()}
          className="num w-32"
        />
      </div>
      {loading ? <Spinner /> : (
        <>
          <ErrorBanner error={err} onRetry={reload} />
          {data && (
            <ul className="divide-y divide-line/50 text-sm">
              {data.map((a, i) => {
                const title = String(a.title ?? a.公告标题 ?? a.name ?? "");
                const url = String(a.url ?? a.链接 ?? a.href ?? "");
                const dt = String(a.date ?? a.公告日期 ?? a.time ?? "");
                return (
                  <li key={i} className="flex items-baseline justify-between gap-3 py-2">
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer" className="text-foreground hover:text-up hover:underline">{title}</a>
                    ) : <span>{title}</span>}
                    <span className="num shrink-0 text-xs text-muted-foreground">{dt}</span>
                  </li>
                );
              })}
              {data.length === 0 && <li className="py-4 text-center text-muted-foreground">暂无公告</li>}
            </ul>
          )}
          <SrcCap src={src} />
        </>
      )}
    </div>
  );
}

/* ---------- industry peers tab ---------- */

export type PeerMetric = "pe_ttm" | "pb" | "roe_est" | "mkt_cap";
const PEER_METRICS: [PeerMetric, string][] = [
  ["pe_ttm", "PE(TTM)"], ["pb", "PB"], ["roe_est", "ROE估算%"], ["mkt_cap", "总市值"],
];

export function PeersTab({ code }: { code: string }) {
  const { data, err, loading, reload } = useLoader(
    () => api.peers(code).then((r) => ({ data: r })), [code]);
  const [sort, setSort] = useState<PeerMetric | "code">("mkt_cap");
  const [asc, setAsc] = useState(false);
  if (loading) return <Spinner />;
  if (!data) return <ErrorBanner error={err} onRetry={reload} />;
  const rows = [...data.peers].sort((a, b) => {
    if (sort === "code") return a.code.localeCompare(b.code) * (asc ? 1 : -1);
    const av = a[sort] ?? -Infinity, bv = b[sort] ?? -Infinity;
    return (av - bv) * (asc ? 1 : -1);
  });
  const click = (k: PeerMetric | "code") => {
    if (sort === k) setAsc(!asc); else { setSort(k); setAsc(k === "code"); }
  };
  const fmtM = (k: PeerMetric, v: number | null | undefined) =>
    v == null ? "—" : k === "mkt_cap" ? fmtAmount(v)
    : v.toFixed(k === "pb" ? 2 : 1);
  return (
    <div>
      <ErrorBanner error={err} onRetry={reload} />
      <div className="mb-2 text-xs text-muted-foreground">
        {data.industry} · 共{data.count}家 · 显示市值前{data.peers.length}家 · 行业：申万一级；ROE为PB/PE估算
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PEER_METRICS.map(([k, l]) => {
          const p = data.stock.percentiles?.[k];
          const med = data.medians?.[k];
          return (
            <div key={k} className="rounded-lg border border-border bg-muted/50 px-2 py-2">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-muted-foreground">{l}</span>
                <span className="num">{p == null ? "—" : `${p.toFixed(0)}%`}</span>
              </div>
              <div className="mt-1 h-1.5 rounded bg-border/60">
                <div className="h-1.5 rounded bg-accent" style={{ width: `${p ?? 0}%` }} />
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground">
                行业中位 {fmtM(k, med)}
              </div>
            </div>
          );
        })}
      </div>
      <div className="max-h-96 overflow-auto">
        <Table className="whitespace-nowrap text-xs">
          <TableHeader className="sticky top-0 bg-card">
            <TableRow className="hover:bg-transparent">
              <TableHead className="cursor-pointer select-none hover:text-foreground" onClick={() => click("code")}>
                <span className="inline-flex items-center gap-0.5">代码
                  {sort === "code" && (asc
                    ? <ArrowUp className="size-3 text-accent" />
                    : <ArrowDown className="size-3 text-accent" />)}
                </span>
              </TableHead>
              <TableHead>名称</TableHead>
              <TableHead className="text-right">现价</TableHead>
              <TableHead className="text-right">涨跌%</TableHead>
              {PEER_METRICS.map(([k, l]) => (
                <TableHead key={k} onClick={() => click(k)}
                  className="cursor-pointer select-none text-right hover:text-foreground">
                  <span className="inline-flex items-center gap-0.5">
                    {l}
                    {sort === k && (asc
                      ? <ArrowUp className="size-3 text-accent" />
                      : <ArrowDown className="size-3 text-accent" />)}
                  </span>
                </TableHead>
              ))}
              <TableHead className="text-right">换手%</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.code} className={`hover:bg-muted/50 ${r.is_me ? "bg-accent/10" : ""}`}>
                <TableCell className="num">
                  <a href={`#/stock/${r.code}`} className="text-accent hover:underline">{r.code}</a>
                </TableCell>
                <TableCell>
                  {r.name}
                  {r.is_me && <Star className="ml-1 inline size-3 fill-accent text-accent" />}
                </TableCell>
                <TableCell className="num text-right">{fmtPrice(r.price)}</TableCell>
                <TableCell className={`num text-right ${(r.pct_chg ?? 0) > 0 ? "text-up" : (r.pct_chg ?? 0) < 0 ? "text-down" : ""}`}>{r.pct_chg == null ? "—" : fmtPct(r.pct_chg)}</TableCell>
                {PEER_METRICS.map(([k]) => (
                  <TableCell key={k} className="num text-right">{fmtM(k, r[k])}</TableCell>
                ))}
                <TableCell className="num text-right">{r.turnover == null ? "—" : r.turnover.toFixed(2)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

