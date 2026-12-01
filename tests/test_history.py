"""History DB (BaoStock) — fake bs module, no network."""
from datetime import date, timedelta

import pandas as pd
import pytest

from ashare_mcp.data import history as h


class RS:
    def __init__(self, fields, rows, code="0", msg="success"):
        self.fields, self._rows = fields, list(rows)
        self.error_code, self.error_msg = code, msg

    def next(self):
        if self._rows:
            self._cur = self._rows.pop(0)
            return True
        return False

    def get_row_data(self):
        return self._cur


DAILY_F = h._DAILY_FIELDS.split(",")
SNAP_F = ["date", "code", "open", "high", "low", "close", "preclose",
          "volume", "amount", "adjustflag", "turn", "tradestatus",
          "pctChg", "peTTM", "pbMRQ", "psTTM", "pcfNcfTTM", "isST"]


def _bdays(a, b):
    d, out = date.fromisoformat(a), []
    while d <= date.fromisoformat(b):
        if d.weekday() < 5:
            out.append(d.isoformat())
        d += timedelta(days=1)
    return out


DATES = _bdays("2016-01-04", "2016-04-29")

# code: (ipo, out, shares, price, st_from)
WORLD = {
    "sh.600001": ("2000-01-01", "", 1e9, 10.0, None),     # biggest
    "sz.000002": ("2000-01-01", "2016-02-15", 8e8, 10.0, None),  # delists
    "sz.000003": ("2000-01-01", "", 9e8, 10.0, "2016-01-01"),    # ST
    "sh.600004": ("2016-03-01", "", 2e9, 10.0, None),     # new IPO
    "sz.300005": ("2005-01-01", "", 5e8, 10.0, None),
    "sh.000300": ("2005-01-01", "", 0, 0, None),          # index, ignored
}


def _alive(code, d):
    ipo, out, *_ = WORLD[code]
    return ipo <= d and (not out or d <= out)


def _price(code, d):
    base = WORLD[code][3]
    return base * (1 + 0.001 * DATES.index(d))


class FakeBS:
    def __init__(self):
        self.calls = []
        self.fail_next = 0
        self.logins = 0

    def login(self):
        self.logins += 1
        return RS([], [])

    def logout(self):
        return RS([], [])

    def _maybe_fail(self):
        if self.fail_next:
            self.fail_next -= 1
            return RS([], [], code="10002007", msg="网络接收错误。")

    def query_stock_basic(self):
        self.calls.append(("basic",))
        rows = [[c, c[-6:], w[0], w[1], "2" if c == "sh.000300" else "1",
                 "0" if w[1] else "1"] for c, w in WORLD.items()]
        return RS(["code", "code_name", "ipoDate", "outDate", "type",
                   "status"], rows)

    def query_trade_dates(self, start_date, end_date):
        return RS(["calendar_date", "is_trading_day"],
                  [[d, "1"] for d in DATES if start_date <= d <= end_date])

    def _row(self, code, d, fields):
        _ipo, _out, shares, _p, st = WORLD[code]
        px = _price(code, d)
        vol = shares * 0.01
        v = {"date": d, "code": code, "close": f"{px:.4f}",
             "volume": f"{vol:.0f}", "amount": f"{vol * px:.2f}",
             "turn": "1.000000", "tradestatus": "1",
             "isST": "1" if st and d >= st else "0",
             "peTTM": "10.0", "pbMRQ": "1.2", "psTTM": "2.0",
             "pcfNcfTTM": "-5.0"}
        return [v.get(f, "") for f in fields]

    def query_daily_history_k_AStock(self, date=""):
        self.calls.append(("snap", date))
        f = self._maybe_fail()
        if f:
            return f
        rows = [self._row(c, date, SNAP_F) for c in WORLD
                if c != "sh.000300" and _alive(c, date)]
        return RS(SNAP_F, rows)

    def query_history_k_data_plus(self, code, fields, start_date, end_date,
                                  frequency, adjustflag):
        self.calls.append(("hist", code, start_date))
        f = self._maybe_fail()
        if f:
            return f
        assert adjustflag == "1"
        rows = [self._row(code, d, DAILY_F) for d in DATES
                if start_date <= d <= end_date and _alive(code, d)]
        return RS(DAILY_F, rows)


@pytest.fixture
def fake(monkeypatch):
    bs = FakeBS()
    sess = h._Session(bs)
    sess.sleep = lambda s: None
    monkeypatch.setattr(h, "_last_complete_day", lambda: "2016-04-29")
    monkeypatch.setattr(h, "_cn_today", lambda: date(2016, 4, 30))
    return bs, h.HistoryJob(session=sess)


def test_month_ends():
    assert h.month_ends(["2016-01-04", "2016-01-29", "2016-02-01"]) == \
        ["2016-01-29", "2016-02-01"]


def test_bs_code_rejects_bse():
    assert h.bs_code("600519") == "sh.600519"
    assert h.bs_code("300750") == "sz.300750"
    with pytest.raises(ValueError):
        h.bs_code("920982")


