'use strict';
/* global api */
// Interface do Playmarco. O estado vem do processo principal; aqui só há exibição e filtros.

const ICONS = {
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 3h5M12 3v3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  x: '<path d="M5 5l14 14M19 5L5 19"/>',
  xcircle: '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="#10141a"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>',
  circle: '<circle cx="12" cy="12" r="9.5"/>',
  checkcircle: '<circle cx="12" cy="12" r="10.5" fill="currentColor" stroke="none"/><path d="M7.5 12.5l3 3 6-7" stroke="#10141a" stroke-width="2.2"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10.5" rx="2.5" fill="currentColor"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  controller: '<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7 11v3M5.5 12.5h3M15.5 11.5h.01M18 13.5h.01"/>',
  trophy: '<path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0zM7.5 5.5H4.5c0 3 1.2 4.5 3.3 4.7M16.5 5.5h3c0 3-1.2 4.5-3.3 4.7M12 13.5v4M8.5 20.5h7M9.5 17.5h5"/>',
  eyeslash: '<path d="M3 12s3.3-6 9-6 9 6 9 6-3.3 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/><path d="M4 4l16 16"/>',
  seal: '<path d="M12 2l2.4 1.8 3-.2 1 2.8 2.5 1.6-.9 2.9.9 2.9-2.5 1.6-1 2.8-3-.2L12 21.8 9.600 20l-3 .2-1-2.8L3.100 15.800l.9-2.900-.9-2.900L5.600 8.400l1-2.800 3 .2z" fill="currentColor" stroke="none"/><path d="M8.300 12.300l2.600 2.600 4.800-5.600" stroke="#10141a" stroke-width="2"/>',
  checksquare: '<rect x="3" y="3" width="18" height="18" rx="4" fill="currentColor" stroke="none"/><path d="M7.5 12.500l3 3 6-7" stroke="#10141a" stroke-width="2.200"/>',
  square: '<rect x="3.500" y="3.500" width="17" height="17" rx="4"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  play: '<path d="M7 4.500v15l12.500-7.500z" fill="currentColor" stroke="none"/>',
  checklist: '<path d="M4 6.500l1.500 1.500 3-3.500M4 12.500l1.500 1.500 3-3.500M4 18.500l1.500 1.500 3-3.500M12 7h8M12 13h8M12 19h8"/>',
};
function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
}
function setIcon(el, name) {
  if (el.dataset.shown !== name) {
    el.dataset.shown = name;
    el.innerHTML = icon(name);
  }
}

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}
function show(node, visible) {
  if (node.hidden === visible) node.hidden = !visible;
}

let strings = {};
let lang = 'en';
let S = null; // estado das metas
let T = null; // estado das conquistas
let games = [];
let byID = new Map();
const ui = {
  page: 0,
  query: '',
  sort: 0,
  gameQuery: '',
  awardQuery: '',
  type: 'game',
  owned: false,
  sub: 0,
  statsEnabled: false,
  filter: 0,
  reveal: false,
  gameRev: -1,
  resetRev: -1,
  catalogRev: -1,
};

function t(key, params) {
  let s = strings[key] === undefined ? key : strings[key];
  if (params) for (const k of Object.keys(params)) s = s.split(`{${k}}`).join(String(params[k]));
  return s;
}
function plural(key, n) {
  return t(`${key}.${n === 1 ? 'one' : 'other'}`, { n });
}
function message(m) {
  return m ? t(m.code, m.params) : '';
}
function normalize(s) {
  return String(s)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}
