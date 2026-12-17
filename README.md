# BANKBEES tracker

A small web page for Nippon India ETF Nifty Bank BeES (NSE: BANKBEES): daily open and close, the gap at the
open, RSI with selectable levels, and a chart you can drag and zoom.

- **Views**: daily candles (default: the last month plus today), 15-minute candles for the last month, 5-minute
  candles for the last 5 days, and weekly candles.
- **RSI**: Wilder's RSI on closes, period 7, 14 or 21, with levels 30/70, 30/50, 40/50, 40/60 or 20/80.
- **Table**: every session of the last month and today, with open, close, day change, gap at the open, open to
  close move, high, low and RSI. Click a row to find that day on the chart.

## How it works

`fetch.py` (standard library only) reads Yahoo Finance's chart endpoint and writes `site/data.json`. A GitHub
Actions workflow runs it every 5 minutes in NSE hours and publishes `site/` to GitHub Pages, so the page is
static and the browser never calls Yahoo. Charts use TradingView Lightweight Charts (Apache 2.0), vendored in
`site/vendor/`.

Prices can be delayed, and scheduled runs can start a few minutes late. Not investment advice.
