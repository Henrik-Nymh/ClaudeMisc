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
    enabled: PAL.ALL.filter((c) => PAL.GROUPS.find((g) => g.id === c.group).on).map((c) => c.code),
  };
  let S = structuredClone(defaults);
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
  if (saved && saved.s) S = { ...S, ...saved.s, view: { ...S.view, ...(saved.s.view || {}) } };
  let enabled = new Set(S.enabled);

  const src = { el: null, name: 'Eksempelbilde', aspect: 1, sample: true, url: '' };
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
    src.aspect = (el.naturalHeight || el.height) / (el.naturalWidth || el.width);
    src.cache = null;
    $('srcName').textContent = name;
    $('srcHint').textContent = sample
      ? 'Last opp ditt eget, slipp et bilde på mønsteret eller lim inn (Ctrl+V).'
      : `${el.naturalWidth || el.width} × ${el.naturalHeight || el.height} piksler`;
    $('srcImg').src = el.src || el.toDataURL();
    if (S.lock) S.h = Math.max(4, Math.round(S.w * src.aspect));
    syncInputs();
  }

  function loadFile(file) {
    if (!file || !/^image\//.test(file.type)) { toast('Det ser ikke ut som et bilde'); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setSource(img, file.name || 'Bilde', false);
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
    const el = src.el;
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
    const entries = activeEntries();
    const prev = P;
    P = H.pattern.convert(sourcePixels(), {
      w: S.w, h: S.h, mode: S.mode, dither: S.dither / 100, entries, maxColors: S.maxColors,
      removeBg: S.removeBg, despeckle: S.despeckle, brightness: S.bright, contrast: S.contrast, saturation: S.sat,
    });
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
    $('center').checked = S.center;
    const n = boardN();
    $('quick').innerHTML = [1, 2, 3, 4].map((k) => `<button class="btn small" data-w="${k * n}" title="${k * n} perler bredt">${k} brett bredt</button>`).join('');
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
    S.w = Math.max(4, Math.min(400, Math.round(w) || 4));
    if (S.lock) S.h = Math.max(4, Math.min(400, Math.round(S.w * src.aspect)));
    syncInputs(); regenerate(true);
  }
  $('wIn').addEventListener('change', (e) => setW(+e.target.value));
  $('wRange').addEventListener('input', (e) => setW(+e.target.value));
  $('hIn').addEventListener('change', (e) => {
    S.h = Math.max(4, Math.min(400, Math.round(+e.target.value) || 4));
    if (S.lock) S.w = Math.max(4, Math.min(400, Math.round(S.h / src.aspect)));
    syncInputs(); regenerate(true);
  });
  $('lock').onclick = () => { S.lock = !S.lock; if (S.lock) S.h = Math.max(4, Math.round(S.w * src.aspect)); syncInputs(); regenerate(true); };
  $('quick').addEventListener('click', (e) => { const b = e.target.closest('[data-w]'); if (b) setW(+b.dataset.w); });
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
  H.debug = { get P() { return P; }, get L() { return L; }, view, chk };

  // ---------------- start ----------------
  view.setOptions(S.view);
  syncInputs();
  renderPalette();
  showTab(S.tab || 'img');
  if (saved && saved.img) {
    const img = new Image();
    img.onload = () => { setSource(img, saved.name || 'Bilde', false); run(true); };
    img.onerror = () => { setSource(H.sampleImage(), 'Eksempelbilde', true); run(true); };
    img.src = saved.img;
  } else {
    setSource(H.sampleImage(), 'Eksempelbilde', true);
    run(true);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => view.render());
})(globalThis.Hama = globalThis.Hama || {});