function matches(g, q) {
  return q === '' || g.search.includes(q) || String(g.id) === q;
}
function short(seconds) {
  const total = Math.floor(Math.max(seconds || 0, 0) / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? t('time.h', { h }) : t('time.hm', { h, m });
}
function duration(v) {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(v / 3600))}:${p(Math.floor(v / 60) % 60)}:${p(v % 60)}`;
}

// Mantém uma lista de elementos em sincronia com os itens, reaproveitando os existentes.
function syncList(box, cache, items, create, update) {
  const seen = new Set();
  let prev = null;
  for (const item of items) {
    let node = cache.get(item.id);
    if (!node) {
      node = create(item);
      cache.set(item.id, node);
    }
    update(node, item);
    seen.add(item.id);
    const expected = prev ? prev.nextSibling : box.firstChild;
    if (node !== expected) box.insertBefore(node, expected);
    prev = node;
  }
  let extra = prev ? prev.nextSibling : box.firstChild;
  while (extra) {
    const next = extra.nextSibling;
    box.removeChild(extra);
    extra = next;
  }
  for (const k of [...cache.keys()]) if (!seen.has(k)) cache.delete(k);
}

function picture(box, url, fallback) {
  if (box.dataset.src === (url || fallback)) return;
  box.dataset.src = url || fallback;
  box.textContent = '';
  if (!url) {
    box.innerHTML = icon(fallback);
    return;
  }
  const img = new Image();
  img.loading = 'lazy';
  img.decoding = 'async';
  img.draggable = false;
  img.alt = '';
  img.onerror = () => {
    box.innerHTML = icon(fallback);
  };
  img.src = url;
  box.appendChild(img);
}

function applyStatic() {
  document.documentElement.lang = lang;
  document.title = t('app.title');
  for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = t(n.dataset.i18n);
  for (const n of document.querySelectorAll('[data-i18n-ph]')) n.placeholder = t(n.dataset.i18nPh);
  for (const n of document.querySelectorAll('[data-i18n-title]')) n.title = t(n.dataset.i18nTitle);
}

// ---------- Aba de horas ----------
const libRows = new Map();
const goalCards = new Map();
let libKey = '';

function locked(id) {
  return S.lordran && id === S.lordranGame;
}

// Filtros comuns às duas listas de jogos: tipo de app e "só os que possuo".
function listed(g) {
  if (g.type === 'custom' || S.selected.includes(g.id)) return true;
  if (ui.type !== 'all' && g.type !== ui.type) return false;
  return !(ui.owned && S.owned) || ownedSet.has(g.id);
}
let ownedSet = new Set();
let ownedFrom = null;
function refreshOwned() {
  if (S.owned !== ownedFrom) {
    ownedFrom = S.owned;
    ownedSet = new Set(S.owned || []);
  }
}
// Botão "Adicionar AppID" quando a busca é um número que não está na lista.
function offerAdd(button, query, empty) {
  const text = query.trim();
  const id = /^\d{1,10}$/.test(text) ? Number(text) : 0;
  const can = empty && id > 0 && id <= 0xffffffff && !byID.has(id) && S.user !== 0;
  show(button, can);
  if (!can) return;
  button.dataset.id = id;
  button.disabled = S.adding;
  setText(button, S.adding ? t('lib.adding') : t('lib.add', { id }));
}

function visibleGames() {
  const term = normalize(ui.query);
  const rows = games.filter((g) => listed(g) && matches(g, term));
  if (ui.sort === 1) rows.sort((a, b) => (S.saved[b.id] || 0) - (S.saved[a.id] || 0));
  return rows;
}

function createLibRow(g) {
  const b = el('button', 'item lib-row');
  b.dataset.id = g.id;
  b.title = `${g.name} • AppID ${g.id}`;
  b.$mark = b.appendChild(el('span', 'mark'));
  const art = b.appendChild(el('span', 'art'));
  picture(art, `metas://cover/${g.id}`, 'controller');
  const names = b.appendChild(el('span', 'names'));
  names.appendChild(el('span', 'name', g.name));
  b.$sub = names.appendChild(el('span', 'sub mint'));
  b.$time = b.appendChild(el('span', 'time'));
  return b;
}
function updateLibRow(b, g) {
  const chosen = S.selected.includes(g.id);
  const busy = !!S.active[g.id];
  const lock = locked(g.id);
  const saved = S.saved[g.id] || 0;
  const key = `${chosen}|${busy}|${lock}|${saved}|${lang}`;
  if (b.$stateKey === key) return;
  b.$stateKey = key;
  b.classList.toggle('on', chosen);
  b.classList.toggle('locked', lock);
  b.disabled = lock || busy;
  setIcon(b.$mark, lock ? 'lock' : chosen ? 'checkcircle' : 'circle');
  const sub = lock ? t('row.lordran') : busy ? t('row.session') : '';
  setText(b.$sub, sub);
  show(b.$sub, sub !== '');
  setText(b.$time, short(saved));
}

