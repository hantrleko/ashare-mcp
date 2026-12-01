/** /factor — single-factor / composite backtests via the job API. */
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { HistogramSeries, LineSeries } from "lightweight-charts";
import {
  api, type FactorInfo, type FactorJobIn, type FactorJobState,
  type FactorResult, type HistoryStatus,
} from "../api";
import { Card, EmptyState, ErrorBanner, Spinner } from "../components/ui";
import { useChart, useSeriesEffect } from "../components/chart";
import { useApi } from "../hooks/useApi";
import { ComparePanel, addSnap, loadSnaps, snapshotOf, type CompareSnap } from "../components/FactorCompare";
import { KEYS } from "../lib/storage";
import { Field, M, inp, toDay } from "../components/bt_shared";
import { DOWN, UP, fmtPct, signedClass, isoDate, todayIso } from "../format";
import { Database, FlaskConical, Minus, Plus } from "lucide-react";
import { cssVar } from "../theme";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { PageIntro } from "../components/Intro";
import { InfoTip } from "../components/InfoTip";
import { PrewarmLine } from "./Home";
import { FACTOR_TIPS } from "../lib/glossary";
import { usePageTitle } from "../hooks/usePageTitle";

/** Ordered quantile scale — Q1..Qq colours plus an accent slot for the
 *  old purple series (now read from the theme). */
const PALETTE = ["#8b93a7", "#5b8def", "__accent__", "#c084fc", "#f472b6",
  "#fb923c", "#facc15", "#4ade80", "#38bdf8", "#f87171"];

function defStart(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 3);
  return isoDate(d);
}

