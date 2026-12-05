// Crop and cut-out editor: a crop frame, a rough line drawn around the figure (which can snap to
// the figure by itself), and taps that remove areas of one colour (such as the background).
// Zoom with the scroll wheel, the buttons or two fingers. Works with mouse, pen and touch.
(function (H) {
  'use strict';
  const touchy = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const T = {
    hint: {
      crop: 'Dra i hjørnene eller kantene på rammen. Dra inni den for å flytte den, eller utenfor for å tegne en ny.',
      lasso: 'Tegn en grov strek rundt figuren. Fest til figuren gjør at den krymper inn til kanten av figuren.',
      wand: 'Trykk på et område for å fjerne det, for eksempel rester av bakgrunnen. Trykk igjen for å fjerne mer.',
    },
    zoom: touchy ? 'Zoom og flytt med to fingre.' : 'Rull for å zoome, dra med høyre museknapp for å flytte.',
    noSnap: 'Fant ingen tydelig bakgrunn langs streken, så den brukes slik den er tegnet. Trykk bort resten med Fjern område.',
    pixel: (w, h) => `Resultat: ${w} × ${h} piksler, én perle hver`,
    part: (pw, ph) => `Beholder ${pw} % av bredden og ${ph} % av høyden på bildet`,
    whole: 'Hele bildet brukes',
    empty: 'Ingenting er igjen. Angre, eller senk toleransen.',
    noBg: 'Fant ingen tydelig bakgrunnsfarge langs kanten. Trykk på bakgrunnen med Fjern område i stedet.',
    same: 'Det området er allerede fjernet.',
  };
  const $ = (id) => document.getElementById(id);
  const dlg = $('editor');
  if (!dlg) return;
  const cv = $('edCv'), stage = $('edStage');
  const PAD = 18, ZSTEP = 1.6;
  const ed = {
    base: null, pixel: false, cut: null, hist: [], tool: 'lasso', keep: null, rect: null, box: null, snapped: -1,
    prev: document.createElement('canvas'), s: 1, ox: 0, oy: 0, fit: 1, max: 40, zoomed: false, W: 0, H: 0,
    drag: null, line: null, down: null, onApply: null, timer: 0,
    touches: new Map(), pinch: null, pan: null, ignore: false, space: false,
  };
  const blank = () => ({ crop: null, lasso: null, snap: false, ops: [], tol: H.cut.TOL });
  const r5 = (v) => Math.round(v * 1e5) / 1e5;
  const trims = () => !!(ed.cut.lasso || ed.cut.ops.length);

  function open(o) {
    ed.base = o.base; ed.pixel = !!o.pixel; ed.onApply = o.onApply;
    ed.cut = { ...blank(), ...(o.cut ? JSON.parse(JSON.stringify(o.cut)) : {}) };
    ed.hist = []; ed.drag = null; ed.line = null; ed.down = null;
    ed.zoomed = false; ed.W = 0; ed.touches.clear(); ed.pinch = ed.pan = null; ed.ignore = false;
    ed.prev.width = ed.base.width; ed.prev.height = ed.base.height;
    $('edTol').value = ed.cut.tol;
    setTool(ed.cut.crop && !trims() ? 'crop' : 'lasso');
    if (!dlg.open) dlg.showModal();
    recompute();
    layout();
  }

  function setTool(t) {
    ed.tool = t;
    dlg.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === t));
    $('edHint').textContent = T.hint[t] + ' ' + T.zoom;
    setCursor();
    draw();
  }
  function setCursor() {
    cv.style.cursor = ed.pan ? 'grabbing' : ed.space ? 'grab' : ed.tool === 'wand' ? 'pointer' : 'crosshair';
  }

  // ---- what is kept, and the faded preview of what is removed ----
  function recompute() {
    const b = ed.base, w = b.width, h = b.height, d = b.data;
    const m = H.cut.mask(b, ed.cut);
    ed.keep = m.keep; ed.rect = m.rect; ed.snapped = m.snapped;
    if (ed.cut.lasso) $('edSnap').checked = !!ed.cut.snap;
    ed.box = H.cut.outRect(ed.cut, m.keep, m.rect, w, h);
    const g = ed.prev.getContext('2d');
    const id = g.createImageData(w, h), o = id.data, r = m.rect;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x, j = i * 4;
        o[j] = d[j]; o[j + 1] = d[j + 1]; o[j + 2] = d[j + 2];
        const inCrop = x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
        o[j + 3] = inCrop && !m.keep[i] ? d[j + 3] * 0.16 : d[j + 3];
      }
    }
    g.putImageData(id, 0, 0);
    info();
    draw();
  }
  const keptCount = () => { let n = 0; for (let i = 0; i < ed.keep.length; i++) n += ed.keep[i]; return n; };

  function info(msg) {
    const el = $('edInfo');
    $('edApply').disabled = !ed.box;
    $('edUndo').disabled = !ed.hist.length;
    if (msg) { el.textContent = msg; return; }
    if (!ed.box) { el.textContent = T.empty; return; }
    const bw = ed.box.x1 - ed.box.x0, bh = ed.box.y1 - ed.box.y0;
    if (!H.cut.active(ed.cut)) el.textContent = T.whole;
    else if (ed.pixel) el.textContent = T.pixel(bw, bh);
    else el.textContent = T.part(Math.round((100 * bw) / ed.base.width), Math.round((100 * bh) / ed.base.height));
  }

  function push() { ed.hist.push(JSON.stringify(ed.cut)); if (ed.hist.length > 60) ed.hist.shift(); }
  function undo() {
    if (!ed.hist.length) return;
    ed.cut = JSON.parse(ed.hist.pop());
    $('edTol').value = ed.cut.tol;
    recompute();
  }

  // ---- drawing ----
  function layout() {
    if (!dlg.open) return;
    const r = stage.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
    const w = ed.base.width, h = ed.base.height;
    let fit = Math.max(0.01, Math.min((r.width - 2 * PAD) / w, (r.height - 2 * PAD) / h));
    if (ed.pixel && fit > 1) fit = Math.floor(fit); // whole screen pixels per art pixel keeps it crisp
    const mid = ed.zoomed && ed.W ? toImg([ed.W / 2, ed.H / 2]) : null; // zoomed in: keep the middle in view
    ed.fit = fit; ed.max = Math.max(fit * 3, 40); ed.W = r.width; ed.H = r.height;
    if (mid) view(ed.s, [r.width / 2, r.height / 2], mid);
    else { ed.s = fit; ed.zoomed = false; place(0, 0); }
  }

  // Move the picture to (ox, oy), kept in view: centred while it fits, else with no gap at the edges.
  function place(ox, oy) {
    const at = (o, size, room) => Math.round(size <= room - 2 * PAD ? (room - size) / 2 : Math.max(room - PAD - size, Math.min(PAD, o)));
    ed.ox = at(ox, ed.base.width * ed.s, ed.W);
    ed.oy = at(oy, ed.base.height * ed.s, ed.H);
    $('edZoomOut').disabled = $('edFit').disabled = !ed.zoomed;
    $('edZoomIn').disabled = ed.s >= ed.max * 0.999;
    draw();
  }
  // Show the picture at scale s, with picture point ip at screen point sp.
  function view(s, sp, ip) {
    ed.s = Math.max(ed.fit, Math.min(ed.max, s));
    ed.zoomed = ed.s > ed.fit * 1.001;
    place(sp[0] - ip[0] * ed.s, sp[1] - ip[1] * ed.s);
  }
  function zoomBy(f, sp) {
    if (!ed.base) return;
    sp = sp || [ed.W / 2, ed.H / 2];
    view(ed.s * f, sp, toImg(sp));
  }
  function fitView() { ed.zoomed = false; layout(); }

  const cropPx = () => {
    const c = ed.cut.crop, w = ed.base.width, h = ed.base.height;
    return c ? [c[0] * w, c[1] * h, c[2] * w, c[3] * h] : null;
  };

  function polyPath(g, pts, closed) {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, ed.ox + x * ed.s, ed.oy + y * ed.s));
    if (closed) g.closePath();
  }

  function draw() {
    if (!dlg.open || !ed.base) return;
    const g = cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
    const W = cv.width / dpr, Hh = cv.height / dpr, s = ed.s, ox = ed.ox, oy = ed.oy;
    const w = ed.base.width, h = ed.base.height, iw = w * s, ih = h * s;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, Hh);
    // only the part of the picture in view is drawn, so zooming in stays quick
    const vx0 = Math.max(ox, 0), vy0 = Math.max(oy, 0), vx1 = Math.min(ox + iw, W), vy1 = Math.min(oy + ih, Hh);
    if (vx1 > vx0 && vy1 > vy0) {
      // checkerboard under the picture, so removed parts show
      g.fillStyle = '#ffffff'; g.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
      g.save();
      g.beginPath(); g.rect(vx0, vy0, vx1 - vx0, vy1 - vy0); g.clip();
      g.fillStyle = '#d7dae3';
      const q = 10;
      for (let y = Math.floor((vy0 - oy) / q); oy + y * q < vy1; y++) {
        for (let x = Math.floor((vx0 - ox) / q); ox + x * q < vx1; x++) if ((x + y) % 2 === 0) g.fillRect(ox + x * q, oy + y * q, q, q);
      }
      g.restore();
      const sx0 = Math.max(0, Math.floor((vx0 - ox) / s)), sy0 = Math.max(0, Math.floor((vy0 - oy) / s));
      const sx1 = Math.min(w, Math.ceil((vx1 - ox) / s)), sy1 = Math.min(h, Math.ceil((vy1 - oy) / s));
      g.imageSmoothingEnabled = !ed.pixel && s < 2;
      g.drawImage(ed.prev, sx0, sy0, sx1 - sx0, sy1 - sy0, ox + sx0 * s, oy + sy0 * s, (sx1 - sx0) * s, (sy1 - sy0) * s);
    }

    // crop frame, the outside darkened
    const c = ed.drag ? ed.drag.crop : cropPx() || (ed.tool === 'crop' ? [0, 0, w, h] : null);
    if (c) {
      const x0 = ox + c[0] * s, y0 = oy + c[1] * s, x1 = ox + c[2] * s, y1 = oy + c[3] * s;
      g.fillStyle = 'rgba(10, 12, 20, .55)';
      g.fillRect(ox, oy, iw, y0 - oy); g.fillRect(ox, y1, iw, oy + ih - y1);
      g.fillRect(ox, y0, x0 - ox, y1 - y0); g.fillRect(x1, y0, ox + iw - x1, y1 - y0);
      g.lineWidth = 2; g.strokeStyle = '#ffffff'; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      if (ed.tool === 'crop') {
        g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.5)';
        g.beginPath();
        for (let k = 1; k < 3; k++) {
          g.moveTo(x0 + ((x1 - x0) * k) / 3, y0); g.lineTo(x0 + ((x1 - x0) * k) / 3, y1);
          g.moveTo(x0, y0 + ((y1 - y0) * k) / 3); g.lineTo(x1, y0 + ((y1 - y0) * k) / 3);
        }
        g.stroke();
        const hs = 12;
        for (const [hx, hy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1], [x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]]) {
          g.fillStyle = '#ffffff'; g.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
          g.lineWidth = 1.5; g.strokeStyle = '#161a2b'; g.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
        }
      }
    }

    // the drawn line around the figure
    if (ed.cut.lasso && !ed.line) {
      const L = ed.cut.lasso, pts = [];
      for (let i = 0; i < L.length; i += 2) pts.push([L[i] * w, L[i + 1] * h]);
      polyPath(g, pts, true);
      g.globalAlpha = ed.snapped > 0 ? 0.45 : 1; // snapped: the figure's own edge is what counts
      g.setLineDash([6, 5]); g.lineWidth = 3; g.strokeStyle = 'rgba(22,26,43,.7)'; g.stroke();
      g.lineWidth = 1.5; g.strokeStyle = '#ffffff'; g.stroke();
      g.setLineDash([]); g.globalAlpha = 1;
    }
    if (ed.line && ed.line.length > 1) {
      polyPath(g, ed.line, false);
      g.lineJoin = g.lineCap = 'round';
      g.lineWidth = 6; g.strokeStyle = 'rgba(22,26,43,.75)'; g.stroke();
      g.lineWidth = 3; g.strokeStyle = '#ffc928'; g.stroke();
      const a = ed.line[0], b = ed.line[ed.line.length - 1];
      g.beginPath(); g.moveTo(ox + b[0] * s, oy + b[1] * s); g.lineTo(ox + a[0] * s, oy + a[1] * s);
      g.setLineDash([4, 6]); g.lineWidth = 2; g.strokeStyle = '#ffc928'; g.stroke(); g.setLineDash([]);
    }

    // what becomes the picture, after cutting out
    if (ed.box && trims() && !ed.drag && !ed.line) {
      const b = ed.box;
      g.setLineDash([8, 6]); g.lineWidth = 2; g.strokeStyle = '#e3262f';
      g.strokeRect(ox + b.x0 * s - 1, oy + b.y0 * s - 1, (b.x1 - b.x0) * s + 2, (b.y1 - b.y0) * s + 2);
      g.setLineDash([]);
    }
  }

  // ---- pointer input ----
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const toImg = (p) => [(p[0] - ed.ox) / ed.s, (p[1] - ed.oy) / ed.s];
  const clampImg = ([x, y]) => [Math.max(0, Math.min(ed.base.width, x)), Math.max(0, Math.min(ed.base.height, y))];

  function hitCrop(p, c, touch) {
    const R = touch ? 24 : 12, s = ed.s;
    const X0 = ed.ox + c[0] * s, Y0 = ed.oy + c[1] * s, X1 = ed.ox + c[2] * s, Y1 = ed.oy + c[3] * s;
    const [x, y] = p;
    const nx = Math.abs(x - X0) < R ? 'w' : Math.abs(x - X1) < R ? 'e' : '';
    const ny = Math.abs(y - Y0) < R ? 'n' : Math.abs(y - Y1) < R ? 's' : '';
    if (nx && ny) return ny + nx;
    const mx = Math.abs(x - (X0 + X1) / 2) < R, my = Math.abs(y - (Y0 + Y1) / 2) < R;
    if (nx && y > Y0 && y < Y1) return nx;
    if (ny && x > X0 && x < X1) return ny;
    if (mx && my) return 'move';
    if (x > X0 && x < X1 && y > Y0 && y < Y1) return 'move';
    return 'new';
  }
  const CURSOR = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', move: 'move', new: 'crosshair' };

  // A second finger: zoom and move instead of drawing.
  function startPinch() {
    ed.line = null; ed.drag = null; ed.down = null; ed.pan = null; ed.ignore = true;
    const [a, b] = [...ed.touches.values()];
    ed.pinch = { d: Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1])), s: ed.s, ip: toImg([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) };
    draw();
  }

  cv.addEventListener('pointerdown', (e) => {
    if (!ed.base) return;
    const p = pos(e);
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch') {
      ed.touches.set(e.pointerId, p);
      if (ed.touches.size >= 2) { startPinch(); return; }
    }
    if (ed.ignore || ed.pinch || ed.pan || ed.down) return;
    if (e.button === 1 || e.button === 2 || (e.button === 0 && ed.space)) {
      ed.pan = { p, ox: ed.ox, oy: ed.oy }; setCursor(); return;
    }
    if (e.button !== 0) return;
    ed.down = p; ed.moved = false; ed.pid = e.pointerId;
    if (ed.tool === 'crop') {
      const c = cropPx() || [0, 0, ed.base.width, ed.base.height];
      ed.drag = { kind: hitCrop(p, c, e.pointerType !== 'mouse'), start: clampImg(toImg(p)), from: c.slice(), crop: c.slice() };
    } else if (ed.tool === 'lasso') {
      ed.line = [clampImg(toImg(p))];
    }
  });

  cv.addEventListener('pointermove', (e) => {
    const p = pos(e);
    if (e.pointerType === 'touch' && ed.touches.has(e.pointerId)) {
      ed.touches.set(e.pointerId, p);
      if (ed.pinch && ed.touches.size >= 2) {
        const [a, b] = [...ed.touches.values()];
        view(ed.pinch.s * (Math.hypot(a[0] - b[0], a[1] - b[1]) / ed.pinch.d), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ed.pinch.ip);
        return;
      }
    }
    if (ed.pan) { place(ed.pan.ox + p[0] - ed.pan.p[0], ed.pan.oy + p[1] - ed.pan.p[1]); return; }
    if (ed.ignore || (ed.down && e.pointerId !== ed.pid)) return;
    if (ed.down && Math.hypot(p[0] - ed.down[0], p[1] - ed.down[1]) > 6) ed.moved = true;
    const w = ed.base ? ed.base.width : 0, h = ed.base ? ed.base.height : 0;
    if (ed.drag) {
      const [ix, iy] = clampImg(toImg(p)), [sx, sy] = ed.drag.start, f = ed.drag.from, k = ed.drag.kind;
      let [x0, y0, x1, y1] = f;
      const min = ed.pixel ? 1 : Math.max(2, 8 / ed.s);
      if (k === 'move') {
        const dx = Math.max(-x0, Math.min(w - x1, ix - sx)), dy = Math.max(-y0, Math.min(h - y1, iy - sy));
        x0 += dx; x1 += dx; y0 += dy; y1 += dy;
      } else if (k === 'new') {
        x0 = Math.min(sx, ix); x1 = Math.max(sx, ix); y0 = Math.min(sy, iy); y1 = Math.max(sy, iy);
      } else {
        if (k.includes('w')) x0 = Math.min(ix, x1 - min);
        if (k.includes('e')) x1 = Math.max(ix, x0 + min);
        if (k.includes('n')) y0 = Math.min(iy, y1 - min);
        if (k.includes('s')) y1 = Math.max(iy, y0 + min);
      }
      if (ed.pixel) { x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1); }
      ed.drag.crop = [Math.max(0, x0), Math.max(0, y0), Math.min(w, x1), Math.min(h, y1)];
      draw();
    } else if (ed.line) {
      const q = clampImg(toImg(p)), last = ed.line[ed.line.length - 1];
      if (Math.hypot(q[0] - last[0], q[1] - last[1]) * ed.s >= 3) { ed.line.push(q); draw(); }
    } else if (ed.tool === 'crop' && ed.base && e.pointerType === 'mouse' && !ed.space) {
      cv.style.cursor = CURSOR[hitCrop(p, cropPx() || [0, 0, w, h], false)];
    }
  });

  function endPointer(e, cancel) {
    const w = ed.base.width, h = ed.base.height;
    ed.down = null;
    if (ed.drag) {
      const d = ed.drag, c = d.crop;
      ed.drag = null;
      const real = c[2] - c[0] >= 1 && c[3] - c[1] >= 1 && (d.kind !== 'new' || ed.moved);
      if (!cancel && real && c.join() !== d.from.join()) {
        push();
        const full = c[0] <= 0 && c[1] <= 0 && c[2] >= w && c[3] >= h;
        ed.cut.crop = full ? null : [r5(c[0] / w), r5(c[1] / h), r5(c[2] / w), r5(c[3] / h)];
        recompute();
      } else draw();
    } else if (ed.line) {
      let pts = ed.line;
      ed.line = null;
      let area = 0;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) area += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
      if (!cancel && pts.length >= 3 && Math.abs(area / 2) * ed.s * ed.s > 200) {
        if (pts.length > 1500) pts = pts.filter((_, i) => i % Math.ceil(pts.length / 1500) === 0);
        push();
        ed.cut.lasso = pts.flatMap(([x, y]) => [r5(x / w), r5(y / h)]);
        ed.cut.snap = $('edSnap').checked;
        recompute();
        if (ed.cut.snap && ed.snapped === 0) info(T.noSnap);
      } else draw();
    } else if (!cancel && ed.tool === 'wand' && !ed.moved) {
      const [ix, iy] = toImg(pos(e));
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) return;
      if (!ed.keep[Math.floor(iy) * w + Math.floor(ix)]) { info(T.same); return; }
      push();
      ed.cut.ops.push({ x: r5((Math.floor(ix) + 0.5) / w), y: r5((Math.floor(iy) + 0.5) / h) });
      recompute();
    }
  }
  function up(e, cancel) {
    if (!ed.base) return;
    if (e.pointerType === 'touch') {
      ed.touches.delete(e.pointerId);
      if (ed.pinch) {
        if (ed.touches.size >= 2) startPinch(); else ed.pinch = null;
      }
      if (ed.ignore) { if (!ed.touches.size) ed.ignore = false; return; } // the fingers of a pinch do nothing else
    }
    if (ed.pan) { ed.pan = null; setCursor(); return; }
    if (!ed.down || e.pointerId !== ed.pid) return;
    endPointer(e, cancel);
  }
  cv.addEventListener('pointerup', (e) => up(e, false));
  cv.addEventListener('pointercancel', (e) => up(e, true));
  cv.addEventListener('contextmenu', (e) => e.preventDefault()); // the right button moves the picture
  cv.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no auto-scroll
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 300 : 1;
    zoomBy(Math.exp(Math.max(-0.7, Math.min(0.7, -e.deltaY * k * 0.0025))), pos(e));
  }, { passive: false });

  // ---- buttons ----
  dlg.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
  $('edAuto').onclick = () => {
    const before = keptCount();
    push();
    ed.cut.ops.push({ a: 1 });
    recompute();
    if (keptCount() === before) { ed.hist.pop(); ed.cut.ops.pop(); recompute(); info(T.noBg); }
  };
  $('edUndo').onclick = undo;
  $('edReset').onclick = () => {
    if (!H.cut.active(ed.cut)) return;
    push();
    ed.cut = { ...blank(), tol: ed.cut.tol };
    recompute();
  };
  $('edTol').addEventListener('input', (e) => {
    ed.cut.tol = +e.target.value;
    clearTimeout(ed.timer);
    if (ed.cut.ops.length || (ed.cut.lasso && ed.cut.snap)) ed.timer = setTimeout(recompute, 90);
  });
  $('edSnap').addEventListener('change', (e) => {
    if (!ed.cut.lasso) return; // used for the next line drawn
    push();
    ed.cut.snap = e.target.checked;
    recompute();
    if (ed.cut.snap && ed.snapped === 0) info(T.noSnap);
  });
  $('edZoomIn').onclick = () => zoomBy(ZSTEP);
  $('edZoomOut').onclick = () => zoomBy(1 / ZSTEP);
  $('edFit').onclick = fitView;
  $('edApply').onclick = () => {
    if (!ed.box) return;
    const c = H.cut.sanitize(ed.cut);
    dlg.close();
    ed.onApply(c);
  };
  $('edCancel').onclick = () => dlg.close();
  $('edClose').onclick = () => dlg.close();
  // on the document: focus leaves the dialog when the focused button gets disabled (Undo)
  document.addEventListener('keydown', (e) => {
    if (!dlg.open || e.target.matches('input, select, textarea')) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); }
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.key === ' ') { e.preventDefault(); if (!ed.space) { ed.space = true; setCursor(); } } // hold space and drag to move
    else if (e.key === '+' || e.key === '=') zoomBy(ZSTEP);
    else if (e.key === '-') zoomBy(1 / ZSTEP);
    else if (e.key === '0') fitView();
  });
  document.addEventListener('keyup', (e) => {
    if (e.key !== ' ' || !dlg.open) return;
    if (!e.target.matches('input, select, textarea')) e.preventDefault();
    ed.space = false; setCursor();
  });
  window.addEventListener('blur', () => { ed.space = false; });
  new ResizeObserver(layout).observe(stage);

  // view: where the picture is on screen (for tests): scale, offset, and the scale that fits.
  H.editor = { open, view: () => ({ s: ed.s, ox: ed.ox, oy: ed.oy, fit: ed.fit, zoomed: ed.zoomed, snapped: ed.snapped, kept: ed.keep ? keptCount() : 0 }) };
})(globalThis.Hama = globalThis.Hama || {});