function renderLibrary() {
  const list = $('libList');
  const key = `${ui.query}#${ui.sort}#${ui.type}#${ui.owned}`;
  const rows = visibleGames();
  offerAdd($('libAdd'), ui.query, rows.length === 0);
  setText($('libCount'), String(rows.length));
  show($('libEmpty'), rows.length === 0);
  show(list, rows.length > 0);
  syncList(list, libRows, rows, createLibRow, updateLibRow);
  if (key !== libKey) {
    libKey = key;
    list.scrollTop = 0;
  }
}

function createGoalCard(g) {
  const id = g.id;
  const c = el('div', 'card');
  const head = c.appendChild(el('div', 'head'));
  const names = head.appendChild(el('div', 'names'));
  names.appendChild(el('span', 'name', g.name));
  c.$steam = names.appendChild(el('span', 'sub muted'));
  c.$remove = head.appendChild(el('button', 'plain remove'));
  c.$remove.innerHTML = icon('x');
  c.$remove.onclick = () => api.call('toggle', id);
  const line = c.appendChild(el('div', 'line'));
  c.$label = line.appendChild(el('span', 'muted'));
  c.$input = line.appendChild(el('input'));
  c.$input.type = 'text';
  c.$input.maxLength = 12;
  c.$input.spellcheck = false;
  c.$input.oninput = () => api.call('edit', id, c.$input.value);
  c.$unit = line.appendChild(el('span', 'muted'));
  line.appendChild(el('span', 'grow'));
  c.$action = line.appendChild(el('button', 'native'));
  c.$action.onclick = () => api.call(S.active[id] ? 'pause' : 'start', id);
  c.$bar = c.appendChild(el('div', 'bar'));
  c.$fill = c.$bar.appendChild(el('div'));
  c.$sync = c.appendChild(el('button', 'link'));
  c.$sync.onclick = () => api.call('sync', id);
  c.$info = c.appendChild(el('div', 'info'));
  c.$left = c.$info.appendChild(el('span'));
  c.$right = c.$info.appendChild(el('span'));
  return c;
}
function updateGoalCard(c, g) {
  const id = g.id;
  const running = S.active[id];
  const time = S.total[id] || 0;
  const goal = S.goalSecs[id];
  const hasGoal = goal !== null && goal !== undefined;
  const left = Math.max(0, (goal || 0) - time);
  const saved = S.saved[id];
  const text = S.goals[id] || '';

  setText(c.$steam, t('goals.steamTime', { time: short(saved || 0) }));
  c.$remove.title = t('goals.remove');
  show(c.$remove, !running);
  setText(c.$label, t('goals.total'));
  setText(c.$unit, t('goals.unit'));
  c.$input.placeholder = t('goals.hours');
  c.$input.setAttribute('aria-label', t('goals.a11y', { name: g.name }));
  c.$input.disabled = !!running;
  if (document.activeElement !== c.$input && c.$input.value !== text) c.$input.value = text;
  if (running) {
    setText(c.$action, running.stopRequested ? t('goals.stopping') : t('goals.pause'));
    c.$action.disabled = running.stopRequested;
  } else {
    setText(c.$action, t('goals.start'));
    c.$action.disabled = !S.canStart[id];
  }
  show(c.$bar, hasGoal);
  if (hasGoal) c.$fill.style.width = `${Math.min(1, time / goal) * 100}%`;
  setText(c.$sync, t('goals.useSteam'));
  show(c.$sync, !running && saved !== undefined && time > saved);

  let a = '';
  let b = '';
  let color = 'muted';
  const msg = S.messages[id];
  if (locked(id)) {
    a = t('goals.lordran');
    color = 'mint';
  } else if (msg) {
    a = message(msg);
    color = left === 0 && hasGoal ? 'mint' : 'orange';
  } else if (!hasGoal) {
    a = t(text === '' ? 'goals.hintEmpty' : 'goals.hintInvalid');
    color = text === '' ? 'muted' : 'orange';
  } else if (left === 0) {
    a = t('goals.reached');
    color = 'mint';
  } else {
    a = t(!running ? 'goals.estimate' : running.started ? 'goals.inSession' : 'goals.connecting');
    b = t('goals.remaining', { time: duration(left) });
    color = running ? 'mint' : 'muted';
  }
  setText(c.$left, a);
  setText(c.$right, b);
  c.$info.className = `info ${color}`;
}

