"""Fetch Nippon India ETF Nifty Bank BeES (NSE: BANKBEES) prices from Yahoo's chart API and write site/data.json.

Runs in GitHub Actions only (see .github/workflows/publish.yml). Standard library only. Exits non-zero on bad data so
a failed fetch never replaces the live page.
"""
import json
import sys
import time
import urllib.request

SYMBOL = "BANKBEES.NS"
URL = "https://query2.finance.yahoo.com/v8/finance/chart/{sym}?range={rng}&interval={iv}&includePrePost=false"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"


def get(rng: str, iv: str) -> dict:
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(URL.format(sym=SYMBOL, rng=rng, iv=iv), headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.load(resp)["chart"]["result"][0]
        except Exception as exc:  # noqa: BLE001 - retried, then reported
            last = exc
            time.sleep(5 * (attempt + 1))
    sys.exit(f"fetch {rng}/{iv} failed: {last}")


def rows(res: dict) -> list[tuple[int, float, float, float, float, int]]:
    q = res["indicators"]["quote"][0]
    out = []
    for i, ts in enumerate(res.get("timestamp") or []):
        o, h, lo, c, v = (q[k][i] for k in ("open", "high", "low", "close", "volume"))
        if None in (o, h, lo, c):
            continue
        out.append((ts, round(o, 2), round(h, 2), round(lo, 2), round(c, 2), int(v or 0)))
    return out


def main(path: str) -> None:
    daily_res = get("max", "1d")
    intra_res = get("5d", "5m")
    month_res = get("1mo", "15m")
    off = int(daily_res["meta"].get("gmtoffset", 19800))

    daily = {}
    for ts, o, h, lo, c, v in rows(daily_res):
        day = time.strftime("%Y-%m-%d", time.gmtime(ts + off))
        daily[day] = [day, o, h, lo, c, v]          # a repeated date keeps the latest row
    daily_list = [daily[d] for d in sorted(daily)]
    intraday = [[ts + off, o, h, lo, c, v] for ts, o, h, lo, c, v in rows(intra_res)]  # times shown as IST
    month15 = [[ts + off, o, h, lo, c, v] for ts, o, h, lo, c, v in rows(month_res)]

    if len(daily_list) < 250:
        sys.exit(f"only {len(daily_list)} daily rows; not publishing")

    m = daily_res["meta"]
    data = {
        "symbol": "BANKBEES",
        "name": m.get("longName") or "Nippon India ETF Nifty Bank BeES",
        "exchange": m.get("fullExchangeName", "NSE"),
        "currency": m.get("currency", "INR"),
        "price": m.get("regularMarketPrice"),
        "market_time": (m.get("regularMarketTime") or 0) + off,
        "high_52w": m.get("fiftyTwoWeekHigh"),
        "low_52w": m.get("fiftyTwoWeekLow"),
        "fetched": int(time.time()) + off,
        "daily": daily_list,
        "intraday": intraday,
        "month15": month15,
    }
    with open(path, "w") as fh:
        json.dump(data, fh, separators=(",", ":"))
    print(f"daily {len(daily_list)} rows ({daily_list[0][0]} to {daily_list[-1][0]}), intraday {len(intraday)}, month15 {len(month15)} rows")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "site/data.json")