def test_backfill_snapshots_members_and_pit_universe(fake):
    bs, job = fake
    c = job.run_sync()
    assert c["snapshots"] == 4 and not c["failed"]
    assert h.available()
    assert h.snapshot_dates() == ["2016-01-29", "2016-02-29",
                                  "2016-03-31", "2016-04-29"]
    # Jan: ST excluded, IPO not listed yet, delisting stock still present
    assert h.universe_as_of("2016-01-29", 10) == ["600001", "000002",
                                                  "300005"]
    # Feb: 000002 delisted (not in snapshot); IPO 600004 not yet listed
    assert h.universe_as_of("2016-02-29", 10) == ["600001", "300005"]
    # Mar 31: IPO listed 30 days -> below MIN_LISTED_DAYS
    assert "600004" not in h.universe_as_of("2016-03-31", 10)
    # mid-month uses the latest month-end snapshot; too old -> empty
    assert h.universe_as_of("2016-02-05", 10) == ["600001", "000002",
                                                  "300005"]
    assert h.universe_as_of("2017-01-01", 10) == []
    # later-delisted stock has its daily series up to delisting
    p = h.panel(["600001", "000002"], "2016-01-01", "2016-04-29")
    s = p["close_hfq"]["000002"].dropna()
    assert s.index.max() == pd.Timestamp("2016-02-15")
    assert h.out_dates(["000002", "600001"]) == {"000002": "2016-02-15"}
    assert set(h.members()) == {"600001", "000002", "300005"}


def test_incremental_is_cheap_and_skips_delisted(fake, monkeypatch):
    bs, job = fake
    monkeypatch.setattr(h, "_last_complete_day", lambda: "2016-03-31")
    job.run_sync(trade_dates=[d for d in DATES if d <= "2016-03-31"])
    bs.calls.clear()
    monkeypatch.setattr(h, "_last_complete_day", lambda: "2016-04-29")
    c = job.run_sync(trade_dates=DATES)
    snaps = [x for x in bs.calls if x[0] == "snap"]
    hists = [x for x in bs.calls if x[0] == "hist"]
    assert snaps == [("snap", "2016-04-29")]
    # only live members, starting the day after their last stored date
    assert sorted(x[1] for x in hists) == ["sh.600001", "sz.300005"]
    assert all(x[2] == "2016-04-01" for x in hists)
    assert c["members_inc"] == 2


def test_resume_after_stop(fake):
    bs, job = fake
    job._stop.set()
    c = job.run_sync()
    assert c["snapshots"] == 0
    job._stop.clear()
    assert job.run_sync()["snapshots"] == 4


def test_relogin_on_network_error(fake):
    bs, job = fake
    bs.fail_next = 2
    job.run_sync()
    assert bs.logins >= 3          # initial + 2 relogins
    assert len(h.snapshot_dates()) == 4


def test_login_gap_enforced(monkeypatch):
    bs = FakeBS()
    sess = h._Session(bs)
    waits = []
    sess.sleep = waits.append
    t = [1000.0]
    sess.clock = lambda: t[0]
    sess._login()
    sess._logged_in = False
    t[0] += 60
    sess._login()
    assert any(abs(w - 240) < 1 for w in waits)


def test_member_failure_recorded_not_fatal(fake, monkeypatch):
    bs, job = fake
    orig = bs.query_history_k_data_plus

    def boom(code, *a, **k):
        if code == "sz.300005":
            return RS([], [], code="10004011", msg="bad code")
        return orig(code, *a, **k)
    bs.query_history_k_data_plus = boom
    c = job.run_sync()
    assert c["failed"] == ["300005"]
    st = h.status()
    assert st["members_failed"] == 1 and st["built"]


def test_status_when_missing():
    st = h.status()
    assert st["built"] is False and st["snapshots"] == 0
    assert not h.available()


def test_provisional_month_end_replaced(fake, monkeypatch):
    bs, job = fake
    monkeypatch.setattr(h, "_last_complete_day", lambda: "2016-04-15")
    job.run_sync(trade_dates=[d for d in DATES if d <= "2016-04-15"])
    assert h.snapshot_dates()[-1] == "2016-04-15"
    monkeypatch.setattr(h, "_last_complete_day", lambda: "2016-04-29")
    job.run_sync(trade_dates=DATES)
    assert h.snapshot_dates()[-2:] == ["2016-03-31", "2016-04-29"]


def test_scheduler_history_update_gate(monkeypatch):
    from datetime import datetime
    from ashare_mcp.web import scheduler as sch
    started = []
    monkeypatch.setattr(h.job, "start", lambda: started.append(1) or True)
    monkeypatch.setattr(h, "available", lambda: True)
    sch._state.pop("last_history_date", None)
    assert not sch._maybe_history_update(datetime(2026, 11, 30, 17, 0))
    assert not sch._maybe_history_update(datetime(2026, 11, 29, 19, 0))  # Sun
    assert sch._maybe_history_update(datetime(2026, 11, 30, 18, 40))
    assert not sch._maybe_history_update(datetime(2026, 11, 30, 20, 0))
    monkeypatch.setattr(h, "available", lambda: False)
    sch._state.pop("last_history_date", None)
    assert not sch._maybe_history_update(datetime(2026, 12, 1, 19, 0))
    assert started == [1]


def test_history_api(monkeypatch):
    from fastapi.testclient import TestClient
    from ashare_mcp.web import api, scheduler as sch
    c = TestClient(api.app)
    st = c.get("/api/history/status").json()
    assert st["built"] is False and "can_sync" in st
    monkeypatch.setattr(sch, "status", lambda: {"enabled": False})
    assert c.post("/api/history/backfill").status_code == 409
    monkeypatch.setattr(sch, "status", lambda: {"enabled": True})
    monkeypatch.setattr(h.job, "start", lambda: True)
    assert c.post("/api/history/backfill").json()["started"] is True
    assert c.post("/api/history/stop").status_code == 200


def test_member_fetch_starts_200_days_before_first_membership(fake):
    bs, job = fake
    job.run_sync()
    starts = {x[1]: x[2] for x in bs.calls if x[0] == "hist"}
    # first membership 2016-01-29 -> 2015-07-13, not WARM_START
    assert starts["sh.600001"] == "2015-07-13"
    assert h.members()["600001"] == "2016-01-29"
