/* 資訊整合系統 — 圖表 (無外部函式庫) */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U;
  const C = (IS.C = {});
  const NAVY = '#1f4a5e';
  let gid = 0;

  /** 大盤卡用的面積走勢圖 (SVG) */
  C.area = function (el, opt) {
    const W = opt.width || Math.max(240, Math.round(el.clientWidth || 380)), H = opt.height || 140;
    const padL = 34, padR = 8, padT = 8, padB = 20;
    const vals = opt.values;
    const refs = (opt.refs || []).filter((r) => r.show !== false);
    const all = vals.concat(...refs.map((r) => r.values)).filter((v) => v != null && isFinite(v));
    if (!all.length) { el.innerHTML = '<div class="empty">尚無資料</div>'; return; }
    let lo = Math.min(...all), hi = Math.max(...all);
    if (opt.zeroBase) lo = Math.min(lo, 0);
    if (hi === lo) { hi += 1; lo -= 1; }
    const n = vals.length;
    const x = (k) => padL + (W - padL - padR) * (n <= 1 ? 1 : k / (n - 1));
    const y = (v) => padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo));
    const path = (arr) => { let d = '', pen = false; arr.forEach((v, k) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(k).toFixed(1) + ',' + y(v).toFixed(1); pen = true; }); return d; };
    const id = 'g' + (++gid);
    const line = path(vals);
    const firstK = vals.findIndex((v) => v != null);
    let lastK = -1; for (let k = n - 1; k >= 0; k--) if (vals[k] != null) { lastK = k; break; }
    const fill = line ? `${line}L${x(lastK).toFixed(1)},${(H - padB)}L${x(firstK).toFixed(1)},${H - padB}Z` : '';
    const fmtY = opt.fmtY || ((v) => U.fmt(v, Math.abs(hi - lo) < 10 ? 1 : 0));
    const ticks = [hi, (hi + lo) / 2, lo].map((v) => `<text x="${padL - 4}" y="${y(v) + 3}" text-anchor="end">${fmtY(v)}</text><line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" stroke="#eee7da" stroke-width="1"/>`).join('');
    const lb = opt.labels || [];
    const nx = opt.xTicks || 3;
    const xk = n > 2 ? Array.from({ length: nx }, (_, j) => Math.round(j * (n - 1) / (nx - 1))) : [];
    const xl = xk.map((k) => `<text x="${x(k)}" y="${H - 5}" text-anchor="middle">${U.esc(lb[k] || '')}</text>`).join('');
    const refPaths = refs.map((r) => `<path d="${path(r.values)}" fill="none" stroke="${r.color}" stroke-width="1.3" ${r.dash ? 'stroke-dasharray="4 3"' : ''}/>`).join('');
    const col = opt.color || NAVY;
    el.innerHTML = `<svg class="spark" viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="none" style="height:${H}px">
      <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${opt.fill || col}" stop-opacity="${opt.fillOp || .28}"/><stop offset="1" stop-color="${opt.fill || col}" stop-opacity=".02"/></linearGradient></defs>
      ${ticks}
      ${opt.noFill ? '' : `<path d="${fill}" fill="url(#${id})"/>`}
      ${refPaths}
      <path d="${line}" fill="none" stroke="${col}" stroke-width="1.6"/>
      ${opt.baseline != null ? `<line x1="${padL}" x2="${W - padR}" y1="${y(opt.baseline)}" y2="${y(opt.baseline)}" stroke="#999" stroke-dasharray="2 3"/>` : ''}
      ${lastK >= 0 ? `<circle cx="${x(lastK)}" cy="${y(vals[lastK])}" r="3" fill="#d9a441"/>` : ''}
      ${xl}
      <rect class="hov" x="${padL}" y="0" width="${W - padL - padR}" height="${H}" fill="transparent"/>
    </svg>`;
    // hover
    const svg = el.querySelector('svg');
    const tip = document.createElement('div'); tip.className = 'chart-tip'; tip.hidden = true;
    el.style.position = 'relative'; el.appendChild(tip);
    if (opt.hint) { // 參考站: 小圖不顯示數值,只提示「點一下看大圖」
      tip.className = 'chart-hint'; tip.textContent = opt.hint;
      svg.style.cursor = 'pointer';
      svg.addEventListener('mousemove', (e) => { const r = el.getBoundingClientRect(); tip.hidden = false; tip.style.left = Math.min(r.width - 150, e.clientX - r.left + 12) + 'px'; tip.style.top = (e.clientY - r.top + 14) + 'px'; });
      svg.addEventListener('mouseleave', () => (tip.hidden = true));
      if (opt.onClick) svg.addEventListener('click', opt.onClick);
      return;
    }
    svg.addEventListener('mousemove', (e) => {
      const r = svg.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width * W;
      const k = Math.max(0, Math.min(n - 1, Math.round((px - padL) / (W - padL - padR) * (n - 1))));
      if (vals[k] == null) { tip.hidden = true; return; }
      tip.hidden = false;
      tip.innerHTML = `${U.esc(lb[k] || '')}<br><b>${(opt.fmtTip || fmtY)(vals[k])}</b>` + refs.map((rf) => rf.values[k] != null ? `<br><span style="color:${rf.color}">${rf.name}</span> ${(opt.fmtTip || fmtY)(rf.values[k])}` : '').join('');
      tip.style.left = Math.min(r.width - 120, (e.clientX - r.left) + 10) + 'px'; tip.style.top = '4px';
    });
    svg.addEventListener('mouseleave', () => (tip.hidden = true));
  };

  /**
   * 通用 canvas 組合圖
   * opt = { labels:[], height, series:[{name, values, color, type:'line'|'bar', axis:'l'|'r', dash, colorFn(v,k), width}],
   *         fmtL, fmtR, fmtTip(name,v), zeroL, showVals:'none'|'last5'|'all', baseline }
   */
  C.combo = function (el, opt0) {
    // opt0.zoom: 滾輪縮放、拖曳平移 (參考站大戶持股圖);V() 回傳目前視窗的切片
    let vs = 0, ve = opt0.labels.length - 1;
    const V = () => (vs === 0 && ve === opt0.labels.length - 1 ? opt0 : Object.assign({}, opt0, {
      labels: opt0.labels.slice(vs, ve + 1),
      series: opt0.series.map((s) => Object.assign({}, s, { values: s.values.slice(vs, ve + 1), colorFn: s.colorFn ? (v, k) => s.colorFn(v, k + vs) : undefined })) }));
    const opt = opt0;
    el.innerHTML = '';
    el.classList.add('chart-box');
    const cv = document.createElement('canvas');
    const H = opt.height || 280;
    cv.style.height = H + 'px';
    el.appendChild(cv);
    const tip = document.createElement('div'); tip.className = 'chart-tip'; tip.hidden = true; el.appendChild(tip);
    const dpr = window.devicePixelRatio || 1;
    let hoverK = -1;
    function draw() {
      const opt = V();
      const W = el.clientWidth || 800;
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px';
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const n = opt.labels.length;
      const hasR = opt.series.some((s) => s.axis === 'r' && !s.hidden);
      const padL = 58, padR = hasR ? 62 : 14, padT = 14, padB = 26;
      const ax = { l: [Infinity, -Infinity], r: [Infinity, -Infinity] };
      opt.series.forEach((s) => { if (s.hidden || s.stack) return; s.values.forEach((v) => { if (v == null || !isFinite(v)) return; const a = ax[s.axis || 'l']; a[0] = Math.min(a[0], v); a[1] = Math.max(a[1], v); }); });
      const stk = {};
      opt.series.forEach((s) => { if (s.hidden || !s.stack) return; s.values.forEach((v, k) => { if (v == null) return; const key = (s.axis || 'l') + s.stack + ':' + k; const o = stk[key] || (stk[key] = { p: 0, n: 0, a: s.axis || 'l' }); if (v >= 0) o.p += v; else o.n += v; }); });
      Object.values(stk).forEach((o) => { const a = ax[o.a]; a[0] = Math.min(a[0], o.n); a[1] = Math.max(a[1], o.p); });
      for (const k of ['l', 'r']) {
        const a = ax[k];
        if (!isFinite(a[0])) { a[0] = 0; a[1] = 1; }
        const hasBar = opt.series.some((s) => !s.hidden && (s.axis || 'l') === k && s.type === 'bar');
        if (hasBar || (k === 'l' && opt.zeroL)) { a[0] = Math.min(a[0], 0); a[1] = Math.max(a[1], 0); }
        if (a[0] === a[1]) { a[0] -= 1; a[1] += 1; }
        const pad = (a[1] - a[0]) * 0.06; a[0] -= (a[0] === 0 ? 0 : pad); a[1] += pad;
      }
      const iw = W - padL - padR, ih = H - padT - padB;
      const bw = iw / Math.max(n, 1);
      const X = (k) => padL + bw * (k + 0.5);
      const Y = (v, a) => padT + ih * (1 - (v - ax[a][0]) / (ax[a][1] - ax[a][0]));
      g.font = '11px "Noto Serif TC", serif'; g.fillStyle = '#8b9095';
      // grid + ticks (漂亮整數刻度)
      const nice = (lo, hi) => { const raw = (hi - lo) / 4 || 1, mag = Math.pow(10, Math.floor(Math.log10(Math.abs(raw)))); const stp = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || 10 * mag; const t = []; for (let v = Math.ceil(lo / stp) * stp; v <= hi + 1e-9; v += stp) t.push(+v.toPrecision(12)); return t; };
      nice(ax.l[0], ax.l[1]).forEach((vl) => {
        const yy = Y(vl, 'l');
        g.strokeStyle = '#f0ebe1'; g.beginPath(); g.moveTo(padL, yy); g.lineTo(W - padR, yy); g.stroke();
        g.fillStyle = '#8b9095'; g.textAlign = 'right'; g.fillText((opt.fmtL || ((v) => U.fmt(v, 1)))(vl), padL - 6, yy + 4);
      });
      if (hasR) nice(ax.r[0], ax.r[1]).forEach((vr) => { g.textAlign = 'left'; g.fillStyle = opt.colorR || '#8b9095'; g.fillText((opt.fmtR || ((v) => U.fmt(v, 1)))(vr), W - padR + 6, Y(vr, 'r') + 4); });
      if (ax.l[0] < 0 && ax.l[1] > 0) { g.strokeStyle = '#bbb'; g.beginPath(); g.moveTo(padL, Y(0, 'l')); g.lineTo(W - padR, Y(0, 'l')); g.stroke(); }
      // x labels
      g.textAlign = 'center'; g.fillStyle = '#8b9095';
      if (opt.xEnds && n > 1) { g.textAlign = 'left'; g.fillText(opt.labels[0], X(0) - 4, H - 8); g.textAlign = 'right'; g.fillText(opt.labels[n - 1], X(n - 1) + 4, H - 8); g.textAlign = 'center'; g.fillText(`${n} 天`, X(Math.floor(n / 2)), H - 8); }
      else { const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70)))); for (let k = 0; k < n; k += step) g.fillText(opt.labels[k], X(k), H - 8); }
      // bars (同 stack 疊加;不同 stack/名稱並排)
      const barS = opt.series.filter((s) => s.type === 'bar' && !s.hidden);
      const groups = [...new Set(barS.map((s) => s.stack || s.name))];
      const slot = bw * (opt.barWidth || 0.7), gw = slot / Math.max(groups.length, 1);
      const accP = {}, accN = {};
      barS.forEach((s) => {
        const a = s.axis || 'l', gi = groups.indexOf(s.stack || s.name);
        s.values.forEach((v, k) => {
          if (v == null) return;
          const key = gi + ':' + k;
          const base = v >= 0 ? (accP[key] || 0) : (accN[key] || 0);
          const top = base + v;
          if (s.stack) { if (v >= 0) accP[key] = top; else accN[key] = top; }
          g.fillStyle = s.colorFn ? s.colorFn(v, k) : s.color;
          const y0 = Y(s.stack ? base : Math.max(0, ax[a][0]), a), y1 = Y(s.stack ? top : v, a);
          const w = Math.max(1, (groups.length > 1 ? gw * 0.86 : gw) * (s.width && groups.length === 1 ? s.width / 0.7 : 1));
          const x = X(k) - slot / 2 + gw * gi + (gw - w) / 2;
          const r = Math.min(2, w / 4);
          const yy = Math.min(y0, y1), hh = Math.max(1, Math.abs(y1 - y0));
          if (g.roundRect) { g.beginPath(); g.roundRect(x, yy, w, hh, v >= 0 ? [r, r, 0, 0] : [0, 0, r, r]); g.fill(); } else g.fillRect(x, yy, w, hh);
        });
      });
      // 有 stack 時軸範圍要用累計值
      // lines (smooth / area / bubble)
      opt.series.filter((s) => s.type !== 'bar' && !s.hidden).forEach((s) => {
        const a = s.axis || 'l';
        const segs = []; let cur = [];
        s.values.forEach((v, k) => { if (v == null || !isFinite(v)) { if (cur.length) segs.push(cur); cur = []; return; } cur.push([X(k), Y(v, a)]); });
        if (cur.length) segs.push(cur);
        const trace = (pts) => {
          g.moveTo(pts[0][0], pts[0][1]);
          if (!s.smooth || pts.length < 3) { pts.slice(1).forEach((p) => g.lineTo(p[0], p[1])); return; }
          for (let i = 0; i < pts.length - 1; i++) {
            const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
            const t = 0.18;
            g.bezierCurveTo(p1[0] + (p2[0] - p0[0]) * t, p1[1] + (p2[1] - p0[1]) * t, p2[0] - (p3[0] - p1[0]) * t, p2[1] - (p3[1] - p1[1]) * t, p2[0], p2[1]);
          }
        };
        if (s.area) segs.forEach((pts) => {
          const grd = g.createLinearGradient(0, padT, 0, padT + ih);
          grd.addColorStop(0, s.area); grd.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = grd; g.beginPath(); trace(pts); g.lineTo(pts[pts.length - 1][0], padT + ih); g.lineTo(pts[0][0], padT + ih); g.closePath(); g.fill();
        });
        g.strokeStyle = s.color; g.lineWidth = s.lw || 1.8; g.setLineDash(s.dash ? [5, 4] : []);
        segs.forEach((pts) => { g.beginPath(); trace(pts); g.stroke(); });
        g.setLineDash([]);
        if (s.dots) s.values.forEach((v, k) => { if (v == null) return; g.fillStyle = s.color; g.beginPath(); g.arc(X(k), Y(v, a), 2.5, 0, 7); g.fill(); });
        let lk = s.values.length - 1; while (lk >= 0 && s.values[lk] == null) lk--;
        if (lk >= 0 && (s.bubble || s.endLabel)) {
          const txt = (s.bubble || s.endLabel)(s.values[lk]);
          const px = X(lk), py = Y(s.values[lk], a);
          g.font = 'bold 11px "Noto Serif TC", serif';
          if (s.bubble) {
            const tw = g.measureText(txt).width + 12;
            const bx = Math.min(px - tw / 2, W - padR - tw), by = py - 26;
            g.fillStyle = s.color; if (g.roundRect) { g.beginPath(); g.roundRect(bx, by, tw, 18, 4); g.fill(); } else g.fillRect(bx, by, tw, 18);
            g.beginPath(); g.moveTo(px - 4, by + 18); g.lineTo(px + 4, by + 18); g.lineTo(px, by + 23); g.fill();
            g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(txt, bx + 6, by + 13);
            g.fillStyle = s.color; g.beginPath(); g.arc(px, py, 3, 0, 7); g.fill();
          } else { g.fillStyle = s.color; g.textAlign = 'left'; g.fillText(txt, px + 4, py - 4); }
          g.font = '11px "Noto Serif TC", serif';
        }
      });
      // value labels
      if (opt.showVals && opt.showVals !== 'none') {
        g.font = '10px "Noto Serif TC", serif'; g.textAlign = 'center';
        opt.series.filter((s) => !s.hidden && !s.noLabel).forEach((s) => {
          const a = s.axis || 'l';
          const from = opt.showVals === 'last5' ? n - 5 : 0;
          const lastK = s.values.length - 1;
          s.values.forEach((v, k) => { if (v == null || k < from || (s.bubble && k === lastK)) return; g.fillStyle = s.type === 'bar' && s.colorFn ? s.colorFn(v, k) : s.color; g.fillText((opt.fmtVal || ((x) => U.fmt(x, 1)))(v, s), X(k), Y(v, a) - 5); });
        });
      }
      // hover
      if (hoverK >= 0 && hoverK < n) {
        g.strokeStyle = 'rgba(30,60,80,.35)'; g.beginPath(); g.moveTo(X(hoverK), padT); g.lineTo(X(hoverK), padT + ih); g.stroke();
      }
      draw._geom = { padL, padR, bw, n, W };
    }
    draw();
    cv.addEventListener('mousemove', (e) => {
      const opt = V();
      const gm = draw._geom; if (!gm) return;
      if (zdrag) { const dk = Math.round((zdrag.x0 - e.clientX) / gm.bw); const span = zdrag.e0 - zdrag.s0; let a = Math.max(0, Math.min(opt0.labels.length - 1 - span, zdrag.s0 + dk)); if (a !== vs) { vs = a; ve = a + span; draw(); } return; }
      const r = cv.getBoundingClientRect();
      const k = Math.floor((e.clientX - r.left - gm.padL) / gm.bw);
      if (k < 0 || k >= gm.n) { tip.hidden = true; hoverK = -1; draw(); return; }
      hoverK = k; draw();
      const lines = opt.series.filter((s) => !s.hidden).map((s) => {
        const v = s.values[k];
        return `<span style="color:${s.type === 'bar' && s.colorFn && v != null ? s.colorFn(v, k) : s.color}">●</span> ${U.esc(s.name)}：${v == null ? '—' : (opt.fmtTip ? opt.fmtTip(s, v) : U.fmt(v, 2))}`;
      });
      tip.innerHTML = `<b>${U.esc(opt.labels[k])}</b><br>${lines.join('<br>')}`;
      tip.hidden = false;
      const x = e.clientX - r.left;
      tip.style.left = (x > r.width - 200 ? x - 190 : x + 12) + 'px';
      tip.style.top = '8px';
    });
    cv.addEventListener('mouseleave', () => { tip.hidden = true; hoverK = -1; draw(); });
    const ro = new ResizeObserver(() => draw()); ro.observe(el);
    let zdrag = null;
    if (opt0.zoom) {
      cv.style.cursor = 'grab';
      cv.addEventListener('wheel', (e) => {
        e.preventDefault(); const gm = draw._geom; if (!gm) return;
        const r = cv.getBoundingClientRect(); const span = ve - vs;
        const ns = Math.max(4, Math.min(opt0.labels.length - 1, Math.round(span * (e.deltaY < 0 ? 0.8 : 1.25))));
        const anchor = vs + Math.max(0, Math.min(span, Math.floor((e.clientX - r.left - gm.padL) / gm.bw)));
        const f = (anchor - vs) / Math.max(1, span);
        let a = Math.round(anchor - f * ns); a = Math.max(0, Math.min(opt0.labels.length - 1 - ns, a));
        vs = a; ve = a + ns; draw();
      }, { passive: false });
      cv.addEventListener('mousedown', (e) => { zdrag = { x0: e.clientX, s0: vs, e0: ve }; cv.style.cursor = 'grabbing'; });
      window.addEventListener('mouseup', () => { zdrag = null; cv.style.cursor = 'grab'; });
    }
    return { redraw: draw, reset: () => { vs = 0; ve = opt0.labels.length - 1; draw(); } };
  };

  /**
   * 可縮放大圖 (大盤卡片點開): 面積圖 + 滾輪縮放 + 拖曳平移 + 最新值氣泡
   * opt = { dates:['YYYYMMDD'], values:[], fmtV(v)→氣泡, fmtTip(v), fmtAxis(v), height, onView(s,e) }
   */
  C.zoom = function (el, opt) {
    el.innerHTML = ''; el.classList.add('chart-box');
    const cv = document.createElement('canvas'); el.appendChild(cv);
    const tip = document.createElement('div'); tip.className = 'zm-tip'; tip.hidden = true; el.appendChild(tip);
    const H = opt.height || 600, dpr = window.devicePixelRatio || 1;
    cv.style.height = H + 'px';
    const D0 = opt.dates, V0 = opt.values;
    const N = D0.length;
    let s = 0, e = N - 1, hover = -1, geom = null;
    const md = (d) => `${+d.slice(4, 6)}/${+d.slice(6, 8)}`;
    function setView(a, b) { s = Math.max(0, a); e = Math.min(N - 1, b); if (e - s < 4) s = Math.max(0, e - 4); draw(); if (opt.onView) opt.onView(s, e); }
    function draw() {
      const W = el.clientWidth || 1200;
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px';
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      const padL = 86, padR = 40, padT = 34, padB = 44;
      const vis = []; for (let k = s; k <= e; k++) if (V0[k] != null) vis.push(V0[k]);
      if (!vis.length) return;
      let lo = Math.min(...vis), hi = Math.max(...vis); const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
      const raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
      const stp = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || 10 * mag;
      const iw = W - padL - padR, ih = H - padT - padB, n = e - s + 1;
      const X = (k) => padL + (n <= 1 ? iw : iw * (k - s) / (n - 1));
      const Y = (v) => padT + ih * (1 - (v - lo) / (hi - lo));
      geom = { padL, padR, iw, n };
      g.font = '17px "Noto Serif TC", serif';
      for (let v = Math.ceil(lo / stp) * stp; v <= hi; v += stp) {
        const y = Y(v); g.strokeStyle = '#eceff2'; g.lineWidth = 1; g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
        g.fillStyle = '#56606a'; g.textAlign = 'right'; g.fillText((opt.fmtAxis || ((x) => U.fmt(x, 0)))(+v.toPrecision(12)), padL - 10, y + 6);
      }
      const want = Math.max(2, Math.min(7, Math.floor(iw / 150)));
      const ks = []; for (let j = 0; j < want; j++) ks.push(s + Math.round(j * (n - 1) / (want - 1)));
      g.textAlign = 'center'; g.fillStyle = '#3d4a54';
      ks.forEach((k) => { const x = X(k); g.strokeStyle = '#f2f3f5'; g.beginPath(); g.moveTo(x, padT); g.lineTo(x, padT + ih); g.stroke(); g.fillText(md(D0[k]), x, H - 14); });
      const pts = []; for (let k = s; k <= e; k++) if (V0[k] != null) pts.push([X(k), Y(V0[k]), k]);
      const grd = g.createLinearGradient(0, padT, 0, padT + ih);
      grd.addColorStop(0, 'rgba(126,170,228,.72)'); grd.addColorStop(1, 'rgba(226,236,250,.35)');
      g.fillStyle = grd; g.beginPath(); g.moveTo(pts[0][0], padT + ih); pts.forEach((p) => g.lineTo(p[0], p[1])); g.lineTo(pts[pts.length - 1][0], padT + ih); g.closePath(); g.fill();
      g.strokeStyle = '#13294b'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, j) => (j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke();
      if (pts.length <= 45) { g.fillStyle = '#13294b'; pts.forEach((p) => { g.beginPath(); g.arc(p[0], p[1], 2.2, 0, 7); g.fill(); }); }
      const lp = pts[pts.length - 1];
      g.fillStyle = '#13294b'; g.beginPath(); g.arc(lp[0], lp[1], 5.5, 0, 7); g.fill();
      g.font = 'bold 19px "Noto Serif TC", serif';
      const txt = (opt.fmtV || ((v) => U.fmt(v, 2)))(V0[lp[2]]);
      const tw = g.measureText(txt).width + 26, bh = 36;
      const bx = Math.min(lp[0] - tw + 12, W - padR - tw + 30);
      const above = lp[1] - bh - 16 >= padT - 20;
      const by = above ? lp[1] - bh - 16 : lp[1] + 16;
      g.beginPath(); if (g.roundRect) g.roundRect(bx, by, tw, bh, 6); else g.rect(bx, by, tw, bh); g.fill();
      if (above) { g.beginPath(); g.moveTo(lp[0] - 14, by + bh); g.lineTo(lp[0] - 2, by + bh); g.lineTo(lp[0] - 4, by + bh + 9); g.fill(); }
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(txt, bx + tw / 2, by + 25);
      if (hover >= s && hover <= e && V0[hover] != null) {
        const x = X(hover);
        g.strokeStyle = 'rgba(40,50,60,.55)'; g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, padT - 6); g.lineTo(x, padT + ih); g.stroke(); g.setLineDash([]);
        let pk = hover - 1; while (pk >= 0 && V0[pk] == null) pk--;
        const ch = pk >= 0 ? V0[hover] - V0[pk] : null;
        tip.innerHTML = `<b>${U.ymdDash(D0[hover])}</b><span>${(opt.fmtTip || ((v) => U.fmt(v, 2)))(V0[hover])}</span>${ch == null ? '' : `<span class="${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${U.fmt(ch, 2)}</span>`}`;
        tip.hidden = false;
        tip.style.left = Math.max(0, Math.min(W - 230, x - 48)) + 'px'; tip.style.top = '-6px';
      } else tip.hidden = true;
    }
    let drag = null;
    cv.addEventListener('mousemove', (ev) => {
      if (!geom) return;
      const r = cv.getBoundingClientRect(), x = ev.clientX - r.left;
      if (drag) {
        const dk = Math.round((drag.x0 - x) / (geom.iw / Math.max(1, geom.n - 1)));
        const span = drag.e0 - drag.s0; let a = drag.s0 + dk; a = Math.max(0, Math.min(N - 1 - span, a));
        if (a !== s) setView(a, a + span);
        return;
      }
      hover = Math.max(s, Math.min(e, s + Math.round((x - geom.padL) / geom.iw * (geom.n - 1)))); draw();
    });
    cv.addEventListener('mouseleave', () => { hover = -1; drag = null; draw(); });
    cv.addEventListener('mousedown', (ev) => { const r = cv.getBoundingClientRect(); drag = { x0: ev.clientX - r.left, s0: s, e0: e }; cv.style.cursor = 'grabbing'; });
    window.addEventListener('mouseup', () => { drag = null; cv.style.cursor = ''; });
    cv.addEventListener('wheel', (ev) => {
      ev.preventDefault(); if (!geom) return;
      const r = cv.getBoundingClientRect(), x = ev.clientX - r.left;
      const span = e - s, ns = Math.max(5, Math.min(N - 1, Math.round(span * (ev.deltaY < 0 ? 0.82 : 1.22))));
      const anchor = s + (x - geom.padL) / geom.iw * span, f = (anchor - s) / Math.max(1, span);
      let a = Math.round(anchor - f * ns); a = Math.max(0, Math.min(N - 1 - ns, a));
      setView(a, a + ns);
    }, { passive: false });
    new ResizeObserver(() => draw()).observe(el);
    return { setView, last: (n) => setView(n ? N - n : 0, N - 1) };
  };

  C.PALETTE = ['#1f6f8b', '#d9822b', '#7b4fa0', '#2e9e6b', '#c2413a', '#4a6fd1', '#a5842a', '#d04f95', '#3a8f9e', '#6b6b6b'];
})();
