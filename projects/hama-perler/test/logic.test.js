// Run: node --test test/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const f of ['palette', 'color', 'pattern', 'regions', 'check', 'cut']) require(`../js/${f}.js`);
const H = globalThis.Hama;

function grid(rows) {
  const h = rows.length, w = rows[0].length;
  const codes = new Uint8Array(w * h);
  rows.forEach((r, y) => [...r].forEach((ch, x) => { codes[y * w + x] = ch === '.' ? 0 : +ch; }));
  return { w, h, codes };
}

test('outline of a staircase gives side lengths before each turn', () => {
  // three beads, then one step down, then three more
  const P = grid([
    '111....',
    '..11111',
  ]);
  const m = H.regions.regionMask(P, 0, 0);
  assert.equal(H.regions.maskSize(m), 8);
  const segs = H.regions.outline(m, P.w, P.h);
  const top = segs.filter((s) => s.dir === 'h' && s.ny === -1).map((s) => s.len).sort();
  const bottom = segs.filter((s) => s.dir === 'h' && s.ny === 1).map((s) => s.len).sort();
  assert.deepEqual(top, [3, 4]);
  assert.deepEqual(bottom, [2, 5]);
  const vert = segs.filter((s) => s.dir === 'v').map((s) => s.len);
  assert.deepEqual(vert.sort(), [1, 1, 1, 1]);
  // total perimeter equals the sum of unit edges
  assert.equal(segs.reduce((s, g) => s + g.len, 0), 3 + 4 + 2 + 5 + 4);
});

test('outline splits where two diagonal regions touch at a corner', () => {
  const P = grid(['1.', '.1']);
  const segs = H.regions.outline(H.regions.colorMask(P, 1), 2, 2);
  assert.equal(segs.length, 8);
  assert.ok(segs.every((s) => s.len === 1));
  assert.equal(H.regions.regionCount(P, 1), 2);
});

test('row and column runs', () => {
  const P = grid(['11.11', '11111']);
  const m = H.regions.colorMask(P, 1);
  assert.deepEqual(H.regions.runs(m, 5, 2, 'row').map((r) => r.len), [2, 2, 5]);
  assert.deepEqual(H.regions.runs(m, 5, 2, 'col').map((r) => r.len), [2, 2, 1, 2, 2]);
});

test('board layout, names and centring', () => {
  const L = H.pattern.boards(58, 30, 29, true);
  assert.equal(L.bx, 2); assert.equal(L.by, 2); assert.equal(L.count, 4);
  assert.equal(L.ox, 0); assert.equal(L.oy, 14);
  assert.deepEqual(H.pattern.locate(L, 0, 0), { br: 0, bc: 0, name: 'A1', row: 15, col: 1 });
  assert.equal(H.pattern.locate(L, 29, 20).name, 'B2');
  assert.equal(H.pattern.boardName(26, 0), 'AA1');
});

test('quantize maps to the nearest enabled colour, removed colours are never used', () => {
  const entries = H.palette.ALL.filter((c) => [1, 5, 18].includes(c.code));
  const cells = new Float32Array([250, 250, 250, 1, 200, 10, 20, 1, 10, 10, 10, 1, 0, 0, 0, 0]);
  const out = H.pattern.quantize(cells, 4, 1, entries, 0);
  assert.deepEqual([...out], [1, 5, 18, 0]);
});

test('convert with a colour limit and background removal', () => {
  const w = 20, h = 20;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inner = x >= 4 && x < 16 && y >= 4 && y < 16;
      const c = inner ? (x < 10 ? [220, 20, 30] : [240, 200, 0]) : [180, 220, 255];
      data.set([...c, 255], i);
    }
  }
  const src = { width: w, height: h, data };
  const entries = H.palette.ALL.filter((c) => c.group === 'std');
  const P = H.pattern.convert(src, { w: 10, h: 10, mode: 'avg', dither: 0, entries, maxColors: 0, removeBg: true });
  const cnt = H.pattern.counts(P.codes);
  assert.equal(cnt.size, 2, 'background removed, two colours left');
  assert.equal([...cnt.values()].reduce((a, b) => a + b), 36);
  const P2 = H.pattern.convert(src, { w: 10, h: 10, mode: 'avg', dither: 0.8, entries, maxColors: 2 });
  assert.ok(H.pattern.counts(P2.codes).size <= 2);
});

