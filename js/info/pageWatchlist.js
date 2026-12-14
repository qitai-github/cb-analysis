/* 資訊整合系統 — 自選清單 (版型對齊參考站)
 * 三段表頭: 股價 | 漲跌幅 (當日/5/10/20 日切換: 個股・子產業・大盤) | 觀測項目 (可自選,預設 法人買賣超天數 + 400/1000 張大戶週增減)
 * 每一格都能點: 漲跌幅 → 子產業走勢比較;觀測項目 → 個股頁對應區塊;子產業 → 產業觀測展開該組;★ → 從這張清單移除。 */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D, M = IS.M, WL = IS.WL;
  IS.pages = IS.pages || {};
  const OBS_KEY = 'is_wl_obs', PER_KEY = 'is_wl_per';
  const DEF = ['streak', 'd400', 'd1000'];
  // [群組, 圖示, 樣式, 項目[[key, 名稱, 個股頁去處]]]
  const OBS = [
    ['營收', 'growthF', '', [['ryoy', '月營收年增率', 'rev'], ['rmom', '月營收月增率', 'rev']]],
    ['法人買賣', 'usersF', 'brown', [['streak', '法人買賣超天數', 'inst'], ['i1', '法人買賣超（近 1 日）', 'inst'], ['i5', '法人買賣超（近 5 日）', 'inst'], ['i20', '法人買賣超（近 20 日）', 'inst'],
      ['f5', '外資近 5 日買賣超', 'inst'], ['t5', '投信近 5 日買賣超', 'inst'], ['d5', '自營商近 5 日買賣超', 'inst']]],
    ['大戶持股（集保）', 'usersF', 'brown', [['d400', '400 張大戶週增減', 'holder'], ['d1000', '1000 張大戶週增減', 'holder'], ['s400', '400 張大戶趨勢', 'holder'], ['s1000', '1000 張大戶趨勢', 'holder'],
      ['p400', '400 張大戶持股比例', 'holder'], ['p1000', '1000 張大戶持股比例', 'holder']]],
    ['融資融券', 'usersF', 'brown', [['mbal', '融資餘額', 'margin'], ['m5l', '融資 5 日增減', 'margin'], ['sbal', '融券餘額', 'margin'], ['sr', '券資比', 'margin']]],
  ];
  const ITEM = {}; OBS.forEach((g) => g[3].forEach(([k, l, to]) => (ITEM[k] = { l, to })));
  const PERS = [[1, '當日'], [5, '5 日'], [10, '10 日'], [20, '20 日']];
  const ws = (IS._wl = IS._wl || { sort: { k: 'sub', dir: 1, user: false }, pick: false, sugg: -1 });
  const SI = '<svg class="si" width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13V3M2.5 5.5 5 3l2.5 2.5M11 3v10M8.5 10.5 11 13l2.5-2.5"/></svg>';
  const STAR = '<svg width="14" height="14" viewBox="0 0 24 24"><path d="m12 2.6 2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.4l-5.9 3.3 1.3-6.6L2.5 9.5l6.6-.8z" fill="#c9973a"/></svg>';

  /** 截至 date 已公布的最新月營收 (date 當月以前的最後一個月) 與年增率、月增率 */
  function revOf(code, date) {
    const R = D.rev; if (!R || !R.s[code]) return {};
    const vals = R.s[code], ym = `${date.slice(0, 4)}-${date.slice(4, 6)}`;
    let k = vals.length - 1; while (k >= 0 && (vals[k] == null || R.m[k] >= ym)) k--;
    if (k < 0) return {};
    const m = R.m[k], at = (mm) => { const j = R.m.indexOf(mm); return j >= 0 ? vals[j] : null; };
    const py = `${+m.slice(0, 4) - 1}${m.slice(4)}`;
    let y = +m.slice(0, 4), mo = +m.slice(5) - 1; if (!mo) { y--; mo = 12; }
    const pm = `${y}-${String(mo).padStart(2, '0')}`;
    // 參考站: 成長率先四捨五入到 0.1% 再顯示兩位小數 (例 +127.00%)
    const r1 = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
    return { m, ryoy: at(py) ? r1(vals[k] / at(py) - 1) : null, rmom: at(pm) ? r1(vals[k] / at(pm) - 1) : null };
  }

  function rowOf(code, i, date, per, subR) {
    const o = M.stock(code, i) || {}, s = D.S[code], sub = D.subOf(code), h = M.holder(code, date) || {};
    const mok = D.marginOk[i];
    const mbal = mok ? s.mbal[i] : null, sbal = mok ? s.sbal[i] : null;
    const rv = revOf(code, date);
    return {
      code, name: D.name(code), si: sub ? sub.i : null, sub: sub ? sub.name : '—', c: o.c,
      rs: M.ret(code, i, per), rsub: sub && subR[sub.i] ? subR[sub.i]['r' + per] : null, rm: M.mktRet(i, per),
      ryoy: rv.ryoy, rmom: rv.rmom,
      streak: o.streak, i1: o.i1, i5: o.i5, i20: o.i20, f5: o.f5, t5: o.t5, d5: o.d5,
      d400: h.d400, d1000: h.d1000, s400: h.s400, s1000: h.s1000, p400: h.p400, p1000: h.p1000,
      mbal, m5l: mok && i >= 5 && s.mbal[i] != null && s.mbal[i - 5] != null ? s.mbal[i] - s.mbal[i - 5] : null,
      sbal, sr: mbal ? (sbal || 0) / mbal : null,
    };
  }

  const span = (cls, txt) => `<span class="${cls}">${txt}</span>`;
  function fmtObs(k, v) {
    if (v == null || (typeof v === 'number' && !isFinite(v))) return '<span class="muted">—</span>';
    switch (k) {
      case 'ryoy': case 'rmom': return span(U.cls(v), U.pct(v));
      case 'streak': return v ? span(`wl-st ${v > 0 ? 'up' : 'down'}`, v > 0 ? `連買 ${v} 天` : `連賣 ${-v} 天`) : '<span class="muted">—</span>';
      case 'i1': case 'i5': case 'i20': case 'f5': case 't5': case 'd5': return span(U.cls(v), U.sgn(v, 2));
      case 'd400': case 'd1000': return span(U.cls(v), U.sgn(v, 2));
      // 參考站: 連續 3 週以上才顯示 (例「連續 9 週減持」),不足顯示「—」
      case 's400': case 's1000': return Math.abs(v) >= 3 ? span(`wl-st ${v > 0 ? 'up' : 'down'}`, `連續 ${Math.abs(v)} 週${v > 0 ? '增持' : '減持'}`) : '<span class="muted">—</span>';
      case 'p400': case 'p1000': return U.fmt(v, 2) + '%';
      case 'mbal': case 'sbal': return U.int(v);
      // 融資增加＝綠、減少＝紅 (參考站)
      case 'm5l': return span(v > 0 ? 'down' : v < 0 ? 'up' : '', (v > 0 ? '+' : v < 0 ? '-' : '') + U.int(Math.abs(v)));
      case 'sr': return U.fmt(v * 100, 2) + '%';
      default: return U.esc(v);
    }
  }
  const price = (c) => (c == null ? '—' : (+c).toLocaleString('en-US', { maximumFractionDigits: 2 }));

  IS.pages.watchlist = function (root) {
    const d = WL.data();
    const cur = WL.active();
    const i = IS.state.i, date = IS.curDate();
    root.innerHTML = `
      <div class="wl-saved">已儲存在這台瀏覽器</div>
      <div class="card wl-card">
        <div class="card-head">${IS.ico('star', 18, 'gold-fill')} 自選清單 <span class="right">${IS.ico('calendar', 15)} 資料日期　${U.ymdDash(date)}</span></div>
        <div class="wl-bar">
          ${d.lists.map((l) => `<button class="pill ${l.id === cur.id ? 'on' : ''}" data-list="${l.id}">${U.esc(l.name)} <span class="cnt">${l.codes.length} 檔</span></button>`).join('')}
          <span class="sep"></span>
          <button class="pill wl-new" id="wl-new">＋ 新增清單</button>
          <div class="right">
            <button class="btn wl-mng" id="wl-manage">⋯　管理清單 <span class="car">▾</span></button>
            <div class="wl-addw"><input class="wl-add" id="wl-add" placeholder="輸入代號或名稱，例如 2330" autocomplete="off"><div class="wl-sugg" id="wl-sugg" hidden></div></div>
            <button class="btn primary" id="wl-add-btn">＋　加入股票</button>
            <div class="menu wl-menu" id="wl-menu" hidden>
              <div class="t">管理「${U.esc(cur.name)}」</div>
              <button data-m="rename"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z"/></svg> 重新命名</button>
              <button data-m="del" class="danger"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg> 刪除清單</button>
            </div>
          </div>
        </div>
        <div id="wl-body"></div>
        <div class="wl-note">表單存在這台電腦的瀏覽器；換電腦、手機要重新加入。</div>
      </div>`;

    // ── 清單切換 / 新增 / 管理 ──
    U.$$('[data-list]', root).forEach((b) => (b.onclick = () => { const x = WL.data(); x.active = b.dataset.list; WL.save(x); IS.render(); }));
    root.querySelector('#wl-new').onclick = () => {
      const x = WL.data();
      const name = prompt('清單名稱', `清單 ${x.lists.length + 1}`);
      if (!name) return;
      const id = 'l' + Date.now();
      x.lists.push({ id, name, codes: [] }); x.active = id; WL.save(x); IS.render();
    };
    const menu = root.querySelector('#wl-menu');
    root.querySelector('#wl-manage').onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; };
    menu.onclick = (e) => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      const m = b.dataset.m;
      const x = WL.data(); const l = x.lists.find((y) => y.id === cur.id);
      if (m === 'rename') { const n = prompt('新名稱', l.name); if (n) l.name = n; }
      if (m === 'del') { if (x.lists.length <= 1) { U.toast('至少要保留一張清單'); return; } if (!confirm(`刪除「${l.name}」？`)) return; x.lists = x.lists.filter((y) => y !== l); x.active = x.lists[0].id; }
      WL.save(x); IS.render();
    };

    // ── 加入股票 (輸入時跳建議) ──
    const inp = root.querySelector('#wl-add'), sg = root.querySelector('#wl-sugg');
    const addCode = (code) => {
      if (!code) return;
      const x = WL.data(); const l = x.lists.find((y) => y.id === cur.id);
      if (l.codes.includes(code)) { U.toast(`「${l.name}」已經有 ${code} ${D.name(code)}`); return; }
      l.codes.push(code); WL.save(x); U.toast(`已加入「${l.name}」：${code} ${D.name(code)}`); IS.render();
    };
    const hits = () => IS.searchIndex(inp.value, 8).stocks;
    inp.oninput = () => {
      const r = hits();
      sg.hidden = !r.length || !inp.value.trim();
      sg.innerHTML = r.map((c) => `<div data-c="${c}"><b>${U.esc(D.name(c))}</b> <span class="muted">${c}</span></div>`).join('');
    };
    sg.onmousedown = (e) => { const t = e.target.closest('[data-c]'); if (t) { e.preventDefault(); addCode(t.dataset.c); } };
    inp.onblur = () => setTimeout(() => (sg.hidden = true), 120);
    inp.onkeydown = (e) => { if (e.key === 'Enter') { const r = hits(); if (r[0]) addCode(r[0]); else if (inp.value.trim()) U.toast('找不到 ' + inp.value.trim()); } };
    root.querySelector('#wl-add-btn').onclick = () => { const r = hits(); if (r[0]) addCode(r[0]); else if (inp.value.trim()) U.toast('找不到 ' + inp.value.trim()); else inp.focus(); };

    const close = () => { menu.hidden = true; if (ws.pick) { ws.pick = false; drawBody(); } };
    document.addEventListener('click', close, { once: true });

    const body = root.querySelector('#wl-body');
    if (!cur.codes.length) {
      body.innerHTML = `<div class="wl-empty">「${U.esc(cur.name)}」還沒有股票。在右上角輸入代號或名稱加入；或在產業觀測、個股頁按 ☆ 選擇要加入的清單。</div>`;
      return;
    }
    // 月營收、大戶、融資成本要另外載入;載好再畫一次
    const need = [];
    if (!D.rev) need.push(D.get('rev', 'revenue.json'));
    if (!D.holders) need.push(D.get('holders', 'holders.json'));
    drawBody();
    if (need.length) Promise.all(need).then(() => { if (document.getElementById('wl-body') === body) drawBody(); });

    function drawBody() {
      const per = +(U.ls(PER_KEY) || 20);
      const obs = (U.ls(OBS_KEY) || DEF).filter((k) => ITEM[k]);
      const subR = {}; M.subs(i).forEach((s) => (subR[s.i] = s));
      const rows = cur.codes.filter((c) => D.S[c]).map((c) => rowOf(c, i, date, per, subR));
      const order = {}; cur.codes.forEach((c, k) => (order[c] = k));
      const { k: sk, dir } = ws.sort;
      rows.sort((a, b) => {
        if (sk === 'order') return order[a.code] - order[b.code];
        if (sk === 'sub') { const x = (a.si == null ? 1e9 : a.si) - (b.si == null ? 1e9 : b.si); return x ? dir * x : order[a.code] - order[b.code]; }
        const va = a[sk], vb = b[sk];
        if (va == null && vb == null) return order[a.code] - order[b.code];
        if (va == null) return 1; if (vb == null) return -1;
        return dir * (va - vb) || order[a.code] - order[b.code];
      });
      const mark = (k) => (sk === k ? `<span class="ar">${dir > 0 ? '▲' : '▼'}</span>` : SI);
      const th = (k, label, cls = '') => `<th class="${cls}" data-sort="${k}">${label}${mark(k)}</th>`;
      const GI = IS.GI || (() => '');
      const picker = `<div class="cp2 wl-pick"><button class="wl-pickbtn" id="wl-pick">＋ 觀測項目</button>
        <div class="cp2-menu" id="wl-pickm" ${ws.pick ? '' : 'hidden'}><div class="cp2-grid">${OBS.map(([g, ic, cls, items]) => `<div class="cp2-g"><div class="cp2-h ${cls}">${GI(ic)}${g}</div>${items.map(([k, l]) => `<label class="${cls}"><input type="checkbox" value="${k}" ${obs.includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</div>`).join('')}</div>
        <div class="cp2-foot"><button data-def>恢復預設</button></div></div></div>`;
      const lbody = rows.map((r) => `<tr draggable="true" data-drag="${r.code}">
          <td class="l nm"><span class="wl-grip" title="按住拖拉調整順序">⋮⋮</span><span class="wl-star" data-rm="${r.code}" title="從「${U.esc(cur.name)}」移除">${STAR}</span><a class="wl-name" data-stock="${r.code}">${U.esc(r.name)}</a> <span class="code">${r.code}</span></td>
          <td class="l"><a class="wl-sub" data-sub="${r.si == null ? '' : r.si}">${U.esc(r.sub)}</a></td>
          <td class="bar">${price(r.c)}</td>
          ${['rs', 'rsub', 'rm'].map((k) => `<td class="pc" data-cmp="${r.code}"><span class="${U.cls(r[k])}">${U.pct(r[k])}</span></td>`).join('')}</tr>`).join('');
      const rbody = rows.map((r) => `<tr>${obs.map((k) => `<td data-go="${ITEM[k].to}" data-code="${r.code}">${fmtObs(k, r[k])}</td>`).join('')}${obs.length ? '' : '<td></td>'}</tr>`).join('');
      body.innerHTML = `<div class="wl-tb">
        <div class="wl-l"><table class="wl-t">
          <thead><tr class="g"><th colspan="2"></th><th class="bar c gt">股價</th><th colspan="3" class="l gt pcg">漲跌幅 (%)
            <span class="wl-seg">${PERS.map(([n, l]) => `<button data-per="${n}" class="${per === n ? 'on' : ''}">${l}</button>`).join('')}</span></th></tr>
          <tr><th class="l" data-sort="order" title="依自己拖拉的順序">股票${sk === 'order' ? '<span class="ar">≡</span>' : ''}</th>${th('sub', '子產業', 'l')}${th('c', '收盤', 'bar')}${th('rs', `${IS.ico('bars', 11)} 個股`)}${th('rsub', `${IS.ico('layers', 11)} 子產業`)}${th('rm', `${IS.ico('trend', 11)} 大盤`)}</tr></thead>
          <tbody>${lbody}</tbody></table></div>
        <div class="wl-r"><table class="wl-t">
          <thead><tr class="g"><th colspan="${Math.max(1, obs.length)}" class="l gt">觀測項目 ${picker}</th></tr>
          <tr>${obs.map((k) => th(k, ITEM[k].l)).join('') || '<th></th>'}</tr></thead>
          <tbody>${rbody}</tbody></table></div></div>`;

      // 排序 (股票欄不排序,同參考站)
      // 拖拉調整順序 (參考站 2026-12-01): 放下後改成「依自己的順序」顯示,右邊觀測項目表跟著同一列
      let dragCode = null;
      U.$$('[data-drag]', body).forEach((tr) => {
        tr.ondragstart = (e) => { dragCode = tr.dataset.drag; tr.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; };
        tr.ondragend = () => { tr.classList.remove('dragging'); U.$$('.drop-over', body).forEach((x) => x.classList.remove('drop-over')); };
        tr.ondragover = (e) => { if (!dragCode) return; e.preventDefault(); U.$$('.drop-over', body).forEach((x) => x.classList.remove('drop-over')); tr.classList.add('drop-over'); };
        tr.ondrop = (e) => {
          e.preventDefault(); const to = tr.dataset.drag; if (!dragCode || dragCode === to) return;
          const x = WL.data(); const l = x.lists.find((y) => y.id === cur.id);
          const seq = rows.map((r) => r.code); seq.splice(seq.indexOf(dragCode), 1); seq.splice(seq.indexOf(to), 0, dragCode);
          l.codes = seq.concat(l.codes.filter((c) => !seq.includes(c))); WL.save(x);
          ws.sort = { k: 'order', dir: 1 }; IS.render();
        };
      });
      U.$$('[data-sort]', body).forEach((t) => (t.onclick = () => {
        const k = t.dataset.sort;
        if (ws.sort.k === k) ws.sort.dir = -ws.sort.dir; else ws.sort = { k, dir: k === 'sub' ? 1 : -1 };
        drawBody();
      }));
      U.$$('[data-per]', body).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); U.ls(PER_KEY, +b.dataset.per); drawBody(); }));
      // 觀測項目選單
      const pm = body.querySelector('#wl-pickm'), pbtn = body.querySelector('#wl-pick');
      // 觀測項目欄在可橫向捲動的區塊裡,選單改用 fixed 定位才不會被裁掉
      const place = () => { const r = pbtn.getBoundingClientRect(); pm.style.top = r.bottom + 8 + 'px'; pm.style.left = Math.max(8, Math.min(window.innerWidth - 360, r.left - 120)) + 'px'; };
      if (ws.pick) place();
      pbtn.onclick = (e) => { e.stopPropagation(); ws.pick = !ws.pick; pm.hidden = !ws.pick; if (ws.pick) { place(); document.addEventListener('click', close, { once: true }); } };
      ws.place = () => { if (ws.pick && document.body.contains(pm)) place(); };
      if (!ws.scrollBound) { ws.scrollBound = true; window.addEventListener('scroll', () => ws.place && ws.place(), { passive: true }); }
      pm.onclick = (e) => e.stopPropagation();
      U.$$('input', pm).forEach((x) => (x.onchange = () => {
        // 參考站: 新勾的項目接在最後面 (依勾選先後),取消就拿掉
        const next = obs.filter((k) => k !== x.value);
        if (x.checked) next.push(x.value);
        U.ls(OBS_KEY, next); drawBody();
      }));
      pm.querySelector('[data-def]').onclick = () => { U.ls(OBS_KEY, DEF); drawBody(); };
      // 點格子
      U.$$('[data-rm]', body).forEach((b) => (b.onclick = () => {
        const x = WL.data(); const l = x.lists.find((y) => y.id === cur.id);
        l.codes = l.codes.filter((c) => c !== b.dataset.rm); WL.save(x);
        U.toast(`已從「${l.name}」移除 ${b.dataset.rm} ${D.name(b.dataset.rm)}`); IS.render();
      }));
      U.$$('[data-stock]', body).forEach((a) => (a.onclick = () => IS.openStock(a.dataset.stock, { tab: 'money', sec: 'kline' })));
      U.$$('[data-sub]', body).forEach((a) => (a.onclick = () => { if (a.dataset.sub !== '') IS.go('industry', { sub: +a.dataset.sub, focus: true }); }));
      U.$$('[data-cmp]', body).forEach((t) => (t.onclick = () => IS.openGroupCompare(t.dataset.cmp, { span: per === 1 ? 5 : per, idx: 'taiex', title: 'sub' })));
      U.$$('[data-go]', body).forEach((t) => (t.onclick = () => {
        const to = t.dataset.go, code = t.dataset.code;
        IS.openStock(code, to === 'rev' ? { tab: 'basic', grp: 'profit', sec: 'rev' } : { tab: 'money', sec: to });
      }));
    }
  };
})();
