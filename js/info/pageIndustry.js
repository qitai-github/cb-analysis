/* 資訊整合系統 — 產業觀測 */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D, M = IS.M, C = IS.C;
  IS.pages = IS.pages || {};
  const PIN_KEY = 'is_ind_pins';
  const st = (IS._ind = IS._ind || { main: 'all', per: { 1: true, 5: true, 10: true, 20: true }, funnel: null, sort: { k: 'lead', dir: -1 }, open: new Set(), cmp: new Set(), help: false });
  const PL = { 1: '當日', 5: '5日', 10: '10日', 20: '20日' };

  IS.pages.industry = function (root, args) {
    if (args && args.main) { st.main = args.main; }
    if (args && args.sub != null) { st.open.add(+args.sub); if (args.focus) { st.main = 'all'; st.funnel = null; } }
    const i = IS.state.i;
    const pers = M.PERIODS.filter((n) => st.per[n]);
    const mkt = M.mktObj(i);
    const pins = new Set(U.ls(PIN_KEY) || []);
    let subs = M.subs(i).map((s) => Object.assign({}, s, { lead: M.lead(s, [mkt], pers) }));
    const cntAll = subs.length;
    if (st.main !== 'all') subs = subs.filter((s) => s.main === st.main);
    const fcnt = {}; subs.forEach((s) => (fcnt[s.lead] = (fcnt[s.lead] || 0) + 1));
    if (st.funnel != null) subs = subs.filter((s) => s.lead === st.funnel);
    const sk = st.sort.k, dir = st.sort.dir;
    subs.sort((a, b) => {
      const pa = pins.has(a.i) ? 1 : 0, pb = pins.has(b.i) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      const va = sk === 'lead' ? a.lead : a['r' + sk], vb = sk === 'lead' ? b.lead : b['r' + sk];
      if (va !== vb) return va == null ? 1 : vb == null ? -1 : dir * (va - vb);
      return (b.r1 || -9) - (a.r1 || -9);
    });
    const tr = document.getElementById('is-topbar-right');
    tr.innerHTML = `<button class="pill sm" id="ind-ex">全部展開</button><button class="pill sm" id="ind-col">全部收合</button><button class="pill sm" id="ind-help">${IS.ico('info', 12)} 說明</button>`;
    tr.querySelector('#ind-ex').onclick = () => { subs.forEach((s) => st.open.add(s.i)); IS.render(); };
    tr.querySelector('#ind-col').onclick = () => { st.open.clear(); IS.render(); };
    tr.querySelector('#ind-help').onclick = () => { st.help = !st.help; IS.render(); };

    const mains = D.ind.mains;
    const cell = (v, win, gold) => `<span class="cell ${win ? (gold ? 'gd' : 'bl') : ''} ${U.cls(v)}">${U.pct(v)}</span>`;
    const head = `
      <div class="card-head ind-head ind-grid"><div class="ttl">${IS.ico('trend',18)} 產業觀測
        <select class="ind-mainsel" id="ind-main">
          <option value="all">主產業：全部（${cntAll}）</option>${mains.map((m, k) => `<option value="${m.id}" ${st.main === m.id ? 'selected' : ''}>${m.id === '—' ? '其他' : m.id + ' ' + m.name}（${m.subs.length}）</option>`).join('')}</select></div>
          <div class="funnel c"><button class="sortbtn" id="ind-funnel"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 3H2l8 9.46V19l4 2v-8.54z"/></svg> 領先期數 ${st.sort.k === 'lead' ? (st.sort.dir < 0 ? '▼' : '▲') : ''}</button>
            <div class="funnel-menu" id="ind-fmenu" hidden><div data-f="all" class="${st.funnel == null ? 'on' : ''}"><span>全部</span><span>${subs.length + (st.funnel != null ? 0 : 0)}</span></div>
            ${Array.from({ length: pers.length + 1 }, (_, k) => pers.length - k).map((k) => `<div data-f="${k}" class="${st.funnel === k ? 'on' : ''}"><span>${k}/${pers.length}</span><span>${fcnt[k] || 0}</span></div>`).join('')}
            <div data-f="sort" style="border-top:1px solid var(--line);margin-top:4px">依領先期數排序</div></div></div>
          ${M.PERIODS.map((n) => `<div class="c"><label class="perl"><input type="checkbox" data-per="${n}" ${st.per[n] ? 'checked' : ''}>${PL[n]} <span data-sort="${n}" style="cursor:pointer">${st.sort.k == n ? (st.sort.dir < 0 ? '▼' : '▲') : '⇅'}</span></label></div>`).join('')}
          <div class="c"><button class="ind-cmpbtn" id="ind-cmp">比較圖${st.cmp.size ? `（${st.cmp.size}）` : ''}</button></div>
        </div>`;
    const helpHtml = st.help ? `<div class="help-grid" style="margin-bottom:14px">
        <div><h4>子產業領先期數</h4><p>在勾選的期間（當日、5 日、10 日、20 日），子產業漲跌幅（所有成分股的平均）<b>高於大盤</b>的期數。例：勾 4 個期間、贏大盤 3 個 → 3/4。</p></div>
        <div><h4>企業領先期數</h4><p>在勾選的期間，個股漲跌幅<b>同時高於</b>所屬子產業與大盤的期數；只高於其中一項不算。例：5 日：個股 8%、子產業 5%、大盤 3% → 領先。</p></div>
        <div><h4>色彩識別</h4><p><span class="cell bl">藍色底</span>＝產業領先（產業 > 大盤）；<span class="cell gd">金色底</span>＝企業領先（個股同時 > 產業與大盤）。膠囊顏色越深、領先越多期。</p></div>
        <div><h4>篩選與排序</h4><p>漏斗可只看特定領先期數（例如只看 4/4）。預設依領先期數由多到少；同期數依當日漲跌幅由高到低。📌 可把子產業釘在最上面。大盤一律用加權指數。</p></div></div>` : '';
    const rowsHtml = subs.map((s) => {
      const open = st.open.has(s.i);
      let html = `<div class="ind-grid ind-row ${open ? 'open' : ''}" data-sub="${s.i}">
        <div class="tw" data-tog="${s.i}">${open ? '▼' : '▶'}</div>
        <div class="nm"><span class="t" data-pop="${s.i}">${U.esc(s.name)}</span> <span class="tag mk">${s.n} 檔</span> <span class="pin ${pins.has(s.i) ? 'on' : ''}" data-pin="${s.i}" title="釘選">${IS.ico('pin',13)}</span></div>
        <div class="c"><span class="chip lead-${Math.round(s.lead / pers.length * 4)}">${s.lead}/${pers.length}</span></div>
        ${M.PERIODS.map((n) => `<div class="c">${st.per[n] ? cell(s['r' + n], s['r' + n] != null && mkt['r' + n] != null && s['r' + n] > mkt['r' + n]) : ''}</div>`).join('')}
        <div class="c"><input type="checkbox" data-cmp="s${s.i}" ${st.cmp.has('s' + s.i) ? 'checked' : ''}></div></div>`;
      if (open) {
        const mem = s.codes.map((c) => { const o = M.stock(c, i); return Object.assign({ code: c, lead: M.lead(o, [s, mkt], pers) }, o); })
          .sort((a, b) => b.lead - a.lead || (b.r1 || -9) - (a.r1 || -9));
        html += `<div class="ind-sub">${mem.map((o, mk) => `<div class="ind-grid ind-row">
          <div></div><div class="nm"><span class="t" style="cursor:pointer" data-stock="${o.code}">${U.esc(D.name(o.code))}</span> <span class="muted">${o.code}</span> <span class="tag mk ${D.marketLabel(o.code) === '上櫃' ? 'otc' : ''}">${D.marketLabel(o.code)}</span> <span class="star ${IS.WL.has(o.code) ? 'on' : ''}" data-star="${o.code}">${IS.WL.has(o.code) ? '★' : '☆'}</span></div>
          <div class="c"><span class="chip glead-${Math.round(o.lead / pers.length * 4)}" style="font-size:13px;min-width:40px">${o.lead}/${pers.length}</span></div>
          ${M.PERIODS.map((n) => `<div class="c">${st.per[n] ? cell(o['r' + n], o['r' + n] != null && s['r' + n] != null && mkt['r' + n] != null && o['r' + n] > s['r' + n] && o['r' + n] > mkt['r' + n], true) : ''}</div>`).join('')}
          <div class="c"><input type="checkbox" data-cmp="c${o.code}" ${st.cmp.has('c' + o.code) ? 'checked' : ''}>${mk === 0 ? `<button class="ind-all" data-cmpall="${s.i}">全選</button>` : ''}</div></div>`).join('')}</div>`;
      }
      return html;
    }).join('');
    root.innerHTML = `${helpHtml}<div class="card">${head}
      <div class="ind-grid ind-row mkt"><div></div><div class="nm"><span class="ind-mkt-tag">大盤</span> <span class="muted">加權指數</span></div><div></div>
        ${M.PERIODS.map((n) => `<div class="c">${st.per[n] ? `<span class="cell ${U.cls(mkt['r' + n])}" style="font-size:18px">${U.pct(mkt['r' + n])}</span>` : ''}</div>`).join('')}<div></div></div>
      ${rowsHtml || '<div class="empty">沒有符合的子產業</div>'}</div>`;

    // events
    root.querySelector('#ind-main').onchange = (e) => { st.main = e.target.value; st.funnel = null; IS.render(); };
    const fm = root.querySelector('#ind-fmenu');
    root.querySelector('#ind-funnel').onclick = (e) => { e.stopPropagation(); fm.hidden = !fm.hidden; };
    fm.onclick = (e) => { const t = e.target.closest('[data-f]'); if (!t) return; const f = t.dataset.f; if (f === 'sort') st.sort = { k: 'lead', dir: st.sort.k === 'lead' ? -st.sort.dir : -1 }; else st.funnel = f === 'all' ? null : +f; IS.render(); };
    U.$$('[data-per]', root).forEach((x) => (x.onchange = () => { const on = Object.values(st.per).filter(Boolean).length; if (!x.checked && on <= 1) { x.checked = true; return; } st.per[x.dataset.per] = x.checked; st.funnel = null; IS.render(); }));
    U.$$('[data-sort]', root).forEach((x) => (x.onclick = (e) => { e.preventDefault(); const k = +x.dataset.sort; st.sort = { k, dir: st.sort.k === k ? -st.sort.dir : -1 }; IS.render(); }));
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
      const row = root.querySelector(`.ind-row[data-sub="${+args.sub}"]`);
      if (row) setTimeout(() => { window.scrollTo({ top: row.getBoundingClientRect().top + window.scrollY - 170, behavior: 'smooth' }); row.classList.add('flash'); setTimeout(() => row.classList.toggle('flash', false), 1800); }, 30);
    }
    U.$$('[data-cmp]', root).forEach((x) => (x.onchange = () => { x.checked ? st.cmp.add(x.dataset.cmp) : st.cmp.delete(x.dataset.cmp); root.querySelector('#ind-cmp').textContent = `比較圖${st.cmp.size ? `（${st.cmp.size}）` : ''}`; }));
    root.querySelector('#ind-cmp').onclick = () => { if (st.cmp.size < 1) { U.toast('先勾選 2 項以上的子產業或個股'); return; } openCompare(); };
    document.addEventListener('click', () => (fm.hidden = true), { once: true });
  };

  // ── 比較圖 ──
  const cs = { span: 20, only: false };
  function openCompare() {
    const i = IS.state.i;
    const items = [...st.cmp];
    const box = IS.modal.open(`<div class="md-head"><h2>子產業、個股比較</h2><span>（自選 ${items.length} 項）走勢比較（每條＝成員平均）</span><button class="x" id="cmp-x">✕</button></div>
      <div class="md-body" style="padding-top:14px"><div class="md-panel">
        <div class="toolbar" style="margin-bottom:8px"><span class="seg" id="cmp-span"><button data-v="intraday" disabled title="尚無盤中資料" style="opacity:.45">分時</button><button data-v="5">近 5 日</button><button data-v="10">近 10 日</button><button data-v="20">近 20 日</button><button data-v="60">近 60 日</button><button data-v="c">自訂</button></span>
          <span class="seg" id="cmp-only"><button data-v="0">全部</button><button data-v="1">只有產業</button></span>
          <select class="sel" id="cmp-add"><option value="">＋ 加入其他族群</option>${D.ind.subs.map((s) => `<option value="s${s.i}">${U.esc(s.name)}</option>`).join('')}</select>
          <button class="btn sm" id="cmp-clear">清除勾選</button></div>
        <div id="cmp-chart"></div><div class="muted" style="font-size:12px">Y 軸：期間起點歸零的累積報酬 %；灰色虛線＝加權指數。</div></div></div>`, 2);
    box.querySelector('#cmp-x').onclick = () => IS.modal.close(2);
    const draw = async () => {
      const span = cs.span;
      await D.ensureFor(i, span + 1);
      const ii = D.dateIdx[IS.curDate()];
      const from = ii - span;
      const labels = []; for (let j = from; j <= ii; j++) labels.push(U.md(D.dates[j]));
      const series = [];
      let k = 0;
      [...st.cmp].forEach((id) => {
        const isSub = id[0] === 's';
        if (cs.only && !isSub) return;
        const codes = isSub ? D.ind.subs[+id.slice(1)].codes.filter((c) => D.S[c]) : [id.slice(1)];
        const vals = [];
        for (let j = from; j <= ii; j++) vals.push(U.mean(codes.map((c) => { const s = D.S[c]; return s.cf[from] && s.cf[j] ? (s.cf[j] / s.cf[from] - 1) * 100 : null; })));
        const name = isSub ? D.ind.subs[+id.slice(1)].name : `${id.slice(1)} ${D.name(id.slice(1))}`;
        series.push({ name, values: vals, color: C.PALETTE[k++ % C.PALETTE.length], lw: isSub ? 2.2 : 1.4, endLabel: (v) => U.sgn(v, 2, '%') });
      });
      const tv = []; for (let j = from; j <= ii; j++) tv.push(D.taiex[from] && D.taiex[j] ? (D.taiex[j] / D.taiex[from] - 1) * 100 : null);
      series.push({ name: '加權指數', values: tv, color: '#999', dash: true, endLabel: (v) => U.sgn(v, 2, '%') });
      C.combo(box.querySelector('#cmp-chart'), { labels, height: 420, series, fmtL: (v) => U.fmt(v, 1) + '%', fmtTip: (s, v) => U.sgn(v, 2, '%') });
      U.$$('#cmp-span button', box).forEach((b) => b.classList.toggle('on', +b.dataset.v === cs.span));
      U.$$('#cmp-only button', box).forEach((b) => b.classList.toggle('on', +b.dataset.v === (cs.only ? 1 : 0)));
    };
    U.$$('#cmp-span button', box).forEach((b) => (b.onclick = () => { if (b.dataset.v === 'c') { const n = +prompt('自訂天數（交易日）', cs.span); if (n > 1) cs.span = Math.min(n, 400); } else cs.span = +b.dataset.v; draw(); }));
    U.$$('#cmp-only button', box).forEach((b) => (b.onclick = () => { cs.only = b.dataset.v === '1'; draw(); }));
    box.querySelector('#cmp-add').onchange = (e) => { if (e.target.value) { st.cmp.add(e.target.value); draw(); } };
    box.querySelector('#cmp-clear').onclick = () => { st.cmp.clear(); IS.modal.close(2); IS.render(); };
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
