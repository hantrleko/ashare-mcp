import { useMemo, useState } from "react";
import { CircleHelp, RotateCcw, Search } from "lucide-react";
import { GLOSSARY, FACTOR_TIPS, resetIntros } from "../lib/glossary";
import { Input } from "./ui/input";
import { Dialog } from "./Dialog";

const ALL_TERMS: [string, string][] = [
  ...Object.entries(GLOSSARY),
  ...Object.entries(FACTOR_TIPS).map(([, v]) => {
    const i = v.indexOf("：");
    return i < 0 ? [v, v] as [string, string]
                 : [v.slice(0, i), v.slice(i + 1)] as [string, string];
  }),
];

/** 可搜索术语表面板 + 恢复页面说明。 */
export function GlossaryDialog({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const items = useMemo(
    () => ALL_TERMS.filter(([k, v]) =>
      !q || k.toLowerCase().includes(q.toLowerCase()) ||
      v.toLowerCase().includes(q.toLowerCase())),
    [q]);
  return (
    <Dialog open onClose={onClose} align="top" className="max-w-lg"
      title={
        <span className="flex items-center gap-2">
          <CircleHelp className="size-4 text-accent" />
          术语表
          <span className="relative ml-auto w-48">
            <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="搜索术语…" className="h-7 pl-7 text-xs" />
          </span>
        </span>
      }>
        <div className="-mx-5 max-h-[55vh] space-y-3 overflow-y-auto px-5 py-1">
          {items.map(([k, v]) => (
            <div key={k}>
              <div className="text-sm font-medium text-foreground">{k}</div>
              <div className="text-xs leading-relaxed text-muted-foreground">{v}</div>
            </div>
          ))}
          {!items.length && (
            <p className="py-6 text-center text-xs text-muted-foreground">没有匹配的术语</p>
          )}
        </div>
        <div className="-mx-5 -mb-5 mt-2 border-t border-border px-5 py-2.5">
          <button type="button"
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
            onClick={() => { resetIntros(); onClose(); }}>
            <RotateCcw className="size-3.5" /> 重新显示页面说明
          </button>
        </div>
    </Dialog>
  );
}
