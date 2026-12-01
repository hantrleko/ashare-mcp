"""Point-in-time history DB backed by BaoStock.

Layout (``data_dir()/history.db`` — NOT a disposable cache: a rebuild
takes hours):

- ``securities``  every SH/SZ A-share incl. delisted (ipo/out dates).
- ``snapshot``    whole-market rows on each month-end trading day since
                  2016 (one ``query_daily_history_k_AStock`` call each).
                  Used to pick the universe *as it was* on that date.
- ``daily``       full daily series (hfq close, valuation, ST, ...) for
                  every stock that was ever in the top ``MEMBER_TOP`` by
                  float cap at some snapshot — incl. later-delisted ones.

BaoStock is a single global TCP session (not thread-safe), its recv loop
never times out, and it reportedly throttles >~90 req/min and frequent
logins. All calls go through ``_Session``: one lock, paced requests, a
patched recv with timeouts, relogin with a >=5 min login gap.
Beijing-exchange codes are not supported by BaoStock and are excluded.
"""
from __future__ import annotations

import logging
import math
import sqlite3
import threading
import time
import zlib
from datetime import date, datetime, timedelta
from typing import Any, Callable, Iterable

import pandas as pd

from ..config import data_dir

log = logging.getLogger(__name__)

START = "2016-01-01"          # first snapshot month
WARM_START = "2015-05-01"     # daily series warm-up for 120-day factors
MEMBER_TOP = 300              # members = ever top-N by float cap
MIN_LISTED_DAYS = 90          # calendar days (~60 trading days)
SNAP_MAX_GAP = 10             # universe_as_of: snapshot must be <= N days old
PACE_SEC = 0.7                # ~85 req/min
LOGIN_GAP_SEC = 300
RECV_TIMEOUT = 90.0
MAX_TRIES = 4
UPDATE_AFTER = "18:30"        # BaoStock publishes the day's data in the evening

_DAILY_FIELDS = ("date,code,close,volume,amount,turn,tradestatus,isST,"
                 "peTTM,pbMRQ,psTTM,pcfNcfTTM")

_DDL = """
CREATE TABLE IF NOT EXISTS securities(
  code TEXT PRIMARY KEY, name TEXT, ipo_date TEXT, out_date TEXT,
  status INTEGER) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS snapshot(
  date TEXT, code TEXT, close REAL, float_cap REAL, turn REAL,
  tradestatus INTEGER, is_st INTEGER, pe_ttm REAL, pb_mrq REAL,
  PRIMARY KEY(date, code)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS daily(
  code TEXT, date TEXT, close_hfq REAL, amount REAL, turn REAL,
  float_cap REAL, tradestatus INTEGER, is_st INTEGER, pe_ttm REAL,
  pb_mrq REAL, ps_ttm REAL, pcf_ttm REAL,
  PRIMARY KEY(code, date)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sync_meta(
  code TEXT PRIMARY KEY, last_date TEXT, synced_at TEXT, error TEXT
  ) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
"""


class Blacklisted(RuntimeError):
    pass


# ---------------------------------------------------------------- storage

def db_path():
    return data_dir() / "history.db"


def _conn() -> sqlite3.Connection:
    conn = sqlite3.connect(db_path(), timeout=30)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript(_DDL)
    return conn


def _meta_get(conn, k: str) -> str | None:
    row = conn.execute("SELECT v FROM meta WHERE k=?", (k,)).fetchone()
    return row[0] if row else None


def _meta_set(conn, k: str, v: str) -> None:
    conn.execute("INSERT OR REPLACE INTO meta VALUES(?,?)", (k, v))


def _num(v: Any) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def _code6(bs_code: str) -> str:
    return bs_code.split(".")[-1]


def _is_a_share(bs_code: str) -> bool:
    return bs_code.startswith(("sh.60", "sh.68", "sz.00", "sz.30"))


def bs_code(code6: str) -> str:
    code6 = str(code6)[-6:]
    if code6.startswith(("60", "68")):
        return f"sh.{code6}"
    if code6.startswith(("00", "30")):
        return f"sz.{code6}"
    raise ValueError(f"BaoStock 不支持该代码: {code6}（北交所/B股不在历史库内）")


# ---------------------------------------------------------------- session

