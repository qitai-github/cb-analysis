/* 資訊整合系統 — 進入點: 路由 / 日期切換 / 搜尋 / 更新日誌 */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D;
  const PAGES = ['watchlist', 'screener', 'market', 'industry', 'flow', 'stocks', 'latest'];
  const CHANGELOG = [
    ['2026-12-14', '產業觀測改版：相對強弱、資金流向一鍵切換；資金流向看子產業法人買賣超與連買連賣天數，展開看企業法人動向（買賣比例、股份買賣超比、大戶持股與近 4 週趨勢）；比較圖改新版並可「產生影片」（滾動區間／從起點累積），點右邊名稱可關掉那條線。'],
    ['2026-12-14', '產業觀測：領先期數一樣時依各期贏大盤的幅度排序；子產業只有一家時公司只跟大盤比；在這頁搜尋股票會展開所屬子產業並標出那一家；排序、篩選、換主產業後回到表格最上面。'],
    ['2026-12-14', '個股頁：法人買賣拆成外資、投信並可切換億元／張數；新增「條件符合紀錄」（用我的條件逐日重算）。量價圖價量分隔線可拖拉、置中按鈕、全螢幕隨視窗調整。'],
    ['2026-12-14', '每頁日期列右邊顯示「資料更新」時間；自選清單可拖拉調整股票順序；指標篩選的我的條件可收合。'],
    ['2026-12-03', '新增「最新資訊」：政策專區（白宮、IEA、BIS，附中文翻譯）、重大新聞（Seeking Alpha、工商時報、科技新報，標出相關股票與產業）。'],
    ['2026-12-03', '自選清單改版：漲跌幅可切當日／5／10／20 日並點開走勢比較；觀測項目可自選（營收、法人、大戶、融資券）；每格可點到個股對應區塊；☆ 可選擇加入哪張清單。'],
    ['2026-12-02', '資訊整合系統上線（本地版）：自選清單、指標篩選、大盤觀測、產業觀測、產業動態、個股動態、個股頁。'],
    ['2026-12-02', '資料：全市場價量/法人/融資月分片（2025 起）、集保大戶、MOPS 財報彙總、月營收、重訊、法說會、美股寬度。'],
  ];

  IS.go = function (page, args) {
    if (!PAGES.includes(page)) page = 'watchlist';
    IS.state.page = page;
    const h = '#' + page;
    if (location.hash !== h) history.pushState(null, '', h);
    IS.render(args);
  };

  IS.render = function (args) {
    const page = IS.state.page;
    U.$$('#is-nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === page));
    // 手機版功能列可左右滑: 把目前這頁捲進畫面
    const nav = document.getElementById('is-nav'), on = nav && nav.querySelector('a.active');
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, on.offsetLeft - nav.offsetLeft - 24);
    document.getElementById('is-topbar-right').innerHTML = '';
    const root = document.getElementById('is-page');
    const y = window.scrollY;
    try { IS.pages[page](root, args); } catch (e) { console.error(e); root.innerHTML = `<div class="empty">頁面發生錯誤：${U.esc(e.message)}</div>`; }
    if (!args) window.scrollTo(0, y);
    renderDate();
    // 參考站: 大盤觀測、產業動態 的日期列不放全站搜尋 (頁面有自己的搜尋)
    const sw = document.getElementById('is-search-wrap'); if (sw) sw.style.visibility = page === 'market' || page === 'flow' ? 'hidden' : '';
  };

  function renderDate() {
    const i = IS.state.i, d = D.dates[i];
    document.getElementById('is-date').textContent = U.ymd(d);
    document.getElementById('is-weekday').textContent = U.weekday(d);
    document.getElementById('is-date-prev').disabled = i <= 0 && D.loadedMonths() >= D.idx.months.length;
    document.getElementById('is-date-next').disabled = i >= D.dates.length - 1;
    const n = document.getElementById('is-notice');
    const msgs = [];
    if (!D.instOk[i]) msgs.push('三大法人資料尚未公布（約 16:30 後），法人欄顯示「—」');
    if (!D.marginOk[i]) msgs.push('融資資料尚未公布（約 21:00 後），融資欄全部顯示「—」');
    n.hidden = !msgs.length; n.textContent = msgs.join('　｜　');
  }

  async function shiftDate(k) {
    let i = IS.state.i + k;
    if (i < 25) { const d = D.dates[IS.state.i]; await D.ensureMonths(D.loadedMonths() + 1); i = D.dateIdx[d] + k; }
    IS.state.i = Math.max(0, Math.min(D.dates.length - 1, i));
    IS.render();
  }

  function bindSearch() {
    const inp = document.getElementById('is-search'), pop = document.getElementById('is-search-pop');
    let sel = -1, items = [];
    const draw = () => {
      const r = IS.searchIndex(inp.value, 10);
      items = r.subs.map((s) => ({ t: 'sub', s })).concat(r.stocks.map((c) => ({ t: 'stock', c })));
      if (!items.length) { pop.classList.remove('show'); return; }
      pop.innerHTML = (r.subs.length ? '<div class="grp">族群</div>' : '') + items.map((x, k) => (x.t === 'sub'
        ? `<div class="it ${k === sel ? 'sel' : ''}" data-k="${k}"><span>${U.esc(x.s.name)}</span><span class="muted">${x.s.codes.length} 檔</span></div>`
        : `${k === r.subs.length ? '<div class="grp">個股</div>' : ''}<div class="it ${k === sel ? 'sel' : ''}" data-k="${k}"><span>${x.c} ${U.esc(D.name(x.c))}</span><span class="muted">${U.esc((D.subOf(x.c) || {}).name || D.marketLabel(x.c))}</span></div>`)).join('');
      pop.classList.add('show');
      U.$$('.it', pop).forEach((el) => (el.onmousedown = (e) => { e.preventDefault(); pick(items[+el.dataset.k]); }));
    };
    const pick = (x) => {
      if (!x) return;
      pop.classList.remove('show'); inp.value = ''; inp.blur();
      // 產業觀測頁搜尋股票: 直接展開所屬子產業並標出那一家 (參考站 2026-12-09);其他頁開個股頁
      const sub = x.t === 'stock' ? D.subOf(x.c) : null;
      if (x.t === 'stock' && IS.state.page === 'industry' && sub) IS.go('industry', { sub: sub.i, focus: true, mark: x.c });
      else if (x.t === 'stock') IS.openStock(x.c);
      else IS.go('industry', { main: x.s.main, sub: x.s.i, focus: true });
    };
    inp.addEventListener('input', () => { sel = -1; draw(); });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      else if (e.key === 'Enter') pick(items[sel >= 0 ? sel : 0]);
      else if (e.key === 'Escape') pop.classList.remove('show');
    });
    inp.addEventListener('blur', () => setTimeout(() => pop.classList.remove('show'), 150));
  }

  async function boot() {
    const brand = document.getElementById('is-brand');
    brand.onclick = (e) => { e.stopPropagation(); brand.classList.toggle('open'); };
    document.addEventListener('click', () => brand.classList.remove('open'));
    U.$$('#is-nav a').forEach((a) => (a.onclick = () => IS.go(a.dataset.page)));
    document.getElementById('is-date-prev').onclick = () => shiftDate(-1);
    document.getElementById('is-date-next').onclick = () => shiftDate(1);
    document.getElementById('is-date').onclick = () => {
      const v = prompt('跳到日期（YYYYMMDD）', D.dates[IS.state.i]);
      if (!v) return;
      let k = D.dates.findIndex((d) => d >= v.replace(/\D/g, ''));
      if (k < 0) k = D.dates.length - 1;
      IS.state.i = k; IS.render();
    };
    document.getElementById('is-changelog-btn').onclick = () => IS.modal.open(`<div class="md-head"><h2>更新日誌</h2><button class="x" onclick="IS.modal.close(2)">✕</button></div>
      <div class="md-body" style="padding-top:14px"><div class="md-panel"><ul class="changelog">${CHANGELOG.map(([d, t]) => `<li><b>${d}</b>　${U.esc(t)}</li>`).join('')}</ul></div></div>`, 2);
    U.$$('.is-modal-mask').forEach((m, k) => m.addEventListener('mousedown', (e) => { if (e.target === m) IS.modal.close(k + 1); }));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!document.getElementById('is-modal2-mask').hidden) IS.modal.close(2); else IS.modal.close(1); } });
    bindSearch();
    try {
      await D.init();
    } catch (e) {
      document.getElementById('is-page').innerHTML = `<div class="empty">資料載入失敗：${U.esc(e.message)}<br>請先執行 scripts/build_info_*.py 產生 data/info/</div>`;
      return;
    }
    IS.state.i = D.dates.length - 1;
    const gen = D.market && D.market._meta ? D.market._meta.generatedAt : '';
    document.getElementById('is-updated').textContent = `最後更新 ${gen ? gen.slice(0, 16).replace('T', ' ') : U.ymdDash(D.idx.lastDate)}`;
    // 參考站 2026-12-14: 每一頁日期列右邊顯示「資料更新」時間 (網站資料最後一次更新)
    const du = document.getElementById('is-dataupd');
    if (du) du.textContent = gen ? `資料更新：${+gen.slice(5, 7)}/${+gen.slice(8, 10)} ${gen.slice(11, 16)}` : '';
    IS.go((location.hash || '#watchlist').slice(1));
    window.addEventListener('hashchange', () => { const pg = location.hash.slice(1); if (pg !== IS.state.page) IS.go(pg); });
  }
  boot();
})();
