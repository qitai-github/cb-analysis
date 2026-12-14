/* 資訊整合系統 — 個股頁 (全站共用彈窗)
 * 版型對齊參考站: 米色抬頭 (名稱 | 收盤價 | 今日漲跌 | ☆)、所屬產業膠囊、主分頁膠囊、
 * 子分頁 = 錨點 (同一頁由上往下堆疊各區塊,捲動時自動標示目前區塊)。 */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D, M = IS.M, C = IS.C, ico = IS.ico;
  const RED = '#d9534f', GRN = '#2ea866', NAVY = '#1f3f8f', ORANGE = '#e8892f', GOLD = '#d9a441', TEAL = '#3f7488';
  const st = { code: null, tab: 'money', grp: 'profit', per: {}, rng: { inst: 40, holder: 40, margin: 0 }, hvis: [true, true, false, false],
    hrate: false, mgVals: 'last5', revMode: 'm', revTbl: 'yoy', showVals: {} };
  const SECS = {
    money: [['kline', '量價型態', 'candle'], ['inst', '法人買賣', 'bars'], ['holder', '大戶持股', 'users'], ['margin', '融資融券', 'swap'], ['cond', '條件符合紀錄', 'clipboard'], ['news', '個股新聞', 'news']],
    value: [['conf', '財報法說', 'file'], ['mops', '企業重訊', 'bell']],
    basic: {
      profit: ['獲利能力', [['rev', '營收', 'bars'], ['margin', '利潤率', 'pct'], ['opex', '費用率', 'pct'], ['eps', 'EPS', 'coins'], ['roe', '資本報酬', 'growth']]],
      cash: ['現金流量', [['cf', '現金流量表', 'swap'], ['quality', '盈餘品質', 'shield'], ['capex', '資本支出', 'building']]],
      health: ['財務體質', [['bs', '資產負債結構', 'layers'], ['debt', '負債比', 'trend'], ['contract', '合約負債', 'file']]],
    },
  };
  const secList = () => (st.tab === 'basic' ? SECS.basic[st.grp][1] : SECS[st.tab]);

  /** opt: { tab: 'basic'|'value'|'money', grp, sec } — 自選清單點格子直接跳到對應區塊 (參考站) */
  IS.openStock = async function (code, opt) {
    if (!D.S[code]) { U.toast('沒有 ' + code + ' 的交易資料'); return; }
    st.code = code;
    st.goSec = null;
    if (opt) { if (opt.tab) st.tab = opt.tab; if (opt.grp) st.grp = opt.grp; st.goSec = opt.sec || null; }
    render();
    await Promise.all([D.ensureMonths(Math.min(D.idx.months.length, 14)), D.get('holders', 'holders.json'), D.get('mcost', 'margin_cost.json')]);
    if (st.code === code) render();
    // 資料到齊後畫面高度才穩定;之後的重畫不再自動捲動
    setTimeout(() => { if (st.code === code) st.goSec = null; }, 1500);
  };

  function render(keepScroll) {
    const code = st.code, i = IS.state.i, o = M.stock(code, i) || {};
    const sub = D.subOf(code), main = D.mainOf(code), date = IS.curDate();
    const old = document.querySelector('#is-modal .sk-body');
    const y0 = keepScroll && old ? old.scrollTop : 0;
    const secs = secList();
    const box = IS.modal.open(`
      <div class="sk-top">
        <div class="sk-row1">
          <div class="sk-name">${code} ${U.esc(D.name(code))}</div>
          <div class="sk-stat"><div class="k">收盤價</div><div class="v">${o.c == null ? '—' : (+o.c).toFixed(o.c < 100 ? 2 : (o.c % 1 ? 1 : 0))}</div></div>
          <div class="sk-stat"><div class="k">今日漲跌</div><div class="v ${U.cls(o.r1)}">${U.pct(o.r1)}</div></div>
          <button class="sk-star ${IS.WL.has(code) ? 'on' : ''}" id="sk-star" title="加入自選清單">${ico('star', 26)}</button>
          <button class="sk-x" id="sk-x" title="關閉">✕</button>
        </div>
        <div class="sk-row2"><span class="sk-lbl">所屬產業</span>
          ${main ? `<span class="sk-chip" data-goto-main="${main.id}">${ico('layers', 13)} ${U.esc(main.name)}</span>` : '<span class="muted">未分類</span>'}
          ${sub ? `<span class="sk-chip" data-goto-sub="${sub.i}">${ico('monitor', 13)} ${U.esc(sub.name)}</span>` : ''}
</div>
        <div class="sk-tabs">${[['basic', '基本資訊'], ['value', '企業價值'], ['money', '資金心理']].map(([k, l]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="sk-sub">
          ${st.tab === 'basic' ? `<select id="sk-grp">${Object.entries(SECS.basic).map(([k, g]) => `<option value="${k}" ${k === st.grp ? 'selected' : ''}>${g[0]}</option>`).join('')}</select>` : ''}
          ${secs.map(([id, t], k) => `<a data-go="${id}" class="${k === 0 ? 'on' : ''}">${t}</a>`).join('')}
          <button class="top" id="sk-top">↑ 頂端</button>
        </div>
      </div>
      <div class="sk-body" id="sk-body">${secs.map(([id, t, ic]) => `<section class="sk-sec" id="sk-${id}"><div class="sk-sec-h">${ico(ic, 18)} ${t}<span class="r" id="skh-${id}"></span></div><div class="sk-sec-b" id="skb-${id}"><div class="empty">載入中…</div></div></section>`).join('')}
        <div class="sk-note" style="padding:4px 2px">資料來源：公開資訊觀測站（每月營業收入、綜合損益表／資產負債表／現金流量表彙總表、重大訊息、法說會）、證交所、櫃買中心（股價、三大法人、融資融券）、集保結算所（股權分散）、FinMind（資本支出、合約負債）、Yahoo 股市（新聞）。</div></div>`);
    box.className = 'is-modal sk';
    const body = box.querySelector('#sk-body');
    box.querySelector('#sk-x').innerHTML = '✕';
    box.querySelector('#sk-x').onclick = () => IS.modal.close();
    box.querySelector('#sk-star').onclick = (e) => { e.stopPropagation(); IS.WL.pop(e.currentTarget, code); };
    U.$$('[data-goto-sub]', box).forEach((t) => (t.onclick = () => { IS.modal.close(); IS.go('flow', { sub: +t.dataset.gotoSub }); }));
    U.$$('[data-goto-main]', box).forEach((t) => (t.onclick = () => { IS.modal.close(); IS.go('industry', { main: t.dataset.gotoMain }); }));
    U.$$('[data-tab]', box).forEach((b) => (b.onclick = () => { st.tab = b.dataset.tab; st.goSec = null; render(); }));
    const grp = box.querySelector('#sk-grp'); if (grp) grp.onchange = () => { st.grp = grp.value; render(); };
    box.querySelector('#sk-top').onclick = () => body.scrollTo({ top: 0, behavior: 'smooth' });
    U.$$('[data-go]', box).forEach((a) => (a.onclick = () => { const sec = box.querySelector('#sk-' + a.dataset.go); body.scrollTo({ top: sec.offsetTop - body.offsetTop - 4, behavior: 'smooth' }); }));
    body.addEventListener('scroll', () => {
      let cur = secs[0][0];
      secs.forEach(([id]) => { const el = box.querySelector('#sk-' + id); if (el.offsetTop - body.offsetTop - 40 <= body.scrollTop) cur = id; });
      U.$$('[data-go]', box).forEach((a) => a.classList.toggle('on', a.dataset.go === cur));
    });
    const R = st.tab === 'money' ? RMONEY : st.tab === 'value' ? RVALUE : RFUND;
    const run = () => secs.forEach(([id]) => { const h = box.querySelector('#skh-' + id), b = box.querySelector('#skb-' + id); if (h && b) { try { R(id, h, b); } catch (e) { console.error(e); b.innerHTML = `<div class="empty">錯誤：${U.esc(e.message)}</div>`; } } });
    const jump = () => {
      const sec = st.goSec && box.querySelector('#sk-' + st.goSec);
      if (!sec) return;
      body.scrollTop = sec.offsetTop - body.offsetTop - 4;
      U.$$('[data-go]', box).forEach((a) => a.classList.toggle('on', a.dataset.go === st.goSec));
    };
    if (st.tab === 'basic') Promise.all([D.loadFund(), D.get('rev', 'revenue.json')]).then(() => { if (document.getElementById('sk-body') === body) { run(); body.scrollTop = y0; jump(); } });
    else if (st.tab === 'value') D.get('company', 'company.json').then(() => { if (document.getElementById('sk-body') === body) { run(); jump(); } });
    else { run(); body.scrollTop = y0; jump(); }
  }
  const rerender = () => render(true);

  // ── 共用小元件 ──
  const rng = (key, opts) => `<span class="sk-rng">${opts.map(([v, l]) => `<button data-rng="${key}" data-v="${v}" class="${st.rng[key] === v ? 'on' : ''}">${l}</button>`).join('')}</span>`;
  const bindRng = (el) => U.$$('[data-rng]', el).forEach((b) => (b.onclick = () => { st.rng[b.dataset.rng] = +b.dataset.v; rerender(); }));
  const helpBtn = (txt) => `<button class="sk-mini" data-help>▸ 說明</button><div class="sk-help" hidden>${txt}</div>`;
  const bindHelp = (el) => U.$$('[data-help]', el).forEach((b) => (b.onclick = () => { const h = b.parentElement.querySelector('.sk-help'); h.hidden = !h.hidden; }));
  function htable(labels, rows, opt = {}) {
    const n = labels.length;
    return `<div class="sk-htable"><table><thead><tr><th>${opt.corner || ''}</th>${labels.map((l, k) => `<th class="${k === n - 1 ? 'cur' : ''}">${l}</th>`).join('')}</tr></thead><tbody>
      ${rows.map((r) => `<tr class="${r.bold ? 'sum' : ''} ${r.sep ? 'sep' : ''}"><td>${r.name}</td>${r.vals.map((v, k) => `<td class="${k === n - 1 ? 'cur' : ''} ${r.color ? U.cls(v) : ''}">${r.fmt(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  const legend = (items) => `<div class="sk-legend">${items.map((x) => `<span>${x.sq ? `<span class="sq" style="background:${x.c}"></span>` : `<span class="sw" style="background:${x.c}"></span>`} ${x.t}</span>`).join('')}</div>`;

  // ═════ 資金心理 ═════
  function RMONEY(id, h, b) {
    const code = st.code, i = IS.state.i;
    if (id === 'kline') { IS.Kline(b, code, { toolsEl: h }); return; }
    if (id === 'inst') {
      const o = M.stock(code, i);
      const unit = st.instUnit || 'yi', s0 = D.S[code];
      // 參考站 2026-12-04: 拆成外資、投信,可切換億元、張數
      const dayV = (j, kind) => { if (!D.instOk[j]) return null; if (unit === 'yi') return M.instDay(code, j, kind); return kind === 'all' ? (s0.f[j] || 0) + (s0.t[j] || 0) + (s0.d[j] || 0) : (s0[kind][j] || 0); };
      const sumV = (n, kind) => { if (i - n + 1 < 0 || !D.instOk[i]) return null; let x = 0; for (let j = i - n + 1; j <= i; j++) x += dayV(j, kind) || 0; return x; };
      h.innerHTML = `<span class="sk-unit"><button data-unit="yi" class="${unit === 'yi' ? 'on' : ''}">億</button><button data-unit="lot" class="${unit === 'lot' ? 'on' : ''}">張</button></span><span class="sk-datenav"><button data-dn="-1" ${i <= 0 ? 'disabled' : ''}>◀</button>${U.ymdDash(IS.curDate())} <span class="muted">日更</span><button data-dn="1" ${i >= D.dates.length - 1 ? 'disabled' : ''}>▶</button></span>`;
      U.$$('[data-dn]', h).forEach((x) => (x.onclick = () => { IS.state.i = Math.max(0, Math.min(D.dates.length - 1, i + +x.dataset.dn)); IS.render(); rerender(); }));
      U.$$('[data-unit]', h).forEach((x) => (x.onclick = () => { st.instUnit = x.dataset.unit; rerender(); }));
      const tag = o.flowTag;
      // 參考站: 不到 1 億改用「萬」(例 -6,350 萬)
      const yi0 = (v) => (v == null ? '—' : Math.abs(v) < 1 ? `${v > 0 ? '+' : v < 0 ? '-' : ''}${Math.round(Math.abs(v) * 1e4).toLocaleString()} 萬` : `${U.sgn(v)} 億`);
      const yi = unit === 'yi' ? yi0 : (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '-' : ''}${U.int(Math.abs(v))} 張`);
      const subl = (n) => `<div class="sk-sub2"><span>外資 <b class="${U.cls(sumV(n, 'f'))}">${yi(sumV(n, 'f'))}</b></span><span>投信 <b class="${U.cls(sumV(n, 't'))}">${yi(sumV(n, 't'))}</b></span></div>`;
      const badge = (dir, txt) => `<span class="sk-badge ${dir > 0 ? 'up' : dir < 0 ? 'down' : 'flat'}">${txt}</span>`;
      b.innerHTML = `
        <div class="sk-sum">
          <div><div class="k">法人當日買賣超</div><div class="v ${U.cls(sumV(1, 'all'))}">${yi(sumV(1, 'all'))}</div>${subl(1)}</div>
          <div><div class="k">近 5 日買賣超</div><div class="v ${U.cls(sumV(5, 'all'))}">${yi(sumV(5, 'all'))}</div>${subl(5)}</div>
          <div><div class="k">近 20 日累計</div><div class="v ${U.cls(sumV(20, 'all'))}">${yi(sumV(20, 'all'))}</div>${subl(20)}</div>
          <div><div class="k">成交金額</div><div class="v">${U.fmt(o.amt, 1)} 億</div><div class="s">&nbsp;</div></div></div>
        <div class="sk-card"><div class="sk-card-h">${ico('bars', 15)} 法人動向與結構</div>
          <div class="sk-3col">
            <div><div class="lab">力道變化 <span title="近 5 日每天平均 − 近 20 日每天平均。加速流入：近 5 日在買且買得比近 20 日多（含由賣轉買）">${ico('info', 12)}</span></div>
              ${tag ? badge(tag.dir, tag.full || tag.label) : badge(0, '—')}
              <div class="sk-note">每天平均：近 5 日${o.avg5 >= 0 ? '買' : '賣'} ${U.fmt(Math.abs(o.avg5 || 0), 1)} 億，近 20 日${o.avg20 >= 0 ? '買' : '賣'} ${U.fmt(Math.abs(o.avg20 || 0), 1)} 億</div></div>
            <div><div class="lab">連續買賣</div>${o.streak ? badge(o.streak, o.streak > 0 ? `連買 ${o.streak} 天` : `連賣 ${-o.streak} 天`) : badge(0, '—')}</div>
            <div><div class="sk-kv-h">近 5 日買賣超拆解</div>
              ${[['外資', 'f'], ['投信', 't'], ['自營商', 'd']].map(([k, kind]) => { const v = sumV(5, kind); return `<div class="sk-kv"><span>${k}</span><span class="${U.cls(v)}">${yi(v)}</span></div>`; }).join('')}</div>
          </div></div>
        <div class="sk-card"><div class="sk-card-h">${ico('bars', 15)} 法人買賣超趨勢 <span class="r">${rng('inst', [[20, '1 個月'], [40, '2 個月'], [60, '3 個月'], [0, '全部']])}</span></div>
          ${legend([{ c: RED, t: '每日法人買賣超（左軸，紅買綠賣）', sq: true }, { c: ORANGE, t: '累計淨額（右軸，從畫面最左邊那天開始加）' }])}
          <div id="ch-inst"></div>
          <div class="sk-sub-ch"><div class="sk-sub-ch-h">外資買賣超 <span class="muted">${U.md(IS.curDate())}</span> <b class="${U.cls(sumV(1, 'f'))}">${yi(sumV(1, 'f'))}</b></div><div id="ch-inst-f"></div></div>
          <div class="sk-sub-ch"><div class="sk-sub-ch-h">投信買賣超 <span class="muted">${U.md(IS.curDate())}</span> <b class="${U.cls(sumV(1, 't'))}">${yi(sumV(1, 't'))}</b></div><div id="ch-inst-t"></div></div>
          <div class="sk-foot">${helpBtn('柱狀＝每天三大法人合計買賣超金額（股數 × 當日收盤價，億元）；折線＝從畫面最左邊那天開始累加的淨額。力道變化＝近 5 日每天平均 − 近 20 日每天平均。')}<span class="sk-note">滾輪放大縮小、按住拖曳左右移動 <button class="sk-mini" id="i-reset">${ico('reset', 11)} 復原</button></span></div></div>`;
      bindRng(b); bindHelp(b);
      const from = st.rng.inst ? Math.max(0, i - st.rng.inst + 1) : 0;
      const U2 = unit === 'yi' ? '億' : '張', fmtA = (v) => (unit === 'yi' ? U.fmt(v, 0) : U.int(v)) + U2, fmtS = (v) => (unit === 'yi' ? U.sgn(v) : (v > 0 ? '+' : '') + U.int(v)) + ' ' + U2;
      const chart = (el, kind, hgt) => {
        const L = [], bars = [], cum = []; let acc = 0;
        for (let j = from; j <= i; j++) { const v = dayV(j, kind); L.push(U.md(D.dates[j])); bars.push(v); acc += v || 0; cum.push(acc); }
        return C.combo(el, { zoom: true, labels: L, height: hgt, colorR: '#c58a22', series: [
          { name: '法人買賣超', type: 'bar', values: bars, colorFn: (v) => (v >= 0 ? '#e0605a' : '#2ea866') },
          { name: '累計淨額', values: cum, color: ORANGE, axis: 'r', smooth: true, lw: 2, bubble: fmtS }],
          fmtL: fmtA, fmtR: fmtA, fmtTip: (s, v) => fmtS(v) });
      };
      const iz = chart(b.querySelector('#ch-inst'), 'all', 260);
      const fz = chart(b.querySelector('#ch-inst-f'), 'f', 190), tz = chart(b.querySelector('#ch-inst-t'), 't', 190);
      b.querySelector('#i-reset').onclick = () => { iz.reset(); fz.reset(); tz.reset(); };
      return;
    }
    if (id === 'holder') {
      const H = D.holders;
      if (!H || !H.s[code]) { h.textContent = ''; b.innerHTML = '<div class="empty">沒有這檔的集保股權分散資料</div>'; return; }
      const date = IS.curDate();
      const ks = H.dates.map((d, k) => k).filter((k) => H.dates[k] <= date && H.s[code][k]);
      const wk = st.rng.holder === 40 ? 9 : st.rng.holder === 60 ? 13 : 999;
      const rows = ks.slice(-wk).map((k) => ({ d: H.dates[k], r: H.s[code][k] }));
      const last = rows[rows.length - 1];
      h.innerHTML = `${last ? U.ymdDash(last.d) : ''} <span style="opacity:.75">週更</span>`;
      const vis = st.hvis;
      const C4 = [ORANGE, NAVY, '#8a8f95', TEAL];
      const names = ['>400 張', '>1000 張', '總股東人數', '集保總張數'];
      b.innerHTML = `
        <div class="sk-legend">${names.map((n, k) => `<label><input type="checkbox" data-hv="${k}" ${vis[k] ? 'checked' : ''}><span class="sw" style="background:${C4[k]}"></span>${n}${k >= 2 ? ' <span class="tag mk" style="font-size:10px">右軸</span>' : ''}</label>`).join('')}
          <label class="sk-vsel">數值 <select id="h-vals">${[['none', '不標'], ['last5', '最後 5 筆'], ['all', '全部']].map(([k, l]) => `<option value="${k}" ${(st.hvals || 'none') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <span class="muted">畫面 ${rows.length} 週（${rows.length ? U.md(rows[0].d) : ''}～${last ? U.md(last.d) : ''}）</span><span style="flex:1"></span>${rng('holder', [[40, '2 個月'], [60, '3 個月'], [0, '全部']])}</div>
        <div id="ch-h"></div>
        <div style="margin-top:10px">${htable(rows.map((r) => U.md(r.d)), [
          { name: '>400 張(%)', vals: rows.map((r, k) => (st.hrate ? (k ? r.r[0] - rows[k - 1].r[0] : null) : r.r[0])), fmt: (v) => (v == null ? '—' : st.hrate ? U.sgn(v, 2) : U.fmt(v, 0)), color: st.hrate },
          { name: '>1000 張(%)', vals: rows.map((r, k) => (st.hrate ? (k ? r.r[1] - rows[k - 1].r[1] : null) : r.r[1])), fmt: (v) => (v == null ? '—' : st.hrate ? U.sgn(v, 2) : U.fmt(v, 0)), color: st.hrate },
          { name: '總股東人數', vals: rows.map((r, k) => (st.hrate ? (k && rows[k - 1].r[2] ? r.r[2] / rows[k - 1].r[2] - 1 : null) : r.r[2])), fmt: (v) => (v == null ? '—' : st.hrate ? U.pct(v, 1) : U.int(v)), color: st.hrate },
          { name: '集保總張數', vals: rows.map((r) => r.r[3]), fmt: (v) => U.int(v) }],
          { corner: `<button class="sk-mini" id="h-rate">${ico('trend', 11)} ${st.hrate ? '數值' : '週增率'}</button>` })}</div>
        <div class="sk-foot"><span>${helpBtn('大戶比例往上＝大戶在加碼；股東人數往下＝籌碼往少數人集中。「較上週」的比例變化是兩個比例相減（40.00% → 42.00% 是 +2.00）。大戶與 400 張以上同步加碼、股東人數下降，是最乾淨的集中訊號。>400 張漲、>1000 張不動＝進場的是 400～1000 張的中實戶，真正的大戶沒跟。')}</span><span class="sk-note">滾輪放大縮小、按住拖曳左右移動 · 滑鼠移到圖上看每週數字 <button class="sk-mini" id="h-reset">${ico('reset', 11)} 復原</button></span></div>`;
      bindRng(b); bindHelp(b);
      b.querySelector('#h-rate').onclick = () => { st.hrate = !st.hrate; rerender(); };
      b.querySelector('#h-vals').onchange = (e) => { st.hvals = e.target.value; rerender(); };
      U.$$('[data-hv]', b).forEach((x) => (x.onchange = () => { vis[+x.dataset.hv] = x.checked; rerender(); }));
      const hz = C.combo(b.querySelector('#ch-h'), { zoom: true, labels: rows.map((r) => U.md(r.d)), height: 230, series: [
        { name: '>400 張 (%)', values: rows.map((r) => r.r[0]), color: ORANGE, smooth: true, area: 'rgba(232,137,47,.22)', lw: 2, hidden: !vis[0] },
        { name: '>1000 張 (%)', values: rows.map((r) => r.r[1]), color: NAVY, smooth: true, area: 'rgba(80,90,110,.16)', lw: 2, hidden: !vis[1] },
        { name: '總股東人數', values: rows.map((r) => r.r[2]), color: '#8a8f95', axis: 'r', smooth: true, hidden: !vis[2] },
        { name: '集保總張數', values: rows.map((r) => r.r[3]), color: TEAL, axis: 'r', dash: true, hidden: !vis[3] }],
        showVals: st.hvals || 'none', fmtVal: (v, s) => (s.axis === 'r' ? U.int(v) : U.fmt(v, 1) + '%'),
        fmtL: (v) => U.fmt(v, 2) + '%', fmtR: (v) => U.int(v), fmtTip: (s, v) => (s.axis === 'r' ? U.int(v) : U.fmt(v, 2) + '%') });
      b.querySelector('#h-reset').onclick = () => hz.reset();
      return;
    }
    if (id === 'margin') {
      const s = D.S[code];
      let j = i; while (j > 0 && !D.marginOk[j]) j--;
      const bal = s.mbal[j], prev = j > 0 ? s.mbal[j - 1] : null;
      const mr = M.mratio(code, D.dates[j]);
      h.innerHTML = `${U.ymdDash(D.dates[j])} <span style="opacity:.75">日更</span>`;
      const from = st.rng.margin ? Math.max(0, j - st.rng.margin + 1) : 0;
      const idx = []; for (let k = from; k <= j; k++) if (D.marginOk[k] && s.mbal[k] != null) idx.push(k);
      const vals = idx.map((k) => s.mbal[k]);
      const chg = vals.length ? vals[vals.length - 1] - vals[0] : null;
      b.innerHTML = `
        <div class="sk-mstat">
          <div><div class="k"><i>${ico('layers', 14)}</i>融資餘額</div><div class="v">${U.int(bal)} <span style="font-size:13px;font-weight:400">張</span> ${prev != null ? `<span class="sk-pill ${bal - prev >= 0 ? 'down' : 'up'}">較前一日 ${U.sgn(bal - prev, 0)}</span>` : ''}</div></div>
          <div><div class="k"><i>${ico('bars', 14)}</i>維持率</div><div class="v">${mr ? U.fmt(mr.ratio, 0) + '%' : '—'} <small>${U.ymdDash(D.dates[j])} 收盤</small></div></div>
          <div class="gold"><div class="k"><i>${ico('alert', 14)}</i>追繳線狀態</div><div class="v">${mr ? (mr.dist > 0 ? `再跌 ${U.fmt(mr.dist * 100, 0)}%` : '已低於追繳線') : '—'} <small>追繳線 130%</small></div></div>
        </div>
        <div class="sk-card"><div class="sk-card-h">${ico('trend', 15)} 融資餘額走勢 <span class="r">${rng('margin', [[20, '1 個月'], [60, '3 個月'], [0, '全部']])}</span></div>
          <div class="sk-foot" style="margin:0 0 4px"><span class="sk-note">融資餘額（張）</span><span style="display:flex;gap:8px;align-items:center">數值 <select id="mg-sv"><option value="none">不標</option><option value="last5">近 5 天</option></select>
            <span class="sk-chg-box ${chg >= 0 ? 'up' : ''}">區間變化<b>${chg == null ? '—' : U.sgn(chg, 0)}</b></span></span></div>
          <div id="ch-m"></div></div>
        <div class="sk-foot">${helpBtn('融資是散戶槓桿，融資增加＝散戶追多；實務上融資暴增常伴隨一波急殺。維持率、距追繳：官方沒有公布每檔的融資成本，這裡逐日重播融資買進與賣出算平均成本，再校正到加總等於官方融資金額；融資成數 60%、追繳線 130%。實際追繳看每個人買進的價位。')}</div>`;
      bindRng(b); bindHelp(b);
      const sv = b.querySelector('#mg-sv'); sv.value = st.mgVals; sv.onchange = () => { st.mgVals = sv.value; rerender(); };
      C.combo(b.querySelector('#ch-m'), { labels: idx.map((k) => U.ymdDash(D.dates[k])), height: 220, xEnds: true, showVals: st.mgVals, fmtVal: (v) => U.int(v), series: [
        { name: '融資餘額', values: vals, color: GRN, smooth: true, area: 'rgba(46,168,102,.22)', lw: 2, bubble: (v) => U.int(v) }],
        fmtL: (v) => U.int(v), fmtTip: (s, v) => U.int(v) + ' 張' });
      return;
    }
    if (id === 'cond') { condRecord(h, b); return; }
    if (id === 'news') {
      b.innerHTML = '<div class="empty">載入中…</div>';
      Promise.all([D.get('news', 'news.json'), IS._news || (IS._news = fetch('data/stock_news.json').then((r) => r.json()).catch(() => []))]).then(([nj, old]) => {
        let rows = (nj && nj[code]) || [];
        if (!rows.length && old) rows = old.filter((r) => r[1] === D.name(code)).slice(-8).reverse().map((r) => [r[0], r[2], r[3], (r[3].match(/\/\/([^/]+)/) || [])[1] || '']);
        h.innerHTML = `最新 ${rows.length} 則`;
        b.innerHTML = rows.length ? `<table class="sk-news"><tbody>${rows.map((r) => `<tr><td class="t">${U.esc(String(r[0]).slice(5))}</td><td class="s">${U.esc(r[3] || '')}</td><td><a href="${U.esc(r[2])}" target="_blank" rel="noopener">${U.esc(r[1])}</a></td></tr>`).join('')}</tbody></table>` : '<div class="empty">近期沒有這檔的新聞</div>';
      });
    }
  }

  // ═════ 企業價值 ═════
  function RVALUE(id, h, b) {
    const Cm = D.company || { news: {}, conf: {} };
    if (id === 'conf') {
      const conf = Cm.conf[st.code] || [];
      h.textContent = conf.length ? `最近 ${conf.length} 場` : '';
      b.innerHTML = conf.length ? `<table class="sk-news"><tbody>${conf.map((c) => `<tr><td class="t">${c[0]}</td><td class="s">${U.esc(c[1])}</td><td>${U.esc(c[2])}</td><td style="white-space:nowrap;text-align:right">${c[3] ? `<a class="sk-mini" target="_blank" rel="noopener" href="https://mopsov.twse.com.tw/nas/STR/${encodeURIComponent(c[3])}">${ico('file', 11)} 開啟</a>` : ''} ${c[4] ? `<a class="sk-mini" target="_blank" rel="noopener" href="https://mopsov.twse.com.tw/nas/STR/${encodeURIComponent(c[4])}">英文</a>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">今年尚無法說會資料</div>';
    } else {
      const news = (Cm.news[st.code] || []).slice(0, 5);
      h.textContent = '公開資訊觀測站最新 5 則';
      b.innerHTML = news.length ? news.map((n) => `<details style="border-bottom:1px solid var(--line2);padding:8px 0"><summary style="cursor:pointer"><span class="muted" style="font-size:12.5px">${n[0]} ${n[1]}</span>　${U.esc(n[2])}</summary><div style="white-space:pre-wrap;font-size:13px;color:var(--ink2);padding:6px 0 0 12px">${U.esc(n[3] || '')}</div></details>`).join('') : '<div class="empty">近期沒有重大訊息</div>';
    }
  }

  // ═════ 基本資訊 (財報) ═════
  const pctF = (v) => (v == null || !isFinite(v) ? '—' : U.fmt(v * 100, 1) + '%');
  const yi = (v) => (v == null ? null : v / 1e5); // 仟元 → 億
  const f0 = (v) => U.fmt(v, 0), f1 = (v) => U.fmt(v, 1), f2 = (v) => U.fmt(v, 2);
  const dv = (a, c) => (a != null && c ? a / c : null);
  function RFUND(id, h, b) {
    if (id === 'rev') return fundRevenue(h, b);
    const F = M.fund(st.code);
    const per = st.per[id] || 'q';
    h.innerHTML = `<span style="opacity:.8">${id === 'bs' ? '季底（億）' : id === 'debt' ? '季底' : ''}</span><span class="sk-yq">${[['y', '年'], ['q', '季']].map(([v, l]) => `<button data-per="${v}" class="${per === v ? 'on' : ''}">${l}</button>`).join('')}</span>`;
    U.$$('[data-per]', h).forEach((x) => (x.onclick = () => { st.per[id] = x.dataset.v; rerender(); }));
    if (!F) { b.innerHTML = '<div class="empty">沒有這檔的財報資料</div>'; return; }
    // 連續期間 (缺資料的季/年也留欄位,顯示「—」)
    const lastQ = F.qs[F.qs.length - 1], qkeys = [];
    if (lastQ) { let y = +lastQ.slice(0, 4), q = +lastQ.slice(5); for (let k = 0; k < 12; k++) { qkeys.unshift(`${y}Q${q}`); q--; if (!q) { q = 4; y--; } } }
    const ylast = F.ys.length ? F.ys[F.ys.length - 1] : null, ykeys = ylast ? [0, 1, 2, 3, 4, 5].map((k) => ylast - 5 + k) : [];
    const EMPTY = {};
    const P = per === 'q' ? qkeys.map((q) => ({ l: q.slice(2), v: F.Q[q] || EMPTY, p: F.Q[`${+q.slice(0, 4) - 1}${q.slice(4)}`], ann: 4 }))
      : ykeys.map((y) => ({ l: String(y), v: F.Y[y] || EMPTY, p: F.Y[y - 1], ann: 1 }));
    const L = P.map((x) => x.l);
    const pick = (fn) => P.map((x) => { try { const r = fn(x.v, x.p, x); return r == null || !isFinite(r) ? null : r; } catch (e) { return null; } });
    const sv = st.showVals[id] || 'none';
    const frame = (leg, rows, note, corner) => {
      b.innerHTML = `${leg ? legend(leg) : ''}<div class="sk-foot" style="margin:0"><span></span><span class="sk-note">數值 <select data-sv><option value="none">不標</option><option value="all">標示</option></select></span></div>
        <div id="fc-${id}"></div><div style="margin-top:10px">${htable(L, rows, { corner: corner || '' })}</div><div class="sk-foot">${helpBtn(note)}</div>`;
      const s = b.querySelector('[data-sv]'); s.value = sv; s.onchange = () => { st.showVals[id] = s.value; rerender(); };
      bindHelp(b);
      return b.querySelector('#fc-' + id);
    };
    const opt = (series, fmtL, extra) => Object.assign({ labels: L, height: 240, showVals: sv, fmtVal: (v, s) => (s.axis === 'r' && extra && extra.fmtR ? extra.fmtR(v) : fmtL(v)), fmtL, fmtTip: (s, v) => (s.axis === 'r' && extra && extra.fmtR ? extra.fmtR(v) : fmtL(v)), series }, extra || {});
    switch (id) {
      case 'margin': {
        const d = [['毛利率', (v) => dv(v.gp, v.rev), RED], ['營益率', (v) => dv(v.op, v.rev), NAVY], ['淨利率', (v) => dv(v.nip != null ? v.nip : v.ni, v.rev), GOLD]].map(([n, fn, c]) => ({ n, vals: pick(fn), c }));
        const el = frame(d.map((x) => ({ c: x.c, t: x.n })), d.map((x) => ({ name: x.n, vals: x.vals, fmt: pctF })), '毛利率＝營業毛利÷營收；營益率＝營業利益÷營收；淨利率＝歸屬母公司淨利÷營收。季資料為單季（累計數相減）。');
        C.combo(el, opt(d.map((x) => ({ name: x.n, values: x.vals, color: x.c, smooth: true, dots: true, lw: 2 })), pctF)); break;
      }
      case 'opex': {
        const r = pick((v) => dv(v.opex, v.rev)), a = pick((v) => yi(v.opex));
        const el = frame([{ c: TEAL, t: '營業費用（億，左軸）', sq: true }, { c: RED, t: '營業費用率（右軸）' }], [{ name: '營業費用（億）', vals: a, fmt: f1 }, { name: '營業費用率', vals: r, fmt: pctF }], '營業費用率＝營業費用÷營收。');
        C.combo(el, opt([{ name: '營業費用', type: 'bar', values: a, color: TEAL }, { name: '營業費用率', values: r, color: RED, axis: 'r', smooth: true, dots: true }], f1, { fmtR: pctF })); break;
      }
      case 'eps': {
        const e = pick((v) => v.eps), g = pick((v, p) => (p && p.eps ? (v.eps - p.eps) / Math.abs(p.eps) : null));
        const el = frame([{ c: TEAL, t: 'EPS（元，左軸）', sq: true }, { c: RED, t: '年增率（右軸）' }], [{ name: 'EPS（元）', vals: e, fmt: f2, color: true }, { name: '年增率', vals: g, fmt: pctF, color: true }], '財報公布：Q1 5/15、Q2 8/14、Q3 11/14、Q4 隔年 3/31 前。季 EPS 由累計數相減而得。');
        C.combo(el, opt([{ name: 'EPS', type: 'bar', values: e, colorFn: (v) => (v >= 0 ? TEAL : GRN) }, { name: '年增率', values: g, color: RED, axis: 'r', smooth: true, dots: true }], f2, { fmtR: pctF })); break;
      }
      case 'roe': {
        const r1 = pick((v, p, x) => dv(v.nip != null ? v.nip * x.ann : null, v.tep || v.te)), r2 = pick((v, p, x) => dv(v.ni != null ? v.ni * x.ann : null, v.ta));
        const el = frame([{ c: RED, t: 'ROE' }, { c: NAVY, t: 'ROA' }], [{ name: 'ROE', vals: r1, fmt: pctF }, { name: 'ROA', vals: r2, fmt: pctF }], 'ROE＝歸屬母公司淨利÷母公司權益；ROA＝本期淨利÷資產總計。季資料為單季年化（×4）。');
        C.combo(el, opt([{ name: 'ROE', values: r1, color: RED, smooth: true, dots: true, lw: 2 }, { name: 'ROA', values: r2, color: NAVY, smooth: true, dots: true, lw: 2 }], pctF)); break;
      }
      case 'cf': {
        const o = pick((v) => yi(v.ocf)), iv = pick((v) => yi(v.icf)), fi = pick((v) => yi(v.fcf));
        const net = o.map((x, k) => (x != null && iv[k] != null && fi[k] != null ? x + iv[k] + fi[k] : null));
        const el = frame([{ c: RED, t: '營業', sq: true }, { c: NAVY, t: '投資', sq: true }, { c: GOLD, t: '融資', sq: true }, { c: '#7b4fa0', t: '淨現金流' }],
          [{ name: '營業現金流', vals: o, fmt: f1, color: true }, { name: '投資現金流', vals: iv, fmt: f1, color: true }, { name: '融資現金流', vals: fi, fmt: f1, color: true }, { name: '淨現金流', vals: net, fmt: f1, color: true, bold: true, sep: true }], '單位：億元；季資料為單季（累計數相減）。');
        C.combo(el, opt([{ name: '營業', type: 'bar', values: o, color: RED }, { name: '投資', type: 'bar', values: iv, color: NAVY }, { name: '融資', type: 'bar', values: fi, color: GOLD }, { name: '淨現金流', values: net, color: '#7b4fa0', dots: true }], f1)); break;
      }
      case 'quality': {
        const ys = F.ys.slice(-6);
        const LL = ys.map(String), vals = ys.map((y) => dv(F.Y[y].ocf, F.Y[y].ni));
        const lq = F.qs[F.qs.length - 1];
        if (lq && +lq.slice(5) < 4) { const fi = D.fund.f, raw = D.fund.s[st.code][D.fund.q.indexOf(lq)]; LL.push(`${lq.slice(0, 4)} 前${lq.slice(5)}季`); vals.push(raw ? dv(raw[fi.indexOf('ocf')], raw[fi.indexOf('ni')]) : null); }
        h.innerHTML = '<span style="opacity:.8">年度</span>';
        b.innerHTML = `<div id="fc-q"></div><div style="margin-top:10px">${htable(LL, [{ name: '營業現金流 ÷ 稅後淨利', vals, fmt: pctF }])}</div><div class="sk-foot">${helpBtn('比率越高代表獲利越有現金支撐；長期低於 100% 要留意應收或存貨堆積。（定義待確認，目前用營業現金流 ÷ 本期淨利）')}</div>`;
        bindHelp(b);
        C.combo(b.querySelector('#fc-q'), { labels: LL, height: 220, showVals: 'all', fmtVal: pctF, series: [{ name: '盈餘品質', type: 'bar', values: vals, colorFn: (v) => (v >= 1 ? TEAL : GOLD) }], fmtL: pctF, fmtTip: (s, v) => pctF(v) });
        break;
      }
      case 'capex': {
        const o = pick((v) => yi(v.ocf)), cx = pick((v) => yi(v.capex));
        const fcf = o.map((x, k) => (x != null && cx[k] != null ? x - cx[k] : null)), pr = pick((v) => dv(v.capex, v.rev));
        const el = frame([{ c: RED, t: '營業現金流', sq: true }, { c: NAVY, t: '資本支出', sq: true }, { c: GOLD, t: '自由現金流', sq: true }, { c: '#7b4fa0', t: '資本支出 %（右軸）' }],
          [{ name: '營業現金流', vals: o, fmt: f1, color: true }, { name: '資本支出', vals: cx, fmt: f1 }, { name: '自由現金流', vals: fcf, fmt: f1, color: true, bold: true }, { name: '資本支出 %', vals: pr, fmt: pctF, sep: true }],
          '資本支出＝取得不動產、廠房及設備（FinMind，與公開資訊觀測站現金流量表同口徑；逐檔回補中，尚未抓到的顯示「—」）；自由現金流＝營業現金流 − 資本支出；資本支出 %＝資本支出 ÷ 營收。單位：億元。');
        C.combo(el, opt([{ name: '營業現金流', type: 'bar', values: o, color: RED }, { name: '資本支出', type: 'bar', values: cx, color: NAVY }, { name: '自由現金流', type: 'bar', values: fcf, color: GOLD }, { name: '資本支出 %', values: pr, color: '#7b4fa0', axis: 'r', smooth: true, dots: true }], f1, { fmtR: pctF })); break;
      }
      case 'bs': {
        const ca = pick((v) => yi(v.ca)), nca = pick((v) => yi(v.nca)), cl = pick((v) => yi(v.cl)), ncl = pick((v) => yi(v.ncl)), te = pick((v) => yi(v.te));
        const ta = pick((v) => yi(v.ta)), lte = cl.map((x, k) => (x != null && ncl[k] != null && te[k] != null ? x + ncl[k] + te[k] : null));
        const el = frame([{ c: '#2f5f9e', t: '流動資產' }, { c: '#9bb4d6', t: '非流動資產' }, { c: '#d9534f', t: '流動負債' }, { c: '#f0a8a0', t: '非流動負債' }, { c: '#c9a24a', t: '權益' }],
          [{ name: '流動資產', vals: ca, fmt: f0 }, { name: '非流動資產', vals: nca, fmt: f0 }, { name: '資產總計', vals: ta, fmt: f0, bold: true },
            { name: '流動負債', vals: cl, fmt: f0, sep: true }, { name: '非流動負債', vals: ncl, fmt: f0 }, { name: '權益', vals: te, fmt: f0 }, { name: '負債＋權益', vals: lte, fmt: f0, bold: true }],
          '季底數字，單位：億元。左柱＝資產（流動＋非流動），右柱＝負債＋權益。', `${ico('trend', 11)} 億元`);
        C.combo(el, opt([{ name: '流動資產', type: 'bar', stack: 'A', values: ca, color: '#2f5f9e' }, { name: '非流動資產', type: 'bar', stack: 'A', values: nca, color: '#9bb4d6' },
          { name: '流動負債', type: 'bar', stack: 'B', values: cl, color: '#d9534f' }, { name: '非流動負債', type: 'bar', stack: 'B', values: ncl, color: '#f0a8a0' }, { name: '權益', type: 'bar', stack: 'B', values: te, color: '#c9a24a' }], f0, { barWidth: 0.6 })); break;
      }
      case 'debt': {
        const r = pick((v) => dv(v.tl, v.ta));
        const el = frame(null, [{ name: '負債比', vals: r, fmt: pctF }], '負債比＝負債總計 ÷ 資產總計（季底）。');
        C.combo(el, opt([{ name: '負債比', values: r, color: RED, smooth: true, dots: true, lw: 2 }], pctF)); break;
      }
      case 'contract': {
        const cl = pick((v) => yi(v.contract)), pr = pick((v) => dv(v.contract, v.rev));
        const el = frame([{ c: TEAL, t: '合約負債（億，左軸）', sq: true }, { c: RED, t: '佔營收（右軸）' }], [{ name: '合約負債（億）', vals: cl, fmt: f1 }, { name: '佔營收', vals: pr, fmt: pctF }],
          '合約負債＝已收款、尚未交貨的金額（季底，流動＋非流動），常被視為未來營收的領先指標；佔營收＝合約負債 ÷ 當期營收。資料：FinMind（逐檔回補中）。');
        C.combo(el, opt([{ name: '合約負債', type: 'bar', values: cl, color: TEAL }, { name: '佔營收', values: pr, color: RED, axis: 'r', smooth: true, dots: true }], f1, { fmtR: pctF })); break;
      }
      default: b.innerHTML = '';
    }
  }

  // ═════ 條件符合紀錄 (參考站 2026-12-05): 用「我的條件」逐日重算這一檔 ═════
  function condRecord(h, b) {
    const code = st.code, i = IS.state.i, SC = IS.scrCheck;
    h.innerHTML = '<a class="sk-link" id="cr-go">我的條件</a>';
    h.querySelector('#cr-go').onclick = () => { IS.modal.close(); if (IS._scr) IS._scr.view = 'saved'; IS.go('screener'); };
    const help = helpBtn('<ul class="sk-ul"><li>用你在「指標篩選」存成「我的條件」的每一組，逐日重算這一檔；條件只存在這台電腦的瀏覽器。</li><li>技術面用最近 300 個交易日的股價計算；籌碼面用本站每天存下的資料。</li><li>基本面條件沒有過去每一天的財報，不列入計算；組名旁的 ⓘ 會寫略過幾項。</li><li>上面的組名可以點選要顯示哪幾組（預設前 3 組），摘要和表格只看顯示中的組；選擇記在這台電腦的瀏覽器。</li><li>金框＝目前所看日期，日期加粗＝那天至少有一組符合；點任一列可以切換日期。</li></ul>');
    const saved = (SC && U.ls(SC.KEY)) || [];
    if (!SC || !saved.length) { b.innerHTML = `<div class="sk-note" style="padding:6px 2px 10px;font-size:14px">還沒有存任何「我的條件」。</div>${help}`; bindHelp(b); return; }
    const showKey = 'is_cond_show';
    let show = (U.ls(showKey) || saved.slice(0, 3).map((s) => s.name)).filter((n) => saved.some((s) => s.name === n));
    if (!show.length) show = saved.slice(0, 3).map((s) => s.name);
    const N = Math.min(60, i + 1);
    const days = []; for (let j = i; j > i - N && j >= 0; j--) days.push(j);
    const vis = saved.filter((s) => show.includes(s.name));
    const res = vis.map((s) => days.map((j) => { try { return SC.match(s, code, j); } catch (e) { return false; } }));
    const nFund = (s) => s.common.concat(...s.groups.map((g) => g.conds)).filter((c) => c.kind === 'fund').length;
    const lastHit = (r) => { const k = r.indexOf(true); return k < 0 ? '—' : U.md(D.dates[days[k]]); };
    b.innerHTML = `<div class="cr-names">${saved.map((s) => `<button class="cr-n ${show.includes(s.name) ? 'on' : ''}" data-cn="${U.esc(s.name)}">${U.esc(s.name)}${nFund(s) ? ` <span title="略過 ${nFund(s)} 項基本面條件">ⓘ</span>` : ''}</button>`).join('')}</div>
      <div class="cr-sum">${vis.map((s, k) => `<div><div class="k">${U.esc(s.name)}</div><div class="v">${res[k].filter(Boolean).length}<small> / ${N} 天</small></div><div class="s">最近一次 ${lastHit(res[k])}${res[k][0] ? '　<b class="up">今天符合</b>' : ''}</div></div>`).join('')}</div>
      <div class="cr-tbw"><table class="cr-tb"><thead><tr><th>日期</th>${vis.map((s) => `<th>${U.esc(s.name)}</th>`).join('')}<th>收盤</th><th>漲跌</th></tr></thead><tbody>
        ${days.map((j, r) => { const any = res.some((x) => x[r]); const o = M.stock(code, j) || {}; return `<tr class="${j === i ? 'cur' : ''}" data-cj="${j}"><td class="${any ? 'b' : ''}">${U.ymdDash(D.dates[j])}</td>${res.map((x) => `<td class="c">${x[r] ? '<span class="cr-ok">✓</span>' : '<span class="muted">·</span>'}</td>`).join('')}<td>${o.c == null ? '—' : (+o.c).toLocaleString('en-US', { maximumFractionDigits: 2 })}</td><td class="${U.cls(o.r1)}">${U.pct(o.r1)}</td></tr>`; }).join('')}</tbody></table></div>${help}`;
    bindHelp(b);
    U.$$('[data-cn]', b).forEach((x) => (x.onclick = () => { const n = x.dataset.cn; const nx = show.includes(n) ? show.filter((y) => y !== n) : show.concat(n); if (!nx.length) return; U.ls(showKey, nx); rerender(); }));
    U.$$('[data-cj]', b).forEach((tr) => (tr.onclick = () => { IS.state.i = +tr.dataset.cj; IS.render(); rerender(); }));
  }

  function fundRevenue(h, b) {
    const R = D.rev, code = st.code;
    h.innerHTML = `<span style="opacity:.8">每月 10 日前公布</span><span class="sk-yq">${[['y', '年'], ['q', '季'], ['m', '月']].map(([v, l]) => `<button data-rm="${v}" class="${st.revMode === v ? 'on' : ''}">${l}</button>`).join('')}</span>`;
    U.$$('[data-rm]', h).forEach((x) => (x.onclick = () => { st.revMode = x.dataset.rm; rerender(); }));
    if (!R || !R.s[code]) { b.innerHTML = '<div class="empty">沒有這檔的月營收資料</div>'; return; }
    const vals = R.s[code], mi = {}; R.m.forEach((m, k) => (mi[m] = k));
    const v = (m) => (mi[m] != null ? vals[mi[m]] : null);
    const prevY = (m) => `${+m.slice(0, 4) - 1}${m.slice(4)}`;
    const prevM = (m) => { let y = +m.slice(0, 4), mo = +m.slice(5) - 1; if (!mo) { y--; mo = 12; } return `${y}-${String(mo).padStart(2, '0')}`; };
    let k = vals.length - 1; while (k >= 0 && vals[k] == null) k--;
    if (k < 0) { b.innerHTML = '<div class="empty">沒有月營收資料</div>'; return; }
    const lastM = R.m[k], cur = v(lastM);
    const yoy = v(prevY(lastM)) ? cur / v(prevY(lastM)) - 1 : null, mom = v(prevM(lastM)) ? cur / v(prevM(lastM)) - 1 : null;
    let L = [], bars = [], line = [];
    if (st.revMode === 'm') {
      const ms = R.m.slice(0, k + 1).slice(-24);
      L = ms.map((m) => m.slice(2).replace('-', '/')); bars = ms.map((m) => (v(m) != null ? v(m) / 1e5 : null)); line = ms.map((m) => (v(m) != null && v(prevY(m)) ? v(m) / v(prevY(m)) - 1 : null));
    } else {
      const agg = {};
      R.m.slice(0, k + 1).forEach((m) => { const key = st.revMode === 'q' ? `${m.slice(2, 4)}Q${Math.ceil(+m.slice(5) / 3)}` : m.slice(0, 4); const x = v(m); if (x == null) return; (agg[key] = agg[key] || { s: 0, n: 0 }).s += x; agg[key].n++; });
      const keys = Object.keys(agg).sort().slice(st.revMode === 'q' ? -12 : -8);
      L = keys; bars = keys.map((kk) => agg[kk].s / 1e5);
      line = keys.map((kk) => { const pk = st.revMode === 'q' ? `${String(+kk.slice(0, 2) - 1).padStart(2, '0')}${kk.slice(2)}` : String(+kk - 1); return agg[pk] && agg[pk].n === agg[kk].n ? agg[kk].s / agg[pk].s - 1 : null; });
    }
    const ms13 = R.m.slice(0, k + 1).slice(-13);
    const g13 = ms13.map((m) => { const x = v(m); const base = st.revTbl === 'yoy' ? v(prevY(m)) : v(prevM(m)); return x != null && base ? x / base - 1 : null; });
    b.innerHTML = `
      <div class="sk-sum">
        <div><div class="k">${lastM.replace('-', ' 年 ')} 月營收</div><div class="v">${U.fmt(cur / 1e5, 2)} 億</div><div class="s">單位：新台幣億元</div></div>
        <div><div class="k">年增率</div><div class="v ${U.cls(yoy)}">${U.pct(yoy)}</div><div class="s">與去年同月比</div></div>
        <div><div class="k">月增率</div><div class="v ${U.cls(mom)}">${U.pct(mom)}</div><div class="s">與上月比</div></div>
        <div><div class="k">公布時程</div><div class="v" style="font-size:15px;padding-top:6px">每月 10 日前公布上月營收</div></div></div>
      ${legend([{ c: TEAL, t: '營收（億，左軸）', sq: true }, { c: RED, t: '年增率（右軸）' }])}
      <div id="fc-rev"></div>
      <div style="margin-top:10px">${htable(ms13.map((m) => m.slice(2).replace('-', '/')), [
        { name: '營收（億）', vals: ms13.map((m) => (v(m) != null ? v(m) / 1e5 : null)), fmt: f2 },
        { name: st.revTbl === 'yoy' ? '年增率' : '月增率', vals: g13, fmt: (x) => U.pct(x), color: true }],
        { corner: `<button class="sk-mini" id="rv-tbl">${ico('trend', 11)} ${st.revTbl === 'yoy' ? '月增率' : '年增率'}</button>` })}</div>`;
    b.querySelector('#rv-tbl').onclick = () => { st.revTbl = st.revTbl === 'yoy' ? 'mom' : 'yoy'; rerender(); };
    C.combo(b.querySelector('#fc-rev'), { labels: L, height: 250, series: [
      { name: '營收（億）', type: 'bar', values: bars, color: TEAL }, { name: '年增率', values: line, color: RED, axis: 'r', smooth: true, dots: true }],
      fmtL: (x) => U.fmt(x, 0), fmtR: (x) => U.fmt(x * 100, 0) + '%', fmtTip: (s, x) => (s.axis === 'r' ? U.pct(x) : U.fmt(x, 2) + ' 億') });
  }

  document.addEventListener('wl-change', () => { const s = document.getElementById('sk-star'); if (s && st.code) s.classList.toggle('on', IS.WL.has(st.code)); });
})();