function renderGoals() {
  const selected = S.selected.map((id) => byID.get(id)).filter(Boolean);
  setText($('goalCount'), String(selected.length));
  show($('goalEmpty'), selected.length === 0);
  show($('goalList'), selected.length > 0);
  syncList($('goalList'), goalCards, selected, createGoalCard, updateGoalCard);
  show($('lordranNote'), S.lordran);
  const activeCount = Object.keys(S.active).length;
  show($('pauseAll'), activeCount > 0);
  const ready = selected.filter((g) => S.canStart[g.id]).length;
  $('startAll').disabled = ready === 0;
  setText(
    $('startAllText'),
    ready === 0 ? t('goals.startSelected') : t('goals.startSelectedN', { n: ready })
  );
}

function renderHeader() {
  const activeCount = Object.keys(S.active).length;
  setText($('sessions'), activeCount > 0 ? t('header.sessions', { n: activeCount }) : '');
  $('dot').classList.toggle('on', S.steam);
  setText($('steamText'), t(S.steam ? 'steam.open' : 'steam.closed'));
  for (const b of $('tabs').children) b.classList.toggle('on', Number(b.dataset.value) === ui.page);
  show($('hours'), ui.page === 0);
  show($('awards'), ui.page === 1);
  setText($('error'), S.error ? t(S.error) : '');
  show($('error'), !!S.error);
  refreshOwned();
  for (const n of document.querySelectorAll('.f-type')) n.value = ui.type;
  for (const n of document.querySelectorAll('.f-owned')) {
    n.checked = ui.owned;
    n.disabled = S.ownedBusy || S.user === 0;
  }
  for (const n of document.querySelectorAll('.f-busy')) show(n, S.ownedBusy);
}

// ---------- Aba de conquistas ----------
const gameRows = new Map();
const awardRows = new Map();
let gameKey = '';
let awardKey = '';

function createGameRow(g) {
  const b = el('button', 'item game-row');
  b.dataset.id = g.id;
  const art = b.appendChild(el('span', 'art'));
  picture(art, `metas://cover/${g.id}`, 'controller');
  const names = b.appendChild(el('span', 'names'));
  names.appendChild(el('span', 'name', g.name));
  b.$sub = names.appendChild(el('span', 'sub'));
  b.$chev = b.appendChild(el('span', 'chev'));
  b.$chev.innerHTML = icon('chevron');
  return b;
}
function updateGameRow(b, g) {
  const current = T.game === g.id;
  const busy = !!S.active[g.id];
  const saved = S.saved[g.id] || 0;
  const key = `${current}|${busy}|${saved}|${T.busy}|${lang}`;
  if (b.$stateKey === key) return;
  b.$stateKey = key;
  b.classList.toggle('on', current);
  b.disabled = T.busy;
  setText(b.$sub, busy ? t('row.session') : short(saved));
  b.$sub.className = `sub ${busy ? 'mint' : 'muted'}`;
  show(b.$chev, current);
}

function desired(a) {
  return Object.prototype.hasOwnProperty.call(T.changes, a.id) ? T.changes[a.id] : a.earned;
}
function when(seconds) {
  try {
    return new Date(seconds * 1000).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return new Date(seconds * 1000).toLocaleString();
  }
}

