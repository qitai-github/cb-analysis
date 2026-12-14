/* 資訊整合系統 — 指標篩選 */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D, M = IS.M;
  IS.pages = IS.pages || {};
  const SAVE_KEY = 'is_screener_saved_v1';
  const PER = [['q1', '近一季'], ['y1', '近一年'], ['y2', '近二年平均'], ['y3', '近三年平均'], ['y5', '近五年平均']];
  const PERN = Object.fromEntries(PER);
  const OPS = [['gt', '大於'], ['lt', '小於']];
  const cmp = (op, a, b) => (a == null || !isFinite(a) ? false : op === 'gt' ? a > b : a < b);

  // ── 指標目錄 ──
  const F = (id, label, key, def, na) => ({ id, label, rows: [{ kind: 'fund', key, label, val: def != null ? def : '', na }] });
  const CAT = {
    fund: [
      { name: '獲利能力', ic: 'coins', items: [F('gm', '毛利率', 'gm', 5), F('om', '營業利益率', 'om'), F('nm', '稅後淨利率', 'nm'),
        { id: 'roe', label: 'ROA／ROE', rows: [{ kind: 'fund', key: 'roa', label: 'ROA' }, { kind: 'fund', key: 'roe', label: 'ROE' }] }] },
      { name: '財務體質', ic: 'shield', items: [F('debt', '負債比', 'debt', 50), F('ocfni', '營業現金流對淨利比', 'ocfni')] },
      { name: '成長表現', ic: 'growth', items: [{ id: 'revg', label: '營收成長率', rows: [{ kind: 'fund', key: 'revg', label: '營收成長率', val: 0 }, { kind: 'fund', key: 'revpsg', label: '每股營收成長率', val: 0 }] },
        F('revpsg', '每股營收成長率', 'revpsg', 0), F('opg', '營業利益成長率', 'opg'), F('nig', '稅後淨利成長率', 'nig'), F('epsg', 'EPS 成長率', 'epsg'),
        { id: 'roeg', label: 'ROA／ROE 成長率', rows: [{ kind: 'fund', key: 'roag', label: 'ROA 成長率' }, { kind: 'fund', key: 'roeg', label: 'ROE 成長率' }] }, F('ocfg', '現金流量成長率', 'ocfg')] },
      { name: '營運動能', ic: 'gauge', items: [F('capex', '資本支出 %', 'capex', 0), F('contract', '合約負債佔營收', 'contract'), F('lev', '營運槓桿', 'lev')] },
    ],
    chip: [
      { name: '法人買賣', ic: 'swap', items: [{ id: 'inst1', label: '法人買賣超・近 1 日', rows: [{ kind: 'inst1', label: '法人買賣超・近 1 日', val: 1, unit: '億' }] },
        { id: 'streak', label: '法人連續買賣超・天數', rows: [{ kind: 'streak', label: '法人連續買賣超・天數', val: 3, unit: '天' }] }] },
      { name: '大戶持股', ic: 'users', items: ['400', '1000'].map((lv) => ({ id: 'h' + lv, label: `${lv} 張以上持股`, rows: [
        { kind: 'hchg', lv, label: `${lv} 張以上持股`, w: 4, dir: 'up', val: 0.5 }, { kind: 'hstreak', lv, label: `${lv} 張以上持股`, w: 3, dir: 'up' }, { kind: 'hnow', lv, label: `${lv} 張以上持股`, val: 40 }] })) },
      { name: '個股融資', ic: 'pct', items: [{ id: 'mratio', label: '融資維持率', rows: [{ kind: 'mratio', label: '融資維持率', val: 150, unit: '%' }] }] },
    ],
    tech: [
      { name: '價格條件', ic: 'candle', items: [{ id: 'price', label: '價格條件', rows: [
        { kind: 't_rs', a: 20 }, { kind: 't_high', a: 5, b: 250 }, { kind: 't_range', a: 20, lo: -90, hi: 500 }, { kind: 't_offlow', a: 250, b: 130 },
        { kind: 't_brk', a: 55 }, { kind: 't_chg', a: 3 }, { kind: 't_amp', a: 20, b: 25 }] }] },
      { name: '均線條件', ic: 'trend', items: [{ id: 'ma', label: '均線條件', rows: [{ kind: 't_ma1', a: 20 }, { kind: 't_ma2', a: 5, b: 20 }, { kind: 't_ma3', a: 50, b: 150, c: 200 }, { kind: 't_maup', a: 200, b: 20 }] }] },
      { name: '成交量能', ic: 'bars', items: [{ id: 'vol', label: '成交量能', rows: [{ kind: 't_vinc', a: 3 }, { kind: 't_vx', a: 20, b: 3 }, { kind: 't_vhigh', a: 20 }] }] },
    ],
    other: [
      { name: '其他', ic: 'info', items: [{ id: 'px', label: '股價金額', rows: [{ kind: 'px', label: '股價金額', val: 100, unit: '元' }] },
        { id: 'age', label: '上市櫃時間', rows: [{ kind: 'age', label: '上市櫃時間', val: 5, unit: '年' }] }] },
    ],
  };
  const TABS = [['fund', '基本面'], ['chip', '籌碼面'], ['tech', '技術面'], ['other', '其他']];
  const PCT_KEYS = new Set(['lev', 'gm', 'om', 'nm', 'roa', 'roe', 'debt', 'ocfni', 'revg', 'revpsg', 'opg', 'nig', 'epsg', 'roag', 'roeg', 'ocfg', 'capex', 'contract']);

  // ── 條件文字 / 評估 ──
  function text(c) {
    const op = c.op === 'lt' ? '<' : '>';
    switch (c.kind) {
      case 'fund': return `${c.label}・${PERN[c.per]} ${op} ${c.val}${PCT_KEYS.has(c.key) ? '%' : '倍'}`;
      case 'inst1': return `法人買賣超・近 1 日 ${op} ${c.val} 億`;
      case 'streak': return `法人連續買賣超 ${op} ${c.val} 天`;
      case 'hchg': return `${c.lv} 張以上持股 近 ${c.w} 週${c.dir === 'up' ? '增加' : '減少'} ${c.val} 個百分點以上`;
      case 'hstreak': return `${c.lv} 張以上持股 連續 ${c.w} 週${c.dir === 'up' ? '增加' : '減少'}`;
      case 'hnow': return `${c.lv} 張以上持股 ${op} ${c.val}%`;
      case 'mratio': return `融資維持率 ${op} ${c.val}%`;
      case 't_rs': return `近 ${c.a} 日個股漲幅 > 大盤漲幅`;
      case 't_high': return `近 ${c.a} 日最高價 = 近 ${c.b} 日最高價`;
      case 't_range': return `近 ${c.a} 日漲跌幅介於 ${c.lo}% ~ ${c.hi}%`;
      case 't_offlow': return `收盤價 > 近 ${c.a} 日最低價 × ${c.b}%`;
      case 't_brk': return `收盤價 > 前 ${c.a} 日最高價`;
      case 't_chg': return `當日漲幅 > ${c.a}%`;
      case 't_amp': return `前 ${c.a} 日振幅 < ${c.b}%`;
      case 't_ma1': return `收盤價 > ${c.a} MA`;
      case 't_ma2': return `收盤價 > ${c.a} MA > ${c.b} MA`;
      case 't_ma3': return `收盤價 > ${c.a} MA > ${c.b} MA > ${c.c} MA`;
      case 't_maup': return `目前 ${c.a} MA > ${c.b} 日前 ${c.a} MA`;
      case 't_vinc': return `成交量連續增加 ${c.a} 天`;
      case 't_vx': return `成交量 > 近 ${c.a} 日均量 × ${c.b} 倍`;
      case 't_vhigh': return `今日成交量為 ${c.a} 個交易日新高`;
      case 'px': return `股價 ${op} ${c.val} 元`;
      case 'age': return `上市櫃時間 ${op} ${c.val} 年`;
    }
    return c.kind;
  }
  const lookback = (c) => (c.kind.startsWith('t_') ? Math.max(c.a || 0, c.b || 0, c.c || 0) + (c.kind === 't_maup' ? c.a : 0) + 3 : c.kind === 'streak' ? 60 : 1);
  function ma(s, i, n) { if (i - n + 1 < 0) return null; let t = 0; for (let j = i - n + 1; j <= i; j++) { if (s.cf[j] == null) return null; t += s.cf[j]; } return t / n; }
  function rmax(arr, a, b) { let m = -Infinity; for (let j = Math.max(0, a); j <= b; j++) if (arr[j] != null && arr[j] > m) m = arr[j]; return isFinite(m) ? m : null; }
  function rmin(arr, a, b) { let m = Infinity; for (let j = Math.max(0, a); j <= b; j++) if (arr[j] != null && arr[j] < m) m = arr[j]; return isFinite(m) ? m : null; }
  function evalCond(c, code, i, date) {
    const s = D.S[code]; if (!s) return false;
    const o = M.stock(code, i);
    switch (c.kind) {
      case 'fund': { let v = M.fundMetric(code, c.key, c.per); if (v == null) return false; if (PCT_KEYS.has(c.key)) v *= 100; return cmp(c.op, v, +c.val); }
      case 'inst1': return cmp(c.op, o.i1, +c.val);
      case 'streak': return o.streak != null && cmp(c.op, o.streak, +c.val); // 連買記正、連賣記負 (小於 -3 = 連賣超過 3 天)
      case 'hchg': { const h = M.holder(code, date); if (!h) return false; const f = c.lv === '400' ? 0 : 1; const dv = h.chg(f, +c.w); return dv != null && (c.dir === 'up' ? dv >= +c.val : dv <= -(+c.val)); }
      case 'hstreak': { const h = M.holder(code, date); if (!h) return false; const sk = c.lv === '400' ? h.s400 : h.s1000; return c.dir === 'up' ? sk >= +c.w : sk <= -(+c.w); }
      case 'hnow': { const h = M.holder(code, date); if (!h) return false; return cmp(c.op, c.lv === '400' ? h.p400 : h.p1000, +c.val); }
      case 'mratio': { const r = M.mratio(code, date); return r ? cmp(c.op, r.ratio, +c.val) : false; }
      case 'px': return cmp(c.op, s.cf[i], +c.val);
      case 'age': { const p = D.profile && D.profile[code]; if (!p) return false; const y = (new Date(U.ymdDash(date)) - new Date(U.ymdDash(p.list))) / 31557600000; return cmp(c.op, y, +c.val); }
    }
    if (s.c[i] == null) return false;
    const cl = s.cf[i];
    switch (c.kind) {
      case 't_rs': { const a = M.ret(code, i, +c.a), b = M.mktRet(i, +c.a); return a != null && b != null && a > b; }
      case 't_high': { const a = rmax(s.h, i - c.a + 1, i), b = rmax(s.h, i - c.b + 1, i); return i - c.b + 1 >= 0 && a != null && a >= b; }
      case 't_range': { const r = M.ret(code, i, +c.a); return r != null && r * 100 >= +c.lo && r * 100 <= +c.hi; }
      case 't_offlow': { const lo = rmin(s.l, i - c.a + 1, i); return lo != null && cl > lo * c.b / 100; }
      case 't_brk': { const hi = rmax(s.h, i - c.a, i - 1); return hi != null && cl > hi; }
      case 't_chg': return o.r1 != null && o.r1 * 100 > +c.a;
      case 't_amp': { const hi = rmax(s.h, i - c.a, i - 1), lo = rmin(s.l, i - c.a, i - 1); return hi != null && lo && (hi / lo - 1) * 100 < +c.b; }
      case 't_ma1': { const m = ma(s, i, +c.a); return m != null && cl > m; }
      case 't_ma2': { const a = ma(s, i, +c.a), b = ma(s, i, +c.b); return a != null && b != null && cl > a && a > b; }
      case 't_ma3': { const a = ma(s, i, +c.a), b = ma(s, i, +c.b), d = ma(s, i, +c.c); return a != null && b != null && d != null && cl > a && a > b && b > d; }
      case 't_maup': { const a = ma(s, i, +c.a), b = ma(s, i - c.b, +c.a); return a != null && b != null && a > b; }
      case 't_vinc': { for (let k = 0; k < +c.a; k++) { const v1 = s.v[i - k], v0 = s.v[i - k - 1]; if (v1 == null || v0 == null || !(v1 > v0)) return false; } return true; }
      case 't_vx': { let t = 0, n = 0; for (let j = i - c.a; j < i; j++) if (j >= 0 && s.v[j] != null) { t += s.v[j]; n++; } return n >= c.a * 0.8 && s.v[i] > t / n * c.b; }
      case 't_vhigh': { const m = rmax(s.v, i - c.a + 1, i - 1); return m != null && s.v[i] > m; }
    }
    return false;
  }

  /** 個股頁「條件符合紀錄」共用: 一組「我的條件」在第 i 天是否符合 (共同條件全過,且任一條件組全過);基本面條件略過 */
  IS.scrCheck = {
    KEY: SAVE_KEY, text, lookback,
    match(saved, code, i) {
      const date = D.dates[i];
      const ok = (c) => c.kind === 'fund' || evalCond(c, code, i, date);
      if (!saved.common.every(ok)) return false;
      const gs = saved.groups.filter((g) => g.conds.some((c) => c.kind !== 'fund'));
      return !gs.length || gs.some((g) => g.conds.every(ok));
    },
  };

  // ── 狀態 ──
  const st = (IS._scr = IS._scr || { view: 'edit', tab: 'tech', open: { fund: 0, chip: 0, tech: 0, other: 0 }, item: null, common: [], groups: [{ name: 'A 條件組', conds: [] }], target: 'common', result: null, sort: null });

  IS.pages.screener = function (root) {
    root.innerHTML = `
      <div class="scr-top"><button class="pill ${st.view === 'saved' ? 'on' : ''}" data-view="saved">我的條件</button><button class="pill ${st.view === 'edit' ? 'on' : ''}" data-view="edit">量化指標</button></div>
      <div id="scr-main"></div><div id="scr-result" class="scr-result"></div>`;
    U.$$('[data-view]', root).forEach((b) => (b.onclick = () => { st.view = b.dataset.view; IS.render(); }));
    if (st.view === 'saved') renderSaved(root.querySelector('#scr-main'));
    else renderEditor(root.querySelector('#scr-main'));
    if (st.result) renderResult(root.querySelector('#scr-result'));
  };

  function renderSaved(el) {
    const saved = U.ls(SAVE_KEY) || [];
    // 參考站 2026-12-05: 我的條件可收合 (點名稱展開/收起完整條件)
    const openSet = (st.savedOpen = st.savedOpen || new Set());
    el.innerHTML = `<div class="card"><div class="card-head">我的條件 <span class="sub">最多存 5 組</span></div><div class="card-body">${saved.length ? saved.map((s, k) => `
      <div class="scr-sv ${openSet.has(k) ? 'open' : ''}">
        <div class="scr-sv-h"><button class="scr-sv-t" data-svt="${k}"><span class="car">${openSet.has(k) ? '▾' : '▸'}</span> <b>${U.esc(s.name)}</b></button><span class="muted" style="font-size:13px">${s.common.length + s.groups.reduce((a, g) => a + g.conds.length, 0)} 項條件</span>
        <span class="muted scr-sv-sum">${openSet.has(k) ? '' : U.esc(s.common.concat(...s.groups.map((g) => g.conds)).map(text).join('、'))}</span>
        <button class="btn sm primary" data-load="${k}">載入並選股</button><button class="btn sm" data-del="${k}" style="color:var(--up)">刪除</button></div>
        ${openSet.has(k) ? `<div class="scr-sv-b">${s.common.length ? `<div><span class="lab">共同條件</span>${s.common.map((c) => `<span class="cond-chip">${U.esc(text(c))}</span>`).join('')}</div>` : ''}
          ${s.groups.filter((g) => g.conds.length).map((g) => `<div><span class="lab">${U.esc(g.name)}</span>${g.conds.map((c) => `<span class="cond-chip">${U.esc(text(c))}</span>`).join('')}</div>`).join('')}</div>` : ''}</div>`).join('') : '<div class="empty">還沒有存起來的條件。到「量化指標」加好條件後按「儲存條件」，最多存 5 組。</div>'}</div></div>`;
    U.$$('[data-svt]', el).forEach((b) => (b.onclick = () => { const k = +b.dataset.svt; openSet.has(k) ? openSet.delete(k) : openSet.add(k); renderSaved(el); }));
    U.$$('[data-load]', el).forEach((b) => (b.onclick = () => { const s = saved[+b.dataset.load]; st.common = JSON.parse(JSON.stringify(s.common)); st.groups = JSON.parse(JSON.stringify(s.groups)); st.view = 'edit'; IS.render(); run(); }));
    U.$$('[data-del]', el).forEach((b) => (b.onclick = () => { saved.splice(+b.dataset.del, 1); U.ls(SAVE_KEY, saved); IS.render(); }));
  }

  function renderEditor(el) {
    el.innerHTML = `<div class="scr-cols">
      <div class="card"><div class="card-head">${IS.ico('filter',18)} 選擇指標</div>
        <div class="scr-cat-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === 'chip' ? 'k-chip' : ''} ${st.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="acc" id="scr-acc"></div></div>
      <div class="card"><div class="card-head">${IS.ico('sliders',18)} 設定條件</div><div id="scr-set"></div></div>
      <div class="card"><div class="card-head">${IS.ico('clipboard',18)} 已加入條件</div><div class="card-body" id="scr-added"></div></div></div>`;
    U.$$('[data-tab]', el).forEach((b) => (b.onclick = () => { st.tab = b.dataset.tab; st.item = null; renderEditor(el); }));
    const cats = CAT[st.tab];
    if (!st.item) st.item = cats[st.open[st.tab]].items[0].id;
    el.querySelector('#scr-acc').innerHTML = cats.map((c, k) => {
      const open = st.open[st.tab] === k;
      const showItems = !(st.tab === 'tech' || st.tab === 'other');
      return `<div class="acc-h ${open ? 'open' : ''}" data-acc="${k}"><span class="ic">${IS.ico(c.ic,16)}</span>${c.name}<span class="ar">${open ? '▾' : '›'}</span></div>
        ${open && showItems ? `<div class="acc-b">${c.items.map((it) => `<div class="ind ${st.item === it.id ? 'on' : ''} ${it.rows.every((r) => r.na) ? 'na' : ''}" data-item="${it.id}">${it.label}</div>`).join('')}</div>` : ''}`;
    }).join('') + (st.tab === 'other' ? '' : '');
    U.$$('[data-acc]', el).forEach((h) => (h.onclick = () => { const k = +h.dataset.acc; st.open[st.tab] = k; st.item = cats[k].items[0].id; renderEditor(el); }));
    U.$$('[data-item]', el).forEach((h) => (h.onclick = () => { st.item = h.dataset.item; renderEditor(el); }));
    renderSet(el.querySelector('#scr-set'), cats);
    renderAdded(el.querySelector('#scr-added'));
  }

  function rowHtml(r, k) {
    const num = (f, v, w) => `<input type="number" data-f="${f}" value="${v}" style="${w ? `width:${w}px` : ''}">`;
    const ops = (f = 'op') => `<select data-f="${f}">${OPS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
    const dir = `<select data-f="dir"><option value="up">增加</option><option value="down">減少</option></select>`;
    let body;
    switch (r.kind) {
      case 'fund': body = `${r.label}　<select data-f="per">${PER.map(([v, l]) => `<option value="${v}" ${v === 'y1' ? 'selected' : ''}>${l}</option>`).join('')}</select> ${ops()} ${num('val', r.val)} ${PCT_KEYS.has(r.key) ? '%' : '倍'}${r.na ? ' <span class="muted" style="font-size:12px">（資料源尚未提供）</span>' : ''}`; break;
      case 'inst1': case 'streak': case 'mratio': case 'px': case 'age': body = `${r.label}　目前 ${ops()} ${num('val', r.val)} ${r.unit}`; break;
      case 'hchg': body = `近 ${num('w', r.w)} 週 ${dir} ${num('val', r.val)} 個百分點以上`; break;
      case 'hstreak': body = `連續 ${num('w', r.w)} 週 ${dir}`; break;
      case 'hnow': body = `目前 ${ops()} ${num('val', r.val)} %`; break;
      case 't_rs': body = `近 ${num('a', r.a)} 日個股漲幅 > 大盤漲幅`; break;
      case 't_high': body = `近 ${num('a', r.a)} 日最高價 = 近 ${num('b', r.b)} 日最高價`; break;
      case 't_range': body = `近 ${num('a', r.a)} 日漲跌幅介於 ${num('lo', r.lo)} %～ ${num('hi', r.hi)} %`; break;
      case 't_offlow': body = `收盤價 > 近 ${num('a', r.a)} 日最低價 × ${num('b', r.b)} %`; break;
      case 't_brk': body = `收盤價 > 前 ${num('a', r.a)} 日最高價`; break;
      case 't_chg': body = `當日漲幅 > ${num('a', r.a)} %`; break;
      case 't_amp': body = `前 ${num('a', r.a)} 日振幅 < ${num('b', r.b)} %`; break;
      case 't_ma1': body = `收盤價 > ${num('a', r.a)} MA`; break;
      case 't_ma2': body = `收盤價 > ${num('a', r.a)} MA > ${num('b', r.b)} MA`; break;
      case 't_ma3': body = `收盤價 > ${num('a', r.a)} MA > ${num('b', r.b)} MA > ${num('c', r.c)} MA`; break;
      case 't_maup': body = `目前 ${num('a', r.a)} MA > ${num('b', r.b)} 日前 ${r.a} MA`; break;
      case 't_vinc': body = `成交量連續增加 ${num('a', r.a)} 天`; break;
      case 't_vx': body = `成交量 > 近 ${num('a', r.a)} 日均量 × ${num('b', r.b)} 倍`; break;
      case 't_vhigh': body = `今日成交量為 ${num('a', r.a)} 個交易日新高`; break;
    }
    return `<div class="cond-row" data-row="${k}">${body}<button class="add" data-add="${k}" title="加入條件">+</button></div>`;
  }

  function renderSet(el, cats) {
    const cat = cats[st.open[st.tab]];
    const item = cat.items.find((x) => x.id === st.item) || cat.items[0];
    const title = st.tab === 'tech' || st.tab === 'other' ? cat.name : item.label;
    let rows = item.rows;
    if (st.tab === 'other') rows = cat.items.flatMap((x) => x.rows);
    const blocks = [];
    if (st.tab === 'chip' && item.id.startsWith('h')) blocks.push([title, rows]);
    else if (st.tab === 'fund' && rows.length > 1 && item.id === 'revg') rows.forEach((r) => blocks.push([r.label, [r]]));
    else blocks.push([title, rows]);
    let k = 0;
    el.innerHTML = blocks.map(([t, rs]) => `<div class="cond-block"><div class="cond-title">${IS.ico('candle',15)} ${t}</div>${rs.map((r) => rowHtml(r, k++)).join('')}</div>`).join('') +
      (st.tab === 'tech' ? '<div class="muted" style="font-size:12px;padding:0 18px 14px">技術面需要長歷史，第一次選股會先下載約一年的日 K（技術面資料下載中…）。</div>' : '') +
      (st.tab === 'fund' ? '<div class="muted" style="font-size:12px;padding:0 18px 14px">成長率一律跟去年同期比；近一季＝最新一季單季（ROE/ROA 年化），近一年＝最近一個完整年度。資料：公開資訊觀測站彙總報表。</div>' : '');
    const flat = blocks.flatMap((b) => b[1]);
    U.$$('[data-add]', el).forEach((btn) => (btn.onclick = () => {
      const k2 = +btn.dataset.add;
      const row = btn.closest('.cond-row');
      const c = Object.assign({}, flat[k2], { op: 'gt' });
      U.$$('[data-f]', row).forEach((inp) => (c[inp.dataset.f] = inp.type === 'number' ? +inp.value : inp.value));
      if (c.na) { U.toast('這個指標目前沒有資料來源，暫時無法篩選'); return; }
      delete c.na;
      const tgt = st.target === 'common' ? st.common : (st.groups[+st.target] || st.groups[0]).conds;
      tgt.push(c);
      renderAdded(document.getElementById('scr-added'));
    }));
  }

  function renderAdded(el) {
    const box = (title, meta, conds, key, del) => `
      <div class="grp-box ${key === 'common' ? 'common' : ''} ${String(st.target) === String(key) ? 'active' : ''}" data-tgt="${key}">
        <div class="grp-h">${title} <span data-rename="${key}" style="cursor:pointer;opacity:.7">${IS.ico('pencil',13)}</span> <span class="meta">${meta}・${conds.length} 項</span>${del ? `<button class="del" data-delg="${key}">${IS.ico('trash',15)}</button>` : ''}</div>
        <div class="grp-b">${conds.length ? conds.map((c, k) => `<div class="cond-tag"><span class="no">${String(k + 1).padStart(2, '0')}</span>${U.esc(text(c))}<button class="x" data-rmc="${key}:${k}">×</button></div>`).join('') : '<span class="muted">尚未加入條件</span>'}</div>
      </div>`;
    el.innerHTML = `<div class="toolbar" style="margin-bottom:12px"><button class="btn primary" id="scr-run">${IS.ico('search',14)} 開始選股</button><button class="btn" id="scr-save">${IS.ico('file',14)} 儲存條件</button><button class="btn ghost" id="scr-clear" style="margin-left:auto">${IS.ico('trash',14)} 清空</button></div>
      ${box('共同條件', '全部必須符合', st.common, 'common')}
      ${st.groups.map((g, k) => box(g.name, '組內全部符合', g.conds, k, true)).join('')}
      <button class="add-grp" id="scr-addg">＋ 新增條件組</button>
      <div class="muted" style="font-size:12px;margin-top:10px">點一下方框，再按中間的 ＋，條件就會加進那一組。結果＝共同條件全部符合，且任一條件組成立（組與組之間為「或」）。</div>`;
    U.$$('[data-tgt]', el).forEach((b) => b.addEventListener('click', (e) => { if (e.target.closest('button,[data-rename]')) return; st.target = b.dataset.tgt === 'common' ? 'common' : +b.dataset.tgt; renderAdded(el); }));
    U.$$('[data-rmc]', el).forEach((b) => (b.onclick = () => { const [g, k] = b.dataset.rmc.split(':'); (g === 'common' ? st.common : st.groups[+g].conds).splice(+k, 1); renderAdded(el); }));
    U.$$('[data-delg]', el).forEach((b) => (b.onclick = () => { st.groups.splice(+b.dataset.delg, 1); st.target = 'common'; renderAdded(el); }));
    U.$$('[data-rename]', el).forEach((b) => (b.onclick = () => { const k = b.dataset.rename; if (k === 'common') return; const n = prompt('條件組名稱', st.groups[+k].name); if (n) { st.groups[+k].name = n; renderAdded(el); } }));
    el.querySelector('#scr-addg').onclick = () => { st.groups.push({ name: `${'ABCDEFGHIJ'[st.groups.length] || 'X'} 條件組`, conds: [] }); st.target = st.groups.length - 1; renderAdded(el); };
    el.querySelector('#scr-clear').onclick = () => { st.common = []; st.groups = [{ name: 'A 條件組', conds: [] }]; st.target = 'common'; st.result = null; IS.render(); };
    el.querySelector('#scr-save').onclick = () => {
      const saved = U.ls(SAVE_KEY) || [];
      if (!st.common.length && !st.groups.some((g) => g.conds.length)) { U.toast('還沒有條件'); return; }
      if (saved.length >= 5) { U.toast('最多存 5 組，請先到「我的條件」刪除'); return; }
      const name = prompt('條件名稱', `我的條件 ${saved.length + 1}`); if (!name) return;
      saved.push({ name, common: st.common, groups: st.groups }); U.ls(SAVE_KEY, saved); U.toast('已儲存');
    };
    el.querySelector('#scr-run').onclick = run;
  }

  async function run() {
    const resEl = document.getElementById('scr-result');
    const all = st.common.concat(...st.groups.map((g) => g.conds));
    if (!all.length) { U.toast('請先加入條件'); return; }
    const need = Math.max(25, ...all.map(lookback));
    const date = IS.curDate();
    if (resEl) resEl.innerHTML = `<div class="card"><div class="card-body empty">${need > 40 ? '技術面資料下載中…' : '計算中…'}</div></div>`;
    if (all.some((c) => c.kind === 'fund')) await D.loadFund();
    if (all.some((c) => c.kind.startsWith('h'))) await D.get('holders', 'holders.json');
    if (all.some((c) => c.kind === 'mratio')) await D.get('mcost', 'margin_cost.json');
    if (all.some((c) => c.kind === 'age')) await D.get('profile', 'profile.json');
    const i = await D.ensureFor(IS.state.i, need);
    IS.state.i = i;
    const codes = Object.keys(D.ind.stocks).filter((c) => D.S[c]);
    const activeGroups = st.groups.filter((g) => g.conds.length);
    const rows = [];
    for (const code of codes) {
      const okC = st.common.every((c) => evalCond(c, code, i, date));
      if (!okC) continue;
      const gok = activeGroups.map((g) => g.conds.every((c) => evalCond(c, code, i, date)));
      if (activeGroups.length && !gok.some(Boolean)) continue;
      const o = M.stock(code, i);
      rows.push({ code, name: D.name(code), sub: (D.subOf(code) || {}).name || '—', c: o.c, r1: o.r1, r20: o.r20, gok });
    }
    st.result = { date, rows, groups: activeGroups.map((g) => g.name), hasCommon: st.common.length > 0 };
    renderResult(document.getElementById('scr-result'));
    document.getElementById('scr-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderResult(el) {
    const R = st.result;
    if (!el || !R) return;
    el.innerHTML = `<div class="card"><div class="card-head">選股結果 <span class="sub">${U.ymdDash(R.date)}　共 ${R.rows.length} 檔個股</span>
      <span class="right"><button class="info-btn dark" id="scr-help">▸ 說明</button></span></div><div class="help-box" id="scr-help-box" hidden style="margin:12px 16px">
      結果＝共同條件全部符合，且（若有條件組）任一條件組的條件全部符合。財報條件只比較有財報資料的公司；大戶條件用該日以前最近一週的集保資料；融資維持率為推估值（平均成本重播）。點一列開個股頁，按 ＋ 加入目前的自選清單。</div><div id="scr-tb"></div></div>`;
    el.querySelector('#scr-help').onclick = () => { const b = el.querySelector('#scr-help-box'); b.hidden = !b.hidden; };
    const cols = [
      { k: 'no', label: '編號', cls: 'c', nosort: true, fmt: (r, k) => k + 1 },
      { k: 'name', label: '股票', cls: 'l', fmt: (r) => `<b>${U.esc(r.name)}</b> <span class="muted">${r.code}</span>`, sort: (r) => r.code, dir0: 1 },
      { k: 'sub', label: '子產業', cls: 'l', fmt: (r) => `<span class="muted">${U.esc(r.sub)}</span>`, dir0: 1 },
      { k: 'c', label: '收盤', fmt: (r) => U.fmt(r.c, 2) },
      { k: 'r1', label: '今日漲跌', fmt: (r) => `<span class="${U.cls(r.r1)}">${U.pct(r.r1)}</span>` },
      { k: 'r20', label: '近 20 日漲跌', fmt: (r) => `<span class="${U.cls(r.r20)}">${U.pct(r.r20)}</span>` },
    ];
    if (R.hasCommon) cols.push({ k: 'cm', label: '共同條件', cls: 'c', nosort: true, fmt: () => '<span class="tag">符合</span>' });
    R.groups.forEach((g, k) => cols.push({ k: 'g' + k, label: U.esc(g), cls: 'c', sort: (r) => (r.gok[k] ? 1 : 0), fmt: (r) => (r.gok[k] ? '<span class="tag gold">符合</span>' : '<span class="muted">—</span>') }));
    cols.push({ k: 'add', label: '加入追蹤', cls: 'c', nosort: true, fmt: (r) => `<button class="btn sm" data-stop data-wl="${r.code}">${IS.WL.has(r.code) ? '★' : '＋'}</button>` });
    IS.table(el.querySelector('#scr-tb'), R.rows, cols, { sortKey: 'r1', onRow: (r) => IS.openStock(r.code), maxH: '70vh', empty: '沒有符合的個股',
      after: (tb) => U.$$('[data-wl]', tb).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); IS.WL.pop(b, b.dataset.wl, (on) => (b.textContent = on ? '★' : '＋')); })) });
  }
})();
