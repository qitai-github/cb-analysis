/* 資訊整合系統 — 產業動態 / 個股動態 (同一套版面) */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D, M = IS.M;
  IS.pages = IS.pages || {};
  const IND = [
    { k: 'r1', l: '今日漲跌', unit: '%', pos: '漲幅', neg: '跌幅' },
    { k: 'r5', l: '5 日漲幅', unit: '%', pos: '漲幅・近 5 日', neg: '跌幅・近 5 日' },
    { k: 'r10', l: '10 日漲幅', unit: '%', pos: '漲幅・近 10 日', neg: '跌幅・近 10 日' },
    { k: 'i1', l: '法人買賣超・近 1 日', unit: '億', pos: '法人買超・近 1 日', neg: '法人賣超・近 1 日' },
    { k: 'i5', l: '法人買賣超・近 5 日', unit: '億', pos: '法人買超・近 5 日', neg: '法人賣超・近 5 日' },
    { k: 'i10', l: '法人買賣超・近 10 日', unit: '億', pos: '法人買超・近 10 日', neg: '法人賣超・近 10 日' },
    { k: 'power', l: '力道變化・近 5 日 vs 近 20 日', unit: '億/天', pos: '加速流入', neg: '加速流出' },
    { k: 'streak', l: '法人連續買賣超・天數', unit: '天', pos: '法人連續買超', neg: '法人連續賣超' },
  ];
  const DEF_HELP = {
    r1: '今日漲跌＝今日收盤 ÷ 昨日收盤 − 1；子產業＝成分股等權平均。',
    r5: '5 日漲幅＝今日收盤 ÷ 5 個交易日前收盤 − 1；子產業＝成分股等權平均。',
    r10: '10 日漲幅＝今日收盤 ÷ 10 個交易日前收盤 − 1；子產業＝成分股等權平均。',
    i1: '法人買賣超＝外資＋投信＋自營商買賣超（張 × 收盤價，億元）；子產業＝成分股加總。',
    i5: '近 5 日法人買賣超加總（億元）；子產業＝成分股加總。',
    i10: '近 10 日法人買賣超加總（億元）；子產業＝成分股加總。',
    power: '力道變化（億/天）＝近 5 日每天平均 − 近 20 日每天平均。加速流入：近 5 日在買，而且比近 20 日買得更多（含由賣轉買）；加速流出反之（含由買轉賣）。流入放緩、流出放緩的不列在這裡。分母是 5 天對 20 天，會放大最近幾天的事。',
    streak: '從今天往回數，法人合計同方向（買超或賣超）的連續天數，買超記正、賣超記負。',
  };
  const S = (IS._flow = IS._flow || { flow: { ind: 'i5', scope: null, q: '', sel: null, help: false }, stocks: { ind: 'power', q: '', help: false } });

  function fmtVal(k, v) {
    if (v == null) return '—';
    if (k.startsWith('r')) return U.pct(v);
    if (k === 'streak') return U.sgn(v, 0) + ' 天';
    if (k === 'power') return U.sgn(v, 2) + ' 億/天';
    return U.sgn(v, 1) + ' 億';
  }

  function render(root, mode, args) {
    const st = S[mode];
    if (args && args.sub != null) { st.scope = { t: 'sub', v: args.sub }; st.sel = args.sub; }
    const i = IS.state.i;
    const ind = IND.find((x) => x.k === st.ind);
    let items, total;
    if (mode === 'flow') {
      const all = M.subs(i);
      total = all.length;
      items = all;
      if (st.scope && st.scope.t === 'main') items = all.filter((s) => s.main === st.scope.v);
      if (st.scope && st.scope.t === 'sub') items = all.filter((s) => s.i === st.scope.v);
    } else {
      const codes = Object.keys(D.ind.stocks).filter((c) => D.S[c]);
      items = codes.map((c) => Object.assign({ name: D.name(c), sub: D.subOf(c) }, M.stock(c, i)));
      total = items.length;
    }
    const q = st.q.trim();
    const match = (o) => !q || (mode === 'flow' ? o.name.includes(q) || o.codes.some((c) => c.startsWith(q) || D.name(c).includes(q)) : o.code.startsWith(q) || o.name.includes(q) || (o.sub && o.sub.name.includes(q)));
    const pool = items.filter((o) => o[ind.k] != null);
    const maxAbs = Math.max(1e-9, ...pool.map((o) => Math.abs(o[ind.k])));
    const topN = Math.max(1, Math.min(20, Math.floor(items.length / 2)));
    let left, right;
    if (ind.k === 'power') {
      left = pool.filter((o) => o.flowTag && o.flowTag.dir > 0).sort((a, b) => b.power - a.power);
      right = pool.filter((o) => o.flowTag && o.flowTag.dir < 0).sort((a, b) => a.power - b.power);
    } else {
      const sorted = pool.slice().sort((a, b) => b[ind.k] - a[ind.k]);
      left = sorted.filter((o) => o[ind.k] > 0);
      right = sorted.filter((o) => o[ind.k] < 0).reverse();
    }
    left = left.filter(match).slice(0, topN); right = right.filter(match).slice(0, topN);
    const scopeLabel = !st.scope ? '全部產業（點一下選擇）' : st.scope.t === 'main' ? `${circled(st.scope.v)} ${D.mainById(st.scope.v).name}（全部）` : D.ind.subs[st.scope.v].name;
    root.innerHTML = `
      <div class="flow-bar">
        <span class="lb">${IS.ico('bars',15)} 指標</span><select class="sel dark" id="fl-ind">${IND.map((x) => `<option value="${x.k}" ${x.k === st.ind ? 'selected' : ''}>${x.l}</option>`).join('')}</select>
        ${mode === 'flow' ? `<span class="vsep"></span><span class="lb">${IS.ico('layers',15)} 產業範圍</span><div class="scope ${st.scope ? 'set' : ''}" id="fl-scope">${U.esc(scopeLabel)}${st.scope ? ' <a id="fl-scope-x" style="margin-left:6px;cursor:pointer">✕</a>' : ''}</div>` : ''}
        <span class="vsep"></span><span class="lb">${IS.ico('search',15)} 搜尋</span><input class="srch" id="fl-q" placeholder="搜尋股票／產業／股號" value="${U.esc(st.q)}">
        <button class="info-btn dark" style="margin-left:auto" id="fl-help">${IS.ico('info',12)} 說明</button>
      </div>
      ${st.help ? `<div class="help-box">依 <b>${ind.l}</b> 排序，取前後各 ${topN} 名（共 ${total} ${mode === 'flow' ? '個子產業' : '檔'}）。長條長度是相對於全體最大絕對值。${mode === 'stocks' ? '點任一列可開個股頁。' : ''}<br>${DEF_HELP[ind.k]}<br>這一頁回答的是「錢在哪」，不是「哪個會漲」；紅綠代表買賣方向，不是好壞。</div>` : ''}
      <div class="flow-cols">${col(ind, left, maxAbs, `${ind.pos} 前 ${topN} 名${ind.k === 'power' ? '（含由賣轉買）' : ''}`, false, mode, st)}${col(ind, right, maxAbs, `${ind.neg} 前 ${topN} 名${ind.k === 'power' ? '（含由買轉賣）' : ''}`, true, mode, st)}</div>
      <div id="fl-detail"></div>`;
    root.querySelector('#fl-ind').onchange = (e) => { st.ind = e.target.value; IS.render(); };
    const qi = root.querySelector('#fl-q');
    qi.oninput = () => { st.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { IS.render(); const n = document.getElementById('fl-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
    root.querySelector('#fl-help').onclick = () => { st.help = !st.help; IS.render(); };
    U.$$('.fl-row', root).forEach((r) => (r.onclick = () => {
      if (mode === 'stocks') { IS.openStock(r.dataset.id); return; }
      st.sel = +r.dataset.id; IS.render();
      setTimeout(() => { const d = document.getElementById('fl-detail'); d && d.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
    }));
    if (mode === 'flow') {
      const sc = root.querySelector('#fl-scope');
      sc.onclick = (e) => {
        if (e.target.id === 'fl-scope-x') { st.scope = null; st.sel = null; IS.render(); return; }
        if (sc.querySelector('.scope-pop')) return;
        const pop = U.h(`<div class="scope-pop"><div class="m" data-all>全部產業</div>${D.ind.mains.map((m) => `<div class="m" data-main="${m.id}">${circled(m.id)} ${U.esc(m.name)}（全部）</div>${m.subs.map((k) => `<div class="s" data-sub="${k}">${U.esc(D.ind.subs[k].name)}</div>`).join('')}`).join('')}</div>`);
        sc.appendChild(pop);
        pop.onclick = (ev) => {
          ev.stopPropagation();
          const t = ev.target;
          if (t.dataset.all != null) { st.scope = null; st.sel = null; }
          else if (t.dataset.main) { st.scope = { t: 'main', v: t.dataset.main }; st.sel = null; }
          else if (t.dataset.sub) { st.scope = { t: 'sub', v: +t.dataset.sub }; st.sel = +t.dataset.sub; }
          else return;
          IS.render();
        };
        setTimeout(() => document.addEventListener('click', function off(ev2) { if (!sc.contains(ev2.target)) { pop.remove(); document.removeEventListener('click', off); } }), 0);
      };
      if (st.sel != null) detail(root.querySelector('#fl-detail'), st.sel, ind, i, st);
    }
  }
  function circled(id) { return id === '—' ? '◎' : '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬'[+id - 1] || id; }

  function col(ind, rows, maxAbs, title, sell, mode, st) {
    return `<div class="flow-col ${sell ? 'sell' : ''}"><h3>${title}</h3>${rows.length ? rows.map((o, k) => {
      const v = o[ind.k];
      const name = mode === 'flow' ? `${U.esc(o.name)}<small>產業別 ${D.mainNo(o.main)}・${U.esc(D.mainById(o.main).name)}　共 ${o.n} 檔</small>`
        : `${o.code} ${U.esc(o.name)}<small>${o.sub ? U.esc(o.sub.name) : '—'}</small>`;
      const tag = ind.k === 'power' && o.flowTag && /轉/.test(o.flowTag.label) ? ` <span class="tag ${o.flowTag.dir > 0 ? 'red' : 'green'}">${o.flowTag.label}</span>` : '';
      return `<div class="fl-row ${k < 3 ? 'top' : ''} ${mode === 'flow' && st.sel === o.i ? 'sel' : ''}" data-id="${mode === 'flow' ? o.i : o.code}">
        <div class="rk">${String(k + 1).padStart(2, '0')}</div><div class="nm">${name.replace('<small>', tag + '<small>')}</div>
        <div class="bar"><i style="width:${Math.max(1.5, Math.abs(v) / maxAbs * 100).toFixed(1)}%"></i></div><div class="v ${sell ? 'down' : 'up'}">${fmtVal(ind.k, v)}</div></div>`;
    }).join('') : '<div class="empty">沒有符合的項目</div>'}</div>`;
  }

  function detail(el, si, ind, i, st) {
    const s = M.subs(i).find((x) => x.i === si);
    if (!s) return;
    const mkt = M.mktObj(i);
    const date = IS.curDate();
    const rel = s.r5 != null && mkt.r5 != null ? s.r5 - mkt.r5 : null;
    const box = (k, v, cls) => `<div><div class="k">${k}</div><div class="v ${cls || ''}">${v}</div></div>`;
    const unit = (txt, u) => `${txt}<small>${u}</small>`;
    el.innerHTML = `<div class="fd-card"><div class="fd-h"><b>產業明細｜${U.esc(s.name)}</b><span class="muted">${U.esc(D.mainById(s.main).name)}・成分 ${s.n} 檔</span><button class="pill sm" id="fl-close" style="margin-left:auto">收合明細 ˄</button></div>
      <div class="sum8 fd-sum">
        ${box('法人當日', unit(U.sgn(s.i1, 1), '億'), U.cls(s.i1))}${box('法人近 5 日', unit(U.sgn(s.i5, 1), '億'), U.cls(s.i5))}${box('外資 5 日', unit(U.sgn(s.f5, 1), '億'), U.cls(s.f5))}${box('投信 5 日', unit(U.sgn(s.t5, 1), '億'), U.cls(s.t5))}
        ${box('融資 5 日', s.m5 == null ? '—' : unit(U.sgn(s.m5, 1), '億'), U.cls(s.m5))}${box('5 日漲幅', unit(U.sgn(s.r5 * 100, 2), '%'), U.cls(s.r5))}${box('大盤同期', unit(U.sgn(mkt.r5 * 100, 2), '%'), U.cls(mkt.r5))}${box('相對表現', rel == null ? '—' : U.sgn(rel * 100, 2), U.cls(rel))}
      </div><div id="fl-mem" class="fd-tb"></div>
      <div class="fd-foot"><span class="tag" style="background:var(--navy-ink);color:#fff;border:0">大盤</span> 加權指數　20 日漲幅基準・${U.ymdDash(D.dates[Math.max(0, i - 20)])}～${U.ymdDash(date)}<span class="${U.cls(mkt.r20)}" style="margin-left:auto">${U.pct(mkt.r20)}</span></div>
      <div class="sk-note" style="margin-top:6px">融資 5 日＝融資餘額 5 日增減 × 收盤價。</div></div>`;
    el.querySelector('#fl-close').onclick = () => { st.sel = null; if (st.scope && st.scope.t === 'sub') st.scope = null; IS.render(); };
    const rows = s.codes.map((c) => Object.assign({ name: D.name(c) }, M.stock(c, i)));
    const inTable = ['i1', 'i5', 'i20', 'r20'];
    const hl = (k, txt) => (k === ind.k ? `<span style="color:var(--gold-d)">${txt}</span>` : txt);
    const cols = [
      { k: 'code', label: '股號', cls: 'l', dir0: 1 },
      { k: 'name', label: '股名', cls: 'l', dir0: 1, fmt: (r) => `${U.esc(r.name)} ${M.tagsHtml(r.code, date)}` }];
    if (!inTable.includes(ind.k)) cols.push({ k: ind.k, label: hl(ind.k, `${ind.l}（${ind.unit}）`), fmt: (r) => `<span class="${U.cls(r[ind.k])}">${fmtVal(ind.k, r[ind.k])}</span>${ind.k === 'power' && r.flowTag ? ` <span class="muted" style="font-size:12px">${r.flowTag.label}</span>` : ''}` });
    cols.push(
      { k: 'i1', label: hl('i1', '法人當日（億）'), fmt: (r) => `<span class="${U.cls(r.i1)}">${U.sgn(r.i1, 1)}</span>` },
      { k: 'i5', label: hl('i5', '法人 5 日（億）'), fmt: (r) => `<span class="${U.cls(r.i5)}">${U.sgn(r.i5, 1)}</span>` },
      { k: 'i20', label: hl('i20', '法人 20 日（億）'), fmt: (r) => `<span class="${U.cls(r.i20)}">${U.sgn(r.i20, 1)}</span>` },
      { k: 'r20', label: hl('r20', '20 日漲幅'), fmt: (r) => `<span class="${U.cls(r.r20)}">${U.pct(r.r20)}</span>` });
    IS.table(el.querySelector('#fl-mem'), rows, cols, { sortKey: ind.k, sortIcons: true, onRow: (r) => IS.openStock(r.code), maxH: 'none' });
  }

  IS.pages.flow = (root, args) => render(root, 'flow', args);
  IS.pages.stocks = (root, args) => render(root, 'stocks', args);
})();