function createAwardRow(a) {
  const b = el('button', 'item award-row');
  b.dataset.id = a.id;
  b.$badge = b.appendChild(el('span', 'badge'));
  const names = b.appendChild(el('span', 'names'));
  b.$name = names.appendChild(el('span', 'name'));
  b.$desc = names.appendChild(el('span', 'desc'));
  const side = b.appendChild(el('span', 'side'));
  b.$state = side.appendChild(el('span', 'state'));
  b.$when = side.appendChild(el('span', 'when'));
  b.$box = b.appendChild(el('span', 'box'));
  return b;
}
function updateAwardRow(b, a) {
  const want = desired(a);
  const changed = want !== a.earned;
  const masked = a.hidden && !a.earned && !ui.reveal;
  const key = JSON.stringify([a, want, masked, T.busy, T.trusted, T.game, lang]);
  if (b.$stateKey === key) return;
  b.$stateKey = key;
  b.classList.toggle('on', changed);
  b.disabled = a.protected || T.busy || !T.trusted;
  const lit = want || a.earned;
  const file = String((lit ? a.icon : a.iconGray || a.icon) || '');
  const hasIcon = !masked && /^[0-9a-fA-F]{40}\.(jpg|png)$/.test(file);
  picture(b.$badge, hasIcon ? `metas://badge/${T.game}/${file}` : '', masked ? 'eyeslash' : 'trophy');
  b.$badge.classList.toggle('dim', !lit && !a.iconGray);
  setText(b.$name, masked ? t('t.hidden') : a.title);
  const desc = masked ? t('t.hiddenHint') : a.detail;
  setText(b.$desc, desc);
  show(b.$desc, desc !== '');
  b.title = masked ? t('t.hidden') : `${a.title}\n${a.detail}`;
  let label = '';
  let cls = 'state';
  let mark = '';
  if (changed) {
    label = t(want ? 't.willUnlock' : 't.willLock');
    cls = `state ${want ? 'mint' : 'orange'}`;
  } else if (a.earned) {
    label = t('t.earned');
    cls = 'state mint';
    mark = 'seal';
  } else if (a.protected) {
    label = t('t.restricted');
    mark = 'lock';
  }
  b.$state.className = cls;
  b.$state.textContent = '';
  if (mark) b.$state.innerHTML = icon(mark);
  if (label) b.$state.appendChild(el('span', '', label));
  if (a.protected && a.earned && !changed) b.$state.appendChild(el('span', 'muted', ` • ${t('t.restricted')}`));
  const time = a.earned && a.unlockTime > 0 ? when(a.unlockTime) : '';
  setText(b.$when, time);
  show(b.$when, time !== '');
  show(b.$box, !a.protected);
  b.$box.className = `box${want ? ' mint' : ''}`;
  setIcon(b.$box, want ? 'checksquare' : 'square');
}

function filteredAwards() {
  const q = normalize(ui.awardQuery);
  return T.rows.filter((a) => {
    if (ui.filter === 1 && a.earned) return false;
    if (ui.filter === 2 && !a.earned) return false;
    if (ui.filter === 3 && desired(a) === a.earned) return false;
    return q === '' || normalize(`${a.title} ${a.detail} ${a.id}`).includes(q);
  });
}

// ---- Estatísticas ----
const statRows = new Map();
function number(row, v) {
  if (row.kind === 'int') return String(v);
  return String(Number(Number(v).toPrecision(7)));
}
function validStat(row, text) {
  const s = text.trim().replace(',', '.');
  const ok = row.kind === 'int' ? /^[+-]?\d{1,10}$/.test(s) : /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s);
  if (!ok || !Number.isFinite(Number(s))) return false;
  if (row.kind === 'int' && (Number(s) > 2147483647 || Number(s) < -2147483648)) return false;
  return !(row.incrementOnly && Number(s) < row.value);
}
function createStatRow(r) {
  const d = el('div', 'stat-row');
  const names = d.appendChild(el('span', 'names'));
  d.$name = names.appendChild(el('span', 'name'));
  d.$sub = names.appendChild(el('span', 'sub muted'));
  d.$input = d.appendChild(el('input'));
  d.$input.type = 'text';
  d.$input.maxLength = 40;
  d.$input.spellcheck = false;
  d.$input.oninput = () => api.call('editStat', r.id, d.$input.value);
  d.$input.onblur = () => render();
  d.$extra = d.appendChild(el('span', 'extra'));
  return d;
}
function updateStatRow(d, r) {
  const edited = Object.prototype.hasOwnProperty.call(T.edits, r.id);
  const text = edited ? T.edits[r.id] : number(r, r.value);
  setText(d.$name, r.title);
  setText(d.$sub, r.title === r.id ? '' : r.id);
  show(d.$sub, r.title !== r.id);
  d.$input.disabled = !ui.statsEnabled || r.protected || T.busy || !T.trusted;
  d.$input.setAttribute('aria-label', r.title);
  if (document.activeElement !== d.$input && d.$input.value !== text) d.$input.value = text;
  const bad = edited && !validStat(r, T.edits[r.id]);
  d.classList.toggle('on', edited && !bad);
  d.classList.toggle('bad', bad);
  const extra = [];
  if (bad) extra.push(t('s.invalid'));
  if (r.protected) extra.push(t('s.protected'));
  if (r.incrementOnly) extra.push(t('s.incrementOnly'));
  if (r.kind === 'float') extra.push(t('s.float'));
  if (r.kind === 'rate') extra.push(t('s.rate'));
  if (r.min !== null) extra.push(t('s.min', { n: number(r, r.min) }));
  if (r.max !== null) extra.push(t('s.max', { n: number(r, r.max) }));
  setText(d.$extra, extra.join(' • '));
  d.$extra.classList.toggle('orange', bad);
}