def _patched_send_msg(msg: str):
    """baostock.util.socketutil.send_msg with a recv timeout and EOF check
    (the original loops forever on a dropped connection)."""
    import baostock.common.contants as cons
    import baostock.common.context as context
    sock = getattr(context, "default_socket", None)
    if sock is None:
        return None
    try:
        sock.settimeout(RECV_TIMEOUT)
        sock.sendall(bytes(msg + "\n", encoding="utf-8"))
        buf = b""
        while not buf.endswith(b"<![CDATA[]]>\n"):
            chunk = sock.recv(65536)
            if not chunk:
                return None
            buf += chunk
        head = bytes.decode(buf[:cons.MESSAGE_HEADER_LENGTH])
        parts = head.split(cons.MESSAGE_SPLIT)
        if parts[1] in cons.COMPRESSED_MESSAGE_TYPE_TUPLE:
            n = int(parts[2])
            body = zlib.decompress(
                buf[cons.MESSAGE_HEADER_LENGTH:cons.MESSAGE_HEADER_LENGTH + n])
            return head + bytes.decode(body)
        return bytes.decode(buf)
    except (OSError, ValueError, zlib.error) as e:
        log.warning("baostock recv failed: %s", e)
        return None


class _Session:
    """Serialised, paced, self-healing BaoStock session."""

    def __init__(self, bs_module=None) -> None:
        self._bs = bs_module
        self._lock = threading.RLock()
        self._logged_in = False
        self._last_req = 0.0
        self.sleep: Callable[[float], None] = time.sleep
        self.clock: Callable[[], float] = time.time

    @property
    def bs(self):
        if self._bs is None:
            import baostock as bs
            import baostock.util.socketutil as su
            su.send_msg = _patched_send_msg
            self._bs = bs
        return self._bs

    def _login(self) -> None:
        with _conn() as conn:
            last = float(_meta_get(conn, "last_login") or 0)
        wait = LOGIN_GAP_SEC - (self.clock() - last)
        if last and wait > 0:
            log.info("baostock: waiting %.0fs before re-login", wait)
            self.sleep(wait)
        lg = self.bs.login()
        with _conn() as conn:
            _meta_set(conn, "last_login", str(self.clock()))
        if lg.error_code == "10001011":
            raise Blacklisted("BaoStock 拒绝了本机 IP（黑名单）")
        if lg.error_code != "0":
            raise RuntimeError(f"BaoStock 登录失败: {lg.error_code} "
                               f"{lg.error_msg}")
        self._logged_in = True

    def logout(self) -> None:
        with self._lock:
            if self._logged_in:
                try:
                    self.bs.logout()
                except Exception:
                    pass
                self._logged_in = False

    def query(self, fn_name: str, *args, **kwargs) -> pd.DataFrame:
        with self._lock:
            last_err = ""
            for attempt in range(MAX_TRIES):
                if not self._logged_in:
                    self._login()
                wait = PACE_SEC - (self.clock() - self._last_req)
                if wait > 0:
                    self.sleep(wait)
                self._last_req = self.clock()
                rs = getattr(self.bs, fn_name)(*args, **kwargs)
                if rs.error_code == "0":
                    rows = []
                    while rs.next():
                        rows.append(rs.get_row_data())
                    return pd.DataFrame(rows, columns=rs.fields)
                last_err = f"{rs.error_code} {rs.error_msg}"
                if rs.error_code == "10001011":
                    raise Blacklisted(last_err)
                if not (rs.error_code.startswith("10002")
                        or rs.error_code == "10001001"):
                    raise RuntimeError(f"BaoStock {fn_name}: {last_err}")
                log.warning("baostock %s failed (%s), relogin %d/%d",
                            fn_name, last_err, attempt + 1, MAX_TRIES)
                self._logged_in = False
            raise RuntimeError(f"BaoStock {fn_name} 多次失败: {last_err}")


_session = _Session()


# ---------------------------------------------------------------- sync

def _cn_today() -> date:
    from . import calendar as cal
    return cal._cn_now().date()


def _last_complete_day() -> str:
    """Latest date whose BaoStock data should be published."""
    from . import calendar as cal
    now = cal._cn_now()
    d = now.date()
    if now.strftime("%H:%M") < UPDATE_AFTER:
        d -= timedelta(days=1)
    return d.isoformat()


def month_ends(trade_dates: Iterable[str]) -> list[str]:
    last: dict[str, str] = {}
    for d in sorted(trade_dates):
        last[d[:7]] = d
    return sorted(last.values())


