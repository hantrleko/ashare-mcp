/** Number/formatting helpers. A股: 红涨 #ef5350 / 绿跌 #26a69a. */

export const UP = "#ef5350";
export const DOWN = "#26a69a";

export function pctClass(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "text-muted-foreground";
  return v > 0 ? "text-up" : v < 0 ? "text-down" : "text-foreground";
}

export function pctColor(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "#94a3b8";
  return v > 0 ? UP : v < 0 ? DOWN : "#cbd5e1";
}

/** Tailwind class for a signed value — zero stays neutral. */
export function signedClass(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "";
  return v > 0 ? "text-up" : v < 0 ? "text-down" : "text-muted-foreground";
}

export function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v == null || Number.isNaN(v)) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`;
}

export function fmtPrice(v: number | null | undefined, digits = 2): string {
  if (v == null || Number.isNaN(v)) return "—";
  return v.toFixed(digits);
}

export function fmtNum(v: number | null | undefined, digits = 0): string {
  if (v == null || Number.isNaN(v)) return "—";
  return v.toLocaleString("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Drawdown: always non-positive — show without "+" and keep 0 neutral. */
export function fmtDD(v: number | null | undefined, digits = 2): string {
  if (v == null || Number.isNaN(v)) return "—";
  return `${v.toFixed(digits)}%`;
}
export function ddClass(v: number | null | undefined): string {
  return v != null && v < 0 ? "text-down" : "text-foreground";
}

export function fmtSigned(v: number | null | undefined, digits = 0): string {
  if (v == null || Number.isNaN(v)) return "—";
  return `${v >= 0 ? "+" : ""}${fmtNum(v, digits)}`;
}

/** 亿/万 shorthand for amounts. */
export function fmtAmount(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  const a = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (a >= 1e8) return `${sign}${(a / 1e8).toFixed(2)}亿`;
  if (a >= 1e4) return `${sign}${(a / 1e4).toFixed(1)}万`;
  return `${sign}${a.toFixed(0)}`;
}

export function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local (user-timezone) calendar date as YYYY-MM-DD — NOT toISOString(),
 *  which is UTC and wrong before 08:00 in China. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayIso(): string {
  return isoDate(new Date());
}

/** Local calendar date N days ago as YYYY-MM-DD. */
export function daysAgoIso(days: number): string {
  return isoDate(new Date(Date.now() - days * 86400_000));
}

/** Same but compact YYYYMMDD, for backend start/end params. */
export function daysAgoYmd(days: number): string {
  return daysAgoIso(days).replace(/-/g, "");
}
