// Canvas viewer: draws the pattern as vectors at the current zoom (so zoom never blurs),
// with board lines, rulers, colour selection with outline lengths, and photo-check marks.
(function (H) {
  'use strict';
  const R = H.regions;

  const RT = 24, RL = 34; // ruler sizes (CSS px)

  function viewer(canvas, hooks) {
    const ctx = canvas.getContext('2d');
    const st = {
      P: null, L: null, s: 10, tx: 0, ty: 0, cw: 0, ch: 0, dpr: 1,
      opt: { grid: true, boards: true, codes: false, square: false, count: 'edges' },
      sel: null, focus: null, marks: [], hover: null, theme: {},
    };
    let raf = 0;

    // Custom properties hold light-dark(...) values that canvas cannot parse; resolve each one
    // through a probe element's computed colour.
    const probe = document.createElement('span');
    probe.style.display = 'none';
    canvas.parentNode.append(probe);
    function readTheme() {
      const v = (n) => { probe.style.color = `var(${n})`; return getComputedStyle(probe).color; };
      st.theme = {
        bg: v('--bg'), board: v('--board'), peg: v('--peg'), ink: v('--ink'), muted: v('--muted'),
        line: v('--grid'), line5: v('--grid5'), boardLine: v('--board-line'), panel: v('--panel'),
        accent: v('--accent'), sun: v('--sun'), labelBg: v('--label-bg'), labelInk: v('--label-ink'),
      };
    }

    function render() {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; draw(ctx, st, true); });
    }

    function resize() {
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const changed = r.width !== st.cw || r.height !== st.ch;
      st.cw = r.width; st.ch = r.height; st.dpr = dpr;
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      if (changed && st.needFit) fit();
      else if (changed && performance.now() < (st.refitUntil || 0)) {
        if (st.focus) zoomToRect(st.focus.x0, st.focus.y0, st.focus.cols, st.focus.rows); else fit();
      }
      render();
    }

    function clampView() {
      if (!st.P) return;
      const s = st.s;
      const L = st.L;
      const x0 = -L.ox * s, y0 = -L.oy * s, x1 = (L.bx * L.n - L.ox) * s, y1 = (L.by * L.n - L.oy) * s;
      const m = 60;
      st.tx = Math.min(st.cw - m - x0, Math.max(RL + m - x1, st.tx));
      st.ty = Math.min(st.ch - m - y0, Math.max(RT + m - y1, st.ty));
    }

    function zoomToRect(x0, y0, cols, rows, pad) {
      if (!st.cw) { st.needFit = true; return; }
      pad = pad == null ? 16 : pad;
      const aw = st.cw - RL - pad * 2, ah = st.ch - RT - pad * 2;
      st.s = Math.max(1, Math.min(80, Math.min(aw / cols, ah / rows)));
      st.tx = RL + pad + (aw - cols * st.s) / 2 - x0 * st.s;
      st.ty = RT + pad + (ah - rows * st.s) / 2 - y0 * st.s;
      render();
      hooks.onView && hooks.onView(st.s);
    }

    function fit() {
      if (!st.P) return;
      st.needFit = !st.cw;
      const L = st.L;
      zoomToRect(-L.ox, -L.oy, L.bx * L.n, L.by * L.n);
    }

    function zoomAt(f, px, py) {
      const ns = Math.max(1, Math.min(140, st.s * f));
      const k = ns / st.s;
      st.tx = px - (px - st.tx) * k;
      st.ty = py - (py - st.ty) * k;
      st.s = ns;
      clampView();
      render();
      hooks.onView && hooks.onView(st.s);
    }

    function cellAt(px, py) {
      if (!st.P) return null;
      const x = Math.floor((px - st.tx) / st.s), y = Math.floor((py - st.ty) / st.s);
      if (x < 0 || y < 0 || x >= st.P.w || y >= st.P.h) return null;
      return { x, y, code: st.P.codes[y * st.P.w + x] };
    }

    function buildSel(code, x, y) {
      const P = st.P;
      const cmask = R.colorMask(P, code);
      const sel = { code, x, y, cmask, cSegs: R.outline(cmask, P.w, P.h), total: R.maskSize(cmask),
        regions: R.regionCount(P, code) };
      if (x != null) {
        sel.rmask = R.regionMask(P, x, y);
        sel.size = R.maskSize(sel.rmask);
      }
      const m = sel.rmask || cmask;
      sel.segs = x != null ? R.outline(m, P.w, P.h) : sel.cSegs;
      sel.rowRuns = R.runs(m, P.w, P.h, 'row');
      sel.colRuns = R.runs(m, P.w, P.h, 'col');
      return sel;
    }

    function select(code, x, y) {
      st.sel = code ? buildSel(code, x, y) : null;
      render();
      hooks.onSelect && hooks.onSelect(st.sel);
    }

    // ---- pointer handling: drag to pan, wheel / pinch to zoom, tap to select ----
    const ptrs = new Map();
    let down = null, pinch = null;

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (ptrs.size === 1) down = { x: e.offsetX, y: e.offsetY, tx: st.tx, ty: st.ty, moved: false };
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        if (down) down.moved = true;
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (pinch && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        st.tx += mx - pinch.mx; st.ty += my - pinch.my;
        zoomAt(d / pinch.d, mx, my);
        pinch = { d, mx, my };
        return;
      }
      if (down && ptrs.size === 1) {
        const dx = e.offsetX - down.x, dy = e.offsetY - down.y;
        if (!down.moved && Math.hypot(dx, dy) > 5) { down.moved = true; canvas.classList.add('panning'); }
        if (down.moved) { st.tx = down.tx + dx; st.ty = down.ty + dy; clampView(); render(); }
        return;
      }
      const c = cellAt(e.offsetX, e.offsetY);
      const key = c ? c.x + ',' + c.y : '';
      if (key !== (st.hover ? st.hover.x + ',' + st.hover.y : '')) {
        st.hover = c;
        render();
        hooks.onHover && hooks.onHover(c);
      }
    });
    const up = (e) => {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (ptrs.size === 0) {
        canvas.classList.remove('panning');
        if (down && !down.moved) {
          const c = cellAt(e.offsetX, e.offsetY);
          if (c && c.code) select(c.code, c.x, c.y);
          else select(null);
        }
        down = null;
      }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); down = null; pinch = null; });
    canvas.addEventListener('pointerleave', () => {
      if (st.hover) { st.hover = null; render(); hooks.onHover && hooks.onHover(null); }
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = e.deltaMode === 1 ? 33 : 1;
      zoomAt(Math.exp(-e.deltaY * k * 0.0015), e.offsetX, e.offsetY);
    }, { passive: false });
    canvas.addEventListener('dblclick', (e) => zoomAt(2, e.offsetX, e.offsetY));
    canvas.addEventListener('keydown', (e) => {
      const c = [st.cw / 2, st.ch / 2];
      if (e.key === '+' || e.key === '=') zoomAt(1.25, ...c);
      else if (e.key === '-') zoomAt(0.8, ...c);
      else if (e.key === '0') fit();
      else if (e.key === 'Escape') select(null);
      else if (e.key.startsWith('Arrow')) {
        const d = 40;
        if (e.key === 'ArrowLeft') st.tx += d;
        if (e.key === 'ArrowRight') st.tx -= d;
        if (e.key === 'ArrowUp') st.ty += d;
        if (e.key === 'ArrowDown') st.ty -= d;
        clampView(); render();
      } else return;
      e.preventDefault();
    });

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    readTheme();

    return {
      setPattern(P, L, keepView) {
        st.P = P; st.L = L; st.sel = null; st.marks = []; st.focus = null;
        if (!keepView) fit(); else render();
        hooks.onSelect && hooks.onSelect(null);
      },
      setLayout(L) { st.L = L; fit(); },
      setOptions(o) { Object.assign(st.opt, o); render(); },
      select, selectCode(code) { select(code, null, null); },
      reselect() { if (st.sel) select(st.sel.code, st.sel.x, st.sel.y); },
      get selection() { return st.sel; },
      setFocus(rect) {
        st.focus = rect;
        if (rect) zoomToRect(rect.x0, rect.y0, rect.cols, rect.rows); else fit();
      },
      setMarks(m) { st.marks = m || []; render(); },
      zoomToCell(x, y, cells) {
        const n = cells || 13;
        zoomToRect(x - (n >> 1), y - (n >> 1), n, n);
      },
      // Refit to the pattern (or the focused board) when the canvas changes size in the next moment.
      refitOnResize(ms) { st.refitUntil = performance.now() + (ms || 1000); },
      fit, zoomBy(f) { zoomAt(f, (st.cw + RL) / 2, (st.ch + RT) / 2); },
      theme() { readTheme(); render(); },
      render, state: st,
    };
  }

  // ---------------- drawing ----------------

  function pill(ctx, text, cx, cy, size, bg, fg) {
    ctx.font = `700 ${size}px Nunito, system-ui, sans-serif`;
    const w = Math.max(size * 1.25, ctx.measureText(text).width + size * 0.7), h = size * 1.45;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.fillText(text, cx, cy + size * 0.05);
  }

  // Draw the whole scene. live = on-screen (hover + rulers follow the view); export uses the same code.
  function draw(ctx, st, live) {
    const { P, L, s, tx, ty, cw, ch, dpr, opt, sel, focus, theme: T } = st;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = T.bg;
    ctx.fillRect(0, 0, cw, ch);
    if (!P || !L) return;
    const byCode = H.palette.byCode;
    const n = L.n;
    const gx0 = -L.ox, gy0 = -L.oy, gx1 = L.bx * n - L.ox, gy1 = L.by * n - L.oy;
    const X = (x) => tx + x * s, Y = (y) => ty + y * s;

    // board area
    ctx.fillStyle = T.board;
    for (let br = 0; br < L.by; br++) {
      for (let bc = 0; bc < L.bx; bc++) {
        const x = X(gx0 + bc * n), y = Y(gy0 + br * n);
        ctx.beginPath();
        ctx.roundRect(x + 1, y + 1, n * s - 2, n * s - 2, Math.min(10, s));
        ctx.fill();
      }
    }

    const vx0 = Math.max(gx0, Math.floor((RL - tx) / s)), vy0 = Math.max(gy0, Math.floor((RT - ty) / s));
    const vx1 = Math.min(gx1, Math.ceil((cw - tx) / s)), vy1 = Math.min(gy1, Math.ceil((ch - ty) / s));

    // grid lines between beads
    if (opt.grid && s >= 7) {
      ctx.lineWidth = 1;
      for (const [strong, col] of [[false, T.line], [true, T.line5]]) {
        if (!strong && s < 12) continue;
        ctx.strokeStyle = col;
        ctx.beginPath();
        for (let x = vx0; x <= vx1; x++) {
          const g = x + L.ox;
          if (g % n === 0 || (g % 5 === 0) !== strong) continue;
          const px = Math.round(X(x)) + 0.5;
          ctx.moveTo(px, Y(Math.max(vy0, gy0))); ctx.lineTo(px, Y(Math.min(vy1, gy1)));
        }
        for (let y = vy0; y <= vy1; y++) {
          const g = y + L.oy;
          if (g % n === 0 || (g % 5 === 0) !== strong) continue;
          const py = Math.round(Y(y)) + 0.5;
          ctx.moveTo(X(Math.max(vx0, gx0)), py); ctx.lineTo(X(Math.min(vx1, gx1)), py);
        }
        ctx.stroke();
      }
    }

    // beads, batched by colour and dim state
    const groups = new Map();
    const pegs = [];
    for (let y = vy0; y < vy1; y++) {
      for (let x = vx0; x < vx1; x++) {
        const inside = x >= 0 && y >= 0 && x < P.w && y < P.h;
        const c = inside ? P.codes[y * P.w + x] : 0;
        if (!c) { pegs.push(x, y); continue; }
        let dim = sel && c !== sel.code;
        if (focus && (x < focus.x0 || y < focus.y0 || x >= focus.x0 + focus.cols || y >= focus.y0 + focus.rows)) dim = true;
        const k = c * 2 + (dim ? 1 : 0);
        let g = groups.get(k);
        if (!g) { g = []; groups.set(k, g); }
        g.push(x, y);
      }
    }
    if (s >= 6) {
      ctx.fillStyle = T.peg;
      ctx.beginPath();
      const pr = s * 0.08;
      for (let i = 0; i < pegs.length; i += 2) {
        const cx = X(pegs[i] + 0.5), cy = Y(pegs[i + 1] + 0.5);
        ctx.moveTo(cx + pr, cy); ctx.arc(cx, cy, pr, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    const round = !opt.square && s >= 5;
    const rad = s * 0.47;
    const holes = [];
    for (const [k, pts] of groups) {
      const code = k >> 1, dim = k & 1;
      const e = byCode.get(code);
      ctx.globalAlpha = dim ? 0.2 : 1;
      ctx.fillStyle = e.hex;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        const x = X(pts[i]), y = Y(pts[i + 1]);
        if (round) { ctx.moveTo(x + s / 2 + rad, y + s / 2); ctx.arc(x + s / 2, y + s / 2, rad, 0, Math.PI * 2); }
        else ctx.rect(x + (s > 8 ? 0.5 : 0), y + (s > 8 ? 0.5 : 0), s - (s > 8 ? 1 : 0), s - (s > 8 ? 1 : 0));
      }
      ctx.fill();
      // a darker rim keeps light beads (white, cream) apart from the board and empty pegs;
      // zoomed out, only light beads get it, or the whole pattern would look darker
      if (s >= 6 || (s >= 2 && H.color.luminance(e.rgb) > 0.6)) {
        ctx.strokeStyle = H.color.shade(e.rgb, s >= 6 ? -0.38 : -0.3);
        ctx.lineWidth = s >= 6 ? Math.max(0.8, s * 0.05) : Math.max(0.6, s * 0.1);
        ctx.stroke();
      }
      if (!dim) holes.push([e, pts]);
    }
    ctx.globalAlpha = 1;
    const showCodes = opt.codes && s >= 20;
    if (round && s >= 9 && !showCodes) {
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.beginPath();
      const hr = s * 0.15;
      for (const [, pts] of holes) {
        for (let i = 0; i < pts.length; i += 2) {
          const cx = X(pts[i] + 0.5), cy = Y(pts[i + 1] + 0.5);
          ctx.moveTo(cx + hr, cy); ctx.arc(cx, cy, hr, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }
    if (showCodes) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.min(16, s * 0.36)}px Nunito, system-ui, sans-serif`;
      for (const [e, pts] of holes) {
        ctx.fillStyle = H.color.luminance(e.rgb) > 0.3 ? '#161a2b' : '#ffffff';
        for (let i = 0; i < pts.length; i += 2) ctx.fillText(e.label, X(pts[i] + 0.5), Y(pts[i + 1] + 0.52));
      }
    }

    // board borders + names
    if (opt.boards) {
      ctx.strokeStyle = T.boardLine;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let bc = 0; bc <= L.bx; bc++) { const x = Math.round(X(gx0 + bc * n)); ctx.moveTo(x, Y(gy0)); ctx.lineTo(x, Y(gy1)); }
      for (let br = 0; br <= L.by; br++) { const y = Math.round(Y(gy0 + br * n)); ctx.moveTo(X(gx0), y); ctx.lineTo(X(gx1), y); }
      ctx.stroke();
      if (L.count > 1 && n * s > 50) {
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (let br = 0; br < L.by; br++) {
          for (let bc = 0; bc < L.bx; bc++) {
            pill(ctx, H.pattern.boardName(br, bc), X(gx0 + bc * n) + 22, Y(gy0 + br * n) + 14, 12, T.labelBg, T.labelInk);
          }
        }
      }
    }

    // selection outline and counts
    if (sel) {
      const path = (segs) => {
        ctx.beginPath();
        for (const g of segs) { ctx.moveTo(X(g.x1), Y(g.y1)); ctx.lineTo(X(g.x2), Y(g.y2)); }
      };
      ctx.lineCap = 'round';
      path(sel.cSegs);
      ctx.strokeStyle = T.ink; ctx.lineWidth = Math.max(2, Math.min(4, s * 0.18)); ctx.stroke();
      if (sel.rmask) {
        path(sel.segs);
        ctx.strokeStyle = T.labelBg; ctx.lineWidth = Math.max(4, Math.min(8, s * 0.32)); ctx.stroke();
        ctx.strokeStyle = T.sun; ctx.lineWidth = Math.max(2, Math.min(4.5, s * 0.17)); ctx.stroke();
      }
      ctx.lineCap = 'butt';
      if (s >= 13 && opt.count !== 'none') {
        const fs = Math.max(10, Math.min(16, s * 0.46));
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (opt.count === 'edges') {
          for (const g of sel.segs) {
            const cx = (g.x1 + g.x2) / 2 + g.nx * 0.5, cy = (g.y1 + g.y2) / 2 + g.ny * 0.5;
            if (cx < vx0 - 1 || cx > vx1 + 1 || cy < vy0 - 1 || cy > vy1 + 1) continue;
            pill(ctx, String(g.len), X(cx), Y(cy), fs, T.labelBg, T.labelInk);
          }
        } else {
          const list = opt.count === 'rows' ? sel.rowRuns : sel.colRuns;
          for (const r of list) {
            const cx = r.axis === 'row' ? r.x + r.len / 2 : r.x + 0.5;
            const cy = r.axis === 'row' ? r.y + 0.5 : r.y + r.len / 2;
            if (cx < vx0 - 1 || cx > vx1 + 1 || cy < vy0 - 1 || cy > vy1 + 1) continue;
            pill(ctx, String(r.len), X(cx), Y(cy), fs, T.labelBg, T.labelInk);
          }
        }
      }
    }

    // photo-check marks
    for (const m of st.marks) {
      const cx = X(m.x + 0.5), cy = Y(m.y + 0.5), r = Math.max(5, s * 0.62);
      ctx.setLineDash(m.sure ? [] : [4, 3]);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = T.accent; ctx.lineWidth = 2.5; ctx.stroke();
    }
    ctx.setLineDash([]);

    if (live && st.hover) {
      ctx.strokeStyle = T.ink; ctx.lineWidth = 2;
      ctx.strokeRect(X(st.hover.x) + 1, Y(st.hover.y) + 1, s - 2, s - 2);
    }

    drawRulers(ctx, st, vx0, vx1, vy0, vy1);
  }

  function drawRulers(ctx, st, vx0, vx1, vy0, vy1) {
    const { L, s, tx, ty, cw, ch, theme: T } = st;
    const n = L.n;
    ctx.fillStyle = T.panel;
    ctx.fillRect(0, 0, cw, RT);
    ctx.fillRect(0, 0, RL, ch);
    ctx.strokeStyle = T.line5; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, RT - 0.5); ctx.lineTo(cw, RT - 0.5); ctx.moveTo(RL - 0.5, 0); ctx.lineTo(RL - 0.5, ch); ctx.stroke();
    const step = s >= 22 ? 1 : s >= 9 ? 5 : s >= 4 ? 10 : n;
    ctx.font = '600 12px Nunito, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const hov = st.hover;
    ctx.save();
    ctx.beginPath(); ctx.rect(RL, 0, cw - RL, RT); ctx.clip();
    ctx.textAlign = 'center';
    for (let x = vx0; x < vx1; x++) {
      const local = ((x + L.ox) % n) + 1;
      const px = tx + (x + 0.5) * s;
      if (hov && hov.x === x) {
        ctx.fillStyle = T.sun; ctx.fillRect(tx + x * s, 0, s, RT);
      }
      if (local === 1 || local % step === 0 || (hov && hov.x === x)) {
        ctx.fillStyle = hov && hov.x === x ? '#161a2b' : local === 1 ? T.ink : T.muted;
        ctx.fillText(String(local), px, RT / 2 + 1);
      }
    }
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.rect(0, RT, RL, ch - RT); ctx.clip();
    ctx.textAlign = 'center';
    for (let y = vy0; y < vy1; y++) {
      const local = ((y + L.oy) % n) + 1;
      const py = ty + (y + 0.5) * s;
      if (hov && hov.y === y) {
        ctx.fillStyle = T.sun; ctx.fillRect(0, ty + y * s, RL, s);
      }
      if (local === 1 || local % step === 0 || (hov && hov.y === y)) {
        ctx.fillStyle = hov && hov.y === y ? '#161a2b' : local === 1 ? T.ink : T.muted;
        ctx.fillText(String(local), RL / 2, py + 1);
      }
    }
    ctx.restore();
    ctx.fillStyle = T.panel;
    ctx.fillRect(0, 0, RL, RT);
  }

  // Downloads are always drawn in the light theme so they print well.
  const LIGHT = { bg: '#ffffff', board: '#e8ebf1', peg: '#cdd2dc', ink: '#161a2b', muted: '#585e72',
    line: 'rgba(22,26,43,0.09)', line5: 'rgba(22,26,43,0.3)', boardLine: '#0b5fd0', panel: '#f3f4f8',
    accent: '#d81f2a', sun: '#ffc928', labelBg: '#161a2b', labelInk: '#ffffff' };

  // Render the full pattern to a new canvas for download.
  function exportCanvas(src, opt) {
    const P = src.P, L = src.L;
    const s = opt.s || 22;
    const legendRows = opt.legend || [];
    const cols = L.bx * L.n, rows = L.by * L.n;
    const legendH = legendRows.length ? 40 + Math.ceil(legendRows.length / 3) * 30 : 0;
    const cw = RL + cols * s + 16, ch = RT + rows * s + 16 + legendH;
    const cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    const ctx = cv.getContext('2d');
    const st = { P, L, s, tx: RL + 8 + L.ox * s, ty: RT + 8 + L.oy * s, cw, ch: ch - legendH, dpr: 1,
      opt: { ...src.opt, codes: true }, sel: null, focus: null, marks: [], hover: null, theme: LIGHT };
    draw(ctx, st, false);
    if (legendH) {
      ctx.fillStyle = LIGHT.bg;
      ctx.fillRect(0, ch - legendH, cw, legendH);
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillStyle = LIGHT.ink;
      ctx.font = '700 16px Nunito, system-ui, sans-serif';
      ctx.fillText(opt.title || '', 16, ch - legendH + 20);
      const colW = Math.max(220, (cw - 32) / 3);
      legendRows.forEach((r, i) => {
        const x = 16 + (i % 3) * colW, y = ch - legendH + 50 + Math.floor(i / 3) * 30;
        ctx.fillStyle = r.hex; ctx.beginPath(); ctx.arc(x + 10, y, 10, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = LIGHT.ink; ctx.font = '600 14px Nunito, system-ui, sans-serif';
        ctx.fillText(`${r.label} ${r.name}: ${r.count}`, x + 28, y);
      });
    }
    return cv;
  }

  H.viewer = viewer;
  H.exportCanvas = exportCanvas;
  H.RULER = { RT, RL };
})(globalThis.Hama = globalThis.Hama || {});
