/* 資訊整合系統 — K 線圖 (日/週/月K、均線、均量、畫線工具、比較、基準100) */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D;
  const UP = '#d2403a', DN = '#1e9a52';
  const MA_COLORS = ['#d9a441', '#2f5f8a', '#8a64b0'];
  const CMP_COLORS = ['#2f6fd6', '#d9822b', '#2e9e6b', '#8a5cc2', '#d04f95'];
  const CMP_KEY = 'is_kline_cmp'; // 比較清單 (跨個股共用,參考站也是記住的)

  function aggregate(src, mode) {
    if (mode === 'day') return src;
    const out = { dates: [], o: [], h: [], l: [], c: [], v: [] };
    let key = null;
    src.dates.forEach((d, i) => {
      if (src.c[i] == null) return;
      let k;
      if (mode === 'month') k = d.slice(0, 6);
      else { const dt = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)); const mon = new Date(dt); mon.setDate(dt.getDate() - ((dt.getDay() + 6) % 7)); k = mon.toISOString().slice(0, 10); }
      if (k !== key) { key = k; out.dates.push(d); out.o.push(src.o[i]); out.h.push(src.h[i]); out.l.push(src.l[i]); out.c.push(src.c[i]); out.v.push(src.v[i] || 0); }
      else { const j = out.dates.length - 1; out.dates[j] = d; out.h[j] = Math.max(out.h[j], src.h[i]); out.l[j] = Math.min(out.l[j], src.l[i]); out.c[j] = src.c[i]; out.v[j] += src.v[i] || 0; }
    });
    return out;
  }
  function sma(arr, n) {
    const out = new Array(arr.length).fill(null); let s = 0, cnt = 0;
    const q = [];
    arr.forEach((v, i) => { q.push(v); if (v != null) { s += v; cnt++; } if (q.length > n) { const x = q.shift(); if (x != null) { s -= x; cnt--; } } if (q.length === n && cnt === n) out[i] = s / n; });
    return out;
  }

  /** 由 D.S 取出某檔 K 線原始序列 (去掉頭尾無資料) */
  IS.klineSeries = function (code) {
    const s = D.S[code]; if (!s) return null;
    const out = { dates: [], o: [], h: [], l: [], c: [], v: [] };
    D.dates.forEach((d, i) => {
      if (s.c[i] == null) { if (!out.dates.length) return; const p = out.c[out.c.length - 1]; out.dates.push(d); out.o.push(p); out.h.push(p); out.l.push(p); out.c.push(p); out.v.push(0); return; }
      out.dates.push(d); out.o.push(s.o[i]); out.h.push(s.h[i]); out.l.push(s.l[i]); out.c.push(s.c[i]); out.v.push(s.v[i]);
    });
    return out;
  };

  IS.Kline = function (root, code, opts = {}) {
    const LS_KEY = 'is_lines_' + code;
    const cfg = Object.assign({ mode: 'day', ma: false, maN: [8, 21, 55], vma: true, vmaN: 20, scale: 'price', magnet: true, tri: true, pr: 0.6 }, U.ls('is_kline_cfg') || {}, opts);
    const st = { tool: null, pend: null, lines: U.ls(LS_KEY) || [], measure: null, cmp: (U.ls(CMP_KEY) || []).filter((x) => x && x.code && x.code !== code), yZoom: 1, yOff: 0, hover: -1, start: 0, end: 0, editing: null };
    const cmpOn = () => st.cmp.filter((x) => x.on);
    const saveCmp = () => U.ls(CMP_KEY, st.cmp);
    let raw = IS.klineSeries(code);
    let S = null; // 聚合後
    const ico = IS.ico;
    const toolsHtml = `
        <button class="sk-hbtn kl-fs" data-act="full" title="全螢幕 (再按一次或 Esc 離開)">${ico('expand', 13)}</button>
        <button class="sk-hbtn" data-tool="trend">${ico('line', 13)} 趨勢線</button>
        <button class="sk-hbtn" data-tool="h">${ico('hline', 13)} 水平線</button>
        <button class="sk-hbtn" data-tool="measure">${ico('ruler', 13)} 測量</button>
        <label class="sk-hbtn"><input type="checkbox" data-k="magnet" ${cfg.magnet ? 'checked' : ''}> 磁鐵</label>
        <button class="sk-hbtn" data-act="clear" title="刪除所有畫線">${ico('trash', 13)}</button>
        <button class="sk-hbtn" data-act="mkt" title="跟同子產業公司、族群平均、大盤比較走勢">${ico('bars', 13)} 大盤族群比較</button>
        <span class="kl-cmpwrap"><button class="sk-hbtn" data-act="cmp">${ico('swap', 13)} 比較<span class="cnt"></span></button>
          <div class="kl-cmppop" hidden><div class="r1"><span>比較</span><input class="kl-cmpq" placeholder="代號或名稱，例 2330、台積電"></div>
            <button class="kl-cmpadd" data-act="cmpadd">加入</button><div class="kl-cmpchips"></div>
            <div class="kl-cmphelp">把別檔的走勢疊到同一張圖比漲幅（最多 5 檔），加入後刻度會自動換成百分比</div></div></span>
        <button class="sk-hbtn" data-act="copy" title="複製目前畫面資訊">${ico('copy', 13)}</button>`;
    const toolsEl = opts.toolsEl || null;
    root.innerHTML = `
      ${toolsEl ? '' : `<div class="kl-bar2">${toolsHtml}</div>`}
      <div class="kl-bar2">
        <div class="kl-seg" data-g="mode"><button data-v="intraday" title="尚無盤中分時資料" disabled>分時</button><button data-v="day">日K</button><button data-v="week">週K</button><button data-v="month">月K</button></div>
        <label><input type="checkbox" data-k="ma" ${cfg.ma ? 'checked' : ''}> 均線</label>
        ${cfg.maN.map((n, k) => `<span class="kl-ma"><span class="sw" style="background:${MA_COLORS[k]}"></span>MA${n}</span>`).join('')}
        <span style="position:relative"><button class="sk-mini" data-act="maset">設定 ▾</button>
          <span class="kl-maset" hidden>${cfg.maN.map((n, k) => `<label>MA${k + 1} <input type="number" data-man="${k}" value="${n}"></label>`).join('')}</span></span>
        <label><input type="checkbox" data-k="vma" ${cfg.vma ? 'checked' : ''}> <span style="display:inline-block;width:12px;height:2px;background:#c9952e"></span> 均量</label><input type="number" data-k="vmaN" value="${cfg.vmaN}"> 日
        <label title="三盤＝前 3 個交易日的最高／最低價（定義待確認）"><input type="checkbox" data-k="tri" ${cfg.tri !== false ? 'checked' : ''}> 三盤</label>
        <span style="flex:1"></span><span class="muted">刻度</span>
        <div class="kl-seg" data-g="scale"><button data-v="price">價格</button><button data-v="pct">百分比</button><button data-v="b100">基準100</button></div>
      </div>
      <div class="kl-strip" id="kl-info"></div>
      <div class="kl-canvas-wrap"><canvas></canvas>
        <div class="kl-side"><button data-act="center" title="置中：價格重新置中（保留目前的時間範圍）"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v6m0 6v6M8 6l4-3 4 3M8 18l4 3 4-3M5 12h14"/></svg></button><button data-act="reset">${ico('reset', 11)} 復原</button></div></div>
      <div class="sk-foot"><span class="sk-legend" style="margin:0"><span><span style="color:#e86b64">▲</span> 帶量三盤過</span><span><span style="color:#2ea866">▼</span> 三盤破</span></span>
        <button class="sk-mini" data-act="help">▸ 說明</button></div>
      <div class="sk-help" id="kl-help" hidden>畫線：按「趨勢線」，點第一點後線會跟著滑鼠，再點第二點定下來；「水平線」點一下就畫好，之後可拖曳移動。點已畫好的線會跳出編輯框，可改兩個端點的日期與價格或刪除。線段沒畫到今天的，系統順著同一斜率延伸（虛線）。勾「磁鐵」時，點的位置靠近 K 棒開高低收會自動吸附。「測量」在圖上點兩點，看漲跌幅、幾根 K 棒、幾天；「基準100」把畫面最左邊那根當 100；「比較」最多 5 檔疊圖比報酬率；「大盤族群比較」疊加加權指數與所屬子產業平均。滾輪縮放、拖曳移動；在右側價格軸滾輪只改 K 棒高度。<br>▲ 帶量三盤過＝收盤站上前 3 日最高價且成交量大於均量；▼ 三盤破＝收盤跌破前 3 日最低價（參考站未公開定義，此為推定）。價格未還原權息。畫線存在這台電腦的瀏覽器。</div>`;
    if (toolsEl) toolsEl.innerHTML = toolsHtml;
    const wrap = root.querySelector('.kl-canvas-wrap');
    const cv = wrap.querySelector('canvas');
    const H0 = opts.height || 560;
    let H = H0;
    cv.style.height = H + 'px';
    // 全螢幕: 高度跟著視窗 (參考站 2026-12-07)
    const fsBox = () => root.closest('.sk-sec') || root.closest('.md-panel') || root;
    const fit = () => { H = document.fullscreenElement && document.fullscreenElement.contains(root) ? Math.max(360, window.innerHeight - (root.querySelector('.kl-canvas-wrap').getBoundingClientRect().top - fsBox().getBoundingClientRect().top) - 70) : H0; cv.style.height = H + 'px'; if (S) draw(); };
    document.addEventListener('fullscreenchange', fit);
    window.addEventListener('resize', () => { if (document.fullscreenElement) fit(); });
    const dpr = window.devicePixelRatio || 1;
    let G = null; // geometry

    function saveCfg() { U.ls('is_kline_cfg', { mode: cfg.mode, ma: cfg.ma, maN: cfg.maN, vma: cfg.vma, vmaN: cfg.vmaN, scale: cfg.scale, magnet: cfg.magnet, tri: cfg.tri, pr: cfg.pr }); }
    function saveLines() { U.ls(LS_KEY, st.lines); }
    function rebuild(keepView) {
      S = aggregate(raw, cfg.mode);
      S.ma = cfg.maN.map((n) => sma(S.c, n));
      S.ma55 = sma(S.c, 55);
      S.vma = sma(S.v, cfg.vmaN);
      st.cmpS = st.cmp.map((x, k) => { if (!x.on) return null; const r = IS.klineSeries(x.code); if (!r) return null; const a = aggregate(r, cfg.mode); const m = {}; a.dates.forEach((d, i) => (m[d] = a.c[i])); return { code: x.code, map: m, color: CMP_COLORS[k % CMP_COLORS.length] }; });
      // 有顯示中的比較線 → 刻度自動換百分比;都關掉 → 還原
      if (cmpOn().length && cfg.scale === 'price') { cfg.scale = 'pct'; st._autoPct = true; }
      else if (!cmpOn().length && st._autoPct) { cfg.scale = 'price'; st._autoPct = false; }
      if (!keepView) { const n = S.dates.length; const span = cfg.mode === 'day' ? 120 : cfg.mode === 'week' ? 80 : 60; st.end = n - 1; st.start = Math.max(0, n - span); st.yZoom = 1; st.yOff = 0; }
      syncUI(); draw();
    }
    function syncUI() {
      root.querySelectorAll('[data-g="mode"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === cfg.mode));
      root.querySelectorAll('[data-g="scale"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === cfg.scale));
      [root, toolsEl].filter(Boolean).forEach((r) => r.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === st.tool)));
      const host = toolsEl || root;
      const cnt = host.querySelector('[data-act="cmp"] .cnt'); if (cnt) cnt.textContent = st.cmp.length ? `（${st.cmp.length}）` : '';
      const chips = host.querySelector('.kl-cmpchips');
      if (chips) {
        chips.innerHTML = st.cmp.map((x, k) => `<span class="kl-cmpchip ${x.on ? '' : 'off'}" style="--c:${CMP_COLORS[k % CMP_COLORS.length]}">${x.code} ${U.esc(D.name(x.code))} <a data-tog="${x.code}" title="顯示／隱藏">◉</a><a data-rm="${x.code}" title="移除">×</a></span>`).join('');
        chips.querySelectorAll('[data-rm]').forEach((a) => a.addEventListener('click', (e) => { e.stopPropagation(); st.cmp = st.cmp.filter((x) => x.code !== a.dataset.rm); saveCmp(); rebuild(true); }));
        chips.querySelectorAll('[data-tog]').forEach((a) => a.addEventListener('click', (e) => { e.stopPropagation(); const x = st.cmp.find((y) => y.code === a.dataset.tog); x.on = !x.on; saveCmp(); rebuild(true); }));
      }
    }
    // ── 座標 ──
    function geom() {
      const W = wrap.clientWidth || 900;
      const padL = 8, padR = cfg.scale === 'pct' ? 70 : 64, padT = 10;
      // 價量分隔線可拖拉 (參考站 2026-12-07);比例記在 cfg.pr
      const pH = Math.round(H * Math.max(0.35, Math.min(0.85, cfg.pr || 0.6))), vTop = pH + 14, vH = H - vTop - 24;
      const n = st.end - st.start + 1;
      const bw = (W - padL - padR) / n;
      const base = S.c[st.start] || S.c.find((x) => x != null);
      const tr = (v) => (cfg.scale === 'price' ? v : cfg.scale === 'pct' ? (v / base - 1) * 100 : v / base * 100);
      let lo = Infinity, hi = -Infinity;
      for (let i = st.start; i <= st.end; i++) {
        if (S.h[i] == null) continue;
        lo = Math.min(lo, tr(S.l[i])); hi = Math.max(hi, tr(S.h[i]));
        if (cfg.ma && cfg.scale === 'price') S.ma.forEach((m) => { if (m[i] != null) { lo = Math.min(lo, m[i]); hi = Math.max(hi, m[i]); } });
        st.cmpS.forEach((cs) => { if (!cs) return; const v = cs.map[S.dates[i]]; const b = cs.map[S.dates[st.start]] || Object.values(cs.map)[0]; if (v != null && b) { const t = cfg.scale === 'pct' ? (v / b - 1) * 100 : v / b * 100; lo = Math.min(lo, t); hi = Math.max(hi, t); } });
      }
      if (!isFinite(lo)) { lo = 0; hi = 1; }
      const mid = (hi + lo) / 2 + st.yOff, half = (hi - lo) / 2 * 1.08 / st.yZoom || 1;
      lo = mid - half; hi = mid + half;
      let vmax = 0; for (let i = st.start; i <= st.end; i++) vmax = Math.max(vmax, S.v[i] || 0);
      G = { W, padL, padR, padT, pH, vTop, vH, n, bw, lo, hi, vmax, base, tr,
        X: (i) => padL + (i - st.start + 0.5) * bw,
        Y: (v) => padT + (pH - padT) * (1 - (v - lo) / (hi - lo)),
        Yp: (price) => G.Y(tr(price)),
        P: (y) => { const t = lo + (1 - (y - padT) / (pH - padT)) * (hi - lo); return cfg.scale === 'price' ? t : cfg.scale === 'pct' ? base * (1 + t / 100) : base * t / 100; },
        I: (x) => Math.round((x - padL) / bw - 0.5) + st.start };
      return G;
    }
    const idxOf = (d) => { let lo = 0, hi = S.dates.length - 1; if (d <= S.dates[0]) return 0; if (d >= S.dates[hi]) return hi; while (lo < hi) { const m = (lo + hi) >> 1; if (S.dates[m] < d) lo = m + 1; else hi = m; } return lo; };

    function draw() {
      if (!S || !S.dates.length) { cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); return; }
      const g0 = geom();
      const side = wrap.querySelector('.kl-side'); if (side) side.style.top = Math.max(8, g0.pH - 78) + 'px';
      cv.width = g0.W * dpr; cv.height = H * dpr; cv.style.width = g0.W + 'px';
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { W, padL, padR, padT, pH, vTop, vH, bw, X, Y, lo, hi } = g0;
      g.clearRect(0, 0, W, H);
      g.font = '11px "Noto Serif TC", serif';
      // grid
      const rawStep = (hi - lo) / 10, mag = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
      const stepV = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= rawStep) || 10 * mag;
      const ticks = []; for (let v = Math.ceil(lo / stepV) * stepV; v <= hi; v += stepV) ticks.push(v);
      for (const v of ticks) {
        const y = Y(v);
        g.strokeStyle = '#e8ecf1'; g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
        g.fillStyle = '#8b9095'; g.textAlign = 'left';
        const dec = cfg.scale === 'pct' ? 2 : stepV < 1 ? 2 : stepV < 10 && stepV % 1 ? 1 : 0;
        g.fillText(cfg.scale === 'price' ? (+v).toFixed(dec) : cfg.scale === 'pct' ? (+v).toFixed(dec) + '%' : (+v).toFixed(dec), W - padR + 6, y + 4);
      }
      // x labels
      g.textAlign = 'center'; g.fillStyle = '#8b9095';
      let lastX = -99;
      for (let i = st.start; i <= st.end; i++) {
        const d = S.dates[i], p = S.dates[i - 1];
        let lab = null;
        if (cfg.mode === 'month') { if (!p || d.slice(0, 4) !== p.slice(0, 4)) lab = d.slice(0, 4); }
        else if (!p || d.slice(4, 6) !== p.slice(4, 6)) lab = (d.slice(4, 6) === '01' ? d.slice(0, 4) + ' ' : '') + (+d.slice(4, 6)) + '月';
        else if (cfg.mode === 'day' && +d.slice(6) >= 15 && +p.slice(6) < 15 && g0.n < 160) lab = (+d.slice(6)) + '日';
        if (lab && X(i) - lastX > 34) { g.fillStyle = lab.endsWith('月') || cfg.mode === 'month' ? '#3d4a54' : '#9a9a95'; g.fillText(lab, X(i), H - 6); lastX = X(i); }
        if (lab) { g.strokeStyle = '#e8ecf1'; g.beginPath(); g.moveTo(X(i), padT); g.lineTo(X(i), vTop + vH); g.stroke(); }
      }
      // candles
      const cw = Math.max(1, bw * 0.66);
      for (let i = st.start; i <= st.end; i++) {
        if (S.c[i] == null) continue;
        const up = S.c[i] >= S.o[i];
        const col = up ? UP : DN;
        g.strokeStyle = col; g.fillStyle = col;
        const x = X(i);
        g.beginPath(); g.moveTo(x, Y(g0.tr(S.h[i]))); g.lineTo(x, Y(g0.tr(S.l[i]))); g.stroke();
        const y1 = Y(g0.tr(S.o[i])), y2 = Y(g0.tr(S.c[i]));
        const hgt = Math.max(1, Math.abs(y2 - y1));
        g.fillRect(x - cw / 2, Math.min(y1, y2), cw, hgt);
        // volume
        const vh = g0.vmax ? (S.v[i] || 0) / g0.vmax * vH : 0;
        g.fillStyle = up ? '#f2a9a7' : '#9dd5bd';
        g.fillRect(x - cw / 2, vTop + vH - vh, cw, vh);
      }
      // 價量分隔線 + 成交量刻度 (參考站: 2K / 1.6K / … / 0)
      g.strokeStyle = '#5b6b78'; g.lineWidth = 2; g.beginPath(); g.moveTo(padL, vTop - 7); g.lineTo(W - padR, vTop - 7); g.stroke(); g.lineWidth = 1;
      if (g0.vmax) {
        const vr = g0.vmax / 4, vmag = Math.pow(10, Math.floor(Math.log10(vr))); const vst = [1, 2, 2.5, 4, 5, 10].map((m) => m * vmag).find((x) => x >= vr) || 10 * vmag;
        const kf = (x) => (x >= 1000 ? (+(x / 1000).toFixed(1)) + 'K' : String(Math.round(x)));
        g.fillStyle = '#8b9095'; g.textAlign = 'left';
        for (let v = 0; v <= g0.vmax; v += vst) { const yy = vTop + vH - v / g0.vmax * vH; g.strokeStyle = '#eef1f4'; g.beginPath(); g.moveTo(padL, yy); g.lineTo(W - padR, yy); g.stroke(); g.fillText(kf(v), W - padR + 6, yy + 4); }
      }
      // MA
      const line = (arr, col, tr = true, yfn = null, dash = false) => {
        g.strokeStyle = col; g.lineWidth = 1.3; g.setLineDash(dash ? [4, 3] : []); g.beginPath(); let pen = false;
        for (let i = st.start; i <= st.end; i++) { const v = arr[i]; if (v == null) { pen = false; continue; } const y = yfn ? yfn(v) : Y(tr ? g0.tr(v) : v); if (pen) g.lineTo(X(i), y); else g.moveTo(X(i), y); pen = true; }
        g.stroke(); g.setLineDash([]); g.lineWidth = 1;
      };
      if (cfg.ma && !cmpOn().length) S.ma.forEach((m, k) => line(m, MA_COLORS[k]));
      if (cfg.vma) line(S.vma, '#d9a441', false, (v) => vTop + vH - (g0.vmax ? v / g0.vmax * vH : 0));
      // compare
      st.cmpS.forEach((cs, k) => {
        if (!cs) return;
        const b = cs.map[S.dates[st.start]];
        if (!b) return;
        const arr = S.dates.map((d) => (cs.map[d] != null ? (cfg.scale === 'pct' ? (cs.map[d] / b - 1) * 100 : cs.map[d] / b * 100) : null));
        g.lineWidth = 1.6; line(arr, cs.color, false, null, false);
      });
      // 三盤 (推定): 收盤 > 前 3 日最高且量 > 均量 → ▲;收盤 < 前 3 日最低 → ▼
      if (cfg.tri !== false && !cmpOn().length) {
        g.font = '9px sans-serif'; g.textAlign = 'center';
        for (let i = Math.max(st.start, 3); i <= st.end; i++) {
          if (S.c[i] == null) continue;
          const h3 = Math.max(S.h[i - 1], S.h[i - 2], S.h[i - 3]), l3 = Math.min(S.l[i - 1], S.l[i - 2], S.l[i - 3]);
          if (S.c[i] > h3 && S.vma[i] && S.v[i] > S.vma[i]) { g.fillStyle = '#e86b64'; g.fillText('▲', X(i), Y(g0.tr(S.h[i])) - 4); }
          else if (S.c[i] < l3) { g.fillStyle = '#2ea866'; g.fillText('▼', X(i), Y(g0.tr(S.h[i])) - 4); }
        }
        g.font = '11px "Noto Serif TC", serif';
      }
      // 最新價標籤
      { const li = S.dates.length - 1; if (li >= st.start && li <= st.end && S.c[li] != null) {
        const y = Y(g0.tr(S.c[li])); const up = li > 0 && S.c[li] >= S.c[li - 1];
        const txt = cfg.scale === 'price' ? (+S.c[li]).toFixed(S.c[li] < 100 ? 2 : 0) : cfg.scale === 'pct' ? U.fmt(g0.tr(S.c[li]), 2) + '%' : U.fmt(g0.tr(S.c[li]), 1);
        g.fillStyle = up ? UP : DN; g.fillRect(W - padR + 2, y - 8, padR - 4, 16); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(txt, W - padR + 5, y + 4); } }
      // 比較線的最新值標籤: [代號 | 漲幅]
      st.cmpS.forEach((cs) => {
        if (!cs) return; const b = cs.map[S.dates[st.start]]; const li = S.dates.length - 1; const v = cs.map[S.dates[li]];
        if (!b || v == null || li > st.end) return;
        const t = cfg.scale === 'pct' ? (v / b - 1) * 100 : v / b * 100; const y = Y(t);
        const txt = cfg.scale === 'pct' ? U.fmt(t, 2) + '%' : U.fmt(t, 1);
        g.font = '11px "Noto Serif TC", serif'; const cw0 = g.measureText(cs.code).width + 10;
        g.fillStyle = cs.color; g.fillRect(W - padR - cw0 - 1, y - 8, cw0, 16); g.fillRect(W - padR + 2, y - 8, padR - 4, 16);
        g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(cs.code, W - padR - cw0 + 4, y + 4); g.fillText(txt, W - padR + 5, y + 4);
      });
      // user lines
      st.lines.forEach((ln, k) => drawLine(g, ln, k === st.editing));
      if (st.pend && st.pend.p2) drawLine(g, { type: st.tool === 'measure' ? 'measure' : 'trend', p1: st.pend.p1, p2: st.pend.p2 }, true);
      if (st.measure) drawLine(g, st.measure, true);
      // hover crosshair
      if (st.hover >= st.start && st.hover <= st.end) {
        g.strokeStyle = 'rgba(30,60,80,.35)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(st.hover), padT); g.lineTo(X(st.hover), vTop + vH); g.stroke();
        if (st.hoverY != null && st.hoverY < pH) { g.beginPath(); g.moveTo(padL, st.hoverY); g.lineTo(W - padR, st.hoverY); g.stroke(); g.setLineDash([]); const pv = G.P(st.hoverY); g.fillStyle = '#13324a'; g.fillRect(W - padR + 2, st.hoverY - 8, padR - 6, 16); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText((+pv).toFixed(pv < 100 ? 2 : 0), W - padR + 6, st.hoverY + 4); }
        g.setLineDash([]);
        { const dl = U.ymd(S.dates[st.hover]); g.font = '11px sans-serif'; const tw = g.measureText(dl).width + 10;
          g.fillStyle = '#13324a'; g.fillRect(X(st.hover) - tw / 2, H - 18, tw, 16); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(dl, X(st.hover), H - 6); g.font = '11px "Noto Serif TC", serif'; }
      }
      renderInfo(st.hover >= 0 && st.hover < S.dates.length ? st.hover : S.dates.length - 1);
    }
    function drawLine(g, ln, hl) {
      const { X, Yp, W, padR, padL } = G;
      g.lineWidth = hl ? 2 : 1.4;
      if (ln.type === 'h') {
        const y = Yp(ln.price);
        g.strokeStyle = '#1f6f8b'; g.setLineDash([]); g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
        g.fillStyle = '#1f6f8b'; g.fillRect(W - padR, y - 8, padR - 2, 16); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(U.fmt(ln.price, 2), W - padR + 4, y + 4);
        if (ln.name) { g.fillStyle = '#1f6f8b'; g.fillText(ln.name, padL + 4, y - 4); }
      } else {
        const i1 = idxOf(ln.p1.d), i2 = idxOf(ln.p2.d);
        const x1 = X(i1), y1 = Yp(ln.p1.p), x2 = X(i2), y2 = Yp(ln.p2.p);
        if (ln.type === 'measure') {
          g.strokeStyle = '#7b4fa0'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]);
          const pct = (ln.p2.p / ln.p1.p - 1) * 100, bars = Math.abs(i2 - i1);
          const d1 = new Date(U.ymdDash(ln.p1.d)), d2 = new Date(U.ymdDash(ln.p2.d));
          const days = Math.abs(Math.round((d2 - d1) / 864e5));
          const txt = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%　${bars} 根　${days} 天`;
          g.font = 'bold 12px "Noto Serif TC", serif';
          const tw = g.measureText(txt).width + 12;
          g.fillStyle = 'rgba(123,79,160,.9)'; g.fillRect(x2 + 6, y2 - 22, tw, 20); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(txt, x2 + 12, y2 - 8);
          g.font = '11px "Noto Serif TC", serif';
        } else {
          g.strokeStyle = '#c58a22'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
          // 沒畫到今天的線 → 同斜率延伸 (虛線)
          const last = S.dates.length - 1;
          if (Math.max(i1, i2) < last && i1 !== i2) {
            const [a, b] = i1 < i2 ? [[i1, ln.p1.p], [i2, ln.p2.p]] : [[i2, ln.p2.p], [i1, ln.p1.p]];
            const slope = (b[1] - a[1]) / (b[0] - a[0]);
            const pLast = b[1] + slope * (last - b[0]);
            g.setLineDash([5, 4]); g.beginPath(); g.moveTo(X(b[0]), Yp(b[1])); g.lineTo(X(last), Yp(pLast)); g.stroke(); g.setLineDash([]);
          }
          [[x1, y1], [x2, y2]].forEach(([x, y]) => { g.fillStyle = '#c58a22'; g.beginPath(); g.arc(x, y, hl ? 4 : 2.5, 0, 7); g.fill(); });
          if (ln.name) { g.fillStyle = '#c58a22'; g.textAlign = 'left'; g.fillText(ln.name, x2 + 4, y2 - 4); }
        }
      }
      g.lineWidth = 1;
    }
    function renderInfo(i) {
      const el = root.querySelector('#kl-info');
      if (!S.dates[i]) { el.innerHTML = ''; return; }
      const p = i > 0 ? S.c[i - 1] : null;
      const dc = p != null ? S.c[i] - p : null, chg = p ? S.c[i] / p - 1 : null;
      const dv = i > 0 ? (S.v[i] || 0) - (S.v[i - 1] || 0) : null, dvp = i > 0 && S.v[i - 1] ? dv / S.v[i - 1] : null;
      const vm = S.vma[i], dvm = vm ? S.v[i] - vm : null;
      const bias = S.ma55[i] ? S.c[i] / S.ma55[i] - 1 : null;
      const bd = (v, txt) => `<span class="bd ${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '▲' : '▼'} ${txt}</span>`;
      const pf = (x) => (x == null ? '—' : (+x).toFixed(Math.abs(x) < 100 ? 2 : (x % 1 ? 1 : 0)));
      el.innerHTML = `
        <div><div class="d">${U.ymd(S.dates[i])} ${U.weekday(S.dates[i])}</div>
          <div class="big">${pf(S.c[i])} ${dc != null ? bd(dc, `${dc >= 0 ? '+' : ''}${pf(dc)}（${U.pct(chg)}）`) : ''}</div>
          <div class="box"><span>開 <b>${pf(S.o[i])}</b></span><span>高 <b>${pf(S.h[i])}</b></span><span>低 <b>${pf(S.l[i])}</b></span></div></div>
        <div><div class="d">成交量</div>
          <div class="big">${U.int(S.v[i])} <small>張</small> ${dv != null ? bd(dv, `${dv >= 0 ? '+' : ''}${U.int(dv)}（${U.pct(dvp, 1)}）`) : ''}</div>
          <div class="box"><span>近 ${cfg.vmaN} 日均量 <b>${U.int(vm)}</b> 張</span>${dvm != null ? `<span class="bdo ${dvm >= 0 ? 'up' : 'down'}">${dvm >= 0 ? '▲' : '▼'} ${dvm >= 0 ? '+' : ''}${U.int(dvm)}（${U.pct(dvm / vm, 1)}）</span>` : ''}</div></div>
        <div><span class="tagb">季線乖離（55 日）</span>
          <div class="big ${U.cls(bias)}">${U.pct(bias)}</div>
          <div class="box">${cfg.maN.map((n, k) => `<span><span style="color:${MA_COLORS[k]}">— MA${n}</span> <b>${S.ma[k][i] == null ? '—' : pf(Math.round(S.ma[k][i] * (S.ma[k][i] < 100 ? 100 : 1)) / (S.ma[k][i] < 100 ? 100 : 1))}</b></span>`).join('')}</div></div>`;
    }

    // ── 互動 ──
    function snap(i, price) {
      if (!cfg.magnet || S.c[i] == null) return price;
      const cands = [S.o[i], S.h[i], S.l[i], S.c[i]];
      let best = price, bd = Infinity;
      cands.forEach((c) => { const d = Math.abs(G.Yp(c) - G.Yp(price)); if (d < bd) { bd = d; best = c; } });
      return bd < 14 ? best : price;
    }
    function hitLine(x, y) {
      for (let k = st.lines.length - 1; k >= 0; k--) {
        const ln = st.lines[k];
        if (ln.type === 'h') { if (Math.abs(G.Yp(ln.price) - y) < 6) return k; continue; }
        const x1 = G.X(idxOf(ln.p1.d)), y1 = G.Yp(ln.p1.p), x2 = G.X(idxOf(ln.p2.d)), y2 = G.Yp(ln.p2.p);
        const L = Math.hypot(x2 - x1, y2 - y1) || 1;
        const t = Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / (L * L)));
        if (Math.hypot(x - (x1 + t * (x2 - x1)), y - (y1 + t * (y2 - y1))) < 6) return k;
      }
      return -1;
    }
    let drag = null;
    cv.addEventListener('mousedown', (e) => {
      const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
      if (G && Math.abs(y - (G.vTop - 7)) <= 6) { drag = { sep: true }; return; }
      if (st.tool) return;
      const k = hitLine(x, y);
      if (k >= 0 && st.lines[k].type === 'h') { drag = { line: k, y0: y }; return; }
      drag = { x0: x, y0: y, s0: st.start, e0: st.end, off0: st.yOff, axis: x > G.W - G.padR };
    });
    window.addEventListener('mouseup', () => { if (drag && drag.line != null) saveLines(); if (drag && drag.sep) saveCfg(); drag = null; });
    cv.addEventListener('mousemove', (e) => {
      const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
      if (!G) return;
      cv.style.cursor = drag && drag.sep ? 'row-resize' : Math.abs(y - (G.vTop - 7)) <= 6 ? 'row-resize' : '';
      if (drag && drag.sep) { cfg.pr = Math.max(0.35, Math.min(0.85, (y - 4) / H)); drag.moved = true; draw(); return; }
      if (drag) {
        if (drag.line != null) { st.lines[drag.line].price = G.P(y); drag.moved = true; draw(); return; }
        if (drag.axis || st.yZoom > 1.01) { if (Math.abs(y - drag.y0) > 2) { st.yOff = drag.off0 + (y - drag.y0) / (G.pH - G.padT) * (G.hi - G.lo); drag.moved = true; } }
        const dk = Math.round((drag.x0 - x) / G.bw);
        if (dk && !drag.axis) {
          const span = drag.e0 - drag.s0;
          let s = drag.s0 + dk; s = Math.max(0, Math.min(S.dates.length - 1 - span, s));
          st.start = s; st.end = s + span; drag.moved = true;
        }
        draw(); return;
      }
      st.hover = Math.max(st.start, Math.min(st.end, G.I(x))); st.hoverY = y;
      if (st.pend) { const i = Math.max(0, Math.min(S.dates.length - 1, G.I(x))); st.pend.p2 = { d: S.dates[i], p: snap(i, G.P(y)) }; }
      draw();
    });
    cv.addEventListener('mouseleave', () => { st.hover = -1; draw(); });
    cv.addEventListener('click', (e) => {
      const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
      if (drag && drag.moved) return;
      if (y > G.pH) return;
      const i = G.I(x);
      if (i < 0 || i >= S.dates.length) return;
      const pt = { d: S.dates[i], p: snap(i, G.P(y)) };
      if (st.tool === 'h') { st.lines.push({ type: 'h', price: pt.p }); saveLines(); st.tool = null; syncUI(); draw(); return; }
      if (st.tool === 'trend' || st.tool === 'measure') {
        if (!st.pend) { st.pend = { p1: pt, p2: pt }; return; }
        if (st.tool === 'trend') { st.lines.push({ type: 'trend', p1: st.pend.p1, p2: pt }); saveLines(); }
        else st.measure = { type: 'measure', p1: st.pend.p1, p2: pt };
        st.pend = null; st.tool = null; syncUI(); draw(); return;
      }
      const k = hitLine(x, y);
      if (k >= 0) openEdit(k, x, y); else { st.measure = null; closeEdit(); draw(); }
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(); const x = e.clientX - r.left;
      if (x > G.W - G.padR) { st.yZoom = Math.max(0.3, Math.min(8, st.yZoom * (e.deltaY < 0 ? 1.12 : 0.89))); draw(); return; }
      const span = st.end - st.start;
      const ns = Math.max(15, Math.min(S.dates.length, Math.round(span * (e.deltaY < 0 ? 0.85 : 1.18))));
      const anchor = G.I(x), frac = (anchor - st.start) / Math.max(span, 1);
      let s = Math.round(anchor - frac * ns); s = Math.max(0, Math.min(S.dates.length - ns, s));
      st.start = s; st.end = Math.min(S.dates.length - 1, s + ns - 1);
      draw();
    }, { passive: false });

    function closeEdit() { const p = wrap.querySelector('.kl-edit'); if (p) p.remove(); st.editing = null; }
    function openEdit(k, x, y) {
      closeEdit(); st.editing = k;
      const ln = st.lines[k];
      const box = document.createElement('div'); box.className = 'kl-edit';
      box.style.left = Math.min(x + 10, G.W - 260) + 'px'; box.style.top = Math.max(0, y - 20) + 'px';
      box.innerHTML = ln.type === 'h'
        ? `水平線　名稱 <input data-f="name" value="${U.esc(ln.name || '')}" style="width:80px"><br>價格 <input data-f="price" type="number" step="0.01" value="${(+ln.price).toFixed(2)}">`
        : `趨勢線　名稱 <input data-f="name" value="${U.esc(ln.name || '')}" style="width:80px"><br>
           起點 <input data-f="d1" value="${ln.p1.d}" style="width:80px"> <input data-f="p1" type="number" step="0.01" value="${(+ln.p1.p).toFixed(2)}"><br>
           終點 <input data-f="d2" value="${ln.p2.d}" style="width:80px"> <input data-f="p2" type="number" step="0.01" value="${(+ln.p2.p).toFixed(2)}">`;
      box.innerHTML += `<div style="margin-top:6px;display:flex;gap:6px"><button class="btn sm primary" data-a="ok">確定</button><button class="btn sm" data-a="del" style="color:#d2403a">刪除</button><button class="btn sm" data-a="x">取消</button></div>`;
      wrap.appendChild(box);
      box.addEventListener('click', (e) => {
        const a = e.target.dataset.a; if (!a) return;
        if (a === 'del') st.lines.splice(k, 1);
        if (a === 'ok') {
          const v = (f) => box.querySelector(`[data-f="${f}"]`).value;
          ln.name = v('name');
          if (ln.type === 'h') ln.price = +v('price');
          else { ln.p1 = { d: v('d1'), p: +v('p1') }; ln.p2 = { d: v('d2'), p: +v('p2') }; }
        }
        saveLines(); closeEdit(); draw();
      });
      draw();
    }

    const onClick = (e) => {
      const t = e.target.closest('button,[data-tool]'); if (!t) return;
      if (t.dataset.tool) { st.tool = st.tool === t.dataset.tool ? null : t.dataset.tool; st.pend = null; syncUI(); return; }
      const grp = t.parentElement && t.parentElement.dataset.g;
      if (grp === 'mode' && !t.disabled) { cfg.mode = t.dataset.v; saveCfg(); rebuild(false); return; }
      if (grp === 'scale') { cfg.scale = t.dataset.v; saveCfg(); rebuild(true); return; }
      const a = t.dataset.act;
      if (a === 'clear' && st.lines.length && confirm('刪除這檔所有畫線？')) { st.lines = []; saveLines(); draw(); }
      if (a === 'reset') { rebuild(false); }
      if (a === 'center') { st.yZoom = 1; st.yOff = 0; draw(); }
      if (a === 'full') { const box = fsBox(); if (document.fullscreenElement) document.exitFullscreen(); else box.requestFullscreen && box.requestFullscreen(); }
      if (a === 'cmp') {
        const pop = (toolsEl || root).querySelector('.kl-cmppop'); pop.hidden = !pop.hidden;
        if (!pop.hidden) { pop.querySelector('.kl-cmpq').focus(); setTimeout(() => document.addEventListener('click', function off(ev) { if (!ev.target.closest('.kl-cmpwrap')) { pop.hidden = true; document.removeEventListener('click', off); } }), 0); }
        return;
      }
      if (a === 'cmpadd') {
        const inp = (toolsEl || root).querySelector('.kl-cmpq'); const q = inp.value.trim();
        if (!q) return;
        const r = IS.searchIndex(q, 1).stocks[0];
        if (!r) { U.toast('找不到 ' + q); return; }
        if (r === code || st.cmp.some((x) => x.code === r)) { inp.value = ''; return; }
        if (st.cmp.length >= 5) { U.toast('最多比較 5 檔'); return; }
        st.cmp.push({ code: r, on: true }); saveCmp(); inp.value = '';
        rebuild(true); return;
      }
      if (a === 'mkt') { IS.openGroupCompare(code); return; }
      if (a === 'fit') { st.start = 0; st.end = S.dates.length - 1; draw(); }
      if (a === 'maset') { const p2 = root.querySelector('.kl-maset'); p2.hidden = !p2.hidden; }
      if (a === 'help') { const h = root.querySelector('#kl-help'); h.hidden = !h.hidden; }
      if (a === 'copy') { const i = st.hover >= 0 ? st.hover : S.dates.length - 1; const txt = `${code} ${D.name(code)} ${S.dates[i]} 收 ${S.c[i]}`; if (navigator.clipboard) navigator.clipboard.writeText(txt); U.toast('已複製：' + txt); }
    };
    root.addEventListener('click', onClick);
    if (toolsEl) toolsEl.addEventListener('click', onClick);
    const onChange = (e) => {
      const t = e.target;
      if (t.dataset.k === 'magnet') cfg.magnet = t.checked;
      if (t.dataset.k === 'tri') cfg.tri = t.checked;
      if (t.dataset.k === 'ma') cfg.ma = t.checked;
      if (t.dataset.k === 'vma') cfg.vma = t.checked;
      if (t.dataset.k === 'vmaN') cfg.vmaN = Math.max(2, +t.value || 20);
      if (t.dataset.man != null) cfg.maN[+t.dataset.man] = Math.max(2, +t.value || cfg.maN[+t.dataset.man]);
      saveCfg(); rebuild(true);
    };
    (toolsEl || root).addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('kl-cmpq')) { e.preventDefault(); (toolsEl || root).querySelector('[data-act="cmpadd"]').click(); } });
    root.addEventListener('change', onChange);
    if (toolsEl) toolsEl.addEventListener('change', onChange);
    const ro = new ResizeObserver(() => draw()); ro.observe(wrap);
    rebuild(false);
    return { reload() { raw = IS.klineSeries(code); rebuild(true); } };
  };

  // ═══ 大盤族群比較 (參考站: 個股 vs 同子產業成員、族群平均、所屬市場指數) ═══
  const PEER_COLORS = ['#5b8fd6', '#e8894a', '#4fb06a', '#e0679a', '#a07ad6', '#c9a23a', '#3fb5c0', '#b8755f', '#7a8a99', '#d1a3c7'];
  const PEER_SOFT = ['#a9c3ea', '#f3c3a1', '#a8d9b5', '#f0b3cc', '#cfb9ee', '#e6d29c', '#a3dbe0', '#dcbcae', '#c2cad2', '#e8cde2'];
  /** opt: { span, idx: 'taiex' (自選清單一律用加權), title: 'sub' (標題改「子產業 走勢比較（n 家）」) } */
  IS.openGroupCompare = async function (code, opt = {}) {
    const sub = D.subOf(code);
    if (!sub) { U.toast('這檔沒有所屬子產業'); return; }
    const otc = opt.idx === 'taiex' ? false : D.marketLabel(code) === '上櫃';
    const idxName = otc ? '櫃買指數' : '加權指數';
    const peers = sub.codes.filter((c) => c !== code);
    const st = { span: opt.span || 20, from: null, show: new Set([code, 'avg', 'idx']) };
    const ttl = opt.title === 'sub' ? `<b>${U.esc(sub.name)}</b><span class="vs">走勢比較（${sub.codes.length} 家）</span>` : `<b>${U.esc(D.name(code))} ${code}</b><span class="vs">vs ${U.esc(sub.name)}（${peers.length} 家）</span>`;
    const box = IS.modal.open(`<div class="gc-head">${ttl}
        <span class="gc-seg"><button data-s="intraday" disabled title="尚無盤中分時資料">分時</button><button data-s="5">近 5 日</button><button data-s="10">近 10 日</button><button data-s="20">近 20 日</button><button data-s="c">自訂</button></span>
        <span class="gc-cust" hidden>起 <input type="date" id="gc-from"> <button id="gc-go">套用</button></span>
        <button class="gc-x" title="關閉"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 5l14 14M19 5 5 19"/></svg></button></div>
      <div class="gc-chips" id="gc-chips"></div><div class="gc-chart" id="gc-chart"></div>`, 2, 'gc');
    box.querySelector('.gc-x').onclick = () => IS.modal.close(2);
    const colorOf = (c) => (c === code ? '#1ea5b8' : PEER_COLORS[peers.indexOf(c) % PEER_COLORS.length]);
    const softOf = (c) => (c === code ? '#1ea5b8' : PEER_SOFT[peers.indexOf(c) % PEER_SOFT.length]);
    const chips = () => {
      const ch = (k, name, col, on) => `<button class="gc-chip ${on ? 'on' : ''}" data-k="${k}"><i style="background:${col}"></i>${U.esc(name)}</button>`;
      box.querySelector('#gc-chips').innerHTML = [code].concat(peers).map((c) => ch(c, D.name(c), st.show.has(c) ? colorOf(c) : softOf(c), st.show.has(c))).join('')
        + '<span class="gc-sep"></span>' + ch('avg', '族群平均', '#13294b', st.show.has('avg')) + ch('idx', idxName, '#555', st.show.has('idx'))
        + '<span class="gc-sep"></span><button class="gc-act" data-a="co">只有公司</button><button class="gc-act" data-a="all">全部</button>';
      U.$$('.gc-chip', box).forEach((b) => (b.onclick = () => { const k = b.dataset.k; st.show.has(k) ? st.show.delete(k) : st.show.add(k); draw(); }));
      U.$$('.gc-act', box).forEach((b) => (b.onclick = () => {
        st.show = new Set([code].concat(peers));
        if (b.dataset.a === 'all') { st.show.add('avg'); st.show.add('idx'); }
        draw();
      }));
    };
    const cv = document.createElement('canvas'); box.querySelector('#gc-chart').appendChild(cv);
    const tip = document.createElement('div'); tip.className = 'chart-tip'; tip.hidden = true; box.querySelector('#gc-chart').appendChild(tip);
    let G = null, hover = -1;
    async function draw() {
      chips();
      U.$$('.gc-seg button', box).forEach((b) => b.classList.toggle('on', st.from ? b.dataset.s === 'c' : +b.dataset.s === st.span));
      const ii = D.dateIdx[IS.curDate()];
      let from;
      if (st.from) { await D.ensureFor(ii, 400); from = D.dates.findIndex((d) => d >= st.from); if (from < 0 || from >= ii) from = Math.max(0, ii - 20); }
      else { await D.ensureFor(ii, st.span + 1); from = Math.max(0, ii - st.span); }
      const cur = D.dateIdx[IS.curDate()];
      const to = cur;
      const ret = (c) => { const s0 = D.S[c]; if (!s0) return null; const arr = []; for (let j = from; j <= to; j++) arr.push(s0.cf[from] && s0.cf[j] ? (s0.cf[j] / s0.cf[from] - 1) * 100 : null); return arr; };
      const all = {}; [code].concat(peers).forEach((c) => (all[c] = ret(c)));
      const n = to - from + 1;
      const avg = []; for (let k = 0; k < n; k++) avg.push(U.mean([code].concat(peers).map((c) => (all[c] ? all[c][k] : null))));
      const ix = otc ? D.tpex : D.taiex; const idx = []; for (let j = from; j <= to; j++) idx.push(ix[from] && ix[j] ? (ix[j] / ix[from] - 1) * 100 : null);
      const ser = [];
      peers.forEach((c) => { if (st.show.has(c) && all[c]) ser.push({ k: c, name: D.name(c), v: all[c], col: colorOf(c), lw: 1.8 }); });
      if (st.show.has('idx')) ser.push({ k: 'idx', name: idxName, v: idx, col: '#555', lw: 1.6, dash: true });
      if (st.show.has('avg')) ser.push({ k: 'avg', name: '族群平均', v: avg, col: '#13294b', lw: 3 });
      if (st.show.has(code) && all[code]) ser.push({ k: code, name: D.name(code), v: all[code], col: '#1ea5b8', lw: 2.6 });
      const labels = []; for (let j = from; j <= to; j++) labels.push(D.dates[j]);
      const W = box.querySelector('#gc-chart').clientWidth || 1200, H = 500, dpr = window.devicePixelRatio || 1;
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      const padL = 62, padR = 190, padT = 18, padB = 40, iw = W - padL - padR, ih = H - padT - padB;
      let lo = 0, hi = 0; ser.forEach((s) => s.v.forEach((x) => { if (x != null) { lo = Math.min(lo, x); hi = Math.max(hi, x); } }));
      const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
      const raw = (hi - lo) / 6, mag = Math.pow(10, Math.floor(Math.log10(raw)));
      const stp = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || 10 * mag;
      const X = (k) => padL + (n <= 1 ? iw : iw * k / (n - 1)), Y = (v) => padT + ih * (1 - (v - lo) / (hi - lo));
      G = { padL, iw, n };
      g.font = '14px "Noto Serif TC", serif';
      for (let v = Math.ceil(lo / stp) * stp; v <= hi; v += stp) {
        const vv = +v.toPrecision(10), y = Y(vv);
        g.strokeStyle = vv === 0 ? '#8d9aa5' : '#eceff2'; g.lineWidth = vv === 0 ? 1.3 : 1; g.beginPath(); g.moveTo(padL, y); g.lineTo(padL + iw, y); g.stroke();
        g.fillStyle = '#8b9095'; g.textAlign = 'right'; g.fillText(`${vv > 0 ? '+' : ''}${U.fmt(vv, stp < 1 ? 1 : 0)}%`, padL - 8, y + 5);
      }
      const nx = Math.min(6, n); g.textAlign = 'center'; g.fillStyle = '#8b9095';
      for (let j = 0; j < nx; j++) { const k = Math.round(j * (n - 1) / Math.max(1, nx - 1)); g.fillText(U.md(labels[k]), X(k), H - 12); }
      const ends = [];
      ser.forEach((s) => {
        g.strokeStyle = s.col; g.lineWidth = s.lw; g.setLineDash(s.dash ? [5, 4] : []); g.lineJoin = 'round';
        g.beginPath(); let pen = false; s.v.forEach((x, k) => { if (x == null) { pen = false; return; } if (pen) g.lineTo(X(k), Y(x)); else g.moveTo(X(k), Y(x)); pen = true; }); g.stroke(); g.setLineDash([]);
        let lk = s.v.length - 1; while (lk >= 0 && s.v[lk] == null) lk--;
        if (lk >= 0) { g.fillStyle = s.col; g.beginPath(); g.arc(X(lk), Y(s.v[lk]), 4, 0, 7); g.fill(); ends.push({ s, y: Y(s.v[lk]), v: s.v[lk] }); }
      });
      // 右側標籤 (避免重疊)
      ends.sort((a, b) => a.y - b.y);
      for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 26) ends[k].y = ends[k - 1].y + 26;
      const over = ends.length ? ends[ends.length - 1].y - (padT + ih) : 0; if (over > 0) ends.forEach((e) => (e.y -= over));
      ends.forEach((e) => {
        const x0 = padL + iw + 14;
        g.font = '13px "Noto Serif TC", serif';
        const nw = g.measureText(e.s.name).width + 30;
        g.fillStyle = '#eef1f4'; rr(g, x0, e.y - 11, nw, 22, 11); g.fill();
        g.fillStyle = e.s.col; g.beginPath(); g.arc(x0 + 11, e.y, 4, 0, 7); g.fill();
        g.fillStyle = '#2c3a44'; g.textAlign = 'left'; g.fillText(e.s.name, x0 + 20, e.y + 5);
        const txt = `${e.v > 0 ? '+' : ''}${U.fmt(e.v, 1)}%`; const vw = g.measureText(txt).width + 18;
        g.fillStyle = e.v >= 0 ? '#fde4e4' : '#ddf3e6'; rr(g, x0 + nw + 6, e.y - 11, vw, 22, 11); g.fill();
        g.fillStyle = e.v >= 0 ? '#d2403a' : '#1e9a52'; g.textAlign = 'center'; g.fillText(txt, x0 + nw + 6 + vw / 2, e.y + 5);
      });
      if (hover >= 0 && hover < n) {
        g.strokeStyle = 'rgba(30,60,80,.35)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(hover), padT); g.lineTo(X(hover), padT + ih); g.stroke(); g.setLineDash([]);
        tip.innerHTML = `<b>${U.ymd(labels[hover])}</b><br>` + ser.slice().reverse().map((s) => `<span style="color:${s.col}">●</span> ${U.esc(s.name)}：${s.v[hover] == null ? '—' : U.sgn(s.v[hover], 2, '%')}`).join('<br>');
        tip.hidden = false; tip.style.left = (X(hover) > W - 420 ? X(hover) - 200 : X(hover) + 14) + 'px'; tip.style.top = '20px';
      } else tip.hidden = true;
    }
    function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
    cv.addEventListener('mousemove', (e) => { if (!G) return; const r = cv.getBoundingClientRect(); const k = Math.round((e.clientX - r.left - G.padL) / G.iw * (G.n - 1)); const nh = k >= 0 && k < G.n ? k : -1; if (nh !== hover) { hover = nh; draw(); } });
    cv.addEventListener('mouseleave', () => { hover = -1; draw(); });
    U.$$('.gc-seg button', box).forEach((b) => (b.onclick = () => {
      if (b.disabled) return;
      if (b.dataset.s === 'c') { const c = box.querySelector('.gc-cust'); c.hidden = !c.hidden; return; }
      st.span = +b.dataset.s; st.from = null; box.querySelector('.gc-cust').hidden = true; draw();
    }));
    box.querySelector('#gc-go').onclick = () => { const v = box.querySelector('#gc-from').value; if (v) { st.from = v.replace(/-/g, ''); box.querySelector('.gc-cust').hidden = true; draw(); } };
    draw();
  };

})();