function renderTrophies() {
  if (T.gameRev !== ui.gameRev) {
    ui.gameRev = T.gameRev;
    ui.awardQuery = '';
    ui.filter = 0;
    ui.reveal = false;
    ui.statsEnabled = false;
    ui.sub = T.rows.length === 0 && T.stats.length > 0 ? 1 : 0;
  }
  if (T.resetRev !== ui.resetRev) {
    ui.resetRev = T.resetRev;
    ui.awardQuery = '';
    ui.filter = 0;
  }
  if ($('awardQuery').value !== ui.awardQuery) $('awardQuery').value = ui.awardQuery;
  $('reveal').checked = ui.reveal;
  $('statsEnable').checked = ui.statsEnabled;
  syncClear($('awardQuery'));

  // Jogos: os selecionados na aba de horas aparecem primeiro.
  const term = normalize(ui.gameQuery);
  const first = S.selected.map((id) => byID.get(id)).filter(Boolean);
  const chosen = new Set(S.selected);
  const list = first
    .concat(games.filter((g) => !chosen.has(g.id) && listed(g)))
    .filter((g) => matches(g, term));
  show($('gameEmpty'), list.length === 0);
  offerAdd($('gameAdd'), ui.gameQuery, list.length === 0);
  show($('gameList'), list.length > 0);
  syncList($('gameList'), gameRows, list, createGameRow, updateGameRow);
  const listKey = `${ui.gameQuery}#${ui.type}#${ui.owned}`;
  if (gameKey !== listKey) {
    gameKey = listKey;
    $('gameList').scrollTop = 0;
  }

  const game = T.game === null ? null : byID.get(T.game);
  show($('pick'), !game);
  show($('details'), !!game);
  if (!game) return;
  const unlocked = T.rows.filter((a) => a.earned).length;
  const hasData = T.rows.length > 0 || T.stats.length > 0;
  setText($('gameName'), game.name);
  setText(
    $('gameCount'),
    T.rows.length === 0
      ? ''
      : T.trusted
        ? t('t.count', { a: unlocked, b: T.rows.length })
        : t('t.countUntrusted', { n: T.rows.length })
  );
  show($('spinner'), T.busy);
  $('queryBtn').disabled = !S.steam || T.busy || S.user === 0;
  show($('noAwards'), !hasData);
  show($('awardBody'), hasData);
  const editable = T.trusted && !T.busy;
  if (hasData) {
    show($('awardBar'), T.rows.length > 0);
    $('awardProgress').style.width = `${(unlocked / Math.max(T.rows.length, 1)) * 100}%`;
    setText($('subAwards'), t('t.subAwards', { n: T.rows.length }));
    setText($('subStats'), t('t.subStats', { n: T.stats.length }));
    for (const b of $('subtabs').children) b.classList.toggle('on', Number(b.dataset.value) === ui.sub);
    show($('awardPane'), ui.sub === 0);
    show($('statPane'), ui.sub === 1);
    if (ui.sub === 0) {
      for (const b of $('filters').children) b.classList.toggle('on', Number(b.dataset.value) === ui.filter);
      setText($('filterSelection'), t('t.selectionTab', { n: Object.keys(T.changes).length }));
      const rows = filteredAwards();
      for (const b of $('bulk').children) b.disabled = !editable || rows.every((a) => a.protected);
      show($('awardEmpty'), rows.length === 0);
      show($('awardList'), rows.length > 0);
      syncList($('awardList'), awardRows, rows, createAwardRow, updateAwardRow);
      const key = `${T.game}/${ui.filter}/${ui.awardQuery}`;
      if (key !== awardKey) {
        awardKey = key;
        $('awardList').scrollTop = 0;
      }
    } else {
      $('statsEnable').disabled = !editable;
      show($('statEmpty'), T.stats.length === 0);
      show($('statList'), T.stats.length > 0);
      syncList($('statList'), statRows, T.stats, createStatRow, updateStatRow);
      $('resetBtn').disabled = !editable || !S.steam;
    }
  }
  const notice = $('notice');
  if (T.notice) {
    setText(notice, message(T.notice));
    notice.className = `small${T.success ? ' ok' : ''}`;
    show(notice, true);
  } else if (!S.steam) {
    setText(notice, t('t.openSteam'));
    notice.className = 'small orange';
    show(notice, true);
  } else {
    show(notice, false);
  }
  const n = Object.keys(T.changes).length + Object.keys(T.edits).length;
  setText($('selCount'), plural('t.pending', n));
  show($('clearSel'), n > 0);
  $('clearSel').disabled = T.busy;
  $('addBtn').disabled = !(T.trusted && n > 0 && S.steam && !T.busy && S.user > 0);
  if ($('review').open) renderReview();
}

