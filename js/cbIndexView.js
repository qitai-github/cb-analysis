/* cbIndexView.js — 「指數圖」分頁:可轉債指數 (簡易平均版) 歷史走勢
 * 資料 data/cb_index.json (scripts/build_cb_index.py 全量重建,parse_and_export Phase 4.97 每日增量)
 *   指數 = 全體掛牌 CB「明日參考價」簡單平均
 * 版面:主圖 (指數 + 87/284 日線 + 歷史百分位高低檔帶) / 成交金額 / 高價 CB 佔比副圖 / 右側統計面板
 */
const CbIndexView = (() => {
  const DATA_URL = 'data/cb_index.json';
  const MA_FAST = 87, MA_SLOW = 284;
  const WARN = { 150: 18, 200: 8, 300: 3 };     // 高價 CB 佔比警戒 (%)
  const PCTL_WIN = 750;                          // 破 100 佔比:約 3 年交易日
  const CHG_WIN = 20;                            // 破 100 百分位 20 日變化
  // 高低檔帶:整段歷史收盤的百分位切點 → [下界百分位, 上界百分位, 顏色]
  const BANDS = [
    [0, 10, 'rgba(34,197,94,0.20)'], [10, 20, 'rgba(34,197,94,0.10)'],
    [80, 90, 'rgba(239,68,68,0.08)'], [90, 95, 'rgba(239,68,68,0.14)'], [95, 100, 'rgba(239,68,68,0.22)'],
  ];
  const RANGES = [['3m', '3個月', 63], ['6m', '6個月', 126], ['1y', '1年', 250], ['3y', '3年', 750], ['5y', '5年', 1250], ['all', '全部', 0]];

  let raw = null, loading = null;
  let charts = [];
  const st = { period: 'D', range: 'all', fast: true, slow: true, bands: true, hp: 150 };

  function isLoaded() { return !!raw; }
  function loadData() {
    if (raw) return Promise.resolve(raw);
    if (!loading) {
      loading = fetch(DATA_URL, { cache: 'no-store' })
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(j => (raw = j))
        .finally(() => { loading = null; });
    }
    return loading;
  }

  // ── 計算 ──────────────────────────────────────────
  const fmtD = d => `${d.slice(0, 4)}/${d.slice(4, 6)}/${d.slice(6)}`;
  function sma(arr, n) {
    const out = new Array(arr.length).fill(null); let s = 0;
    for (let i = 0; i < arr.length; i++) {
      s += arr[i]; if (i >= n) s -= arr[i - n];
      if (i >= n - 1) out[i] = +(s / n).toFixed(2);
    }
    return out;
  }
  function quantile(sorted, q) {
    if (!sorted.length) return null;
    const p = (sorted.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo);
  }
  /** v 在 arr 中的百分位 (0–100) */
  function pctRank(arr, v) {
    if (!arr.length) return null;
    let below = 0, eq = 0;
    for (const x of arr) { if (x < v) below++; else if (x === v) eq++; }
    return (below + eq / 2) / arr.length * 100;
  }

  /** 日序列 → 依週/月聚合後的索引 (每期取最後一天的 index,OHLC 另算) */
  function periodEnds(days, period) {
    if (period === 'D') return days.map((_, i) => i);
    const key = d => {
      if (period === 'M') return d.slice(0, 6);
      const dt = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6));
      const mon = new Date(dt); mon.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
      return mon.toISOString().slice(0, 10);
    };
    const out = [];
    for (let i = 0; i < days.length; i++) {
      if (i === days.length - 1 || key(days[i]) !== key(days[i + 1])) out.push(i);
    }
    return out;
  }

  function derived() {
    const d = raw;
    const n = d.d.length;
    const b100pct = d.b100.map((v, i) => d.b100n[i] ? v / d.b100n[i] * 100 : null);
    const b100rank = b100pct.map((v, i) => {
      if (v == null) return null;
      const win = b100pct.slice(Math.max(0, i - PCTL_WIN + 1), i + 1).filter(x => x != null);
      return pctRank(win, v);
    });
    const sorted = [...d.c].sort((a, b) => a - b);
    return {
      n, b100pct, b100rank,
      maF: sma(d.c, MA_FAST), maS: sma(d.c, MA_SLOW),
      cuts: BANDS.map(([a, b, col]) => [quantile(sorted, a / 100), quantile(sorted, b / 100), col]),
      hpPct: k => d['p' + k].map((v, i) => d.n[i] ? v / d.n[i] * 100 : null),
    };
  }

  // ── Chart.js plugins ──────────────────────────────
  const bandPlugin = {
    id: 'cbiBands',
    beforeDatasetsDraw(chart, _a, opts) {
      if (!opts || !opts.cuts) return;
      const { ctx, chartArea: ca, scales: { y } } = chart;
      ctx.save();
      for (const [lo, hi, col] of opts.cuts) {
        const top = Math.max(ca.top, y.getPixelForValue(hi));
        const bot = Math.min(ca.bottom, y.getPixelForValue(lo));
        if (bot <= top) continue;
        ctx.fillStyle = col;
        ctx.fillRect(ca.left, top, ca.right - ca.left, bot - top);
      }
      ctx.restore();
    }
  };
  const hlinePlugin = {
    id: 'cbiHline',
    afterDatasetsDraw(chart, _a, opts) {
      if (!opts || opts.value == null) return;
      const { ctx, chartArea: ca, scales: { y } } = chart;
      const py = y.getPixelForValue(opts.value);
      if (py < ca.top || py > ca.bottom) return;
      ctx.save();
      ctx.strokeStyle = opts.color || '#22c55e'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(ca.left, py); ctx.lineTo(ca.right, py); ctx.stroke();
      ctx.restore();
    }
  };

  // ── 版面 ──────────────────────────────────────────
  function btns(group, items, cur) {
    return items.map(([k, label]) =>
      `<button type="button" class="scatter-mode-btn${k === cur ? ' on' : ''}" data-${group}="${k}">${label}</button>`).join('');
  }
  function chk(key, label, color) {
    return `<label class="cbi-chk"><input type="checkbox" data-chk="${key}"${st[key] ? ' checked' : ''}>` +
      (color ? `<i style="background:${color}"></i>` : '') + `${label}</label>`;
  }

  function render(panel) {
    destroy();
    if (!raw || !raw.d || !raw.d.length) {
      panel.innerHTML = '<div class="scatter-empty">指數資料載入失敗或尚無資料 (data/cb_index.json)</div>';
      return;
    }
    panel.innerHTML =
      '<div class="cbi-layout">' +
        '<div class="cbi-main">' +
          '<div class="scatter-controls cbi-controls">' +
            `<div class="scatter-mode">${btns('period', [['D', '日K'], ['W', '週K'], ['M', '月K']], st.period)}</div>` +
            `<div class="scatter-mode">${btns('range', RANGES.map(r => [r[0], r[1]]), st.range)}</div>` +
            '<div class="cbi-chks">' +
              chk('fast', `${MA_FAST} 日線`, '#f59e0b') + chk('slow', `${MA_SLOW} 日線`, '#38bdf8') +
              chk('bands', '高低檔帶', 'linear-gradient(#ef4444,#22c55e)') +
            '</div>' +
          '</div>' +
          '<div class="cbi-canvas cbi-canvas-main"><canvas id="cbi-main"></canvas></div>' +
          '<div class="cbi-sub-label">成交金額 (億,等價+議價)</div>' +
          '<div class="cbi-canvas cbi-canvas-vol"><canvas id="cbi-vol"></canvas></div>' +
          '<div class="scatter-controls cbi-controls cbi-hp-controls">' +
            `<div class="scatter-mode">${btns('hp', [['150', '150 元以上'], ['200', '200 元以上'], ['300', '300 元以上']], String(st.hp))}</div>` +
            `<span class="cbi-sub-label" id="cbi-hp-label"></span>` +
          '</div>' +
          '<div class="cbi-canvas cbi-canvas-hp"><canvas id="cbi-hp"></canvas></div>' +
        '</div>' +
        '<aside class="cbi-side" id="cbi-side"></aside>' +
      '</div>' +
      `<div class="scatter-hint">指數 = 全體掛牌可轉債「明日參考價」簡單平均 (櫃買 RSta0113)。高低檔帶 = 整段歷史收盤的百分位:綠 ≤20%(深 ≤10%)、紅 ≥80%(更深 ≥90% / ≥95%)。` +
      `資料 ${fmtD(raw.d[0])} ~ ${fmtD(raw.d[raw.d.length - 1])} 共 ${raw.d.length} 個交易日${raw.d.length < MA_SLOW ? `;未滿 ${MA_SLOW} 日,${MA_SLOW} 日線與 3 年百分位要等歷史資料補齊` : ''}。</div>`;

    panel.querySelectorAll('[data-period]').forEach(b => b.onclick = () => { st.period = b.dataset.period; render(panel); });
    panel.querySelectorAll('[data-range]').forEach(b => b.onclick = () => { st.range = b.dataset.range; render(panel); });
    panel.querySelectorAll('[data-hp]').forEach(b => b.onclick = () => { st.hp = +b.dataset.hp; render(panel); });
    panel.querySelectorAll('[data-chk]').forEach(c => c.onchange = () => { st[c.dataset.chk] = c.checked; render(panel); });

    const dv = derived();
    draw(panel, dv);
    side(panel.querySelector('#cbi-side'), dv);
  }

  function draw(panel, dv) {
    const d = raw;
    const ends = periodEnds(d.d, st.period);
    const rangeDays = (RANGES.find(r => r[0] === st.range) || [])[2] || 0;
    const startDay = rangeDays ? Math.max(0, d.d.length - rangeDays) : 0;
    const idx = ends.filter(i => i >= startDay);
    // 週/月:期間內 OHLC + 加總量
    const prevEnd = new Map(ends.map((e, k) => [e, k ? ends[k - 1] : -1]));
    const pick = (arr) => idx.map(i => arr[i]);
    const labels = idx.map(i => fmtD(d.d[i]));
    const hi = idx.map(i => Math.max(...d.h.slice(prevEnd.get(i) + 1, i + 1)));
    const lo = idx.map(i => Math.min(...d.l.slice(prevEnd.get(i) + 1, i + 1)));
    const amt = idx.map(i => +d.amt.slice(prevEnd.get(i) + 1, i + 1).reduce((a, b) => a + b, 0).toFixed(2));
    const close = pick(d.c);

    const grid = { color: 'rgba(148,163,184,0.12)' };
    const tick = { color: '#94a3b8', font: { size: 11 } };
    const xCommon = { ticks: { ...tick, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 }, grid };
    const ds = [{
      label: '可轉債指數', data: close, borderColor: '#e2e8f0', borderWidth: 1.4,
      pointRadius: 0, pointHitRadius: 4, tension: 0, order: 3,
    }];
    if (st.fast) ds.push({ label: `${MA_FAST} 日線`, data: pick(dv.maF), borderColor: '#f59e0b', borderWidth: 1.2, pointRadius: 0, spanGaps: true, order: 2 });
    if (st.slow) ds.push({ label: `${MA_SLOW} 日線`, data: pick(dv.maS), borderColor: '#38bdf8', borderWidth: 1.2, pointRadius: 0, spanGaps: true, order: 1 });

    const all = [...close, ...hi, ...lo, ...(st.fast ? pick(dv.maF) : []), ...(st.slow ? pick(dv.maS) : [])].filter(v => v != null);
    const yMin = Math.floor(Math.min(...all) - 1), yMax = Math.ceil(Math.max(...all) + 1);

    charts.push(new Chart(panel.querySelector('#cbi-main'), {
      type: 'line',
      data: { labels, datasets: ds },
      plugins: [bandPlugin],
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: 'index', intersect: false },
        scales: { x: xCommon, y: { position: 'right', min: yMin, max: yMax, ticks: tick, grid } },
        plugins: {
          cbiBands: { cuts: st.bands ? dv.cuts : null },
          legend: { display: false },
          tooltip: {
            callbacks: {
              afterTitle: items => {
                const k = items[0].dataIndex, i = idx[k];
                return `開 ${d.o[i]}  高 ${hi[k]}  低 ${lo[k]}  收 ${d.c[i]}\n成交 ${amt[k]} 億 · ${d.n[i]} 檔`;
              }
            }
          }
        }
      }
    }));

    charts.push(new Chart(panel.querySelector('#cbi-vol'), {
      type: 'bar',
      data: { labels, datasets: [{ label: '成交金額(億)', data: amt, backgroundColor: 'rgba(148,163,184,0.55)', barPercentage: 1, categoryPercentage: 1 }] },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        scales: { x: { ...xCommon, ticks: { display: false } }, y: { position: 'right', ticks: { ...tick, maxTicksLimit: 3 }, grid } },
        plugins: { legend: { display: false }, tooltip: { mode: 'index', intersect: false } }
      }
    }));

    const hp = dv.hpPct(st.hp), warn = WARN[st.hp];
    const hpData = pick(hp).map(v => v == null ? null : +v.toFixed(2));
    panel.querySelector('#cbi-hp-label').innerHTML =
      `<span style="color:#22c55e">綠色虛線 = 警戒 ${warn}%</span> · 參考價 ≥ ${st.hp} 元檔數 ÷ 全體`;
    charts.push(new Chart(panel.querySelector('#cbi-hp'), {
      type: 'line',
      data: { labels, datasets: [{
        label: `≥${st.hp} 佔比(%)`, data: hpData, borderWidth: 1.3, pointRadius: 0, pointHitRadius: 4,
        borderColor: '#60a5fa',
        segment: { borderColor: c => (c.p1.parsed.y >= warn ? '#22c55e' : '#60a5fa') },
      }] },
      plugins: [hlinePlugin],
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: xCommon,
          y: { position: 'right', min: 0, suggestedMax: warn * 1.3, ticks: { ...tick, maxTicksLimit: 4, callback: v => v + '%' }, grid }
        },
        plugins: {
          cbiHline: { value: warn, color: '#22c55e' }, legend: { display: false },
          tooltip: { callbacks: { label: c => ` ≥${st.hp}:${c.parsed.y}% (${d['p' + st.hp][idx[c.dataIndex]]} / ${d.n[idx[c.dataIndex]]} 檔)` } }
        }
      }
    }));
  }

  function side(el, dv) {
    const d = raw, i = d.d.length - 1, prev = i - 1;
    const chg = prev >= 0 ? (d.c[i] / d.c[prev] - 1) * 100 : null;
    const cls = v => v > 0 ? 'cbi-up' : v < 0 ? 'cbi-down' : '';
    const fx = (v, n = 2) => v == null ? '–' : v.toFixed(n);
    const date = fmtD(d.d[i]);

    const hpRows = [150, 200, 300].map(k => {
      const pct = d.n[i] ? d['p' + k][i] / d.n[i] * 100 : 0, w = WARN[k];
      const hit = pct >= w;
      return `<div class="cbi-row${hit ? ' cbi-alert' : ''}"><b>${k} 元以上 ${pct.toFixed(1)}%</b> (${d['p' + k][i]} 檔) 警戒 ${w}% ${hit ? '⚠️ 已達警戒' : '還沒到警戒'}</div>`;
    }).join('');

    const r = dv.b100rank[i], r0 = i - CHG_WIN >= 0 ? dv.b100rank[i - CHG_WIN] : null;
    const rchg = r != null && r0 != null ? r - r0 : null;
    let tag = '', tagCls = '';
    if (rchg != null) {
      if (rchg >= 10) { tag = '加速中:破 100 檔數快速變多,市場賣壓擴散'; tagCls = 'cbi-tag-warn'; }
      else if (rchg <= -10) { tag = '回穩中:破 100 檔數快速減少'; tagCls = 'cbi-tag-ok'; }
      else { tag = '持平:20 日變化不大'; }
    }
    const histDays = Math.min(PCTL_WIN, d.d.length);

    el.innerHTML =
      '<section><h4>可轉債指數</h4>' +
        `<div class="cbi-kv">${date} 開 ${d.o[i]} 高 ${d.h[i]} 低 ${d.l[i]} 收 <b>${d.c[i]}</b> ` +
        `<span class="${cls(chg)}">${chg == null ? '' : (chg > 0 ? '+' : '') + chg.toFixed(2) + '%'}</span></div>` +
        `<div class="cbi-kv">${MA_FAST} 日線 ${fx(dv.maF[i])} · ${MA_SLOW} 日線 ${fx(dv.maS[i])}</div>` +
        `<div class="cbi-kv">成交 ${d.amt[i]} 億 (${d.vol[i].toLocaleString()} 張) · 全體 ${d.n[i]} 檔,當日成交 ${d.nt[i]} 檔</div>` +
      '</section>' +
      '<section><h4>高價 CB 佔比警示</h4>' +
        `<div class="cbi-note">資料到 ${date},全體掛牌 ${d.n[i]} 檔 (依明日參考價)</div>` + hpRows +
      '</section>' +
      '<section><h4>破 100 佔比</h4>' +
        `<div class="cbi-note">近 ${raw._meta?.window_traded || 20} 個交易日有成交的 CB 共 ${d.b100n[i]} 檔</div>` +
        `<div class="cbi-row"><b>破 100 佔比 ${fx(dv.b100pct[i], 1)}%</b> (${d.b100[i]} 檔)` +
        ` · 近 ${histDays < PCTL_WIN ? histDays + ' 日' : '三年'}百分位 ${fx(r, 0)}` +
        ` · 20 日變化 ${rchg == null ? '–' : (rchg > 0 ? '+' : '') + rchg.toFixed(1) + ' 個百分位點'}</div>` +
        (tag ? `<div class="cbi-row ${tagCls}">${tag}</div>` : '') +
      '</section>';
  }

  function destroy() {
    for (const c of charts) { try { c.destroy(); } catch (_) {} }
    charts = [];
  }

  return { loadData, isLoaded, render, destroy };
})();