def _sync_securities(sess: _Session) -> int:
    df = sess.query("query_stock_basic")
    df = df[(df["type"] == "1") & df["code"].map(_is_a_share)]
    with _conn() as conn:
        conn.executemany(
            "INSERT OR REPLACE INTO securities VALUES(?,?,?,?,?)",
            [(_code6(r.code), r.code_name, r.ipoDate or None,
              r.outDate or None, int(r.status or 0))
             for r in df.itertuples()])
        _meta_set(conn, "securities_at", datetime.now().isoformat())
    return len(df)


def _snapshot_rows(df: pd.DataFrame) -> list[tuple]:
    out = []
    for r in df.itertuples():
        if not _is_a_share(r.code):
            continue
        close, vol, turn = _num(r.close), _num(r.volume), _num(r.turn)
        cap = (vol / (turn / 100) * close
               if close and vol and turn and turn > 0 else None)
        out.append((r.date, _code6(r.code), close, cap, turn,
                    int(r.tradestatus or 0), int(r.isST or 0),
                    _num(r.peTTM), _num(r.pbMRQ)))
    return out


def _sync_snapshot(sess: _Session, d: str) -> int:
    df = sess.query("query_daily_history_k_AStock", date=d)
    rows = _snapshot_rows(df)
    if not rows:
        raise RuntimeError(f"{d} 快照为空")
    with _conn() as conn:
        conn.executemany(
            "INSERT OR REPLACE INTO snapshot VALUES(?,?,?,?,?,?,?,?,?)", rows)
    return len(rows)


def _daily_rows(df: pd.DataFrame) -> list[tuple]:
    out = []
    for r in df.itertuples():
        amount, turn = _num(r.amount), _num(r.turn)
        cap = amount / (turn / 100) if amount and turn and turn > 0 else None
        out.append((_code6(r.code), r.date, _num(r.close), amount, turn,
                    cap, int(r.tradestatus or 0), int(r.isST or 0),
                    _num(r.peTTM), _num(r.pbMRQ), _num(r.psTTM),
                    _num(r.pcfNcfTTM)))
    return out


MEMBER_WARM_DAYS = 200        # history kept before a stock's first membership


def _sync_member(sess: _Session, code: str, since: str | None,
                 end: str, first: str | None = None) -> int:
    if since:
        start = (date.fromisoformat(since) + timedelta(days=1)).isoformat()
    else:
        start = WARM_START
        if first:
            start = max(start, (date.fromisoformat(first) - timedelta(
                days=MEMBER_WARM_DAYS)).isoformat())
    n = 0
    if start <= end:
        df = sess.query("query_history_k_data_plus", bs_code(code),
                        _DAILY_FIELDS, start_date=start, end_date=end,
                        frequency="d", adjustflag="1")
        rows = _daily_rows(df)
        n = len(rows)
    with _conn() as conn:
        if n:
            conn.executemany(
                "INSERT OR REPLACE INTO daily VALUES"
                "(?,?,?,?,?,?,?,?,?,?,?,?)", rows)
        last = conn.execute("SELECT MAX(date) FROM daily WHERE code=?",
                            (code,)).fetchone()[0]
        conn.execute("INSERT OR REPLACE INTO sync_meta VALUES(?,?,?,NULL)",
                     (code, last or end, datetime.now().isoformat()))
    return n


def members() -> dict[str, str]:
    """Union of top-MEMBER_TOP (PIT-filtered) over all snapshots,
    mapped to the first snapshot date each stock qualified."""
    with _conn() as conn:
        dates = [r[0] for r in conn.execute(
            "SELECT DISTINCT date FROM snapshot ORDER BY date")]
    out: dict[str, str] = {}
    for d in dates:
        for c in universe_as_of(d, MEMBER_TOP):
            out.setdefault(c, d)
    return out


# ---------------------------------------------------------------- job