function renderReview() {
  const game = byID.get(T.game);
  setText($('reviewGame'), game ? game.name : '');
  const box = $('reviewList');
  box.textContent = '';
  let count = 0;
  const group = (title, glyph, lines) => {
    if (lines.length === 0) return;
    box.appendChild(el('div', 'group', title));
    for (const text of lines) {
      const row = box.appendChild(el('div'));
      row.innerHTML = icon(glyph);
      row.appendChild(el('span', '', text));
      count += 1;
    }
  };
  const changed = T.rows.filter((a) => !a.protected && desired(a) !== a.earned);
  group(t('confirm.unlock'), 'trophy', changed.filter((a) => !a.earned).map((a) => a.title));
  group(t('confirm.lock'), 'lock', changed.filter((a) => a.earned).map((a) => a.title));
  group(
    t('confirm.stats'),
    'chevron',
    T.stats
      .filter((r) => Object.prototype.hasOwnProperty.call(T.edits, r.id))
      .map((r) => `${r.title}: ${number(r, r.value)} → ${T.edits[r.id]}`)
  );
  $('reviewSend').disabled = T.busy || !S.steam || count === 0;
}

function render() {
  if (!S || !T) return;
  renderHeader();
  if (ui.page === 0) {
    renderLibrary();
    renderGoals();
  } else {
    renderTrophies();
  }
}

// ---------- Eventos ----------
function syncClear(input) {
  show(input.parentElement.querySelector('.clear'), input.value !== '');
}
function bindSearch(input, key) {
  const clear = input.parentElement.querySelector('.clear');
  input.addEventListener('input', () => {
    ui[key] = input.value;
    syncClear(input);
    render();
  });
  clear.addEventListener('click', (e) => {
    e.preventDefault();
    input.value = '';
    ui[key] = '';
    syncClear(input);
    input.focus();
    render();
  });
}
function delegate(box, selector, fn) {
  box.addEventListener('click', (e) => {
    const b = e.target.closest(selector);
    if (b && !b.disabled) fn(b.dataset.id);
  });
}

async function refreshCatalog() {
  if (!S || S.catalogRev === ui.catalogRev) return;
  ui.catalogRev = S.catalogRev;
  games = await api.catalog();
  byID = new Map(games.map((g) => [g.id, g]));
}

function setPage(page) {
  ui.page = page;
  // Ao abrir as conquistas pela primeira vez, parte do primeiro jogo das metas.
  if (page === 1 && T.game === null && S.selected.length > 0) api.call('choose', S.selected[0]);
  render();
}

function setLanguageData(data) {
  lang = data.lang;
  strings = data.strings;
  const select = $('lang');
  select.textContent = '';
  for (const l of data.available) {
    const o = select.appendChild(el('option', '', l.name));
    o.value = l.code;
  }
  select.value = lang;
  applyStatic();
}

