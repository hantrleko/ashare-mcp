/** Top-bar paper-account switcher: dropdown + create-account modal. */
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api";
import { useAccount } from "../account";
import { useToast } from "./Toast";
import { fmtAmount } from "../format";
import { ChevronDown, Plus } from "lucide-react";
import { NEED_KEY, useCanMutate } from "../auth";
import { Dialog } from "./Dialog";

export function AccountSwitcher() {
  const { account, accounts, setAccount, refresh } = useAccount();
  const canMutate = useCanMutate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const cur = accounts.find((a) => a.id === account);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => { refresh().catch(() => {}); setOpen(!open); }}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded border border-line bg-panel px-2.5 py-1.5 text-sm text-foreground hover:bg-panel2"
        title="切换模拟账户"
      >
        <span className="hidden text-muted-foreground sm:inline">账户</span>
        <span className="max-w-16 truncate text-foreground sm:max-w-24">
          {cur?.name ?? account}
        </span>
        <ChevronDown className="size-3 text-muted-foreground" />
      </button>
      {open && (
        <div role="menu" aria-label="模拟账户"
             onKeyDown={(e) => {
               if (e.key === "Escape") { e.stopPropagation(); setOpen(false); }
               if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                 e.preventDefault();
                 const items = [...(e.currentTarget.querySelectorAll("button"))]
                   .filter((b) => !b.disabled);
                 const cur = items.indexOf(document.activeElement as HTMLButtonElement);
                 const next = e.key === "ArrowDown"
                   ? (cur + 1) % items.length
                   : (cur - 1 + items.length) % items.length;
                 items[next]?.focus();
               }
             }}
             className="absolute right-0 top-full z-40 mt-1 w-64 overflow-hidden rounded-lg border border-line bg-panel shadow-xl">
          {accounts.map((a) => (
            <button
              key={a.id}
              role="menuitemradio"
              aria-checked={a.id === account}
              onClick={() => { setAccount(a.id); setOpen(false); }}
              className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-panel2 ${
                a.id === account ? "bg-panel2 text-foreground" : "text-foreground"
              }`}
            >
              <span className="truncate">{a.name}
                <span className="ml-1.5 text-xs text-muted-foreground">{a.id}</span>
              </span>
              <span className="num text-xs text-muted-foreground">
                {a.last_equity != null ? fmtAmount(a.last_equity) : "—"}
              </span>
            </button>
          ))}
          <button
            onClick={() => { setOpen(false); setModal(true); }}
            disabled={!canMutate}
            title={canMutate ? "" : NEED_KEY}
            className="w-full border-t border-line px-3 py-2 text-left text-sm text-up hover:bg-panel2 disabled:opacity-40"
          >
            <Plus className="inline size-3.5 -translate-y-px" /> 新建账户
          </button>
        </div>
      )}
      {modal && <CreateModal onClose={() => setModal(false)} toast={toast} />}
    </div>
  );
}

function CreateModal({ onClose, toast }: {
  onClose: () => void;
  toast: (k: "ok" | "err", t: string) => void;
}) {
  const { setAccount, refresh } = useAccount();
  const [name, setName] = useState("");
  const [capital, setCapital] = useState("1000000");
  const [id, setId] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr("");
    if (!name.trim()) { setErr("请输入账户名称"); return; }
    const cap = Number(capital);
    if (!Number.isFinite(cap) || cap <= 0) { setErr("初始资金必须为正数"); return; }
    setBusy(true);
    try {
      const acc = await api.accountCreate(name.trim(), cap, id.trim() || undefined);
      await refresh();
      setAccount(acc.id);
      toast("ok", `已创建账户「${acc.name}」`);
      onClose();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title="新建模拟账户" className="max-w-xs">
        <label className="mb-2 block text-xs text-muted-foreground">
          名称 <span className="text-up">*</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)}
                 className="mt-1 w-full rounded border border-line bg-panel2 px-2 py-1.5 text-sm text-foreground outline-none focus:border-border" />
        </label>
        <label className="mb-2 block text-xs text-muted-foreground">
          初始资金
          <input value={capital} onChange={(e) => setCapital(e.target.value)}
                 inputMode="decimal"
                 className="num mt-1 w-full rounded border border-line bg-panel2 px-2 py-1.5 text-sm text-foreground outline-none focus:border-border" />
        </label>
        <label className="mb-3 block text-xs text-muted-foreground">
          账户 ID（可选，留空自动生成；a-z 0-9 _ - 最长32位）
          <input value={id} onChange={(e) => setId(e.target.value)}
                 className="mt-1 w-full rounded border border-line bg-panel2 px-2 py-1.5 text-sm text-foreground outline-none focus:border-border" />
        </label>
        {err && <div className="mb-2 text-xs text-up">{err}</div>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose}
                  className="rounded border border-line px-3 py-1.5 text-sm text-muted-foreground hover:bg-panel2">
            取消
          </button>
          <button onClick={submit} disabled={busy}
                  className="rounded bg-up/90 px-3 py-1.5 text-sm text-white hover:bg-up disabled:opacity-50">
            {busy ? "创建中…" : "创建"}
          </button>
        </div>
    </Dialog>
  );
}
