import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  useParams,
} from "react-router-dom";
import {
  api,
  type Bar,
  type Order,
  type Quote,
} from "../api";
import {
  Card,
  ErrorBanner,
  PctText,
  Skeleton,
} from "../components/ui";
import {
  daysAgoYmd,
  fmtAmount,
  fmtPct,
  fmtPrice,
  fmtSigned,
} from "../format";
import {
  useToast,
} from "../components/Toast";
import {
  useAccount,
} from "../account";
import {
  useApi,
} from "../hooks/useApi";
import {
  Seg,
} from "@/components/ui/tabs";
import {
  PageIntro,
} from "../components/Intro";
import {
  InfoTip,
} from "../components/InfoTip";
import {
  usePageTitle,
} from "../hooks/usePageTitle";
import {
  KChart,
} from "../components/stock/KChart";
import {
  QuickTrade,
} from "../components/stock/QuickTrade";
import {
  FlowTab,
  FinTab,
  StmtTab,
  FactorTab,
  AnnTab,
  PeersTab,
} from "../components/stock/tabs";
type RangeKey = "1y" | "3y" | "5y" | "all";
type Indicator = "none" | "macd" | "rsi";

const RANGES: { k: RangeKey; label: string; days: number | null }[] = [
  { k: "1y", label: "1年", days: 365 },
  { k: "3y", label: "3年", days: 1095 },
  { k: "5y", label: "5年", days: 1825 },
  { k: "all", label: "全部", days: null },
];