async function boot() {
  for (const n of document.querySelectorAll('[data-icon]')) n.innerHTML = icon(n.dataset.icon);
  const init = await api.init();
  S = init.state;
  T = init.trophies;
  games = init.games;
  byID = new Map(games.map((g) => [g.id, g]));
  ui.catalogRev = S.catalogRev;
  ui.gameRev = T.gameRev;
  ui.resetRev = T.resetRev;
  setLanguageData(init.i18n);
  ui.type = init.filters.type;
  ui.owned = init.filters.owned;
  if (init.testing) {
    ui.query = 'dark souls';
    $('query').value = ui.query;
    syncClear($('query'));
    if (init.page === 1) {
      ui.gameQuery = 'dark souls';
      $('gameQuery').value = ui.gameQuery;
      syncClear($('gameQuery'));
    }
  }

  api.on('state', async (state) => {
    S = state;
    await refreshCatalog();
    render();
  });
  api.on('trophies', (state) => {
    T = state;
    render();
  });
  api.on('i18n', (data) => {
    setLanguageData(data);
    render();
  });

  bindSearch($('query'), 'query');
  bindSearch($('gameQuery'), 'gameQuery');
  bindSearch($('awardQuery'), 'awardQuery');
  $('sort').addEventListener('change', () => {
    ui.sort = Number($('sort').value);
    render();
  });
  $('lang').addEventListener('change', () => api.call('setLanguage', $('lang').value));
  $('reload').addEventListener('click', () => api.call('reload'));
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setPage(Number(b.dataset.value));
  });
  $('filters').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    ui.filter = Number(b.dataset.value);
    render();
  });
  $('reveal').addEventListener('change', () => {
    ui.reveal = $('reveal').checked;
    render();
  });
  delegate($('libList'), '.lib-row', (id) => api.call('toggle', Number(id)));
  delegate($('gameList'), '.game-row', (id) => api.call('choose', Number(id)));
  delegate($('awardList'), '.award-row', (id) => api.call('flip', id));
  for (const n of document.querySelectorAll('.f-type')) {
    n.addEventListener('change', () => {
      ui.type = n.value;
      api.call('setFilters', ui.type, ui.owned);
      render();
    });
  }
  for (const n of document.querySelectorAll('.f-owned')) {
    n.addEventListener('change', () => {
      ui.owned = n.checked;
      api.call('setFilters', ui.type, ui.owned);
      // A primeira vez precisa perguntar à Steam quais jogos são da conta.
      if (ui.owned && !S.owned) api.call('checkOwned');
      render();
    });
  }
  for (const b of [$('libAdd'), $('gameAdd')]) {
    b.addEventListener('click', () => api.call('addGame', Number(b.dataset.id)));
  }
  $('subtabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    ui.sub = Number(b.dataset.value);
    render();
  });
  $('bulk').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && !b.disabled) api.call('mark', b.dataset.mode, filteredAwards().map((a) => a.id));
  });
  $('statsEnable').addEventListener('change', () => {
    ui.statsEnabled = $('statsEnable').checked;
    render();
  });
  const resetReady = () => {
    $('resetConfirm').disabled = !$('resetSure').checked || T.busy || !S.steam;
  };
  $('resetBtn').addEventListener('click', () => {
    const game = byID.get(T.game);
    setText($('resetGame'), game ? game.name : '');
    $('resetAch').checked = false;
    $('resetSure').checked = false;
    resetReady();
    $('resetDialog').showModal();
  });
  $('resetSure').addEventListener('change', resetReady);
  $('resetCancel').addEventListener('click', () => $('resetDialog').close());
  $('resetConfirm').addEventListener('click', () => {
    $('resetDialog').close();
    api.call('request', 'reset', $('resetAch').checked);
  });
  $('pauseAll').addEventListener('click', () => api.call('pauseAll'));
  $('startAll').addEventListener('click', () => api.call('startReady'));
  $('queryBtn').addEventListener('click', () => api.call('request', 'query'));
  $('clearSel').addEventListener('click', () => api.call('clearSelection'));
  $('addBtn').addEventListener('click', () => {
    renderReview();
    $('review').showModal();
  });
  $('reviewCancel').addEventListener('click', () => $('review').close());
  $('reviewSend').addEventListener('click', () => {
    $('review').close();
    api.call('request', 'store');
  });

  if (init.statsPreview) {
    ui.sub = 1;
    ui.statsEnabled = true;
    ui.gameQuery = '';
    $('gameQuery').value = '';
    syncClear($('gameQuery'));
  }
  setPage(init.page);
  $('query').focus();
}

boot();
