/* 資訊整合系統 — 最新資訊 (政策專區 / 重大新聞)
 * 資料: data/info/latest.json (scripts/build_info_latest.py,白宮・IEA・BIS / Seeking Alpha・工商時報・科技新報)
 * 範圍: 頁首日期往前 5 個交易日;英文標題下方附中文翻譯。 */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D;
  IS.pages = IS.pages || {};
  const ls = (IS._lt = IS._lt || { tab: 'policy', src: 'all', cat: 'all', kind: 'all', main: 'all' });
  const CATS = ['重點說明', '聲明', '新聞稿', '研究', '分析', '央行演講'];
  const SRCS = ['白宮', 'IEA', 'BIS'];
  const tpe = (t) => new Date((t + 8 * 3600) * 1000);
  const hm = (t) => { const d = tpe(t); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  const dayStart = (ymd) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)) / 1000 - 8 * 3600;
  const BANK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#d9b36a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h18L12 4zM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/></svg>';
  const PAPER = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#d9b36a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="13" height="18" rx="1.5"/><path d="M17 8h3v11a2 2 0 0 1-2 2M7.5 8h6M7.5 12h6M7.5 16h4"/></svg>';

  IS.pages.latest = function (root) {
    root.innerHTML = '<div class="empty">最新資訊載入中…</div>';
    D.get('latest', 'latest.json').then(() => draw(root)).catch(() => { root.innerHTML = '<div class="empty">最新資訊尚未產生（data/info/latest.json）</div>'; });
  };

  function draw(root) {
    const L = D.latest || { policy: [], news: [] };
    const i = IS.state.i, last = i >= D.dates.length - 1;
    const d0 = D.dates[Math.max(0, i - 4)], d1 = D.dates[i];
    const from = dayStart(d0), to = last ? Infinity : dayStart(d1) + 86400;
    const inWin = (x) => x.t >= from && x.t < to;
    const range = `近 5 個交易日 ${U.md(d0)}～${U.md(d1)}`;
    const pill = (attr, v, label, n, on) => `<button class="pill lt-p ${on ? 'on' : ''}" data-${attr}="${v}">${label} ${n}</button>`;
    let head, filters, rows, cols;
    if (ls.tab === 'policy') {
      const all = L.policy.filter(inWin);
      const bySrc = ls.src === 'all' ? all : all.filter((x) => x.src === ls.src);
      rows = ls.cat === 'all' ? bySrc : bySrc.filter((x) => x.cat === ls.cat);
      head = `${BANK} 政策專區 <span class="lt-n">${rows.length}</span> 則 <span class="lt-r">${range}</span>`;
      filters = `<div class="lt-f">${pill('src', 'all', '全部來源', all.length, ls.src === 'all')}${SRCS.map((s) => pill('src', s, s, all.filter((x) => x.src === s).length, ls.src === s)).join('')}</div>
        <div class="lt-f">${pill('cat', 'all', '全部類別', bySrc.length, ls.cat === 'all').replace('lt-p', 'lt-p sub')}${CATS.map((c) => [c, bySrc.filter((x) => x.cat === c).length]).filter((x) => x[1]).map(([c, n]) => pill('cat', c, c, n, ls.cat === c).replace('lt-p', 'lt-p sub')).join('')}</div>`;
      cols = [
        { k: 't', label: '日期', cls: 'c lt-d', fmt: (r) => hm(r.t) },
        { k: 'cat', label: '類別', cls: 'l lt-c', fmt: (r) => `<span class="lt-tag">${U.esc(r.cat)}</span>`, dir0: 1 },
        { k: 'title', label: '標題', cls: 'l lt-t', fmt: titleCell, dir0: 1 },
        { k: 'src', label: '來源', cls: 'l lt-s', fmt: (r) => U.esc(r.src), dir0: 1 },
      ];
    } else {
      const all = L.news.filter(inWin);
      const byKind = ls.kind === 'all' ? all : all.filter((x) => x.kind === ls.kind);
      const mainsOf = (x) => [...new Set((x.codes || []).map((c) => D.mainOf(c)).filter(Boolean).map((m) => m.id))];
      rows = ls.main === 'all' ? byKind : byKind.filter((x) => mainsOf(x).includes(ls.main));
      head = `${PAPER} 重大新聞 <span class="lt-n">${rows.length}</span> 則 <span class="lt-r">${range}</span>`;
      const mains = (D.ind.mains || []).map((m) => [m, byKind.filter((x) => mainsOf(x).includes(m.id)).length]).filter((x) => x[1]);
      filters = `<div class="lt-f">${pill('kind', 'all', '全部', all.length, ls.kind === 'all')}${pill('kind', 'macro', '總經政策', all.filter((x) => x.kind === 'macro').length, ls.kind === 'macro')}${pill('kind', 'stock', '個股', all.filter((x) => x.kind === 'stock').length, ls.kind === 'stock')}</div>
        <div class="lt-f">${pill('main', 'all', '全部產業', '', ls.main === 'all').replace('lt-p', 'lt-p sub')}${mains.map(([m, n]) => pill('main', m.id, `${m.id} ${U.esc(m.name)}`, n, ls.main === m.id).replace('lt-p', 'lt-p sub')).join('')}</div>`;
      cols = [
        { k: 't', label: '日期', cls: 'c lt-d', fmt: (r) => hm(r.t) },
        { k: 'title', label: '標題', cls: 'l lt-t', fmt: titleCell, dir0: 1 },
        { k: 'codes', label: '相關股票', cls: 'l lt-k', sort: (r) => (r.codes && r.codes[0]) || null, dir0: 1,
          fmt: (r) => (r.codes || []).map((c) => `<a class="lt-stk" data-stop data-stock="${c}"><b>${U.esc(D.name(c))}</b> <span class="code">${c}</span></a>`).join('') },
        { k: 'ind', label: '產業', cls: 'l lt-i', sort: (r) => { const m = (r.codes || []).map((c) => D.mainOf(c)).find(Boolean); return m ? m.id : null; }, dir0: 1,
          fmt: (r) => [...new Map((r.codes || []).map((c) => D.mainOf(c)).filter(Boolean).map((m) => [m.id, m])).values()].map((m) => `<span class="lt-ind">${m.id} ${U.esc(m.name)}</span>`).join('') },
        { k: 'src', label: '來源', cls: 'l lt-s', fmt: (r) => U.esc(r.src), dir0: 1 },
      ];
    }
    root.innerHTML = `
      <div class="lt-tabs"><button class="pill ${ls.tab === 'policy' ? 'on' : ''}" data-tab="policy">政策專區</button><button class="pill ${ls.tab === 'news' ? 'on' : ''}" data-tab="news">重大新聞</button></div>
      <div class="card lt-card"><div class="card-head lt-h">${head}</div>
        <div class="lt-fs">${filters}</div><div class="lt-tb" id="lt-tb"></div>
        <div class="lt-note">來源：${ls.tab === 'policy' ? '白宮（whitehouse.gov）、國際能源總署 IEA、國際清算銀行 BIS' : 'Seeking Alpha、工商時報、科技新報'}。英文標題下方為機器翻譯，僅供參考；點標題開原文。${ls.tab === 'news' ? '相關股票＝標題提到的資訊整合系統分類公司。' : ''}</div></div>`;
    U.$$('[data-tab]', root).forEach((b) => (b.onclick = () => { ls.tab = b.dataset.tab; draw(root); }));
    U.$$('[data-src]', root).forEach((b) => (b.onclick = () => { ls.src = b.dataset.src; ls.cat = 'all'; draw(root); }));
    U.$$('[data-cat]', root).forEach((b) => (b.onclick = () => { ls.cat = b.dataset.cat; draw(root); }));
    U.$$('[data-kind]', root).forEach((b) => (b.onclick = () => { ls.kind = b.dataset.kind; ls.main = 'all'; draw(root); }));
    U.$$('[data-main]', root).forEach((b) => (b.onclick = () => { ls.main = b.dataset.main; draw(root); }));
    IS.table(root.querySelector('#lt-tb'), rows, cols, { sortKey: 't', sortDir: -1, sortIcons: true, maxH: '64vh', empty: '這段期間沒有資料',
      after: (el) => U.$$('[data-stock]', el).forEach((a) => (a.onclick = (e) => { e.stopPropagation(); IS.openStock(a.dataset.stock); })) });
  }

  function titleCell(r) {
    return `<a class="lt-a" href="${U.esc(r.url)}" target="_blank" rel="noopener">${U.esc(r.title)}</a>${r.zh ? `<div class="lt-zh">${U.esc(r.zh)}</div>` : ''}`;
  }
})();
