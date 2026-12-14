/* 資訊整合系統 — 產業觀測 (相對強弱 / 資金流向 一鍵切換;參考站 2026-12-09 改版) */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D, M = IS.M, C = IS.C;
  IS.pages = IS.pages || {};
  const PIN_KEY = 'is_ind_pins';
  const st = (IS._ind = IS._ind || { view: 'rs', main: 'all', per: { 1: true, 5: true, 10: true, 20: true }, funnel: null, sort: { k: 'lead', dir: -1 },
    fsort: { k: 'streak', dir: -1 }, ffun: null, fper: 5, open: new Set(), cmp: new Set(), help: false });
  const PL = { 1: '當日', 5: '5日', 10: '10日', 20: '20日' };
  const yi = (v, d = 2) => (v == null ? '—' : Math.abs(v) < 1 ? `${v > 0 ? '+' : v < 0 ? '-' : ''}${Math.round(Math.abs(v) * 1e4).toLocaleString()} 萬` : `${U.sgn(v, d)} 億`);
  const FUNNEL = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 3H2l8 9.46V19l4 2v-8.54z"/></svg>';

  /** 大盤列: 本站產業分類內全部個股的法人淨買賣超加總 (億;參考站「全部 N 檔合計」同口徑,當日實測相同) */
  const mktInstCache = {};
  function mktInst(i) {
    if (mktInstCache[i]) return mktInstCache[i];
    const codes = [...new Set(D.ind.subs.flatMap((s) => s.codes))].filter((c) => D.S[c] && D.S[c].cf[i] != null);
    const o = { n: codes.length };
    M.PERIODS.forEach((n) => (o['i' + n] = D.instOk[i] ? U.sum(codes.map((c) => M.instSum(c, i, n))) : null));
    return (mktInstCache[i] = o);
  }
  /** 子產業只有一家時,公司只跟大盤比 (參考站 2026-12-12) */
  const bases = (s, mkt) => (s.codes.length <= 1 ? [mkt] : [s, mkt]);

  IS.pages.industry = function (root, args) {
    if (args && args.main) { st.main = args.main; }
    if (args && args.sub != null) { st.open.add(+args.sub); if (args.focus) { st.main = 'all'; st.funnel = null; st.ffun = null; } }
    if (args && args.view) st.view = args.view;
    if (st.view === 'flow' && !D.profile) { root.innerHTML = '<div class="empty">載入中…</div>'; Promise.all([D.get('profile', 'profile.json'), D.get('holders', 'holders.json')]).then(() => IS.render(args)); return; }
    const i = IS.state.i;
    const pers = M.PERIODS.filter((n) => st.per[n]);
    if (!st.per[st.fper]) st.fper = pers[pers.length - 1];
    const mkt = M.mktObj(i);
    const pins = new Set(U.ls(PIN_KEY) || []);
    const flow = st.view === 'flow';
    let subs = M.subs(i).map((s) => Object.assign({}, s, { lead: M.lead(s, [mkt], pers),
      // 同領先期數時: 勾選的第一個期間 (通常是當日) 贏大盤越多越前面 (參考站實測 12/14: 4/4 依當日漲幅排)
      ex: s['r' + pers[0]] != null && mkt['r' + pers[0]] != null ? s['r' + pers[0]] - mkt['r' + pers[0]] : null }));
    const cntAll = subs.length;
    if (st.main !== 'all') subs = subs.filter((s) => s.main === st.main);
    const fcnt = {}; subs.forEach((s) => (fcnt[s.lead] = (fcnt[s.lead] || 0) + 1));
    const bcnt = { buy: subs.filter((s) => s.streak > 0).length, sell: subs.filter((s) => s.streak < 0).length };
    if (!flow && st.funnel != null) subs = subs.filter((s) => s.lead === st.funnel);
    if (flow && st.ffun) subs = subs.filter((s) => (st.ffun === 'buy' ? s.streak > 0 : s.streak < 0));
    const pin = (a, b) => (pins.has(b.i) ? 1 : 0) - (pins.has(a.i) ? 1 : 0);
    if (flow) {
      const { k: fk, dir } = st.fsort, pv = (s) => s['i' + st.fper];
      subs.sort((a, b) => pin(a, b) || (fk === 'streak' ? dir * ((a.streak || 0) - (b.streak || 0)) || (pv(b) || 0) - (pv(a) || 0) : dir * ((a['i' + fk] ?? -1e9) - (b['i' + fk] ?? -1e9))));
    } else {
      const sk = st.sort.k, dir = st.sort.dir;
      subs.sort((a, b) => {
        const p = pin(a, b); if (p) return p;
        const va = sk === 'lead' ? a.lead : a['r' + sk], vb = sk === 'lead' ? b.lead : b['r' + sk];
        if (va !== vb) return va == null ? 1 : vb == null ? -1 : dir * (va - vb);
        return (b.ex ?? -9) - (a.ex ?? -9);
      });
    }
    const tr = document.getElementById('is-topbar-right');
    tr.innerHTML = `<button class="pill sm" id="ind-ex">全部展開</button><button class="pill sm" id="ind-col">全部收合</button><button class="pill sm ${st.help ? 'on' : ''}" id="ind-help">${IS.ico('info', 12)} 說明</button>`;
    tr.querySelector('#ind-ex').onclick = () => { subs.forEach((s) => st.open.add(s.i)); IS.render(); };
    tr.querySelector('#ind-col').onclick = () => { st.open.clear(); IS.render(); };
    tr.querySelector('#ind-help').onclick = () => { st.help = !st.help; IS.render(); };

    const mains = D.ind.mains;
    const cell = (v, win, gold) => `<span class="cell ${win ? (gold ? 'gd' : 'bl') : ''} ${U.cls(v)}">${U.pct(v)}</span>`;
    const fcell = (v, n, big) => `<span class="cell fl ${n === st.fper ? 'bl' : ''} ${U.cls(v)}" data-fper="${n}" ${big ? 'style="font-size:18px"' : ''}>${v == null ? '—' : U.sgn(v, 2)}</span>`;
    const seg = `<span class="ind-view"><button data-view="rs" class="${flow ? '' : 'on'}">相對強弱</button><button data-view="flow" class="${flow ? 'on' : ''}">資金流向</button></span>`;
    // 參考站: 選項後面附各主產業的法人買賣超 (資金流向所看的期間,預設 5 日)
    const allSubs = M.subs(i), FL = st.fper === 1 ? '當日' : `${st.fper}日`;
    const mainFlow = (id) => U.sum(allSubs.filter((x) => id === 'all' || x.main === id).map((x) => x['i' + st.fper]));
    const ff = (v) => (v == null ? '' : `　${FL} ${v > 0 ? '+' : v < 0 ? '−' : ''}${U.fmt(Math.abs(v), 2)} 億`);
    const mainSel = `<select class="ind-mainsel" id="ind-main"><option value="all">主產業：全部（${cntAll}）${ff(D.instOk[i] ? mainFlow('all') : null)}</option>${mains.map((m) => `<option value="${m.id}" ${st.main === m.id ? 'selected' : ''}>${m.id === '—' ? '其他' : m.id + ' ' + m.name}（${m.subs.length}）${ff(D.instOk[i] ? mainFlow(m.id) : null)}</option>`).join('')}</select>`;
    const funnel = flow
      ? `<div class="funnel c"><button class="sortbtn" id="ind-funnel">${FUNNEL} 買賣天數 ${st.fsort.k === 'streak' ? (st.fsort.dir < 0 ? '▼' : '▲') : ''}</button>
          <div class="funnel-menu" id="ind-fmenu" hidden><div data-ff="all" class="${!st.ffun ? 'on' : ''}"><span>全部</span><span>${bcnt.buy + bcnt.sell}</span></div>
          <div data-ff="buy" class="${st.ffun === 'buy' ? 'on' : ''}"><span>連買</span><span>${bcnt.buy}</span></div><div data-ff="sell" class="${st.ffun === 'sell' ? 'on' : ''}"><span>連賣</span><span>${bcnt.sell}</span></div>
          <div data-ff="sort" style="border-top:1px solid var(--line);margin-top:4px">依買賣天數排序</div></div></div>`
      : `<div class="funnel c"><button class="sortbtn" id="ind-funnel">${FUNNEL} 領先期數 ${st.sort.k === 'lead' ? (st.sort.dir < 0 ? '▼' : '▲') : ''}</button>
          <div class="funnel-menu" id="ind-fmenu" hidden><div data-f="all" class="${st.funnel == null ? 'on' : ''}"><span>全部</span><span>${subs.length}</span></div>
          ${Array.from({ length: pers.length + 1 }, (_, k) => pers.length - k).map((k) => `<div data-f="${k}" class="${st.funnel === k ? 'on' : ''}"><span>${k}/${pers.length}</span><span>${fcnt[k] || 0}</span></div>`).join('')}
          <div data-f="sort" style="border-top:1px solid var(--line);margin-top:4px">依領先期數排序</div></div></div>`;
    const sortMark = (n) => (flow ? (st.fsort.k == n ? (st.fsort.dir < 0 ? '▼' : '▲') : '⇅') : (st.sort.k == n ? (st.sort.dir < 0 ? '▼' : '▲') : '⇅'));
    const head = `
      <div class="card-head ind-head ind-grid"><div class="ttl">${IS.ico('trend', 18)} 產業觀測 ${seg} ${mainSel}</div>
          ${funnel}
          ${M.PERIODS.map((n) => `<div class="c"><label class="perl"><input type="checkbox" data-per="${n}" ${st.per[n] ? 'checked' : ''}><span data-hper="${n}" style="cursor:pointer">${PL[n]}</span> <span data-sort="${n}" style="cursor:pointer">${sortMark(n)}</span></label></div>`).join('')}
          <div class="c">${flow ? '<span class="ind-unit">單位：億元</span>' : `<button class="ind-cmpbtn" id="ind-cmp">比較圖${st.cmp.size ? `（${st.cmp.size}）` : ''}</button>${st.cmp.size ? '<button class="ind-cmpclr" id="ind-cmpclr" title="清除勾選">✕</button>' : ''}`}</div>
        </div>`;
    const helpHtml = !st.help ? '' : flow ? `<div class="help-grid" style="margin-bottom:14px">
        <div><h4>數字怎麼算</h4><p>子產業的當日、5 日、10 日、20 日＝所有成分股<b>三大法人買賣超加總</b>，單位億元。大盤列＝本站全部個股加總。</p></div>
        <div><h4>切換期間</h4><p>點表頭的期間，或子產業列上的數字，就換成看那一段：排序、展開後的摘要、企業表一起換。</p></div>
        <div><h4>比例與連續天數</h4><p>買賣比例＝這檔買超佔這組買超企業合計的比例（紅），賣超同理（綠）。股份買賣超比＝期間法人累計淨買賣超股數 ÷ 公司已發行股數（股本 ÷ 面額 10 元），正數越高＝法人淨買進的股份比例越高。連續天數＝到所看那天為止，法人連續買超或賣超幾天。</p></div>
        <div><h4>大戶持股</h4><p>集保持股 400 張、1,000 張以上股東的合計持股比例。近 4 週趨勢是 5 個週資料點，紅色＝4 週下來增加，綠色＝減少。</p></div>
        <div><h4>資料更新時間</h4><p>平日（台灣時間）：收盤後約 19:00 收盤價、大盤、三大法人；約 21:30 融資融券；週六上午 集保大戶持股。頁面右上「資料更新」是網站資料最後一次更新的時間。</p></div></div>`
      : `<div class="help-grid" style="margin-bottom:14px">
        <div><h4>子產業領先期數</h4><p>在勾選的期間（當日、5 日、10 日、20 日），子產業漲跌幅（所有成分股的平均）<b>高於大盤</b>的期數。例：勾 4 個期間、贏大盤 3 個 → 3/4。</p></div>
        <div><h4>企業領先期數</h4><p>在勾選的期間，個股漲跌幅<b>同時高於</b>所屬子產業與大盤的期數；只高於其中一項不算。子產業只有一家公司時，只跟大盤比。</p></div>
        <div><h4>色彩識別</h4><p><span class="cell bl">藍色底</span>＝產業領先（產業 > 大盤）；<span class="cell gd">金色底</span>＝企業領先（個股同時 > 產業與大盤）。膠囊顏色越深、領先越多期。</p></div>
        <div><h4>篩選與排序</h4><p>漏斗可只看特定領先期數（例如只看 4/4）。預設依領先期數由多到少；期數一樣時，各期贏大盤越多的排越前面（大盤下跌時跌得比大盤少也算贏）。📌 可把子產業釘在最上面。大盤一律用加權指數。</p></div>
        <div><h4>資料更新時間</h4><p>平日（台灣時間）：收盤後約 19:00 收盤價與三大法人；約 21:30 融資融券；週六上午 集保大戶持股。頁面右上「資料更新」是網站資料最後一次更新的時間。</p></div></div>`;
    const MI = flow ? mktInst(i) : null;
    const rowsHtml = subs.map((s) => {
      const open = st.open.has(s.i);
      const sk = s.streak ? `<span class="fl-st ${s.streak > 0 ? 'up' : 'down'}">${s.streak > 0 ? '連買' : '連賣'} ${Math.abs(s.streak)} 日</span>` : '<span class="muted">—</span>';
      let html = `<div class="ind-grid ind-row ${open ? 'open' : ''}" data-sub="${s.i}">
        <div class="tw" data-tog="${s.i}">${open ? '▼' : '▶'}</div>
        <div class="nm"><span class="t" data-pop="${s.i}">${U.esc(s.name)}</span> <span class="tag mk">${s.n} 檔</span> <span class="pin ${pins.has(s.i) ? 'on' : ''}" data-pin="${s.i}" title="釘選">${IS.ico('pin', 13)}</span></div>
        <div class="c">${flow ? sk : `<span class="chip lead-${Math.round(s.lead / pers.length * 4)}">${s.lead}/${pers.length}</span>`}</div>
        ${M.PERIODS.map((n) => `<div class="c">${st.per[n] ? (flow ? fcell(s['i' + n], n) : cell(s['r' + n], s['r' + n] != null && mkt['r' + n] != null && s['r' + n] > mkt['r' + n])) : ''}</div>`).join('')}
        <div class="c">${flow ? '' : `<input type="checkbox" data-cmp="s${s.i}" ${st.cmp.has('s' + s.i) ? 'checked' : ''}>`}</div></div>`;
      if (open) html += flow ? flowBody(s, i) : rsBody(s, i, mkt, pers, cell, args);
      return html;
    }).join('');
    const mktRow = flow
      ? `<div class="ind-grid ind-row mkt"><div></div><div class="nm"><span class="ind-mkt-tag">大盤</span> <span class="muted">法人淨買賣超（全部 ${MI.n.toLocaleString()} 檔合計）</span></div><div></div>
          ${M.PERIODS.map((n) => `<div class="c">${st.per[n] ? fcell(MI['i' + n], n, true) : ''}</div>`).join('')}<div></div></div>`
      : `<div class="ind-grid ind-row mkt"><div></div><div class="nm"><span class="ind-mkt-tag">大盤</span> <span class="muted">加權指數</span></div><div></div>
          ${M.PERIODS.map((n) => `<div class="c">${st.per[n] ? `<span class="cell ${U.cls(mkt['r' + n])}" style="font-size:18px">${U.pct(mkt['r' + n])}</span>` : ''}</div>`).join('')}<div></div></div>`;
    root.innerHTML = `${helpHtml}<div class="card ind-card">${head}${mktRow}
      ${rowsHtml || '<div class="empty">沒有符合的子產業</div>'}</div>`;

    // events
    const toTop = () => { const c = root.querySelector('.ind-card'); if (c && c.getBoundingClientRect().top < 120) window.scrollTo({ top: c.getBoundingClientRect().top + window.scrollY - 140 }); };
    const rerender = (top) => { IS.render(); if (top) toTop(); };
    U.$$('[data-view]', root).forEach((b) => (b.onclick = () => { st.view = b.dataset.view; rerender(true); }));
    root.querySelector('#ind-main').onchange = (e) => { st.main = e.target.value; st.funnel = null; st.ffun = null; rerender(true); };
    const fm = root.querySelector('#ind-fmenu');
    root.querySelector('#ind-funnel').onclick = (e) => { e.stopPropagation(); fm.hidden = !fm.hidden; };
    fm.onclick = (e) => {
      const t = e.target.closest('[data-f],[data-ff]'); if (!t) return;
      if (t.dataset.ff) { const f = t.dataset.ff; if (f === 'sort') st.fsort = { k: 'streak', dir: st.fsort.k === 'streak' ? -st.fsort.dir : -1 }; else st.ffun = f === 'all' ? null : f; }
      else { const f = t.dataset.f; if (f === 'sort') st.sort = { k: 'lead', dir: st.sort.k === 'lead' ? -st.sort.dir : -1 }; else st.funnel = f === 'all' ? null : +f; }
      rerender(true);
    };
    U.$$('[data-per]', root).forEach((x) => (x.onchange = () => { const on = Object.values(st.per).filter(Boolean).length; if (!x.checked && on <= 1) { x.checked = true; return; } st.per[x.dataset.per] = x.checked; st.funnel = null; rerender(true); }));
    U.$$('[data-sort]', root).forEach((x) => (x.onclick = (e) => {
      e.preventDefault(); const k = +x.dataset.sort;
      if (flow) { st.fper = k; st.fsort = { k, dir: st.fsort.k === k ? -st.fsort.dir : -1 }; } else st.sort = { k, dir: st.sort.k === k ? -st.sort.dir : -1 };
      rerender(true);
    }));
    // 資金流向: 點表頭期間名稱或格子上的數字 → 換看那一段
    U.$$('[data-hper]', root).forEach((x) => (x.onclick = (e) => { if (!flow) return; e.preventDefault(); st.fper = +x.dataset.hper; if (st.fsort.k !== 'streak') st.fsort = { k: st.fper, dir: -1 }; rerender(true); }));
    U.$$('[data-fper]', root).forEach((x) => (x.onclick = (e) => { e.stopPropagation(); st.fper = +x.dataset.fper; if (st.fsort.k !== 'streak') st.fsort = { k: st.fper, dir: -1 }; IS.render(); }));
    U.$$('[data-tog]', root).forEach((x) => (x.onclick = () => { const k = +x.dataset.tog; st.open.has(k) ? st.open.delete(k) : st.open.add(k); IS.render(); }));
    U.$$('[data-pin]', root).forEach((x) => (x.onclick = () => { const k = +x.dataset.pin; pins.has(k) ? pins.delete(k) : pins.add(k); U.ls(PIN_KEY, [...pins]); IS.render(); }));
    U.$$('[data-pop]', root).forEach((x) => (x.onclick = () => IS.openSub(+x.dataset.pop)));
    U.$$('[data-stock]', root).forEach((x) => (x.onclick = () => IS.openStock(x.dataset.stock)));
    U.$$('[data-star]', root).forEach((x) => (x.onclick = (e) => { e.stopPropagation(); IS.WL.pop(x, x.dataset.star, (on) => (x.textContent = on ? '★' : '☆')); }));
    U.$$('[data-cmpall]', root).forEach((x) => (x.onclick = () => {
      const s0 = subs.find((s) => s.i === +x.dataset.cmpall); if (!s0) return;
      const keys = s0.codes.map((c) => 'c' + c); const allOn = keys.every((k) => st.cmp.has(k));
      keys.forEach((k) => (allOn ? st.cmp.delete(k) : st.cmp.add(k))); IS.render();
    }));
    if (args && args.focus && args.sub != null) {
      // 搜尋/自選清單跳過來: 捲到該子產業 (有指定股票就捲到那一列並標出來)
      const row = (args.mark && root.querySelector(`[data-mrow="${args.mark}"]`)) || root.querySelector(`.ind-row[data-sub="${+args.sub}"]`);
      if (row) setTimeout(() => { window.scrollTo({ top: row.getBoundingClientRect().top + window.scrollY - (args.mark ? 260 : 170), behavior: 'smooth' }); row.classList.add('flash'); setTimeout(() => row.classList.toggle('flash', false), 2400); }, 30);
    }
    U.$$('[data-cmp]', root).forEach((x) => (x.onchange = () => { x.checked ? st.cmp.add(x.dataset.cmp) : st.cmp.delete(x.dataset.cmp); IS.render(); }));
    const cb = root.querySelector('#ind-cmp'); if (cb) cb.onclick = () => { if (st.cmp.size < 1) { U.toast('先勾選子產業或個股'); return; } openCompare(); };
    const cc = root.querySelector('#ind-cmpclr'); if (cc) cc.onclick = () => { st.cmp.clear(); IS.render(); };
    U.$$('[data-fl-sort]', root).forEach((th) => (th.onclick = () => { const k = th.dataset.flSort; st.ftab = { k, dir: st.ftab && st.ftab.k === k ? -st.ftab.dir : -1 }; IS.render(); }));
    document.addEventListener('click', () => (fm.hidden = true), { once: true });
  };

  // ── 相對強弱: 展開的成分股 ──
  function rsBody(s, i, mkt, pers, cell, args) {
    const bs = bases(s, mkt);
    const mem = s.codes.map((c) => { const o = M.stock(c, i) || {}; return Object.assign({ code: c, lead: M.lead(o, bs, pers) }, o); })
      .sort((a, b) => b.lead - a.lead || (b.r1 || -9) - (a.r1 || -9));
    const mark = args && args.mark;
    return `<div class="ind-sub">${mem.map((o, mk) => `<div class="ind-grid ind-row ${mark === o.code ? 'mark' : ''}" data-mrow="${o.code}">
      <div></div><div class="nm"><span class="t" style="cursor:pointer" data-stock="${o.code}">${U.esc(D.name(o.code))}</span> <span class="muted">${o.code}</span> <span class="tag mk ${D.marketLabel(o.code) === '上櫃' ? 'otc' : ''}">${D.marketLabel(o.code)}</span> <span class="star ${IS.WL.has(o.code) ? 'on' : ''}" data-star="${o.code}">${IS.WL.has(o.code) ? '★' : '☆'}</span></div>
      <div class="c"><span class="chip glead-${Math.round(o.lead / pers.length * 4)}" style="font-size:13px;min-width:40px">${o.lead}/${pers.length}</span></div>
      ${M.PERIODS.map((n) => `<div class="c">${st.per[n] ? cell(o['r' + n], o['r' + n] != null && bs.every((b) => b['r' + n] != null && o['r' + n] > b['r' + n]), true) : ''}</div>`).join('')}
      <div class="c"><input type="checkbox" data-cmp="c${o.code}" ${st.cmp.has('c' + o.code) ? 'checked' : ''}>${mk === 0 ? `<button class="ind-all" data-cmpall="${s.i}">全選</button>` : ''}</div></div>`).join('')}</div>`;
  }

  // ── 資金流向: 展開的摘要 + 企業法人動向 ──
  function trend5(code, date, f) {
    const H = D.holders; if (!H || !H.s[code]) return '';
    let k = -1; for (let j = H.dates.length - 1; j >= 0; j--) if (H.dates[j] <= date) { k = j; break; }
    const rows = H.s[code], vals = [];
    for (let j = k; j >= 0 && vals.length < 5; j--) if (rows[j]) vals.unshift(rows[j][f]);
    if (vals.length < 2) return '<span class="muted">—</span>';
    const lo = Math.min(...vals), hi = Math.max(...vals), up = vals[vals.length - 1] >= vals[0], col = up ? '#d9534f' : '#2ea866';
    return `<svg class="fl-tr" width="40" height="18" viewBox="0 0 40 18">${vals.map((v, k2) => { const h = 4 + (hi > lo ? (v - lo) / (hi - lo) * 14 : 7); return `<rect x="${k2 * 8}" y="${18 - h}" width="6" height="${h}" rx="1" fill="${col}" opacity="${k2 === vals.length - 1 ? 1 : 0.6}"/>`; }).join('')}</svg>`;
  }
  function flowBody(s, i) {
    const n = st.fper, date = IS.curDate();
    const mem = s.codes.filter((c) => D.S[c]).map((c) => {
      const o = M.stock(c, i) || {}, h = M.holder(c, date) || {}, cap = D.profile && D.profile[c] && D.profile[c].cap;
      const lots = D.instOk[i] ? M.instLots(c, i, n) : null;
      return { code: c, v: o['i' + n], streak: o.streak, sr: cap && lots != null ? lots / (cap * 1e4) * 100 : null, p400: h.p400, p1000: h.p1000 };
    });
    const buy = mem.filter((m) => m.v > 0), sell = mem.filter((m) => m.v < 0);
    // 參考站: 每家先四捨五入到萬再加總 (例 -283 萬 + -6,687 萬 = -6,970 萬)
    const r4 = (x) => Math.round(x * 1e4) / 1e4;
    const sb = U.sum(buy.map((m) => r4(m.v))) || 0, ss = U.sum(sell.map((m) => r4(m.v))) || 0;
    mem.forEach((m) => (m.ratio = m.v > 0 && sb ? m.v / sb : m.v < 0 && ss ? m.v / ss : null));
    const tk = st.ftab && st.ftab.k, td = st.ftab ? st.ftab.dir : -1;
    mem.sort((a, b) => (tk ? td * ((a[tk] ?? -1e9) - (b[tk] ?? -1e9)) : (b.v ?? -1e9) - (a.v ?? -1e9)));
    const L = n === 1 ? '當日' : `${n}日`;
    const srF = (x) => (x == null ? '—' : `<span class="${U.cls(x)}">${x > 0 ? '+' : ''}${U.fmt(x, Math.abs(x) < 0.1 ? 3 : 2)}%</span>`);
    const th = (k, l, cls = '') => `<th class="${cls}" rowspan="2" data-fl-sort="${k}">${l}</th>`;
    return `<div class="ind-sub fl-body">
      <div class="fl-sum"><div class="fl-sum-t">${IS.ico('coins', 18)} ${L}法人買賣超摘要</div>
        <div class="b buy"><div class="k">買超企業合計</div><div class="v up">${yi(sb)}</div><div class="s">${buy.length} 家企業</div></div>
        <div class="b sell"><div class="k">賣超企業合計</div><div class="v down">${yi(ss)}</div><div class="s">${sell.length} 家企業</div></div>
        <div class="b net"><div class="k">產業淨買超</div><div class="v ${U.cls(s['i' + n])}">${yi(s['i' + n])}</div></div></div>
      <div class="fl-cap">${IS.ico('users', 15)} 企業法人動向</div>
      <table class="fl-tb"><thead>
        <tr><th rowspan="2" class="nm">企業（代號）</th>${th('v', `${L}法人買賣超`, 'r2s')}${th('ratio', '買賣比例', 'r2s')}${th('sr', '股份買賣超比', 'r2s')}${th('streak', '連續天數', 'c r2s')}<th colspan="2" class="g4 c gh">400 張大戶</th><th colspan="2" class="g1 c gh">1,000 張大戶</th></tr>
        <tr class="r2"><th class="g4 c">持股比</th><th class="g4 c">近 4 週趨勢</th><th class="g1 c">持股比</th><th class="g1 c">近 4 週趨勢</th></tr></thead>
        <tbody>${mem.map((m) => `<tr>
          <td class="nm"><span class="star ${IS.WL.has(m.code) ? 'on' : ''}" data-star="${m.code}">${IS.WL.has(m.code) ? '★' : '☆'}</span> <span class="t" data-stock="${m.code}">${U.esc(D.name(m.code))}</span> <span class="muted">${m.code}</span></td>
          <td class="${U.cls(m.v)}">${yi(m.v)}</td>
          <td class="${m.v > 0 ? 'up' : m.v < 0 ? 'down' : ''}">${m.ratio == null ? '—' : U.fmt(m.ratio * 100, 1) + '%'}</td>
          <td>${srF(m.sr)}</td>
          <td class="c">${m.streak ? `<span class="fl-st ${m.streak > 0 ? 'up' : 'down'}">${m.streak > 0 ? '連買' : '連賣'} ${Math.abs(m.streak)} 日</span>` : '—'}</td>
          <td class="g4 c">${m.p400 == null ? '—' : U.fmt(m.p400, 1) + '%'}</td><td class="g4 c">${trend5(m.code, date, 0)}</td>
          <td class="g1 c">${m.p1000 == null ? '—' : U.fmt(m.p1000, 1) + '%'}</td><td class="g1 c">${trend5(m.code, date, 1)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  // ── 比較圖 (參考站版型: 彩色膠囊、右側名稱標籤可點關線、產生影片) ──
  const cs = { span: 20, from: null, hide: new Set(), only: false };
  const CMP_COL = ['#2e64a8', '#e8892f', '#3f9a5c', '#c0467a', '#8a5cc2', '#c9a23a', '#2a9bb0', '#b8613f', '#5b6b78', '#d1689a'];
  function openCompare() {
    const box = IS.modal.open(`<div class="gc-head"><b>子產業、個股比較（自選 <span id="cmp-n"></span> 項）</b><span class="vs" id="cmp-vs"></span>
        <span class="gc-seg"><button data-s="intraday" disabled title="尚無盤中分時資料">分時</button><button data-s="5">近 5 日</button><button data-s="10">近 10 日</button><button data-s="20">近 20 日</button><button data-s="c">自訂</button></span>
        <span class="gc-cust" hidden>起 <input type="date" id="gc-from"> <button id="gc-go">套用</button></span>
        <button class="gc-x" title="關閉"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 5l14 14M19 5 5 19"/></svg></button></div>
      <div class="gc-chips" id="gc-chips"></div><div class="gc-chart" id="gc-chart"></div>`, 2, 'gc');
    box.querySelector('.gc-x').onclick = () => IS.modal.close(2);
    const cv = document.createElement('canvas'); box.querySelector('#gc-chart').appendChild(cv);
    const tip = document.createElement('div'); tip.className = 'chart-tip'; tip.hidden = true; box.querySelector('#gc-chart').appendChild(tip);
    let G = null, hover = -1, last = null;
    const items = () => [...st.cmp].map((id, k) => {
      const isSub = id[0] === 's';
      const codes = isSub ? D.ind.subs[+id.slice(1)].codes.filter((c) => D.S[c]) : [id.slice(1)];
      return { k: id, sub: isSub, name: isSub ? D.ind.subs[+id.slice(1)].name : `${D.name(id.slice(1))}`, col: CMP_COL[k % CMP_COL.length], lw: isSub ? 2.6 : 1.8, codes };
    });
    const chips = (its) => {
      const ch = (k, name, col) => `<button class="gc-chip ${cs.hide.has(k) ? '' : 'on'}" data-k="${k}"><i style="background:${col}"></i>${U.esc(name)}</button>`;
      box.querySelector('#gc-chips').innerHTML = its.map((it) => ch(it.k, it.name, it.col)).join('') + '<span class="gc-sep"></span>' + ch('idx', '加權指數', '#555')
        + '<span class="gc-sep"></span><button class="gc-act" data-a="only">只有產業</button><button class="gc-act" data-a="all">全部</button><span class="gc-sep"></span>'
        + `<button class="gc-video" id="gc-video">▶ 產生影片</button><select class="gc-add" id="gc-add"><option value="">＋ 加入其他族群</option>${D.ind.subs.filter((s) => !st.cmp.has('s' + s.i)).map((s) => `<option value="s${s.i}">${U.esc(s.name)}</option>`).join('')}</select>`;
      U.$$('.gc-chip', box).forEach((b) => (b.onclick = () => { const k = b.dataset.k; cs.hide.has(k) ? cs.hide.delete(k) : cs.hide.add(k); draw(); }));
      U.$$('.gc-act', box).forEach((b) => (b.onclick = () => { cs.hide.clear(); if (b.dataset.a === 'only') its.filter((x) => !x.sub).forEach((x) => cs.hide.add(x.k)); draw(); }));
      box.querySelector('#gc-add').onchange = (e) => { if (e.target.value) { st.cmp.add(e.target.value); draw(); IS.render(); } };
      box.querySelector('#gc-video').onclick = async () => {
        if (!its.some((x) => !cs.hide.has(x.k)) && cs.hide.has('idx')) { U.toast('至少要顯示一條線'); return; }
        // 先把「最早」起點需要的月份載完 (載入較早月份會讓日期索引位移,所以載完才算索引)
        await D.ensureFor(D.dateIdx[IS.curDate()], 170);
        const ii = D.dateIdx[IS.curDate()];
        const vis = its.filter((x) => !cs.hide.has(x.k)).map((x) => ({ ...x }));
        if (!cs.hide.has('idx')) vis.push({ k: 'idx', name: '加權指數', col: '#555', lw: 1.6, dash: true, idx: D.taiex });
        IS.trendVideo(box, { title: '子產業、個股比較', items: vis, span: last ? last.span : 20, endIdx: ii, minIdx: Math.max(0, ii - 140) });
      };
    };
    async function draw() {
      const its = items();
      box.querySelector('#cmp-n').textContent = its.length;
      box.querySelector('#cmp-vs').textContent = `走勢比較（${its.filter((x) => x.sub).length} 組，每條＝成員平均）`;
      chips(its);
      U.$$('.gc-seg button', box).forEach((b) => b.classList.toggle('on', cs.from ? b.dataset.s === 'c' : +b.dataset.s === cs.span));
      const ii = D.dateIdx[IS.curDate()];
      let from;
      if (cs.from) { await D.ensureFor(ii, 400); from = D.dates.findIndex((d) => d >= cs.from); if (from < 0 || from >= ii) from = Math.max(0, ii - 20); }
      else { await D.ensureFor(ii, cs.span + 1); from = Math.max(0, ii - cs.span); }
      const labels = D.dates.slice(from, ii + 1);
      const ser = its.filter((x) => !cs.hide.has(x.k)).map((x) => ({ k: x.k, name: x.name, col: x.col, lw: x.lw, v: IS.retSeries(x.codes, from, ii) }));
      if (!cs.hide.has('idx')) ser.unshift({ k: 'idx', name: '加權指數', col: '#555', lw: 1.6, dash: true, v: IS.idxSeries(D.taiex, from, ii) });
      last = { span: ii - from };
      const W = box.querySelector('#gc-chart').clientWidth || 1200, H = 500, dpr = window.devicePixelRatio || 1;
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      G = IS.trendDraw(g, { W, H, labels, series: ser, hover });
      G.labels = labels; G.ser = ser;
      if (hover >= 0 && hover < labels.length) {
        tip.innerHTML = `<b>${U.ymd(labels[hover])}</b><br>` + ser.slice().sort((a, b) => (b.v[hover] ?? -1e9) - (a.v[hover] ?? -1e9)).map((s) => `<span style="color:${s.col}">●</span> ${U.esc(s.name)}：${s.v[hover] == null ? '—' : U.sgn(s.v[hover], 1, '%')}`).join('<br>');
        tip.hidden = false; tip.style.left = (G.X(hover) > W - 420 ? G.X(hover) - 230 : G.X(hover) + 14) + 'px'; tip.style.top = '20px';
      } else tip.hidden = true;
    }
    cv.addEventListener('mousemove', (e) => {
      if (!G) return; const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      cv.style.cursor = G.boxes.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) ? 'pointer' : '';
      const k = Math.round((x - G.padL) / G.iw * (G.n - 1)); const nh = x <= G.padL + G.iw && k >= 0 && k < G.n ? k : -1; if (nh !== hover) { hover = nh; draw(); }
    });
    cv.addEventListener('mouseleave', () => { hover = -1; draw(); });
    // 點右邊的名稱就關掉那條線 (參考站 2026-12-09)
    cv.addEventListener('click', (e) => {
      if (!G) return; const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const b = G.boxes.find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h); if (b) { cs.hide.add(b.k); draw(); }
    });
    U.$$('.gc-seg button', box).forEach((b) => (b.onclick = () => {
      if (b.disabled) return;
      if (b.dataset.s === 'c') { const c = box.querySelector('.gc-cust'); c.hidden = !c.hidden; return; }
      cs.span = +b.dataset.s; cs.from = null; box.querySelector('.gc-cust').hidden = true; draw();
    }));
    box.querySelector('#gc-go').onclick = () => { const v = box.querySelector('#gc-from').value; if (v) { cs.from = v.replace(/-/g, ''); box.querySelector('.gc-cust').hidden = true; draw(); } };
    draw();
  }

  // ── 子產業彈窗 ──
  const FCOLS = [
    ['獲利能力', [['rev', '營收（億）'], ['gm', '毛利率'], ['om', '營業利益率'], ['nm', '稅後淨利率'], ['eps', 'EPS'], ['roe', 'ROE'], ['roa', 'ROA']]],
    ['財務體質', [['debt', '負債比'], ['ocfni', '營業現金流對淨利比']]],
    ['成長表現', [['revg', '營收成長率'], ['opg', '營業利益成長率'], ['nig', '稅後淨利成長率'], ['epsg', 'EPS 成長率'], ['roag', 'ROA 成長率'], ['ocfg', '現金流量成長率']]],
    ['營運動能', [['capex', '資本支出 %'], ['contract', '合約負債佔營收'], ['lev', '營運槓桿']]],
  ];
  const CCOLS = [
    ['法人買賣', [['i1', '法人買賣超・近 1 日（億）'], ['i5', '法人買賣超・近 5 日（億）'], ['i10', '法人買賣超・近 10 日（億）'], ['streak', '法人連續買賣超・天數（天）']]],
    ['大戶持股', [['p400', '400 張以上持股'], ['d400', '400 張以上持股・週增減（百分點）'], ['p1000', '1000 張以上持股'], ['d1000', '1000 張以上持股・週增減（百分點）']]],
    ['個股融資', [['mr', '融資維持率']]],
  ];
  const FDEF = ['rev', 'gm', 'om', 'nm', 'lev'], CDEF = ['i1', 'i5', 'streak', 'p400', 'd400'];
  const ps = { per: 'q1', open: null };
  // 選擇指標分組圖示 (參考站: 金色實心)
  const GOLDI = '#c9973a';
  const GI = (k) => ({
    dollar: `<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7.5" fill="${GOLDI}"/><text x="8" y="11.6" text-anchor="middle" font-size="10" font-weight="700" fill="#fff" font-family="Arial">$</text></svg>`,
    shieldF: `<svg width="16" height="16" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="${GOLDI}"/><path d="m8.5 12 2.5 2.5 4.5-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`,
    growthF: `<svg width="16" height="16" viewBox="0 0 16 16"><path d="M1.5 14.5h13" stroke="${GOLDI}" stroke-width="1.4"/><rect x="2.5" y="9" width="2.6" height="5" fill="${GOLDI}"/><rect x="6.7" y="6" width="2.6" height="8" fill="${GOLDI}"/><rect x="10.9" y="3" width="2.6" height="11" fill="${GOLDI}"/><path d="M2 7 7 3.5 9.5 5 14 1.5" fill="none" stroke="${GOLDI}" stroke-width="1.2"/></svg>`,
    gaugeF: `<svg width="17" height="16" viewBox="0 0 24 22"><path d="M2.5 17a9.5 9.5 0 1 1 19 0" fill="none" stroke="${GOLDI}" stroke-width="3" stroke-linecap="round"/><path d="m12 17 5-6" stroke="${GOLDI}" stroke-width="2.6" stroke-linecap="round"/></svg>`,
    usersF: `<svg width="17" height="16" viewBox="0 0 24 22"><circle cx="9" cy="6.5" r="4" fill="${GOLDI}"/><path d="M1.5 20c0-4.2 3.4-7 7.5-7s7.5 2.8 7.5 7z" fill="${GOLDI}"/><circle cx="17" cy="7.5" r="3.2" fill="${GOLDI}" opacity=".75"/><path d="M15.5 13.2c4 .2 7 2.7 7 6.8h-4.6c0-2.6-.9-5-2.4-6.8z" fill="${GOLDI}" opacity=".75"/></svg>`,
  }[k] || '');
  IS.GI = GI;
  IS.openSub = async function (si) {
    const sub = D.ind.subs[si];
    const box = IS.modal.open(`<div class="sp-head"><b>${U.esc(sub.name)}</b><button class="x" id="sp-x"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 5l14 14M19 5 5 19"/></svg></button></div><div class="sp-body" id="sp-b"><div class="empty">財報載入中…</div></div>`, 2, 'sp');
    ps.open = null;
    box.querySelector('#sp-x').onclick = () => IS.modal.close(2);
    await Promise.all([D.loadFund(), D.get('holders', 'holders.json'), D.get('mcost', 'margin_cost.json')]);
    drawSub(box, sub);
  };
  function drawSub(box, sub) {
    const i = IS.state.i, date = IS.curDate();
    const fsel = U.ls('is_sub_fcols') || FDEF, csel = U.ls('is_sub_ccols') || CDEF;
    const per = ps.per;
    const pmap = { q1: 'q1', q4: 'q4', y1: 'y1' };
    const pct = new Set(['gm', 'om', 'nm', 'roe', 'roa', 'debt', 'ocfni', 'revg', 'opg', 'nig', 'epsg', 'roag', 'ocfg', 'capex', 'contract', 'lev']);
    // 這些指標沒有近四季 → 用近一年
    const noQ4 = new Set(['roe', 'roa', 'debt', 'ocfni', 'revg', 'opg', 'nig', 'epsg', 'roag', 'ocfg', 'capex', 'contract']);
    const fr = sub.codes.map((code) => {
      const r = { code, name: D.name(code) };
      fsel.forEach((k) => {
        const p = per === 'q4' && noQ4.has(k) ? 'y1' : pmap[per];
        r[k] = k === 'rev' ? (() => { const v = M.fundMetric(code, 'rev', p); return v != null ? v / 1e5 : null; })() : M.fundMetric(code, k, p);
      });
      r.has = M.fund(code) != null;
      return r;
    }).filter((r) => r.has);
    const qs = fr.map((r) => M.lastQuarter(r.code)).filter(Boolean).sort();
    const lastQ = qs.length ? qs[Math.floor(qs.length / 2)] : null;
    const rangeLbl = per === 'q1' ? (lastQ || '') : per === 'q4' && lastQ ? `${+lastQ.slice(0, 4) - 1}Q${+lastQ.slice(5) % 4 + 1}～${lastQ}` : (() => { const F = fr.length ? M.fund(fr[0].code) : null; return F && F.ys.length ? String(F.ys[F.ys.length - 1]) : ''; })();
    // 橘底: 營收/毛利率/營益率/淨利率 同組最低 3 檔;營運槓桿最高 3 檔
    const orange = {};
    ['rev', 'gm', 'om', 'nm', 'lev'].forEach((k) => {
      if (!fsel.includes(k)) return;
      const arr = fr.filter((r) => r[k] != null).sort((a, b) => (k === 'lev' ? b[k] - a[k] : a[k] - b[k]));
      orange[k] = new Set(arr.slice(0, 3).map((r) => r.code));
    });
    const fv = (k, v) => (v == null ? '—' : pct.has(k) ? `<span class="${v < 0 ? 'up' : ''}">${U.fmt(Math.abs(v) * 100, k === 'lev' ? 0 : 1)}%</span>` : k === 'rev' ? `<span class="${v < 0 ? 'up' : ''}">${U.fmt(Math.abs(v), 1)}</span>` : `<span class="${v < 0 ? 'up' : ''}">${U.fmt(Math.abs(v), 2)}</span>`);
    const label = (cols, k) => cols.flatMap((g) => g[1]).find((x) => x[0] === k)[1];
    const cr = sub.codes.filter((c) => D.S[c]).map((code) => {
      const o = M.stock(code, i), h = M.holder(code, date), mr = M.mratio(code, date);
      const fx = fr.find((x) => x.code === code);
      return { code, name: D.name(code), i1: o.i1, i5: o.i5, i10: o.i10, streak: o.streak, p400: h && h.p400, d400: h && h.d400, p1000: h && h.p1000, d1000: h && h.d1000, mr: mr && mr.ratio, rev: fx ? (M.fundMetric(code, 'rev', 'q1') || 0) : null };
    }).sort((a, b) => (a.rev == null ? 1 : b.rev == null ? -1 : a.rev - b.rev));
    const GICO = { 獲利能力: 'dollar', 財務體質: 'shieldF', 成長表現: 'growthF', 營運動能: 'gaugeF', 法人買賣: 'usersF', 大戶持股: 'usersF', 個股融資: 'usersF' };
    const mlabel = (l) => l.replace(/（[^）]*）$/, '');
    const colPicker = (id, cols, sel) => `<div class="cp2 ${id === 'c' ? 'brown' : ''}"><button class="cp2-btn" data-cp="${id}">選擇指標（${sel.length}）<span class="car">${ps.open === id ? '▴' : '▾'}</span></button><div class="cp2-menu" data-cpm="${id}" ${ps.open === id ? '' : 'hidden'}><div class="cp2-grid">${cols.map(([g, items]) => `<div class="cp2-g"><div class="cp2-h">${GI(GICO[g])}${g}</div>${items.map(([k, l]) => `<label><input type="checkbox" value="${k}" ${sel.includes(k) ? 'checked' : ''}>${mlabel(l)}</label>`).join('')}</div>`).join('')}</div>
      <div class="cp2-foot"><button data-all>全選</button><button data-def>恢復預設</button></div></div></div>`;
    const b = box.querySelector('#sp-b');
    b.innerHTML = `
      <div class="sp-sec"><div class="sp-sec-h">基本面 <span class="sk-yq" id="sp-per"><button data-v="q1">當季</button><button data-v="q4">近四季</button><button data-v="y1">近一年</button></span><span style="font-size:12.5px;opacity:.8">${rangeLbl}</span><span class="r">${colPicker('f', FCOLS, fsel)}</span></div><div id="sp-ft"></div></div>
      <div class="sp-sec"><div class="sp-sec-h brown">籌碼面 <span style="font-size:12.5px;opacity:.85">${U.ymd(date)}</span><span class="r">${colPicker('c', CCOLS, csel)}</span></div><div id="sp-ct"></div></div>
      <details class="sp-help"><summary>說明</summary>
        <p>兩張表預設依營收由小到大排；點欄名可排序；點一列開該檔個股頁；勾選的指標記在這台電腦。</p>
        <p>營收、毛利率、營業利益率、稅後淨利率、EPS、營運槓桿只用財報數字：當季＝最新一季單季；近四季＝最近四季加總；近一年＝最近一個完整年度。稅後淨利率用母公司淨利。營運槓桿＝營業毛利 ÷ 營業利益（營業利益為負時不計）。</p>
        <p>ROE、ROA、負債比、營業現金流對淨利比、成長率、資本支出 %、合約負債佔營收沒有近四季的數字，選近四季時改用近一年。成長率都是比去年同期。資本支出、合約負債來自 FinMind（逐檔回補中，尚未抓到的顯示「—」）。</p>
        <p>籌碼面是頁首那一天的數字，大戶持股是那一天以前最近一週的集保資料。基本面紅字＝負值（不另外寫負號）；「—」＝沒有那個數字。</p></details>`;
    U.$$('#sp-per button', b).forEach((x) => { x.classList.toggle('on', x.dataset.v === per); x.onclick = () => { ps.per = x.dataset.v; drawSub(box, sub); }; });
    U.$$('[data-cp]', b).forEach((btn) => (btn.onclick = (e) => { e.stopPropagation(); const id = btn.dataset.cp; ps.open = ps.open === id ? null : id; U.$$('[data-cpm]', b).forEach((m) => (m.hidden = m.dataset.cpm !== ps.open)); U.$$('[data-cp] .car', b).forEach((c) => (c.textContent = c.parentElement.dataset.cp === ps.open ? '▴' : '▾')); }));
    U.$$('[data-cpm]', b).forEach((m) => {
      const id = m.dataset.cpm, key = id === 'f' ? 'is_sub_fcols' : 'is_sub_ccols', def = id === 'f' ? FDEF : CDEF;
      m.onclick = (e) => e.stopPropagation();
      U.$$('input', m).forEach((x) => (x.onchange = () => { U.ls(key, U.$$('input:checked', m).map((y) => y.value)); drawSub(box, sub); }));
      m.querySelector('[data-all]').onclick = () => { U.ls(key, U.$$('input', m).map((y) => y.value)); drawSub(box, sub); };
      m.querySelector('[data-def]').onclick = () => { U.ls(key, def); drawSub(box, sub); };
    });
    IS.table(b.querySelector('#sp-ft'), fr, [{ k: 'code', label: '股號', cls: 'l', dir0: 1 }, { k: 'name', label: '名稱', cls: 'l', dir0: 1 }]
      .concat(fsel.map((k) => ({ k, label: label(FCOLS, k) + (per === 'q4' && noQ4.has(k) ? '<br><small>（近一年）</small>' : '') }))).map((c) => (c.fmt || c.k === 'code' || c.k === 'name' ? c : Object.assign(c, { fmt: (r) => fv(c.k, r[c.k]) }))),
    { sortKey: 'rev', sortDir: 1, sortIcons: true, onRow: (r) => { IS.modal.close(2); IS.openStock(r.code); }, maxH: '40vh', empty: '這組沒有財報資料' });
    const cfmt = (k, v) => (v == null ? '—' : k === 'streak' ? `<span class="${U.cls(v)}">${U.sgn(v, 0)}</span>` : k.startsWith('p') ? U.fmt(v, 1) + '%' : k.startsWith('d') ? `<span class="${U.cls(v)}">${U.sgn(v, 1)}</span>` : k === 'mr' ? U.fmt(v, 0) + '%' : `<span class="${U.cls(v)}">${U.sgn(v, 1)}</span>`);
    IS.table(b.querySelector('#sp-ct'), cr, [{ k: 'code', label: '股號', cls: 'l', dir0: 1 }, { k: 'name', label: '名稱', cls: 'l', dir0: 1 }]
      .concat(csel.map((k) => ({ k, label: label(CCOLS, k), fmt: (r) => cfmt(k, r[k]) }))),
    { sortIcons: true, onRow: (r) => { IS.modal.close(2); IS.openStock(r.code); }, maxH: '40vh' });
    box.onclick = () => { ps.open = null; U.$$('[data-cpm]', b).forEach((m) => (m.hidden = true)); U.$$('[data-cp] .car', b).forEach((c) => (c.textContent = '▾')); };
  }
})();
