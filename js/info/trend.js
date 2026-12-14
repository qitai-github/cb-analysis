/* 資訊整合系統 — 走勢比較圖共用元件
 * IS.trendDraw: 期間起點歸零的累積報酬線 + 右側名稱/數值標籤 (個股「大盤族群比較」、產業觀測比較圖、產生影片共用)
 * IS.trendVideo: 比較圖「產生影片」(滾動區間 / 從起點累積),1920×1080,用 MediaRecorder 錄成 mp4 (不支援時 webm) */
(function () {
  'use strict';
  const IS = window.IS, U = IS.U, D = IS.D;

  function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }

  /**
   * g: 已設好縮放的 2D context。opt: { W, H, labels(YYYYMMDD[]), series[{k,name,v[],col,lw,dash}], hover, fs(字級),
   *   padL, padR, padT, padB, nX (x 軸「實際長度」,影片動畫用小數), lo/hi (固定 y 範圍,影片平滑用) }
   * 回傳 { X, Y, padL, iw, n, boxes:[{k,x,y,w,h}] } —— boxes 是右側標籤的點擊範圍
   */
  IS.trendDraw = function (g, opt) {
    const { W, H, labels, series: ser } = opt;
    const fs = opt.fs || 14;
    const padL = opt.padL ?? 62, padR = opt.padR ?? 190, padT = opt.padT ?? 18, padB = opt.padB ?? 40;
    const iw = W - padL - padR, ih = H - padT - padB;
    const n = labels.length, nX = opt.nX || n;
    let lo = opt.lo, hi = opt.hi;
    if (lo == null || hi == null) {
      lo = 0; hi = 0; ser.forEach((s) => s.v.forEach((x) => { if (x != null) { lo = Math.min(lo, x); hi = Math.max(hi, x); } }));
      const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    }
    const raw = (hi - lo) / 6, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const stp = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || 10 * mag;
    const X = (k) => padL + (nX <= 1 ? iw : iw * k / (nX - 1)), Y = (v) => padT + ih * (1 - (v - lo) / (hi - lo));
    const font = (px) => `${px}px "Noto Serif TC", serif`;
    g.font = font(fs);
    for (let v = Math.ceil(lo / stp) * stp; v <= hi; v += stp) {
      const vv = +v.toPrecision(10), y = Y(vv);
      g.strokeStyle = vv === 0 ? '#8d9aa5' : '#eceff2'; g.lineWidth = (vv === 0 ? 1.3 : 1) * fs / 14; g.beginPath(); g.moveTo(padL, y); g.lineTo(padL + iw, y); g.stroke();
      g.fillStyle = '#8b9095'; g.textAlign = 'right'; g.fillText(`${vv > 0 ? '+' : ''}${U.fmt(vv, stp < 1 ? 1 : 0)}%`, padL - 8 * fs / 14, y + 5 * fs / 14);
    }
    const nx = Math.min(6, n); g.textAlign = 'center'; g.fillStyle = '#8b9095';
    for (let j = 0; j < nx; j++) { const k = Math.round(j * (n - 1) / Math.max(1, nx - 1)); if (labels[k]) g.fillText(U.md(labels[k]), X(k), H - 12 * fs / 14); }
    const ends = [];
    ser.forEach((s) => {
      g.strokeStyle = s.col; g.lineWidth = s.lw * fs / 14; g.setLineDash(s.dash ? [5 * fs / 14, 4 * fs / 14] : []); g.lineJoin = 'round';
      g.beginPath(); let pen = false; s.v.forEach((x, k) => { if (x == null) { pen = false; return; } if (pen) g.lineTo(X(k), Y(x)); else g.moveTo(X(k), Y(x)); pen = true; }); g.stroke(); g.setLineDash([]);
      let lk = s.v.length - 1; while (lk >= 0 && s.v[lk] == null) lk--;
      if (lk >= 0) { g.fillStyle = s.col; g.beginPath(); g.arc(X(lk), Y(s.v[lk]), 4 * fs / 14, 0, 7); g.fill(); ends.push({ s, y: Y(s.v[lk]), v: s.v[lk] }); }
    });
    // 右側標籤 (依位置排,太近就往下推,超出底部整串往上)
    const gap = 26 * fs / 14, bh = 22 * fs / 14;
    ends.sort((a, b) => a.y - b.y);
    for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < gap) ends[k].y = ends[k - 1].y + gap;
    const over = ends.length ? ends[ends.length - 1].y - (padT + ih) : 0; if (over > 0) ends.forEach((e) => (e.y -= over));
    const boxes = [];
    ends.forEach((e) => {
      const x0 = padL + iw + 14 * fs / 14;
      g.font = font(fs - 1);
      const nw = g.measureText(e.s.name).width + 30 * fs / 14;
      g.fillStyle = '#eef1f4'; rr(g, x0, e.y - bh / 2, nw, bh, bh / 2); g.fill();
      g.fillStyle = e.s.col; g.beginPath(); g.arc(x0 + 11 * fs / 14, e.y, 4 * fs / 14, 0, 7); g.fill();
      g.fillStyle = '#2c3a44'; g.textAlign = 'left'; g.fillText(e.s.name, x0 + 20 * fs / 14, e.y + 5 * fs / 14);
      const txt = `${e.v > 0 ? '+' : ''}${U.fmt(e.v, 1)}%`; const vw = g.measureText(txt).width + 18 * fs / 14;
      g.fillStyle = e.v >= 0 ? '#fde4e4' : '#ddf3e6'; rr(g, x0 + nw + 6, e.y - bh / 2, vw, bh, bh / 2); g.fill();
      g.fillStyle = e.v >= 0 ? '#d2403a' : '#1e9a52'; g.textAlign = 'center'; g.fillText(txt, x0 + nw + 6 + vw / 2, e.y + 5 * fs / 14);
      boxes.push({ k: e.s.k, x: x0, y: e.y - bh / 2, w: nw + 6 + vw, h: bh });
    });
    const hv = opt.hover;
    if (hv != null && hv >= 0 && hv < n) {
      g.strokeStyle = 'rgba(30,60,80,.35)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(hv), padT); g.lineTo(X(hv), padT + ih); g.stroke(); g.setLineDash([]);
    }
    return { X, Y, padL, iw, n, boxes, lo, hi };
  };

  /** 期間報酬 (%):codes 平均;from 那天歸零 */
  IS.retSeries = function (codes, from, to) {
    const out = [];
    for (let j = from; j <= to; j++) out.push(U.mean(codes.map((c) => { const s = D.S[c]; return s && s.cf[from] && s.cf[j] ? (s.cf[j] / s.cf[from] - 1) * 100 : null; })));
    return out;
  };
  IS.idxSeries = function (arr, from, to) {
    const out = []; for (let j = from; j <= to; j++) out.push(arr[from] && arr[j] ? (arr[j] / arr[from] - 1) * 100 : null); return out;
  };

  // ═════ 產生影片 ═════
  /**
   * box: 掛設定面板的容器 (比較圖彈窗)。o: { title, items:[{k,name,col,lw,dash,codes?|idx?}], span (目前區間天數), endIdx, minIdx }
   */
  IS.trendVideo = function (box, o) {
    const old = box.querySelector('.tv-panel'); if (old) { old.remove(); return; }
    const vs = { mode: 'roll', start: 'earliest', speed: 1, name: o.title, from: null, url: null, ext: 'webm', busy: false };
    const el = document.createElement('div'); el.className = 'tv-panel'; box.appendChild(el);
    const earliest = Math.max(0, o.minIdx);
    const curStart = Math.max(0, o.endIdx - o.span);
    const startIdx = () => (vs.start === 'earliest' ? earliest : vs.start === 'current' ? curStart : Math.max(earliest, D.dates.findIndex((d) => d >= vs.from)));
    const frames = () => {
      const s0 = startIdx();
      return vs.mode === 'roll' ? Math.max(1, o.endIdx - (s0 + o.span) + 1) : Math.max(1, o.endIdx - s0);
    };
    const paint = () => {
      const s0 = startIdx(), nf = frames(), sec = Math.round(nf * vs.speed + 2);
      const a = vs.mode === 'roll' ? s0 + o.span : s0 + 1;
      el.innerHTML = `<div class="tv-h"><b>產生影片</b><button class="tv-x" title="關閉">✕</button></div>
        <div class="tv-r"><span class="l">方式</span>${[['roll', '滾動區間'], ['cum', '從起點累積']].map(([v, l]) => `<button data-mode="${v}" class="${vs.mode === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="tv-r"><span class="l">起點</span><button data-start="earliest" class="${vs.start === 'earliest' ? 'on' : ''}">最早（${U.md(D.dates[earliest])}）</button><button data-start="current" class="${vs.start === 'current' ? 'on' : ''}">目前起點（${U.md(D.dates[curStart])}）</button><button data-start="date" class="${vs.start === 'date' ? 'on' : ''}">指定日期</button>${vs.start === 'date' ? `<input type="date" id="tv-date" value="${vs.from ? U.ymdDash(vs.from) : ''}">` : ''}</div>
        <div class="tv-r"><span class="l">速度</span>${[[1, '每日 1 秒'], [0.5, '每日 0.5 秒'], [0.25, '每日 0.25 秒']].map(([v, l]) => `<button data-speed="${v}" class="${vs.speed === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="tv-r"><span class="l">名稱</span><button data-rename>✎ 改名</button><span class="tv-name">${U.esc(vs.name)}</span></div>
        <div class="tv-info">橫式 1920×1080｜約 ${Math.floor(sec / 60)} 分 ${sec % 60} 秒（${U.md(D.dates[vs.mode === 'roll' ? s0 : s0])}～${U.md(D.dates[o.endIdx])}，${nf} 天${vs.mode === 'roll' ? `，區間 ${o.span} 日` : ''}）</div>
        <div class="tv-act">${vs.url ? `<video class="tv-prev" src="${vs.url}" controls muted></video><div class="tv-btns"><button class="tv-play">▶ 播放影片</button><a class="tv-dl" href="${vs.url}" download="${U.esc(vs.name)}.${vs.ext}">⬇ 下載影片</a><button class="tv-go sec">重新產生</button></div>`
          : `<button class="tv-go" ${vs.busy ? 'disabled' : ''}>${vs.busy ? '產生中…' : '開始產生'}</button><span class="tv-prog"></span>`}</div>
        <div class="tv-note">產生時請停留在這個分頁（切到別的分頁瀏覽器會暫停繪圖）。${a > o.endIdx ? '' : ''}</div>`;
      el.querySelector('.tv-x').onclick = () => el.remove();
      U.$$('[data-mode]', el).forEach((b) => (b.onclick = () => { vs.mode = b.dataset.mode; reset(); }));
      U.$$('[data-start]', el).forEach((b) => (b.onclick = () => { vs.start = b.dataset.start; reset(); }));
      U.$$('[data-speed]', el).forEach((b) => (b.onclick = () => { vs.speed = +b.dataset.speed; reset(); }));
      const di = el.querySelector('#tv-date'); if (di) di.onchange = () => { vs.from = di.value.replace(/-/g, ''); reset(); };
      el.querySelector('[data-rename]').onclick = () => { const n = prompt('影片名稱', vs.name); if (n) { vs.name = n; paint(); } };
      U.$$('.tv-go', el).forEach((b) => (b.onclick = () => record()));
      const pl = el.querySelector('.tv-play'); if (pl) pl.onclick = () => bigPlay(vs.url);
    };
    const reset = () => { if (vs.busy) return; if (vs.url) { URL.revokeObjectURL(vs.url); vs.url = null; } paint(); };

    async function record() {
      if (vs.busy) return;
      if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { U.toast('這個瀏覽器不支援錄影 (請用 Chrome / Edge)'); return; }
      if (vs.url) { URL.revokeObjectURL(vs.url); vs.url = null; }
      vs.busy = true; paint();
      const s0 = startIdx(), end = o.endIdx;
      await D.ensureFor(end, end - s0 + 2);
      const W = 1920, H = 1080;
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      // 每個「影格日」的視窗
      const wins = [];
      if (vs.mode === 'roll') for (let t = s0 + o.span; t <= end; t++) wins.push([t - o.span, t]);
      else for (let t = s0 + 1; t <= end; t++) wins.push([s0, t]);
      const serOf = (a, b) => o.items.map((it) => ({ k: it.k, name: it.name, col: it.col, lw: it.lw, dash: it.dash,
        v: it.codes ? IS.retSeries(it.codes, a, b) : IS.idxSeries(it.idx, a, b) }));
      const W0 = wins.map(([a, b]) => { const s = serOf(a, b); let lo = 0, hi = 0; s.forEach((x) => x.v.forEach((y) => { if (y != null) { lo = Math.min(lo, y); hi = Math.max(hi, y); } })); const p = (hi - lo) * 0.08 || 1; return { a, b, s, lo: lo - p, hi: hi + p }; });
      const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
      vs.ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
      const stream = cv.captureStream(30);
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 });
      const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((r) => (rec.onstop = r));
      const lerp = (a, b, p) => a + (b - a) * p;
      const frame = (k, p) => {
        // k: 目前影格日、p: 往下一個影格日的進度 (0~1)
        const A = W0[k], B = W0[Math.min(k + 1, W0.length - 1)];
        const lo = lerp(A.lo, B.lo, p), hi = lerp(A.hi, B.hi, p);
        let ser, labels, nX;
        if (vs.mode === 'roll') {
          ser = A.s.map((s, i) => ({ ...s, v: s.v.map((y, j) => (y == null || B.s[i].v[j] == null ? y : lerp(y, B.s[i].v[j], p))) }));
          labels = D.dates.slice(p < 0.5 ? A.a : B.a, (p < 0.5 ? A.b : B.b) + 1); nX = labels.length;
        } else {
          // 累積: 多畫一段往下一天延伸的線段
          ser = A.s.map((s, i) => { const nv = s.v.slice(); const nxt = B.s[i].v[B.s[i].v.length - 1]; if (k + 1 < W0.length && p > 0 && nxt != null && nv[nv.length - 1] != null) nv.push(lerp(nv[nv.length - 1], nxt, p)); return { ...s, v: nv }; });
          labels = D.dates.slice(A.a, A.b + 1 + (p > 0 && k + 1 < W0.length ? 1 : 0)); nX = (A.b - A.a + 1) + (k + 1 < W0.length ? p : 0);
        }
        g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, W, H);
        g.fillStyle = '#0f3349'; g.fillRect(0, 0, W, 110);
        g.fillStyle = '#fff'; g.font = 'bold 46px "Noto Serif TC", serif'; g.textAlign = 'left'; g.fillText(vs.name, 60, 72);
        g.font = '34px "Noto Serif TC", serif'; g.textAlign = 'right'; g.fillStyle = '#f1d9a6';
        const cur = labels[labels.length - 1] || D.dates[A.b];
        g.fillText(`${U.ymd(D.dates[vs.mode === 'roll' ? (p < 0.5 ? A.a : B.a) : A.a])} ～ ${U.ymd(p < 0.5 ? D.dates[A.b] : D.dates[B.b])}`, W - 60, 72);
        g.save(); g.translate(0, 130);
        IS.trendDraw(g, { W, H: H - 200, labels, series: ser, fs: 28, padL: 130, padR: 420, padT: 30, padB: 70, lo, hi, nX });
        g.restore();
        g.fillStyle = '#9aa1a7'; g.font = '26px "Noto Serif TC", serif'; g.textAlign = 'left';
        g.fillText(vs.mode === 'roll' ? `滾動 ${o.span} 日累積報酬（區間起點歸零）` : `自 ${U.ymd(D.dates[s0])} 起累積報酬`, 60, H - 30);
        g.textAlign = 'right'; g.fillStyle = '#c58a22'; g.font = 'bold 30px "Noto Serif TC", serif'; g.fillText('資訊整合系統', W - 60, H - 30);
        void cur;
      };
      frame(0, 0);
      rec.start(250);
      const per = vs.speed * 1000, total = W0.length * per + 2000;
      const t0 = performance.now();
      const prog = el.querySelector('.tv-prog');
      await new Promise((res) => {
        const tick = () => {
          const el2 = performance.now() - t0;
          const pos = Math.min(W0.length - 1, el2 / per);
          const k = Math.floor(pos), p = Math.min(1, (pos - k) * 1.6); // 前段移動、後段停留
          frame(k, k >= W0.length - 1 ? 0 : p);
          if (prog) prog.textContent = `${Math.min(100, Math.round(el2 / total * 100))}%`;
          if (el2 >= total) res(); else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      rec.stop(); await done;
      vs.url = URL.createObjectURL(new Blob(chunks, { type: mime.split(';')[0] }));
      vs.busy = false;
      if (document.body.contains(el)) paint();
    }
    function bigPlay(url) {
      const m = document.createElement('div'); m.className = 'tv-big';
      m.innerHTML = `<div class="tv-big-in"><video src="${url}" controls autoplay></video><button class="tv-big-x">✕</button></div>`;
      m.onclick = (e) => { if (e.target === m || e.target.classList.contains('tv-big-x')) m.remove(); };
      document.body.appendChild(m);
    }
    paint();
  };
})();
