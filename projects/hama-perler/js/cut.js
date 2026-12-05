// Crop and cut out: which pixels of the picture to keep. Pure functions over ImageData-like
// objects ({width, height, data}), so they run in the browser and in Node tests alike.
//
// A cut is {crop, lasso, ops, tol}, all positions as fractions (0..1) of the picture so they
// fit any copy of it:
//   crop  [x0, y0, x1, y1] or null
//   lasso [x0, y0, x1, y1, ...] polygon around what to keep, or null
//   snap  true to shrink the lasso to the figure inside it (see snap below)
//   ops   areas to remove, in order: {a: 1} = background from the edges, {x, y} = area at a point
//   tol   colour tolerance for snap and ops (0..255)
(function (H) {
  'use strict';

  const TOL = 28;
  const active = (c) => !!c && (!!c.crop || (Array.isArray(c.lasso) && c.lasso.length >= 6) || (Array.isArray(c.ops) && c.ops.length > 0));

  // Colour distance, roughly perceptual ("redmean"), 0..~270.
  function dist(d, i, r, g, b) {
    const rm = (d[i] + r) / 2, dr = d[i] - r, dg = d[i + 1] - g, db = d[i + 2] - b;
    return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db) / 3;
  }

  function cropRect(cut, w, h) {
    const c = cut && cut.crop;
    if (!c) return { x0: 0, y0: 0, x1: w, y1: h };
    const x0 = Math.max(0, Math.min(w - 1, Math.round(c[0] * w))), y0 = Math.max(0, Math.min(h - 1, Math.round(c[1] * h)));
    const x1 = Math.max(x0 + 1, Math.min(w, Math.round(c[2] * w))), y1 = Math.max(y0 + 1, Math.min(h, Math.round(c[3] * h)));
    return { x0, y0, x1, y1 };
  }

  // 1 for pixels whose centre is inside the polygon (even-odd rule).
  function lassoMask(poly, w, h) {
    const m = new Uint8Array(w * h);
    const n = poly.length >> 1;
    if (n < 3) return m;
    const xs = [];
    for (let y = 0; y < h; y++) {
      const py = (y + 0.5) / h;
      xs.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const yi = poly[2 * i + 1], yj = poly[2 * j + 1];
        if ((yi > py) !== (yj > py)) {
          const xi = poly[2 * i], xj = poly[2 * j];
          xs.push(xi + ((py - yi) * (xj - xi)) / (yj - yi));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.ceil(xs[k] * w - 0.5)), b = Math.min(w - 1, Math.floor(xs[k + 1] * w - 0.5));
        for (let x = a; x <= b; x++) m[y * w + x] = 1;
      }
    }
    return m;
  }

  // Remove (keep = 0) the 4-connected kept area reached from the seeds over pixels that pass
  // like(j), j being the pixel's index in the data. With near(a, b), a step from pixel a to its
  // neighbour b is only taken when near says yes (so the fill can stop at sharp edges).
  function fill(img, keep, seeds, like, near) {
    const w = img.width, n = img.width * img.height;
    const st = new Uint8Array(n), stack = new Int32Array(n); // st: 1 = taken, 2 = not like
    let sp = 0, removed = 0;
    const visit = (i, from) => {
      if (st[i] || !keep[i]) return;
      if (!like(i * 4)) { st[i] = 2; return; }
      if (near && from >= 0 && !near(from * 4, i * 4)) return; // may still be reached from elsewhere
      st[i] = 1; stack[sp++] = i;
    };
    for (const s of seeds) visit(s, -1);
    while (sp) {
      const i = stack[--sp];
      keep[i] = 0; removed++;
      const x = i % w;
      if (x > 0) visit(i - 1, i);
      if (x < w - 1) visit(i + 1, i);
      if (i >= w) visit(i - w, i);
      if (i + w < n) visit(i + w, i);
    }
    return removed;
  }

  // Remove the area reached from the seeds whose colour is within tol of ref.
  function flood(img, keep, seeds, ref, tol) {
    const d = img.data;
    return fill(img, keep, seeds, (j) => dist(d, j, ref[0], ref[1], ref[2]) <= tol);
  }

  // Kept pixels on the edge of what is kept (the picture border, or next to a removed pixel).
  function edgePixels(keep, w, h) {
    const out = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (keep[i] && (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !keep[i - 1] || !keep[i + 1] || !keep[i - w] || !keep[i + w])) out.push(i);
      }
    }
    return out;
  }

  // The colour most of the edge has, or null when no colour covers at least 30 % of it.
  function edgeColor(img, edge, tol) {
    const d = img.data, step = Math.max(1, Math.floor(edge.length / 400));
    const smp = [];
    for (let k = 0; k < edge.length; k += step) smp.push(edge[k] * 4);
    let best = -1, bn = 0;
    for (const i of smp) {
      let n = 0;
      for (const j of smp) if (dist(d, j, d[i], d[i + 1], d[i + 2]) <= tol) n++;
      if (n > bn) { bn = n; best = i; }
    }
    if (best < 0 || bn < smp.length * 0.3) return null;
    let r = 0, g = 0, b = 0, n = 0;
    for (const j of smp) {
      if (dist(d, j, d[best], d[best + 1], d[best + 2]) > tol) continue;
      r += d[j]; g += d[j + 1]; b += d[j + 2]; n++;
    }
    return [r / n, g / n, b / n];
  }

  // Remove the background: the edge colour, wherever it is connected to the edge.
  function removeEdgeColor(img, keep, tol) {
    const edge = edgePixels(keep, img.width, img.height);
    if (!edge.length) return 0;
    const bg = edgeColor(img, edge, tol);
    return bg ? flood(img, keep, edge, bg, tol) : 0;
  }

  // The main colours of the given pixels, each one at least 3 % of them (so a line that crosses
  // the figure for a moment does not make the figure count as background).
  function palette(img, px, tol) {
    const d = img.data, step = Math.max(1, Math.floor(px.length / 1200)), r = tol / 2, cl = [];
    let total = 0;
    for (let k = 0; k < px.length; k += step) {
      const j = px[k] * 4;
      total++;
      let best = null, bd = r;
      for (const c of cl) {
        const e = dist(d, j, c[0] / c[3], c[1] / c[3], c[2] / c[3]);
        if (e <= bd) { bd = e; best = c; }
      }
      if (best) { best[0] += d[j]; best[1] += d[j + 1]; best[2] += d[j + 2]; best[3]++; }
      else if (cl.length < 64) cl.push([d[j], d[j + 1], d[j + 2], 1]);
    }
    const min = Math.max(3, total * 0.03);
    return cl.filter((c) => c[3] >= min).map((c) => [c[0] / c[3], c[1] / c[3], c[2] / c[3]]);
  }

  // Remove kept specks on their own (8-connected) that are tiny next to the biggest part and the picture.
  function dropSpecks(keep, w, h) {
    const n = w * h, lab = new Int32Array(n), stack = new Int32Array(n), sizes = [0];
    for (let s = 0; s < n; s++) {
      if (!keep[s] || lab[s]) continue;
      const id = sizes.length;
      let sp = 0, size = 0;
      lab[s] = id; stack[sp++] = s;
      while (sp) {
        const i = stack[--sp], x = i % w, y = (i - x) / w;
        size++;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
            const j = yy * w + xx;
            if (keep[j] && !lab[j]) { lab[j] = id; stack[sp++] = j; }
          }
        }
      }
      sizes.push(size);
    }
    let big = 0;
    for (const v of sizes) if (v > big) big = v;
    const lim = Math.min(big * 0.003, n * 0.0003);
    let removed = 0;
    for (let i = 0; i < n; i++) if (keep[i] && sizes[lab[i]] < lim) { keep[i] = 0; removed++; }
    return removed;
  }

  // Shrink a rough line to the figure inside it. The colours just inside the line are taken as the
  // background (a few of them, so a sky and a lawn both count). They are removed wherever they are
  // connected to the line without a sharp edge in between (so a white spot on the figure stays even
  // if there is a white cloud on the line), then small specks left on their own go too. inside is
  // the lasso mask.
  // Returns how many pixels were removed: 0 if no background was found, or if nothing would be left.
  function snap(img, keep, inside, tol) {
    const w = img.width, h = img.height, d = img.data;
    let seeds = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (keep[i] && ((x > 0 && !inside[i - 1]) || (x < w - 1 && !inside[i + 1]) || (y > 0 && !inside[i - w]) || (y < h - 1 && !inside[i + w]))) seeds.push(i);
      }
    }
    // the line goes outside the picture all the way round: start from the edge of the picture
    if (seeds.length < 8) seeds = edgePixels(keep, w, h);
    const pal = palette(img, seeds, tol), k = pal.length;
    if (!k) return 0;
    const before = keep.slice();
    let removed = fill(img, keep, seeds, (j) => {
      for (let c = 0; c < k; c++) if (dist(d, j, pal[c][0], pal[c][1], pal[c][2]) <= tol) return true;
      return false;
    }, (a, b) => dist(d, b, d[a], d[a + 1], d[a + 2]) <= tol);
    if (removed) removed += dropSpecks(keep, w, h);
    if (removed && !keep.includes(1)) { keep.set(before); return 0; }
    return removed;
  }

  // Which pixels are kept (Uint8Array, 1 = keep) inside which crop rectangle, and how many pixels
  // snap removed (-1 when it did not run).
  function mask(img, cut) {
    const w = img.width, h = img.height, d = img.data;
    const r = cropRect(cut, w, h);
    const keep = new Uint8Array(w * h);
    for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) keep[y * w + x] = d[(y * w + x) * 4 + 3] >= 128 ? 1 : 0;
    const tol = cut && Number.isFinite(cut.tol) ? cut.tol : TOL;
    let snapped = -1;
    if (cut && Array.isArray(cut.lasso) && cut.lasso.length >= 6) {
      const m = lassoMask(cut.lasso, w, h);
      for (let i = 0; i < keep.length; i++) keep[i] &= m[i];
      if (cut.snap) snapped = snap(img, keep, m, tol);
    }
    for (const op of (cut && cut.ops) || []) {
      if (op.a) { removeEdgeColor(img, keep, tol); continue; }
      const x = Math.max(0, Math.min(w - 1, Math.floor(op.x * w))), y = Math.max(0, Math.min(h - 1, Math.floor(op.y * h)));
      const i = y * w + x;
      if (keep[i]) flood(img, keep, [i], [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]], tol);
    }
    return { keep, rect: r, snapped };
  }

  // Smallest rectangle around the kept pixels, or null if nothing is kept.
  function bbox(keep, w, h) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!keep[y * w + x]) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
    return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
  }

  // The rectangle that becomes the picture: the crop, or after cutting out, just around what is left.
  function outRect(cut, keep, rect, w, h) {
    const trim = cut && ((Array.isArray(cut.lasso) && cut.lasso.length >= 6) || (Array.isArray(cut.ops) && cut.ops.length));
    return trim ? bbox(keep, w, h) : rect;
  }

  // Cropped picture with the removed pixels transparent: {width, height, data, x0, y0}, or null if
  // nothing is left.
  function build(img, cut) {
    const w = img.width, h = img.height, d = img.data;
    const { keep, rect } = mask(img, cut);
    const b = outRect(cut, keep, rect, w, h);
    if (!b) return null;
    const ow = b.x1 - b.x0, oh = b.y1 - b.y0;
    const data = new Uint8ClampedArray(ow * oh * 4);
    for (let y = 0; y < oh; y++) {
      for (let x = 0; x < ow; x++) {
        const i = (y + b.y0) * w + x + b.x0, o = (y * ow + x) * 4;
        if (!keep[i]) continue;
        data[o] = d[i * 4]; data[o + 1] = d[i * 4 + 1]; data[o + 2] = d[i * 4 + 2]; data[o + 3] = d[i * 4 + 3];
      }
    }
    return { width: ow, height: oh, data, x0: b.x0, y0: b.y0 };
  }

  // A cut read from storage or another device: checked and cleaned, null if there is nothing to do.
  function sanitize(c) {
    if (!c || typeof c !== 'object') return null;
    const f = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);
    const out = { crop: null, lasso: null, snap: false, ops: [], tol: TOL };
    if (Array.isArray(c.crop) && c.crop.length === 4) {
      const v = c.crop.map(f);
      if (v.every((x) => x !== null) && v[2] > v[0] && v[3] > v[1]) out.crop = v;
    }
    if (Array.isArray(c.lasso) && c.lasso.length >= 6 && c.lasso.length <= 4000 && c.lasso.length % 2 === 0) {
      const v = c.lasso.map(f);
      if (v.every((x) => x !== null)) out.lasso = v;
    }
    out.snap = !!c.snap && !!out.lasso;
    if (Array.isArray(c.ops)) {
      for (const op of c.ops.slice(0, 200)) {
        if (op && op.a) out.ops.push({ a: 1 });
        else if (op && f(op.x) !== null && f(op.y) !== null) out.ops.push({ x: f(op.x), y: f(op.y) });
      }
    }
    if (typeof c.tol === 'number' && Number.isFinite(c.tol)) out.tol = Math.max(0, Math.min(255, Math.round(c.tol)));
    return active(out) ? out : null;
  }

  H.cut = { TOL, active, dist, cropRect, lassoMask, fill, flood, edgePixels, edgeColor, removeEdgeColor, palette, dropSpecks, snap, mask, bbox, outRect, build, sanitize };
})(globalThis.Hama = globalThis.Hama || {});
