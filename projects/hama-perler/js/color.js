// Colour maths: sRGB <-> linear, CIELAB and CIEDE2000 distance.
(function (H) {
  'use strict';

  const TO_LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    TO_LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }

  function lin(v) {
    // v: 0..255 (may be fractional)
    const c = Math.min(255, Math.max(0, v)) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }

  function unlin(c) {
    // c: linear 0..1 -> 0..255
    c = Math.min(1, Math.max(0, c));
    const v = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
    return v * 255;
  }

  function labFromLinear(r, g, b) {
    const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
    const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
    const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
    const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    const fx = f(x), fy = f(y), fz = f(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function lab(rgb) {
    return labFromLinear(lin(rgb[0]), lin(rgb[1]), lin(rgb[2]));
  }

  const RAD = Math.PI / 180;
  function de2000(a, b) {
    const [L1, a1, b1] = a;
    const [L2, a2, b2] = b;
    const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
    const Cm = (C1 + C2) / 2;
    const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
    const a1p = a1 * (1 + G), a2p = a2 * (1 + G);
    const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
    let h1p = Math.atan2(b1, a1p) / RAD; if (h1p < 0) h1p += 360;
    let h2p = Math.atan2(b2, a2p) / RAD; if (h2p < 0) h2p += 360;
    const dLp = L2 - L1, dCp = C2p - C1p;
    let dhp = 0;
    if (C1p * C2p !== 0) {
      dhp = h2p - h1p;
      if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360;
    }
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * RAD);
    const Lpm = (L1 + L2) / 2, Cpm = (C1p + C2p) / 2;
    let hpm = h1p + h2p;
    if (C1p * C2p !== 0) {
      if (Math.abs(h1p - h2p) > 180) hpm += h1p + h2p < 360 ? 360 : -360;
      hpm /= 2;
    }
    const T = 1 - 0.17 * Math.cos((hpm - 30) * RAD) + 0.24 * Math.cos(2 * hpm * RAD) +
      0.32 * Math.cos((3 * hpm + 6) * RAD) - 0.2 * Math.cos((4 * hpm - 63) * RAD);
    const dTheta = 30 * Math.exp(-(((hpm - 275) / 25) ** 2));
    const Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
    const Sl = 1 + (0.015 * (Lpm - 50) ** 2) / Math.sqrt(20 + (Lpm - 50) ** 2);
    const Sc = 1 + 0.045 * Cpm;
    const Sh = 1 + 0.015 * Cpm * T;
    const Rt = -Math.sin(2 * dTheta * RAD) * Rc;
    return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
  }

  // Nearest-colour matcher over a fixed list of palette entries, with a cache keyed on 5-6-5ish
  // quantised input so photos with many distinct pixels stay fast.
  function matcher(entries) {
    const labs = entries.map((e) => e.lab || lab(e.rgb));
    const cache = new Map();
    function nearest(r, g, b) {
      const ri = Math.max(0, Math.min(255, Math.round(r)));
      const gi = Math.max(0, Math.min(255, Math.round(g)));
      const bi = Math.max(0, Math.min(255, Math.round(b)));
      const key = ((ri >> 1) << 14) | ((gi >> 1) << 7) | (bi >> 1);
      let hit = cache.get(key);
      if (hit !== undefined) return hit;
      const L = labFromLinear(TO_LIN[ri], TO_LIN[gi], TO_LIN[bi]);
      let best = 0, bd = Infinity;
      for (let i = 0; i < labs.length; i++) {
        const d = de2000(L, labs[i]);
        if (d < bd) { bd = d; best = i; }
      }
      cache.set(key, best);
      return best;
    }
    return { nearest, labs };
  }

  // Shade a colour toward black (f<0) or white (f>0), for bead holes and outlines.
  function shade(rgb, f) {
    const t = f < 0 ? 0 : 255, p = Math.abs(f);
    return `rgb(${rgb.map((v) => Math.round(v + (t - v) * p)).join(',')})`;
  }

  function luminance(rgb) {
    return 0.2126 * TO_LIN[rgb[0]] + 0.7152 * TO_LIN[rgb[1]] + 0.0722 * TO_LIN[rgb[2]];
  }

  H.color = { TO_LIN, lin, unlin, lab, labFromLinear, de2000, matcher, shade, luminance };
})(globalThis.Hama = globalThis.Hama || {});
