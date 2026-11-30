"""Step-0 spike: is BaoStock good enough for a point-in-time history DB?

Run:  uv run --with baostock==0.9.4 python scripts/spike_baostock.py
Writes only to a temp dir; prints a report.
"""
from __future__ import annotations

import json
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

import socket

socket.setdefaulttimeout(60)  # baostock's recv loop has no timeout

import baostock as bs
import pandas as pd

FIELDS = ("date,code,close,volume,amount,turn,tradestatus,isST,"
          "peTTM,pbMRQ,psTTM,pcfNcfTTM")


def rs_df(rs) -> pd.DataFrame:
    if rs.error_code != "0":
        raise RuntimeError(f"{rs.error_code} {rs.error_msg}")
    rows = []
    while rs.next():
        rows.append(rs.get_row_data())
    return pd.DataFrame(rows, columns=rs.fields)


_last = [0.0]


def _pace() -> None:
    # other projects report ~90 req/min as the safe ceiling
    wait = 0.7 - (time.time() - _last[0])
    if wait > 0:
        time.sleep(wait)
    _last[0] = time.time()


def hist(code: str, start="2016-01-01", end="", adjust="1") -> pd.DataFrame:
    _pace()
    df = rs_df(bs.query_history_k_data_plus(
        code, FIELDS, start_date=start, end_date=end, frequency="d",
        adjustflag=adjust))
    for c in ("close", "volume", "amount", "turn", "peTTM", "pbMRQ",
              "psTTM", "pcfNcfTTM"):
        df[c] = pd.to_numeric(df[c], errors="coerce")
    return df


def section(t: str) -> None:
    print(f"\n==== {t} ====", flush=True)


