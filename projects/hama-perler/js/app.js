// UI wiring: settings, palette, boards, shopping list, viewer and photo check.
(function (H) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const PAL = H.palette;
  const KEY = 'hama-perler-v1';
  const nf = (n, d) => n.toLocaleString('nb-NO', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------------- state ----------------
  const defaults = {
    type: 'midi', w: 58, h: 58, lock: true, mode: 'dominant', dither: 0, maxColors: 0, removeBg: false, despeckle: false,
    bright: 0, contrast: 0, sat: 0, boardN: { midi: 29, mini: 57, maxi: 8 }, custom: { midi: false, mini: false, maxi: false },
    center: true, view: { grid: true, boards: true, codes: false, square: false, count: 'edges' }, tab: 'img',
    cut: null, outline: 0, outlineCode: 18,
    enabled: PAL.ALL.filter((c) => PAL.GROUPS.find((g) => g.id === c.group).on).map((c) => c.code),
  };
  let S = structuredClone(defaults);
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
  if (saved && saved.s) S = { ...S, ...saved.s, view: { ...S.view, ...(saved.s.view || {}) } };
  S.cut = H.cut.sanitize(S.cut);
  let enabled = new Set(S.enabled);

  const src = { el: null, name: 'Eksempelbilde', aspect: 1, sample: true, url: '' };
  // local-network mode (page served by server.py): projects live on the PC
  const lan = { on: false, info: null, proj: null, list: [], lastSaved: '', lastEdit: 0, saveTimer: 0, saving: 0, needThumb: false };
  let P = null, L = null, counts = new Map();
  let scope = 'all';

  function persist(withImage) {
    S.enabled = [...enabled];
    const data = { s: S, img: saved && saved.img, name: saved && saved.name };
    if (withImage !== undefined) { data.img = withImage; data.name = src.name; }
    saved = data;
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {
      try { data.img = null; localStorage.setItem(KEY, JSON.stringify(data)); } catch (e2) { /* storage unavailable */ }
    }
    lanQueueSave();
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.hidden = true; }, 2600);
  }

  const type = () => PAL.TYPES[S.type];
  const boardN = () => S.boardN[S.type];
  const typeCodes = () => new Set(type().codes);
  const activeEntries = () => PAL.ALL.filter((c) => enabled.has(c.code) && typeCodes().has(c.code));

  // ---------------- viewer ----------------
  const view = H.viewer($('cv'), {
    onHover(c) {
      const el = $('hover');
      if (!c || !L) { el.hidden = true; return; }
      const loc = H.pattern.locate(L, c.x, c.y);
      const e = c.code ? PAL.byCode.get(c.code) : null;
      el.textContent = `${L.count > 1 ? loc.name + ' · ' : ''}rad ${loc.row}, kol ${loc.col} · ${e ? e.label + ' ' + e.name : 'tom'}`;
      el.hidden = false;
    },
    onSelect: renderSel,
    onView: () => renderSelHint(),
  });

  function renderSel(sel) {
    const box = $('selinfo');
    document.querySelectorAll('#ctable tbody tr').forEach((tr) => tr.classList.toggle('on', !!sel && +tr.dataset.code === sel.code));
    if (!sel) { box.hidden = true; return; }
    const e = PAL.byCode.get(sel.code);
    const parts = [`${nf(sel.total)} perler i alt`, `${nf(sel.regions)} ${sel.regions === 1 ? 'område' : 'områder'}`];
    const sub = sel.size != null ? `Dette området: <b>${nf(sel.size)}</b> perler` : 'Alle områdene med fargen';
    box.innerHTML = `<i class="sw" style="background:${e.hex}"></i><b>${esc(e.label + ' ' + e.name)}</b>
      <button class="ib x" id="selClose" aria-label="Fjern markering"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
      <span>${parts.join(' · ')}<br>${sub}<em id="selHint"></em></span>`;
    box.hidden = false;
    $('selClose').onclick = () => view.select(null);
    renderSelHint();
  }
  function renderSelHint() {
    const h = $('selHint');
    if (!h) return;
    const need = S.view.count !== 'none' && view.state.s < 13;
    h.textContent = need ? ' · zoom inn for å se tallene' : '';
  }

  // ---------------- source image ----------------
  function setSource(el, name, sample) {
    src.el = el; src.name = name; src.sample = sample;
    src.grid0 = sample ? null : pixelGrid(el);
    src.base = null;
    $('srcName').textContent = name;
    $('srcHint').textContent = sample
      ? 'Last opp ditt eget, slipp et bilde på mønsteret eller lim inn (Ctrl+V).'
      : `${el.naturalWidth || el.width} × ${el.naturalHeight || el.height} piksler`;
    applyCut();
    if (S.lock) S.h = Math.max(4, Math.round(S.w * src.aspect));
    syncInputs();
  }

  // Pixel art at its own resolution (one bead per art pixel), or null for photos and drawings.
  function pixelGrid(el) {
    const iw = el.naturalWidth || el.width, ih = el.naturalHeight || el.height;
    if (!iw || !ih || iw * ih > 4096 * 4096) return null;
    try { return H.pattern.detectPixelGrid(readPixels(el, iw, ih, false)); } catch (e) { return null; }
  }
  // pixelFrom remembers the width chosen before a sprite took over, so the next photo gets it back
  let pixelFrom = null;
  function usePixelGrid() {
    const g = src.grid;
    if (!pixelFrom) pixelFrom = { w: S.w };
    S.w = Math.max(4, g.w); S.h = Math.max(4, g.h); S.mode = 'dominant'; S.dither = 0;
    syncInputs();
  }

  // Pixels of a picture at the given size.
  function readPixels(el, w, h, smooth) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = smooth; g.imageSmoothingQuality = 'high';
    g.drawImage(el, 0, 0, w, h);
    return g.getImageData(0, 0, w, h);
  }

  // ---------------- crop and cut out ----------------
  // The picture the cut works on: pixel art at one pixel per art pixel, other pictures at most 1200 px.
  function cutBase() {
    if (src.base) return src.base;
    const el = src.el, iw = el.naturalWidth || el.width, ih = el.naturalHeight || el.height, g0 = src.grid0;
    if (g0) {
      const full = readPixels(el, iw, ih, false).data;
      src.base = new ImageData(g0.w, g0.h);
      for (let y = 0; y < g0.h; y++) {
        const sy = Math.min(ih - 1, Math.floor(((y + 0.5) * ih) / g0.h));
        for (let x = 0; x < g0.w; x++) {
          const i = (sy * iw + Math.min(iw - 1, Math.floor(((x + 0.5) * iw) / g0.w))) * 4;
          src.base.data.set(full.subarray(i, i + 4), (y * g0.w + x) * 4);
        }
      }
    } else {
      const k = Math.min(1, 1200 / Math.max(iw, ih));
      src.base = readPixels(el, Math.max(1, Math.round(iw * k)), Math.max(1, Math.round(ih * k)), true);
    }
    return src.base;
  }
  // Apply S.cut: src.cut is the cropped / cut-out picture (a canvas), or null for the whole picture.
  function applyCut() {
    const el = src.el;
    src.cutKey = JSON.stringify(S.cut || null);
    src.cache = null;
    let out = null;
    if (H.cut.active(S.cut)) {
      const r = H.cut.build(cutBase(), S.cut);
      if (r) {
        out = document.createElement('canvas');
        out.width = r.width; out.height = r.height;
        out.getContext('2d').putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
      }
    }
    src.cut = out;
    const v = out || el;
    src.aspect = (v.naturalHeight || v.height) / (v.naturalWidth || v.width);
    src.grid = src.grid0 && (out ? { ...src.grid0, w: out.width, h: out.height } : src.grid0);
    const img = $('srcImg');
    img.src = out ? out.toDataURL() : el.src || el.toDataURL();
    img.classList.toggle('pix', !!src.grid);
    const on = H.cut.active(S.cut), info = $('cutInfo');
    $('cutClear').hidden = !on; info.hidden = !on;
    if (on) {
      info.textContent = !out ? 'Ingenting ble igjen etter utklippingen, så hele bildet brukes'
        : (S.cut.lasso || S.cut.ops.length ? 'Klippet ut: mønsteret har bare delen du beholdt' : 'Beskåret: mønsteret har bare delen innenfor rammen') + (src.grid ? ` (${src.cut.width} × ${src.cut.height} piksler)` : '');
    }
  }
  function setCut(cut) {
    const was1to1 = !!src.grid && S.w === src.grid.w && S.h === src.grid.h;
    S.cut = cut;
    applyCut();
    if (src.grid && was1to1) usePixelGrid(); // pixel art stays one bead per pixel
    else if (S.lock) S.h = Math.max(4, Math.min(400, Math.round(S.w * src.aspect)));
    syncInputs(); regenerate(true);
  }
  function openEditor() {
    if (src.el) H.editor.open({ base: cutBase(), pixel: !!src.grid0, cut: S.cut, onApply: setCut });
  }
  const outlineCode = () => (typeCodes().has(S.outlineCode) ? S.outlineCode : 18);

  function loadFile(file) {
    if (!file || !/^image\//.test(file.type)) { toast('Det ser ikke ut som et bilde'); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      S.cut = null;
      setSource(img, (file.name || '').replace(/\.[a-z0-9]{2,5}$/i, '') || 'Bilde', false);
      if (src.grid) {
        usePixelGrid();
        toast(`Pikselkunst: ${src.grid.w} × ${src.grid.h} piksler, én perle per piksel`);
      } else if (pixelFrom) {
        S.w = pixelFrom.w; S.h = Math.max(4, Math.round(S.w * src.aspect)); pixelFrom = null;
        syncInputs();
      }
      if (lan.on) { lanCreate(file, img); return; }
      regenerate(true);
      // keep a reduced copy so the page remembers the picture next time
      const max = 800, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = k < 1;
      g.drawImage(img, 0, 0, c.width, c.height);
      const small = img.naturalWidth * img.naturalHeight <= 400 * 400;
      persist(small ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => toast('Klarte ikke å lese bildet');
    img.src = url;
  }

  // Pixels of the source at a resolution suited to the bead grid.
  function sourcePixels() {
    const el = src.cut || src.el;
    const iw = el.naturalWidth || el.width, ih = el.naturalHeight || el.height;
    const k = S.mode === 'dominant' ? 8 : 6;
    const tw = Math.min(iw, S.w * k), th = Math.min(ih, S.h * k);
    const key = [tw, th, S.mode].join('x');
    if (src.cache && src.cache.key === key) return src.cache.data;
    const c = document.createElement('canvas');
    c.width = tw; c.height = th;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = S.mode !== 'dominant';
    g.imageSmoothingQuality = 'high';
    g.drawImage(el, 0, 0, tw, th);
    const data = g.getImageData(0, 0, tw, th);
    src.cache = { key, data };
    return data;
  }

  // ---------------- conversion ----------------
  let regenTimer = 0;
  function regenerate(refit) {
    clearTimeout(regenTimer);
    regenTimer = setTimeout(() => run(refit), 60);
  }
  function run(refit) {
    if (!src.el) return;
    if (JSON.stringify(S.cut || null) !== src.cutKey) applyCut(); // changed on another device
    const entries = activeEntries();
    const prev = P;
    P = H.pattern.convert(sourcePixels(), {
      w: S.w, h: S.h, mode: S.mode, dither: S.dither / 100, entries, maxColors: S.maxColors,
      removeBg: S.removeBg, despeckle: S.despeckle, brightness: S.bright, contrast: S.contrast, saturation: S.sat,
    });
    if (S.outline) P = H.pattern.addOutline(P, outlineCode(), S.outline);
    counts = H.pattern.counts(P.codes);
    const newL = H.pattern.boards(P.w, P.h, boardN(), S.center);
    const sameShape = prev && L && prev.w === P.w && prev.h === P.h && L.n === newL.n && L.ox === newL.ox && L.oy === newL.oy;
    L = newL;
    const sel = view.selection;
    view.setPattern(P, L, sameShape && !refit);
    if (!sameShape || refit) scope = 'all';
    const fb = boardFromScope();
    if (fb) { view.state.focus = H.pattern.boardRect(L, fb.br, fb.bc); view.render(); }
    if (sameShape && sel && counts.has(sel.code)) {
      if (sel.x != null && P.codes[sel.y * P.w + sel.x] === sel.code) view.select(sel.code, sel.x, sel.y);
      else view.selectCode(sel.code);
    }
    if (!entries.length) toast('Ingen farger er valgt. Slå på noen under Farger.');
    clearCheck();
    renderStats(); renderCounts(); renderBoards(); renderUsedChips(); renderCheckAreas();
    persist();
  }

  // ---------------- header stats ----------------
  function renderStats() {
    const t = type();
    const total = P.codes.reduce((s, c) => s + (c ? 1 : 0), 0);
    const cm = (n) => nf((n * t.pitch) / 10, 1);
    const items = [
      ['Mønster', `${P.w} × ${P.h} perler`],
      ['Ferdig størrelse', `ca. ${cm(P.w)} × ${cm(P.h)} cm`],
      ['Brett', `${L.count} (${L.bx} × ${L.by})`],
      ['Perler', nf(total)],
      ['Farger', nf(counts.size)],
    ];
    $('stats').innerHTML = items.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  }

  // ---------------- shopping list ----------------
  function boardFromScope() {
    if (scope === 'all' || !L) return null;
    const [br, bc] = scope.split(':').map(Number);
    if (br >= L.by || bc >= L.bx) return null;
    return { br, bc };
  }
  function scopeCounts() {
    const b = boardFromScope();
    if (!b) return counts;
    const r = H.pattern.boardRect(L, b.br, b.bc);
    return H.pattern.countsInRect(P, r.x0, r.y0, r.cols, r.rows);
  }
  function renderCounts() {
    const sel = $('scope');
    const opts = [['all', 'Hele mønsteret']];
    if (L.count > 1) {
      for (let br = 0; br < L.by; br++) for (let bc = 0; bc < L.bx; bc++) opts.push([`${br}:${bc}`, 'Brett ' + H.pattern.boardName(br, bc)]);
    }
    sel.innerHTML = opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    sel.value = boardFromScope() ? scope : 'all';
    const cs = [...scopeCounts().entries()].sort((a, b) => b[1] - a[1]);
    const total = cs.reduce((s, [, n]) => s + n, 0);
    const cur = view.selection && view.selection.code;
    $('ctable').tBodies[0].innerHTML = cs.map(([code, n]) => {
      const e = PAL.byCode.get(code);
      return `<tr data-code="${code}" class="${code === cur ? 'on' : ''}" tabindex="0"><td><span class="cname"><i class="sw" style="background:${e.hex}"></i><span>${e.label} ${esc(e.name)}<small>${esc(e.en)}</small></span></span></td>
        <td class="num">${nf(n)}</td><td class="num">${Math.ceil(n / 1000)}</td></tr>`;
    }).join('') || '<tr><td colspan="3" class="hint">Ingen perler</td></tr>';
    $('ctable').tFoot.innerHTML = `<tr><td>${cs.length} farger</td><td class="num">${nf(total)}</td><td class="num">${cs.reduce((s, [, n]) => s + Math.ceil(n / 1000), 0)}</td></tr>`;
  }
  $('ctable').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-code]');
    if (!tr) return;
    const code = +tr.dataset.code;
    if (view.selection && view.selection.code === code && view.selection.x == null) view.select(null);
    else view.selectCode(code);
  });
  $('ctable').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('tr[data-code]')) view.selectCode(+e.target.dataset.code);
  });
  $('scope').addEventListener('change', (e) => {
    scope = e.target.value;
    const b = boardFromScope();
    view.setFocus(b ? H.pattern.boardRect(L, b.br, b.bc) : null);
    renderCounts(); renderBoards();
  });
  $('copyList').addEventListener('click', async () => {
    const b = boardFromScope();
    const head = `Hama ${type().name} – ${b ? 'brett ' + H.pattern.boardName(b.br, b.bc) : `${P.w} × ${P.h} perler, ${L.count} brett`}`;
    const lines = [...scopeCounts().entries()].sort((a, c) => c[1] - a[1])
      .map(([code, n]) => `${PAL.byCode.get(code).label} ${PAL.byCode.get(code).name}: ${n}`);
    const text = [head, ...lines].join('\n');
    try { await navigator.clipboard.writeText(text); toast('Handlelisten er kopiert'); } catch (e) { toast('Kunne ikke kopiere her'); }
  });

  // ---------------- palette panel ----------------
  function renderPalette() {
    const tc = typeCodes();
    const q = $('colSearch').value.trim().toLowerCase();
    const html = PAL.GROUPS.map((g) => {
      const list = PAL.ALL.filter((c) => c.group === g.id && tc.has(c.code) &&
        (!q || c.label.includes(q) || String(c.code) === q || c.name.toLowerCase().includes(q) || c.en.toLowerCase().includes(q)));
      if (!list.length) return '';
      const allOn = list.every((c) => enabled.has(c.code));
      return `<div class="cgroup"><h3>${g.name}<button class="btn small ghost" data-group="${g.id}" data-on="${allOn ? 0 : 1}">${allOn ? 'Slå av alle' : 'Slå på alle'}</button></h3>
        <div class="chips">${list.map((c) => `<button class="chip" data-code="${c.code}" aria-pressed="${enabled.has(c.code)}" title="${esc(c.en)}">
          <i class="sw" style="background:${c.hex}"></i><b>${c.label}</b><span>${esc(c.name)}</span></button>`).join('')}</div></div>`;
    }).join('');
    $('colGroups').innerHTML = html || '<p class="hint">Ingen farger passer søket.</p>';
    const n = [...tc].filter((c) => enabled.has(c)).length;
    $('colCount').textContent = `${n} av ${tc.size} farger er på.`;
    renderUsedChips();
  }
  function renderUsedChips() {
    document.querySelectorAll('.chip').forEach((b) => {
      const used = counts.has(+b.dataset.code);
      b.classList.toggle('used', used);
      let d = b.querySelector('.dot');
      if (used && !d) { d = document.createElement('i'); d.className = 'dot'; d.title = 'Brukt i mønsteret'; b.append(d); }
      if (!used && d) d.remove();
    });
  }
  $('colGroups').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    const grp = e.target.closest('[data-group]');
    if (chip) {
      const c = +chip.dataset.code;
      if (enabled.has(c)) enabled.delete(c); else enabled.add(c);
      chip.setAttribute('aria-pressed', enabled.has(c));
      const tc = typeCodes();
      $('colCount').textContent = `${[...tc].filter((x) => enabled.has(x)).length} av ${tc.size} farger er på.`;
      regenerate(false);
    } else if (grp) {
      const on = grp.dataset.on === '1';
      PAL.ALL.filter((c) => c.group === grp.dataset.group).forEach((c) => (on ? enabled.add(c.code) : enabled.delete(c.code)));
      renderPalette(); regenerate(false);
    }
  });
  $('colAll').onclick = () => { PAL.ALL.forEach((c) => enabled.add(c.code)); renderPalette(); regenerate(false); };
  $('colNone').onclick = () => { enabled.clear(); renderPalette(); regenerate(false); };
  $('colDefault').onclick = () => { enabled = new Set(defaults.enabled); renderPalette(); regenerate(false); };
  $('colUsed').onclick = () => { enabled = new Set(counts.keys()); renderPalette(); regenerate(false); };
  $('colSearch').addEventListener('input', renderPalette);

  // ---------------- image settings ----------------
  function syncInputs() {
    $('wIn').value = S.w; $('hIn').value = S.h; $('wRange').value = Math.min(200, S.w);
    $('lock').setAttribute('aria-pressed', S.lock);
    document.querySelectorAll('input[name=mode]').forEach((r) => { r.checked = r.value === S.mode; });
    $('dither').value = S.dither; $('ditherOut').textContent = S.dither + ' %';
    $('maxColors').value = S.maxColors;
    $('removeBg').checked = S.removeBg; $('despeckle').checked = S.despeckle;
    $('bright').value = S.bright; $('brightOut').textContent = S.bright;
    $('contrast').value = S.contrast; $('contrastOut').textContent = S.contrast;
    $('sat').value = S.sat; $('satOut').textContent = S.sat;
    document.querySelectorAll('input[name=outline]').forEach((r) => { r.checked = +r.value === S.outline; });
    $('outlineCode').innerHTML = PAL.ALL.filter((c) => typeCodes().has(c.code)).map((c) => `<option value="${c.code}">${c.label} ${esc(c.name)}</option>`).join('');
    $('outlineCode').value = String(outlineCode());
    $('outlineSw').style.background = PAL.byCode.get(outlineCode()).hex;
    $('center').checked = S.center;
    const n = boardN();
    $('quick').innerHTML = [1, 2, 3, 4].map((k) => `<button class="btn small" data-w="${Math.max(4, k * n - 2 * S.outline)}" title="${k * n} perler bredt">${k} brett bredt</button>`).join('') +
      (src.grid ? `<button class="btn small" data-pixel aria-pressed="${S.w === src.grid.w && S.h === src.grid.h}">Én perle per piksel (${src.grid.w} × ${src.grid.h})</button>` : '');
    $('beadType').innerHTML = Object.entries(PAL.TYPES).map(([id, t]) =>
      `<label><input type="radio" name="btype" value="${id}" ${id === S.type ? 'checked' : ''}> ${t.name}</label>`).join('');
    const bs = $('boardSel');
    bs.innerHTML = type().boards.map((b) => `<option value="${b.n}">${b.name}</option>`).join('') + '<option value="custom">Egendefinert størrelse</option>';
    const preset = type().boards.some((b) => b.n === n) && !S.custom[S.type];
    bs.value = preset ? String(n) : 'custom';
    $('customRow').hidden = preset;
    $('boardN').value = n;
    ['grid', 'boards', 'codes', 'square'].forEach((k) => $('tg' + k[0].toUpperCase() + k.slice(1)).setAttribute('aria-pressed', S.view[k]));
    $('countMode').value = S.view.count;
  }

  function setW(w) {
    pixelFrom = null;
    S.w = Math.max(4, Math.min(400, Math.round(w) || 4));
    if (S.lock) S.h = Math.max(4, Math.min(400, Math.round(S.w * src.aspect)));
    syncInputs(); regenerate(true);
  }
  $('wIn').addEventListener('change', (e) => setW(+e.target.value));
  $('wRange').addEventListener('input', (e) => setW(+e.target.value));
  $('hIn').addEventListener('change', (e) => {
    pixelFrom = null;
    S.h = Math.max(4, Math.min(400, Math.round(+e.target.value) || 4));
    if (S.lock) S.w = Math.max(4, Math.min(400, Math.round(S.h / src.aspect)));
    syncInputs(); regenerate(true);
  });
  $('lock').onclick = () => { S.lock = !S.lock; if (S.lock) S.h = Math.max(4, Math.round(S.w * src.aspect)); syncInputs(); regenerate(true); };
  $('quick').addEventListener('click', (e) => {
    if (e.target.closest('[data-pixel]') && src.grid) { usePixelGrid(); regenerate(true); return; }
    const b = e.target.closest('[data-w]');
    if (b) setW(+b.dataset.w);
  });
  document.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', () => { S.mode = r.value; regenerate(false); }));
  $('beadType').addEventListener('change', (e) => {
    S.type = e.target.value; syncInputs(); renderPalette(); regenerate(true);
  });
  const slider = (id, key, out, suffix) => $(id).addEventListener('input', (e) => {
    S[key] = +e.target.value; $(out).textContent = S[key] + (suffix || ''); regenerate(false);
  });
  slider('dither', 'dither', 'ditherOut', ' %');
  slider('bright', 'bright', 'brightOut');
  slider('contrast', 'contrast', 'contrastOut');
  slider('sat', 'sat', 'satOut');
  $('maxColors').addEventListener('change', (e) => { S.maxColors = Math.max(0, Math.min(99, +e.target.value || 0)); syncInputs(); regenerate(false); });
  $('removeBg').addEventListener('change', (e) => { S.removeBg = e.target.checked; regenerate(false); });
  $('despeckle').addEventListener('change', (e) => { S.despeckle = e.target.checked; regenerate(false); });
  $('resetAdj').onclick = () => { S.bright = S.contrast = S.sat = 0; syncInputs(); regenerate(false); };
  document.querySelectorAll('input[name=outline]').forEach((r) => r.addEventListener('change', () => { S.outline = +r.value; syncInputs(); regenerate(true); }));
  $('outlineCode').addEventListener('change', (e) => {
    S.outlineCode = +e.target.value; $('outlineSw').style.background = PAL.byCode.get(S.outlineCode).hex; regenerate(false);
  });
  $('cutBtn').onclick = openEditor;
  $('srcImg').onclick = openEditor;
  $('cutClear').onclick = () => setCut(null);

  // ---------------- boards panel ----------------
  $('boardSel').addEventListener('change', (e) => {
    const v = e.target.value;
    S.custom[S.type] = v === 'custom';
    if (v !== 'custom') S.boardN[S.type] = +v;
    syncInputs(); regenerate(true);
  });
  $('boardN').addEventListener('change', (e) => {
    S.boardN[S.type] = Math.max(4, Math.min(120, Math.round(+e.target.value) || 29));
    syncInputs(); regenerate(true);
  });
  $('center').addEventListener('change', (e) => { S.center = e.target.checked; regenerate(true); });

  function renderBoards() {
    const t = type();
    const side = nf((L.n * t.pitch) / 10, 1);
    $('boardInfo').innerHTML = `Du trenger <strong>${L.count} ${L.count === 1 ? 'brett' : 'brett'}</strong> (${L.bx} bortover × ${L.by} nedover). ` +
      `Hvert brett har ${L.n} × ${L.n} pigger, ca. ${side} cm.` +
      (L.ox || L.oy ? ` Mønsteret er flyttet ${L.ox} ${L.ox === 1 ? 'pigg' : 'pigger'} inn fra venstre og ${L.oy} ned, så kantene blir like.` : '');
    const map = $('boardMap');
    map.style.gridTemplateColumns = `repeat(${L.bx}, minmax(0, 1fr))`;
    const cur = boardFromScope();
    let html = '';
    for (let br = 0; br < L.by; br++) {
      for (let bc = 0; bc < L.bx; bc++) {
        const r = H.pattern.boardRect(L, br, bc);
        const n = [...H.pattern.countsInRect(P, r.x0, r.y0, r.cols, r.rows).values()].reduce((s, v) => s + v, 0);
        const on = cur && cur.br === br && cur.bc === bc;
        html += `<button class="bcell ${n ? '' : 'emptyb'}" data-b="${br}:${bc}" aria-pressed="${!!on}"><b>${H.pattern.boardName(br, bc)}</b>${nf(n)} perler</button>`;
      }
    }
    map.innerHTML = html;
  }
  $('boardMap').addEventListener('click', (e) => {
    const b = e.target.closest('[data-b]');
    if (!b) return;
    scope = scope === b.dataset.b ? 'all' : b.dataset.b;
    const f = boardFromScope();
    view.setFocus(f ? H.pattern.boardRect(L, f.br, f.bc) : null);
    renderCounts(); renderBoards();
  });

  // ---------------- toolbar ----------------
  $('zoomIn').onclick = () => view.zoomBy(1.35);
  $('zoomOut').onclick = () => view.zoomBy(1 / 1.35);
  $('zoomFit').onclick = () => { scope = 'all'; view.setFocus(null); renderCounts(); renderBoards(); };
  ['grid', 'boards', 'codes', 'square'].forEach((k) => {
    const b = $('tg' + k[0].toUpperCase() + k.slice(1));
    b.onclick = () => { S.view[k] = !S.view[k]; b.setAttribute('aria-pressed', S.view[k]); view.setOptions({ [k]: S.view[k] }); persist(); };
  });
  // Full screen: CSS hides everything but the viewer (works on iPhone, which has no
  // element fullscreen); where the browser allows it, real fullscreen hides its UI too.
  function setFull(on) {
    if (document.body.classList.contains('full') === on) return;
    view.refitOnResize();
    document.body.classList.toggle('full', on);
    $('fullBtn').setAttribute('aria-pressed', on);
    $('fullBtn').setAttribute('aria-label', on ? 'Avslutt fullskjerm' : 'Fullskjerm');
    $('fullBtn').title = on ? 'Avslutt fullskjerm (F / Esc)' : 'Fullskjerm (F)';
    const de = document.documentElement;
    try {
      if (on && de.requestFullscreen && !document.fullscreenElement) de.requestFullscreen().catch(() => {});
      if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } catch (e) { /* CSS-only full screen is enough */ }
  }
  $('fullBtn').onclick = () => setFull(!document.body.classList.contains('full'));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setFull(false); });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea, dialog') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'f' || e.key === 'F') setFull(!document.body.classList.contains('full'));
    else if (e.key === 'Escape' && document.body.classList.contains('full')) setFull(false);
  });
  $('countMode').addEventListener('change', (e) => { S.view.count = e.target.value; view.setOptions({ count: S.view.count }); renderSelHint(); persist(); });

  let downloads = null;
  try {
    if (window.claude && typeof window.claude.use === 'function') {
      window.claude.use('downloads').then((d) => { downloads = d; }).catch(() => {});
    }
  } catch (e) { downloads = null; }
  async function saveBlob(name, blob) {
    if (downloads) {
      try { await downloads.save({ filename: name, data: blob }); toast('Lagret'); } catch (e) {
        if (!e || e.code !== 'declined') toast('Kunne ikke lagre filen her');
      }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  $('download').onclick = () => {
    if (!P) return;
    const legend = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([code, n]) => ({ ...PAL.byCode.get(code), count: nf(n) }));
    const t = type();
    const title = `${src.name} – ${P.w} × ${P.h} perler, ca. ${nf((P.w * t.pitch) / 10, 1)} × ${nf((P.h * t.pitch) / 10, 1)} cm, ${L.count} brett (Hama ${t.name})`;
    const cv = H.exportCanvas(view.state, { s: P.w > 150 ? 16 : 22, legend, title });
    cv.toBlob((b) => b && saveBlob('perlemonster.png', b), 'image/png');
  };

  // ---------------- tabs ----------------
  const tabs = { img: 'p-img', col: 'p-col', brd: 'p-brd', chk: 'p-chk' };
  function showTab(id) {
    S.tab = id;
    Object.entries(tabs).forEach(([k, p]) => {
      $('t-' + k).setAttribute('aria-selected', k === id);
      $(p).hidden = k !== id;
    });
    if (id === 'chk') drawPhoto();
  }
  Object.keys(tabs).forEach((k) => { $('t-' + k).onclick = () => { showTab(k); persist(); }; });

  // ---------------- upload, drop, paste ----------------
  $('file').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
  const viewEl = $('view');
  viewEl.addEventListener('dragover', (e) => { e.preventDefault(); $('drop').hidden = false; });
  viewEl.addEventListener('dragleave', (e) => { if (e.target === $('drop')) $('drop').hidden = true; });
  viewEl.addEventListener('drop', (e) => {
    e.preventDefault(); $('drop').hidden = true;
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) loadFile(f);
  });
  window.addEventListener('paste', (e) => {
    const it = [...(e.clipboardData ? e.clipboardData.items : [])].find((i) => i.type.startsWith('image/'));
    if (it) { loadFile(it.getAsFile()); e.preventDefault(); }
  });

  // =====================================================================
  // Photo check
  // =====================================================================
  const chk = { img: null, data: null, corners: null, drag: -1, result: null, scale: 1 };

  function areaFromSel() {
    const v = $('chkArea').value;
    if (!L) return null;
    if (v === 'all') return { x0: 0, y0: 0, cols: P.w, rows: P.h, name: 'hele mønsteret' };
    const [br, bc] = v.split(':').map(Number);
    if (br >= L.by || bc >= L.bx) return null;
    return { ...H.pattern.boardRect(L, br, bc), name: 'brett ' + H.pattern.boardName(br, bc), br, bc };
  }
  function renderCheckAreas() {
    const sel = $('chkArea');
    const old = sel.value;
    const opts = [];
    for (let br = 0; br < L.by; br++) for (let bc = 0; bc < L.bx; bc++) opts.push([`${br}:${bc}`, 'Brett ' + H.pattern.boardName(br, bc)]);
    opts.push(['all', `Hele mønsteret (${P.w} × ${P.h})`]);
    sel.innerHTML = opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    if (opts.some(([v]) => v === old)) sel.value = old;
    drawPhoto();
  }
  $('chkArea').addEventListener('change', () => { clearCheck(); drawPhoto(); });

  $('chkFile').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const img = new Image();
    img.onload = () => {
      const max = 1600, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, c.width, c.height);
      chk.img = c;
      chk.data = g.getImageData(0, 0, c.width, c.height);
      const W = c.width, Hh = c.height, s = Math.min(W, Hh) * 0.3;
      chk.corners = [[W / 2 - s, Hh / 2 - s], [W / 2 + s, Hh / 2 - s], [W / 2 + s, Hh / 2 + s], [W / 2 - s, Hh / 2 + s]];
      chk.result = null;
      $('photo').hidden = false; $('chkBar').hidden = false; $('chkResult').innerHTML = '';
      drawPhoto();
    };
    img.onerror = () => toast('Klarte ikke å lese bildet');
    img.src = URL.createObjectURL(f);
  });

  function drawPhoto() {
    const cv = $('photoCv');
    if (!chk.img || $('p-chk').hidden) return;
    const box = $('photo').getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const big = $('photo').classList.contains('big');
    const dispW = big ? Math.max(100, Math.min(box.width - 24, ((box.height - 76) * chk.img.width) / chk.img.height)) : box.width || 300;
    chk.scale = dispW / chk.img.width;
    cv.style.width = dispW + 'px';
    cv.width = Math.round(dispW * dpr);
    cv.height = Math.round(chk.img.height * chk.scale * dpr);
    const g = cv.getContext('2d');
    g.setTransform(dpr * chk.scale, 0, 0, dpr * chk.scale, 0, 0);
    g.drawImage(chk.img, 0, 0);
    const k = 1 / chk.scale;
    const area = areaFromSel();
    if (area) {
      const M = chk.result ? chk.result.M : H.check.homography(H.check.gridCorners(area.cols, area.rows), chk.corners);
      if (M) {
        // predicted bead centres
        g.lineWidth = 1.2 * k;
        for (let v = 0; v < area.rows; v++) {
          for (let u = 0; u < area.cols; u++) {
            const [x, y] = H.check.project(M, u, v);
            g.beginPath(); g.arc(x, y, 2.2 * k, 0, Math.PI * 2);
            g.fillStyle = 'rgba(255,255,255,.85)'; g.fill();
            g.strokeStyle = 'rgba(0,0,0,.6)'; g.stroke();
          }
        }
        if (chk.result) {
          for (const er of chk.result.errors) {
            const [x, y] = H.check.project(M, er.u, er.v);
            const [x2, y2] = H.check.project(M, er.u + 0.5, er.v);
            const r = Math.max(6 * k, Math.hypot(x2 - x, y2 - y) * 1.3);
            g.setLineDash(er.sure ? [] : [5 * k, 4 * k]);
            g.lineWidth = 5 * k; g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
            g.lineWidth = 2.6 * k; g.strokeStyle = '#e3262f'; g.stroke();
          }
          g.setLineDash([]);
        }
      }
    }
    // corner handles
    chk.corners.forEach(([x, y], i) => {
      g.beginPath(); g.arc(x, y, 13 * k, 0, Math.PI * 2);
      g.fillStyle = i === chk.drag ? '#ffc928' : 'rgba(227,38,47,.92)'; g.fill();
      g.lineWidth = 2.5 * k; g.strokeStyle = '#fff'; g.stroke();
      g.beginPath(); g.moveTo(x - 4 * k, y); g.lineTo(x + 4 * k, y); g.moveTo(x, y - 4 * k); g.lineTo(x, y + 4 * k);
      g.lineWidth = 1.5 * k; g.stroke();
      g.fillStyle = '#fff'; g.font = `800 ${12 * k}px Nunito, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(i + 1), x + 20 * k, y - 18 * k);
    });
  }

  function drawLoupe(x, y) {
    const lp = $('loupe');
    const g = lp.getContext('2d');
    const z = 3, R = 60;
    g.clearRect(0, 0, 120, 120);
    g.imageSmoothingEnabled = false;
    g.drawImage(chk.img, x - R / (z * chk.scale) / 1, y - R / (z * chk.scale), (2 * R) / (z * chk.scale), (2 * R) / (z * chk.scale), 0, 0, 120, 120);
    g.strokeStyle = '#ffc928'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(60, 48); g.lineTo(60, 72); g.moveTo(48, 60); g.lineTo(72, 60); g.stroke();
    // keep the loupe away from the corner being dragged
    lp.classList.toggle('left', x > chk.img.width / 2);
    lp.hidden = false;
  }

  const pcv = $('photoCv');
  const toImg = (e) => [e.offsetX / chk.scale, e.offsetY / chk.scale];
  pcv.addEventListener('pointerdown', (e) => {
    if (!chk.corners) return;
    const [x, y] = toImg(e);
    let best = -1, bd = 36 / chk.scale;
    chk.corners.forEach(([cx, cy], i) => { const d = Math.hypot(cx - x, cy - y); if (d < bd) { bd = d; best = i; } });
    if (best < 0) return;
    chk.drag = best;
    chk.grab = [chk.corners[best][0] - x, chk.corners[best][1] - y];
    pcv.setPointerCapture(e.pointerId);
    chk.result = null;
    drawLoupe(...chk.corners[best]); drawPhoto();
    e.preventDefault();
  });
  pcv.addEventListener('pointermove', (e) => {
    if (chk.drag < 0) return;
    const [x, y] = toImg(e);
    const W = chk.img.width, Hh = chk.img.height;
    chk.corners[chk.drag] = [Math.max(0, Math.min(W - 1, x + chk.grab[0])), Math.max(0, Math.min(Hh - 1, y + chk.grab[1]))];
    drawLoupe(...chk.corners[chk.drag]);
    drawPhoto();
  });
  const endDrag = () => { if (chk.drag >= 0) { chk.drag = -1; $('loupe').hidden = true; drawPhoto(); } };
  pcv.addEventListener('pointerup', endDrag);
  pcv.addEventListener('pointercancel', endDrag);

  function clearCheck() {
    chk.result = null;
    view.setMarks([]);
    if ($('chkResult')) $('chkResult').innerHTML = '';
  }
  $('chkClear').onclick = () => { clearCheck(); drawPhoto(); };
  const setBig = (on) => { $('photo').classList.toggle('big', on); document.body.style.overflow = on ? 'hidden' : ''; drawPhoto(); };
  $('chkBig').onclick = () => setBig(true);
  $('bigClose').onclick = () => setBig(false);
  $('bigRun').onclick = () => { setBig(false); $('chkRun').click(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('photo').classList.contains('big')) setBig(false); });

  const ORIENT_TEXT = (o) => {
    if (!o.rot && !o.flip) return '';
    const r = ['', 'en kvart omdreining', 'opp-ned', 'en kvart omdreining'][o.rot];
    return o.flip ? 'Bildet ser ut til å være speilvendt (f.eks. tatt fra baksiden etter stryking). Det er tatt hensyn til.'
      : `Brettet ser ut til å være snudd ${r} i forhold til merkene. Det er tatt hensyn til.`;
  };

  $('chkRun').onclick = () => {
    const area = areaFromSel();
    if (!chk.data || !area || !P) return;
    const used = new Set(H.pattern.countsInRect(P, area.x0, area.y0, area.cols, area.rows).keys());
    const cand = PAL.ALL.filter((c) => typeCodes().has(c.code) && (enabled.has(c.code) || used.has(c.code)));
    const res = H.check.run(chk.data, chk.corners, area, P, cand, PAL.byCode);
    if (!res) { toast('Klarte ikke å regne ut brettet. Sjekk at merkene ikke ligger oppå hverandre.'); return; }
    chk.result = res;
    view.setMarks(res.errors.map((e) => ({ x: e.x, y: e.y, sure: e.sure })));
    drawPhoto();
    renderResult(res, area);
  };

  function renderResult(res, area) {
    const out = $('chkResult');
    const bad = res.score > 14 || res.errors.length > Math.max(8, res.filled * 0.25);
    const name = (c) => (c ? `${PAL.byCode.get(c).label} ${PAL.byCode.get(c).name}` : 'tom plass');
    const sw = (c) => (c ? `<i class="sw" style="background:${PAL.byCode.get(c).hex}"></i>` : '<i class="sw" style="background:transparent;box-shadow:inset 0 0 0 2px var(--muted)"></i>');
    const items = res.errors.slice(0, 60).map((e, i) => {
      const loc = H.pattern.locate(L, e.x, e.y);
      const what = e.kind === 'missing' ? `mangler ${name(e.expected)}` : e.kind === 'extra' ? `skal være tom, ser ut som ${name(e.found)}`
        : `skal være ${name(e.expected)}, ser ut som ${name(e.found)}`;
      return `<li><button data-i="${i}" class="${e.sure ? '' : 'unsure'}">${sw(e.expected)}<span class="arrow">→</span>${sw(e.found)}
        <span><b>Rad ${loc.row}, kol ${loc.col}${area.br == null && L.count > 1 ? ' på ' + loc.name : ''}</b><br>${what}${e.sure ? '' : ' (usikker)'}</span></button></li>`;
    }).join('');
    const sure = res.errors.filter((e) => e.sure).length;
    out.innerHTML = `<div class="result">
      ${bad ? '<p class="lead"><strong>Bildet passer dårlig med mønsteret.</strong> Sjekk at riktig brett er valgt og at merkene sitter midt på hjørneperlene. Prikkene i bildet skal ligge midt på hver perle.</p>' : ''}
      ${ORIENT_TEXT(res.orient) ? `<p class="hint">${ORIENT_TEXT(res.orient)}</p>` : ''}
      ${res.errors.length ? `<h3>${res.errors.length} ${res.errors.length === 1 ? 'mulig feil' : 'mulige feil'} på ${esc(area.name)}</h3>
        <p class="hint">${sure} sikre, ${res.errors.length - sure} usikre (stiplet ring). Trykk for å se stedet i mønsteret.</p>
        <ul class="errlist">${items}</ul>` : `<h3 class="ok">Fant ingen feil på ${esc(area.name)}</h3><p class="hint">Alle ${nf(res.filled)} perlene ser riktige ut.</p>`}
      <div class="compare"><figure><canvas id="cmpWant"></canvas><figcaption>Mønsteret</figcaption></figure>
        <figure><canvas id="cmpSeen"></canvas><figcaption>Slik leste verktøyet bildet</figcaption></figure></div>
    </div>`;
    out.querySelectorAll('[data-i]').forEach((b) => {
      b.onclick = () => { const e = res.errors[+b.dataset.i]; view.zoomToCell(e.x, e.y, 11); };
    });
    drawCompare(res);
  }

  function drawCompare(res) {
    const k = 8;
    const draw = (id, colorAt) => {
      const cv = $(id);
      cv.width = res.cols * k; cv.height = res.rows * k;
      const g = cv.getContext('2d');
      g.fillStyle = view.state.theme.board;
      g.fillRect(0, 0, cv.width, cv.height);
      for (let v = 0; v < res.rows; v++) {
        for (let u = 0; u < res.cols; u++) {
          const c = colorAt(v * res.cols + u);
          if (!c) continue;
          g.fillStyle = c;
          g.beginPath(); g.arc(u * k + k / 2, v * k + k / 2, k * 0.46, 0, Math.PI * 2); g.fill();
        }
      }
      g.lineWidth = 2; g.strokeStyle = '#e3262f';
      for (const e of res.errors) { g.beginPath(); g.arc(e.u * k + k / 2, e.v * k + k / 2, k * 0.75, 0, Math.PI * 2); g.stroke(); }
    };
    draw('cmpWant', (i) => (res.expected[i] ? PAL.byCode.get(res.expected[i]).hex : null));
    draw('cmpSeen', (i) => {
      const r = res.corrected[i * 3];
      if (Number.isNaN(r)) return null;
      const c = [r, res.corrected[i * 3 + 1], res.corrected[i * 3 + 2]].map((v) => Math.round(Math.max(0, Math.min(255, v))));
      return `rgb(${c.join(',')})`;
    });
  }

  const pro = new ResizeObserver(() => drawPhoto());
  pro.observe($('photo'));

  // ---------------- theme changes ----------------
  const mo = new MutationObserver(() => view.theme());
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => view.theme());

  // handle for debugging in the browser console
  H.debug = { get P() { return P; }, get L() { return L; }, view, chk, lan };

  // =====================================================================
  // Local network: projects stored on the PC by server.py
  // =====================================================================
  const PKEYS = ['type', 'w', 'h', 'lock', 'mode', 'dither', 'maxColors', 'removeBg', 'despeckle', 'bright', 'contrast',
    'sat', 'boardN', 'custom', 'center', 'cut', 'outline', 'outlineCode'];

  async function api(method, url, body) {
    const opt = { method, cache: 'no-store', headers: {} };
    if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
    const r = await fetch(url, opt);
    const data = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error((data && data.error) || String(r.status)); e.status = r.status; throw e; }
    return data;
  }

  async function lanProbe() {
    if (!/^https?:$/.test(location.protocol)) return null;
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 2500);
    try {
      const r = await fetch('api/info', { cache: 'no-store', signal: ac.signal });
      if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return null;
      const d = await r.json();
      return d && d.app === 'hama-perler' ? d : null;
    } catch (e) { return null; } finally { clearTimeout(t); }
  }

  function snapshot() {
    const o = {};
    PKEYS.forEach((k) => { o[k] = S[k]; });
    o.enabled = [...enabled].sort((a, b) => a - b);
    return o;
  }

  // Settings from the server are checked before use: a project file may have been edited by hand.
  function sanitize(st) {
    if (!st || typeof st !== 'object') return null;
    const num = (v, lo, hi, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, Math.round(+v))) : d);
    const o = {
      type: PAL.TYPES[st.type] ? st.type : S.type,
      w: num(st.w, 4, 400, S.w), h: num(st.h, 4, 400, S.h), lock: st.lock !== false,
      mode: st.mode === 'avg' ? 'avg' : 'dominant', dither: num(st.dither, 0, 100, 0), maxColors: num(st.maxColors, 0, 99, 0),
      removeBg: !!st.removeBg, despeckle: !!st.despeckle,
      bright: num(st.bright, -100, 100, 0), contrast: num(st.contrast, -100, 100, 0), sat: num(st.sat, -100, 100, 0),
      boardN: { ...S.boardN }, custom: { ...S.custom }, center: st.center !== false,
      cut: H.cut.sanitize(st.cut), outline: num(st.outline, 0, 2, 0), outlineCode: PAL.byCode.has(+st.outlineCode) ? +st.outlineCode : 18,
    };
    for (const t of Object.keys(PAL.TYPES)) {
      if (st.boardN && st.boardN[t] != null) o.boardN[t] = num(st.boardN[t], 4, 120, S.boardN[t]);
      if (st.custom && t in st.custom) o.custom[t] = !!st.custom[t];
    }
    if (Array.isArray(st.enabled)) o.enabled = st.enabled.map(Number).filter((c) => PAL.byCode.has(c));
    return o;
  }
  function applySettings(st) {
    const o = sanitize(st);
    if (!o) return;
    const { enabled: en, ...rest } = o;
    Object.assign(S, rest);
    if (en) enabled = new Set(en);
    syncInputs(); renderPalette();
  }

  function statsOf() {
    return { w: P.w, h: P.h, boards: L.count, beads: P.codes.reduce((a, c) => a + (c ? 1 : 0), 0), colors: counts.size, type: S.type };
  }
  function thumbURL() {
    if (!P) return null;
    const k = Math.max(2, Math.min(8, Math.floor(240 / Math.max(P.w, P.h))));
    const c = document.createElement('canvas');
    c.width = P.w * k; c.height = P.h * k;
    const g = c.getContext('2d');
    for (let y = 0; y < P.h; y++) {
      for (let x = 0; x < P.w; x++) {
        const code = P.codes[y * P.w + x];
        if (!code) continue;
        g.fillStyle = PAL.byCode.get(code).hex;
        if (k >= 4) { g.beginPath(); g.arc(x * k + k / 2, y * k + k / 2, k * 0.47, 0, Math.PI * 2); g.fill(); }
        else g.fillRect(x * k, y * k, k, k);
      }
    }
    return c.toDataURL('image/png');
  }

  function lanStatus(text) { $('lanState').textContent = text || ''; }
  const hashId = () => { const m = location.hash.match(/^#p-([A-Za-z0-9_-]{6,32})$/); return m && m[1]; };
  function setHash(id) {
    const h = id ? '#p-' + id : ' ';
    if (location.hash !== h.trim()) history.replaceState(null, '', id ? h : location.pathname + location.search);
  }

  function lanQueueSave() {
    if (!lan.on || !lan.proj || !P) return;
    const js = JSON.stringify(snapshot());
    if (js === lan.lastSaved && !lan.needThumb) return;
    lan.lastEdit = Date.now();
    clearTimeout(lan.saveTimer);
    lan.saveTimer = setTimeout(lanSave, 800);
  }
  async function lanSave() {
    lan.saveTimer = 0;
    if (!lan.proj || !P) return;
    const settings = snapshot(), js = JSON.stringify(settings), id = lan.proj.id;
    lan.saving++;
    try {
      const meta = await api('PUT', `api/projects/${id}`, { settings, stats: statsOf(), thumb: thumbURL() });
      if (lan.proj && lan.proj.id === id) {
        lan.lastSaved = js; lan.needThumb = false; lan.proj.updated = meta.updated;
        lanStatus('Lagret på PC-en');
      }
    } catch (e) {
      lanStatus(e.status === 404 ? 'Bildet finnes ikke lenger på PC-en' : 'Kunne ikke lagre på PC-en');
    } finally { lan.saving--; }
  }

  function fileData(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result).split(',')[1]);
      fr.onerror = rej;
      fr.readAsDataURL(file);
    });
  }
  async function uploadData(file, img) {
    if (['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'].includes(file.type) && file.size <= 12e6) {
      return { mime: file.type, image: await fileData(file) };
    }
    // large or unusual formats: store a JPEG at most 2400 px on the long side
    const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return { mime: 'image/jpeg', image: c.toDataURL('image/jpeg', 0.9).split(',')[1] };
  }
  async function lanCreate(file, img) {
    clearTimeout(regenTimer);
    lan.proj = null;
    run(true);
    lanStatus('Lagrer på PC-en …');
    try {
      const up = await uploadData(file, img);
      const meta = await api('POST', 'api/projects', { name: src.name, ...up, settings: snapshot(), stats: statsOf(), thumb: thumbURL() });
      lan.proj = meta; lan.lastSaved = JSON.stringify(snapshot()); lan.needThumb = false;
      setHash(meta.id);
      lanStatus('Lagret på PC-en');
      toast(src.grid ? `Pikselkunst (${src.grid.w} × ${src.grid.h}, én perle per piksel), lagret på PC-en` : 'Bildet er lagret på PC-en');
    } catch (e) {
      lanStatus('Kunne ikke lagre bildet på PC-en');
      toast('Kunne ikke lagre bildet på PC-en');
    }
  }

  async function openProject(id) {
    let meta;
    try { meta = await api('GET', `api/projects/${encodeURIComponent(id)}`); } catch (e) { toast('Fant ikke det bildet på PC-en'); return false; }
    clearTimeout(lan.saveTimer); lan.saveTimer = 0;
    lan.proj = meta;
    applySettings(meta.settings);
    lan.lastSaved = JSON.stringify(snapshot());
    lan.needThumb = !meta.thumb;
    setHash(meta.id);
    lanStatus('Henter bildet …');
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => {
        if (!lan.proj || lan.proj.id !== meta.id) { res(false); return; }
        setSource(img, meta.name, false); run(true); lanStatus('Lagret på PC-en'); res(true);
      };
      img.onerror = () => { toast('Klarte ikke å hente bildet'); lanStatus(''); res(false); };
      img.src = `api/projects/${encodeURIComponent(meta.id)}/image`;
    });
  }

  // Pick up changes made on another device (PC, phone, tablet).
  async function lanPoll() {
    if (!lan.proj || document.hidden || lan.saving || lan.saveTimer) return;
    const id = lan.proj.id;
    try {
      const meta = await api('GET', `api/projects/${id}`);
      if (!lan.proj || lan.proj.id !== id || meta.updated === lan.proj.updated) return;
      if (lan.saving || lan.saveTimer || Date.now() - lan.lastEdit < 2500) return;
      lan.proj = { ...lan.proj, ...meta };
      if (meta.name !== src.name) { src.name = meta.name; $('srcName').textContent = meta.name; }
      const before = JSON.stringify(snapshot());
      applySettings(meta.settings);
      const after = JSON.stringify(snapshot());
      lan.lastSaved = after;
      if (after !== before) { run(false); toast('Oppdatert fra en annen enhet'); }
    } catch (e) {
      if (e.status === 404 && lan.proj && lan.proj.id === id) { lan.proj = null; lanStatus('Bildet er slettet fra PC-en'); }
    }
  }

  // ---- gallery ----
  function lanBase() {
    if (!/^(localhost|127\.|\[::1\]$)/.test(location.hostname)) return location.origin + '/';
    return (lan.info && lan.info.urls && lan.info.urls[0]) || null;
  }
  function renderLanBox() {
    const base = lanBase();
    const url = base ? base + (lan.proj ? '#p-' + lan.proj.id : '') : null;
    $('lanText').textContent = lan.proj ? 'Skann koden for å åpne dette mønsteret på mobil eller nettbrett. De må være på samme wifi som PC-en.'
      : 'Skann koden for å åpne verktøyet på mobil eller nettbrett. De må være på samme wifi som PC-en.';
    if (!url) { $('lanUrl').textContent = 'Fant ingen nettverksadresse for PC-en.'; $('qr').hidden = true; return; }
    $('lanUrl').textContent = url;
    $('qr').hidden = false;
    try { H.qr.draw($('qr'), url, 5); } catch (e) { $('qr').hidden = true; }
    const others = ((lan.info && lan.info.urls) || []).filter((u) => u !== base);
    $('lanMore').textContent = others.length ? 'Andre adresser til PC-en: ' + others.join('  ') : '';
  }
  function renderCards() {
    const list = lan.list || [];
    $('galCount').textContent = list.length ? `${list.length} ${list.length === 1 ? 'bilde' : 'bilder'} lagret` : '';
    $('cards').innerHTML = list.length ? list.map((p) => {
      const st = p.stats || {};
      const info = st.w ? `${st.w} × ${st.h} perler · ${st.boards} brett · ${nf(st.beads || 0)} perler` : '';
      const date = new Date(p.updated).toLocaleString('nb-NO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const cur = lan.proj && lan.proj.id === p.id;
      const id = esc(p.id);
      return `<article class="card${cur ? ' cur' : ''}" data-id="${id}">
        <button class="thumb" data-open aria-label="Åpne ${esc(p.name)}">${p.thumb ? `<img src="api/projects/${id}/thumb?v=${esc(p.updated)}" alt="" loading="lazy">` : ''}</button>
        <input class="pname" value="${esc(p.name)}" maxlength="120" aria-label="Navn på bildet">
        <p class="hint">${esc(info)}${info ? '<br>' : ''}Endret ${esc(date)}${cur ? ' · åpent nå' : ''}</p>
        <div class="cact"><button class="btn small" data-open>Åpne</button><button class="btn small ghost" data-del>Slett</button></div>
      </article>`;
    }).join('') : '<p class="lead">Ingen bilder lagret ennå. Last opp et bilde, så lagres det her og kan åpnes fra alle enhetene.</p>';
  }
  async function openGallery() {
    renderLanBox();
    if (!$('gallery').open) $('gallery').showModal();
    try { lan.list = await api('GET', 'api/projects'); renderCards(); } catch (e) {
      $('cards').innerHTML = '<p class="lead">Fikk ikke kontakt med PC-en. Kjører server.py fortsatt?</p>';
    }
  }
  $('projBtn').onclick = openGallery;
  $('galClose').onclick = () => $('gallery').close();
  $('galUpload').onclick = () => { $('gallery').close(); $('file').click(); };
  $('gallery').addEventListener('click', (e) => { if (e.target === $('gallery')) $('gallery').close(); });
  $('cards').addEventListener('click', async (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    const id = card.dataset.id;
    if (e.target.closest('[data-open]')) { $('gallery').close(); openProject(id); return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      if (!del.dataset.sure) {
        del.dataset.sure = '1'; del.textContent = 'Bekreft sletting'; del.classList.add('danger');
        setTimeout(() => { if (del.isConnected) { delete del.dataset.sure; del.textContent = 'Slett'; del.classList.remove('danger'); } }, 4000);
        return;
      }
      try {
        await api('DELETE', `api/projects/${encodeURIComponent(id)}`);
        lan.list = lan.list.filter((p) => p.id !== id);
        if (lan.proj && lan.proj.id === id) { lan.proj = null; setHash(null); lanStatus('Slettet fra PC-en'); }
        renderCards(); renderLanBox();
        toast('Slettet');
      } catch (err) { toast('Kunne ikke slette'); }
    }
  });
  $('cards').addEventListener('change', async (e) => {
    if (!e.target.matches('.pname')) return;
    const id = e.target.closest('.card').dataset.id;
    try {
      const meta = await api('PUT', `api/projects/${encodeURIComponent(id)}`, { name: e.target.value });
      e.target.value = meta.name;
      const p = lan.list.find((x) => x.id === id);
      if (p) { p.name = meta.name; p.updated = meta.updated; }
      if (lan.proj && lan.proj.id === id) { lan.proj.updated = meta.updated; src.name = meta.name; $('srcName').textContent = meta.name; }
    } catch (err) { toast('Kunne ikke endre navnet'); }
  });

  // ---------------- start ----------------
  async function start() {
    view.setOptions(S.view);
    syncInputs();
    renderPalette();
    showTab(S.tab || 'img');
    const info = await lanProbe();
    if (info) {
      lan.on = true; lan.info = info;
      document.body.classList.add('lan');
      setInterval(lanPoll, 4000);
      window.addEventListener('hashchange', () => { const id = hashId(); if (id && (!lan.proj || lan.proj.id !== id)) openProject(id); });
      let list = [];
      try { list = await api('GET', 'api/projects'); } catch (e) { list = []; }
      const id = hashId();
      if (id && await openProject(id)) return;
      if (list.length && await openProject(list[0].id)) return;
      S.cut = null; setSource(H.sampleImage(), 'Eksempelbilde', true);
      run(true);
      lanStatus('Last opp et bilde, så lagres det på PC-en og kan åpnes på mobil og nettbrett.');
      return;
    }
    if (saved && saved.img) {
      const img = new Image();
      img.onload = () => { setSource(img, saved.name || 'Bilde', false); run(true); };
      img.onerror = () => { S.cut = null; setSource(H.sampleImage(), 'Eksempelbilde', true); run(true); };
      img.src = saved.img;
    } else {
      setSource(H.sampleImage(), 'Eksempelbilde', true);
      run(true);
    }
  }
  start();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => view.render());
})(globalThis.Hama = globalThis.Hama || {});
