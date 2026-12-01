import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type SearchHit } from "../api";

/** Global stock search: debounced dropdown, Enter/arrows select -> /stock/:code. */
export function SearchBox({ onPick, className = "", autoFocus = false }: {
  onPick?: (hit: SearchHit) => void; className?: string; autoFocus?: boolean;
}) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(-1);
  const nav = useNavigate();
  const boxRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const query = q.trim();
    if (!query) { setHits([]); setOpen(false); return; }
    const seq = ++seqRef.current;
    timer.current = setTimeout(async () => {
      try {
        const r = await api.search(query, 8);
        // a slower earlier request must not overwrite newer results
        if (seq !== seqRef.current) return;
        setHits(r.data);
        setOpen(true);
        setIdx(-1);
      } catch {
        if (seq === seqRef.current) setHits([]);
      }
    }, 250);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [q]);

  const pick = (h: SearchHit) => {
    setOpen(false);
    setQ("");
    setHits([]);
    if (onPick) onPick(h);
    else nav(`/stock/${h.code}`);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, hits.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") {
      if (idx >= 0 && hits[idx]) pick(hits[idx]);
      else if (hits.length > 0) pick(hits[0]);
      else if (/^\d{6}$/.test(q.trim())) { setOpen(false); nav(`/stock/${q.trim()}`); }
    } else if (e.key === "Escape") setOpen(false);
  };

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      <input
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls="searchbox-listbox"
        aria-activedescendant={idx >= 0 ? `searchbox-opt-${idx}` : undefined}
        aria-autocomplete="list"
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKey}
        onFocus={() => hits.length && setOpen(true)}
        placeholder="搜索代码 / 名称，如 600519 · 茅台"
        className="w-full rounded border border-line bg-panel2 px-3 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus:border-border"
      />
      {open && hits.length > 0 && (
        <ul id="searchbox-listbox" role="listbox" aria-label="搜索结果" className="absolute z-40 mt-1 w-full overflow-hidden rounded border border-line bg-panel2 shadow-xl">
          {hits.map((h, i) => (
            <li key={h.code} role="option" id={`searchbox-opt-${i}`} aria-selected={i === idx}>
              <button
                onMouseEnter={() => setIdx(i)}
                onClick={() => pick(h)}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${
                  i === idx ? "bg-muted" : ""
                }`}
              >
                <span>
                  <span className="num mr-2 text-muted-foreground">{h.code}</span>
                  {h.name}
                </span>
                <span className="text-xs uppercase text-muted-foreground">{h.market}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