export default function Stock() {
  usePageTitle("个股");
  const { code = "" } = useParams();
  const toast = useToast();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [qErr, setQErr] = useState<unknown>(null);
  const [qSrc, setQSrc] = useState("");
  const [period, setPeriod] = useState("daily");
  const [adjust, setAdjust] = useState("qfq");
  const [range, setRange] = useState<RangeKey>("3y");
  const [bars, setBars] = useState<Bar[]>([]);
  const [kErr, setKErr] = useState<unknown>(null);
  const [kLoading, setKLoading] = useState(true);
  const [ind, setInd] = useState<Indicator>("macd");
  const [showBoll, setShowBoll] = useState(false);
  const [legend, setLegend] = useState<Bar | null>(null);
  const [tab, setTab] = useState("flow");
  const { account } = useAccount();
  const [cost, setCost] = useState<number | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ovTick, setOvTick] = useState(0);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const [pos, ord] = await Promise.all([
          api.paperPositions(account), api.paperOrders(account, 200)]);
        if (dead) return;
        const p = pos.data.find((x) => x.code === code);
        setCost(p && p.avg_cost > 0 ? p.avg_cost : null);
        setOrders(ord.data.filter((o) => o.symbol === code));
      } catch {
        if (!dead) { setCost(null); setOrders([]); }
      }
    })();
    return () => { dead = true; };
  }, [code, account, ovTick]);

  // sequence guards: a slow response for an older request (previous stock or
  // earlier poll) must never overwrite fresher state
  const qSeq = useRef(0);
  const kSeq = useRef(0);

  // switching stocks: drop the previous stock's quote immediately so the
  // header never shows stale prices next to the new code
  useEffect(() => {
    setQuote(null);
    setQErr(null);
    setBars([]);
    setKLoading(true);
    setKErr(null);
    setLegend(null);
  }, [code]);

  const loadQuote = useCallback(async () => {
    const seq = ++qSeq.current;
    try {
      const r = await api.quote(code);
      if (seq !== qSeq.current) return;
      setQuote(r.data);
      setQSrc(r.source || "");
      setQErr(null);
    } catch (e) {
      if (seq === qSeq.current) setQErr(e);
    }
  }, [code]);

  const loadKline = useCallback(async () => {
    const seq = ++kSeq.current;
    setKLoading(true);
    try {
      const days = RANGES.find((r) => r.k === range)?.days;
      const start = days ? daysAgoYmd(days) : "";
      const r = await api.kline(code, period, start, "", adjust);
      if (seq !== kSeq.current) return;
      setBars(r.data);
      setKErr(null);
    } catch (e) {
      if (seq !== kSeq.current) return;
      setKErr(e);
      setBars([]);
    } finally {
      if (seq === kSeq.current) setKLoading(false);
    }
  }, [code, period, adjust, range]);

  useApi(`quote:${code}`, async () => {
    await loadQuote();
    return true;
  }, { interval: 30_000 });
  useEffect(() => { loadKline(); }, [loadKline]);

  const pct = quote?.pct_chg ??
    (quote?.price != null && quote?.prev_close
      ? ((quote.price / quote.prev_close) - 1) * 100
      : null);

  return (
    <div className="space-y-4">
      <PageIntro page="stock" />
      {/* header */}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 rounded-lg border border-line bg-panel px-4 py-3">
        <div>
          <div className="text-lg font-semibold">
            {quote?.name || code}
            <span className="num ml-2 text-sm font-normal text-muted-foreground">{code}</span>
          </div>
          <div className="flex items-baseline gap-3">
            <span className={`num text-3xl font-semibold ${pct != null && pct > 0 ? "text-up" : pct != null && pct < 0 ? "text-down" : ""}`}>
              {fmtPrice(quote?.price)}
            </span>
            <PctText v={pct} className="text-lg" />
            <span className={`num text-sm ${pct != null && pct > 0 ? "text-up" : "text-down"}`}>
              {quote?.change != null ? fmtSigned(quote.change, 2) : ""}
            </span>
          </div>
        </div>
        <div className="grid min-w-0 basis-full grid-cols-3 gap-x-4 gap-y-1 text-xs sm:basis-0 sm:flex-1 sm:grid-cols-6 sm:text-sm">
          <Hd label="今开" v={fmtPrice(quote?.open)} />
          <Hd label="最高" v={fmtPrice(quote?.high)} cls="text-up" />
          <Hd label="最低" v={fmtPrice(quote?.low)} cls="text-down" />
          <Hd label="昨收" v={fmtPrice(quote?.prev_close)} />
          <Hd label="成交额" v={fmtAmount(quote?.amount)} />
          <Hd label={<>换手率<InfoTip term="换手率" /></>} v={quote?.turnover != null ? fmtPct(quote.turnover).replace("+", "") : "—"} />
          <Hd label={<>PE(TTM)<InfoTip term="PE(TTM)" /></>} v={quote?.pe_ttm != null ? fmtPrice(quote.pe_ttm, 1) : "—"} />
          <Hd label={<>PB<InfoTip term="PB" /></>} v={quote?.pb != null ? fmtPrice(quote.pb, 2) : "—"} />
        </div>
      </div>
      <div className="text-xs text-muted-foreground">
        数据源 {qSrc || "—"}
        {quote?.note ? ` · ${quote.note}` : ""}
        {quote?.date ? ` · ${quote.date}` : ""}
      </div>
      <ErrorBanner error={qErr} onRetry={loadQuote} />

      <div className="grid gap-4 xl:grid-cols-4">
        <div className="min-w-0 space-y-4 xl:col-span-3">
          {/* chart */}
          <Card>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <Seg
                options={[["daily", "日"], ["weekly", "周"], ["monthly", "月"]]}
                value={period} onChange={setPeriod}
              />
              <Seg
                options={[["qfq", "前复权"], ["hfq", "后复权"], ["", "不复权"]]}
                value={adjust} onChange={setAdjust}
              />
              <InfoTip term="前复权" />
              <Seg
                options={RANGES.map((r) => [r.k, r.label] as [string, string])}
                value={range} onChange={(v) => setRange(v as RangeKey)}
              />
              <span className="mx-1 h-4 w-px bg-line" />
              <Seg
                options={[["none", "无指标"], ["macd", "MACD"], ["rsi", "RSI"]]}
                value={ind} onChange={(v) => setInd(v as Indicator)}
              />
              <button
                type="button"
                aria-pressed={showBoll}
                onClick={() => setShowBoll(!showBoll)}
                className={`rounded border px-2 py-1 ${showBoll ? "border-border bg-panel2 text-foreground" : "border-line text-muted-foreground"}`}
              >
                BOLL
              </button>
              <span className="hidden items-center gap-2 text-[10px] sm:inline-flex" aria-label="均线图例">
                {([["MA5", "#f0b90b"], ["MA20", "#7b7ff2"], ["MA60", "#aab2c0"]] as const).map(([l, c]) => (
                  <span key={l} className="inline-flex items-center gap-1 text-muted-foreground">
                    <span className="inline-block h-0.5 w-3 rounded" style={{ background: c }} />
                    {l}
                  </span>
                ))}
              </span>
              {legend && (
                <span className="num ml-auto text-xs text-muted-foreground">
                  {legend.date} 开{fmtPrice(legend.open)} 高{fmtPrice(legend.high)}{" "}
                  低{fmtPrice(legend.low)} 收{fmtPrice(legend.close)} 量{fmtAmount(legend.volume)}手
                </span>
              )}
            </div>
            {kLoading ? <Skeleton rows={8} /> : (
              <>
                <ErrorBanner error={kErr} onRetry={loadKline} />
                {bars.length > 0 && (
                  <KChart bars={bars} ind={ind} boll={showBoll} onHover={setLegend}
                          cost={cost} orders={orders} />
                )}
              </>
            )}
          </Card>

          {/* tabs */}
          <Card>
            <div className="mb-3 overflow-x-auto">
              <Seg
                options={[["flow", "资金流向"], ["fin", "财务指标"], ["stmt", "三大报表"], ["peers", "同业对比"], ["factor", "因子快照"], ["ann", "公告"]]}
                value={tab} onChange={setTab} btnClassName="px-3 py-1.5 text-sm"
              />
            </div>
            {tab === "flow" && <FlowTab code={code} />}
            {tab === "fin" && <FinTab code={code} />}
            {tab === "stmt" && <StmtTab code={code} />}
            {tab === "peers" && <PeersTab code={code} />}
            {tab === "factor" && <FactorTab code={code} />}
            {tab === "ann" && <AnnTab code={code} />}
          </Card>
        </div>

        <QuickTrade code={code} quote={quote} toast={toast}
                    onTraded={() => setOvTick((t) => t + 1)} />
      </div>
    </div>
  );
}

function Hd({ label, v, cls = "" }: { label: React.ReactNode; v: string; cls?: string }) {
  return (
    <div>
      <div className="text-muted-foreground">{label}</div>
      <div className={`num ${cls}`}>{v}</div>
    </div>
  );
}

/* ---------- main K chart ---------- */

