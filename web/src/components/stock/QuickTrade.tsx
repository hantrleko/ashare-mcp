/** Quick paper-trade panel on the stock page. */
import {
  useCallback,
  useEffect,
  useState,
} from "react";
import {
  api,
  type Quote,
} from "../../api";
import {
  Card,
} from "../../components/ui";
import {
  fmtAmount,
  fmtPrice,
} from "../../format";
import {
  useAccount,
} from "../../account";
import {
  NEED_KEY,
  useCanMutate,
} from "../../auth";
import {
  Minus,
  Plus,
} from "lucide-react";
import {
  Button,
} from "@/components/ui/button";
import {
  Input,
} from "@/components/ui/input";
export function QuickTrade({ code, quote, toast, onTraded }: {
  code: string; quote: Quote | null;
  toast: (k: "ok" | "err", t: string) => void;
  onTraded?: () => void;
}) {
  const [shares, setShares] = useState(100);
  const [busy, setBusy] = useState(false);
  const [cash, setCash] = useState<number | null>(null);
  const [sellable, setSellable] = useState(0);
  const price = quote?.price ?? 0;
  const { account } = useAccount();
  const canMutate = useCanMutate();

  const refresh = useCallback(async () => {
    try {
      const [st, pos] = await Promise.all([
        api.paperStatus(account), api.paperPositions(account)]);
      setCash(st.cash);
      const p = pos.data.find((x) => x.code === code);
      setSellable(p?.available ?? 0);
    } catch { /* offline */ }
  }, [code, account]);
  useEffect(() => { refresh(); }, [refresh]);

  const amount = price * shares;
  const fee = Math.max(amount * 0.00025, 5) + amount * 0.00001;
  const maxLots = cash != null && price > 0
    ? Math.floor((cash - 5) / (price * 100 * 1.00026)) : 0;

  const trade = async (side: "buy" | "sell") => {
    setBusy(true);
    try {
      const r = side === "buy"
        ? await api.paperBuy(account, code, shares)
        : await api.paperSell(account, code, shares);
      toast("ok", `${side === "buy" ? "买入" : "卖出"}成交 ${r.code} ${r.shares}股 @ ${r.price}`);
      refresh();
      onTraded?.();
    } catch (e) {
      toast("err", `${side === "buy" ? "买入" : "卖出"}失败：${e instanceof Error ? e.message : e}`);
    } finally { setBusy(false); }
  };

  return (
    <Card title="快捷交易" className="h-fit">
      <div className="space-y-3 text-sm">
        <div className="flex justify-between">
          <span className="text-muted-foreground">现价</span>
          <span className="num">{fmtPrice(price)}</span>
        </div>
        <div>
          <label className="mb-1 block text-muted-foreground">股数（100的倍数）</label>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" className="size-7 shrink-0"
              aria-label="减少100股"
              onClick={() => setShares(Math.max(100, shares - 100))}>
              <Minus className="size-3.5" />
            </Button>
            <Input
              type="number" step={100} min={100} value={shares}
              onChange={(e) => setShares(Math.max(0, Math.floor(Number(e.target.value) / 100) * 100))}
              className="num w-full text-right"
            />
            <Button variant="outline" size="icon" className="size-7 shrink-0"
              aria-label="增加100股"
              onClick={() => setShares(shares + 100)}>
              <Plus className="size-3.5" />
            </Button>
          </div>
        </div>
        <div className="space-y-1 border-t border-line pt-2 text-xs text-muted-foreground">
          <div className="flex justify-between"><span>预估金额</span><span className="num">{fmtAmount(amount)}</span></div>
          <div className="flex justify-between"><span>预估费用(买)</span><span className="num">{fee.toFixed(2)}</span></div>
          <div className="flex justify-between"><span>可买(约)</span><span className="num">{Math.max(0, maxLots)}手</span></div>
          <div className="flex justify-between"><span>可卖(T+1)</span><span className="num">{sellable}股</span></div>
          <div className="flex justify-between"><span>可用现金</span><span className="num">{cash != null ? fmtAmount(cash) : "—"}</span></div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="buy"
            disabled={busy || shares <= 0 || !canMutate}
            title={canMutate ? "" : NEED_KEY}
            onClick={() => trade("buy")}
            className="h-9"
          >
            买入
          </Button>
          <Button variant="sell"
            disabled={busy || shares <= 0 || !canMutate}
            title={canMutate ? "" : NEED_KEY}
            onClick={() => trade("sell")}
            className="h-9"
          >
            卖出
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">模拟盘 · 1手=100股 · T+1 · 涨跌停校验</p>
      </div>
    </Card>
  );
}

/* ---------- tabs ---------- */

