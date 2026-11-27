const http = require('http');
const H = { headers: { 'User-Agent': 'Mozilla/5.0' } };
const get = (u) => fetch(u, H).then(r => r.json()).catch(() => null);
const txt = (u) => fetch(u, H).then(r => r.text()).catch(() => '');
const cl = x => Math.max(-1, Math.min(1, x));
const ok = 'https://www.okx.com/api/v5';
const f = (x, d = 2) => x == null || isNaN(x) ? '—' : Number(x).toLocaleString('en-US', { maximumFractionDigits: d });
const tz = { timeZone: 'America/Los_Angeles', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false };

async function yh(s) {
  const m = (await get('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?range=5d&interval=1d'))?.chart?.result?.[0]?.meta;
  return m ? { p: m.regularMarketPrice, c: (m.regularMarketPrice / m.chartPreviousClose - 1) * 100 } : null;
}

async function hist() {
  const q = (await get('https://query1.finance.yahoo.com/v8/finance/chart/BTC-USD?range=3mo&interval=1d'))?.chart?.result?.[0]?.indicators?.quote?.[0];
  if (!q) return null;
  const o = [];
  q.close.forEach((c, i) => { if (c != null && q.high[i] != null && q.low[i] != null) o.push({ c, h: q.high[i], l: q.low[i] }); });
  return o.length > 40 ? o : null;
}

const ema = (a, n) => { const k = 2 / (n + 1); return a.reduce((e, x, i) => i ? x * k + e * (1 - k) : x); };
const erf = x => { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x);
  return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)); };
const Phi = z => 0.5 * (1 + erf(z / Math.SQRT2));

function forecast(h, p, total) {
  if (!h) return null;
  const cs = h.map(x => x.c), r = [];
  for (let i = cs.length - 30; i < cs.length; i++) r.push(Math.log(cs[i] / cs[i - 1]));
  const mu = r.reduce((a, b) => a + b) / r.length;
  const sig = Math.sqrt(r.reduce((a, b) => a + (b - mu) ** 2, 0) / (r.length - 1));
  const e10 = ema(cs.slice(-30), 10), e30 = ema(cs.slice(-60), 30);
  const trend = cl((e10 / e30 - 1) / 0.05);
  const drift = sig * (0.12 * total + 0.05 * trend);
  const atr = h.slice(-14).reduce((a, x) => a + (x.h - x.l), 0) / 14;
  const hz = [1, 3, 7].map(d => {
    const c = p * Math.exp(drift * d), s = sig * Math.sqrt(d);
    return { d, c, lo1: c * Math.exp(-s), hi1: c * Math.exp(s), lo2: c * Math.exp(-1.96 * s), hi2: c * Math.exp(1.96 * s), up: Phi(drift * d / s) };
  });
  return { sig, trend, e10, e30, drift, atr, hz, cs: cs.slice(-30) };
}

