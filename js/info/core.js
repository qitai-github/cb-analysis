/* 資訊整合系統 — 核心: 資料載入 / 狀態 / 工具 */
(function () {
  'use strict';
  const IS = (window.IS = window.IS || {});
  const BASE = 'data/info/';

  // ── 工具 ────────────────────────────────────────────────
  const U = (IS.U = {
    esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    fmt(v, d = 2) {
      if (v == null || !isFinite(v)) return '—';
      return Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    },
    int(v) { return v == null || !isFinite(v) ? '—' : Math.round(v).toLocaleString('en-US'); },
    sgn(v, d = 2, suf = '') {
      if (v == null || !isFinite(v)) return '—';
      const s = U.fmt(Math.abs(v), d);
      return (v > 0 ? '+' : v < 0 ? '-' : '') + s + suf;
    },
    pct(v, d = 2) { return v == null || !isFinite(v) ? '—' : U.sgn(v * 100, d, '%'); },
    cls(v) { return v == null || !isFinite(v) || v === 0 ? '' : v > 0 ? 'up' : 'down'; },
    ymd(d) { return d ? `${d.slice(0, 4)}/${d.slice(4, 6)}/${d.slice(6, 8)}` : '—'; },
    ymdDash(d) { return d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : '—'; },
    md(d) { return d ? `${+d.slice(4, 6)}/${+d.slice(6, 8)}` : ''; },
    weekday(d) { return d ? '週' + '日一二三四五六'[new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)).getDay()] : ''; },
    sum(a) { let s = 0; for (const x of a) if (x != null) s += x; return s; },
    mean(a) { const b = a.filter((x) => x != null && isFinite(x)); return b.length ? b.reduce((s, x) => s + x, 0) / b.length : null; },
    $(sel, root = document) { return root.querySelector(sel); },
    $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); },
    h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; },
    toast(msg, ms = 1800) {
      const el = document.getElementById('is-toast');
      el.textContent = msg; el.hidden = false;
      clearTimeout(U._tt); U._tt = setTimeout(() => (el.hidden = true), ms);
    },
    ls(key, val) {
      if (val === undefined) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
      try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* quota */ }
    },
    sortBy(arr, key, dir) {
      const f = typeof key === 'function' ? key : (x) => x[key];
      return arr.sort((a, b) => {
        const x = f(a), y = f(b);
        if (x == null && y == null) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        if (typeof x === 'string') return dir * x.localeCompare(y, 'zh-Hant');
        return dir * (x - y);
      });
    },
  });

  // ── 線條圖示 (lucide 風格 24×24 stroke) ─────────────────
  const ICONS = {
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54z" fill="currentColor"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
    star: '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
    bars: '<path d="M6 20V12M12 20V4M18 20v-6" stroke-width="3.2"/>',
    trend: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    swap: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
    news: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8M15 18h-5M10 6h8v4h-8z"/>',
    monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    bank: '<path d="M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l9 5H3z"/>',
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    file: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    coins: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.66 3.58 3 8 3s8-1.34 8-3V6M4 12v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/>',
    pct: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9h.01M15 15h.01"/>',
    candle: '<path d="M6 3v4M6 17v4M18 3v6M18 19v2"/><rect x="4" y="7" width="4" height="10" rx="1"/><rect x="16" y="9" width="4" height="10" rx="1"/>',
    ruler: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0z"/><path d="m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2"/>',
    line: '<path d="M4 20 20 4"/>',
    hline: '<path d="M3 12h18"/>',
    copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    pin: '<path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    growth: '<path d="M3 3v18h18"/><path d="M7 16v-3M12 16V9M17 16V5"/>',
  };
  IS.ico = (name, size = 16, cls = '') => `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;

  // ── 資料 ────────────────────────────────────────────────
  const D = (IS.D = {
    idx: null, ind: null, market: null, us: null, holders: null, fund: null, rev: null,
    profile: null, mcost: null, company: null,
    shards: {},        // month -> {px, ch}
    dates: [],         // 已載入月份串起來的交易日
    S: {},             // code -> 平行陣列 (對齊 dates)
    names: {}, mk: {},
    _p: {},
  });

  async function getJSON(path, opt) {
    const r = await fetch(BASE + path + (opt && opt.bust ? `?t=${Date.now()}` : ''), { cache: opt && opt.cache || 'default' });
    if (!r.ok) throw new Error(`${path} ${r.status}`);
    return r.json();
  }
  D.get = function (key, path, opt) {
    if (!D._p[key]) D._p[key] = getJSON(path, opt).then((j) => (D[key] = j)).catch((e) => { console.warn(e); D[key] = null; delete D._p[key]; return null; });
    return D._p[key];
  };

  D.loadFund = () => Promise.all([D.get('fund', 'fundamentals.json'), D.get('capex', 'capex.json')]);

  D.init = async function () {
    const [idx] = await Promise.all([getJSON('hist/index.json', { cache: 'no-cache' }), D.get('ind', 'industry.json'), D.get('market', 'market.json', { cache: 'no-cache' })]);
    D.idx = idx;
    await D.ensureMonths(3);
    D.get('holders', 'holders.json');
    D.get('mcost', 'margin_cost.json');
    D.get('profile', 'profile.json');
  };

  /** 確保至少載入最近 n 個月 (技術面/K 線要 14+ 個月) */
  D.ensureMonths = async function (n) {
    const months = D.idx.months.slice(-n);
    const need = months.filter((m) => !D.shards[m]);
    if (!need.length) return false;
    const last = D.idx.months[D.idx.months.length - 1];
    await Promise.all(need.map(async (m) => {
      const opt = m === last ? { cache: 'no-cache' } : {};
      const [px, ch] = await Promise.all([getJSON(`hist/px_${m}.json`, opt), getJSON(`hist/ch_${m}.json`, opt)]);
      D.shards[m] = { px, ch };
    }));
    D.rebuild();
    return true;
  };
  D.loadedMonths = () => Object.keys(D.shards).length;

  /** 月分片 → 每檔平行陣列 */
  D.rebuild = function () {
    const keepDate = D.dates && D.dates.length ? D.dates[IS.state.i] : null;
    const months = Object.keys(D.shards).sort();
    const dates = [];
    const S = {};
    const instOk = [], marginOk = [];
    months.forEach((m) => {
      const { px, ch } = D.shards[m];
      const base = dates.length, n = px.dates.length;
      dates.push(...px.dates);
      const chIdx = {};
      ch.dates.forEach((d, j) => (chIdx[d] = j));
      px.dates.forEach((d) => { const j = chIdx[d]; instOk.push(j != null && ch.inst[j]); marginOk.push(j != null && ch.margin[j]); });
      for (const code in px.s) {
        D.names[code] = px.names[code] || D.names[code];
        D.mk[code] = px.mk[code] || D.mk[code];
        let s = S[code];
        if (!s) s = S[code] = mkSeries(base);
        const rows = px.s[code];
        const crow = ch.s[code];
        for (let i = 0; i < n; i++) {
          const r = rows[i];
          s.o.push(r ? r[0] : null); s.h.push(r ? r[1] : null); s.l.push(r ? r[2] : null);
          s.c.push(r ? r[3] : null); s.v.push(r ? r[4] : null); s.amt.push(r ? r[5] : null);
          const j = chIdx[px.dates[i]];
          const q = crow && j != null ? crow[j] : null;
          s.f.push(q ? q[0] : null); s.t.push(q ? q[1] : null); s.d.push(q ? q[2] : null);
          s.mb.push(q ? q[3] : null); s.ms.push(q ? q[4] : null); s.mr.push(q ? q[5] : null);
          s.mbal.push(q ? q[6] : null); s.sbal.push(q ? q[7] : null);
        }
      }
      for (const code in S) { const s = S[code]; while (s.c.length < base + n) padSeries(s); }
    });
    // forward-filled close
    for (const code in S) {
      const s = S[code];
      let last = null;
      s.cf = s.c.map((x) => (x != null ? (last = x) : last));
    }
    D.dates = dates; D.S = S; D.instOk = instOk; D.marginOk = marginOk;
    D.dateIdx = {}; dates.forEach((d, i) => (D.dateIdx[d] = i));
    // 大盤對齊
    const M = D.market;
    const mi = {}; if (M) M.dates.forEach((d, i) => (mi[d] = i));
    D.taiex = dates.map((d) => (M && mi[d] != null && M.taiex[mi[d]] ? M.taiex[mi[d]][3] : null));
    D.tpex = dates.map((d) => (M && mi[d] != null && M.tpex[mi[d]] ? M.tpex[mi[d]][3] : null));
    IS.M && IS.M.clear();
    if (keepDate && D.dateIdx[keepDate] != null) IS.state.i = D.dateIdx[keepDate];
  };
  const FIELDS = ['o', 'h', 'l', 'c', 'v', 'amt', 'f', 't', 'd', 'mb', 'ms', 'mr', 'mbal', 'sbal'];
  function mkSeries(base) { const s = {}; FIELDS.forEach((k) => (s[k] = new Array(base).fill(null))); return s; }
  function padSeries(s) { FIELDS.forEach((k) => s[k].push(null)); }

  /** 依日期需要的回看長度,確保月份夠 */
  D.ensureFor = async function (i, lookback) {
    while (i - lookback < 0 && D.loadedMonths() < D.idx.months.length) {
      const d = D.dates[i];
      await D.ensureMonths(D.loadedMonths() + 1);
      i = D.dateIdx[d];
    }
    return i;
  };

  D.name = (code) => (D.ind && D.ind.stocks[code] && D.ind.stocks[code].n) || D.names[code] || code;
  D.subOf = (code) => (D.ind && D.ind.stocks[code] ? D.ind.subs[D.ind.stocks[code].s] : null);
  D.mainOf = (code) => { const s = D.subOf(code); return s ? D.ind.mains.find((m) => m.id === s.main) : null; };
  D.mainById = (id) => D.ind.mains.find((m) => m.id === id);
  D.mainNo = (id) => { const k = D.ind.mains.findIndex((m) => m.id === id); return k + 1; };
  D.marketLabel = (code) => {
    const s = D.ind && D.ind.stocks[code];
    if (s && s.m) return s.m;
    return D.mk[code] === 'O' ? '上櫃' : D.mk[code] === 'T' ? '上市' : '';
  };

  // ── 全域狀態 ────────────────────────────────────────────
  IS.state = { i: 0, page: 'watchlist' };
  IS.curDate = () => D.dates[IS.state.i];

  // ── 自選清單 (localStorage) ─────────────────────────────
  const WL_KEY = 'is_watchlists_v1';
  const WL = (IS.WL = {
    data() {
      let d = U.ls(WL_KEY);
      if (!d || !d.lists) {
        d = { lists: [{ id: 'l1', name: '清單 1', codes: [] }, { id: 'l2', name: '清單 2', codes: [] }, { id: 'l3', name: '清單 3', codes: [] }], active: 'l1' };
        U.ls(WL_KEY, d);
      }
      return d;
    },
    save(d) { U.ls(WL_KEY, d); document.dispatchEvent(new CustomEvent('wl-change')); },
    active() { const d = WL.data(); return d.lists.find((l) => l.id === d.active) || d.lists[0]; },
    has(code) { return WL.data().lists.some((l) => l.codes.includes(code)); },
    toggle(code, listId) {
      const d = WL.data();
      const l = d.lists.find((x) => x.id === (listId || d.active)) || d.lists[0];
      const k = l.codes.indexOf(code);
      if (k >= 0) l.codes.splice(k, 1); else l.codes.push(code);
      WL.save(d);
      U.toast(k >= 0 ? `已從「${l.name}」移除 ${code}` : `已加入「${l.name}」：${code} ${D.name(code)}`);
      return k < 0;
    },
    remove(code) { const d = WL.data(); d.lists.forEach((l) => (l.codes = l.codes.filter((c) => c !== code))); WL.save(d); },
    /** 參考站 ☆ 小選單:「加入自選清單」勾選要放進哪幾張清單,可直接新增清單 */
    pop(anchor, code, onChange) {
      const old = document.querySelector('.wl-pop'); if (old) { const same = old._code === code && old._anchor === anchor; old.remove(); if (same) return; }
      const el = document.createElement('div'); el.className = 'wl-pop'; el._code = code; el._anchor = anchor;
      const paint = () => {
        const d = WL.data();
        el.innerHTML = `<div class="t">加入自選清單</div>${d.lists.map((l) => `<label class="${l.codes.includes(code) ? 'on' : ''}"><input type="checkbox" data-l="${l.id}" ${l.codes.includes(code) ? 'checked' : ''}>${U.esc(l.name)}</label>`).join('')}
          <button class="add" data-new>＋ 新增自選清單</button>`;
        U.$$('input', el).forEach((x) => (x.onchange = () => {
          const dd = WL.data(); const l = dd.lists.find((y) => y.id === x.dataset.l);
          if (x.checked) { if (!l.codes.includes(code)) l.codes.push(code); } else l.codes = l.codes.filter((c) => c !== code);
          WL.save(dd); U.toast(x.checked ? `已加入「${l.name}」：${code} ${D.name(code)}` : `已從「${l.name}」移除 ${code}`);
          paint(); done();
        }));
        el.querySelector('[data-new]').onclick = () => {
          const dd = WL.data(); const name = prompt('清單名稱', `清單 ${dd.lists.length + 1}`); if (!name) return;
          dd.lists.push({ id: 'l' + Date.now(), name, codes: [code] }); WL.save(dd); U.toast(`已建立「${name}」並加入 ${code}`); paint(); done();
        };
      };
      const done = () => { const on = WL.has(code); anchor.classList.toggle('on', on); if (onChange) onChange(on); };
      paint();
      document.body.appendChild(el);
      const r = anchor.getBoundingClientRect();
      el.style.left = Math.min(window.innerWidth - el.offsetWidth - 8, r.left + window.scrollX) + 'px';
      el.style.top = r.bottom + window.scrollY + 6 + 'px';
      const off = (e) => { if (!el.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) { el.remove(); document.removeEventListener('mousedown', off, true); } };
      setTimeout(() => document.addEventListener('mousedown', off, true), 0);
    },
  });

  // ── 搜尋 ────────────────────────────────────────────────
  IS.searchIndex = function (q, limit = 12) {
    q = (q || '').trim();
    if (!q) return { stocks: [], subs: [] };
    const ql = q.toLowerCase();
    const stocks = [];
    const seen = new Set();
    const pool = Object.keys(D.S);
    for (const code of pool) {
      const n = D.name(code);
      if (code.startsWith(q) || n.includes(q)) { stocks.push(code); seen.add(code); }
      if (stocks.length >= limit) break;
    }
    const subs = D.ind ? D.ind.subs.filter((s) => s.name.toLowerCase().includes(ql)).slice(0, 8) : [];
    return { stocks, subs };
  };

  // ── modal ───────────────────────────────────────────────
  IS.modal = {
    open(html, which = 1, cls = '') {
      const mask = document.getElementById(which === 1 ? 'is-modal-mask' : 'is-modal2-mask');
      const box = document.getElementById(which === 1 ? 'is-modal' : 'is-modal2');
      // 每次開都還原成原始 class (避免上一個彈窗設的 class 殘留,例如子產業彈窗的 .sp)
      if (box.dataset.base == null) box.dataset.base = box.className;
      box.className = box.dataset.base + (cls ? ' ' + cls : '');
      box.innerHTML = html; mask.hidden = false;
      document.body.style.overflow = 'hidden';
      return box;
    },
    close(which = 1) {
      const mask = document.getElementById(which === 1 ? 'is-modal-mask' : 'is-modal2-mask');
      mask.hidden = true;
      if (document.getElementById('is-modal-mask').hidden && document.getElementById('is-modal2-mask').hidden) document.body.style.overflow = '';
      document.dispatchEvent(new CustomEvent('modal-close', { detail: which }));
    },
  };

  /** 可排序表格: cols=[{k,label,cls,fmt(row)->html,sort(row)->value}] */
  IS.table = function (el, rows, cols, opt = {}) {
    const st = el._sort || (el._sort = { k: opt.sortKey || null, dir: opt.sortDir || -1, user: false });
    const SI = '<svg class="si" width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13V3M2.5 5.5 5 3l2.5 2.5M11 3v10M8.5 10.5 11 13l2.5-2.5"/></svg>';
    function draw() {
      const col = cols.find((c) => c.k === st.k);
      if (col) U.sortBy(rows, col.sort || ((r) => r[col.k]), st.dir);
      // sortIcons: 參考站每個可排序欄名後都有 ⇅;使用者點過才換成 ▲▼
      const mark = (c) => (opt.sortIcons ? (c.nosort ? '' : st.user && st.k === c.k ? `<span class="ar">${st.dir > 0 ? '▲' : '▼'}</span>` : SI) : st.k === c.k ? `<span class="ar">${st.dir > 0 ? '▲' : '▼'}</span>` : '');
      const head = cols.map((c) => `<th class="${c.cls || ''}" data-k="${c.k}">${c.label}${mark(c)}</th>`).join('');
      const body = rows.map((r, i) => `<tr class="${opt.onRow ? 'click' : ''}" data-i="${i}">${cols.map((c) => `<td class="${c.cls || ''} ${c.tdCls ? c.tdCls(r) : ''}">${c.fmt ? c.fmt(r, i) : U.esc(r[c.k])}</td>`).join('')}</tr>`).join('');
      el.innerHTML = `<div class="tb-wrap" style="${opt.maxH ? `max-height:${opt.maxH}` : ''}"><table class="tb"><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}" class="c muted" style="padding:28px">${opt.empty || '沒有資料'}</td></tr>`}</tbody></table></div>`;
      U.$$('th', el).forEach((th) => th.addEventListener('click', () => {
        const k = th.dataset.k; const c = cols.find((x) => x.k === k);
        if (c && c.nosort) return;
        if (st.k === k && st.user) st.dir = -st.dir; else { st.k = k; st.dir = c && c.dir0 ? c.dir0 : -1; }
        st.user = true;
        draw();
      }));
      if (opt.onRow) U.$$('tbody tr', el).forEach((tr) => tr.addEventListener('click', (e) => {
        if (e.target.closest('[data-stop]')) return;
        const r = rows[+tr.dataset.i]; if (r) opt.onRow(r, e);
      }));
      opt.after && opt.after(el, rows);
    }
    draw();
    return { redraw: draw };
  };
})();