test('homography maps the four corners exactly', () => {
  const src = [[0, 0], [28, 0], [28, 28], [0, 28]];
  const dst = [[100, 80], [900, 120], [860, 940], [70, 880]];
  const M = H.check.homography(src, dst);
  src.forEach((p, i) => {
    const [x, y] = H.check.project(M, ...p);
    assert.ok(Math.abs(x - dst[i][0]) < 1e-6 && Math.abs(y - dst[i][1]) < 1e-6);
  });
});

// Synthetic photo: draw the pattern as beads under a perspective warp, tinted lighting and noise.
function fakePhoto(P, dst, opts) {
  const W = 700, Hh = 640;
  const data = new Uint8ClampedArray(W * Hh * 4);
  const Minv = H.check.homography(dst, H.check.gridCorners(P.w, P.h));
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < Hh; y++) {
    for (let x = 0; x < W; x++) {
      const [u, v] = H.check.project(Minv, x, y);
      const cu = Math.round(u), cv = Math.round(v);
      let rgb = [90, 80, 70]; // table
      if (cu >= 0 && cv >= 0 && cu < P.w && cv < P.h) {
        const d = Math.hypot(u - cu, v - cv);
        const code = (opts.wrong && opts.wrong[cv * P.w + cu]) || P.codes[cv * P.w + cu];
        if (code && d < 0.46 && d > 0.14) rgb = H.palette.byCode.get(code).rgb;
        else rgb = [235, 235, 240]; // pegboard
      }
      const i = (y * W + x) * 4;
      data[i] = rgb[0] * 0.8 + 20 + (rnd() - 0.5) * 16;
      data[i + 1] = rgb[1] * 0.75 + 15 + (rnd() - 0.5) * 16;
      data[i + 2] = rgb[2] * 0.6 + 10 + (rnd() - 0.5) * 16;
      data[i + 3] = 255;
    }
  }
  return { width: W, height: Hh, data };
}

test('photo check finds swapped beads despite tinted light and perspective', () => {
  const n = 14;
  const codes = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    codes[y * n + x] = (x + y) % 5 === 0 ? 18 : y < 4 ? 9 : x < 7 ? 5 : x > 11 ? 0 : 3;
  }
  const P = { w: n, h: n, codes };
  const dst = [[90, 70], [610, 100], [640, 600], [60, 570]];
  const wrong = new Uint8Array(n * n);
  wrong[5 * n + 3] = 17;   // grey instead of red
  wrong[10 * n + 9] = 1;   // white instead of yellow
  wrong[2 * n + 2] = 10;   // green instead of light blue
  const img = fakePhoto(P, dst, { wrong });
  const cand = H.palette.ALL.filter((c) => c.group === 'std' || c.group === 'pastel');
  const res = H.check.run(img, dst, { x0: 0, y0: 0, cols: n, rows: n }, P, cand, H.palette.byCode);
  const found = res.errors.filter((e) => e.sure).map((e) => `${e.u},${e.v}`).sort();
  assert.deepEqual(found, ['2,2', '3,5', '9,10']);
  assert.equal(res.orient.rot, 0);
  assert.equal(res.orient.flip, false);

  // same photo, corners marked starting from another corner: orientation search still lines it up
  const rotated = [dst[1], dst[2], dst[3], dst[0]];
  const res2 = H.check.run(img, rotated, { x0: 0, y0: 0, cols: n, rows: n }, P, cand, H.palette.byCode);
  assert.deepEqual(res2.errors.filter((e) => e.sure).map((e) => `${e.u},${e.v}`).sort(), found);
  assert.notEqual(res2.orient.rot, 0);
});