function chart(F, p) {
  const W = 800, Hh = 260, N = 38;
  const fc = [], lo1 = [], hi1 = [], lo2 = [], hi2 = [];
  for (let d = 0; d <= 7; d++) {
    const s = F.sig * Math.sqrt(d), c = p * Math.exp(F.drift * d);
    fc.push(c); lo1.push(c * Math.exp(-s)); hi1.push(c * Math.exp(s)); lo2.push(c * Math.exp(-1.96 * s)); hi2.push(c * Math.exp(1.96 * s));
  }
  const all = [...F.cs, ...lo2, ...hi2], mn = Math.min(...all), mx = Math.max(...all);
  const X = i => 10 + i * (W - 20) / (N - 1), Y = v => Hh - 15 - (v - mn) / (mx - mn) * (Hh - 30);
  const line = (a, off) => a.map((v, i) => `${X(i + off).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const band = (lo, hi) => line(lo, 29) + ' ' + hi.map((v, i) => `${X(i + 29).toFixed(1)},${Y(v).toFixed(1)}`).reverse().join(' ');
  fc[0] = p;
  return `<svg viewBox="0 0 ${W} ${Hh}" style="width:100%;background:#0d1117;border-radius:8px">
<polygon points="${band(lo2, hi2)}" fill="#58a6ff" opacity=".15"/><polygon points="${band(lo1, hi1)}" fill="#58a6ff" opacity=".3"/>
<polyline points="${line(F.cs, 0)}" fill="none" stroke="#e6edf3" stroke-width="2"/>
<polyline points="${line(fc, 29)}" fill="none" stroke="#e3b341" stroke-width="2" stroke-dasharray="5,4"/>
<line x1="${X(29)}" x2="${X(29)}" y1="0" y2="${Hh}" stroke="#555" stroke-dasharray="3,3"/>
<text x="12" y="14" fill="#8b949e" font-size="11">$${f(mx, 0)}</text><text x="12" y="${Hh - 3}" fill="#8b949e" font-size="11">$${f(mn, 0)}</text>
<text x="${X(29) + 6}" y="14" fill="#8b949e" font-size="11">預測 →(深藍=68%區間,淺藍=95%區間)</text></svg>`;
}

const num = s => { const v = parseFloat(String(s || '').replace(/[^\d.\-]/g, '')); return isNaN(v) ? null : v; };
function judge(e) {
  const t = e.title, fc = num(e.forecast), pv = num(e.previous);
  if (/Speaks|Minutes|Statement|Hearing|Beige|FOMC|Press/i.test(t) || fc == null || pv == null || fc === pv) return { dir: 0, txt: '看措辭/結果再判斷' };
  const up = fc > pv, hawk = /Unemployment|Jobless|Claims/i.test(t) ? !up : up;
  return hawk ? { dir: -1, txt: '預期偏強/偏熱 → 降息預期降溫 → 對BTC短線偏空' } : { dir: 1, txt: '預期偏弱/降溫 → 降息預期升溫 → 對BTC短線偏多' };
}
async function calendar() {
  const [a, b] = await Promise.all([get('https://nfs.faireconomy.media/ff_calendar_thisweek.json'), get('https://nfs.faireconomy.media/ff_calendar_nextweek.json')]);
  const now = Date.now();
  return [...(a || []), ...(b || [])].map(e => ({ ...e, ts: Date.parse(e.date) }))
    .filter(e => e.ts > now && ['High', 'Medium'].includes(e.impact) && (e.country === 'USD' || e.impact === 'High'))
    .sort((x, y) => x.ts - y.ts).slice(0, 25).map(e => ({ ...e, ...judge(e), hrs: (e.ts - now) / 3600000 }));
}
async function news() {
  const x = await txt('https://www.coindesk.com/arc/outboundfeeds/rss/'), out = [];
  for (const m of x.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>[\s\S]*?<link>(.*?)<\/link>/g)) { out.push({ t: m[1], u: m[2] }); if (out.length >= 8) break; }
  return out;
}

async function data() {
  const [ls, tk, liq, fr, oi, btc, spx, ndx, dji, vix, tnx, dxy, bls, btk, cal, nw, hs] = await Promise.all([
    get(ok + '/rubik/stat/contracts/long-short-account-ratio?ccy=BTC&period=1D'),
    get(ok + '/rubik/stat/taker-volume?ccy=BTC&instType=CONTRACTS&period=1D'),
    get(ok + '/public/liquidation-orders?instType=SWAP&uly=BTC-USDT&state=filled'),
    get(ok + '/public/funding-rate?instId=BTC-USDT-SWAP'),
    get(ok + '/public/open-interest?instId=BTC-USDT-SWAP'),
    yh('BTC-USD'), yh('^GSPC'), yh('^IXIC'), yh('^DJI'), yh('^VIX'), yh('^TNX'), yh('DX-Y.NYB'),
    get('https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=1d&limit=1'),
    get('https://fapi.binance.com/futures/data/takerlongshortRatio?symbol=BTCUSDT&period=1d&limit=1'),
    calendar(), news(), hist(),
  ]);
  const okLS = +ls?.data?.[0]?.[1] || null;
  const okTK = tk?.data?.[0] ? +tk.data[0][2] / +tk.data[0][1] : null;
  const bnLS = +bls?.[0]?.longShortRatio || null, bnTK = +btk?.[0]?.buySellRatio || null;
  const funding = fr?.data?.[0] ? +fr.data[0].fundingRate : null;
  const avg = a => { a = a.filter(Boolean); return a.length ? a.reduce((x, y) => x + y) / a.length : null; };
  const L = avg([okLS, bnLS]), T = avg([okTK, bnTK]);
  let ll = 0, sl = 0;
  for (const g of liq?.data || []) for (const d of g.details || []) {
    const u = +d.sz * 0.01 * +d.bkPx;
    (d.posSide === 'long' || (d.posSide === 'net' && d.side === 'sell')) ? ll += u : sl += u;
  }
  const near = cal.filter(e => e.country === 'USD' && e.hrs <= 72 && e.dir !== 0);
  const s = {
    '多空比+資金費率(逆向)': L ? cl((1 - L) / 0.5) * 0.8 + (funding == null ? 0 : cl(-funding / 0.0005) * 0.2) : 0,
    '主動買賣量': T ? cl((T - 1) / 0.1) : 0,
    '爆倉(逆向)': ll + sl ? cl((ll - sl) / (ll + sl)) : 0,
    '美股與宏觀': cl((ndx?.c || 0) / 1.5) * 0.4 + cl(-(vix?.c || 0) / 10) * 0.2 + cl(-(dxy?.c || 0) / 0.5) * 0.2 + cl(-(tnx?.c || 0) / 3) * 0.2,
    '未來72小時新聞預測': near.length ? cl(near.reduce((a, e) => a + e.dir, 0) / near.length) : 0,
  };
  const w = [0.3, 0.25, 0.15, 0.2, 0.1];
  let total = Object.values(s).reduce((a, v, i) => a + v * w[i], 0);
  const risk = cal.filter(e => e.country === 'USD' && e.impact === 'High' && e.hrs <= 24);
  if (risk.length) total *= 0.6;
  const sig = total > 0.3 ? '做多 LONG' : total < -0.3 ? '做空 SHORT' : '觀望 NEUTRAL';
  const F = btc ? forecast(hs, btc.p, total) : null;
  return { btc, spx, ndx, dji, vix, tnx, dxy, okLS, bnLS, okTK, bnTK, ll, sl, funding, oi: oi?.data?.[0]?.oiUsd, s, total, sig, risk, cal, nw, F };
}

let cache = { t: 0, v: null };
const row = (n, v) => `<tr><td>${n}</td><td>${v}</td></tr>`;
const col = x => x > 0.3 ? '#3fb950' : x < -0.3 ? '#f85149' : '#ccc';

http.createServer(async (q, r) => {
  if (q.url === '/favicon.ico') { r.writeHead(204); return r.end(); }
  if (Date.now() - cache.t > 60000) cache = { t: Date.now(), v: await data() };
  const d = cache.v, p = d.btc?.p, F = d.F;
  const idx = (n, x) => row(n, x ? `${f(x.p)} <span style="color:${x.c >= 0 ? '#3fb950' : '#f85149'}">(${f(x.c)}%)</span>` : '—');
  const A = F ? F.atr : p * 0.03;
  const lv = !p ? '' : d.total > 0.3 ? `參考進場 $${f(p, 0)},止損 $${f(p - A, 0)},目標 $${f(p + A * 1.5, 0)}`
    : d.total < -0.3 ? `參考進場 $${f(p, 0)},止損 $${f(p + A, 0)},目標 $${f(p - A * 1.5, 0)}` : '訊號不明確,建議不開倉';
  const fcHtml = F ? `<div class=c><h3>BTC 走勢預測(未來1~7天)</h3>${chart(F, p)}
<table><tr><th>天數</th><th>中心價</th><th>68%區間</th><th>95%區間</th><th>上漲機率</th></tr>
${F.hz.map(h => `<tr><td>${h.d}天後</td><td>$${f(h.c, 0)}</td><td>$${f(h.lo1, 0)} ~ $${f(h.hi1, 0)}</td><td>$${f(h.lo2, 0)} ~ $${f(h.hi2, 0)}</td><td style="color:${h.up > .5 ? '#3fb950' : '#f85149'}">${f(h.up * 100, 0)}%</td></tr>`).join('')}</table>
<small>近30日日波動 ${f(F.sig * 100)}%;EMA10 $${f(F.e10, 0)} / EMA30 $${f(F.e30, 0)}(趨勢分數 ${f(F.trend)});14日平均振幅 $${f(F.atr, 0)}。<br>
方法:以近期波動度估算區間,再依綜合訊號與均線趨勢對中心價做小幅偏移。這是統計推估,不是準確預言,實際走勢常超出區間。</small></div>` : '<div class=c>歷史價格抓取失敗,暫無走勢預測。</div>';
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  r.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta http-equiv=refresh content=120>
<style>body{font-family:sans-serif;background:#111;color:#eee;max-width:860px;margin:20px auto;padding:0 12px}
table{width:100%;border-collapse:collapse}td,th{padding:5px 10px;border-bottom:1px solid #333;text-align:left;font-size:14px}
.c{background:#1a1f27;border-radius:10px;padding:12px 16px;margin:12px 0;overflow-x:auto}a{color:#58a6ff}.w{color:#e3b341}</style>
<div class=c><h1 style="color:${col(d.total)};margin:0">${d.sig}(總分 ${f(d.total)})</h1>
<p>BTC $${f(p, 0)} (${f(d.btc?.c)}%)<br>${lv}</p>
${d.risk.length ? `<p class=w>⚠ 24小時內有美國重大數據(${d.risk.map(e => e.title).join('、')}),波動可能放大,訊號強度已打6折。</p>` : ''}</div>
${fcHtml}
<div class=c><h3>美股與宏觀</h3><table>${idx('標普500', d.spx)}${idx('納斯達克', d.ndx)}${idx('道瓊', d.dji)}${idx('VIX', d.vix)}${idx('美國10年期殖利率(%)', d.tnx)}${idx('美元指數', d.dxy)}</table></div>
<div class=c><h3>BTC 衍生品指標</h3><table><tr><th></th><th>OKX</th><th>Binance</th></tr>
<tr><td>多空帳戶比</td><td>${f(d.okLS)}</td><td>${f(d.bnLS)}</td></tr><tr><td>主動買/賣量比</td><td>${f(d.okTK)}</td><td>${f(d.bnTK)}</td></tr></table>
<table>${row('OKX 資金費率', d.funding == null ? '—' : f(d.funding * 100, 4) + '%')}${row('OKX 未平倉量', '$' + f(d.oi, 0))}
${row('多單爆倉(OKX近期)', '$' + f(d.ll, 0))}${row('空單爆倉(OKX近期)', '$' + f(d.sl, 0))}</table></div>
<div class=c><h3>未來重要經濟數據與預測(太平洋時間)</h3>
<table><tr><th>時間</th><th>國家</th><th>事件</th><th>預測</th><th>前值</th><th>對BTC的解讀</th></tr>
${d.cal.map(e => `<tr><td>${new Date(e.ts).toLocaleString('zh-TW', tz)}</td><td>${e.country}</td><td>${e.impact === 'High' ? '🔴' : '🟠'} ${e.title}</td><td>${e.forecast || '—'}</td><td>${e.previous || '—'}</td><td>${e.txt}</td></tr>`).join('') || '<tr><td colspan=6>暫無資料</td></tr>'}</table>
<small>預測值為市場共識(Forex Factory),解讀為簡化規則。</small></div>
<div class=c><h3>最新加密新聞(CoinDesk)</h3>${d.nw.map(n => `<div><a href="${n.u}" target=_blank>${n.t}</a></div>`).join('') || '暫無資料'}</div>
<div class=c><h3>因子分數(-1 到 +1)</h3><table>${Object.entries(d.s).map(([k, v]) => row(k, `<span style="color:${col(v)}">${f(v)}</span>`)).join('')}</table></div>
<small>僅供參考,非投資建議。訊號與預測均未經回測。每 2 分鐘自動重新整理。</small>`);
}).listen(process.env.PORT || 3000, () => console.log('已啟動:請用瀏覽器打開 http://localhost:' + (process.env.PORT || 3000)));
