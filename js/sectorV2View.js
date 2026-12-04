/* sectorV2View.js — 「產業族群 v2」:找族群 → 看角色 → 看公司 → 看 CB → 查證據。
 * 資料: data/sector_v2/taxonomy.json (分類/歸屬/來源,scripts/build_sector_v2.py) + market.json (行情,build_sector_v2_market.py)
 * 統計口徑見 docs/SECTOR_V2.md。台股紅漲綠跌;所有字串經 esc() 輸出,來源連結僅 http/https。 */
const SectorV2 = (() => {
  let tax = null, mkt = null, opts = {}, els = {};
  let loadErr = null, mktErr = null;
  let cmap, nmap, kids, memByGroup, memByCo, allCodes, hasReviewedMain = false;
  const DEF = { mode: 'product', level: 'family', group: null, roles: [], scope: 'all', ev: 'conf', sortK: 'amt', sortD: 'desc', co: null, view: 'bubble', mview: 'bubble', tq: '', cq: '', fam: null };
  const st = Object.assign({}, DEF);
  let notice = '', lastFocus = null, searchOpen = false, popping = false;
  const SYN = { CCL: ['銅箔基板'], 銅箔基板: ['CCL'], PCB: ['印刷電路板', '電路板'], 載板: ['IC載板', 'ABF'], 矽光子: ['CPO', '光通訊'], CPO: ['矽光子'], 散熱: ['液冷', '水冷'], 伺服器: ['AI伺服器'] };
  const EVLABEL = { confirmed: ['✔', '已確認（公司來源＋申報互證）'], company_page: ['◐', '公司來源參考（未互證）'], rule_hint: ['▲', '申報資料參考'], company_index_summary: ['◐', '官網摘要參考'], uanalyze: ['◐', '優分析補充（待公司確認）'], group: ['△', '集團／子公司層級參考'] };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 1) => (v == null || isNaN(v) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const sgn = (v, d = 2) => (v == null || isNaN(v) ? '—' : (v > 0 ? '+' : '') + Number(v).toFixed(d));
  const dcls = (v) => (v > 0 ? 'sv2-up' : v < 0 ? 'sv2-down' : '');
  const fmtDate = (d) => (d && d.length === 8 ? `${d.slice(0, 4)}/${d.slice(4, 6)}/${d.slice(6)}` : d || '—');
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : null);

  // ── 載入 ────────────────────────────────────────────────────────
  async function loadData(force) {
    if (tax && !force) return;
    const get = async (u) => { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
    loadErr = mktErr = null;
    try { tax = await get('data/sector_v2/taxonomy.json'); } catch (e) { loadErr = e; tax = null; return; }
    try { mkt = await get('data/sector_v2/market.json'); } catch (e) { mktErr = e; mkt = null; }
    buildIndex();
  }
  function buildIndex() {
    cmap = new Map(tax.companies.map((c) => [c.code, c]));
    nmap = new Map(tax.nodes.map((n) => [n.id, n]));
    kids = {};
    tax.nodes.forEach((n) => { if (n.parentId) (kids[n.parentId] = kids[n.parentId] || []).push(n.id); });
    memByGroup = {}; memByCo = {};
    tax.memberships.forEach((m) => { (memByGroup[m.groupId] = memByGroup[m.groupId] || []).push(m); (memByCo[m.companyCode] = memByCo[m.companyCode] || []).push(m); });
    allCodes = tax.companies.map((c) => c.code);
    hasReviewedMain = tax.companies.some((c) => c.primaryAssignmentStatus === 'confirmed');
    tax.companies.forEach((c) => { c._q = (c.code + ' ' + c.name + ' ' + c.officialIndustry + ' ' + c.products.map((p) => p.label).join(' ')).toLowerCase(); });
    uCache = {};
  }

  // ── 篩選與集合 ──────────────────────────────────────────────────
  const cbList = (code) => (opts.cbOf ? opts.cbOf(code) || [] : []);
  const scopeOk = (code) => st.scope === 'all' || cbList(code).length > 0;
  const memOk = (m) => (st.ev === 'conf' ? m.assignmentStatus === 'confirmed' : m.assignmentStatus !== 'excluded');
  const leafIds = (id) => { const n = nmap.get(id); return n && n.kind === 'product_family' ? (kids[id] || []) : [id]; };
  const MAIN_NONE = 's:none';
  // 回傳 Map(code → 該族群內的歸屬列表);主產業節點回傳空陣列 (官方映射不含角色)
  function groupMembers(id, useScope = true, useRoles = false) {
    const out = new Map();
    if (id === MAIN_NONE || (nmap.get(id) || {}).kind === 'main_sector') {
      tax.companies.forEach((c) => { if ((c.primarySectorId || MAIN_NONE) === id && (!useScope || scopeOk(c.code))) out.set(c.code, []); });
      return out;
    }
    for (const gid of leafIds(id)) {
      for (const m of memByGroup[gid] || []) {
        if (!memOk(m) || (useScope && !scopeOk(m.companyCode))) continue;
        if (!out.has(m.companyCode)) out.set(m.companyCode, []);
        out.get(m.companyCode).push(m);
      }
    }
    if (useRoles && st.roles.length) {
      for (const [c, ms] of [...out]) if (!ms.some((m) => m.roles.some((r) => st.roles.includes(r)))) out.delete(c);
    }
    return out;
  }

  // ── 行情計算 ────────────────────────────────────────────────────
  let uCache = {};
  function universe() {            // 有效集合 U 的逐日成交 (依 scope);缺資料不計入
    if (!mkt) return null;
    if (uCache[st.scope]) return uCache[st.scope];
    const T = mkt.dates.length, a = new Array(T).fill(0), n = new Array(T).fill(0);
    for (const code of allCodes) {
      if (!scopeOk(code)) continue;
      const s = mkt.stk[code]; if (!s) continue;
      for (let i = 0; i < T; i++) if (s[0][i] != null) { a[i] += s[0][i]; n[i]++; }
    }
    return (uCache[st.scope] = { amt: a, n });
  }
  function agg(codes, wantSeries) {
    const list = [...codes], r = { m: list.length, nq: 0, cbCo: 0, cbN: 0, amt: null, share: null, delta: null, pct: null, up: null, series: null };
    for (const c of list) { const l = cbList(c).length; if (l) { r.cbCo++; r.cbN += l; } }
    if (!mkt) return r;
    const U = universe(), T = mkt.dates.length, day = new Array(T).fill(0), cnt = new Array(T).fill(0);
    let wa = 0, wp = 0, upN = 0, pN = 0;
    for (const c of list) {
      const s = mkt.stk[c]; if (!s) continue;
      for (let i = 0; i < T; i++) if (s[0][i] != null) { day[i] += s[0][i]; cnt[i]++; }
      const a = s[0][T - 1], p = s[1][T - 1];
      if (a != null) r.nq++;
      if (p != null) { pN++; if (p > 0) upN++; if (a != null && a > 0) { wa += a; wp += a * p; } }
    }
    if (r.nq) {
      r.amt = day[T - 1];
      const share = day.map((v, i) => (U.amt[i] > 0 && cnt[i] > 0 ? v / U.amt[i] * 100 : null));
      r.share = share[T - 1];
      const prev = share.slice(Math.max(0, T - 21), T - 1).filter((v) => v != null);
      r.delta = r.share != null && prev.length >= 10 ? r.share - avg(prev) : null;
      r.pct = wa > 0 ? wp / wa : null;
      r.up = pN ? upN / pN * 100 : null;
      if (wantSeries) r.series = share.slice(-60);
    }
    return r;
  }

  // ── 側欄:分類樹 ────────────────────────────────────────────────
  function nodeCount(id) { return groupMembers(id).size; }
  function renderSide() {
    if (!els.side) return;
    const q = (st.cq || '').trim().toLowerCase();
    let tree = '';
    if (st.mode === 'main') {
      const ids = tax.nodes.filter((n) => n.kind === 'main_sector').map((n) => n.id).concat([MAIN_NONE]);
      tree = ids.map((id) => ({ id, label: id === MAIN_NONE ? '待歸類' : nmap.get(id).label, n: nodeCount(id) }))
        .filter((x) => x.n > 0 && (!q || x.label.toLowerCase().includes(q)))
        .map((x) => `<button class="sv2-leaf ${st.group === x.id ? 'on' : ''}" data-go="${esc(x.id)}"><span>${esc(x.label)}</span><b>${x.n}</b></button>`).join('');
    } else {
      const fams = tax.nodes.filter((n) => n.kind === 'product_family');
      tree = fams.map((f) => {
        const subs = (kids[f.id] || []).map((id) => ({ id, label: nmap.get(id).label, n: nodeCount(id) })).filter((x) => x.n > 0 && (!q || x.label.toLowerCase().includes(q) || f.label.toLowerCase().includes(q)));
        if (!subs.length) return '';
        const open = q || st.fam === f.id || (st.group && (st.group === f.id || (nmap.get(st.group) || {}).parentId === f.id));
        return `<div class="sv2-fam"><button class="sv2-famh ${st.group === f.id ? 'on' : ''}" data-fam="${f.id}" aria-expanded="${!!open}"><span>${open ? '▾' : '▸'} ${esc(f.label)}</span><b>${nodeCount(f.id)}</b></button>` +
          (open ? subs.map((x) => `<button class="sv2-leaf sub ${st.group === x.id ? 'on' : ''}" data-go="${x.id}"><span>${esc(x.label)}</span><b>${x.n}</b></button>`).join('') : '') + '</div>';
      }).join('');
    }
    els.side.innerHTML = `<div class="sv2-side">
      <div class="sv2-side-t">分類瀏覽</div>
      <div class="sv2-seg" role="group" aria-label="分類模式"><button data-mode="main" class="${st.mode === 'main' ? 'on' : ''}">主產業</button><button data-mode="product" class="${st.mode === 'product' ? 'on' : ''}">產品族群</button></div>
      <input class="sv2-in" id="sv2-cq" type="search" placeholder="搜尋分類名稱…" aria-label="搜尋分類名稱" value="${esc(st.cq)}">
      <button class="sv2-leaf all ${!st.group ? 'on' : ''}" data-go="">全市場總覽</button>
      <div class="sv2-tree">${tree || '<div class="sv2-empty">沒有符合的分類</div>'}</div>
      <div class="sv2-note-box">${st.mode === 'main' ? '主產業：每家公司一個（官方產業別映射），占比可加總。' : '產品族群可重複歸屬：<br>跨族群占比不可直接相加。'}</div></div>`;
  }

  // ── 主畫面 ──────────────────────────────────────────────────────
  function versionChips() {
    const cv = tax.manifest.classificationVersion, asOf = mkt && mkt.asOf;
    let stale = '';
    if (asOf) { const dd = (a) => Date.UTC(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6)); if ((dd(asOf) - dd(cv)) / 864e5 > 14) stale = ' <span class="sv2-warn">版本較舊</span>'; }
    return `<span class="sv2-chip">行情日 ${asOf ? fmtDate(asOf) : '<b class="sv2-amber">不可用</b>'}</span><span class="sv2-chip">分類版本 ${esc(fmtDate(cv))}${stale}</span>`;
  }
  function render() {
    if (!els.main) return;
    if (loadErr) {
      els.side.innerHTML = '';
      els.main.innerHTML = `<div class="sv2"><div class="sv2-state" role="alert"><b>產業族群 v2 資料讀取失敗</b><p>${esc(loadErr.message)}</p><p>請確認 data/sector_v2/ 檔案已產生（scripts/build_sector_v2.py）。</p><button class="sv2-btn" id="sv2-retry">重新讀取</button></div></div>`;
      document.getElementById('sv2-retry').onclick = async () => { await loadData(true); render(); };
      return;
    }
    if (!tax) { els.main.innerHTML = '<div class="sv2"><div class="sv2-state" role="status">載入中…</div></div>'; return; }
    const invalid = st.group && !nmap.has(st.group) && st.group !== MAIN_NONE;
    if (invalid) { notice = '網址指定的分類已不存在（分類版本可能已更新），已回到總覽。'; st.group = null; st.roles = []; }
    renderSide();
    const body = st.group ? renderDetail() : renderOverview();
    els.main.innerHTML = `<div class="sv2">
      <div class="sv2-title"><div><h1>產業族群 v2</h1><p>從產品與角色，找到相關股票與可轉債</p></div><div class="sv2-vers">${versionChips()}<div class="sv2-vnote">分類與行情獨立更新・各指標顯示資料覆蓋範圍</div></div></div>
      <div class="sv2-bar">
        <div class="sv2-sbox"><input class="sv2-in" id="sv2-q" type="search" autocomplete="off" placeholder="搜尋股票代號、公司、產品或角色…" aria-label="全域搜尋" value="">
          <div class="sv2-sres" id="sv2-sres" role="listbox" hidden></div></div>
        <label class="sv2-sel">範圍 <select id="sv2-scope"><option value="all" ${st.scope === 'all' ? 'selected' : ''}>全市場</option><option value="cb" ${st.scope === 'cb' ? 'selected' : ''}>有 CB 公司</option></select></label>
        <label class="sv2-sel">證據 <select id="sv2-ev"><option value="conf" ${st.ev === 'conf' ? 'selected' : ''}>已確認歸屬</option><option value="ref" ${st.ev === 'ref' ? 'selected' : ''}>含參考歸屬</option></select></label>
        <span class="sv2-cond" id="sv2-cond">有效條件：${esc(condText())}</span>
        <button class="sv2-btn ghost" id="sv2-reset">重設</button>
        <button class="sv2-btn mob-only" id="sv2-cat">分類</button>
      </div>
      ${mktErr ? '<div class="sv2-banner" role="alert">行情資料讀取失敗（market.json），分類與依據仍可瀏覽，行情欄位顯示「—」。</div>' : ''}
      ${notice ? `<div class="sv2-banner" role="status">${esc(notice)}</div>` : ''}
      <div class="sv2-body"><div class="sv2-mainc">${body}</div><aside class="sv2-aside" id="sv2-aside" aria-label="個股與分類依據" ${st.co ? '' : 'hidden'}>${st.co ? renderAside() : ''}</aside></div>
      <div class="sv2-backdrop" id="sv2-bd" ${st.co ? '' : 'hidden'}></div>
      <div class="sv2-foot">口徑：成交額＝唯一成員同一交易日成交加總（缺行情不當 0）；占比分母＝${esc(denomText())}；${esc(CBDEF)}</div></div>`;
    notice = '';
    wire();
  }
  const CBDEF = '有效 CB＝目前 CB 日報有列且近期有成交者（不含已到期／下市與尚未發行的預計標的）。';
  const condText = () => `${st.scope === 'cb' ? '有 CB 公司' : '全市場'}・${st.ev === 'conf' ? '已確認歸屬' : '含參考歸屬'}${st.roles.length ? '・角色 ' + st.roles.join('／') : ''}`;
  function denomText() { const U = universe(); if (!U) return '行情不可用'; const T = mkt.dates.length - 1; return `${st.scope === 'cb' ? '有 CB' : '全市場'}分類公司中今日有行情者（${U.n[T]} 家，${num(U.amt[T], 0)} 億）`; }

  // 總覽 -------------------------------------------------------------
  function overviewRows() {
    let ids;
    if (st.mode === 'main') ids = tax.nodes.filter((n) => n.kind === 'main_sector').map((n) => n.id).concat([MAIN_NONE]);
    else ids = tax.nodes.filter((n) => n.kind === (st.level === 'family' ? 'product_family' : 'product_group')).map((n) => n.id);
    return ids.map((id) => {
      const mem = groupMembers(id); if (!mem.size) return null;
      const a = agg(mem.keys(), true), n = nmap.get(id);
      return Object.assign(a, { id, label: id === MAIN_NONE ? '待歸類' : n.label, parent: n && n.parentId ? nmap.get(n.parentId).label : '' });
    }).filter(Boolean);
  }
  const sortRows = (rows) => {
    const k = st.sortK, d = st.sortD === 'asc' ? 1 : -1;
    return rows.slice().sort((a, b) => { const x = a[k], y = b[k]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return typeof x === 'string' ? d * x.localeCompare(y, 'zh-Hant') : d * (x - y); });
  };
  const th = (k, t, cls = '') => `<th class="${cls} sv2-sort" data-sort="${k}" tabindex="0" aria-sort="${st.sortK === k ? (st.sortD === 'asc' ? 'ascending' : 'descending') : 'none'}">${t}${st.sortK === k ? (st.sortD === 'asc' ? ' ▲' : ' ▼') : ''}</th>`;
  function spark(a) {
    if (!a || a.filter((v) => v != null).length < 2) return '<span class="sv2-dim">—</span>';
    const v = a.filter((x) => x != null), mn = Math.min(...v), mx = Math.max(...v), r = mx - mn || 1, w = 84, h = 22;
    const pts = a.map((x, i) => x == null ? null : `${(i / (a.length - 1) * w).toFixed(1)},${(h - 2 - (x - mn) / r * (h - 4)).toFixed(1)}`).filter(Boolean).join(' ');
    return `<svg class="sv2-spark" width="${w}" height="${h}" aria-hidden="true"><polyline fill="none" stroke="#4B9BFF" stroke-width="1.5" points="${pts}"/></svg>`;
  }
  function renderOverview() {
    const rows = sortRows(overviewRows());
    const modeTxt = st.mode === 'main' ? '主產業' : '產品族群';
    const levelSw = st.mode === 'product' ? `<div class="sv2-seg sm" role="group" aria-label="層級"><button data-level="family" class="${st.level === 'family' ? 'on' : ''}">分類群</button><button data-level="group" class="${st.level === 'group' ? 'on' : ''}">產品族群</button></div>` : '';
    const viewSw = `<div class="sv2-seg sm" role="group" aria-label="檢視"><button data-view="bubble" class="${st.view === 'bubble' ? 'on' : ''}">泡泡圖</button><button data-view="table" class="${st.view === 'table' ? 'on' : ''}">表格</button></div>`;
    let sumNote;
    if (st.mode === 'main') { const s = rows.reduce((t, r) => t + (r.share || 0), 0), miss = rows.reduce((t, r) => t + (r.m - r.nq), 0); sumNote = `占比合計 ${mkt ? s.toFixed(1) : '—'}%（含待歸類；分母＝篩選範圍有行情公司，缺行情 ${miss} 家未計；顯示四捨五入容差 ±0.1pt）`; }
    else sumNote = '產品族群可重複歸屬，占比不可相加；父層為子族群公司聯集（去重）。';
    const bubbles = st.view === 'bubble' && mkt ? bubble(rows.filter((r) => r.delta != null && r.pct != null).sort((a, b) => b.amt - a.amt).slice(0, 70).map((r) => ({ id: r.id, label: r.label, x: r.delta, y: r.pct, s: r.amt, tip: `${r.label}｜成交 ${num(r.amt)} 億｜占比 ${num(r.share, 2)}%｜相對均值 ${sgn(r.delta)}pt｜漲跌 ${sgn(r.pct)}%｜${r.nq}/${r.m} 家有行情` })), { xl: '占比相對前 20 日均（百分點 pt）', yl: '成交額加權漲跌（%）', sl: '大小＝今日成交額（億）', note: '僅呈現指標完整的前 70 大群組', attr: 'data-go' }) : '';
    return `<div class="sv2-crumb">${modeTxt} / 全市場總覽</div>
      <div class="sv2-h2"><h2>${modeTxt}資金流向</h2><div class="sv2-hr">${levelSw}${viewSw}</div></div>
      <p class="sv2-sub">${esc(sumNote)}</p>
      ${st.view === 'bubble' && !mkt ? '<div class="sv2-empty">行情不可用，無法繪製泡泡圖。</div>' : bubbles}
      <div class="sv2-card"><div class="sv2-tw"><table class="sv2-tbl"><thead><tr>${th('label', '群組', 'l')}${th('m', '公司數')}${th('cbCo', '具 CB 公司')}${th('amt', '成交(億)')}${th('share', '占篩選範圍%')}${th('delta', '相對20日均(pt)')}${th('pct', '漲跌%(額加權)')}<th>60日占比走勢</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="sv2-row" tabindex="0" data-go="${esc(r.id)}"><td class="l"><b>${esc(r.label)}</b>${r.parent ? `<div class="sv2-dim">${esc(r.parent)}</div>` : ''}</td><td>${r.m}${mkt ? `<div class="sv2-dim">有行情 ${r.nq}</div>` : ''}</td><td>${r.cbCo}</td><td>${num(r.amt)}</td><td>${num(r.share, 2)}</td><td class="${dcls(r.delta)}">${sgn(r.delta)}</td><td class="${dcls(r.pct)}">${sgn(r.pct)}</td><td>${spark(r.series)}</td></tr>`).join('') || '<tr><td colspan="8" class="sv2-empty">沒有符合條件的群組</td></tr>'}
      </tbody></table></div><div class="sv2-sortnote">排序：${esc(({ label: '群組', m: '公司數', cbCo: '具 CB 公司', amt: '成交', share: '占比', delta: '相對均值', pct: '漲跌' })[st.sortK] || st.sortK)}（${st.sortD === 'asc' ? '升冪' : '降冪'}）；缺值固定置後</div></div>`;
  }

  // 詳情 -------------------------------------------------------------
  function roleCounts(mem) {
    const c = {};
    for (const ms of mem.values()) { const rs = new Set(); ms.forEach((m) => m.roles.forEach((r) => rs.add(r))); rs.forEach((r) => { c[r] = (c[r] || 0) + 1; }); }
    return c;
  }
  function memberRow(code, ms, gid) {
    const c = cmap.get(code), s = mkt && mkt.stk[code], T = mkt ? mkt.dates.length - 1 : 0;
    const amt = s ? s[0][T] : null, pct = s ? s[1][T] : null, cbs = cbList(code);
    let prod, evid, evKeys = [];
    if (ms.length) {
      const labels = [...new Set(ms.flatMap((m) => m.labels))].slice(0, 2), roles = [...new Set(ms.flatMap((m) => m.roles))];
      prod = `${labels.length ? esc(labels.join('、')) : esc(nmap.get(ms[0].groupId).label)}<div class="sv2-dim">${esc(roles.join('／'))}</div>`;
      const conf = ms.some((m) => m.assignmentStatus === 'confirmed'), grp = ms.every((m) => m.entityScope !== 'listed_company');
      const ets = new Set(ms.flatMap((m) => m.evidenceTypes));
      const k = conf ? 'confirmed' : grp ? 'group' : ets.has('company_page') ? 'company_page' : ets.has('company_index_summary') ? 'company_index_summary' : ets.has('uanalyze') ? 'uanalyze' : 'rule_hint';
      evid = `<span class="sv2-ev ${conf ? 'ok' : 'ref'}">${EVLABEL[k][0]} ${EVLABEL[k][1]}</span>`;
    } else { prod = esc(c.products.slice(0, 2).map((p) => p.label).join('、') || c.officialIndustry); evid = `<span class="sv2-ev ref">▲ 官方產業映射</span>`; }
    return { code, name: c.name, mk: c.market, amt, pct, cb: cbs.length, prod, evid, main: nmap.get(c.primarySectorId) ? nmap.get(c.primarySectorId).label : '待歸類' };
  }
  function renderDetail() {
    const id = st.group, isNone = id === MAIN_NONE, n = isNone ? { label: '待歸類', kind: 'main_sector', definition: '尚無官方產業別對應的公司' } : nmap.get(id);
    const memAll = groupMembers(id), mem = groupMembers(id, true, true);
    const a = agg(memAll.keys(), false);
    const crumbMid = n.kind === 'main_sector' ? '主產業' : '產品族群' + (n.parentId ? ' / ' + esc(nmap.get(n.parentId).label) : '');
    const rc = n.kind === 'main_sector' ? {} : roleCounts(memAll);
    const roleBar = Object.keys(rc).length ? `<div class="sv2-roles" role="group" aria-label="公司角色"><span class="sv2-dim">公司角色</span><button class="sv2-rchip ${st.roles.length ? '' : 'on'}" data-role="">全部 ${memAll.size}</button>${Object.entries(rc).sort((x, y) => y[1] - x[1]).map(([r, k]) => `<button class="sv2-rchip ${st.roles.includes(r) ? 'on' : ''}" data-role="${esc(r)}" aria-pressed="${st.roles.includes(r)}">${esc(r)} ${k}</button>`).join('')}<span class="sv2-dim">角色家數可重疊；公司列表去重（多選為 OR）</span></div>` : '';
    const stat = (t, v, sub, cls = '') => `<div class="sv2-stat"><div class="sv2-dim">${t}</div><div class="sv2-big ${cls}">${v}</div><div class="sv2-dim">${sub}</div></div>`;
    const stats = `<div class="sv2-stats">${stat('分類公司', `${memAll.size} 家`, mkt ? `有行情 ${a.nq} / ${memAll.size} 家` : '行情不可用')}${stat('有 CB 公司', `${a.cbCo} 家`, `有效 CB 共 ${a.cbN} 檔`, 'blue')}${stat('今日成交', a.amt == null ? '—' : `${num(a.amt)} 億`, a.share == null ? '無行情' : `占篩選範圍 ${num(a.share, 2)}%`)}${stat('族群漲跌', a.pct == null ? '—' : sgn(a.pct) + '%', '成交額加權', dcls(a.pct))}</div>`;
    let rows = [...mem].map(([code, ms]) => memberRow(code, ms, id));
    const tq = st.tq.trim().toLowerCase();
    const total = rows.length;
    if (tq) rows = rows.filter((r) => (r.code + r.name + r.prod).toLowerCase().includes(tq));
    const k = st.sortK === 'label' ? 'name' : (['amt', 'pct', 'cb', 'code', 'name'].includes(st.sortK) ? st.sortK : 'amt'), d = st.sortD === 'asc' ? 1 : -1;
    rows.sort((x, y) => { const p = x[k], q = y[k]; if (p == null && q == null) return 0; if (p == null) return 1; if (q == null) return -1; return typeof p === 'string' ? d * p.localeCompare(q) : d * (p - q); });
    const bubbleOn = st.mview === 'bubble';
    let chart = '';
    if (bubbleOn) {
      const items = [...mem.keys()].map((code) => {
        const s = mkt && mkt.stk[code]; if (!s) return null; const T = s[2].length, last5 = s[2].slice(T - 5), v5 = last5.filter((x) => x != null), v20 = s[2].slice(T - 20).filter((x) => x != null), am = s[0].slice(T - 20).filter((x) => x != null);
        if (v5.length < 3 || v20.length < 10 || !am.length) return null;
        const x = v5.reduce((p, q) => p + q, 0), y = avg(v5) - avg(v20);
        return { id: code, label: cmap.get(code).name, x, y, s: avg(am), tip: `${code} ${cmap.get(code).name}｜近5日法人累計 ${sgn(x)} 億｜5日均−20日均 ${sgn(y, 3)} 億/天｜20日均成交 ${num(avg(am))} 億` };
      }).filter(Boolean);
      chart = !mkt ? '<div class="sv2-empty">行情不可用，無法繪製成員泡泡圖（表格仍可用）。</div>' : items.length < 2 ? '<div class="sv2-empty">法人資料不足（需近 5 日至少 3 日、近 20 日至少 10 日有資料），成員泡泡圖不可用；請看下方表格。</div>' : bubble(items, { xl: '近 5 日三大法人累計買賣超（億）', yl: '近5日均−近20日均買賣超（億/天）', sl: '大小＝20 日均成交額', note: `僅呈現指標完整成員 ${items.length} / ${mem.size} 家`, attr: 'data-co' });
    }
    const showMain = hasReviewedMain;
    const mrows = rows.map((r) => `<tr class="sv2-row ${st.co === r.code ? 'sel' : ''}" tabindex="0" data-co="${r.code}"><td class="l"><b>${r.code}</b> ${esc(r.name)}<div class="sv2-dim">${esc(r.mk)}</div></td>${showMain ? `<td class="l">${esc(r.main)}</td>` : ''}<td class="l">${r.prod}</td><td class="l">${r.evid}</td><td class="${dcls(r.pct)}">${sgn(r.pct)}${r.pct == null ? '' : '%'}</td><td>${r.amt == null ? '—' : num(r.amt)}</td><td>${r.cb || '—'}</td></tr>`).join('');
    return `<div class="sv2-crumb"><a href="#" data-go="">${st.mode === 'main' ? '主產業' : '產品族群'}</a> / ${crumbMid} / ${esc(n.label)}</div>
      <div class="sv2-h2"><div><h2>${esc(n.label)}</h2><p class="sv2-sub">${n.kind === 'main_sector' ? '依官方產業別歸屬；不表示營收排名' : '依產品與業務角色歸屬；不表示營收排名'}</p></div><button class="sv2-btn ghost" id="sv2-def" aria-expanded="false">分類定義與口徑</button></div>
      <div class="sv2-def" id="sv2-defbox" hidden>${esc(n.definition || '')}<br>目前條件：${esc(condText())}。${isNone ? '' : n.kind === 'main_sector' ? '主產業為官方產業別映射（標記 official_fallback），非最大營收業務。' : '歸屬狀態：「已確認」＝申報文字規則與公司來源已複核產品互相印證；其餘為參考。'}</div>
      ${stats}${roleBar}
      ${memAll.size === 0 ? '<div class="sv2-empty">此條件下沒有成員。可切換「含參考歸屬」或「全市場」。</div>' : ''}
      ${memAll.size && !bubbleOn ? '' : ''}
      <div class="sv2-card"><div class="sv2-ch"><div><b>成員資金分布</b><div class="sv2-dim">大小：20 日均成交額・僅呈現指標完整成員</div></div><div class="sv2-seg sm" role="group" aria-label="成員檢視"><button data-mview="bubble" class="${bubbleOn ? 'on' : ''}">泡泡圖</button><button data-mview="table" class="${bubbleOn ? '' : 'on'}">表格</button></div></div>${bubbleOn ? chart : '<div class="sv2-dim pad">已切換為表格檢視（下方成員表）。</div>'}</div>
      <div class="sv2-card"><div class="sv2-ch"><div><b>族群成員</b> <span class="sv2-dim" id="sv2-showing">顯示 ${rows.length} / 共 ${total} 家（僅縮小成員表，不改上方統計）</span></div><input class="sv2-in" id="sv2-tq" type="search" placeholder="搜尋本族群公司…" aria-label="搜尋本族群公司" value="${esc(st.tq)}"></div>
      <div class="sv2-tw"><table class="sv2-tbl"><thead><tr>${th('name', '公司', 'l')}${showMain ? '<th class="l">主產業</th>' : ''}<th class="l">產品／角色</th><th class="l">歸屬依據</th>${th('pct', '漲跌')}${th('amt', '成交(億)')}${th('cb', '有效CB')}</tr></thead><tbody>${mrows || `<tr><td colspan="${showMain ? 7 : 6}" class="sv2-empty">${tq ? '本族群沒有符合的公司' : '沒有成員'}</td></tr>`}</tbody></table></div></div>`;
  }

  // 證據側欄 ---------------------------------------------------------
  function renderAside() {
    const c = cmap.get(st.co); if (!c) return '';
    const ms = (memByCo[c.code] || []).filter(memOk);
    const cur = (st.group && ms.find((m) => m.groupId === st.group)) || ms.find((m) => leafIds(st.group || '').includes(m.groupId)) || ms.slice().sort((a, b) => (a.assignmentStatus === 'confirmed' ? 0 : 1) - (b.assignmentStatus === 'confirmed' ? 0 : 1))[0];
    const curGroups = (st.group && ms.filter((m) => leafIds(st.group).includes(m.groupId))) || [];
    const show = curGroups.length ? curGroups[0] : cur;
    const others = ms.filter((m) => m !== show).slice(0, 12);
    const srcLinks = (ids) => (ids || []).map((i) => tax.sources[i]).map(safeUrl).filter(Boolean);
    const links = [...new Set([...(show ? srcLinks(show.sourceIds) : []), ...srcLinks(c.sourceIds)])].slice(0, 4);
    const lim = [...new Set([...(show ? show.limitations : []), c.limit].filter(Boolean))];
    const cbs = cbList(c.code);
    const why = show ? (show.basis.length ? show.basis.map(esc).join('<br>') : '申報文字規則比對命中此產品標籤（候選，非確認）。') : '尚無此條件下的族群歸屬。';
    const conf = show && show.assignmentStatus === 'confirmed';
    const scopeTxt = show && show.entityScope !== 'listed_company' ? `<div class="sv2-ev ref">${EVLABEL.group[0]} 集團層級，非本公司製造能力確認${show.entityScope === 'subsidiary' ? '（子公司業務）' : ''}</div>` : '';
    return `<div class="sv2-ah"><b>個股與分類依據</b><button class="sv2-x" id="sv2-close" aria-label="關閉">×</button></div>
      <div class="sv2-ab"><h3>${esc(c.name)}</h3><div class="sv2-dim">${esc(c.code)}・${esc(c.market)}・${esc(c.officialIndustry || '—')}</div>
      ${show ? `<div class="sv2-tags"><span class="sv2-tag on">${esc(nmap.get(show.groupId).label)}</span>${show.roles.map((r) => `<span class="sv2-tag">${esc(r)}</span>`).join('')}</div>` : ''}
      <h4>為何納入此族群</h4><p>${why}</p>
      <div class="sv2-ev ${conf ? 'ok' : 'ref'}">${conf ? '✔ 公司來源已複核（所列角色）＋申報互證' : show ? '▲ ' + EVLABEL[show.evidenceTypes.includes('uanalyze') ? 'uanalyze' : show.evidenceTypes.includes('company_index_summary') ? 'company_index_summary' : show.evidenceTypes.includes('company_page') ? 'company_page' : 'rule_hint'][1] : ''}</div>${scopeTxt}
      <p class="sv2-dim">${esc(c.reviewStatus || '—')}${c.siteCheck ? '；官網檢查：' + esc(c.siteCheck) : ''}</p>
      <h4>來源與日期</h4>${links.length ? links.map((u) => `<div><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">↗ ${esc(u.replace(/^https?:\/\//, '').slice(0, 52))}</a></div>`).join('') : '<div class="sv2-amber">來源缺失（資料中沒有可用連結）</div>'}
      <div class="sv2-dim">查閱日：${esc((show && show.reviewedAt) || c.reviewedAt || '—')}</div>
      <h4 class="sv2-amber">仍需注意</h4>${lim.length ? lim.map((l) => `<p class="sv2-dim">${esc(l)}</p>`).join('') : '<p class="sv2-dim">無額外註記（仍非全部業務核實）。</p>'}
      <p class="sv2-dim">歸屬不表示營收占比；本頁不推定集團或子公司業務屬上市公司自身製造能力。${c.productCount > c.products.length ? '' : ''}</p>
      ${others.length ? `<h4>其他歸屬</h4><div class="sv2-tags">${others.map((m) => `<button class="sv2-tag lnk" data-go="${m.groupId}">${esc(nmap.get(m.groupId).label)}${m.assignmentStatus === 'confirmed' ? ' ✔' : ''}</button>`).join('')}</div>` : ''}
      <h4>有效可轉債</h4>${cbs.length ? `<div class="sv2-cbs">${cbs.map((b) => `<span class="sv2-cb">${esc(b.cbName || b.cbCode)} <small>${esc(b.cbCode)}</small></span>`).join('')}</div>` : '<p class="sv2-dim">目前無有效 CB。</p>'}
      <button class="sv2-btn pri" id="sv2-open" ${cbs.length ? '' : 'disabled'}>${cbs.length ? '開啟既有個股分析 ↗' : '無 CB，無既有個股分析'}</button></div>`;
  }

  // 泡泡圖 -----------------------------------------------------------
  function bubble(items, o) {
    if (items.length < 1) return `<div class="sv2-empty">沒有足夠完整的指標可繪製。</div>`;
    const W = 860, H = 380, pl = 56, pr = 20, pt = 18, pb = 44;
    const xs = items.map((i) => i.x), ys = items.map((i) => i.y), pad = (a, b) => { const r = (b - a) || 1; return [a - r * 0.12, b + r * 0.12]; };
    let [x0, x1] = pad(Math.min(...xs, 0), Math.max(...xs, 0)), [y0, y1] = pad(Math.min(...ys, 0), Math.max(...ys, 0));
    const X = (v) => pl + (v - x0) / (x1 - x0) * (W - pl - pr), Y = (v) => H - pb - (v - y0) / (y1 - y0) * (H - pt - pb);
    const smax = Math.max(...items.map((i) => i.s), 1e-9), R = (s) => 7 + Math.sqrt(Math.max(s, 0) / smax) * 28;
    const dots = items.slice().sort((a, b) => b.s - a.s).map((i) => `<g class="sv2-bub" tabindex="0" role="button" ${o.attr}="${esc(i.id)}" aria-label="${esc(i.tip)}"><title>${esc(i.tip)}</title><circle cx="${X(i.x).toFixed(1)}" cy="${Y(i.y).toFixed(1)}" r="${R(i.s).toFixed(1)}" class="${i.y > 0 ? 'up' : i.y < 0 ? 'dn' : 'fl'}"/>${R(i.s) >= 15 ? `<text x="${X(i.x).toFixed(1)}" y="${(Y(i.y) + 4).toFixed(1)}" text-anchor="middle">${esc(i.label.slice(0, 4))}</text>` : ''}</g>`).join('');
    return `<div class="sv2-chartw"><svg viewBox="0 0 ${W} ${H}" class="sv2-svg" role="group" aria-label="${esc(o.xl)} 對 ${esc(o.yl)}">
      <line x1="${X(0)}" x2="${X(0)}" y1="${pt}" y2="${H - pb}" class="ax"/><line x1="${pl}" x2="${W - pr}" y1="${Y(0)}" y2="${Y(0)}" class="ax"/>
      <text x="${W / 2}" y="${H - 8}" text-anchor="middle" class="lb">X：${esc(o.xl)} → 越右越強</text><text x="12" y="${H / 2}" class="lb" transform="rotate(-90 12 ${H / 2})" text-anchor="middle">Y：${esc(o.yl)}</text>
      <text x="${pl}" y="${H - pb + 14}" class="lb">${x0.toFixed(1)}</text><text x="${W - pr}" y="${H - pb + 14}" class="lb" text-anchor="end">${x1.toFixed(1)}</text>
      <text x="${pl - 6}" y="${pt + 8}" class="lb" text-anchor="end">${y1.toFixed(1)}</text><text x="${pl - 6}" y="${H - pb}" class="lb" text-anchor="end">${y0.toFixed(1)}</text>${dots}</svg>
      <div class="sv2-dim">${esc(o.sl)}・${esc(o.note)}・紅＝Y 為正、綠＝Y 為負（也可讀 hover／表格數值）</div></div>`;
  }

  // ── 搜尋 ────────────────────────────────────────────────────────
  function searchResults(q) {
    q = q.trim().toLowerCase(); if (!q) return null;
    const terms = [q, ...(SYN[q.toUpperCase()] || SYN[q] || []).map((s) => s.toLowerCase())];
    const hit = (s) => terms.some((t) => s.includes(t));
    const cos = tax.companies.filter((c) => hit(c._q)).sort((a, b) => (a.code === q ? -1 : b.code === q ? 1 : (a.code.startsWith(q) ? -1 : 0) - (b.code.startsWith(q) ? -1 : 0))).slice(0, 8);
    const grps = tax.nodes.filter((n) => n.kind !== 'main_sector' ? (n.kind === 'product_group' || n.kind === 'product_family') && hit(n.label.toLowerCase()) : hit(n.label.toLowerCase())).slice(0, 8);
    const roleHits = [...new Set(tax.memberships.flatMap((m) => m.roles))].filter((r) => hit(r.toLowerCase())).slice(0, 3);
    return { cos, grps, roleHits };
  }
  function renderSearch() {
    const box = document.getElementById('sv2-sres'), inp = document.getElementById('sv2-q'); if (!box) return;
    const r = searchResults(inp.value);
    if (!r) { box.hidden = true; return; }
    const none = !r.cos.length && !r.grps.length;
    box.innerHTML = (r.grps.length ? '<div class="sv2-sh">族群</div>' + r.grps.map((n) => `<button role="option" data-sg="${n.id}"><b>${esc(n.label)}</b> <span class="sv2-dim">${n.kind === 'main_sector' ? '主產業' : n.kind === 'product_family' ? '分類群' : '產品族群'}</span></button>`).join('') : '') +
      (r.cos.length ? '<div class="sv2-sh">公司</div>' + r.cos.map((c) => `<button role="option" data-sc="${c.code}"><b>${c.code}</b> ${esc(c.name)} <span class="sv2-dim">${esc(c.products.slice(0, 2).map((p) => p.label).join('、'))}</span></button>`).join('') : '') +
      (r.roleHits.length ? '<div class="sv2-sh">角色（在族群內篩選）</div><div class="sv2-dim pad">' + r.roleHits.map(esc).join('、') + '</div>' : '') + (none ? '<div class="sv2-empty">找不到符合的公司或族群</div>' : '');
    box.hidden = false;
  }

  // ── 事件與 URL ──────────────────────────────────────────────────
  function toHash() {
    const p = new URLSearchParams();
    if (st.mode !== DEF.mode) p.set('mode', st.mode);
    if (st.level !== DEF.level) p.set('level', st.level);
    if (st.group) p.set('group', st.group);
    if (st.roles.length) p.set('roles', st.roles.join(','));
    if (st.scope !== DEF.scope) p.set('scope', st.scope);
    if (st.ev !== DEF.ev) p.set('evidence', st.ev);
    if (st.sortK !== DEF.sortK || st.sortD !== DEF.sortD) p.set('sort', st.sortK + ':' + st.sortD);
    if (st.co) p.set('selectedCompany', st.co);
    return '#sv2' + (p.toString() ? '?' + p.toString() : '');
  }
  function fromHash() {
    Object.assign(st, DEF, { roles: [] });
    const h = location.hash || ''; if (!h.startsWith('#sv2')) return;
    const p = new URLSearchParams(h.split('?')[1] || '');
    if (['main', 'product'].includes(p.get('mode'))) st.mode = p.get('mode');
    if (['family', 'group'].includes(p.get('level'))) st.level = p.get('level');
    st.group = p.get('group') || null;
    st.roles = (p.get('roles') || '').split(',').filter(Boolean);
    if (p.get('scope') === 'cb') st.scope = 'cb';
    if (p.get('evidence') === 'ref') st.ev = 'ref';
    const so = (p.get('sort') || '').split(':'); if (so[0] && ['label', 'm', 'cbCo', 'amt', 'share', 'delta', 'pct', 'cb', 'name'].includes(so[0])) { st.sortK = so[0]; st.sortD = so[1] === 'asc' ? 'asc' : 'desc'; }
    st.co = p.get('selectedCompany') || null;
    if (st.co && (!cmap || !cmap.has(st.co))) { if (cmap) { notice = '網址指定的公司不存在，已略過。'; } st.co = null; }
    if (st.group && cmap && !nmap.has(st.group) && st.group !== MAIN_NONE) { notice = '網址指定的分類已不存在（分類版本可能已更新），已回到總覽。'; st.group = null; st.roles = []; }
    if (st.group && nmap.has(st.group)) { const k = nmap.get(st.group).kind; st.mode = k === 'main_sector' ? 'main' : 'product'; } else if (st.group === MAIN_NONE) st.mode = 'main';
  }
  function sync(push) {
    if (popping) return;
    const h = toHash(); if (h === location.hash) return;
    try { (push ? history.pushState : history.replaceState).call(history, null, '', h); } catch (e) { location.hash = h; }
  }
  const go = (id, push = true) => { st.group = id || null; st.roles = []; st.tq = ''; st.co = null; if (id) { const n = nmap.get(id); if (n) { st.mode = n.kind === 'main_sector' ? 'main' : 'product'; if (n.parentId) st.fam = n.parentId; if (n.kind === 'product_family') st.fam = id; } else if (id === MAIN_NONE) st.mode = 'main'; } sync(push); render(); closeDrawer(); const sc = els.main && els.main.closest('.content'); if (sc) sc.scrollTop = 0; window.scrollTo(0, 0); };
  const closeDrawer = () => { const s = document.getElementById('filter-panel'); if (s) s.classList.remove('mobile-open'); const b = document.getElementById('mobile-filter-backdrop'); if (b) b.classList.remove('show'); };
  function openCo(code) { lastFocus = code; st.co = code; sync(true); refreshAside(); }
  function closeCo() { const code = st.co; st.co = null; sync(false); refreshAside(); if (code) { const el = els.main.querySelector(`[data-co="${CSS.escape(code)}"]`); if (el) el.focus(); } }
  function refreshAside() {
    const a = document.getElementById('sv2-aside'), bd = document.getElementById('sv2-bd'); if (!a) return render();
    a.hidden = !st.co; if (bd) bd.hidden = !st.co; a.innerHTML = st.co ? renderAside() : '';
    els.main.querySelectorAll('.sv2-row[data-co]').forEach((r) => r.classList.toggle('sel', r.dataset.co === st.co));
    wireAside(); if (st.co) { const x = document.getElementById('sv2-close'); if (x) x.focus({ preventScroll: true }); }
  }
  function wireAside() {
    const x = document.getElementById('sv2-close'); if (x) x.onclick = closeCo;
    const o = document.getElementById('sv2-open'); if (o) o.onclick = () => { if (opts.openStock) opts.openStock(st.co); };
    const a = document.getElementById('sv2-aside'); if (a) a.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => go(b.dataset.go); });
  }
  const act = (e, fn) => { if (e.type === 'click' || e.key === 'Enter' || e.key === ' ') { if (e.type !== 'click') e.preventDefault(); fn(); } };
  function wire() {
    const M = els.main, S = els.side, q = (sel, f) => M.querySelectorAll(sel).forEach(f);
    q('[data-go]', (el) => { ['click', 'keydown'].forEach((ev) => el.addEventListener(ev, (e) => { if (e.target.closest('a') && ev === 'keydown') return; act(e, () => { e.preventDefault(); go(el.dataset.go); }); })); });
    q('[data-co]', (el) => { ['click', 'keydown'].forEach((ev) => el.addEventListener(ev, (e) => act(e, () => openCo(el.dataset.co)))); });
    q('[data-sort]', (el) => { ['click', 'keydown'].forEach((ev) => el.addEventListener(ev, (e) => act(e, () => { const k = el.dataset.sort; if (st.sortK === k) st.sortD = st.sortD === 'asc' ? 'desc' : 'asc'; else { st.sortK = k; st.sortD = k === 'label' || k === 'name' ? 'asc' : 'desc'; } sync(false); render(); }))); });
    q('[data-level]', (el) => { el.onclick = () => { st.level = el.dataset.level; sync(false); render(); }; });
    q('[data-view]', (el) => { el.onclick = () => { st.view = el.dataset.view; render(); }; });
    q('[data-mview]', (el) => { el.onclick = () => { st.mview = el.dataset.mview; render(); }; });
    q('[data-role]', (el) => { el.onclick = () => { const r = el.dataset.role; if (!r) st.roles = []; else st.roles = st.roles.includes(r) ? st.roles.filter((x) => x !== r) : st.roles.concat(r); sync(false); render(); }; });
    const sc = document.getElementById('sv2-scope'), ev = document.getElementById('sv2-ev');
    sc.onchange = () => { st.scope = sc.value; sync(false); render(); };
    ev.onchange = () => { st.ev = ev.value; sync(false); render(); };
    document.getElementById('sv2-reset').onclick = () => { Object.assign(st, { roles: [], scope: 'all', ev: 'conf', tq: '', cq: '', co: null, group: null, level: 'family', sortK: 'amt', sortD: 'desc' }); sync(true); render(); };
    const cat = document.getElementById('sv2-cat'); if (cat) cat.onclick = () => App.toggleMobileFilter();
    const def = document.getElementById('sv2-def'); if (def) def.onclick = () => { const b = document.getElementById('sv2-defbox'); b.hidden = !b.hidden; def.setAttribute('aria-expanded', String(!b.hidden)); };
    const tq = document.getElementById('sv2-tq'); if (tq) tq.oninput = () => { st.tq = tq.value; clearTimeout(tq._t); tq._t = setTimeout(() => { const pos = tq.selectionStart; render(); const n = document.getElementById('sv2-tq'); n.focus(); n.setSelectionRange(pos, pos); }, 200); };
    const gq = document.getElementById('sv2-q');
    gq.oninput = () => { clearTimeout(gq._t); gq._t = setTimeout(renderSearch, 200); };
    gq.onkeydown = (e) => { if (e.key === 'Enter') { const f = document.querySelector('#sv2-sres button'); if (f) f.click(); } if (e.key === 'Escape') document.getElementById('sv2-sres').hidden = true; };
    document.getElementById('sv2-sres').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.sg) go(b.dataset.sg); else if (b.dataset.sc) { const code = b.dataset.sc; if (!st.group || !(memByCo[code] || []).some((m) => leafIds(st.group).includes(m.groupId))) { const best = (memByCo[code] || []).slice().sort((a, b2) => (a.assignmentStatus === 'confirmed' ? 0 : 1) - (b2.assignmentStatus === 'confirmed' ? 0 : 1))[0]; st.group = best ? best.groupId : null; if (best) { st.mode = 'product'; st.fam = nmap.get(best.groupId).parentId; } st.roles = []; st.co = code; sync(true); render(); } else openCo(code); } };
    document.getElementById('sv2-bd').onclick = closeCo;
    wireAside();
    // 側欄 (在 filter-panel)
    S.querySelectorAll('[data-mode]').forEach((el) => { el.onclick = () => { st.mode = el.dataset.mode; st.group = null; st.roles = []; st.co = null; sync(true); render(); }; });
    S.querySelectorAll('[data-fam]').forEach((el) => { el.onclick = () => { const id = el.dataset.fam; if (st.fam === id && st.group !== id) { st.fam = null; renderSide(); wireSide(); } else { st.fam = id; go(id); } }; });
    wireSide();
  }
  function wireSide() {
    els.side.querySelectorAll('[data-go]').forEach((el) => { el.onclick = () => go(el.dataset.go); });
    els.side.querySelectorAll('[data-mode]').forEach((el) => { el.onclick = () => { st.mode = el.dataset.mode; st.group = null; st.roles = []; st.co = null; sync(true); render(); }; });
    els.side.querySelectorAll('[data-fam]').forEach((el) => { el.onclick = () => { const id = el.dataset.fam; if (st.fam === id && st.group !== id) { st.fam = null; renderSide(); wireSide(); } else { st.fam = id; go(id); } }; });
    const cq = document.getElementById('sv2-cq'); if (cq) cq.oninput = () => { st.cq = cq.value; clearTimeout(cq._t); cq._t = setTimeout(() => { const pos = cq.selectionStart; renderSide(); wireSide(); const n = document.getElementById('sv2-cq'); n.focus(); n.setSelectionRange(pos, pos); }, 200); };
  }
  function onKey(e) { if (e.key === 'Escape' && st.co && els.main && els.main.isConnected && document.getElementById('sv2-aside')) closeCo(); }
  function onPop() { if (!(location.hash || '').startsWith('#sv2') || !tax) return; popping = true; fromHash(); render(); popping = false; }

  function mount(sideId, mainId, o) {
    opts = o || {};
    els = { side: document.getElementById(sideId), main: document.getElementById(mainId) };
    document.body.classList.add('sv2-active');
    document.removeEventListener('keydown', onKey); document.addEventListener('keydown', onKey);
    window.removeEventListener('popstate', onPop); window.addEventListener('popstate', onPop);
    window.removeEventListener('hashchange', onPop); window.addEventListener('hashchange', onPop);
    fromHash(); sync(false); render();
  }
  function leave() {
    document.body.classList.remove('sv2-active');
    document.removeEventListener('keydown', onKey); window.removeEventListener('popstate', onPop); window.removeEventListener('hashchange', onPop);
    if ((location.hash || '').startsWith('#sv2')) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } }
  }
  function getStats() { return { asOf: mkt ? mkt.asOf : '', cv: tax ? tax.manifest.classificationVersion : '', companies: tax ? tax.manifest.companyCount : 0, quote: !!mkt }; }
  return { loadData, mount, leave, getStats, _debug: () => ({ st, tax, mkt, agg, groupMembers, universe }) };
})();
