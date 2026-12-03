// Image -> bead grid. Pure functions over ImageData-like objects ({width, height, data}),
// so they run in the browser and in Node tests alike.
(function (H) {
  'use strict';
  const C = H.color;

  // Average (or dominant) colour of every cell. Returns Float32Array w*h*4: r, g, b (0..255), coverage (0..1).
  function sampleCells(src, w, h, mode) {
    const out = new Float32Array(w * h * 4);
    const sw = src.width, sh = src.height, d = src.data;
    for (let cy = 0; cy < h; cy++) {
      const y0 = Math.floor((cy * sh) / h), y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * sh) / h));
      for (let cx = 0; cx < w; cx++) {
        const x0 = Math.floor((cx * sw) / w), x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * sw) / w));
        const o = (cy * w + cx) * 4;
        const n = (x1 - x0) * (y1 - y0);
        if (mode === 'dominant') {
          const hist = new Map();
          let clear = 0;
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              const i = (y * sw + x) * 4;
              if (d[i + 3] < 128) { clear++; continue; }
              const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
              let e = hist.get(k);
              if (!e) { e = [0, 0, 0, 0]; hist.set(k, e); }
              e[0]++; e[1] += d[i]; e[2] += d[i + 1]; e[3] += d[i + 2];
            }
          }
          let best = null;
          for (const e of hist.values()) if (!best || e[0] > best[0]) best = e;
          if (!best || clear > n / 2) { out[o + 3] = 0; continue; }
          out[o] = best[1] / best[0]; out[o + 1] = best[2] / best[0]; out[o + 2] = best[3] / best[0];
          out[o + 3] = 1;
        } else {
          let r = 0, g = 0, b = 0, a = 0;
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              const i = (y * sw + x) * 4, al = d[i + 3] / 255;
              r += C.TO_LIN[d[i]] * al; g += C.TO_LIN[d[i + 1]] * al; b += C.TO_LIN[d[i + 2]] * al; a += al;
            }
          }
          if (a > 0) { out[o] = C.unlin(r / a); out[o + 1] = C.unlin(g / a); out[o + 2] = C.unlin(b / a); }
          out[o + 3] = a / n;
        }
      }
    }
    return out;
  }

  // Brightness / contrast / saturation in -100..100, applied in sRGB space.
  function adjust(cells, opt) {
    const br = (opt.brightness || 0) * 1.28;
    const c = (opt.contrast || 0) * 2.55;
    const cf = (259 * (c + 255)) / (255 * (259 - c));
    const sf = 1 + (opt.saturation || 0) / 100;
    if (!br && !c && sf === 1) return cells;
    const out = new Float32Array(cells);
    for (let i = 0; i < out.length; i += 4) {
      let r = out[i], g = out[i + 1], b = out[i + 2];
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * sf; g = gray + (g - gray) * sf; b = gray + (b - gray) * sf;
      r = cf * (r - 128) + 128 + br; g = cf * (g - 128) + 128 + br; b = cf * (b - 128) + 128 + br;
      out[i] = r; out[i + 1] = g; out[i + 2] = b;
    }
    return out;
  }

  // Map cell colours to the nearest palette entry, optionally with Floyd-Steinberg error diffusion
  // (serpentine). Returns Uint8Array of bead codes, 0 = no bead.
  function quantize(cells, w, h, entries, dither) {
    const out = new Uint8Array(w * h);
    if (!entries.length) return out;
    const m = C.matcher(entries);
    const buf = new Float32Array(cells);
    const k = Math.max(0, Math.min(1, dither || 0));
    for (let y = 0; y < h; y++) {
      const ltr = y % 2 === 0;
      for (let j = 0; j < w; j++) {
        const x = ltr ? j : w - 1 - j;
        const i = y * w + x, o = i * 4;
        if (buf[o + 3] < 0.5) continue;
        const r = buf[o], g = buf[o + 1], b = buf[o + 2];
        const e = entries[m.nearest(r, g, b)];
        out[i] = e.code;
        if (!k) continue;
        const er = (r - e.rgb[0]) * k, eg = (g - e.rgb[1]) * k, eb = (b - e.rgb[2]) * k;
        const dx = ltr ? 1 : -1;
        const push = (xx, yy, f) => {
          if (xx < 0 || xx >= w || yy >= h) return;
          const q = (yy * w + xx) * 4;
          if (buf[q + 3] < 0.5) return;
          buf[q] += er * f; buf[q + 1] += eg * f; buf[q + 2] += eb * f;
        };
        push(x + dx, y, 7 / 16); push(x - dx, y + 1, 3 / 16); push(x, y + 1, 5 / 16); push(x + dx, y + 1, 1 / 16);
      }
    }
    return out;
  }

  function counts(codes) {
    const m = new Map();
    for (let i = 0; i < codes.length; i++) if (codes[i]) m.set(codes[i], (m.get(codes[i]) || 0) + 1);
    return m;
  }

  // Flood-fill the most common border colour from the edges and make it empty.
  function removeBackground(codes, w, h) {
    const border = new Map();
    const edge = [];
    for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
    for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
    for (const i of edge) if (codes[i]) border.set(codes[i], (border.get(codes[i]) || 0) + 1);
    let bg = 0, bc = 0;
    for (const [c, n] of border) if (n > bc) { bc = n; bg = c; }
    if (!bg || bc < edge.length * 0.25) return codes;
    const out = new Uint8Array(codes);
    const stack = edge.filter((i) => out[i] === bg);
    while (stack.length) {
      const i = stack.pop();
      if (out[i] !== bg) continue;
      out[i] = 0;
      const x = i % w, y = (i / w) | 0;
      if (x > 0) stack.push(i - 1);
      if (x < w - 1) stack.push(i + 1);
      if (y > 0) stack.push(i - w);
      if (y < h - 1) stack.push(i + w);
    }
    return out;
  }

  // Replace beads that share their colour with none of their 8 neighbours by the most common neighbour.
  function despeckle(codes, w, h) {
    const out = new Uint8Array(codes);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = codes[y * w + x];
        if (!c) continue;
        const nb = new Map();
        let same = false, total = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const n = codes[yy * w + xx];
            total++;
            if (n === c) { same = true; break; }
            nb.set(n, (nb.get(n) || 0) + 1);
          }
          if (same) break;
        }
        if (same || total < 5) continue;
        let best = c, bn = 0;
        for (const [n, k] of nb) if (n && k > bn) { bn = k; best = n; }
        if (bn >= 3) out[y * w + x] = best;
      }
    }
    return out;
  }

  // Full conversion. opt: {w, h, mode, dither, entries (allowed palette), maxColors, removeBg, despeckle,
  // brightness, contrast, saturation}
  function convert(src, opt) {
    const { w, h } = opt;
    const cells = adjust(sampleCells(src, w, h, opt.mode), opt);
    let entries = opt.entries;
    let codes = quantize(cells, w, h, entries, opt.dither);
    if (opt.maxColors > 0) {
      let used = counts(codes);
      entries = entries.filter((e) => used.has(e.code));
      while (used.size > opt.maxColors) {
        const order = [...used.entries()].sort((a, b) => a[1] - b[1]);
        const drop = Math.max(1, Math.floor((used.size - opt.maxColors) / 2));
        const gone = new Set(order.slice(0, drop).map((e) => e[0]));
        entries = entries.filter((e) => !gone.has(e.code));
        codes = quantize(cells, w, h, entries, opt.dither);
        used = counts(codes);
        entries = entries.filter((e) => used.has(e.code));
      }
    }
    if (opt.despeckle) codes = despeckle(codes, w, h);
    if (opt.removeBg) codes = removeBackground(codes, w, h);
    return { w, h, codes };
  }

  // Board layout: n x n pegs per board; pattern offset (ox, oy) inside the board grid.
  function boards(w, h, n, center) {
    const bx = Math.max(1, Math.ceil(w / n)), by = Math.max(1, Math.ceil(h / n));
    const ox = center ? Math.floor((bx * n - w) / 2) : 0;
    const oy = center ? Math.floor((by * n - h) / 2) : 0;
    return { n, bx, by, ox, oy, count: bx * by };
  }

  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function boardName(row, col) {
    let s = '', r = row;
    do { s = LETTERS[r % 26] + s; r = Math.floor(r / 26) - 1; } while (r >= 0);
    return s + (col + 1);
  }

  // Where a pattern cell sits: board row/col, 1-based row/column on that board.
  function locate(L, x, y) {
    const gx = x + L.ox, gy = y + L.oy;
    const bc = Math.floor(gx / L.n), br = Math.floor(gy / L.n);
    return { br, bc, name: boardName(br, bc), row: (gy % L.n) + 1, col: (gx % L.n) + 1 };
  }

  // Pattern-cell rectangle covered by a board (may reach outside the pattern).
  function boardRect(L, br, bc) {
    return { x0: bc * L.n - L.ox, y0: br * L.n - L.oy, cols: L.n, rows: L.n };
  }

  function countsInRect(P, x0, y0, cols, rows) {
    const m = new Map();
    for (let y = Math.max(0, y0); y < Math.min(P.h, y0 + rows); y++) {
      for (let x = Math.max(0, x0); x < Math.min(P.w, x0 + cols); x++) {
        const c = P.codes[y * P.w + x];
        if (c) m.set(c, (m.get(c) || 0) + 1);
      }
    }
    return m;
  }

  H.pattern = { sampleCells, adjust, quantize, counts, removeBackground, despeckle, convert, boards,
    boardName, locate, boardRect, countsInRect };
})(globalThis.Hama = globalThis.Hama || {});
