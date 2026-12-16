/* Ma Cave — gestion visuelle d'une cave à vin.
 * Application web sans dépendance : les données sont stockées dans le navigateur
 * (localStorage) et peuvent être exportées / importées en JSON depuis les Réglages.
 */
(function () {
  'use strict';

  const STORE_KEY = 'ma-cave/v1';
  const PREF_KEY = 'ma-cave/prefs';

  const COLORS = [
    { id: 'rouge', label: 'Rouge' },
    { id: 'blanc', label: 'Blanc' },
    { id: 'rose', label: 'Rosé' },
    { id: 'effervescent', label: 'Effervescent' },
    { id: 'liquoreux', label: 'Moelleux' },
    { id: 'autre', label: 'Autre (cidre, bière…)' },
  ];
  const FORMATS = [
    { id: 'demi', label: 'Demi 37,5 cl', badge: '½' },
    { id: 'bouteille', label: 'Bouteille 75 cl', badge: '' },
    { id: 'magnum', label: 'Magnum 1,5 l', badge: 'M' },
    { id: 'autre', label: 'Autre', badge: '' },
  ];
  const REASONS = [
    { id: 'bue', label: '🍷 Bue' },
    { id: 'offerte', label: '🎁 Offerte' },
    { id: 'cassee', label: '💥 Cassée / bouchonnée' },
    { id: 'autre', label: 'Autre' },
  ];
  const KINDS = { grille: 'Grille', casier: 'Casier' };

  // ---------------------------------------------------------------- state
  let state = load();
  let prefs = loadPrefs();
  let moving = null;       // id de la bouteille en cours de déplacement
  let highlight = null;    // id de bouteille à mettre en évidence
  let stockFilter = { q: '', color: null, sort: 'name', verify: false };
  let historyFilter = { q: '', reason: null };
  let spot = null;         // repérage dans la grille : { q } (texte) ou { ids:Set, label }
  const BACKUP_DAYS = 30;  // rappel d'export au-delà de ce délai

  function emptyState() { return { version: 1, cellars: [], bottles: [], history: [] }; }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && Array.isArray(s.cellars)) return Object.assign(emptyState(), s);
      }
    } catch (e) { console.warn('Lecture impossible', e); }
    return emptyState();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { console.error(e); toast("Enregistrement impossible : mémoire du navigateur pleine. Exportez une sauvegarde."); }
  }
  function loadPrefs() {
    try { return Object.assign({ show: 'year', lastExport: null }, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); }
    catch (e) { return { show: 'year', lastExport: null }; }
  }

  // Annuler une suppression : on garde une copie de l'état complet juste avant.
  function undoable(msg, fn) {
    const snap = JSON.stringify(state);
    fn();
    save(); render();
    toast(msg, () => { state = Object.assign(emptyState(), JSON.parse(snap)); save(); render(); toast('Suppression annulée'); });
  }

  // ---------------------------------------------------------------- photos (IndexedDB)
  // Les photos d'étiquette sont trop lourdes pour localStorage : elles vont dans IndexedDB,
  // la bouteille ne garde que l'identifiant de sa photo (champ `photo`).
  const photoDB = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('IndexedDB indisponible'));
      const rq = indexedDB.open('ma-cave-photos', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('photos');
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    }));
    const tx = (mode, fn) => open().then((db) => new Promise((res, rej) => {
      const t = db.transaction('photos', mode); const st = t.objectStore('photos');
      const out = fn(st);
      t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
      t.onerror = () => rej(t.error);
    }));
    return {
      get: (k) => tx('readonly', (s) => s.get(k)),
      put: (k, v) => tx('readwrite', (s) => { s.put(v, k); }),
      del: (k) => tx('readwrite', (s) => { s.delete(k); }),
      keys: () => tx('readonly', (s) => s.getAllKeys()),
      clear: () => tx('readwrite', (s) => { s.clear(); }),
    };
  })();
  const photoUrls = new Map();
  function photoURL(k) {
    if (photoUrls.has(k)) return Promise.resolve(photoUrls.get(k));
    return photoDB.get(k).then((blob) => { if (!blob) return null; const u = URL.createObjectURL(blob); photoUrls.set(k, u); return u; });
  }
  function resizePhoto(file) {
    return new Promise((res, rej) => {
      const img = new Image(); const src = URL.createObjectURL(file);
      img.onload = () => {
        const max = 900, k = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(src);
        cv.toBlob((b) => (b ? res(b) : rej(new Error('photo'))), 'image/jpeg', 0.75);
      };
      img.onerror = () => { URL.revokeObjectURL(src); rej(new Error('photo')); };
      img.src = src;
    });
  }
  // Efface les photos qui ne sont plus utilisées par aucune bouteille (cave ou historique).
  function cleanPhotos() {
    const used = new Set(state.bottles.concat(state.history).map((b) => b.photo).filter(Boolean));
    photoDB.keys().then((keys) => keys.filter((k) => !used.has(k)).forEach((k) => photoDB.del(k))).catch(() => {});
  }
  const blobToDataURL = (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
  const dataURLToBlob = (u) => fetch(u).then((r) => r.blob());

  function daysSince(iso) { return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : Infinity; }
  const euro = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: n % 1 ? 2 : 0 });
  const toVerify = (b) => /v[ée]rifier/i.test(b.notes || '');
  function valueOf(bottles) {
    let sum = 0, priced = 0;
    bottles.forEach((b) => { if (b.price > 0) { sum += b.price; priced++; } });
    return { sum, priced };
  }
  function matches(b, needle) {
    if (!needle) return true;
    const f = unitById(b.unitId);
    return [b.name, b.domaine, b.cepage, b.vintage, b.pairing, b.notes, b.boughtAt, colorLabel(b.color), f && f.unit.name]
      .filter(Boolean).join(' ').toLowerCase().includes(needle);
  }
  function carnetAlreadyLoaded() {
    return !!state.carnetLoaded || state.cellars.some((c) => c.fromCarnet || c.units.some((u) => u.name === 'Grille haut gauche'));
  }
  function savePrefs() { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); }

  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const stars = (n) => (n ? '★'.repeat(n) : '');
  const colorLabel = (id) => (COLORS.find((c) => c.id === id) || {}).label || '';
  const formatOf = (id) => FORMATS.find((f) => f.id === id) || FORMATS[1];
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

  // ---------------------------------------------------------------- lookups
  const cellarById = (id) => state.cellars.find((c) => c.id === id);
  function unitById(id) {
    for (const c of state.cellars) {
      const u = c.units.find((x) => x.id === id);
      if (u) return { unit: u, cellar: c };
    }
    return null;
  }
  const bottlesIn = (unitId) => state.bottles.filter((b) => b.unitId === unitId);
  const bottleAt = (unitId, r, c) => state.bottles.find((b) => b.unitId === unitId && b.r === r && b.c === c);
  const cellarBottles = (cellar) => {
    const ids = new Set(cellar.units.map((u) => u.id));
    return state.bottles.filter((b) => ids.has(b.unitId));
  };
  function freeSlots(unit, from) {
    const out = [];
    const start = from ? from.r * unit.cols + from.c : 0;
    for (let i = 0; i < unit.rows * unit.cols; i++) {
      const k = (start + i) % (unit.rows * unit.cols);
      const r = Math.floor(k / unit.cols), c = k % unit.cols;
      if (!bottleAt(unit.id, r, c)) out.push({ r, c });
    }
    return out;
  }
  function whereText(b) {
    const f = unitById(b.unitId);
    if (!f) return '';
    return `${f.cellar.name} · ${f.unit.name} · rang ${b.r + 1}, place ${b.c + 1}`;
  }
  function wineTitle(b) { return b.name || b.domaine || b.cepage || 'Sans nom'; }
  function wineSub(b) {
    return [b.domaine && b.domaine !== b.name ? b.domaine : '', b.cepage].filter(Boolean).join(' · ');
  }

  // ---------------------------------------------------------------- routing
  function route() {
    const h = location.hash.replace(/^#\/?/, '').split('/');
    return { tab: h[0] || 'caves', id: h[1] || null };
  }
  function go(hash) { if (location.hash !== hash) location.hash = hash; else render(); }
  window.addEventListener('hashchange', () => { closeSheet(); if (!highlight) window.scrollTo(0, 0); render(); });

  $$('.tabbar button').forEach((b) => b.addEventListener('click', () => go('#/' + b.dataset.tab)));
  $('#back-btn').addEventListener('click', () => go('#/caves'));
  $('#move-cancel').addEventListener('click', () => { moving = null; render(); });

  function setTop(title, { back = false, action = null } = {}) {
    $('#title').textContent = title;
    $('#back-btn').hidden = !back;
    const a = $('#action-btn');
    if (action) { a.hidden = false; a.textContent = action.label; a.setAttribute('aria-label', action.aria || action.label); a.onclick = action.onClick; }
    else { a.hidden = true; a.onclick = null; }
  }

  function render() {
    const r = route();
    $$('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === (r.tab === 'cave' ? 'caves' : r.tab)));
    const banner = $('#move-banner');
    banner.hidden = !moving;
    if (moving) {
      const b = state.bottles.find((x) => x.id === moving);
      $('#move-text').textContent = `Déplacer « ${b ? wineTitle(b) : ''} » : touchez la place de destination`;
    }
    const view = $('#view');
    if (r.tab !== 'cave') spot = null;
    if (r.tab === 'cave' && cellarById(r.id)) renderCellar(view, cellarById(r.id));
    else if (r.tab === 'stock') renderStock(view);
    else if (r.tab === 'history') renderHistory(view);
    else if (r.tab === 'settings') renderSettings(view);
    else renderCaves(view);
  }

  // ---------------------------------------------------------------- caves list
  function colorStats(bottles) {
    const counts = {};
    bottles.forEach((b) => { counts[b.color || 'autre'] = (counts[b.color || 'autre'] || 0) + 1; });
    return COLORS.filter((c) => counts[c.id]).map((c) =>
      `<span class="pill"><i class="dot" style="background:var(--${c.id})"></i>${counts[c.id]} ${esc(c.label.split(' ')[0].toLowerCase())}</span>`).join('');
  }

  function renderCaves(view) {
    setTop('Mes caves', { action: { label: '＋', aria: 'Nouvelle cave', onClick: () => cellarForm(null) } });
    if (!state.cellars.length) {
      view.innerHTML = `
        <div class="card empty">
          <p style="font-size:40px;margin:0">🍾</p>
          <p><b>Aucune cave pour l'instant.</b></p>
          <p>Créez votre cave, puis ajoutez-y des grilles et des casiers.</p>
          <div class="btn-row" style="flex-direction:column">
            <button class="btn" id="new-cellar">Créer une cave</button>
            ${window.CARNET && !carnetAlreadyLoaded() ? '<button class="btn secondary" id="load-carnet">Charger ma cave depuis le carnet</button>' : ''}
          </div>
        </div>`;
      $('#new-cellar').onclick = () => cellarForm(null);
      const lc = $('#load-carnet'); if (lc) lc.onclick = loadCarnet;
      return;
    }
    const total = state.bottles.length;
    const val = valueOf(state.bottles);
    const since = daysSince(prefs.lastExport);
    const remind = total > 0 && since >= BACKUP_DAYS;
    view.innerHTML = `
      ${remind ? `<div class="card backup-reminder">
        <div class="grow"><b>💾 ${prefs.lastExport ? `Dernière sauvegarde il y a ${since} jours` : 'Aucune sauvegarde pour l\'instant'}</b>
        <div class="sub">Les données ne sont que sur ce téléphone. Exportez une copie de temps en temps.</div></div>
        <button class="btn small" id="quick-export">Exporter</button></div>` : ''}
      <div class="section-title">${total} bouteille${total > 1 ? 's' : ''} au total${val.priced ? ` · valeur ${euro(val.sum)}${val.priced < total ? ` (${val.priced} avec prix)` : ''}` : ''}</div>
      ${state.cellars.map((c) => {
        const bs = cellarBottles(c);
        const cap = c.units.reduce((s, u) => s + u.rows * u.cols, 0);
        return `<button class="card card-link" data-id="${c.id}">
          <div class="grow">
            <h2>${esc(c.name)}</h2>
            <div class="sub">${bs.length} bouteille${bs.length > 1 ? 's' : ''} · ${c.units.length} rangement${c.units.length > 1 ? 's' : ''} · ${cap - bs.length} place${cap - bs.length > 1 ? 's' : ''} libre${cap - bs.length > 1 ? 's' : ''}</div>
            <div class="stats">${colorStats(bs)}</div>
          </div><span class="chev">›</span></button>`;
      }).join('')}`;
    $$('.card-link', view).forEach((el) => el.addEventListener('click', () => go('#/cave/' + el.dataset.id)));
    const qe = $('#quick-export', view); if (qe) qe.onclick = exportBackup;
  }

  // ---------------------------------------------------------------- one cellar
  function cellSize(cols) {
    const w = Math.min(window.innerWidth, 760) - 24 - 44;
    return Math.max(44, Math.min(66, Math.floor(w / cols)));
  }

  function bottleHTML(b, extraClass = '') {
    const f = formatOf(b.format);
    const yr = prefs.show === 'name' ? esc(wineTitle(b).slice(0, 7)) : (b.vintage ? esc(b.vintage) : '?');
    return `<span class="bottle c-${esc(b.color || 'autre')} ${b.format === 'demi' ? 'half' : ''} ${b.format === 'magnum' ? 'magnum' : ''} ${extraClass}">
      <span class="yr">${yr}</span>${b.rating ? `<span class="st">${stars(b.rating)}</span>` : ''}
      ${f.badge ? `<span class="fmt">${f.badge}</span>` : ''}</span>`;
  }

  function renderCellar(view, cellar) {
    setTop(cellar.name, { back: true, action: { label: '✎', aria: 'Modifier la cave', onClick: () => cellarForm(cellar) } });
    const bs = cellarBottles(cellar);
    view.innerHTML = `
      <div class="stats" style="margin:0 4px 10px">${colorStats(bs) || '<span class="sub">Cave vide</span>'}</div>
      <div class="legend">
        <span>Afficher :</span>
        <button class="chip ${prefs.show === 'year' ? 'on' : ''}" data-show="year">Millésime</button>
        <button class="chip ${prefs.show === 'name' ? 'on' : ''}" data-show="name">Nom</button>
      </div>
      <div class="spot-bar">
        <input class="search" id="spot-q" type="search" placeholder="🔦 Repérer dans la cave (nom, millésime…)"
          value="${spot && spot.q ? esc(spot.q) : ''}" />
        ${bs.some(toVerify) ? `<button class="chip ${spot && spot.verify ? 'on' : ''}" id="spot-verify">À vérifier</button>` : ''}
      </div>
      ${spot && spot.ids ? `<div class="spot-info">Repérées : ${esc(spot.label)} <button class="btn small ghost" id="spot-clear">Effacer</button></div>` : ''}
      <div class="${moving ? 'moving' : ''}" id="units">
        ${cellar.units.map((u) => unitHTML(u)).join('') || '<div class="card empty">Ajoutez une grille ou un casier pour commencer à ranger vos bouteilles.</div>'}
      </div>
      <div class="add-row">
        <button class="btn secondary" id="add-grille">＋ Grille</button>
        <button class="btn secondary" id="add-casier">＋ Casier</button>
      </div>`;
    $$('[data-show]', view).forEach((b) => b.addEventListener('click', () => { prefs.show = b.dataset.show; savePrefs(); render(); }));
    $('#add-grille').onclick = () => unitForm(cellar, null, 'grille');
    $('#add-casier').onclick = () => unitForm(cellar, null, 'casier');
    $$('[data-edit-unit]', view).forEach((b) => b.addEventListener('click', () => unitForm(cellar, cellar.units.find((u) => u.id === b.dataset.editUnit))));
    $$('.slot', view).forEach((s) => s.addEventListener('click', () => onSlot(s.dataset.unit, +s.dataset.r, +s.dataset.c)));
    const sq = $('#spot-q', view);
    sq.addEventListener('input', () => { spot = sq.value.trim() ? { q: sq.value } : null; applySpot(view); });
    const sv = $('#spot-verify', view);
    if (sv) sv.onclick = () => { spot = spot && spot.verify ? null : { verify: true }; render(); };
    const sc = $('#spot-clear', view);
    if (sc) sc.onclick = () => { spot = null; render(); };
    const first = applySpot(view);
    if (first && !highlight && spot && (spot.ids || spot.verify)) first.scrollIntoView({ block: 'center' });
    if (highlight) {
      const el = view.querySelector(`[data-bottle="${highlight}"]`);
      if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('selected'); }
      highlight = null;
    }
  }

  // Met en évidence les bouteilles repérées et estompe les autres. Renvoie la première trouvée.
  function applySpot(view) {
    const needle = spot && spot.q ? spot.q.trim().toLowerCase() : '';
    const active = !!(needle || (spot && (spot.ids || spot.verify)));
    let first = null, n = 0;
    $$('.slot', view).forEach((s) => {
      const id = s.dataset.bottle;
      const b = id && state.bottles.find((x) => x.id === id);
      let hit = false;
      if (active && b) hit = spot.ids ? spot.ids.has(b.id) : spot.verify ? toVerify(b) : matches(b, needle);
      s.classList.toggle('spot-hit', hit);
      s.classList.toggle('spot-dim', active && !hit);
      if (hit) { n++; if (!first) first = s; }
    });
    $('#units', view).classList.toggle('spotting', active);
    const sq = $('#spot-q', view);
    if (sq) sq.classList.toggle('no-hit', active && !n);
    return first;
  }

  function unitHTML(u) {
    const cell = cellSize(u.cols);
    const n = bottlesIn(u.id).length;
    let cells = '';
    for (let r = 0; r < u.rows; r++) {
      for (let c = 0; c < u.cols; c++) {
        const b = bottleAt(u.id, r, c);
        const sel = b && b.id === moving ? 'selected' : '';
        cells += `<button class="slot ${sel}" data-unit="${u.id}" data-r="${r}" data-c="${c}" ${b ? `data-bottle="${b.id}"` : ''}
          aria-label="${b ? esc(wineTitle(b) + ' ' + (b.vintage || '')) : 'Place libre'}">
          ${b ? bottleHTML(b) : '<span class="hole">＋</span>'}</button>`;
      }
    }
    return `<div class="card unit ${u.kind}">
      <div class="unit-head">
        <div style="flex:1;min-width:0"><div class="kind">${KINDS[u.kind] || ''}</div><h3>${esc(u.name)}</h3></div>
        <span class="count">${n}/${u.rows * u.cols}</span>
        <button class="icon-btn" data-edit-unit="${u.id}" aria-label="Modifier ${esc(u.name)}">✎</button>
      </div>
      <div class="grid-scroll"><div class="grid-wrap" style="--cell:${cell}px">
        <div class="grid" style="--cols:${u.cols};--cell:${cell}px">${cells}</div>
      </div></div>
    </div>`;
  }

  function onSlot(unitId, r, c) {
    const b = bottleAt(unitId, r, c);
    if (moving) {
      const m = state.bottles.find((x) => x.id === moving);
      moving = null;
      if (!m) return render();
      if (b && b.id === m.id) return render();
      if (b) { b.unitId = m.unitId; b.r = m.r; b.c = m.c; }
      m.unitId = unitId; m.r = r; m.c = c;
      save(); render();
      toast(b ? 'Bouteilles échangées' : 'Bouteille déplacée');
      return;
    }
    if (b) bottleDetail(b);
    else bottleForm(null, { unitId, r, c });
  }

  // ---------------------------------------------------------------- sheets
  function openSheet(html) {
    const sh = $('#sheet');
    sh.innerHTML = `<div class="grab"></div>${html}`;
    sh.hidden = false; $('#sheet-backdrop').hidden = false;
    sh.scrollTop = 0;
    return sh;
  }
  function closeSheet() { $('#sheet').hidden = true; $('#sheet-backdrop').hidden = true; $('#sheet').innerHTML = ''; }
  $('#sheet-backdrop').addEventListener('click', closeSheet);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

  function confirmSheet(message, okLabel, onOk) {
    const sh = openSheet(`<h2>${esc(message)}</h2><div class="btn-row" style="margin-top:16px">
      <button class="btn secondary" data-no>Annuler</button><button class="btn danger" data-ok>${esc(okLabel)}</button></div>`);
    $('[data-no]', sh).onclick = closeSheet;
    $('[data-ok]', sh).onclick = () => { closeSheet(); onOk(); };
  }

  let toastTimer = null;
  function toast(msg, undo) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Annuler</button>' : ''}`;
    t.hidden = false;
    if (undo) $('button', t).onclick = () => { t.hidden = true; undo(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 6000 : 2200);
  }

  // ---------------------------------------------------------------- bottle detail
  function bottleDetail(b) {
    const f = formatOf(b.format);
    const rows = [
      ['Millésime', b.vintage || 'Inconnu'],
      ['Couleur', colorLabel(b.color)],
      ['Domaine', b.domaine],
      ['Cépage', b.cepage],
      ['Format', f.label],
      ['Note', b.rating ? `<span class="stars">${stars(b.rating)}</span>` : ''],
      ['Accords', b.pairing],
      ['Notes', b.notes],
      ['Prix', b.price > 0 ? euro(b.price) : ''],
      ['Acheté chez', b.boughtAt],
      ['Ajoutée le', b.addedAt ? fmtDate(b.addedAt) : ''],
    ].filter((x) => x[1]);
    const sh = openSheet(`
      <h2>${esc(wineTitle(b))}${b.vintage ? ' ' + esc(b.vintage) : ''}</h2>
      <div class="where">📍 ${esc(whereText(b))}</div>
      ${b.photo ? '<img class="label-photo" alt="Étiquette" hidden />' : ''}
      <dl class="detail-grid">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${k === 'Note' ? v : esc(v)}</dd>`).join('')}</dl>
      <button class="btn block" data-act="remove">🍷 Retirer de la cave</button>
      <div class="btn-row">
        <button class="btn secondary" data-act="move">↔ Déplacer</button>
        <button class="btn secondary" data-act="dup">⧉ Dupliquer</button>
        <button class="btn secondary" data-act="edit">✎ Modifier</button>
      </div>
      ${route().tab !== 'cave' ? '<div class="btn-row"><button class="btn ghost" data-act="show">Voir dans la cave</button></div>' : ''}
    `);
    showPhoto(sh, b.photo);
    $('[data-act=remove]', sh).onclick = () => removeSheet(b);
    $('[data-act=edit]', sh).onclick = () => bottleForm(b);
    $('[data-act=move]', sh).onclick = () => {
      moving = b.id; closeSheet();
      const f2 = unitById(b.unitId);
      if (f2 && route().id !== f2.cellar.id) go('#/cave/' + f2.cellar.id); else render();
    };
    $('[data-act=dup]', sh).onclick = () => {
      const u = unitById(b.unitId).unit;
      const free = freeSlots(u, { r: b.r, c: b.c });
      if (!free.length) return toast('Plus de place libre dans ce rangement');
      const copy = Object.assign({}, b, { id: uid(), r: free[0].r, c: free[0].c, addedAt: new Date().toISOString() });
      state.bottles.push(copy); save(); closeSheet(); render();
      toast('Bouteille dupliquée');
    };
    const show = $('[data-act=show]', sh);
    if (show) show.onclick = () => { highlight = b.id; go('#/cave/' + unitById(b.unitId).cellar.id); };
  }

  function showPhoto(root, key) {
    const img = $('.label-photo', root);
    if (!img || !key) return;
    photoURL(key).then((u) => { if (u) { img.src = u; img.hidden = false; img.onclick = () => img.classList.toggle('big'); } }).catch(() => {});
  }

  function removeSheet(b) {
    let reason = 'bue';
    const sh = openSheet(`
      <h2>Retirer « ${esc(wineTitle(b))}${b.vintage ? ' ' + esc(b.vintage) : ''} »</h2>
      <div class="where">La bouteille part dans l'historique, vous pourrez la remettre en cave si besoin.</div>
      <div class="field"><span>Pourquoi ?</span><div class="seg" id="reasons">
        ${REASONS.map((r) => `<button data-r="${r.id}" class="${r.id === reason ? 'on' : ''}">${r.label}</button>`).join('')}
      </div></div>
      <label class="field"><span>Commentaire de dégustation (facultatif)</span><textarea id="rm-note" placeholder="Avec qui, avec quoi, impressions…"></textarea></label>
      <div class="btn-row"><button class="btn secondary" data-no>Annuler</button><button class="btn" data-ok>Retirer</button></div>`);
    $$('#reasons button', sh).forEach((btn) => btn.addEventListener('click', () => {
      reason = btn.dataset.r; $$('#reasons button', sh).forEach((x) => x.classList.toggle('on', x === btn));
    }));
    $('[data-no]', sh).onclick = closeSheet;
    $('[data-ok]', sh).onclick = () => {
      const f = unitById(b.unitId);
      const entry = Object.assign({}, b, {
        removedAt: new Date().toISOString(), reason, removeNote: $('#rm-note', sh).value.trim(),
        fromCellar: f ? f.cellar.name : '', fromUnit: f ? f.unit.name : '', fromCellarId: f ? f.cellar.id : null,
      });
      state.bottles = state.bottles.filter((x) => x.id !== b.id);
      state.history.unshift(entry);
      save(); closeSheet(); render();
      toast('Bouteille retirée', () => {
        state.history = state.history.filter((x) => x !== entry);
        if (!bottleAt(b.unitId, b.r, b.c)) state.bottles.push(b);
        save(); render();
      });
    };
  }

  // ---------------------------------------------------------------- bottle form
  function bottleForm(b, slot) {
    const isNew = !b;
    const d = b ? Object.assign({}, b) : { color: 'rouge', format: 'bouteille', rating: 0, vintage: '' };
    let qty = 1;
    const unitInfo = unitById(isNew ? slot.unitId : b.unitId);
    const free = isNew ? freeSlots(unitInfo.unit, slot).length : 0;
    // suggestions : noms déjà utilisés
    const names = Array.from(new Set(state.bottles.concat(state.history).map((x) => x.name).filter(Boolean))).sort();
    const sh = openSheet(`
      <h2>${isNew ? 'Nouvelle bouteille' : 'Modifier la bouteille'}</h2>
      <div class="where">📍 ${esc(unitInfo.cellar.name)} · ${esc(unitInfo.unit.name)} · rang ${(isNew ? slot.r : b.r) + 1}, place ${(isNew ? slot.c : b.c) + 1}</div>
      <label class="field"><span>Appellation / nom du vin</span>
        <input id="f-name" list="names-list" value="${esc(d.name)}" placeholder="ex. Pic Saint-Loup, Madiran…" autocomplete="off" />
        <datalist id="names-list">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
      <div class="two">
        <label class="field"><span>Millésime</span><input id="f-vintage" inputmode="numeric" maxlength="4" value="${esc(d.vintage)}" placeholder="? si inconnu" /></label>
        <label class="field"><span>Format</span><select id="f-format">${FORMATS.map((f) => `<option value="${f.id}" ${f.id === d.format ? 'selected' : ''}>${f.label}</option>`).join('')}</select></label>
      </div>
      <div class="field"><span>Couleur / type</span><div class="seg" id="f-color">
        ${COLORS.map((c) => `<button type="button" data-c="${c.id}" class="${c.id === d.color ? 'on' : ''}"><i class="dot" style="background:var(--${c.id})"></i>${c.label}</button>`).join('')}
      </div></div>
      <div class="field"><span>Note</span><div class="rating" id="f-rating">
        ${[1, 2, 3].map((n) => `<button type="button" data-n="${n}" class="${n <= d.rating ? 'on' : ''}" aria-label="${n} étoile(s)">★</button>`).join('')}
      </div></div>
      <div class="two">
        <label class="field"><span>Domaine / château</span><input id="f-domaine" value="${esc(d.domaine)}" /></label>
        <label class="field"><span>Cépage</span><input id="f-cepage" value="${esc(d.cepage)}" /></label>
      </div>
      <label class="field"><span>Accords mets</span><input id="f-pairing" value="${esc(d.pairing)}" placeholder="ex. Grillades, poisson…" /></label>
      <label class="field"><span>Notes</span><textarea id="f-notes" placeholder="ex. à boire, à garder jusqu'en 2030…">${esc(d.notes)}</textarea></label>
      ${toVerify(d) ? `<label class="check"><input type="checkbox" id="f-verified" /> C'est vérifié : retirer la mention « à vérifier »</label>` : ''}
      <div class="two">
        <label class="field"><span>Prix (€ / bouteille)</span><input id="f-price" inputmode="decimal" value="${d.price > 0 ? esc(String(d.price).replace('.', ',')) : ''}" placeholder="ex. 12,50" /></label>
        <label class="field"><span>Acheté chez</span><input id="f-bought" value="${esc(d.boughtAt)}" placeholder="ex. caviste, salon…" /></label>
      </div>
      <div class="field"><span>Photo de l'étiquette</span>
        <div class="photo-row">
          <img class="label-photo small" alt="" hidden />
          <label class="btn secondary small">📷 <span id="f-photo-lbl">${d.photo ? 'Changer' : 'Prendre / choisir'}</span>
            <input type="file" id="f-photo" accept="image/*" capture="environment" hidden /></label>
          <button type="button" class="btn ghost small" id="f-photo-del" ${d.photo ? '' : 'hidden'}>Retirer</button>
        </div></div>
      ${isNew && free > 1 ? `<div class="field"><span>Nombre de bouteilles identiques</span><div class="stepper">
        <button type="button" data-q="-1">−</button><output id="f-qty">1</output><button type="button" data-q="1">＋</button></div></div>
        <p class="hint">Les suivantes sont placées dans les places libres d'à côté (${free} disponibles).</p>` : ''}
      <div class="btn-row">
        ${isNew ? '' : '<button class="btn secondary" data-act="delete">Supprimer</button>'}
        <button class="btn" data-act="save">${isNew ? 'Ajouter' : 'Enregistrer'}</button>
      </div>`);
    $$('#f-color button', sh).forEach((btn) => btn.addEventListener('click', () => {
      d.color = btn.dataset.c; $$('#f-color button', sh).forEach((x) => x.classList.toggle('on', x === btn));
    }));
    $$('#f-rating button', sh).forEach((btn) => btn.addEventListener('click', () => {
      const n = +btn.dataset.n; d.rating = d.rating === n ? 0 : n;
      $$('#f-rating button', sh).forEach((x) => x.classList.toggle('on', +x.dataset.n <= d.rating));
    }));
    $$('[data-q]', sh).forEach((btn) => btn.addEventListener('click', () => {
      qty = Math.max(1, Math.min(free, qty + +btn.dataset.q)); $('#f-qty', sh).textContent = qty;
    }));
    // Photo d'étiquette
    let newPhoto = null;
    const pImg = $('.photo-row .label-photo', sh);
    if (d.photo) photoURL(d.photo).then((u) => { if (u) { pImg.src = u; pImg.hidden = false; } }).catch(() => {});
    $('#f-photo', sh).addEventListener('change', (e) => {
      const file = e.target.files[0]; if (!file) return;
      resizePhoto(file).then((blob) => {
        newPhoto = blob; d.photo = 'pending';
        pImg.src = URL.createObjectURL(blob); pImg.hidden = false;
        $('#f-photo-lbl', sh).textContent = 'Changer'; $('#f-photo-del', sh).hidden = false;
      }).catch(() => toast('Impossible de lire cette photo'));
    });
    $('#f-photo-del', sh).onclick = () => {
      newPhoto = null; d.photo = null; pImg.hidden = true;
      $('#f-photo-lbl', sh).textContent = 'Prendre / choisir'; $('#f-photo-del', sh).hidden = true;
    };
    // Pré-remplir à partir d'une bouteille existante portant le même nom
    $('#f-name', sh).addEventListener('change', (e) => {
      if (!isNew) return;
      const ref = state.bottles.concat(state.history).find((x) => x.name === e.target.value);
      if (!ref) return;
      [['f-domaine', 'domaine'], ['f-cepage', 'cepage'], ['f-pairing', 'pairing'], ['f-bought', 'boughtAt']].forEach(([id, k]) => {
        const el = $('#' + id, sh); if (!el.value && ref[k]) el.value = ref[k];
      });
      d.color = ref.color; $$('#f-color button', sh).forEach((x) => x.classList.toggle('on', x.dataset.c === d.color));
    });
    const del = $('[data-act=delete]', sh);
    if (del) del.onclick = () => confirmSheet('Supprimer définitivement cette bouteille (sans historique) ?', 'Supprimer', () => {
      undoable('Bouteille supprimée', () => { state.bottles = state.bottles.filter((x) => x.id !== b.id); });
    });
    $('[data-act=save]', sh).onclick = async () => {
      const v = $('#f-vintage', sh).value.trim();
      const vintage = /^\d{4}$/.test(v) ? +v : null;
      if (v && v !== '?' && vintage === null) { toast('Millésime : 4 chiffres, ou laissez vide'); return; }
      const pRaw = $('#f-price', sh).value.trim().replace(/\s|€/g, '').replace(',', '.');
      const price = pRaw ? Number(pRaw) : null;
      if (pRaw && !(price >= 0)) { toast('Prix : un nombre, par exemple 12,50'); return; }
      let notes = $('#f-notes', sh).value.trim();
      const vf = $('#f-verified', sh);
      if (vf && vf.checked) notes = notes.replace(/(millésime|nom)?\s*à v[ée]rifier/gi, '').replace(/\s{2,}/g, ' ').trim();
      Object.assign(d, {
        name: $('#f-name', sh).value.trim(), vintage,
        format: $('#f-format', sh).value,
        domaine: $('#f-domaine', sh).value.trim(), cepage: $('#f-cepage', sh).value.trim(),
        pairing: $('#f-pairing', sh).value.trim(), notes,
        price: price || null, boughtAt: $('#f-bought', sh).value.trim(),
      });
      if (!d.name && !d.domaine && !d.cepage) { toast('Indiquez au moins un nom, un domaine ou un cépage'); return; }
      if (newPhoto) {
        const key = 'p' + uid();
        try { await photoDB.put(key, newPhoto); d.photo = key; }
        catch (e) { toast("Photo non enregistrée (stockage indisponible)"); d.photo = b ? b.photo || null : null; }
      }
      if (!d.photo) delete d.photo;
      if (isNew) {
        const slots = freeSlots(unitInfo.unit, slot).slice(0, qty);
        slots.forEach((s) => state.bottles.push(Object.assign({}, d, { id: uid(), unitId: slot.unitId, r: s.r, c: s.c, addedAt: new Date().toISOString() })));
        toast(qty > 1 ? `${qty} bouteilles ajoutées` : 'Bouteille ajoutée');
      } else {
        Object.assign(b, d);
        if (!d.photo) delete b.photo;
        toast('Modifications enregistrées');
      }
      save(); closeSheet(); render();
    };
    if (isNew) setTimeout(() => $('#f-name', sh).focus(), 50);
  }

  // ---------------------------------------------------------------- cellar & unit forms
  function cellarForm(cellar) {
    const sh = openSheet(`
      <h2>${cellar ? 'Modifier la cave' : 'Nouvelle cave'}</h2>
      <label class="field"><span>Nom</span><input id="c-name" value="${esc(cellar ? cellar.name : '')}" placeholder="ex. Cave de la maison" /></label>
      <div class="btn-row">
        ${cellar ? '<button class="btn secondary" data-act="delete">Supprimer</button>' : ''}
        <button class="btn" data-act="save">${cellar ? 'Enregistrer' : 'Créer'}</button>
      </div>`);
    $('[data-act=save]', sh).onclick = () => {
      const name = $('#c-name', sh).value.trim();
      if (!name) return toast('Donnez un nom à la cave');
      if (cellar) cellar.name = name;
      else { const c = { id: uid(), name, units: [] }; state.cellars.push(c); save(); closeSheet(); go('#/cave/' + c.id); return; }
      save(); closeSheet(); render();
    };
    const del = $('[data-act=delete]', sh);
    if (del) del.onclick = () => {
      const n = cellarBottles(cellar).length;
      confirmSheet(`Supprimer « ${cellar.name} »${n ? ` et ses ${n} bouteilles` : ''} ?`, 'Supprimer', () => {
        go('#/caves');
        undoable(`Cave « ${cellar.name} » supprimée`, () => {
          const ids = new Set(cellar.units.map((u) => u.id));
          state.bottles = state.bottles.filter((b) => !ids.has(b.unitId));
          state.cellars = state.cellars.filter((c) => c.id !== cellar.id);
        });
      });
    };
    setTimeout(() => $('#c-name', sh).focus(), 50);
  }

  function unitForm(cellar, unit, kind) {
    const d = unit ? Object.assign({}, unit) : { kind: kind || 'grille', rows: kind === 'casier' ? 2 : 4, cols: kind === 'casier' ? 5 : 6, name: '' };
    const idx = unit ? cellar.units.indexOf(unit) : -1;
    const sh = openSheet(`
      <h2>${unit ? 'Modifier' : 'Nouveau rangement'}</h2>
      <label class="field"><span>Nom</span><input id="u-name" value="${esc(d.name)}" placeholder="${d.kind === 'casier' ? 'ex. Casier champagnes' : 'ex. Grille du bas'}" /></label>
      <div class="field"><span>Type</span><div class="seg" id="u-kind">
        ${Object.keys(KINDS).map((k) => `<button type="button" data-k="${k}" class="${k === d.kind ? 'on' : ''}">${KINDS[k]}</button>`).join('')}
      </div></div>
      <div class="two">
        <div class="field"><span>Rangées</span><div class="stepper"><button type="button" data-s="rows" data-d="-1">−</button><output id="u-rows">${d.rows}</output><button type="button" data-s="rows" data-d="1">＋</button></div></div>
        <div class="field"><span>Bouteilles par rangée</span><div class="stepper"><button type="button" data-s="cols" data-d="-1">−</button><output id="u-cols">${d.cols}</output><button type="button" data-s="cols" data-d="1">＋</button></div></div>
      </div>
      ${unit ? `<div class="btn-row" style="margin-bottom:8px">
        <button class="btn secondary small" data-act="up" ${idx <= 0 ? 'disabled' : ''}>↑ Monter</button>
        <button class="btn secondary small" data-act="down" ${idx >= cellar.units.length - 1 ? 'disabled' : ''}>↓ Descendre</button></div>` : ''}
      <div class="btn-row">
        ${unit ? '<button class="btn secondary" data-act="delete">Supprimer</button>' : ''}
        <button class="btn" data-act="save">${unit ? 'Enregistrer' : 'Ajouter'}</button>
      </div>`);
    $$('#u-kind button', sh).forEach((btn) => btn.addEventListener('click', () => {
      d.kind = btn.dataset.k; $$('#u-kind button', sh).forEach((x) => x.classList.toggle('on', x === btn));
    }));
    $$('[data-s]', sh).forEach((btn) => btn.addEventListener('click', () => {
      const k = btn.dataset.s; d[k] = Math.max(1, Math.min(30, d[k] + +btn.dataset.d));
      $('#u-' + k, sh).textContent = d[k];
    }));
    const mv = (delta) => {
      const arr = cellar.units; const i = arr.indexOf(unit);
      arr.splice(i, 1); arr.splice(i + delta, 0, unit); save(); closeSheet(); render();
    };
    if (unit) { $('[data-act=up]', sh).onclick = () => mv(-1); $('[data-act=down]', sh).onclick = () => mv(1); }
    $('[data-act=save]', sh).onclick = () => {
      d.name = $('#u-name', sh).value.trim() || (KINDS[d.kind] + ' ' + (cellar.units.length + (unit ? 0 : 1)));
      if (unit) {
        const outside = bottlesIn(unit.id).filter((b) => b.r >= d.rows || b.c >= d.cols);
        if (outside.length) return toast(`${outside.length} bouteille(s) seraient hors du rangement : déplacez-les d'abord`);
        Object.assign(unit, { name: d.name, kind: d.kind, rows: d.rows, cols: d.cols });
      } else {
        cellar.units.push({ id: uid(), name: d.name, kind: d.kind, rows: d.rows, cols: d.cols });
      }
      save(); closeSheet(); render();
    };
    const del = $('[data-act=delete]', sh);
    if (del) del.onclick = () => {
      const n = bottlesIn(unit.id).length;
      confirmSheet(`Supprimer « ${unit.name} »${n ? ` et ses ${n} bouteilles` : ''} ?`, 'Supprimer', () => {
        undoable(`« ${unit.name} » supprimé`, () => {
          state.bottles = state.bottles.filter((b) => b.unitId !== unit.id);
          cellar.units = cellar.units.filter((u) => u !== unit);
        });
      });
    };
  }

  // ---------------------------------------------------------------- stock
  function groupKey(b) { return [b.name, b.domaine, b.cepage, b.vintage, b.color, b.format].join('|'); }

  function renderStock(view) {
    setTop('Stock');
    const nVerify = state.bottles.filter(toVerify).length;
    view.innerHTML = `
      <input class="search" id="q" type="search" placeholder="Rechercher un vin, un millésime, un accord…" value="${esc(stockFilter.q)}" />
      <div class="chips" id="chips">
        <button class="chip ${!stockFilter.color ? 'on' : ''}" data-c="">Tout</button>
        ${COLORS.map((c) => `<button class="chip ${stockFilter.color === c.id ? 'on' : ''}" data-c="${c.id}"><i class="dot" style="background:var(--${c.id})"></i> ${c.label.split(' ')[0]}</button>`).join('')}
      </div>
      ${nVerify || stockFilter.verify ? `<div class="chips" style="padding-top:0">
        <button class="chip warn ${stockFilter.verify ? 'on' : ''}" id="verify-chip">⚠️ À vérifier (${nVerify})</button></div>` : ''}
      <div class="chips" style="padding-top:0">
        <span class="sub" style="align-self:center">Trier :</span>
        ${[['name', 'Nom'], ['vintage', 'Millésime'], ['rating', 'Note'], ['qty', 'Quantité']].map(([k, l]) =>
          `<button class="chip ${stockFilter.sort === k ? 'on' : ''}" data-sort="${k}">${l}</button>`).join('')}
      </div>
      <div id="stock-list"></div>`;
    const q = $('#q', view);
    q.addEventListener('input', () => { stockFilter.q = q.value; drawList(); });
    $$('[data-c]', view).forEach((b) => b.addEventListener('click', () => { stockFilter.color = b.dataset.c || null; renderStock(view); }));
    $$('[data-sort]', view).forEach((b) => b.addEventListener('click', () => { stockFilter.sort = b.dataset.sort; renderStock(view); }));
    const vc = $('#verify-chip', view);
    if (vc) vc.onclick = () => { stockFilter.verify = !stockFilter.verify; renderStock(view); };
    drawList();

    function drawList() {
      const needle = stockFilter.q.trim().toLowerCase();
      const list = state.bottles.filter((b) => {
        if (stockFilter.color && b.color !== stockFilter.color) return false;
        if (stockFilter.verify && !toVerify(b)) return false;
        return matches(b, needle);
      });
      const val = valueOf(list);
      const groups = new Map();
      list.forEach((b) => { const k = groupKey(b); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); });
      let arr = Array.from(groups.values());
      const s = stockFilter.sort;
      arr.sort((a, b) => {
        if (s === 'vintage') return (a[0].vintage || 9999) - (b[0].vintage || 9999);
        if (s === 'rating') return (b[0].rating || 0) - (a[0].rating || 0) || wineTitle(a[0]).localeCompare(wineTitle(b[0]), 'fr');
        if (s === 'qty') return b.length - a.length;
        return wineTitle(a[0]).localeCompare(wineTitle(b[0]), 'fr') || (a[0].vintage || 0) - (b[0].vintage || 0);
      });
      const el = $('#stock-list', view);
      if (!arr.length) { el.innerHTML = `<div class="card empty">${state.bottles.length ? 'Aucune bouteille ne correspond.' : 'Aucune bouteille en cave.'}</div>`; return; }
      el.innerHTML = `<div class="section-title">${list.length} bouteille${list.length > 1 ? 's' : ''} · ${arr.length} référence${arr.length > 1 ? 's' : ''}${val.priced ? ` · ${euro(val.sum)}` : ''}</div>
        ${stockFilter.verify ? '<p class="hint" style="margin:0 4px 10px">Ouvrez chaque bouteille, corrigez-la devant la cave puis cochez « C\'est vérifié » dans Modifier.</p>' : ''}
        <div class="card" style="padding:4px 12px">${arr.map((g, i) => {
          const b = g[0];
          const units = Array.from(new Set(g.map((x) => (unitById(x.unitId) || { unit: { name: '?' } }).unit.name)));
          return `<button class="row-item" data-g="${i}">
            ${bottleHTML(b, 'mini')}
            <div class="grow"><div class="name">${esc(wineTitle(b))} ${b.vintage ? esc(b.vintage) : ''} <span class="stars">${stars(b.rating)}</span></div>
            <div class="meta">${esc([wineSub(b), b.pairing].filter(Boolean).join(' · ') || colorLabel(b.color))}</div>
            <div class="meta">📍 ${esc(units.join(', '))}</div></div>
            <span class="qty">×${g.length}</span></button>`;
        }).join('')}</div>`;
      $$('[data-g]', el).forEach((btn) => btn.addEventListener('click', () => {
        const g = arr[+btn.dataset.g];
        if (g.length === 1) return bottleDetail(g[0]);
        const cellars = new Set(g.map((x) => (unitById(x.unitId) || { cellar: {} }).cellar.id));
        const sh = openSheet(`<h2>${esc(wineTitle(g[0]))} ${g[0].vintage || ''}</h2><div class="where">${g.length} bouteilles</div>
          <div>${g.map((b, i) => `<button class="row-item" data-i="${i}">${bottleHTML(b, 'mini')}<div class="grow"><div class="name">${esc(whereText(b))}</div></div><span class="chev">›</span></button>`).join('')}</div>
          <div class="btn-row"><button class="btn secondary" data-act="spot">🔦 Les repérer dans la cave</button></div>`);
        $$('[data-i]', sh).forEach((x) => x.addEventListener('click', () => bottleDetail(g[+x.dataset.i])));
        $('[data-act=spot]', sh).onclick = () => {
          spot = { ids: new Set(g.map((x) => x.id)), label: `${wineTitle(g[0])} ${g[0].vintage || ''}`.trim() + (cellars.size > 1 ? ' (aussi dans une autre cave)' : '') };
          go('#/cave/' + Array.from(cellars)[0]);
        };
      }));
    }
  }

  // ---------------------------------------------------------------- history
  function renderHistory(view) {
    setTop('Historique');
    if (!state.history.length) {
      view.innerHTML = '<div class="card empty">Les bouteilles retirées de la cave (bues, offertes…) apparaîtront ici.</div>';
      return;
    }
    const year = new Date().getFullYear();
    const drunk = state.history.filter((h) => h.reason === 'bue');
    const thisYear = drunk.filter((h) => new Date(h.removedAt).getFullYear() === year).length;
    // Statistiques : bouteilles bues par année et par couleur, vins les plus bus
    const byYear = {};
    drunk.forEach((h) => { const y = new Date(h.removedAt).getFullYear(); byYear[y] = (byYear[y] || 0) + 1; });
    const years = Object.keys(byYear).sort((a, b) => b - a).slice(0, 5);
    const maxY = Math.max(1, ...years.map((y) => byYear[y]));
    const byName = {};
    drunk.forEach((h) => { const k = wineTitle(h); byName[k] = (byName[k] || 0) + 1; });
    const top = Object.entries(byName).sort((a, b) => b[1] - a[1]).slice(0, 3);
    view.innerHTML = `
      ${drunk.length ? `<details class="card stats-card">
        <summary><b>📊 Statistiques</b> <span class="sub">${thisYear} bue${thisYear > 1 ? 's' : ''} en ${year}</span></summary>
        <div class="section-title" style="margin-top:12px">Bues par année</div>
        ${years.map((y) => `<div class="bar-row"><span>${y}</span><div class="bar"><i style="width:${(byYear[y] / maxY) * 100}%"></i></div><b>${byYear[y]}</b></div>`).join('')}
        <div class="section-title">Par couleur</div>
        <div class="stats">${colorStats(drunk)}</div>
        ${top.length ? `<div class="section-title">Les plus bus</div>
        ${top.map(([n, k]) => `<div class="bar-row"><span class="grow">${esc(n)}</span><b>${k}</b></div>`).join('')}` : ''}
      </details>` : ''}
      <input class="search" id="hq" type="search" placeholder="Rechercher dans l'historique…" value="${esc(historyFilter.q)}" />
      <div class="chips">
        <button class="chip ${!historyFilter.reason ? 'on' : ''}" data-r="">Tout</button>
        ${REASONS.map((r) => `<button class="chip ${historyFilter.reason === r.id ? 'on' : ''}" data-r="${r.id}">${r.label}</button>`).join('')}
      </div>
      <div id="hist-list"></div>`;
    const q = $('#hq', view);
    q.addEventListener('input', () => { historyFilter.q = q.value; drawList(); });
    $$('[data-r]', view).forEach((b) => b.addEventListener('click', () => { historyFilter.reason = b.dataset.r || null; renderHistory(view); }));
    drawList();

    function drawList() {
      const needle = historyFilter.q.trim().toLowerCase();
      const list = state.history.filter((h) => {
        if (historyFilter.reason && h.reason !== historyFilter.reason) return false;
        if (!needle) return true;
        return [h.name, h.domaine, h.cepage, h.vintage, h.pairing, h.notes, h.removeNote, h.fromUnit, h.fromCellar, colorLabel(h.color)]
          .filter(Boolean).join(' ').toLowerCase().includes(needle);
      });
      const el = $('#hist-list', view);
      if (!list.length) { el.innerHTML = '<div class="card empty">Aucune bouteille ne correspond.</div>'; return; }
      el.innerHTML = `<div class="section-title">${list.length} bouteille${list.length > 1 ? 's' : ''} retirée${list.length > 1 ? 's' : ''}</div>
      <div class="card" style="padding:4px 12px">${list.map((h, i) => `
        <button class="row-item" data-i="${i}">${bottleHTML(h, 'mini')}
          <div class="grow"><div class="name">${esc(wineTitle(h))} ${esc(h.vintage || '')}</div>
          <div class="meta">${esc((REASONS.find((r) => r.id === h.reason) || {}).label || '')} · ${fmtDate(h.removedAt)} · ${esc(h.fromUnit || '')}</div>
          ${h.removeNote ? `<div class="meta">« ${esc(h.removeNote)} »</div>` : ''}</div></button>`).join('')}</div>`;
      $$('[data-i]', el).forEach((btn) => btn.addEventListener('click', () => historyDetail(list[+btn.dataset.i])));
    }
  }

  function historyDetail(h) {
    const sh = openSheet(`
      <h2>${esc(wineTitle(h))} ${h.vintage || ''}</h2>
      <div class="where">${esc((REASONS.find((r) => r.id === h.reason) || {}).label || '')} le ${fmtDate(h.removedAt)} · venait de ${esc(h.fromCellar)} / ${esc(h.fromUnit)}</div>
      ${h.photo ? '<img class="label-photo" alt="Étiquette" hidden />' : ''}
      <dl class="detail-grid">${[['Domaine', h.domaine], ['Cépage', h.cepage], ['Couleur', colorLabel(h.color)], ['Accords', h.pairing], ['Notes', h.notes],
        ['Prix', h.price > 0 ? euro(h.price) : ''], ['Acheté chez', h.boughtAt], ['Dégustation', h.removeNote]]
        .filter((x) => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <div class="btn-row"><button class="btn secondary" data-act="del">Effacer</button><button class="btn" data-act="restore">Remettre en cave</button></div>`);
    showPhoto(sh, h.photo);
    $('[data-act=del]', sh).onclick = () => confirmSheet("Effacer cette ligne de l'historique ?", 'Effacer', () => {
      undoable("Ligne d'historique effacée", () => { state.history = state.history.filter((x) => x !== h); });
    });
    $('[data-act=restore]', sh).onclick = () => {
      const f = unitById(h.unitId);
      if (!f) return toast("Le rangement d'origine n'existe plus");
      let slot = bottleAt(h.unitId, h.r, h.c) ? freeSlots(f.unit, { r: h.r, c: h.c })[0] : { r: h.r, c: h.c };
      if (!slot) return toast(`Plus de place dans ${f.unit.name}`);
      const b = Object.assign({}, h, slot);
      ['removedAt', 'reason', 'removeNote', 'fromCellar', 'fromUnit', 'fromCellarId'].forEach((k) => delete b[k]);
      state.bottles.push(b);
      state.history = state.history.filter((x) => x !== h);
      save(); closeSheet(); render(); toast(`Remise dans ${f.unit.name}`);
    };
  }

  // ---------------------------------------------------------------- settings
  function renderSettings(view) {
    setTop('Réglages');
    const since = daysSince(prefs.lastExport);
    view.innerHTML = `
      <div class="card">
        <h3>Sauvegarde</h3>
        <p class="sub">Les données restent sur ce téléphone (dans le navigateur). Exportez régulièrement une sauvegarde, et utilisez-la pour transférer la cave sur un autre appareil. Les photos d'étiquettes sont incluses.</p>
        <p class="sub"><b>Dernière sauvegarde :</b> ${prefs.lastExport ? `${fmtDate(prefs.lastExport)}${since >= BACKUP_DAYS ? ' ⚠️' : ''}` : 'jamais'}</p>
        <p class="sub" id="persist-status"></p>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn" id="export">Exporter</button>
          <button class="btn secondary" id="import">Importer…</button>
        </div>
        <input type="file" id="import-file" accept="application/json,.json" hidden />
      </div>
      ${window.CARNET ? `<div class="card">
        <h3>Ma cave du carnet</h3>
        ${carnetAlreadyLoaded()
          ? '<p class="sub">La cave du carnet est déjà chargée. Pour repérer les lectures douteuses, utilisez le filtre « À vérifier » dans Stock.</p>'
          : `<p class="sub">Ajoute une cave pré-remplie avec la transcription des pages du carnet (grilles haut, milieu, bas, grille sur casier et casiers). Les millésimes difficiles à lire sont à vérifier.</p>
        <button class="btn secondary block" id="load-carnet" style="margin-top:10px">Charger la cave du carnet</button>`}
      </div>` : ''}
      <div class="card">
        <h3>Installer sur le téléphone</h3>
        <p class="sub">Dans le navigateur : menu ⋮ puis « Ajouter à l'écran d'accueil » (Android), ou bouton Partager puis « Sur l'écran d'accueil » (iPhone). L'app s'ouvre alors en plein écran, fonctionne hors connexion, et ses données sont mieux protégées.</p>
      </div>
      <div class="card">
        <h3>Tout effacer</h3>
        <p class="sub">Supprime toutes les caves, bouteilles et l'historique de ce téléphone.</p>
        <button class="btn danger block" id="reset" style="margin-top:10px">Tout effacer</button>
      </div>`;
    persistStatus().then((t) => { const el = $('#persist-status', view); if (el && t) el.innerHTML = t; });
    $('#export').onclick = exportBackup;
    $('#import').onclick = () => $('#import-file').click();
    $('#import-file').onchange = (e) => {
      const file = e.target.files[0]; if (!file) return;
      file.text().then((txt) => {
        const data = JSON.parse(txt);
        if (!data || !Array.isArray(data.cellars) || !Array.isArray(data.bottles)) throw new Error('format');
        confirmSheet(`Remplacer les données actuelles par la sauvegarde (${data.bottles.length} bouteilles) ?`, 'Remplacer', async () => {
          const photos = data.photos || {};
          delete data.photos;
          let lost = 0;
          for (const [k, u] of Object.entries(photos)) {
            try { await photoDB.put(k, await dataURLToBlob(u)); } catch (err) { lost++; }
          }
          undoable('Sauvegarde importée', () => { state = Object.assign(emptyState(), data); });
          if (lost) toast(`${lost} photo(s) non importée(s)`);
          go('#/caves');
        });
      }).catch(() => toast("Ce fichier n'est pas une sauvegarde valide"));
      e.target.value = '';
    };
    const lc = $('#load-carnet'); if (lc) lc.onclick = loadCarnet;
    $('#reset').onclick = () => confirmSheet('Tout effacer ? Pensez à exporter avant.', 'Tout effacer', () => {
      go('#/caves');
      undoable('Tout a été effacé', () => { state = emptyState(); });
    });
  }

  async function exportBackup() {
    const out = Object.assign({}, state, { exportedAt: new Date().toISOString(), photos: {} });
    const keys = new Set(state.bottles.concat(state.history).map((b) => b.photo).filter(Boolean));
    for (const k of keys) {
      try { const blob = await photoDB.get(k); if (blob) out.photos[k] = await blobToDataURL(blob); } catch (e) { /* photo absente */ }
    }
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ma-cave-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    prefs.lastExport = new Date().toISOString(); savePrefs();
    toast('Sauvegarde exportée');
    render();
  }

  // Demande au navigateur de ne pas effacer les données de l'app quand il manque de place
  // ou qu'elle n'a pas été ouverte depuis longtemps (Safari notamment).
  function requestPersist() {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  async function persistStatus() {
    if (!navigator.storage || !navigator.storage.persisted) return '';
    try {
      const ok = await navigator.storage.persisted();
      return ok ? '🔒 Stockage protégé : le navigateur ne doit pas effacer ces données.'
        : '⚠️ Stockage non garanti : le navigateur peut effacer ces données. Installez l\'app sur l\'écran d\'accueil et exportez régulièrement.';
    } catch (e) { return ''; }
  }

  // ---------------------------------------------------------------- carnet import
  function loadCarnet() {
    if (carnetAlreadyLoaded()) return toast('La cave du carnet est déjà chargée');
    const data = window.CARNET();
    data.cellar.fromCarnet = true;
    state.carnetLoaded = true;
    state.cellars.push(data.cellar);
    state.bottles.push(...data.bottles);
    state.history.unshift(...data.history);
    save();
    toast(`${data.bottles.length} bouteilles chargées depuis le carnet`);
    go('#/cave/' + data.cellar.id);
  }
  window.__uid = uid;

  // ---------------------------------------------------------------- boot
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (route().tab === 'cave') render(); }, 150); });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  requestPersist();
  cleanPhotos();
  render();
})();
