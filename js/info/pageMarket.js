/* 資訊整合系統 — 大盤觀測 */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D, C = IS.C;
  IS.pages = IS.pages || {};
  const st = (IS._mk = IS._mk || { tab: 'tw', ma20: false, ma60: false });
  const WIN = 60; // 參考站卡片 = 最近 60 個交易日 (9/2～12/1)
  const GOLD = '#d4a23c';
  // 參考站卡片標題用實心金色圖示
  const FICO = {
    bars: `<svg width="15" height="15" viewBox="0 0 16 16"><rect x="1" y="9" width="3.4" height="6" rx=".8" fill="${GOLD}"/><rect x="6.3" y="5.5" width="3.4" height="9.5" rx=".8" fill="${GOLD}"/><rect x="11.6" y="2" width="3.4" height="13" rx=".8" fill="${GOLD}"/></svg>`,
    pct: `<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7.5" fill="${GOLD}"/><path d="M5 11 11 5" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><circle cx="5.4" cy="5.4" r="1.3" fill="#fff"/><circle cx="10.6" cy="10.6" r="1.3" fill="#fff"/></svg>`,
    coins: `<svg width="16" height="16" viewBox="0 0 16 16"><ellipse cx="8" cy="12" rx="6.5" ry="2.6" fill="#b7862c"/><rect x="1.5" y="8.6" width="13" height="3.4" fill="#b7862c"/><ellipse cx="8" cy="8.6" rx="6.5" ry="2.6" fill="${GOLD}"/><rect x="1.5" y="5.2" width="13" height="3.4" fill="${GOLD}"/><ellipse cx="8" cy="5.2" rx="6.5" ry="2.6" fill="#e8bd5c"/></svg>`,
  };

  // 說明: [定義, 計算公式, 來源]
  const HELP = {
    taiex: ['證交所編製的發行量加權股價指數，反映上市股票整體走勢。', '季線＝最近 60 個交易日收盤指數平均；副數字＝指數與季線的差距 %。', '證交所'],
    tpex: ['櫃買中心編製的上櫃股價指數，反映上櫃股票整體走勢。', '季線＝最近 60 個交易日收盤指數平均；副數字＝指數與季線的差距 %。', '櫃買中心'],
    all: ['上市＋上櫃、融資＋融券合併計算的整戶擔保維持率，數字越低代表整體信用交易越接近追繳。', '由證交所計算公布：（融資擔保品市值＋融券保證金與擔保價款）÷（融資金額＋融券標的市值）× 100%（官方數字，本站不另行計算）。', '證交所臺股儀表板'],
    mmthT: ['上市一般股（不含 ETF）中，收盤價站上 200 日均線（年線）的比例，用來看多數上市股票是否處在長期多頭。', '收盤價 > 200 日均線的檔數 ÷ 有完整 200 日資料的上市一般股檔數 × 100%', '證交所每日收盤價，本站計算'],
    mmthO: ['上櫃一般股（不含 ETF）中，收盤價站上 200 日均線（年線）的比例，用來看多數上櫃股票是否處在長期多頭。', '收盤價 > 200 日均線的檔數 ÷ 有完整 200 日資料的上櫃一般股檔數 × 100%', '櫃買中心每日收盤價，本站計算'],
    mT: ['上市股票融資部位的整體維持率（推估），看融資戶整體的安全程度。', 'Σ（各檔融資餘額張數 × 1,000 股 × 當日收盤價）÷ 上市融資金額 × 100%；收盤價含 ETF。', '證交所融資融券餘額與收盤價，本站計算'],
    mO: ['上櫃股票融資部位的整體維持率（推估），看融資戶整體的安全程度。', 'Σ（各檔融資餘額張數 × 1,000 股 × 當日收盤價）÷ 上櫃融資金額 × 100%', '櫃買中心融資融券餘額與收盤價，本站計算'],
    us_mmth: ['全美上市普通股中，股價站上 200 日均線的比例（市場寬度指標）。', '母體＝Nasdaq 公布的全美上市普通股（排除 ETF、權證、特別股、單位）且股價 > 2 美元；收盤價 > 200 日均線的檔數 ÷ 母體檔數 × 100%。', 'Nasdaq 上市清單、Yahoo Finance 股價，本站計算'],
    s5th: ['標普 500 成分股中，股價站上 200 日均線的比例。', '收盤價 > 200 日均線的成分股檔數 ÷ 成分股總數 × 100%；上市不滿 200 個交易日的不算。', '維基百科成分股清單、Yahoo Finance 股價，本站計算'],
    ndth: ['那斯達克 100 成分股站上 200 日均線的比例。', '收盤價 > 200 日均線的成分股檔數 ÷ 成分股總數 × 100%', '德文維基百科 NASDAQ-100 成分股、Yahoo Finance，本站計算'],
    soxth: ['費城半導體指數 30 檔成分股中，股價站上 200 日均線的比例。', '收盤價 > 200 日均線的成分股檔數 ÷ 30 × 100%；上市不滿 200 個交易日的算進分母。', '維基百科 PHLX Semiconductor Sector、Yahoo Finance，本站計算'],
  };
  function helpPop(btn, k) {
    const card = btn.closest('.mk-card');
    const old = document.querySelector('.mk-pop');
    const same = old && old.dataset.k === k;
    if (old) old.remove();
    if (same) return;
    const h = HELP[k];
    const pop = document.createElement('div');
    pop.className = 'mk-pop'; pop.dataset.k = k;
    pop.innerHTML = `<h5>定義</h5><p>${h[0]}</p><h5>計算公式</h5><p>${h[1]}</p><h5>來源</h5><p>${h[2]}</p>`;
    card.appendChild(pop);
    pop.onclick = (e) => e.stopPropagation();
    setTimeout(() => document.addEventListener('click', function off() { pop.remove(); document.removeEventListener('click', off); }), 0);
  }

  IS.pages.market = function (root) {
    const M = D.market;
    const date = IS.curDate();
    root.innerHTML = `
      <div class="mk-head"><button class="pill ${st.tab === 'tw' ? 'on' : ''}" data-t="tw">台股</button><button class="pill ${st.tab === 'us' ? 'on' : ''}" data-t="us">美股</button>
        <span class="muted" id="mk-asof"></span>
        <div class="mk-legend"><label style="opacity:${st.ma20 ? 1 : .55}"><input type="checkbox" hidden id="mk-ma20" ${st.ma20 ? 'checked' : ''}><span class="ln" style="background:#e08a1e"></span>月線</label><label style="opacity:${st.ma60 ? 1 : .55}"><input type="checkbox" hidden id="mk-ma60" ${st.ma60 ? 'checked' : ''}><span class="ln" style="background:#7b4fa0"></span>季線</label></div></div>
      <div id="mk-body"></div>`;
    U.$$('[data-t]', root).forEach((b) => (b.onclick = () => { st.tab = b.dataset.t; IS.render(); }));
    root.querySelector('#mk-ma20').onchange = (e) => { st.ma20 = e.target.checked; IS.render(); };
    root.querySelector('#mk-ma60').onchange = (e) => { st.ma60 = e.target.checked; IS.render(); };
    if (st.tab === 'tw') tw(root.querySelector('#mk-body'), root, M, date);
    else us(root.querySelector('#mk-body'), root);
  };

  function chg(v, d = 1, suf = '') {
    if (v == null || !isFinite(v)) return '';
    const c = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
    return `<span class="mk-chg ${c}">${v > 0 ? '▲' : v < 0 ? '▼' : ''} ${v > 0 ? '+' : ''}${U.fmt(v, d)}${suf}</span>`;
  }
  function card(k, title, ic, val, chgHtml, sub, wide) {
    return `<div class="mk-card ${wide ? 'w2' : ''}"><h3><span class="ic">${FICO[ic] || IS.ico(ic, 15)}</span>${title}</h3><button class="info-btn" data-help="${k}">${IS.ico('info', 12)} 說明</button>
      <div class="mk-val">${val}${chgHtml}</div><div class="mk-sub">${sub || ''}</div><div class="mk-sp" id="sp-${k}"></div></div>`;
  }
  const yfmt = (hi) => (x) => U.fmt(x, hi >= 100 ? 0 : 1);

  /** 卡片點開的大圖 */
  function big(title, dates, values, o = {}) {
    const ds = [], vs = [];
    dates.forEach((d, j) => { if (values[j] != null) { ds.push(d); vs.push(values[j]); } });
    if (!ds.length) return;
    const last = ds[ds.length - 1];
    const box = IS.modal.open(`<div class="zm-head"><h2>${title}</h2><span class="zm-last">最新 ${+last.slice(4, 6)}/${+last.slice(6)}</span><span class="zm-div"></span>
        ${[20, 60, 120, 0].map((n) => `<button class="zm-r" data-n="${n}">${n ? `近 ${n} 天` : '全部'}</button>`).join('')}
        <button class="zm-x" title="關閉"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 5l14 14M19 5 5 19"/></svg></button></div>
      <div class="zm-body"><div id="zm-c"></div><div class="zm-foot">${IS.ico('info', 13)} 滾輪放大縮小・按住左右拖曳・顯示 <b id="zm-rng"></b></div></div>`, 2, 'zm');
    box.querySelector('.zm-x').onclick = () => IS.modal.close(2);
    const rng = box.querySelector('#zm-rng');
    let pick = 60;
    const mark = () => U.$$('.zm-r', box).forEach((b) => b.classList.toggle('on', +b.dataset.n === pick));
    const z = C.zoom(box.querySelector('#zm-c'), { dates: ds, values: vs, height: Math.max(380, Math.min(640, window.innerHeight - 220)),
      fmtV: o.fmtV, fmtTip: o.fmtTip, fmtAxis: o.fmtAxis,
      onView: (a, b) => { rng.textContent = `${U.ymdDash(ds[a])}～${U.ymdDash(ds[b])}（${b - a + 1} 天）`; } });
    U.$$('.zm-r', box).forEach((b) => (b.onclick = () => { pick = +b.dataset.n; mark(); z.last(pick); }));
    mark(); z.last(60);
  }
  const PCT = { fmtV: (v) => U.fmt(v, 2) + '%', fmtTip: (v) => U.fmt(v, 2), fmtAxis: (v) => U.fmt(v, 0) };

  function tw(el, root, M, date) {
    if (!M) { el.innerHTML = '<div class="empty">大盤資料尚未產生</div>'; return; }
    let k = M.dates.indexOf(date);
    if (k < 0) k = M.dates.length - 1;
    root.querySelector('#mk-asof').textContent = `${U.ymdDash(M.dates[k])} 收盤`;
    const from = Math.max(0, k - WIN + 1);
    const sl = (arr) => arr.slice(from, k + 1);
    const labels = sl(M.dates).map(U.md);
    const upto = M.dates.slice(0, k + 1);
    const close = (arr) => arr.map((x) => (x ? x[3] : null));
    const maN = (arr, n, j) => { const xs = []; for (let t = j - n + 1; t <= j; t++) { if (t < 0 || arr[t] == null) return null; xs.push(arr[t]); } return xs.reduce((a, b) => a + b, 0) / n; };
    const idxCard = (key, name, series) => {
      const c = close(series);
      const v = c[k], p = c[k - 1];
      const ma60 = maN(c, 60, k);
      const dec = key === 'taiex' ? 0 : 2;
      return { html: card(key, name, 'bars', U.fmt(v, 0), chg(p ? (v / p - 1) * 100 : null, 2, '%'), `季線 ${U.fmt(ma60, dec)}　<span class="${U.cls(v - ma60)}">${ma60 ? U.pct(v / ma60 - 1, 1) : ''}</span>`),
        draw: () => C.area(document.getElementById('sp-' + key), { values: sl(c), labels, fill: '#2c6377', fillOp: .34, hint: '點一下看大圖（可縮放）',
          onClick: () => big(name, upto, c.slice(0, k + 1), { fmtV: (x) => U.fmt(x, dec), fmtTip: (x) => U.fmt(x, 2), fmtAxis: (x) => U.fmt(x, 0) }),
          refs: [
            { name: '月線', values: sl(c.map((x, j) => maN(c, 20, j))), color: '#e08a1e', show: st.ma20 },
            { name: '季線', values: sl(c.map((x, j) => maN(c, 60, j))), color: '#7b4fa0', show: st.ma60 }], fmtY: (x) => U.fmt(x, 0) }) };
    };
    const ratio = (mk) => M.dates.map((d, j) => {
      if (mk === 'all') { const a = M.mval.T[j], b = M.mval.O[j], x = M.mamt.T[j], y = M.mamt.O[j]; return a && b && x && y ? (a + b) / (x + y) * 100 : null; }
      return M.mval[mk][j] && M.mamt[mk][j] ? M.mval[mk][j] / M.mamt[mk][j] * 100 : null;
    });
    const mm = (mk) => M.mmth[mk].map((x) => (x && x[1] ? x[0] / x[1] * 100 : null));
    const pctCard = (key, name, bigTitle, ic, arr, wide, pending) => {
      const v = arr[k];
      let pj = k - 1; while (pj >= 0 && arr[pj] == null) pj--;
      const p = pj >= 0 ? arr[pj] : null;
      const sub = v == null && k === M.dates.length - 1 ? pending : `昨天 ${p != null ? U.fmt(p, 1) + '%' : '—'}`;
      const vals = sl(arr), fin = vals.filter((x) => x != null);
      return { html: card(key, name, ic, v != null ? U.fmt(v, 1) + '%' : '—', chg(v != null && p != null ? v - p : null, 1), sub, wide),
        draw: () => C.area(document.getElementById('sp-' + key), { values: vals, labels, fill: '#2c6377', fillOp: .34, xTicks: wide ? 5 : 3,
          fmtY: yfmt(fin.length ? Math.max(...fin) : 0), hint: '點一下看大圖（可縮放）',
          onClick: () => big(bigTitle, upto, arr.slice(0, k + 1), PCT) }) };
    };
    const keep = M.keep ? M.keep : null;
    const allCard = keep
      ? pctCard('all', '全市場擔保維持率（官方）', '全市場擔保維持率・官方（%）', 'coins', keep, true, '官方數字約 21:30 後公布')
      : pctCard('all', '全市場融資維持率（推估）', '全市場融資維持率・推估（%）', 'coins', ratio('all'), true, '融資資料尚未公布（約 21:00 後）');
    const cards = [idxCard('taiex', '加權指數', M.taiex), idxCard('tpex', '櫃買指數', M.tpex), allCard,
      pctCard('mmthT', '加權指數 MMTH', '加權指數 MMTH（%）', 'pct', mm('T'), false, '收盤資料尚未公布'),
      pctCard('mmthO', '櫃買指數 MMTH', '櫃買指數 MMTH（%）', 'pct', mm('O'), false, '收盤資料尚未公布'),
      pctCard('mT', '加權指數融資維持率', '加權指數融資維持率（%）', 'coins', ratio('T'), false, '融資資料尚未公布（約 21:00 後）'),
      pctCard('mO', '櫃買指數融資維持率', '櫃買指數融資維持率（%）', 'coins', ratio('O'), false, '融資資料尚未公布（約 21:00 後）')];
    const g = M._meta && M._meta.generatedAt ? M._meta.generatedAt : '';
    const upd = g ? `${+g.slice(5, 7)}/${+g.slice(8, 10)} ${g.slice(11, 16)}` : '';
    el.innerHTML = `<div class="mk-bar">${IS.ico('trend', 18)} 台股行情 <span class="badge">盤後</span><span class="t">更新 ${upd}</span></div>
      <div class="mk-grid">${cards.slice(0, 3).map((c) => c.html).join('')}</div><div class="mk-grid">${cards.slice(3).map((c) => c.html).join('')}</div>`;
    cards.forEach((c) => c.draw());
    U.$$('[data-help]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); helpPop(b, b.dataset.help); }));
  }

  /** 指數分時: 正規盤時間軸 (台灣時間,冬令 22:30～05:00),整點刻度、昨收虛線、不標 y 軸 */
  function usIntraday(box, d) {
    if (!d || !d.ts || !d.ts.length || !d.start || !d.end) { box.innerHTML = '<div class="muted us-empty">無分時資料</div>'; return; }
    const W = Math.max(240, box.clientWidth || 300), H = 92, padL = 4, padR = 16, padT = 6, padB = 20;
    const pts = d.ts.map((t, k) => [t, d.c[k]]).filter((p) => p[1] != null && p[0] >= d.start && p[0] <= d.end);
    if (!pts.length) { box.innerHTML = '<div class="muted us-empty">尚未開盤</div>'; return; }
    const vals = pts.map((p) => p[1]).concat(d.prev != null ? [d.prev] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals); if (hi === lo) { hi += 1; lo -= 1; }
    const X = (t) => padL + (W - padL - padR) * (t - d.start) / (d.end - d.start);
    const Y = (v) => padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo));
    const up = pts[pts.length - 1][1] >= (d.prev != null ? d.prev : pts[0][1]);
    const col = up ? '#d2403a' : '#1e9a52';
    const tw = (t) => { const x = new Date(t * 1000); return new Date(x.getTime() + (480 + x.getTimezoneOffset()) * 60000); };
    let ticks = ''; for (let t = Math.ceil(d.start / 3600) * 3600; t <= d.end; t += 3600) ticks += `<text x="${X(t)}" y="${H - 4}" text-anchor="middle">${tw(t).getHours()}:00</text>`;
    const path = pts.map((p, k) => `${k ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
    box.innerHTML = `<svg class="spark" viewBox="0 0 ${W} ${H}" width="100%" style="height:${H}px">
      ${d.prev != null ? `<line x1="${padL}" x2="${W - padR}" y1="${Y(d.prev)}" y2="${Y(d.prev)}" stroke="#9aa1a7" stroke-dasharray="3 3"/>` : ''}
      <line x1="${padL}" x2="${W - padR}" y1="${H - padB + 2}" y2="${H - padB + 2}" stroke="#e6e2da"/>
      <path d="${path}" fill="none" stroke="${col}" stroke-width="1.5"/>${ticks}</svg>`;
  }

  async function us(el, root) {
    el.innerHTML = '<div class="empty">美股資料載入中…</div>';
    const US = await D.get('us', 'us.json', { cache: 'no-cache' });
    if (!US) { el.innerHTML = '<div class="empty">美股資料尚未產生</div>'; return; }
    const br = US.breadth;
    const last = br.s5th.dates[br.s5th.dates.length - 1];
    root.querySelector('#mk-asof').textContent = last ? `${U.ymdDash(last)} 收盤（台灣隔天清晨）` : '';
    const h = new Date().getHours();
    const phase = h >= 5 && h < 16 ? '盤後' : h >= 16 && h < 22 ? '盤前' : '盤中';
    const gen = US._meta.generatedAt;
    const genTxt = `${+gen.slice(5, 7)}/${+gen.slice(8, 10)} ${gen.slice(11, 16)}`;
    const SYM = { dji: '^DJI', spx: '^GSPC', ixic: '^IXIC', sox: '^SOX' };
    // 參考站: 主數字＝指數;下面兩列 ETF、期貨 (期貨取整數)
    const cards = US.cards.map((c) => {
      const q = c.index || c.etfQuote || {};
      const row = (label, x, dec) => (x ? `<div class="us-row"><span class="l">${label}</span><b>${U.fmt(x.price, dec)}</b><span class="${U.cls(x.pct)}">${U.sgn(x.pct, 2, '%')}</span><span class="t">${x.time ? x.time.slice(6) : ''}</span></div>` : '');
      return `<div class="mk-card us"><h3>${c.name} <span class="sym">${SYM[c.key] || c.etf}</span></h3>
        <div class="mk-val us">${U.fmt(q.price, 2)} <span class="${U.cls(q.pct)}">${U.sgn(q.pct, 2, '%')}</span></div>
        <div class="us-intra" id="sp-us-${c.key}"></div><div class="mk-rows">${row('ETF ' + c.etf, c.etfQuote, 2)}${row('期貨', c.fut, 0)}</div></div>`;
    });
    const bc = [['us_mmth', 'MMTH', br.mmth], ['s5th', 'S5TH', br.s5th], ['ndth', 'NDTH', br.ndth], ['soxth', '費半 MMTH', br.soxth]].map(([k, name, b]) => {
      const arr = b.above.map((a, j) => (b.total[j] ? a / b.total[j] * 100 : null));
      const n = arr.length, v = arr[n - 1], p = arr[n - 2];
      const cnt = k === 'us_mmth' || n < 2 ? '' : `　${b.above[n - 2]} → ${b.above[n - 1]}/${b.total[n - 1]}`;
      return { k, b, arr, name, html: card(k, name, 'pct', v != null ? U.fmt(v, 1) + '%' : '—', chg(v != null && p != null ? v - p : null, 1), `昨天 ${U.fmt(p, 1)}%${cnt}`) };
    });
    el.innerHTML = `<div class="mk-bar">${IS.ico('trend', 18)} 美股行情 <span class="badge ${phase === '盤中' ? 'live' : ''}">${phase}</span><span class="t">更新 ${genTxt}</span></div>
      <div class="mk-grid">${cards.join('')}</div><div class="mk-grid">${bc.map((x) => x.html).join('')}</div>`;
    US.cards.forEach((c) => usIntraday(document.getElementById('sp-us-' + c.key), c.intraday));
    bc.forEach((x) => {
      const fin = x.arr.filter((v) => v != null);
      C.area(document.getElementById('sp-' + x.k), { values: x.arr.slice(-WIN), labels: x.b.dates.slice(-WIN).map(U.md), fill: '#2c6377', fillOp: .34, fmtY: yfmt(Math.max(...fin)), hint: '點一下看大圖（可縮放）',
        onClick: () => big(`${x.name}（%）`, x.b.dates, x.arr, PCT) });
    });
    U.$$('[data-help]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); helpPop(b, b.dataset.help); }));
  }
})();