class HistoryJob:
    """Background backfill / incremental update (resumable)."""

    def __init__(self, session: _Session | None = None) -> None:
        self.session = session or _session
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()
        self.state: dict[str, Any] = {"state": "idle", "phase": "",
                                      "done": 0, "total": 0, "error": None,
                                      "started_at": None,
                                      "finished_at": None}

    def running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def start(self) -> bool:
        if self.running():
            return False
        self._stop.clear()
        self.state.update(state="running", phase="securities", done=0,
                          total=0, error=None,
                          started_at=datetime.now().isoformat(
                              timespec="seconds"), finished_at=None)
        self._thread = threading.Thread(target=self._run, daemon=True,
                                        name="ashare-history")
        self._thread.start()
        return True

    def stop(self) -> None:
        self._stop.set()

    def _step(self, phase: str, total: int) -> None:
        self.state.update(phase=phase, done=0, total=total)

    def run_sync(self, trade_dates: list[str] | None = None) -> dict:
        """Do all missing work; returns counts. Raises on fatal errors."""
        sess = self.session
        counts = {"snapshots": 0, "members_full": 0, "members_inc": 0,
                  "failed": []}
        end = _last_complete_day()
        with _conn() as conn:
            sec_at = _meta_get(conn, "securities_at")
        if not sec_at or sec_at[:10] < (_cn_today()
                                        - timedelta(days=7)).isoformat():
            self._step("securities", 1)
            _sync_securities(sess)
        if trade_dates is None:
            td = sess.query("query_trade_dates", start_date=START,
                            end_date=end)
            trade_dates = list(td[td["is_trading_day"] == "1"]["calendar_date"])
        trade_dates = [d for d in trade_dates if START <= d <= end]
        snaps = month_ends(trade_dates)
        with _conn() as conn:
            have = {r[0] for r in conn.execute(
                "SELECT DISTINCT date FROM snapshot")}
            # a running month's provisional "month-end" is superseded once
            # a later trading day of the same month is available
            stale = [d for d in have if d not in snaps
                     and any(s[:7] == d[:7] and s > d for s in snaps)]
            for d in stale:
                conn.execute("DELETE FROM snapshot WHERE date=?", (d,))
            have -= set(stale)
            _meta_set(conn, "last_trade_date", max(trade_dates)
                      if trade_dates else "")
        missing = [d for d in snaps if d not in have]
        self._step("snapshots", len(missing))
        for d in missing:
            if self._stop.is_set():
                return counts
            _sync_snapshot(sess, d)
            counts["snapshots"] += 1
            self.state["done"] += 1
        mem = members()
        with _conn() as conn:
            synced = dict(conn.execute(
                "SELECT code, last_date FROM sync_meta"
                " WHERE error IS NULL"))
            outs = dict(conn.execute(
                "SELECT code, out_date FROM securities"))
        latest = max(trade_dates) if trade_dates else end
        todo = [c for c in mem
                if synced.get(c) is None
                or (synced[c] < latest
                    and not (outs.get(c) and outs[c] <= synced[c]))]
        self._step("members", len(todo))
        for c in todo:
            if self._stop.is_set():
                return counts
            try:
                _sync_member(sess, c, synced.get(c), end, mem[c])
                key = "members_inc" if synced.get(c) else "members_full"
                counts[key] += 1
            except Blacklisted:
                raise
            except Exception as e:  # keep going; record per-code failure
                log.warning("history member %s failed: %s", c, e)
                counts["failed"].append(c)
                with _conn() as conn:
                    conn.execute(
                        "INSERT OR REPLACE INTO sync_meta VALUES(?,?,?,?)",
                        (c, synced.get(c), datetime.now().isoformat(),
                         str(e)[:200]))
            self.state["done"] += 1
        with _conn() as conn:
            _meta_set(conn, "built", "1")
            _meta_set(conn, "synced_through", latest)
        return counts

    def _run(self) -> None:
        try:
            counts = self.run_sync()
            self.state.update(
                state="stopped" if self._stop.is_set() else "done",
                last=counts)
        except Exception as e:  # noqa: BLE001 - surfaced in status
            log.exception("history sync failed")
            self.state.update(state="error", error=str(e))
        finally:
            self.session.logout()
            self.state["finished_at"] = datetime.now().isoformat(
                timespec="seconds")


job = HistoryJob()


def retry_failed() -> None:
    with _conn() as conn:
        conn.execute("DELETE FROM sync_meta WHERE error IS NOT NULL")


# ---------------------------------------------------------------- queries

def available() -> bool:
    """History DB built (at least one full sync)."""
    if not db_path().exists():
        return False
    with _conn() as conn:
        return _meta_get(conn, "built") == "1"


