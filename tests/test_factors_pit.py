"""Point-in-time factor tests on a synthetic history DB (no network)."""
import math
from datetime import date, timedelta

import numpy as np
import pytest

from ashare_mcp.data import history as h
from ashare_mcp.research import factors as fx

from test_history import RS, DAILY_F, SNAP_F


def _bdays(a, b):
    d, out = date.fromisoformat(a), []
    while d <= date.fromisoformat(b):
        if d.weekday() < 5:
            out.append(d.isoformat())
        d += timedelta(days=1)
    return out


DATES = _bdays("2015-05-01", "2016-12-30")
N = 30
CODES = [f"sh.6{i:05d}" for i in range(1, N + 1)]
DELIST = "sh.600003"          # delists 2016-06-15
ST = "sh.600002"              # ST from 2016-03-01


def _growth(i):
    return 0.00005 * (i - N / 2)


def _px(i, k):
    return 10 * (1 + _growth(i)) ** k


class World:
    def __init__(self):
        self.logins = 0

    def login(self):
        self.logins += 1
        return RS([], [])

    def logout(self):
        return RS([], [])

    def query_stock_basic(self):
        rows = [[c, c[-6:], "2000-01-01",
                 "2016-06-15" if c == DELIST else "", "1",
                 "0" if c == DELIST else "1"] for c in CODES]
        return RS(["code", "code_name", "ipoDate", "outDate", "type",
                   "status"], rows)

    def query_trade_dates(self, start_date, end_date):
        return RS(["calendar_date", "is_trading_day"],
                  [[d, "1"] for d in DATES if start_date <= d <= end_date])

    def _row(self, c, d, fields):
        i = CODES.index(c) + 1
        k = DATES.index(d)
        px = _px(i, k)
        shares = 1e9 * (N + 1 - i)           # 600001 biggest
        v = {"date": d, "code": c, "close": f"{px:.6f}",
             "volume": f"{shares * 0.01:.0f}",
             "amount": f"{shares * 0.01 * px:.2f}", "turn": "1.000000",
             "tradestatus": "1",
             "isST": "1" if c == ST and d >= "2016-03-01" else "0",
             # EP increasing with i -> cheap stocks grow faster
             "peTTM": f"{100 / i:.4f}", "pbMRQ": "1.5", "psTTM": "2",
             "pcfNcfTTM": "8"}
        return [v.get(f, "") for f in fields]

    def _alive(self, c, d):
        return not (c == DELIST and d > "2016-06-15")

    def query_daily_history_k_AStock(self, date=""):
        return RS(SNAP_F, [self._row(c, date, SNAP_F) for c in CODES
                           if self._alive(c, date)])

    def query_history_k_data_plus(self, code, fields, start_date, end_date,
                                  frequency, adjustflag):
        return RS(DAILY_F, [self._row(code, d, DAILY_F) for d in DATES
                            if start_date <= d <= end_date
                            and self._alive(code, d)])


@pytest.fixture
def built(monkeypatch):
    sess = h._Session(World())
    sess.sleep = lambda s: None
    monkeypatch.setattr(h, "START", "2016-01-01")
    monkeypatch.setattr(h, "_last_complete_day", lambda: "2016-12-30")
    monkeypatch.setattr(h, "_cn_today", lambda: date(2016, 12, 31))
    h.HistoryJob(session=sess).run_sync()
    fx._panel_cache.clear()
    assert h.available()


BASE = {"universe": "top_cap", "universe_size": 25, "freq": "M",
        "quantiles": 5, "start_date": "2016-01-01",
        "end_date": "2016-12-30"}


def test_pit_mode_membership_and_delisting(built):
    r = fx.run_test({**BASE, "factor": "mom_20"})
    assert r["universe"]["mode"] == "pit"
    assert r["universe"]["delisted_in_sample"] == ["600003"]
    assert fx.NOTE_PIT in r["notes"] and fx.NOTE_DELIST in r["notes"]
    assert fx.NOTE_TOP_CAP not in r["notes"]
    # top 25 by cap -> 600001..600025 (ST 600029 and small caps excluded)
    assert all(row["n"] <= 25 for row in r["ic_series"])


