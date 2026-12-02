/* 資訊整合系統 — 自選清單 */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D, M = IS.M, WL = IS.WL;
  IS.pages = IS.pages || {};

  IS.pages.watchlist = function (root) {
    const d = WL.data();
    const cur = WL.active();
    const i = IS.state.i, date = IS.curDate();
    root.innerHTML = `
      <div class="card">
        <div class="card-head">${IS.ico('star',18,'gold-fill')} 自選清單 <span class="right">${IS.ico('calendar',15)} 資料日期　${U.ymdDash(date)}</span></div>
        <div class="wl-bar">
          ${d.lists.map((l) => `<button class="pill ${l.id === cur.id ? 'on' : ''}" data-list="${l.id}">${U.esc(l.name)} <span class="cnt">${l.codes.length} 檔</span></button>`).join('')}
          <span class="sep"></span>
          <button class="pill" id="wl-new" style="border:1.5px solid var(--navy2);color:var(--navy2)">＋ 新增清單</button>
          <div class="right">
            <button class="btn" id="wl-manage" style="background:#eef2f5">⋯　管理清單 ▾</button>
            <input class="wl-add" id="wl-add" placeholder="輸入代號或名稱，例如 2330">
            <button class="btn primary" id="wl-add-btn">＋　加入股票</button>
            <div class="menu" id="wl-menu" hidden>
              <div class="t">管理「${U.esc(cur.name)}」</div>
              <button data-m="rename">✎ 重新命名</button>
              <button data-m="up">↑ 往前移</button>
              <button data-m="del" class="danger">🗑 刪除清單</button>
            </div>
          </div>
        </div>
        <div id="wl-body"></div>
      </div>`;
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
    document.addEventListener('click', () => (menu.hidden = true), { once: true });
    menu.onclick = (e) => {
      const m = e.target.dataset.m; if (!m) return;
      const x = WL.data(); const l = x.lists.find((y) => y.id === cur.id);
      if (m === 'rename') { const n = prompt('新名稱', l.name); if (n) l.name = n; }
      if (m === 'up') { const k = x.lists.indexOf(l); if (k > 0) { x.lists.splice(k, 1); x.lists.splice(k - 1, 0, l); } }
      if (m === 'del') { if (x.lists.length <= 1) { U.toast('至少要保留一張清單'); return; } if (!confirm(`刪除「${l.name}」？`)) return; x.lists = x.lists.filter((y) => y !== l); x.active = x.lists[0].id; }
      WL.save(x); IS.render();
    };
    const add = () => {
      const q = root.querySelector('#wl-add').value.trim();
      if (!q) return;
      const code = IS.searchIndex(q, 1).stocks[0];
      if (!code) { U.toast('找不到 ' + q); return; }
      const x = WL.data(); const l = x.lists.find((y) => y.id === cur.id);
      if (!l.codes.includes(code)) l.codes.push(code);
      WL.save(x); IS.render();
    };
    root.querySelector('#wl-add-btn').onclick = add;
    root.querySelector('#wl-add').onkeydown = (e) => { if (e.key === 'Enter') add(); };

    const body = root.querySelector('#wl-body');
    if (!cur.codes.length) {
      body.innerHTML = `<div style="padding:18px 22px;color:var(--ink2)">「${U.esc(cur.name)}」還沒有股票。打開任一檔個股，按名稱旁邊的 ☆ 就會加進這張表單；也可以在右上角直接輸入代號或名稱。</div>`;
      return;
    }
    const rows = cur.codes.map((code) => {
      const o = M.stock(code, i) || {};
      const sub = D.subOf(code);
      const mr = M.mratio(code, date);
      return { code, name: D.name(code), sub: sub ? sub.name : '—', c: o.c, r1: o.r1, r5: o.r5, r20: o.r20, i1: o.i1, i5: o.i5, streak: o.streak, tag: o.flowTag, mr: mr ? mr.ratio : null };
    });
    IS.table(body, rows, [
      { k: 'name', label: '股票', cls: 'l', fmt: (r) => `<b>${U.esc(r.name)}</b> <span class="muted">${r.code}</span> ${M.tagsHtml(r.code, date)}`, sort: (r) => r.code, dir0: 1 },
      { k: 'sub', label: '子產業', cls: 'l', fmt: (r) => `<span class="muted">${U.esc(r.sub)}</span>`, dir0: 1 },
      { k: 'c', label: '收盤', fmt: (r) => U.fmt(r.c, 2) },
      { k: 'r1', label: '今日漲跌', fmt: (r) => `<span class="${U.cls(r.r1)}">${U.pct(r.r1)}</span>` },
      { k: 'r5', label: '近 5 日', fmt: (r) => `<span class="${U.cls(r.r5)}">${U.pct(r.r5)}</span>` },
      { k: 'r20', label: '近 20 日漲跌', fmt: (r) => `<span class="${U.cls(r.r20)}">${U.pct(r.r20)}</span>` },
      { k: 'i1', label: '法人當日(億)', fmt: (r) => `<span class="${U.cls(r.i1)}">${U.sgn(r.i1)}</span>` },
      { k: 'i5', label: '法人 5 日(億)', fmt: (r) => `<span class="${U.cls(r.i5)}">${U.sgn(r.i5)}</span>` },
      { k: 'streak', label: '連買賣', fmt: (r) => `<span class="${U.cls(r.streak)}">${r.streak ? U.sgn(r.streak, 0) : '—'}</span>` },
      { k: 'tag', label: '力道', cls: 'c', fmt: (r) => (r.tag && r.tag.dir ? `<span class="tag ${r.tag.dir > 0 ? 'red' : 'green'}">${r.tag.label}</span>` : '<span class="muted">' + (r.tag ? r.tag.label : '—') + '</span>'), sort: (r) => (r.tag ? r.tag.dir : null) },
      { k: 'mr', label: '融資維持率', fmt: (r) => (r.mr ? U.fmt(r.mr, 0) + '%' : '—') },
      { k: 'x', label: '移除', cls: 'c', nosort: true, fmt: (r) => `<button class="btn sm ghost" data-stop data-rm="${r.code}">✕</button>` },
    ], { sortKey: 'r1', onRow: (r) => IS.openStock(r.code), maxH: 'none',
      after: (el) => U.$$('[data-rm]', el).forEach((b) => (b.onclick = () => { const x = WL.data(); const l = x.lists.find((y) => y.id === cur.id); l.codes = l.codes.filter((c) => c !== b.dataset.rm); WL.save(x); IS.render(); })) });
  };
})();
