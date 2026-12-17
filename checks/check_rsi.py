"""Compare the page's RSI with two independent calculations and check the price data for faults.

1. Python re-implementation of Wilder's RSI (simple average of the first N moves, then Wilder smoothing), the
   method TradingView's ta.rsi uses.
2. The `ta` library's RSIIndicator (exponential smoothing with alpha 1/N from the first bar; it differs from
   Wilder's seed only during warm-up, so it is compared after 300 bars).
"""
import json
import sys

import numpy as np
import pandas as pd
from ta.momentum import RSIIndicator

data = json.load(open("site/data.json"))
page = json.load(open("rsi_js.json"))
problems = []


def wilder(closes, n):
    c = np.asarray(closes, dtype=float)
    d = np.diff(c)
    up, dn = np.clip(d, 0, None), np.clip(-d, 0, None)
    out = np.full(len(c), np.nan)
    if len(c) <= n:
        return out
    au, ad = up[:n].mean(), dn[:n].mean()
    out[n] = 100.0 if ad == 0 else 100 - 100 / (1 + au / ad)
    for i in range(n + 1, len(c)):
        au = (au * (n - 1) + up[i - 1]) / n
        ad = (ad * (n - 1) + dn[i - 1]) / n
        out[i] = 100.0 if ad == 0 else 100 - 100 / (1 + au / ad)
    return out


print("== RSI agreement (max absolute difference, RSI points)")
for key in ("daily", "month15", "intraday"):
    closes = [r[4] for r in data[key]]
    for n in (7, 14, 21):
        js = np.array([np.nan if v is None else v for v in page[key][str(n)]], dtype=float)
        py = wilder(closes, n)
        lib = RSIIndicator(pd.Series(closes), window=n).rsi().to_numpy()
        same_nan = bool(np.array_equal(np.isnan(js), np.isnan(py)))
        d_py = float(np.nanmax(np.abs(js - py)))
        start = min(300, len(closes) - 1)
        d_lib = float(np.nanmax(np.abs(js[start:] - lib[start:])))
        ok = same_nan and d_py < 1e-9 and d_lib < 1e-4
        print(f"{key:9s} RSI{n:<3d} bars {len(closes):5d}  page vs wilder {d_py:.2e}  page vs ta-lib(after {start}) "
              f"{d_lib:.2e}  {'OK' if ok else 'MISMATCH'}")
        if not ok:
            problems.append(f"{key} RSI{n}")

print("\n== Last 8 daily sessions, RSI 14 (compare with your broker or TradingView, daily chart, RSI 14 on close)")
for r, v in list(zip(data["daily"], page["daily"]["14"]))[-8:]:
    print(f"{r[0]}  O {r[1]:8.2f}  H {r[2]:8.2f}  L {r[3]:8.2f}  C {r[4]:8.2f}  V {r[5]:>9d}  RSI14 {v:6.2f}")


def print_latest():
    """Latest RSI 14 on every timeframe, with the RSI-based moving average (SMA 14 of RSI) that TradingView also
    draws in its RSI panel, so a reader can match whichever line and timeframe they are looking at."""
    import datetime as _dt
    print("\n== Latest RSI 14 per timeframe (times IST); TradingView also draws an SMA 14 of RSI in the same panel")
    for key, label in (("daily", "1 day"), ("month15", "15 min"), ("intraday", "5 min")):
        r = pd.Series([np.nan if v is None else v for v in page[key]["14"]], dtype=float)
        ma = r.rolling(14).mean()
        for k in range(len(r) - 3, len(r)):
            t = data[key][k][0]
            when = t if isinstance(t, str) else _dt.datetime.utcfromtimestamp(t).strftime("%Y-%m-%d %H:%M")
            print(f"{label:7s} {when:16s} close {data[key][k][4]:8.2f}  RSI14 {r[k]:6.2f}  RSI-MA14 {ma[k]:6.2f}")

print("\n== Data checks (faults here would distort RSI)")
df = pd.DataFrame(data["daily"], columns=["date", "o", "h", "l", "c", "v"])
dups = int(df["date"].duplicated().sum())
order = bool(df["date"].is_monotonic_increasing)
bad_hl = df[(df["h"] < df[["o", "c"]].max(axis=1) - 1e-9) | (df["l"] > df[["o", "c"]].min(axis=1) + 1e-9)]
zero_v = df[df["v"] == 0]
flat = df[(df["o"] == df["h"]) & (df["h"] == df["l"]) & (df["l"] == df["c"])]
ret = df["c"].pct_change() * 100
jumps = df.loc[ret.abs() > 8, ["date", "c"]].assign(change_pct=ret[ret.abs() > 8].round(2))
print(f"daily rows {len(df)}  {df['date'].iloc[0]} to {df['date'].iloc[-1]}")
print(f"duplicate dates {dups}  dates in order {order}  high/low inconsistent rows {len(bad_hl)}")
print(f"zero-volume rows {len(zero_v)}  flat rows (O=H=L=C) {len(flat)}  close-to-close moves over 8%: {len(jumps)}")
recent = df.tail(260)
print(f"last 12 months: zero-volume {int((recent['v'] == 0).sum())}, flat {int(((recent['o'] == recent['h']) & (recent['h'] == recent['l']) & (recent['l'] == recent['c'])).sum())}")
if len(zero_v):
    print("zero-volume dates (last 10):", ", ".join(zero_v["date"].tail(10)))
if len(jumps):
    print("big moves:\n" + jumps.tail(15).to_string(index=False))
if dups or not order or len(bad_hl):
    problems.append("data faults")

print_latest()
print("\nRESULT:", "all checks passed" if not problems else "PROBLEMS: " + ", ".join(problems))
sys.exit(1 if problems else 0)
