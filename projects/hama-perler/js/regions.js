// Same-colour regions and their outlines.
(function (H) {
  'use strict';

  // Mask of all cells with the given code.
  function colorMask(P, code) {
    const m = new Uint8Array(P.w * P.h);
    for (let i = 0; i < m.length; i++) m[i] = P.codes[i] === code ? 1 : 0;
    return m;
  }

  // 4-connected region containing (x, y). Returns a mask.
  function regionMask(P, x, y) {
    const { w, h, codes } = P;
    const m = new Uint8Array(w * h);
    const c = codes[y * w + x];
    if (!c) return m;
    const stack = [y * w + x];
    m[y * w + x] = 1;
    while (stack.length) {
      const i = stack.pop();
      const xx = i % w, yy = (i / w) | 0;
      const nb = [];
      if (xx > 0) nb.push(i - 1);
      if (xx < w - 1) nb.push(i + 1);
      if (yy > 0) nb.push(i - w);
      if (yy < h - 1) nb.push(i + w);
      for (const j of nb) if (!m[j] && codes[j] === c) { m[j] = 1; stack.push(j); }
    }
    return m;
  }

  function maskSize(m) {
    let n = 0;
    for (let i = 0; i < m.length; i++) n += m[i];
    return n;
  }

  // Number of 4-connected regions with this code.
  function regionCount(P, code) {
    const { w, h, codes } = P;
    const seen = new Uint8Array(w * h);
    let n = 0;
    for (let s = 0; s < codes.length; s++) {
      if (seen[s] || codes[s] !== code) continue;
      n++;
      const stack = [s];
      seen[s] = 1;
      while (stack.length) {
        const i = stack.pop();
        const x = i % w, y = (i / w) | 0;
        if (x > 0 && !seen[i - 1] && codes[i - 1] === code) { seen[i - 1] = 1; stack.push(i - 1); }
        if (x < w - 1 && !seen[i + 1] && codes[i + 1] === code) { seen[i + 1] = 1; stack.push(i + 1); }
        if (y > 0 && !seen[i - w] && codes[i - w] === code) { seen[i - w] = 1; stack.push(i - w); }
        if (y < h - 1 && !seen[i + w] && codes[i + w] === code) { seen[i + w] = 1; stack.push(i + w); }
      }
    }
    return n;
  }

  // Outline of a mask as maximal straight segments along cell edges.
  // Each segment: {x1, y1, x2, y2, len, dir: 'h'|'v', nx, ny} where (nx, ny) points out of the region.
  // A straight run is split where the inside side flips, so every segment is one side of the shape:
  // its length is the number of beads before the outline turns.
  function outline(m, w, h) {
    const segs = [];
    for (let y = 0; y <= h; y++) {
      let start = -1, side = 0;
      for (let x = 0; x <= w; x++) {
        let s = 0;
        if (x < w) {
          const above = y > 0 && m[(y - 1) * w + x];
          const below = y < h && m[y * w + x];
          s = above && !below ? -1 : below && !above ? 1 : 0;
        }
        if (s !== side) {
          if (side) segs.push({ x1: start, y1: y, x2: x, y2: y, len: x - start, dir: 'h', nx: 0, ny: side > 0 ? -1 : 1 });
          start = x; side = s;
        }
      }
    }
    for (let x = 0; x <= w; x++) {
      let start = -1, side = 0;
      for (let y = 0; y <= h; y++) {
        let s = 0;
        if (y < h) {
          const left = x > 0 && m[y * w + x - 1];
          const right = x < w && m[y * w + x];
          s = left && !right ? -1 : right && !left ? 1 : 0;
        }
        if (s !== side) {
          if (side) segs.push({ x1: x, y1: start, x2: x, y2: y, len: y - start, dir: 'v', nx: side > 0 ? -1 : 1, ny: 0 });
          start = y; side = s;
        }
      }
    }
    return segs;
  }

  // Runs of consecutive mask cells per row ('row') or per column ('col').
  function runs(m, w, h, axis) {
    const out = [];
    if (axis === 'row') {
      for (let y = 0; y < h; y++) {
        let x = 0;
        while (x < w) {
          if (!m[y * w + x]) { x++; continue; }
          const s = x;
          while (x < w && m[y * w + x]) x++;
          out.push({ x: s, y, len: x - s, axis });
        }
      }
    } else {
      for (let x = 0; x < w; x++) {
        let y = 0;
        while (y < h) {
          if (!m[y * w + x]) { y++; continue; }
          const s = y;
          while (y < h && m[y * w + x]) y++;
          out.push({ x, y: s, len: y - s, axis });
        }
      }
    }
    return out;
  }

  H.regions = { colorMask, regionMask, maskSize, regionCount, outline, runs };
})(globalThis.Hama = globalThis.Hama || {});