// Pixel-art sprite (w x h art pixels) scaled to W x H with nearest neighbour, like an exported PNG.
function sprite(w, h, W, H, transparentBg) {
  const art = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ring = Math.min(x, y, w - 1 - x, h - 1 - y);
    art.push(ring === 0 ? (transparentBg ? null : [20, 20, 20]) : (x * 7 + y * 3) % 5 === 0 ? [230, 40, 40] : ring % 2 ? [250, 220, 40] : [40, 120, 220]);
  }
  const data = new Uint8ClampedArray(W * H * 4);
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const c = art[Math.min(h - 1, Math.floor(((Y + 0.5) * h) / H)) * w + Math.min(w - 1, Math.floor(((X + 0.5) * w) / W))];
    const i = (Y * W + X) * 4;
    if (c) { data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; }
  }
  return { width: W, height: H, data };
}

test('pixel art is recognised at its own resolution, also when scaled up', () => {
  const D = H.pattern.detectPixelGrid;
  let g = D(sprite(32, 32, 320, 320));
  assert.deepEqual([g.w, g.h, g.scale], [32, 32, 10]);
  g = D(sprite(24, 16, 24, 16));
  assert.deepEqual([g.w, g.h], [24, 16]);
  g = D(sprite(32, 20, 100, 62.5 | 0));
  assert.deepEqual([g.w, g.h], [32, 20]);
  g = D(sprite(40, 30, 160, 120, true));
  assert.deepEqual([g.w, g.h], [40, 30]);
  assert.equal(g.colors, 3);
});

test('photos and big flat graphics are not taken for pixel art', () => {
  const D = H.pattern.detectPixelGrid;
  const W = 300, Hh = 200, data = new Uint8ClampedArray(W * Hh * 4);
  let s = 7;
  for (let i = 0; i < data.length; i += 4) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    data[i] = s & 255; data[i + 1] = (s >> 8) & 255; data[i + 2] = (s >> 16) & 255; data[i + 3] = 255;
  }
  assert.equal(D({ width: W, height: Hh, data }), null);
  // 1:1 graphic larger than 200 px with few colours: not treated as one bead per pixel
  assert.equal(D(sprite(300, 300, 300, 300)), null);
  // pixel-art sprite bigger than the 400-bead limit
  assert.equal(D(sprite(500, 20, 1000, 40)), null);
});