def main() -> None:
    lg = bs.login()
    print("login", lg.error_code, lg.error_msg)
    out: dict = {}

    section("1. speed (full 2016- history per stock)")
    codes = ["sh.600519", "sz.000001", "sh.601318", "sz.300750",
             "sh.688981", "sz.002594", "sh.600036", "sz.000858"]
    ts = []
    for c in codes:
        t0 = time.time()
        df = hist(c)
        ts.append(time.time() - t0)
        print(f"{c}: {len(df)} rows {ts[-1]:.2f}s")
    per = sum(ts) / len(ts)
    out["sec_per_stock"] = per
    t0 = time.time()
    hist("sh.600519", start="2026-11-20")
    out["sec_incremental"] = time.time() - t0
    print(f"avg {per:.2f}s/stock -> 5300 stocks ~ {5300 * per / 3600:.1f} h;"
          f" incremental query {out['sec_incremental']:.2f}s")

    section("2. field start years (600000, listed 1999)")
    df = hist("sh.600000", start="2006-01-01")
    for f in ("turn", "peTTM", "pbMRQ", "psTTM", "pcfNcfTTM", "isST"):
        s = df[df[f].astype(str).str.strip() != ""]
        s = s[pd.notna(s[f])]
        print(f"{f}: first non-empty {s['date'].min() if len(s) else None}")

    section("3. securities list incl. delisted")
    basic = rs_df(bs.query_stock_basic())
    stocks = basic[basic["type"] == "1"]
    print("type=1 stocks:", len(stocks), "| delisted:",
          (stocks["status"] == "0").sum())
    print(stocks[stocks["status"] == "0"].sort_values("outDate").tail(5)
          .to_string(index=False))
    out["n_stocks"] = int(len(stocks))
    out["n_delisted"] = int((stocks["status"] == "0").sum())

    section("4. delisted stock history")
    dl = stocks[(stocks["status"] == "0") & (stocks["outDate"] >= "2018-01-01")]
    for c in list(dl["code"].head(3)) + ["sz.000033", "sh.600145"]:
        try:
            d = hist(c)
            info = stocks[stocks["code"] == c]
            od = info["outDate"].iloc[0] if len(info) else "?"
            print(f"{c} outDate={od}: {len(d)} rows "
                  f"{d['date'].min() if len(d) else '-'}..{d['date'].max() if len(d) else '-'}"
                  f" isST days={(d['isST'] == '1').sum() if len(d) else 0}"
                  f" last pe={d['peTTM'].iloc[-1] if len(d) else None}")
        except Exception as e:
            print(c, "ERR", e)

    section("5. ST / suspension flags (000004)")
    d = hist("sz.000004", start="2024-01-01")
    print("isST:", d["isST"].value_counts().to_dict(),
          "tradestatus:", d["tradestatus"].value_counts().to_dict())

    section("6. look-ahead check: peTTM around period end vs pubDate")
    for code in ("sh.600519", "sz.000001"):
        # report dates via profit data with pubDate
        for year, q in ((2024, 4), (2025, 1), (2025, 2), (2025, 3)):
            p = rs_df(bs.query_profit_data(code=code, year=year, quarter=q))
            if p.empty:
                continue
            stat, pub = p["statDate"].iloc[0], p["pubDate"].iloc[0]
            d = hist(code, start=str(pd.Timestamp(stat) - pd.Timedelta(days=10))[:10],
                     end=str(pd.Timestamp(pub) + pd.Timedelta(days=6))[:10])
            d["eps_impl"] = d["close"] / d["peTTM"]  # hfq close/pe ~ TTM eps * adj
            # use raw close for implied TTM earnings per share
            raw = hist(code, start=d["date"].min(), end=d["date"].max(),
                       adjust="3")
            raw["eps_ttm"] = (raw["close"] / raw["peTTM"]).round(4)
            chg = raw[raw["eps_ttm"].diff().abs() > 1e-3]
            print(f"{code} {year}Q{q} statDate={stat} pubDate={pub} "
                  f"EPS-TTM change dates: {list(chg['date'])}")
            out.setdefault("lookahead", []).append(
                {"code": code, "stat": stat, "pub": pub,
                 "change_dates": list(chg["date"])})

    section("7. float-cap approximation vs tencent snapshot")
    sample = ["sh.600519", "sz.000001", "sh.601318", "sz.300750",
              "sh.600036", "sz.000858", "sh.601988", "sz.002415",
              "sh.600900", "sz.000333", "sh.601899", "sh.600030",
              "sz.002594", "sh.688981", "sh.601012", "sz.300059",
              "sh.600276", "sz.000725", "sh.601166", "sz.002475"]
    approx = {}
    for c in sample:
        d = hist(c, start="2026-11-01", adjust="3")
        d = d[d["tradestatus"] == "1"]
        r = d.iloc[-1]
        approx[c] = {"date": r["date"],
                     "shares": r["volume"] / (r["turn"] / 100),
                     "vwap": r["amount"] / r["volume"], "close": r["close"]}
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
    try:
        from ashare_mcp.data import tencent
        q = tencent.fetch_quotes([c.replace(".", "") for c in sample])
        errs = []
        for row in q.itertuples():
            c = row._prefixed[:2] + "." + row._prefixed[2:]
            if c not in approx or not row.float_mkt_cap or not row.price:
                continue
            # compare float share counts (prices differ across days)
            t_shares = row.float_mkt_cap / row.price
            a = approx[c]
            e_sh = a["shares"] / t_shares - 1
            # cap used for ranking = shares * vwap vs shares * close
            e_px = a["vwap"] / a["close"] - 1
            errs.append((c, round(e_sh * 100, 2), round(e_px * 100, 2)))
        print("share-count err % vs tencent, vwap-vs-close %:", errs)
        out["cap_err"] = errs
    except Exception as e:
        print("tencent compare failed:", repr(e))
        print("approx (yuan):", json.dumps(approx, default=str)[:1500])

    section("8. db size extrapolation (40 stocks)")
    tmp = Path(tempfile.mkdtemp()) / "h.db"
    conn = sqlite3.connect(tmp)
    conn.execute("""CREATE TABLE daily(code TEXT, date TEXT, close_hfq REAL,
      vwap REAL, amount REAL, volume REAL, turn REAL, tradestatus INTEGER,
      is_st INTEGER, pe_ttm REAL, pb_mrq REAL, ps_ttm REAL, pcf_ttm REAL,
      PRIMARY KEY(code, date)) WITHOUT ROWID""")
    pick = stocks[stocks["status"] == "1"]["code"]
    pick = pick[pick.str.startswith(("sh.6", "sz.0", "sz.3"))].sample(
        40, random_state=1)
    rows = 0
    t0 = time.time()
    for c in pick:
        d = hist(c)
        recs = [(r.code, r.date, r.close, (r.amount / r.volume) if r.volume else None,
                 r.amount, r.volume, r.turn, int(r.tradestatus or 0),
                 int(r.isST or 0), r.peTTM, r.pbMRQ, r.psTTM, r.pcfNcfTTM)
                for r in d.itertuples()]
        conn.executemany("INSERT INTO daily VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                         recs)
        rows += len(recs)
    conn.commit()
    conn.execute("VACUUM")
    conn.close()
    size = tmp.stat().st_size
    print(f"40 stocks: {rows} rows {size / 1e6:.1f} MB in {time.time() - t0:.0f}s"
          f" -> 5300 stocks ~ {size / 40 * 5300 / 1e9:.2f} GB")
    out["mb_per_stock"] = size / 40 / 1e6

    section("8b. whole-market daily query for an old date (delisted included?)")
    _pace()
    t0 = time.time()
    d = rs_df(bs.query_daily_history_k_AStock(date="2018-06-01"))
    gone = set(stocks[stocks["status"] == "0"]["code"])
    print(f"2018-06-01: {len(d)} rows in {time.time() - t0:.0f}s; "
          f"later-delisted present: {len(set(d['code']) & gone)}")
    out["daily_all_sec"] = time.time() - t0
    section("9. BSE rejected?")
    try:
        d = hist("bj.920982", start="2026-11-01")
        print("bj rows:", len(d))
    except Exception as e:
        print("bj ERR", e)

    bs.logout()
    print("\nSUMMARY", json.dumps(out, default=str, ensure_ascii=False)[:3000])


if __name__ == "__main__":
    main()