def status() -> dict[str, Any]:
    out: dict[str, Any] = {"job": dict(job.state), "built": False,
                           "snapshots": 0, "first": None, "last": None,
                           "members": 0, "members_synced": 0,
                           "members_failed": 0, "synced_through": None,
                           "size_mb": 0.0, "exchange_note":
                           "不含北交所（BaoStock 不支持）"}
    if not db_path().exists():
        return out
    with _conn() as conn:
        n, first, last = conn.execute(
            "SELECT COUNT(DISTINCT date), MIN(date), MAX(date)"
            " FROM snapshot").fetchone()
        ok = conn.execute("SELECT COUNT(*) FROM sync_meta"
                          " WHERE error IS NULL").fetchone()[0]
        bad = conn.execute("SELECT COUNT(*) FROM sync_meta"
                           " WHERE error IS NOT NULL").fetchone()[0]
        out.update(built=_meta_get(conn, "built") == "1", snapshots=n,
                   first=first, last=last, members_synced=ok,
                   members_failed=bad,
                   synced_through=_meta_get(conn, "synced_through"))
    size = sum(p.stat().st_size for p in db_path().parent.glob(
        "history.db*") if p.is_file())
    out["size_mb"] = round(size / 1e6, 1)
    return out


def snapshot_dates() -> list[str]:
    with _conn() as conn:
        return [r[0] for r in conn.execute(
            "SELECT DISTINCT date FROM snapshot ORDER BY date")]


def universe_as_of(d: str, n: int, max_gap: int = SNAP_MAX_GAP
                   ) -> list[str]:
    """Top-n by float cap on the latest snapshot <= d (PIT filters:
    trading that day, not ST that day, listed >= MIN_LISTED_DAYS)."""
    d = str(d)[:10]
    with _conn() as conn:
        row = conn.execute("SELECT MAX(date) FROM snapshot WHERE date<=?",
                           (d,)).fetchone()
        s = row[0] if row else None
        if not s or (date.fromisoformat(d) - date.fromisoformat(s)).days \
                > max_gap:
            return []
        cutoff = (date.fromisoformat(s)
                  - timedelta(days=MIN_LISTED_DAYS)).isoformat()
        return [r[0] for r in conn.execute(
            "SELECT s.code FROM snapshot s JOIN securities c USING(code)"
            " WHERE s.date=? AND s.tradestatus=1 AND s.is_st=0"
            " AND s.float_cap>0 AND c.ipo_date<=?"
            " ORDER BY s.float_cap DESC LIMIT ?", (s, cutoff, int(n)))]


PANEL_FIELDS = ("close_hfq", "amount", "turn", "float_cap", "tradestatus",
                "is_st", "pe_ttm", "pb_mrq", "ps_ttm", "pcf_ttm")


def panel(codes: list[str], start: str, end: str,
          fields: Iterable[str] = PANEL_FIELDS) -> dict[str, pd.DataFrame]:
    """Wide frames (dates x codes) from the daily table."""
    fields = [f for f in fields if f in PANEL_FIELDS]
    codes = list(dict.fromkeys(str(c)[-6:] for c in codes))
    frames = []
    with _conn() as conn:
        for i in range(0, len(codes), 500):
            chunk = codes[i:i + 500]
            q = ("SELECT code, date, " + ", ".join(fields)
                 + " FROM daily WHERE date>=? AND date<=? AND code IN ("
                 + ",".join("?" * len(chunk)) + ")")
            frames.append(pd.read_sql_query(q, conn,
                                            params=[start, end, *chunk]))
    df = pd.concat(frames) if frames else pd.DataFrame(
        columns=["code", "date", *fields])
    df["date"] = pd.to_datetime(df["date"])
    out = {}
    for f in fields:
        w = df.pivot(index="date", columns="code", values=f).sort_index()
        out[f] = w.reindex(columns=[c for c in codes if c in w.columns])
    return out


def out_dates(codes: Iterable[str]) -> dict[str, str]:
    codes = list(codes)
    if not codes:
        return {}
    with _conn() as conn:
        rows = conn.execute(
            "SELECT code, out_date FROM securities WHERE out_date IS NOT NULL"
            " AND code IN (" + ",".join("?" * len(codes)) + ")", codes)
        return {c: d for c, d in rows if d}


def names(codes: Iterable[str]) -> dict[str, str]:
    codes = list(codes)
    if not codes:
        return {}
    with _conn() as conn:
        return dict(conn.execute(
            "SELECT code, name FROM securities WHERE code IN ("
            + ",".join("?" * len(codes)) + ")", codes))
