/* BANKBEES tracker: daily open/close, RSI, draggable chart. Data: data.json (built by fetch.py in GitHub Actions).
   All times in data.json are already shifted to IST, so UTC getters below read IST wall-clock time. */
(() => {
  "use strict";
  const LC = window.LightweightCharts;
  const UP = "#26a69a", DOWN = "#ef5350", ACCENT = "#f5b942";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const TABLE_DAYS = 23;               // one full month of sessions plus today

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 2) => (n == null || !isFinite(n)) ? "--"
    : n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
  const rupee = (n) => (n == null || !isFinite(n)) ? "--" : "₹" + fmt(n);
  const signed = (n, d = 2) => (n > 0 ? "+" : "") + fmt(n, d);
  const pct = (n) => (n == null || !isFinite(n)) ? "--" : signed(n) + "%";
  const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");

  let DATA = null;
  let view = "daily";
  let bars = 23;
  let period = 14;
  let lo = 30, hi = 70;  // RSI levels: at or below lo is oversold, at or above hi is overbought
  let current = [];      // bars on the chart now
  let rsiNow = [];       // RSI aligned with `current`
  let dailyBars = [];
  let dailyRsi = [];

  // ------------------------------------------------------------------ indicators
  function rsi(closes, n) {
    const out = new Array(closes.length).fill(null);
    if (closes.length <= n) return out;
    let gain = 0, loss = 0;
    for (let i = 1; i <= n; i++) {
      const d = closes[i] - closes[i - 1];
      if (d > 0) gain += d; else loss -= d;
    }
    gain /= n; loss /= n;
    out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    for (let i = n + 1; i < closes.length; i++) {          // Wilder's smoothing
      const d = closes[i] - closes[i - 1];
      gain = (gain * (n - 1) + Math.max(d, 0)) / n;
      loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
    return out;
  }

  function ema(closes, n) {
    const out = new Array(closes.length).fill(null);
    if (closes.length < n) return out;
    const k = 2 / (n + 1);
    let e = closes.slice(0, n).reduce((a, b) => a + b, 0) / n;
    out[n - 1] = e;
    for (let i = n; i < closes.length; i++) { e = closes[i] * k + e * (1 - k); out[i] = e; }
    return out;
  }

  // ------------------------------------------------------------------ data shapes
  const toBar = (r) => ({ time: r[0], open: r[1], high: r[2], low: r[3], close: r[4], volume: r[5] });

  function weekly(daily) {
    const out = [];
    for (const b of daily) {
      const d = new Date(b.time + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));       // Monday of that week
      const key = d.toISOString().slice(0, 10);
      const w = out[out.length - 1];
      if (w && w.time === key) {
        w.high = Math.max(w.high, b.high); w.low = Math.min(w.low, b.low);
        w.close = b.close; w.volume += b.volume;
      } else {
        out.push({ time: key, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume });
      }
    }
    return out;
  }

  function barsFor(v) {
    if (v === "daily") return dailyBars;
    if (v === "weekly") return weekly(dailyBars);
    if (v === "m15") return (DATA.month15 || []).map(toBar);
    return (DATA.intraday || []).map(toBar);
  }

  // ------------------------------------------------------------------ dates (IST already)
  function dayLabel(t, withYear = true) {
    const d = typeof t === "number" ? new Date(t * 1000) : new Date(t + "T00:00:00Z");
    return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` + (withYear ? ` ${d.getUTCFullYear()}` : "");
  }
  function timeLabel(t) {
    const d = new Date(t * 1000);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  }
  function istNow() {
    const d = new Date(Date.now() + 330 * 60000);
    return { date: d.toISOString().slice(0, 10), dow: d.getUTCDay(), mins: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  const marketOpen = () => { const n = istNow(); return n.dow >= 1 && n.dow <= 5 && n.mins >= 555 && n.mins <= 930; };

  // ------------------------------------------------------------------ chart
  const chart = LC.createChart($("chart"), {
    autoSize: true,
    layout: {
      background: { type: LC.ColorType.Solid, color: "transparent" },
      textColor: "#8b97a8",
      fontFamily: getComputedStyle(document.body).fontFamily,
      panes: { separatorColor: "#1f2a3a", separatorHoverColor: "rgba(245,185,66,.25)", enableResize: true },
    },
    grid: { vertLines: { color: "rgba(31,42,58,.55)" }, horzLines: { color: "rgba(31,42,58,.55)" } },
    crosshair: {
      mode: LC.CrosshairMode.Normal,
      vertLine: { color: "#4b5a70", labelBackgroundColor: "#222e42" },
      horzLine: { color: "#4b5a70", labelBackgroundColor: "#222e42" },
    },
    rightPriceScale: { borderColor: "#1f2a3a" },
    timeScale: { borderColor: "#1f2a3a", rightOffset: 4, barSpacing: 14 },
  });

  const priceFmt = { type: "price", precision: 2, minMove: 0.01 };
  const candles = chart.addSeries(LC.CandlestickSeries, {
    upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false,
    priceLineColor: ACCENT, priceFormat: priceFmt,
  });
  const vol = chart.addSeries(LC.HistogramSeries, {
    priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false,
  });
  chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  chart.priceScale("right").applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });
  const ema20 = chart.addSeries(LC.LineSeries, { color: "#5aa9ff", lineWidth: 1, priceLineVisible: false,
    lastValueVisible: false, crosshairMarkerVisible: false, visible: false, priceFormat: priceFmt });
  const ema50 = chart.addSeries(LC.LineSeries, { color: "#d9dee6", lineWidth: 1, priceLineVisible: false,
    lastValueVisible: false, crosshairMarkerVisible: false, visible: false, priceFormat: priceFmt });

  const rsiLine = chart.addSeries(LC.LineSeries, {
    color: ACCENT, lineWidth: 2, priceLineVisible: false,
    priceFormat: { type: "price", precision: 1, minMove: 0.1 },
    autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
  }, 1);
  const hiLine = rsiLine.createPriceLine({ price: hi, color: "rgba(239,83,80,.85)", lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: true, title: String(hi) });
  const midLine = rsiLine.createPriceLine({ price: 50, color: "rgba(139,151,168,.35)", lineWidth: 1, lineStyle: LC.LineStyle.Dotted, axisLabelVisible: false, title: "" });
  const loLine = rsiLine.createPriceLine({ price: lo, color: "rgba(38,166,154,.85)", lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: true, title: String(lo) });

  function setLevels(l, h) {
    lo = l; hi = h;
    hiLine.applyOptions({ price: hi, title: String(hi) });
    loLine.applyOptions({ price: lo, title: String(lo) });
    midLine.applyOptions({ lineVisible: lo !== 50 && hi !== 50 });
    document.querySelector(".gauge .g-os").style.width = `${lo}%`;
    document.querySelector(".gauge .g-ob").style.width = `${100 - hi}%`;
  }
  try {
    const panes = chart.panes();
    panes[0].setStretchFactor(3);
    panes[1].setStretchFactor(1);
  } catch (e) { /* older library: default pane sizes */ }

  function draw(keepRange) {
    const saved = keepRange ? chart.timeScale().getVisibleLogicalRange() : null;
    current = barsFor(view);
    const closes = current.map((b) => b.close);
    rsiNow = rsi(closes, period);
    const e20 = ema(closes, 20), e50 = ema(closes, 50);
    const line = (vals) => current.map((b, i) => (vals[i] == null ? { time: b.time } : { time: b.time, value: vals[i] }));

    candles.setData(current.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    vol.setData(current.map((b) => ({ time: b.time, value: b.volume,
      color: b.close >= b.open ? "rgba(38,166,154,.35)" : "rgba(239,83,80,.35)" })));
    ema20.setData(line(e20));
    ema50.setData(line(e50));
    rsiLine.setData(line(rsiNow));
    chart.applyOptions({ timeScale: { timeVisible: view === "m15" || view === "today", secondsVisible: false } });

    if (saved) chart.timeScale().setVisibleLogicalRange(saved);
    else applyRange();
    legend(current.length - 1);
    rsiCard();
  }

  function applyRange() {
    const n = current.length;
    const ts = chart.timeScale();
    if (view === "today") {                                   // the latest session, with the one before for context
      const lastDay = new Date(current[n - 1].time * 1000).getUTCDate();
      let start = n - 1;
      while (start > 0 && new Date(current[start - 1].time * 1000).getUTCDate() === lastDay) start--;
      ts.setVisibleLogicalRange({ from: Math.max(0, start - 30), to: n + 3 });
      return;
    }
    if (view === "m15" || bars === 0) { ts.fitContent(); return; }
    const b = view === "weekly" ? Math.max(8, Math.ceil(bars / 5)) : bars;
    ts.setVisibleLogicalRange({ from: Math.max(0, n - b) - 0.5, to: n + 2 });
  }

  // ------------------------------------------------------------------ legend (crosshair readout)
  function span(text, cls) { const s = document.createElement("span"); s.textContent = text; if (cls) s.className = cls; return s; }
  function kv(k, v, cls) { const s = document.createElement("span"); s.append(span(k, "k"), span(v, cls)); return s; }

  function legend(i) {
    const el = $("legend");
    el.replaceChildren();
    if (i == null || i < 0 || !current[i]) return;
    const b = current[i], prev = current[i - 1];
    const chg = prev ? b.close - prev.close : null;
    const head = document.createElement("div");
    const title = document.createElement("b");
    title.textContent = typeof b.time === "number" ? timeLabel(b.time) : dayLabel(b.time) + (view === "weekly" ? " (week)" : "");
    head.append(title);
    const r1 = document.createElement("div"); r1.className = "row";
    r1.append(kv("O", fmt(b.open)), kv("H", fmt(b.high)), kv("L", fmt(b.low)), kv("C", fmt(b.close), tone(b.close - b.open)));
    const r2 = document.createElement("div"); r2.className = "row";
    if (chg != null) r2.append(kv("Chg", `${signed(chg)} (${pct((chg / prev.close) * 100)})`, tone(chg)));
    const r = rsiNow[i];
    r2.append(kv(`RSI ${period}`, r == null ? "--" : fmt(r, 1), r == null ? "" : r >= hi ? "down" : r <= lo ? "up" : ""));
    el.append(head, r1, r2);
  }

  chart.subscribeCrosshairMove((p) => {
    if (!p || p.point == null || p.logical == null) { legend(current.length - 1); return; }
    legend(Math.min(current.length - 1, Math.max(0, Math.round(p.logical))));
  });

  // ------------------------------------------------------------------ cards, header, table
  function zone(r) {
    if (r == null) return ["--", "mid"];
    if (r >= hi) return [`Above ${hi} (overbought side)`, "ob"];
    if (r <= lo) return [`Below ${lo} (oversold side)`, "os"];
    return [`Between ${lo} and ${hi}`, "mid"];
  }

  function setText(id, text, cls) { const el = $(id); el.textContent = text; el.className = el.className.replace(/\b(up|down)\b/g, "").trim(); if (cls) el.classList.add(cls); }

  function summary() {
    const n = dailyBars.length;
    const last = dailyBars[n - 1], prev = dailyBars[n - 2];
    const now = istNow();
    const isToday = last.time === now.date;
    const open = marketOpen();
    const price = (isToday && DATA.price) ? DATA.price : last.close;
    const chg = price - prev.close;

    $("name").textContent = DATA.name;
    setText("price", rupee(price));
    setText("chg", `${signed(chg)} (${pct((chg / prev.close) * 100)}) vs previous close`, tone(chg));
    $("dot").classList.toggle("live", open && isToday);
    $("status").textContent = open && isToday
      ? `NSE open · last trade ${timeLabel(DATA.market_time).split(", ")[1]} IST`
      : `NSE closed · last session ${dayLabel(last.time)}`;

    document.querySelector("#c-open").previousElementSibling.textContent = isToday ? "Today's open" : "Last session open";
    setText("c-open", rupee(last.open));
    const gap = last.open - prev.close;
    setText("c-gap", `Gap ${signed(gap)} (${pct((gap / prev.close) * 100)}) vs previous close`, tone(gap));
    setText("c-close", rupee(prev.close));
    $("c-close").previousElementSibling.textContent = "Previous close";
    setText("c-close-s", dayLabel(prev.time));
    const oc = price - last.open;
    setText("c-oc", `${signed(oc)} (${pct((oc / last.open) * 100)})`, tone(oc));
    $("c-oc-s").textContent = isToday && open ? "change since today's open" : "close minus open";
    setText("c-range", `${fmt(last.low)} to ${fmt(last.high)}`);
    setText("c-52", `52 weeks: ${fmt(DATA.low_52w)} to ${fmt(DATA.high_52w)}`);

    rsiCard();

    const f = new Date(DATA.fetched * 1000);
    const age = (Date.now() + 330 * 60000 - f.getTime()) / 60000;
    const when = `${dayLabel(DATA.fetched)}, ${timeLabel(DATA.fetched).split(", ")[1]} IST`;
    $("updated").textContent = (DATA.source === "snapshot" ? `Snapshot of prices up to ${when}; live updates are not on yet.` : `Data fetched ${when}`)
      + (DATA.source !== "snapshot" && open && age > 20 ? ` (about ${Math.round(age)} minutes ago; the next update is on its way)` : "");
  }

  // The RSI card follows the chart's timeframe (5 min RSI and daily RSI are different numbers); daily is shown below.
  const TF = { daily: "daily", weekly: "weekly", m15: "15 min", today: "5 min" };
  function rsiCard() {
    if (!DATA || !current.length) return;
    const r = rsiNow[current.length - 1];
    const daily = dailyRsi[dailyBars.length - 1];
    $("c-rsi-p").textContent = String(period);
    $("c-rsi-tf").textContent = TF[view];
    setText("c-rsi", r == null ? "--" : fmt(r, 1));
    const [zText, zCls] = zone(r);
    $("c-rsi-zone").textContent = view === "daily" ? zText : `${zText} · daily RSI ${fmt(daily, 1)}`;
    $("c-rsi").style.color = zCls === "ob" ? "#ff8a87" : zCls === "os" ? "#5fd3c6" : "";
    $("c-rsi-mark").style.left = `${Math.max(0, Math.min(100, r || 50))}%`;
  }

  function td(text, cls) { const c = document.createElement("td"); c.textContent = text; if (cls) c.className = cls; return c; }

  function table() {
    const body = $("rows");
    body.replaceChildren();
    const n = dailyBars.length;
    const today = istNow().date;
    for (let i = n - 1; i >= Math.max(1, n - TABLE_DAYS); i--) {
      const b = dailyBars[i], p = dailyBars[i - 1];
      const chg = b.close - p.close, gap = b.open - p.close, oc = b.close - b.open;
      const tr = document.createElement("tr");
      tr.tabIndex = 0;
      if (b.time === today) tr.className = "today";
      const r = dailyRsi[i];
      const rc = document.createElement("td");
      const pill = span(r == null ? "--" : fmt(r, 1), "pill " + zone(r)[1]);
      rc.append(pill);
      tr.append(
        td(dayLabel(b.time, false)),
        td(fmt(b.open)),
        td(fmt(b.close), tone(oc)),
        td(`${signed(chg)} (${pct((chg / p.close) * 100)})`, tone(chg)),
        td(pct((gap / p.close) * 100), tone(gap)),
        td(pct((oc / b.open) * 100), tone(oc)),
        td(fmt(b.high)),
        td(fmt(b.low)),
        rc,
      );
      const go = () => focusDay(b.time);
      tr.addEventListener("click", go);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      body.append(tr);
    }
  }

  function focusDay(date) {
    if (view !== "daily") setView("daily");
    const i = current.findIndex((b) => b.time === date);
    if (i < 0) return;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, i - 22), to: Math.min(current.length + 2, i + 8) });
    try { chart.setCrosshairPosition(current[i].close, current[i].time, candles); } catch (e) { /* not supported */ }
    legend(i);
    $("chart").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // ------------------------------------------------------------------ controls
  function press(group, btn) { group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn))); }

  function setView(v) {
    view = v;
    press(document.querySelector('[aria-label="View"]'), document.querySelector(`[data-view="${v}"]`));
    const ranged = v === "daily" || v === "weekly";
    $("ranges").querySelectorAll("button").forEach((b) => { b.disabled = !ranged; });
    draw(false);
  }

  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  $("ranges").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    bars = Number(b.dataset.bars);
    press($("ranges"), b);
    applyRange();
  }));
  $("rsi-period").addEventListener("change", (e) => {
    period = Number(e.target.value);
    dailyRsi = rsi(dailyBars.map((b) => b.close), period);
    draw(true); summary(); table();
  });
  $("rsi-levels").addEventListener("change", (e) => {
    const [l, h] = e.target.value.split("-").map(Number);
    setLevels(l, h);
    legend(current.length - 1);
    if (DATA) { summary(); table(); }
  });
  $("ema20").addEventListener("change", (e) => ema20.applyOptions({ visible: e.target.checked }));
  $("ema50").addEventListener("change", (e) => ema50.applyOptions({ visible: e.target.checked }));
  $("reset").addEventListener("click", () => { chart.timeScale().resetTimeScale(); chart.priceScale("right").applyOptions({ autoScale: true }); applyRange(); });

  // ------------------------------------------------------------------ load and refresh
  async function load(first) {
    try {
      const res = await fetch(`data.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!first && DATA && data.fetched === DATA.fetched) return;
      DATA = data;
      dailyBars = DATA.daily.map(toBar);
      dailyRsi = rsi(dailyBars.map((b) => b.close), period);
      draw(!first);
      summary();
      table();
    } catch (err) {
      if (first) $("status").textContent = "Could not load prices: " + err.message;
    }
  }

  load(true);
  setInterval(() => { if (marketOpen() || !DATA) load(false); }, 120000);
})();
