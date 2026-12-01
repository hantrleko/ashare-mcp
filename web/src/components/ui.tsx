import { useState, type ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";
import { pctClass, fmtPct, fmtPrice } from "../format";

export function Spinner({ label = "加载中…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-8 justify-center text-muted-foreground text-sm">
      <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
      {label}
    </div>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2 py-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-5 animate-pulse rounded bg-panel2" />
      ))}
    </div>
  );
}

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const [expanded, setExpanded] = useState(false);
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  const long = msg.length > 120;
  return (
    <div role="alert"
         className="flex items-start justify-between gap-3 rounded border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger">
      <span className={`min-w-0 break-all ${expanded ? "whitespace-pre-wrap" : "line-clamp-2"}`}>
        数据获取失败：{msg}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {long && (
          <button type="button" onClick={() => setExpanded(!expanded)}
                  className="rounded border border-danger-line px-2 py-0.5 text-xs hover:bg-danger-soft">
            {expanded ? "收起" : "详情"}
          </button>
        )}
        {onRetry && (
          <button type="button" onClick={onRetry}
                  className="rounded border border-danger-line px-2 py-0.5 text-xs hover:bg-danger-soft">
            重试
          </button>
        )}
      </span>
    </div>
  );
}

export function Card({ title, children, className = "", extra }: {
  title?: ReactNode; children: ReactNode; className?: string; extra?: ReactNode;
}) {
  return (
    <section className={`rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm sm:p-5 ${className}`}>
      {(title || extra) && (
        <header className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium tracking-tight text-foreground">{title}</h3>
          {extra}
        </header>
      )}
      {children}
    </section>
  );
}

/** Consistent empty state: centred icon + one line of muted text. */
export function EmptyState({ icon: Icon = Inbox, text, className = "" }: {
  icon?: LucideIcon; text: string; className?: string;
}) {
  return (
    <div className={`flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground ${className}`}>
      <Icon className="size-6" />
      <span>{text}</span>
    </div>
  );
}

export function PctText({ v, className = "" }: { v: number | null | undefined; className?: string }) {
  return <span className={`num ${pctClass(v)} ${className}`}>{fmtPct(v)}</span>;
}

export function PriceText({ v, className = "" }: { v: number | null | undefined; className?: string }) {
  return <span className={`num ${className}`}>{fmtPrice(v)}</span>;
}
