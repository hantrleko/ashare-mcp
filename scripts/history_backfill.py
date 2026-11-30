"""Run the BaoStock history backfill / incremental sync from the CLI.

    uv run python scripts/history_backfill.py

Resumable: re-running only fetches what is missing. Uses the same data
dir as the web app (ASHARE_MCP_DATA_DIR or the default). Do not run while
a web/desktop instance is syncing the same data dir.
"""
from __future__ import annotations

import logging
import sys
import threading
import time


def main() -> None:
    logging.basicConfig(level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s")
    from ashare_mcp.data import history

    job = history.job
    t0 = time.time()
    done = threading.Event()

    def report() -> None:
        while not done.wait(60):
            s = job.state
            logging.info("progress %s %s/%s (%.0f min)", s["phase"],
                         s["done"], s["total"], (time.time() - t0) / 60)

    threading.Thread(target=report, daemon=True).start()
    try:
        counts = job.run_sync()
    finally:
        done.set()
        job.session.logout()
    logging.info("finished in %.1f h: %s", (time.time() - t0) / 3600, counts)
    logging.info("status: %s", history.status())
    sys.exit(1 if counts["failed"] else 0)


if __name__ == "__main__":
    main()