// Picture with a light blue background (with a little noise, like a JPEG), a red figure with a
// dark border, and a separate yellow sun in the top right corner.
function scene() {
  const W = 60, Hh = 40, data = new Uint8ClampedArray(W * Hh * 4);
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed % 13) - 6; };
  for (let y = 0; y < Hh; y++) {
    for (let x = 0; x < W; x++) {
      let c = [140 + rnd(), 200 + rnd(), 240 + rnd()];
      const d = Math.hypot(x - 22, y - 22);
      if (d < 12) c = d < 10 ? [220, 30, 40] : [30, 20, 20];
      if (Math.hypot(x - 52, y - 7) < 5) c = [250, 210, 0];
      data.set([...c, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: Hh, data };
}

test('lasso keeps the pixels whose centre is inside', () => {
  const m = H.cut.lassoMask([0.25, 0.25, 0.75, 0.25, 0.75, 0.75, 0.25, 0.75], 8, 8);
  assert.equal(m.reduce((s, v) => s + v, 0), 16);
  assert.equal(m[2 * 8 + 2], 1);
  assert.equal(m[1 * 8 + 2], 0);
});

test('removing the background leaves the figure (and the sun), trimmed', () => {
  const img = scene();
  const r = H.cut.build(img, { ops: [{ a: 1 }] });
  // figure 22 +- 11.x and the sun at x 48..56, y 3..11
  assert.deepEqual([r.x0, r.y0, r.x0 + r.width, r.y0 + r.height], [11, 3, 57, 34]);
  const alpha = (x, y) => r.data[((y - r.y0) * r.width + (x - r.x0)) * 4 + 3];
  assert.equal(alpha(22, 22), 255); // red inside
  assert.equal(alpha(22, 11), 255); // dark border
  assert.equal(alpha(40, 30), 0); // background between figure and sun
});

test('a lasso around the figure plus background removal keeps only the figure', () => {
  const img = scene();
  const poly = [6, 6, 40, 6, 40, 38, 6, 38].map((v, i) => v / (i % 2 ? 40 : 60));
  const r = H.cut.build(img, { lasso: poly, ops: [{ a: 1 }] });
  assert.deepEqual([r.x0, r.y0, r.width, r.height], [11, 11, 23, 23]);
  // tapping the red removes only the red inside the border
  const m = H.cut.mask(img, { lasso: poly, ops: [{ a: 1 }, { x: 22 / 60, y: 22 / 40 }] }).keep;
  assert.equal(m[22 * 60 + 22], 0);
  assert.equal(m[22 * 60 + 11], 1);
});

test('snap shrinks a rough line to the figure; off, the line is used as drawn', () => {
  const img = scene();
  const poly = [6, 6, 40, 6, 40, 38, 6, 38].map((v, i) => v / (i % 2 ? 40 : 60));
  const r = H.cut.build(img, { lasso: poly, snap: true });
  assert.deepEqual([r.x0, r.y0, r.width, r.height], [11, 11, 23, 23]);
  const raw = H.cut.build(img, { lasso: poly });
  assert.deepEqual([raw.x0, raw.y0, raw.width, raw.height], [6, 6, 34, 32]);
});

// Sky above and grass below (two background colours), a red figure with a dark border, a yellow
// ball on its own next to it, and a white speck in the sky.
function scene2() {
  const W = 300, Hh = 200, data = new Uint8ClampedArray(W * Hh * 4);
  let seed = 3;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed % 15) - 7; };
  for (let y = 0; y < Hh; y++) {
    for (let x = 0; x < W; x++) {
      let c = y < 100 ? [140 + rnd(), 200 + rnd(), 240 + rnd()] : [60 + rnd(), 150 + rnd(), 50 + rnd()];
      const d = Math.hypot(x - 150, y - 100);
      if (d < 50) c = d < 46 ? [220, 30, 40] : [30, 20, 20];
      if (Math.hypot(x - 215, y - 100) < 6) c = [250, 210, 0];
      if (x >= 60 && x < 63 && y >= 40 && y < 43) c = [255, 255, 255];
      data.set([...c, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: Hh, data };
}

test('snap removes a background of several colours and the specks left in it', () => {
  const img = scene2(), W = 300;
  const poly = [40, 20, 250, 20, 250, 180, 40, 180].map((v, i) => v / (i % 2 ? 200 : 300));
  const m = H.cut.mask(img, { lasso: poly, snap: true });
  assert.ok(m.snapped > 0);
  const k = (x, y) => m.keep[y * W + x];
  assert.equal(k(150, 100), 1); // red inside
  assert.equal(k(150, 52), 1); // dark border
  assert.equal(k(215, 100), 1); // the ball is a part of its own, not a speck
  assert.equal(k(90, 40), 0); // sky
  assert.equal(k(90, 160), 0); // grass
  assert.equal(k(61, 41), 0); // the white speck
  assert.deepEqual(H.cut.bbox(m.keep, W, 200), { x0: 101, y0: 51, x1: 221, y1: 150 });
  // Remove background takes only the main colour of the edge, so sky or grass is left
  const auto = H.cut.mask(img, { lasso: poly, ops: [{ a: 1 }] }).keep;
  assert.ok(auto.reduce((s, v) => s + v, 0) > m.keep.reduce((s, v) => s + v, 0) * 2);
});

test('snap stops at sharp edges: a white spot on the figure stays though a white cloud is on the line', () => {
  const W = 80, Hh = 60, data = new Uint8ClampedArray(W * Hh * 4);
  let seed = 11;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed % 11) - 5; };
  for (let y = 0; y < Hh; y++) {
    for (let x = 0; x < W; x++) {
      let c = [140 + rnd(), 200 + rnd(), 240 + rnd()];
      if (x >= 20 && x < 60 && y < 8) c = [250, 250, 250]; // cloud across the top of the line
      if (Math.hypot(x - 40, y - 32) < 18) c = [220, 30, 40];
      if (Math.hypot(x - 40, y - 14) < 4) c = [255, 255, 255]; // spot on the top edge of the figure
      data.set([...c, 255], (y * W + x) * 4);
    }
  }
  const img = { width: W, height: Hh, data };
  const m = H.cut.mask(img, { lasso: [6, 5, 74, 5, 74, 56, 6, 56].map((v, i) => v / (i % 2 ? 60 : 80)), snap: true });
  assert.equal(m.keep[12 * W + 40], 1); // the spot
  assert.equal(m.keep[6 * W + 30], 0); // the cloud
  assert.equal(m.keep[30 * W + 10], 0); // sky
  assert.deepEqual(H.cut.bbox(m.keep, W, Hh), { x0: 23, y0: 11, x1: 58, y1: 50 });
});

test('snap gives up when there is no clear background, or nothing would be left', () => {
  const W = 40, Hh = 40, data = new Uint8ClampedArray(W * Hh * 4);
  for (let i = 0; i < W * Hh; i++) data.set([(i * 37) % 256, (i * 91) % 256, (i * 53) % 256, 255], i * 4);
  const noisy = { width: W, height: Hh, data };
  const poly = [0.1, 0.1, 0.9, 0.1, 0.9, 0.9, 0.1, 0.9];
  assert.equal(H.cut.mask(noisy, { lasso: poly, snap: true }).snapped, 0);
  const flat = { width: W, height: Hh, data: new Uint8ClampedArray(W * Hh * 4).fill(200) };
  const m = H.cut.mask(flat, { lasso: poly, snap: true });
  assert.equal(m.snapped, 0);
  assert.ok(m.keep.includes(1));
});

test('crop alone keeps the rectangle as it is; nothing left gives null', () => {
  const img = scene();
  const r = H.cut.build(img, { crop: [0.5, 0, 1, 0.5] });
  assert.deepEqual([r.x0, r.y0, r.width, r.height], [30, 0, 30, 20]);
  assert.ok(r.data.every((v, i) => i % 4 !== 3 || v === 255));
  assert.equal(H.cut.build(img, { crop: [0, 0.75, 0.2, 1], ops: [{ a: 1 }] }), null);
});

test('cut settings from elsewhere are checked', () => {
  assert.equal(H.cut.sanitize(null), null);
  assert.equal(H.cut.sanitize({ crop: [0.5, 0.5, 0.2, 0.9] }), null);
  assert.equal(H.cut.sanitize({ ops: [{ x: 'a' }], lasso: [1, 2] }), null);
  const c = H.cut.sanitize({ crop: [-1, 0, 0.5, 2], ops: [{ a: true }, { x: 0.1, y: 0.2 }, 'x'], tol: 999 });
  assert.deepEqual(c, { crop: [0, 0, 0.5, 1], lasso: null, snap: false, ops: [{ a: 1 }, { x: 0.1, y: 0.2 }], tol: 255 });
  assert.equal(H.cut.sanitize({ lasso: [0, 0, 1, 0, 1, 1], snap: 1 }).snap, true);
  assert.equal(H.cut.sanitize({ crop: [0, 0, 0.5, 1], snap: true }).snap, false);
});

test('outline: a ring around the beads, the pattern grows only where needed', () => {
  const ring = (P) => P.codes.reduce((s, c) => s + (c === 18 ? 1 : 0), 0);
  // margin all round: same size
  let P = H.pattern.addOutline(grid(['....', '.11.', '.11.', '....']), 18, 1);
  assert.equal(P.w, 4); assert.equal(P.h, 4); assert.equal(ring(P), 12);
  // no margin: grows by one on each side, the diagonals are filled
  P = H.pattern.addOutline(grid(['111', '111', '111']), 18, 1);
  assert.equal(P.w, 5); assert.equal(P.h, 5); assert.equal(ring(P), 16);
  assert.equal(P.codes[0], 18);
  // margin only on the right: grows left, up and down
  P = H.pattern.addOutline(grid(['11..', '11..']), 18, 1);
  assert.equal(P.w, 5); assert.equal(P.h, 4);
  // two beads thick: rounded corners
  P = H.pattern.addOutline(grid(['1']), 18, 2);
  assert.equal(P.w, 5); assert.equal(ring(P), 20);
  assert.equal(P.codes[0], 0);
  // off
  const Q = grid(['1']);
  assert.equal(H.pattern.addOutline(Q, 18, 0), Q);
});
