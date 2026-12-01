/** Unit tests for pure logic: indicators, formatting, market phase.
 *  These cover the math the charts depend on — a regression here means
 *  wrong numbers on screen, not just a visual glitch. */
import { describe, expect, it } from "vitest";
import { sma, macd, rsi, boll, toPts } from "../indicators";
import { fmtAmount, fmtPct, isoDate } from "../format";
import { marketPhase } from "../lib/market";
import type { Bar } from "../api";

function bar(date: string, close: number, open = close): Bar {
  return { date, open, high: close, low: close, close, volume: 1000 };
}

function bars(closes: number[]): Bar[] {
  return closes.map((c, i) => bar(`2024-01-${String(i + 1).padStart(2, "0")}`, c));
}

describe("sma", () => {
  it("is null before the window fills, then the running mean", () => {
    const out = sma(bars([1, 2, 3, 4, 5]), 3);
    expect(out[0]).toBeNull();
    expect(out[1]).toBeNull();
    expect(out[2]).toBeCloseTo(2);
    expect(out[3]).toBeCloseTo(3);
    expect(out[4]).toBeCloseTo(4);
  });
  it("handles a window longer than the series", () => {
    expect(sma(bars([1, 2]), 5).every((v) => v === null)).toBe(true);
  });
});

describe("macd", () => {
  it("returns aligned series of the input length", () => {
    const b = bars(Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 5) * 10));
    const m = macd(b);
    expect(m.dif.length).toBe(60);
    expect(m.dea.length).toBe(60);
    expect(m.hist.length).toBe(60);
  });
  it("hist equals dif minus dea where both exist", () => {
    const b = bars(Array.from({ length: 60 }, (_, i) => 100 + i));
    const m = macd(b);
    for (let i = 0; i < 60; i++) {
      if (m.dif[i] != null && m.dea[i] != null && m.hist[i] != null) {
        expect(m.hist[i]!).toBeCloseTo((m.dif[i]! - m.dea[i]!) * 2, 6);
      }
    }
  });
});

describe("rsi", () => {
  it("is 100 for a monotonically rising series", () => {
    const out = rsi(bars(Array.from({ length: 30 }, (_, i) => i + 1)));
    const last = out[out.length - 1];
    expect(last).toBeCloseTo(100, 0);
  });
  it("stays within [0, 100]", () => {
    const b = bars(Array.from({ length: 50 }, (_, i) => 100 + Math.sin(i) * 20));
    for (const v of rsi(b)) {
      if (v != null) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe("boll", () => {
  it("upper >= mid >= lower", () => {
    const b = bars(Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i / 3) * 5));
    const r = boll(b);
    for (let i = 0; i < 40; i++) {
      const u = r.upper[i];
      const m = r.mid[i];
      const l = r.lower[i];
      if (u != null && m != null && l != null) {
        expect(u).toBeGreaterThanOrEqual(m);
        expect(m).toBeGreaterThanOrEqual(l);
      }
    }
  });
});

describe("toPts", () => {
  it("drops nulls and keeps date alignment", () => {
    const b = bars([1, 2, 3]);
    const pts = toPts(b, [null, 2, 3]);
    expect(pts.length).toBe(2);
    expect(pts[0].time).toBe("2024-01-02");
  });
});

describe("format", () => {
  it("fmtPct adds sign and percent", () => {
    expect(fmtPct(1.234)).toBe("+1.23%");
    expect(fmtPct(-2)).toBe("-2.00%");
    expect(fmtPct(null)).toBe("—");
  });
  it("fmtAmount uses yi/wan units", () => {
    expect(fmtAmount(1.5e8)).toContain("亿");
    expect(fmtAmount(2e4)).toContain("万");
    expect(fmtAmount(null)).toBe("—");
  });
  it("isoDate is local, not UTC — the 8am Beijing edge case", () => {
    // 2024-03-05 02:00 in UTC+8 is still the 5th locally but the 4th in UTC
    const d = new Date(2024, 2, 5, 2, 0, 0); // local time construction
    expect(isoDate(d)).toBe("2024-03-05");
  });
});

// times are given as UTC instants; Shanghai is always UTC+8,
// so these expectations hold on machines in any timezone
describe("marketPhase", () => {
  it("is closed on weekends", () => {
    // 2024-03-09 was a Saturday
    expect(marketPhase(new Date(Date.UTC(2024, 2, 9, 2, 30))).live).toBe(false);
  });
  it("lunch break is not live", () => {
    // a Wednesday
    expect(marketPhase(new Date(Date.UTC(2024, 2, 6, 4, 0))).label).toBe("午间休市");
  });
  it("morning session is live", () => {
    expect(marketPhase(new Date(Date.UTC(2024, 2, 6, 2, 0)))).toEqual({ label: "交易中", live: true });
  });
  it("after 15:00 is closed", () => {
    expect(marketPhase(new Date(Date.UTC(2024, 2, 6, 7, 30))).label).toBe("已收盘");
  });
});
