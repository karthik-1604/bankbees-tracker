"""Build site/data.json for Nippon India ETF Nifty Bank BeES (NSE: BANKBEES) from Yahoo's chart API.

Runs in GitHub Actions only (see .github/workflows/publish.yml). Standard library only. Each series is requested
once; if Yahoo refuses (it often answers cloud servers with HTTP 429), the saved file in snapshot/ is used instead
and the page says the data is a snapshot.
"""
import json
import os
import sys
import time
import urllib.request

SYMBOL = "BANKBEES.NS"
URL = "https://query2.finance.yahoo.com/v8/finance/chart/{sym}?range={rng}&interval={iv}&includePrePost=false"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
SNAP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "snapshot")


def get(rng: str, iv: str, name: str) -> tuple[dict, str]:
    if os.environ.get("SNAPSHOT_ONLY"):
        with open(os.path.join(SNAP, f"{name}.json")) as fh:
            return json.load(fh)["chart"]["result"][0], "snapshot"
    try:
        req = urllib.request.Request(URL.format(sym=SYMBOL, rng=rng, iv=iv), headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.load(resp)["chart"]["result"][0], "live"
    except Exception as exc:  # noqa: BLE001 - fall back to the saved snapshot
        print(f"{name}: live request failed ({exc}); using snapshot")
    with open(os.path.join(SNAP, f"{name}.json")) as fh:
        return json.load(fh)["chart"]["result"][0], "snapshot"


def rows(res: dict) -> list[tuple[int, float, float, float, float, int]]:
    q = res["indicators"]["quote"][0]
    out = []
    for i, ts in enumerate(res.get("timestamp") or []):
        o, h, lo, c, v = (q[k][i] for k in ("open", "high", "low", "close", "volume"))
        if None in (o, h, lo, c):
            continue
        out.append((ts, round(o, 2), round(h, 2), round(lo, 2), round(c, 2), int(v or 0)))
    return out


def clean(daily: list[list]) -> tuple[list[list], list[str]]:
    """Drop rows that are not real sessions, so they never reach the chart or the RSI:
    - placeholders for days without trading: zero volume and open = high = low = close;
    - short runs of bad prices: up to 3 rows whose closes are more than 40% away from the last good close, when the
      close right after them is back within 10% of it (Yahoo has closes near 33 in Dec 2019 between closes near 330)."""
    kept = [r for r in daily if not (r[5] == 0 and r[1] == r[2] == r[3] == r[4])]
    dropped = [r[0] for r in daily if r not in kept]
    out, i = [], 0
    while i < len(kept):
        r, prev = kept[i], (out[-1][4] if out else None)
        if prev and abs(r[4] / prev - 1) > 0.40:
            back = next((j for j in range(i + 1, min(i + 4, len(kept))) if abs(kept[j][4] / prev - 1) < 0.10), None)
            if back is not None:
                dropped += [x[0] for x in kept[i:back]]
                i = back
                continue
        out.append(r)
        i += 1
    return out, sorted(dropped)


def main(path: str) -> None:
    daily_res, s1 = get("10y", "1d", "daily")         # "max" silently returns monthly candles
    intra_res, s2 = get("5d", "5m", "intraday")
    month_res, s3 = get("1mo", "15m", "month15")
    source = "live" if s1 == s2 == s3 == "live" else "snapshot"
    off = int(daily_res["meta"].get("gmtoffset", 19800))

    daily = {}
    for ts, o, h, lo, c, v in rows(daily_res):
        day = time.strftime("%Y-%m-%d", time.gmtime(ts + off))
        daily[day] = [day, o, h, lo, c, v]          # a repeated date keeps the latest row
    daily_list, dropped = clean([daily[d] for d in sorted(daily)])
    intraday = [[ts + off, o, h, lo, c, v] for ts, o, h, lo, c, v in rows(intra_res)]  # times shown as IST
    month15 = [[ts + off, o, h, lo, c, v] for ts, o, h, lo, c, v in rows(month_res)]

    if len(daily_list) < 250:
        sys.exit(f"only {len(daily_list)} daily rows; not publishing")

    m = daily_res["meta"]
    market_time = (m.get("regularMarketTime") or 0) + off
    data = {
        "symbol": "BANKBEES",
        "name": m.get("longName") or "Nippon India ETF Nifty Bank BeES",
        "exchange": m.get("fullExchangeName", "NSE"),
        "currency": m.get("currency", "INR"),
        "price": m.get("regularMarketPrice"),
        "market_time": market_time,
        "high_52w": m.get("fiftyTwoWeekHigh"),
        "low_52w": m.get("fiftyTwoWeekLow"),
        "source": source,
        "dropped_days": dropped,
        "fetched": int(time.time()) + off if source == "live" else market_time,
        "daily": daily_list,
        "intraday": intraday,
        "month15": month15,
    }
    with open(path, "w") as fh:
        json.dump(data, fh, separators=(",", ":"))
    print(f"{source}: daily {len(daily_list)} rows ({daily_list[0][0]} to {daily_list[-1][0]}), "
          f"5m {len(intraday)}, 15m {len(month15)}; dropped {dropped}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "site/data.json")