export default function Factor() {
  usePageTitle("因子研究");
  const [sp, setSp] = useSearchParams();
  const initCodes = (sp.get("codes") || "").split(",").filter(Boolean);
  const [factors, setFactors] = useState<FactorInfo[]>([]);
  const [mode, setMode] = useState<"single" | "composite">("single");
  const [factor, setFactor] = useState(sp.get("factor") || "mom_20");
  const [comp, setComp] = useState<{ factor: string; sign: number }[]>([]);
  const [universe, setUniverse] = useState(
    sp.get("pool") || (initCodes.length >= 20 ? "custom" : "top_cap"));
  const [size, setSize] = useState(Number(sp.get("n")) || 100);
  const [symbols, setSymbols] = useState(initCodes.join(","));
  const [start, setStart] = useState(sp.get("start") || defStart());
  const [end, setEnd] = useState(sp.get("end") || todayIso());
  const [freq, setFreq] = useState(sp.get("freq") || "M");
  const [q, setQ] = useState(Number(sp.get("q")) || 5);
  const [impact, setImpact] = useState(0);
  const [hist, setHist] = useState<HistoryStatus | null>(null);
  const [job, setJob] = useState<FactorJobState | null>(null);
  const [snaps, setSnaps] = useState<CompareSnap[]>(() => loadSnaps());
  const [err, setErr] = useState<unknown>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    api.factorList().then((r) => setFactors(r.data)).catch(setErr);
    // resume the last job when returning to the page — results survive
    // navigation even though the local state was unmounted
    try {
      const last = sessionStorage.getItem(KEYS.factorJob);
      if (last) {
        api.factorJob(last).then((j) => {
          if (j.state !== "failed") {
            setJob(j);
            if (j.state === "queued" || j.state === "running") poll(last);
          }
        }).catch(() => {});
      }
    } catch { /* private mode */ }
    return () => { if (timer.current) window.clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const symList = symbols.split(/[,\s]+/).filter(Boolean);
  const body: FactorJobIn = {
    factor,
    composite: mode === "composite" && comp.length ? comp : null,
    universe,
    universe_size: size,
    symbols: universe === "custom" ? symList : null,
    start_date: start, end_date: end, freq, quantiles: q,
    impact_bps: impact,
  };
  const pitReady = !!hist?.built && universe === "top_cap"
    && freq === "M" && size <= 300;
  const needsHist = (id: string) =>
    factors.find((f) => f.id === id)?.needs === "history";
  const usesHist = mode === "composite"
    ? comp.some((c) => needsHist(c.factor)) : needsHist(factor);

  const poll = (id: string) => {
    api.factorJob(id).then((j) => {
      setJob(j);
      if (j.state === "queued" || j.state === "running") {
        timer.current = window.setTimeout(() => poll(id), 2000);
      }
    }).catch(setErr);
  };

  const submit = () => {
    setErr(null); setJob(null);
    // mirror the run into the URL — the page becomes shareable/bookmarkable
    const params: Record<string, string> = {
      factor, pool: universe, n: String(size), start, end, freq, q: String(q),
    };
    if (symbols.trim()) params.codes = symbols.trim();
    setSp(params, { replace: true });
    api.factorSubmit(body).then((r) => {
      try { sessionStorage.setItem(KEYS.factorJob, r.job_id); } catch { /* */ }
      setJob({ job_id: r.job_id, state: "queued",
               progress: { loaded: 0, total: 0, stage: "queued" },
               error: null, result: null });
      poll(r.job_id);
    }).catch(setErr);
  };

  const running = job && (job.state === "queued" || job.state === "running");
  const res = job?.result ?? null;
  const validCustom = universe !== "custom"
    || (symList.length >= 20 && symList.length <= 300);

  return (
    <div className="space-y-4">
      <PageIntro page="factor" />
      <PrewarmLine />
      <HistoryCard onStatus={setHist} />
      <Card title="因子检验" extra={
        <span className="text-xs text-muted-foreground">截面 IC · 分位组合 · 多空</span>}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="模式">
            <select className={inp} value={mode}
              onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="single">单因子</option>
              <option value="composite">复合因子</option>
            </select>
          </Field>
          {mode === "single" ? (
            <Field label="因子">
              <select className={inp} value={factor}
                onChange={(e) => setFactor(e.target.value)}>
                {factors.map((f) => (
                  <option key={f.id} value={f.id}
                    disabled={f.needs === "history" && !hist?.built}>
                    {f.name}{f.needs === "history" && !hist?.built
                      ? "（需历史库）" : ""}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <div className="col-span-2 sm:col-span-3">
              <Label>复合因子（点击 +/− 加入）</Label>
              <div className="flex flex-wrap gap-1.5">
                {factors.map((f) => (
                  <span key={f.id} className="inline-flex items-center gap-0.5 rounded-md border border-border px-1.5 py-0.5 text-xs">
                    {f.name}<InfoTip term={f.id} label={f.name} text={FACTOR_TIPS[f.id]} />
                    <button className="cursor-pointer p-0.5 text-up hover:bg-up/15 rounded" title="正向" aria-label={`正向加入 ${f.name}`}
                      onClick={() => setComp([...comp, { factor: f.id, sign: 1 }])}><Plus className="size-3" /></button>
                    <button className="cursor-pointer p-0.5 text-down hover:bg-down/15 rounded" title="负向" aria-label={`负向加入 ${f.name}`}
                      onClick={() => setComp([...comp, { factor: f.id, sign: -1 }])}><Minus className="size-3" /></button>
                  </span>
                ))}
              </div>
              {comp.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {comp.map((c, i) => (
                    <button key={i}
                      onClick={() => setComp(comp.filter((_, j) => j !== i))}
                      className="rounded bg-panel2 px-1.5 py-0.5 text-xs text-foreground"
                      title="点击移除">
                      {c.sign > 0 ? "+" : "−"}
                      {factors.find((f) => f.id === c.factor)?.name ?? c.factor}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {mode === "single" && (
            <div className="col-span-2 self-end pb-1 text-xs text-muted-foreground">
              {factors.find((f) => f.id === factor)?.desc}
              {" "}<InfoTip term={factor} label={factors.find((f) => f.id === factor)?.name} text={FACTOR_TIPS[factor]} />
            </div>
          )}
          <Field label="股票池">
            <select className={inp} value={universe}
              onChange={(e) => setUniverse(e.target.value)}>
              <option value="top_cap">市值前 N</option>
              <option value="custom">自定义代码</option>
            </select>
          </Field>
          {universe === "top_cap" ? (
            <Field label={`前 N = ${size}`}>
              <input type="range" min={20} max={300} step={10} value={size}
                onChange={(e) => setSize(+e.target.value)} className="w-full" />
            </Field>
          ) : (
            <Field label={`代码（${symList.length}，20–300，逗号分隔）`}>
              <input className={inp} value={symbols}
                onChange={(e) => setSymbols(e.target.value)}
                placeholder="600519,000858,..." />
            </Field>
          )}
          <Field label="开始">
            <input type="date" className={inp} value={start}
              onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="结束">
            <input type="date" className={inp} value={end}
              onChange={(e) => setEnd(e.target.value)} />
          </Field>
          <Field label="调仓频率">
            <select className={inp} value={freq}
              onChange={(e) => setFreq(e.target.value)}>
              <option value="M">月度</option>
              <option value="W">周度</option>
            </select>
          </Field>
          <Field label={<>冲击成本 = {impact} bp（单边）<InfoTip term="交易成本" /></>}>
            <input type="range" min={0} max={50} step={5} value={impact}
              onChange={(e) => setImpact(+e.target.value)} className="w-full" />
          </Field>
          <Field label={`分组数 = ${q}`}>
            <input type="range" min={3} max={10} value={q}
              onChange={(e) => setQ(+e.target.value)} className="w-full" />
          </Field>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <Button onClick={submit} disabled={!!running || !validCustom
            || (mode === "composite" && comp.length === 0)
            || (usesHist && !pitReady)}
            className="px-4">
            {running ? "运行中…" : "开始检验"}
          </Button>
          <Button variant="outline" disabled={!!running}
            onClick={() => {
              setMode("single"); setFactor("mom_20"); setUniverse("top_cap");
              setSize(100); setStart("2022-01-01");
              setEnd(todayIso());
              setErr(null); setJob(null);
              api.factorSubmit({
                factor: "mom_20", composite: null,
                universe: "top_cap", universe_size: 100, symbols: null,
                start_date: "2022-01-01",
                end_date: todayIso(),
                freq, quantiles: q,
              }).then((r) => {
                setJob({ job_id: r.job_id, state: "queued",
                         progress: { loaded: 0, total: 0, stage: "queued" },
                         error: null, result: null });
                poll(r.job_id);
              }).catch(setErr);
            }}>
            示例：市值前100 · 20日动量
          </Button>
          {running && (
            <div className="flex-1">
              <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                <span>{job!.progress.stage === "kline"
                  ? `加载K线 ${job!.progress.loaded}/${job!.progress.total}`
                  : { queued: "排队中", universe: "构建股票池",
                      factor: "计算因子", test: "截面检验" }[job!.progress.stage]
                    ?? job!.progress.stage}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-muted">
                <div className="h-full bg-accent transition-all"
                  style={{ width: job!.progress.total
                    ? `${(job!.progress.loaded / job!.progress.total) * 100}%`
                    : "5%" }} />
              </div>
            </div>
          )}
        </div>
        {usesHist && !pitReady && (
          <div className="mt-2 text-xs text-warning">
            估值类因子需要历史库，且只支持“市值前 N（≤300）· 月度调仓”。
          </div>
        )}
        {job?.state === "failed" && (
          <div className="mt-3 rounded border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
            {job.error}
          </div>
        )}
      </Card>
      <ErrorBanner error={err} />
      {!res && !running && !job && (
        <Card>
          <EmptyState icon={FlaskConical}
            text="选择因子与股票池后开始检验。K线首次加载较慢（每只股票约 1 秒），同一股票池的后续检验会走缓存。" />
        </Card>
      )}
      {running && !res && <Spinner label="计算中（后台任务）" />}
      {res && <Results res={res} snaps={snaps} setSnaps={setSnaps} />}
    </div>
  );
}

function Results({ res, snaps, setSnaps }: {
  res: FactorResult;
  snaps: CompareSnap[];
  setSnaps: (s: CompareSnap[]) => void;
}) {
  const rs = res.rank_ic_summary;
  const lsAnn = res.quantile_annual["LS"];
  const topQ = `Q${Math.max(...Object.keys(res.quantile_annual)
    .filter((k) => k.startsWith("Q")).map((k) => +k.slice(1)))}`;
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        <M label={<>RankIC 均值<InfoTip term="RankIC" /></>} v={fmtNum4(rs.mean)}
          cls={signedClass(rs.mean)} />
        <M label={<>RankIC IR<InfoTip term="ICIR" /></>} v={fmtNum4(rs.icir)}
          cls={signedClass(rs.icir)} />
        <M label={<>t 值<InfoTip term="t值" /></>} v={fmtNum4(rs.t)}
          cls={signedClass(rs.t)} />
        <M label={<>IC&gt;0 占比<InfoTip term="IC" /></>}
          v={rs.pos_ratio == null ? "—"
          : `${(rs.pos_ratio * 100).toFixed(0)}%`} />
        <M label={<>IC 均值<InfoTip term="IC" /></>} v={fmtNum4(res.ic_summary.mean)}
          cls={signedClass(res.ic_summary.mean)} />
        <M label={<>多空年化<InfoTip term="多空收益" /><InfoTip term="年化" /></>}
          v={fmtPct(lsAnn == null ? null : lsAnn * 100)}
          cls={signedClass(lsAnn)} />
        <M label={<>头部组换手<InfoTip term="换手率" /></>}
          v={res.top_turnover == null ? "—"
          : `${(res.top_turnover * 100).toFixed(1)}%`} />
      </div>
      <div className="mt-2 text-xs text-muted-foreground">
        股票池 {res.universe.count} 只
        {res.universe.dropped.length > 0 &&
          `（剔除 ${res.universe.dropped.length} 只不足${130}根K线：${res.universe.dropped.join(" ")}）`}
        {" · "}有效调仓日 {res.dates_used.length}
        {res.dates_dropped_small.length > 0 &&
          ` · 样本不足剔除 ${res.dates_dropped_small.length} 期`}
        {" · "}选股方式：
        {res.universe.mode === "pit"
          ? <>按当时市值<InfoTip term="按时点选股" />
              {` · 期间退市 ${res.universe.delisted_in_sample?.length ?? 0} 只`}</>
          : <>按今天市值<InfoTip term="幸存者偏差" /></>}
      </div>
      {res.costs && <CostCard res={res} topQ={topQ} />}

      <Card title={<>RankIC（柱）与累计 RankIC（线）<InfoTip term="RankIC" /></>}>
        <RankICChart res={res} />
      </Card>
      <Card title={<>分位组合净值（Q1 因子最低 · LS = {topQ}−Q1）<InfoTip term="分组净值" /></>}>
        <NavChart res={res} />
      </Card>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card title={<>分组年化收益<InfoTip term="年化" /></>}>
          <BarChart data={Object.entries(res.quantile_annual)
            .map(([k, v]) => ({ label: k === "LS" ? `LS(${topQ}−Q1)` : k,
                                v: v == null ? 0 : v * 100 }))} />
        </Card>
        <Card title={<>IC 衰减（RankIC 均值 × 前第 L 期）<InfoTip term="IC衰减" /></>}>
          <BarChart data={res.ic_decay.map((d) => ({
            label: `L${d.lag}`,
            v: d.rank_ic_mean == null ? 0 : d.rank_ic_mean * 100,
          }))} suffix="%" />
        </Card>
      </div>
      <Card>
        <div className="rounded border border-warning-line bg-warning-soft px-3 py-2 text-xs leading-6 text-warning">
          {res.notes.map((n, i) => <div key={i}>· {n}</div>)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => exportIcCsv(res)}>
            导出 IC 序列 CSV
          </Button>
          <Button variant="outline" size="sm"
            disabled={snaps.length >= 3}
            title={snaps.length >= 3 ? "最多收藏 3 组，先移除一组" : "收藏本次结果用于对比"}
            onClick={() => setSnaps(addSnap(snapshotOf(res)))}>
            收藏对比（{snaps.length}/3）
          </Button>
        </div>
      </Card>
      {snaps.length > 0 && (
        <Card title="结果对比（最多 3 组）">
          <ComparePanel snaps={snaps} onChange={setSnaps} />
        </Card>
      )}
    </>
  );
}

function CostCard({ res, topQ }: { res: FactorResult; topQ: string }) {
  const c = res.costs!;
  const pct = (v: number | null) => fmtPct(v == null ? null : v * 100);
  return (
    <Card title={<>扣费前后对比<InfoTip term="交易成本" /></>}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <M label={`${topQ} 年化（扣费前）`} v={pct(c.top_annual_gross)}
          cls={signedClass(c.top_annual_gross)} />
        <M label={`${topQ} 年化（扣费后）`} v={pct(c.top_annual_net)}
          cls={signedClass(c.top_annual_net)} />
        <M label="多空年化（扣费前）" v={pct(c.ls_annual_gross)}
          cls={signedClass(c.ls_annual_gross)} />
        <M label="多空年化（扣费后）" v={pct(c.ls_annual_net)}
          cls={signedClass(c.ls_annual_net)} />
        <M label={`${topQ} 每期平均成本`}
          v={c.top_avg_cost == null ? "—" : `${(c.top_avg_cost * 100).toFixed(3)}%`} />
      </div>
      <div className="mt-2 text-xs text-muted-foreground">
        双边费率 {(c.roundtrip * 100).toFixed(3)}%（含冲击成本 {c.impact_bps} bp×2）
      </div>
    </Card>
  );
}

const PHASES: Record<string, string> = {
  securities: "股票列表", snapshots: "月末全市场快照", members: "成分股日线",
};

/** BaoStock 历史库：状态、启动/停止回填。 */
function HistoryCard({ onStatus }: { onStatus: (s: HistoryStatus) => void }) {
  const [err, setErr] = useState<unknown>(null);
  const { data: st, reload } = useApi("history-status",
    () => api.historyStatus(), { interval: 15_000, marketAware: false });
  useEffect(() => { if (st) onStatus(st); }, [st, onStatus]);
  const load = reload;
  if (!st) return null;
  const j = st.job;
  const running = j.state === "running";
  return (
    <Card title={<span className="inline-flex items-center gap-1.5">
      <Database className="size-4" aria-hidden />历史库（按时点选股 · 估值因子）
      <InfoTip term="按时点选股" /></span>}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span>状态：{running ? "同步中"
          : st.built ? "已就绪" : st.snapshots ? "未完成" : "未建立"}</span>
        {st.snapshots > 0 && <span>月末快照 {st.snapshots} 个（{st.first} ~ {st.last}）</span>}
        {st.members_synced > 0 && <span>成分股日线 {st.members_synced} 只
          {st.members_failed > 0 && `，失败 ${st.members_failed} 只`}</span>}
        {st.synced_through && <span>截至 {st.synced_through}</span>}
        {st.size_mb > 0 && <span>{st.size_mb} MB</span>}
        <span>{st.exchange_note}</span>
      </div>
      {running && (
        <div className="mt-2">
          <div className="mb-1 text-xs text-muted-foreground">
            {PHASES[j.phase] ?? j.phase} {j.done}/{j.total}
          </div>
          <div className="h-1.5 overflow-hidden rounded bg-muted">
            <div className="h-full bg-accent transition-all"
              style={{ width: j.total ? `${(j.done / j.total) * 100}%` : "5%" }} />
          </div>
        </div>
      )}
      {j.state === "error" && j.error && (
        <div className="mt-2 text-xs text-danger">上次同步失败：{j.error}</div>
      )}
      {!st.built && !running && (
        <p className="mt-2 text-xs text-muted-foreground">
          首次建库从 BaoStock 拉取 2016 年起每个月末的全市场快照，以及曾进入流通市值前 300 的股票的日线（含已退市），约需数小时，可随时停止、下次接着跑；之后每个交易日 18:30 后自动增量更新。
        </p>
      )}
      <div className="mt-2 flex gap-2">
        {running ? (
          <Button variant="outline" size="sm"
            onClick={() => api.historyStop().then(load).catch(setErr)}>停止</Button>
        ) : (
          <Button variant="outline" size="sm" disabled={!st.can_sync}
            title={st.can_sync ? "" : "另一个进程负责同步"}
            onClick={() => api.historyBackfill().then(load).catch(setErr)}>
            {st.built ? "立即同步" : st.snapshots ? "继续建库" : "开始建库"}
          </Button>
        )}
      </div>
      <ErrorBanner error={err} />
    </Card>
  );
}

const fmtNum4 = (v: number | null | undefined) =>
  v == null || Number.isNaN(v) ? "—" : v.toFixed(4);

function RankICChart({ res }: { res: FactorResult }) {
  const { ref, chart } = useChart({ height: 260 });
  useSeriesEffect(chart, (c) => {
    const hist = c.addSeries(HistogramSeries, { title: "RankIC" });
    hist.setData(res.ic_series.map((r) => ({
      time: toDay(r.date),
      value: r.rank_ic == null ? 0 : r.rank_ic,
      color: (r.rank_ic ?? 0) >= 0 ? UP : DOWN,
    })));
    let cum = 0;
    const line = c.addSeries(LineSeries, {
      color: "#facc15", lineWidth: 2, title: "累计",
      priceScaleId: "left",
    });
    c.priceScale("left").applyOptions({ visible: true });
    line.setData(res.ic_series.map((r) => ({
      time: toDay(r.date),
      value: (cum += r.rank_ic ?? 0),
    })));
    c.timeScale().fitContent();
  }, [res]);
  return <div ref={ref} className="w-full min-w-0 overflow-hidden" />;
}

function NavChart({ res }: { res: FactorResult }) {
  const { ref, chart } = useChart({ height: 300 });
  useSeriesEffect(chart, (c) => {
    Object.entries(res.quantile_nav).forEach(([k, pts], i) => {
      const isLS = k === "LS";
      // LS in foreground colour so it stays visible in both themes
      const s = c.addSeries(LineSeries, {
        color: isLS ? cssVar("--color-foreground") : PALETTE[i % PALETTE.length] === "__accent__"
          ? cssVar("--color-accent") : PALETTE[i % PALETTE.length],
        lineWidth: isLS ? 2 : 1,
        lineStyle: isLS ? 2 : 0,
        title: k,
      });
      s.setData(pts.map((p) => ({ time: toDay(p.date), value: p.nav })));
    });
    c.timeScale().fitContent();
  }, [res]);
  return <div ref={ref} className="w-full min-w-0 overflow-hidden" />;
}

function BarChart({ data, suffix = "%" }:
  { data: { label: string; v: number }[]; suffix?: string }) {
  const max = Math.max(...data.map((d) => Math.abs(d.v)), 1e-9);
  return (
    <div className="space-y-1.5 py-1">
      {data.map((d) => (
        <div key={d.label} className="flex items-center gap-2 text-xs">
          <span className="w-16 shrink-0 text-right text-muted-foreground">
            {d.label}</span>
          <div className="relative h-4 flex-1 rounded bg-panel2">
            <div className="absolute top-0 h-full rounded"
              style={{
                left: d.v >= 0 ? "50%" : `${50 - (Math.abs(d.v) / max) * 50}%`,
                width: `${(Math.abs(d.v) / max) * 50}%`,
                background: d.v >= 0 ? UP : DOWN,
              }} />
            <div className="absolute left-1/2 top-0 h-full w-px bg-line" />
          </div>
          <span className={`num w-16 shrink-0 ${signedClass(d.v)}`}>
            {d.v.toFixed(2)}{suffix}
          </span>
        </div>
      ))}
    </div>
  );
}

function exportIcCsv(res: FactorResult) {
  const head = "date,ic,rank_ic,n";
  const rows = res.ic_series.map((r) =>
    `${r.date},${r.ic ?? ""},${r.rank_ic ?? ""},${r.n}`);
  const blob = new Blob(["﻿" + [head, ...rows].join("\n")],
    { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `factor_ic_${res.params.factor ?? "x"}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
