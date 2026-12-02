/* 資訊整合系統 — 指標計算 (全部在前端由月分片即時算,可回看歷史日期) */
(function () {
  'use strict';
  const IS = window.IS, D = IS.D, U = IS.U;
  const cache = {};
  const M = (IS.M = {
    clear() { for (const k in cache) delete cache[k]; },
    PERIODS: [1, 5, 10, 20],
  });

  // ── 個股 ────────────────────────────────────────────────
  M.ret = function (code, i, n) {
    const s = D.S[code];
    if (!s || i - n < 0) return null;
    const a = s.cf[i], b = s.cf[i - n];
    if (a == null || !b) return null;
    // 實測對齊參考站: 當日漲跌先四捨五入到 0.01% 再平均;N 日漲跌不四捨五入 (兩者各自最貼近)
    return n === 1 ? Math.round((a / b - 1) * 10000) / 10000 : a / b - 1;
  };
  M.mktRet = function (i, n, which = 'taiex') {
    const a = D[which][i], b = D[which][i - n];
    return a && b ? a / b - 1 : null;
  };
  /** 法人買賣超金額 (億) — kind: all|f|t|d */
  M.instDay = function (code, j, kind = 'all') {
    if (!D.instOk[j]) return null;
    const s = D.S[code];
    if (!s) return null;
    const c = s.cf[j];
    if (!c) return 0;
    let lots;
    if (kind === 'all') lots = (s.f[j] || 0) + (s.t[j] || 0) + (s.d[j] || 0);
    else lots = s[kind][j] || 0;
    return lots * 1000 * c / 1e8;
  };
  M.instSum = function (code, i, n, kind = 'all') {
    if (i - n + 1 < 0) return null;
    let sum = 0, ok = 0;
    for (let j = i - n + 1; j <= i; j++) { const v = M.instDay(code, j, kind); if (v != null) { sum += v; ok++; } }
    return ok ? sum : null;
  };
  M.instLots = function (code, i, n) {
    const s = D.S[code]; if (!s) return null;
    let sum = 0;
    for (let j = Math.max(0, i - n + 1); j <= i; j++) sum += (s.f[j] || 0) + (s.t[j] || 0) + (s.d[j] || 0);
    return sum;
  };
  /** 連續買賣超天數 (由 daily 函式算): 買 +n / 賣 -n */
  M.streakOf = function (daily, i, max = 120) {
    let n = 0, sign = 0;
    for (let j = i; j >= 0 && j > i - max; j--) {
      const v = daily(j);
      if (v == null) { if (j === i) continue; break; }
      const sg = v > 0 ? 1 : v < 0 ? -1 : 0;
      if (!sg) break;
      if (!sign) sign = sg;
      if (sg !== sign) break;
      n++;
    }
    return sign * n;
  };
  M.stock = function (code, i) {
    const key = `s${i}`;
    const c0 = cache[key] || (cache[key] = {});
    if (c0[code]) return c0[code];
    const s = D.S[code];
    if (!s) return null;
    const o = { code, c: s.cf[i], traded: s.c[i] != null, vol: s.v[i], amt: s.amt[i] != null ? s.amt[i] / 1e4 : null };
    for (const n of M.PERIODS) o['r' + n] = M.ret(code, i, n);
    o.i1 = M.instSum(code, i, 1); o.i5 = M.instSum(code, i, 5); o.i10 = M.instSum(code, i, 10); o.i20 = M.instSum(code, i, 20);
    o.f5 = M.instSum(code, i, 5, 'f'); o.t5 = M.instSum(code, i, 5, 't'); o.d5 = M.instSum(code, i, 5, 'd');
    o.avg5 = o.i5 != null ? o.i5 / 5 : null; o.avg20 = o.i20 != null ? o.i20 / 20 : null;
    o.power = o.avg5 != null && o.avg20 != null ? o.avg5 - o.avg20 : null;
    o.streak = D.instOk[i] ? M.streakOf((j) => M.instDay(code, j), i) : null;
    o.mbal = D.marginOk[i] ? s.mbal[i] : null;
    const j5 = i - 5;
    o.m5 = D.marginOk[i] && j5 >= 0 && s.mbal[i] != null && s.mbal[j5] != null ? (s.mbal[i] - s.mbal[j5]) * 1000 * (s.cf[i] || 0) / 1e8 : null;
    o.flowTag = M.flowTag(o.avg5, o.avg20, o.power);
    c0[code] = o;
    return o;
  };
  M.flowTag = function (a5, a20, p) {
    if (a5 == null || p == null) return null;
    // full: 個股頁用的完整說法 (參考站「加速流出（由買轉賣）」)
    if (a5 > 0 && p > 0) return { dir: 1, label: a20 < 0 ? '由賣轉買' : '加速流入', full: a20 < 0 ? '加速流入（由賣轉買）' : '加速流入' };
    if (a5 < 0 && p < 0) return { dir: -1, label: a20 > 0 ? '由買轉賣' : '加速流出', full: a20 > 0 ? '加速流出（由買轉賣）' : '加速流出' };
    return { dir: 0, label: a5 > 0 ? '流入放緩' : '流出放緩' };
  };

  // ── 子產業 ──────────────────────────────────────────────
  M.subs = function (i) {
    const key = `sub${i}`;
    if (cache[key]) return cache[key];
    const out = D.ind.subs.map((sub) => {
      const codes = sub.codes.filter((c) => D.S[c]);
      const o = { sub, i: sub.i, name: sub.name, main: sub.main, n: sub.codes.length, codes };
      for (const n of M.PERIODS) o['r' + n] = U.mean(codes.map((c) => M.ret(c, i, n)));
      const daily = (j) => { if (!D.instOk[j]) return null; let s = 0; for (const c of codes) s += M.instDay(c, j) || 0; return s; };
      const sumN = (n) => { if (i - n + 1 < 0) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += daily(j) || 0; return s; };
      o.i1 = sumN(1); o.i5 = sumN(5); o.i10 = sumN(10); o.i20 = sumN(20);
      o.avg5 = o.i5 != null ? o.i5 / 5 : null; o.avg20 = o.i20 != null ? o.i20 / 20 : null;
      o.power = o.avg5 != null && o.avg20 != null ? o.avg5 - o.avg20 : null;
      o.streak = D.instOk[i] ? M.streakOf(daily, i) : null;
      o.f5 = U.sum(codes.map((c) => M.instSum(c, i, 5, 'f')));
      o.t5 = U.sum(codes.map((c) => M.instSum(c, i, 5, 't')));
      o.m5 = D.marginOk[i] ? U.sum(codes.map((c) => M.stock(c, i).m5)) : null;
      o.flowTag = M.flowTag(o.avg5, o.avg20, o.power);
      return o;
    });
    cache[key] = out;
    return out;
  };
  M.lead = function (vals, bases, periods) {
    let k = 0;
    periods.forEach((n) => { const v = vals['r' + n]; if (v != null && bases.every((b) => b['r' + n] != null && v > b['r' + n])) k++; });
    return k;
  };
  M.mktObj = function (i) {
    const o = {};
    M.PERIODS.forEach((n) => (o['r' + n] = M.mktRet(i, n)));
    return o;
  };

  // ── 大戶 (集保週資料) ────────────────────────────────────
  M.holder = function (code, date) {
    const H = D.holders;
    if (!H || !H.s[code]) return null;
    let k = -1;
    for (let j = H.dates.length - 1; j >= 0; j--) if (H.dates[j] <= date) { k = j; break; }
    if (k < 0) return null;
    const rows = H.s[code];
    const r = rows[k];
    if (!r) return null;
    const prev = (j) => { for (let x = j - 1; x >= 0; x--) if (rows[x]) return x; return -1; };
    const pk = prev(k);
    const streak = (f) => {
      let n = 0, sign = 0, j = k;
      while (j >= 0) {
        const p = prev(j);
        if (p < 0 || !rows[j] || !rows[p]) break;
        const dlt = rows[j][f] - rows[p][f];
        const sg = dlt > 0.0001 ? 1 : dlt < -0.0001 ? -1 : 0;
        if (!sg || (sign && sg !== sign)) break;
        sign = sg; n++; j = p;
      }
      return sign * n;
    };
    const chgN = (f, w) => { let j = k; for (let t = 0; t < w; t++) { const p = prev(j); if (p < 0) return null; j = p; } return rows[k][f] - rows[j][f]; };
    return {
      date: H.dates[k], p400: r[0], p1000: r[1], people: r[2], lots: r[3],
      d400: pk >= 0 ? r[0] - rows[pk][0] : null, d1000: pk >= 0 ? r[1] - rows[pk][1] : null,
      s400: streak(0), s1000: streak(1), chg: chgN,
    };
  };
  M.holderTags = function (code, date) {
    const h = M.holder(code, date);
    if (!h) return [];
    const out = [];
    // 實心徽章: 本週大戶比例變動 ≥ 1 個百分點 (參考站「400張大戶⬇」;門檻為推定)
    // 外框標籤: 連續 N 週增持/減持 (N ≥ 3)
    [['400', h.s400, h.d400], ['1000', h.s1000, h.d1000]].forEach(([k, s, d]) => {
      if (d != null && Math.abs(d) >= 1) out.push({ text: `${k} 張大戶${d > 0 ? '⬆' : '⬇'}`, dir: d > 0 ? 1 : -1, solid: true });
      if (Math.abs(s) >= 3) out.push({ text: `${k} 張連續 ${Math.abs(s)} 週${s > 0 ? '增持' : '減持'}`, dir: s > 0 ? 1 : -1 });
    });
    return out;
  };
  M.tagsHtml = (code, date) => M.holderTags(code, date).map((t) => `<span class="htag ${t.solid ? 'solid' : ''} ${t.dir > 0 ? 'up' : 'down'}">${t.text}</span>`).join(' ');

  // ── 個股融資維持率 (pipeline 重播平均成本) ────────────────
  M.mratio = function (code, date) {
    const C = D.mcost;
    if (!C || !C.s[code]) return null;
    let k = -1;
    for (let j = C.dates.length - 1; j >= 0; j--) if (C.dates[j] <= date) { k = j; break; }
    const r = k >= 0 ? C.s[code][k] : null;
    return r ? { date: C.dates[k], ratio: r[0], cost: r[1], dist: 1 - 130 / r[0] } : null;
  };

  // ── 財報 ────────────────────────────────────────────────
  const FI = {};
  M.fund = function (code) {
    const F = D.fund;
    if (!F) return null;
    if (FI[code] !== undefined) return FI[code];
    const rows = F.s[code];
    if (!rows) return (FI[code] = null);
    const f = {}; F.f.forEach((k, j) => (f[k] = j));
    const flow = ['rev', 'cost', 'gp', 'opex', 'op', 'ni', 'nip', 'eps', 'ocf', 'icf', 'fcf'];
    // 資本支出 (累計) / 合約負債 (季底) 來自 capex.json (FinMind)
    const CX = D.capex && D.capex.s[code] ? D.capex : null;
    const cxAt = (q) => { if (!CX) return null; const k = CX.q.indexOf(q); return k >= 0 ? CX.s[code][k] : null; };
    const Q = {};   // 'YYYYQn' -> 單季值
    const Y = {};   // year -> 年度值 (Q4 累計)
    F.q.forEach((q, k) => {
      const r = rows[k]; if (!r) return;
      const y = +q.slice(0, 4), s = +q.slice(5);
      const v = {};
      for (const key of F.f) v[key] = r[f[key]];
      const cx = cxAt(q);
      v.capex = cx ? cx[0] : null; v.contract = cx ? cx[1] : null;
      const single = Object.assign({}, v);
      if (s > 1) {
        const pk = F.q.indexOf(`${y}Q${s - 1}`);
        const p = pk >= 0 ? rows[pk] : null;
        for (const key of flow) single[key] = p && v[key] != null && p[f[key]] != null ? v[key] - p[f[key]] : (s > 1 ? null : v[key]);
        const pc = cxAt(`${y}Q${s - 1}`);
        single.capex = v.capex != null && pc && pc[0] != null ? v.capex - pc[0] : null;
      }
      Q[q] = single;
      if (s === 4) Y[y] = v;
    });
    FI[code] = { Q, Y, qs: Object.keys(Q).sort(), ys: Object.keys(Y).map(Number).sort((a, b) => a - b) };
    return FI[code];
  };
  const div = (a, b) => (a != null && b != null && b !== 0 ? a / b : null);
  const gr = (a, b) => (a != null && b != null && b !== 0 ? (a - b) / Math.abs(b) : null);
  /** 單期 (季或年) 指標; ann=年化倍數 */
  function ratiosOf(v, ann) {
    return {
      rev: v.rev, gm: div(v.gp, v.rev), om: div(v.op, v.rev), nm: div(v.nip != null ? v.nip : v.ni, v.rev),
      eps: v.eps, roe: div(v.nip != null ? v.nip * ann : null, v.tep || v.te), roa: div(v.ni != null ? v.ni * ann : null, v.ta),
      debt: div(v.tl, v.ta), ocfni: div(v.ocf, v.ni), opexr: div(v.opex, v.rev), ocf: v.ocf, revps: div(v.rev, v.cap),
      capex: div(v.capex, v.rev), contract: div(v.contract, v.rev), capexAmt: v.capex,
    };
  }
  const GROWTH = { revg: 'rev', revpsg: 'revps', opg: 'op', nig: 'nip', epsg: 'eps', roag: 'roa', roeg: 'roe', ocfg: 'ocf' };
  /** period: q1 (近一季) | y1 (近一年) | y2/y3/y5 (近N年平均) | q4 (近四季加總) */
  M.fundMetric = function (code, key, period) {
    const F = M.fund(code);
    if (!F) return null;
    const one = (v, prev, ann) => {
      const a = ratiosOf(v, ann);
      if (key in GROWTH) {
        if (!prev) return null;
        const b = ratiosOf(prev, ann);
        const fk = GROWTH[key];
        const av = fk in a ? a[fk] : v[fk], bv = fk in b ? b[fk] : prev[fk];
        return gr(av, bv);
      }
      if (key === 'lev') { // 營運槓桿 = 營業毛利 ÷ 營業利益 (實測對齊參考站: 50.8%/30.4% → 167%)
        return v.op != null && v.op > 0 && v.gp != null ? v.gp / v.op : null;
      }
      return a[key];
    };
    if (period === 'q1' || period === 'q4') {
      const q = F.qs[F.qs.length - 1];
      if (!q) return null;
      if (period === 'q4') {
        const last4 = F.qs.slice(-4);
        if (last4.length < 4) return null;
        const sum = {}; ['rev', 'gp', 'op', 'ni', 'nip', 'eps', 'ocf', 'opex'].forEach((k) => (sum[k] = U.sum(last4.map((x) => F.Q[x][k]))));
        Object.assign(sum, { ta: F.Q[q].ta, tl: F.Q[q].tl, te: F.Q[q].te, tep: F.Q[q].tep, cap: F.Q[q].cap });
        const prev4 = F.qs.slice(-8, -4);
        let psum = null;
        if (prev4.length === 4) { psum = {}; ['rev', 'gp', 'op', 'ni', 'nip', 'eps', 'ocf'].forEach((k) => (psum[k] = U.sum(prev4.map((x) => F.Q[x][k])))); Object.assign(psum, { ta: F.Q[prev4[3]].ta, tep: F.Q[prev4[3]].tep, te: F.Q[prev4[3]].te, cap: F.Q[prev4[3]].cap }); }
        return one(sum, psum, 1);
      }
      const y = +q.slice(0, 4), s = q.slice(4);
      return one(F.Q[q], F.Q[`${y - 1}${s}`], 4);
    }
    const n = period === 'y1' ? 1 : +period.slice(1);
    const ys = F.ys.slice(-n);
    if (ys.length < n) return null;
    const vals = ys.map((y) => one(F.Y[y], F.Y[y - 1], 1));
    if (vals.some((v) => v == null)) return null;
    return U.mean(vals);
  };
  M.lastQuarter = (code) => { const F = M.fund(code); return F && F.qs.length ? F.qs[F.qs.length - 1] : null; };
})();
