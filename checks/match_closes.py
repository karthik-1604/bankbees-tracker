"""Find 5-minute candles whose close equals the given prices and print our RSI 14 there, to compare with a chart.
Usage: python checks/match_closes.py 656.17 654.77 ..."""
import datetime as dt
import json
import sys

data = json.load(open("site/data.json"))
page = json.load(open("rsi_js.json"))
bars, rsi = data["intraday"], page["intraday"]["14"]
for target in map(float, sys.argv[1:]):
    hits = [i for i, b in enumerate(bars) if abs(b[4] - target) < 0.005]
    print(f"\nclose {target:.2f}: {len(hits)} candle(s)")
    for i in hits:
        t = dt.datetime.utcfromtimestamp(bars[i][0]).strftime("%a %d %b %H:%M")
        nb = " | ".join(f"{dt.datetime.utcfromtimestamp(bars[k][0]).strftime('%H:%M')} c {bars[k][4]:.2f} "
                        f"rsi {rsi[k]:.2f}" for k in range(max(0, i - 2), min(len(bars), i + 3)) if rsi[k] is not None)
        print(f"  {t}  RSI14 {rsi[i]:.2f}   around: {nb}")
print(f"\n5-min data: {len(bars)} candles from "
      f"{dt.datetime.utcfromtimestamp(bars[0][0]):%d %b %H:%M} to {dt.datetime.utcfromtimestamp(bars[-1][0]):%d %b %H:%M}")
print("last 4 candles:", " | ".join(f"{dt.datetime.utcfromtimestamp(b[0]):%H:%M} o {b[1]} h {b[2]} l {b[3]} c {b[4]} v {b[5]}"
                                     for b in bars[-4:]))
