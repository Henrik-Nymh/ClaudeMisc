// Photo check: map a photo of a board onto the pattern grid and find beads that look wrong.
// The user marks the centres of the four corner beads; a homography maps grid -> photo, each
// cell's colour is sampled on a ring around the bead hole, a colour correction is fitted robustly
// against the expected colours (most beads are right), and cells whose corrected colour is
// clearly closer to another palette colour are reported.
(function (H) {
  'use strict';
  const C = H.color;

  function solve(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, i) => row[n] / row[i]);
  }

  // 3x3 homography (row-major, h33 = 1) mapping src[i] -> dst[i] for 4 point pairs.
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [X, Y] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); b.push(X);
      A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); b.push(Y);
    }
    const h = solve(A, b);
    return h ? [...h, 1] : null;
  }

  function project(M, x, y) {
    const w = M[6] * x + M[7] * y + M[8];
    return [(M[0] * x + M[1] * y + M[2]) / w, (M[3] * x + M[4] * y + M[5]) / w];
  }

  function bilinear(img, x, y, out) {
    const { width: W, height: Hh, data: d } = img;
    if (x < 0 || y < 0 || x > W - 1 || y > Hh - 1) return false;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(Hh - 1, y0 + 1);
    const fx = x - x0, fy = y - y0;
    for (let c = 0; c < 3; c++) {
      const a = d[(y0 * W + x0) * 4 + c], b = d[(y0 * W + x1) * 4 + c];
      const e = d[(y1 * W + x0) * 4 + c], f = d[(y1 * W + x1) * 4 + c];
      out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (e * (1 - fx) + f * fx) * fy;
    }
    return true;
  }

  const RING = [];
  for (const r of [0.2, 0.3]) {
    for (let k = 0; k < 8; k++) {
      const t = (k + (r > 0.25 ? 0.5 : 0)) * Math.PI / 4;
      RING.push([r * Math.cos(t), r * Math.sin(t)]);
    }
  }

  function median(a) {
    const s = a.slice().sort((p, q) => p - q);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // Observed colour per cell (cols x rows): Float32Array * 3, NaN where the bead falls outside the photo.
  function sampleGrid(img, M, cols, rows) {
    const out = new Float32Array(cols * rows * 3);
    const px = [0, 0, 0];
    for (let v = 0; v < rows; v++) {
      for (let u = 0; u < cols; u++) {
        const rs = [], gs = [], bs = [];
        for (const [dx, dy] of RING) {
          const [X, Y] = project(M, u + dx, v + dy);
          if (bilinear(img, X, Y, px)) { rs.push(px[0]); gs.push(px[1]); bs.push(px[2]); }
        }
        const o = (v * cols + u) * 3;
        if (rs.length < RING.length / 2) { out[o] = out[o + 1] = out[o + 2] = NaN; continue; }
        out[o] = median(rs); out[o + 1] = median(gs); out[o + 2] = median(bs);
      }
    }
    return out;
  }

  // Ridge-regularised affine colour correction obs -> target (both 0..255), pulled toward identity.
  function fitCorrection(obs, tgt, wts) {
    const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    const B = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    let sw = 0;
    for (let i = 0; i < wts.length; i++) {
      const w = wts[i];
      if (!w) continue;
      const o = [obs[i * 3] / 255, obs[i * 3 + 1] / 255, obs[i * 3 + 2] / 255, 1];
      for (let p = 0; p < 4; p++) {
        for (let q = 0; q < 4; q++) A[p][q] += w * o[p] * o[q];
        for (let k = 0; k < 3; k++) B[p][k] += (w * o[p] * tgt[i * 3 + k]) / 255;
      }
      sw += w;
    }
    const lam = 0.02 * Math.max(sw, 1);
    const M = [];
    for (let k = 0; k < 3; k++) {
      const AA = A.map((row, p) => row.map((v, q) => v + (p === q ? lam : 0)));
      const bb = B.map((row, p) => row[k] + (p === k ? lam : 0));
      M.push(solve(AA, bb) || [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0, 0]);
    }
    return M;
  }

  function correct(M, r, g, b, out) {
    const o = [r / 255, g / 255, b / 255, 1];
    for (let k = 0; k < 3; k++) {
      out[k] = 255 * (M[k][0] * o[0] + M[k][1] * o[1] + M[k][2] * o[2] + M[k][3]);
    }
    return out;
  }

  // Compare observed colours with the expected codes (0 = no bead). cand: palette entries that
  // could be on the board. Returns per-cell findings plus a score (lower = better fit).
  function analyse(obs, expected, cols, rows, cand, byCode) {
    const n = cols * rows;
    const tgt = new Float32Array(n * 3);
    const wts = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const e = expected[i];
      if (!e || Number.isNaN(obs[i * 3])) continue;
      const rgb = byCode.get(e).rgb;
      tgt[i * 3] = rgb[0]; tgt[i * 3 + 1] = rgb[1]; tgt[i * 3 + 2] = rgb[2];
      wts[i] = 1;
    }
    const labOf = (code) => byCode.get(code).lab || (byCode.get(code).lab = C.lab(byCode.get(code).rgb));
    const corr = new Float32Array(n * 3);
    const tmp = [0, 0, 0];
    let M = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
    const dExp = new Float32Array(n);
    for (let round = 0; round < 4; round++) {
      M = fitCorrection(obs, tgt, wts);
      const ds = [];
      for (let i = 0; i < n; i++) {
        if (!expected[i] || Number.isNaN(obs[i * 3])) continue;
        correct(M, obs[i * 3], obs[i * 3 + 1], obs[i * 3 + 2], tmp);
        dExp[i] = C.de2000(C.lab(tmp), labOf(expected[i]));
        ds.push(dExp[i]);
      }
      if (!ds.length) break;
      const cut = Math.max(8, ds.slice().sort((a, b) => a - b)[Math.floor(ds.length * 0.75)]);
      for (let i = 0; i < n; i++) if (expected[i] && !Number.isNaN(obs[i * 3])) wts[i] = dExp[i] <= cut ? 1 : 0;
    }
    for (let i = 0; i < n; i++) {
      if (Number.isNaN(obs[i * 3])) { corr[i * 3] = NaN; continue; }
      correct(M, obs[i * 3], obs[i * 3 + 1], obs[i * 3 + 2], tmp);
      corr[i * 3] = tmp[0]; corr[i * 3 + 1] = tmp[1]; corr[i * 3 + 2] = tmp[2];
    }

    // Reference colour of an empty peg, learned from cells that should be empty.
    let emptyLab = null;
    const er = [], eg = [], eb = [];
    for (let i = 0; i < n; i++) {
      if (expected[i] || Number.isNaN(corr[i * 3])) continue;
      er.push(corr[i * 3]); eg.push(corr[i * 3 + 1]); eb.push(corr[i * 3 + 2]);
    }
    if (er.length >= 3) emptyLab = C.lab([median(er), median(eg), median(eb)].map((v) => Math.max(0, Math.min(255, v))));

    const labs = cand.map((e) => labOf(e.code));
    const cells = [];
    let score = 0, scored = 0;
    for (let i = 0; i < n; i++) {
      if (Number.isNaN(corr[i * 3])) { cells.push(null); continue; }
      const L = C.lab([corr[i * 3], corr[i * 3 + 1], corr[i * 3 + 2]].map((v) => Math.max(0, Math.min(255, v))));
      let best = 0, bd = Infinity;
      for (let k = 0; k < cand.length; k++) {
        const d = C.de2000(L, labs[k]);
        if (d < bd) { bd = d; best = cand[k].code; }
      }
      const dEmpty = emptyLab ? C.de2000(L, emptyLab) : Infinity;
      if (dEmpty < bd) { bd = dEmpty; best = 0; }
      const e = expected[i];
      const de = e ? C.de2000(L, labOf(e)) : dEmpty;
      if (e) { score += Math.min(de, 25); scored++; }
      cells.push({ found: best, dBest: bd, dExp: de });
    }
    return { cells, corrected: corr, score: scored ? score / scored : Infinity, hasEmpty: !!emptyLab };
  }

  // Corner orders for the 8 ways a board can be turned or flipped relative to the marked corners.
  const ORIENT = [];
  for (let k = 0; k < 4; k++) ORIENT.push({ perm: [0, 1, 2, 3].map((i) => (i + k) % 4), rot: k, flip: false });
  for (let k = 0; k < 4; k++) ORIENT.push({ perm: [0, 1, 2, 3].map((i) => (k - i + 4) % 4), rot: k, flip: true });

  function gridCorners(cols, rows) {
    return [[0, 0], [cols - 1, 0], [cols - 1, rows - 1], [0, rows - 1]];
  }

  // img: ImageData of the photo. corners: 4 photo points (TL, TR, BR, BL as marked).
  // area: {x0, y0, cols, rows} in pattern cells. P: pattern. cand: palette entries to consider.
  function run(img, corners, area, P, cand, byCode, opts) {
    const { x0, y0, cols, rows } = area;
    const expected = new Uint8Array(cols * rows);
    for (let v = 0; v < rows; v++) {
      for (let u = 0; u < cols; u++) {
        const x = x0 + u, y = y0 + v;
        expected[v * cols + u] = x >= 0 && y >= 0 && x < P.w && y < P.h ? P.codes[y * P.w + x] : 0;
      }
    }
    const G = gridCorners(cols, rows);
    const tries = (opts && opts.tryAll === false) ? [ORIENT[0]] : ORIENT;
    let best = null;
    for (const o of tries) {
      const M = homography(G, o.perm.map((p) => corners[p]));
      if (!M) continue;
      const obs = sampleGrid(img, M, cols, rows);
      const res = analyse(obs, expected, cols, rows, cand, byCode);
      if (!best || res.score < best.res.score) best = { o, M, obs, res };
    }
    if (!best) return null;
    const errors = [];
    best.res.cells.forEach((c, i) => {
      if (!c) return;
      const e = expected[i];
      const u = i % cols, v = (i / cols) | 0;
      const base = { u, v, x: x0 + u, y: y0 + v, expected: e, found: c.found };
      if (e) {
        if (c.found !== e && c.dExp > 10 && c.dExp - c.dBest > 6) {
          errors.push({ ...base, kind: c.found ? 'wrong' : 'missing', sure: c.dExp - c.dBest > 14 });
        }
      } else if (best.res.hasEmpty && c.found && c.dExp - c.dBest > 8) {
        errors.push({ ...base, kind: 'extra', sure: c.dExp - c.dBest > 16 });
      }
    });
    errors.sort((a, b) => (b.sure - a.sure) || (a.v - b.v) || (a.u - b.u));
    return { orient: best.o, M: best.M, errors, expected, corrected: best.res.corrected, cols, rows,
      score: best.res.score, filled: expected.reduce((s, c) => s + (c ? 1 : 0), 0) };
  }

  H.check = { solve, homography, project, sampleGrid, fitCorrection, analyse, run, ORIENT, gridCorners };
})(globalThis.Hama = globalThis.Hama || {});