def test_ep_factor_positive_ic(built):
    r = fx.run_test({**BASE, "factor": "ep"})
    assert r["rank_ic_summary"]["mean"] > 0.9


def test_valuation_factor_rejected_without_history():
    with pytest.raises(ValueError, match="历史库"):
        fx.run_test({**BASE, "factor": "bp"})


def test_valuation_rejected_for_weekly(built):
    with pytest.raises(ValueError, match="历史库"):
        fx.run_test({**BASE, "factor": "ep", "freq": "W"})


def test_cost_math(built):
    r0 = fx.run_test({**BASE, "factor": "ep"})
    r1 = fx.run_test({**BASE, "factor": "ep", "impact_bps": 10})
    c0, c1 = r0["costs"], r1["costs"]
    assert c0["roundtrip"] == pytest.approx(
        fx.BUY_COST + fx.SELL_COST)
    assert c1["roundtrip"] == pytest.approx(c0["roundtrip"] + 0.002)
    assert c0["top_annual_net"] < c0["top_annual_gross"]
    assert c1["top_annual_net"] < c0["top_annual_net"]
    # period 1 pays the one-way build; later periods pay tau * roundtrip
    # with tau the replaced fraction of the top group (0 <= tau <= 1)
    q = 5
    gross = [p["nav"] for p in r0["quantile_nav"][f"Q{q}"]]
    net = [p["nav"] for p in r0["quantile_nav"][f"Q{q}_net"]]
    assert net[1] == pytest.approx(gross[1] - fx.BUY_COST, abs=1e-5)
    unchanged = 0
    for a, b, c, d in zip(gross[1:], gross[2:], net[1:], net[2:]):
        paid = (b / a) - (d / c)
        assert -1e-5 <= paid <= c0["roundtrip"] + 1e-5
        unchanged += abs(paid) < 1e-5
    assert unchanged >= 1


def test_size_factor_and_lag(built):
    r = fx.run_test({**BASE, "factor": "size"})
    # smaller cap (larger i) grows faster in this world
    assert r["rank_ic_summary"]["mean"] > 0.9
    p = h.panel(["600001"], "2016-01-01", "2016-02-01")
    f = fx.factor_frame("size", p["close_hfq"], p["amount"], p["turn"],
                        {k: p[k] for k in ("pe_ttm", "pb_mrq", "ps_ttm",
                                           "pcf_ttm", "float_cap")})
    cap = p["float_cap"]["600001"]
    assert f["600001"].iloc[1] == pytest.approx(-math.log(cap.iloc[0]))
    assert np.isnan(f["600001"].iloc[0])


def test_pit_off_falls_back(built, monkeypatch):
    called = {}

    def fake_pick(*a):
        called["pick"] = True
        raise ValueError("stop")
    monkeypatch.setattr(fx, "_pick_universe", fake_pick)
    with pytest.raises(ValueError, match="stop"):
        fx.run_test({**BASE, "factor": "mom_20", "pit": False})
    assert called["pick"]


def test_house_preview_pit_includes_value(built):
    from ashare_mcp.trading import house
    bench = [{"date": d, "close": 3000 + k} for k, d in enumerate(DATES)]
    out = house.preview_backtest(
        get_index_kline=lambda s, **kw: (bench, "fake"))
    assert out["universe_mode"] == "pit"
    assert out["value_note"] is None
    assert len(out["series"]["value"]) == len(out["series"]["trend"])
    assert out["latest"]["value"], "value rule picked nothing"
    # PE=100/i <= 15 -> i >= 7; PB 1.5 -> ROE est = 1.5*i -> top picks
    picked = [t["code"] for t in out["latest"]["value"]]
    assert picked[0] == "600030"   # universe is top 300 -> all eligible
    assert "600002" not in picked      # ST at the time
