'use strict';
/* global api */
// Interface do Playmarco: base comum, aba de horas e modo compacto.
// O estado vem do processo principal; aqui só há exibição e filtros.

const ICONS = {
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 3h5M12 3v3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  x: '<path d="M5 5l14 14M19 5L5 19"/>',
  xcircle: '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="var(--dark)"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>',
  circle: '<circle cx="12" cy="12" r="9.5"/>',
  checkcircle: '<circle cx="12" cy="12" r="10.5" fill="currentColor" stroke="none"/><path d="M7.5 12.5l3 3 6-7" stroke="var(--dark)" stroke-width="2.2"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10.5" rx="2.5" fill="currentColor"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  controller: '<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7 11v3M5.5 12.5h3M15.5 11.5h.01M18 13.5h.01"/>',
  trophy: '<path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0zM7.5 5.5H4.5c0 3 1.2 4.5 3.3 4.7M16.5 5.5h3c0 3-1.2 4.5-3.3 4.7M12 13.5v4M8.5 20.5h7M9.5 17.5h5"/>',
  eyeslash: '<path d="M3 12s3.3-6 9-6 9 6 9 6-3.3 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/><path d="M4 4l16 16"/>',
  seal: '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M8.3 12.3l2.6 2.6 4.8-5.6" stroke="var(--dark)" stroke-width="2"/>',
  checksquare: '<rect x="3" y="3" width="18" height="18" rx="4" fill="currentColor" stroke="none"/><path d="M7.5 12.5l3 3 6-7" stroke="var(--dark)" stroke-width="2.2"/>',
  square: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  checklist: '<path d="M4 6.5l1.5 1.5 3-3.5M4 12.5l1.5 1.5 3-3.5M4 18.5l1.5 1.5 3-3.5M12 7h8M12 13h8M12 19h8"/>',
  command: '<path d="M9 9h6v6H9zM9 9V6.5A2.5 2.5 0 1 0 6.5 9H9zM15 9V6.5A2.5 2.5 0 1 1 17.5 9H15zM9 15v2.5A2.5 2.5 0 1 1 6.5 15H9zM15 15v2.5a2.5 2.5 0 1 0 2.5-2.5H15z"/>',
  compact: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.900-.8z"/>',
  starfill: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.900-.8z" fill="currentColor"/>',
  cards: '<rect x="4" y="6" width="11" height="15" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v13"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
};
function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
}
function setIcon(node, name) {
  if (node.dataset.shown !== name) {
    node.dataset.shown = name;
    node.innerHTML = icon(name);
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
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

let strings = {};
let lang = 'en';
let S = null; // metas e sessões
let T = null; // conquistas
let C = null; // cartas
let A = null; // aplicativo e configurações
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
  coll: '',
  sub: 0,
  filter: 0,
  awardSort: 0,
  reveal: false,
  statsEnabled: false,
  tools: false,
  open: new Set(), // cartões de meta com as opções extras abertas
  gameRev: -1,
  resetRev: -1,
  catalogRev: -1,
};
const renderers = {}; // página -> função de desenho
const inits = []; // ligações de eventos de cada arquivo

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
    .replace(/[\u2122\u00ae\u2120\u00a9]/g, '')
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
function when(ms, style) {
  try {
    return new Date(ms).toLocaleString(lang, style || { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return new Date(ms).toLocaleString();
  }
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

// Tema e cor de destaque vêm das configurações.
function applyTheme() {
  const c = A.config;
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.body.dataset.theme = c.theme === 'system' ? (dark ? 'dark' : 'light') : c.theme;
  document.documentElement.style.setProperty('--mint', c.accent);
  document.body.classList.toggle('deck', !!A.deck);
  document.body.classList.toggle('compact', !!A.compact);
}

// Jogos com alguma relação com sessões: na fila, em cartas ou rodando.
function sessionIDs() {
  return [...new Set([...S.wanted, ...S.cards, ...Object.keys(S.active).map(Number)])];
}
function stateLabel(id) {
  const state = S.states[id] || '';
  if (state === 'held') return t(S.hold || 'state.queued');
  return state ? t(`state.${state}`) : '';
}

// ---------- Aba de horas ----------
const libRows = new Map();
const goalCards = new Map();
let libKey = '';
let ownedSet = new Set();
let ownedFrom = null;
let collKey = '';

function locked(id) {
  return S.lordran && id === S.lordranGame;
}
function refreshOwned() {
  if (S.owned !== ownedFrom) {
    ownedFrom = S.owned;
    ownedSet = new Set(S.owned || []);
  }
}
// Filtros comuns às duas listas de jogos: tipo, coleção e "só os que possuo".
function listed(g) {
  if (ui.coll === 'fav') {
    if (!S.favorites.includes(g.id)) return false;
  } else if (ui.coll) {
    const c = S.collections.find((x) => x.id === ui.coll);
    if (c && !c.apps.includes(g.id)) return false;
  }
  if (g.type === 'custom' || S.selected.includes(g.id)) return true;
  if (ui.type !== 'all' && g.type !== ui.type) return false;
  return !(ui.owned && S.owned) || ownedSet.has(g.id);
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
  b.$star = b.appendChild(el('span', 'star'));
  b.$star.dataset.star = '1';
  b.$time = b.appendChild(el('span', 'time'));
  return b;
}
function updateLibRow(b, g) {
  const chosen = S.selected.includes(g.id);
  const state = S.states[g.id] || '';
  const lock = locked(g.id);
  const saved = S.saved[g.id] || 0;
  const fav = S.favorites.includes(g.id);
  const key = `${chosen}|${state}|${lock}|${saved}|${fav}|${S.hold}|${lang}`;
  if (b.$stateKey === key) return;
  b.$stateKey = key;
  b.classList.toggle('on', chosen);
  b.classList.toggle('locked', lock);
  b.classList.toggle('fav', fav);
  b.dataset.busy = lock || state ? '1' : '';
  setIcon(b.$mark, lock ? 'lock' : chosen ? 'checkcircle' : 'circle');
  setIcon(b.$star, fav ? 'starfill' : 'star');
  b.$star.title = t(fav ? 'lib.unfavorite' : 'lib.favorite');
  const sub = lock ? t('row.lordran') : stateLabel(g.id);
  setText(b.$sub, sub);
  show(b.$sub, sub !== '');
  setText(b.$time, short(saved));
}

function renderFilters() {
  refreshOwned();
  const key = `${lang}|${S.collections.map((c) => c.id + c.name).join()}`;
  for (const n of document.querySelectorAll('.f-coll')) {
    if (collKey !== key) {
      n.textContent = '';
      const add = (v, label) => {
        const o = n.appendChild(el('option', '', label));
        o.value = v;
      };
      add('', t('lib.coll.all'));
      add('fav', `★ ${t('lib.coll.favorites')}`);
      for (const c of S.collections) add(c.id, c.name);
    }
    n.value = ui.coll;
  }
  collKey = key;
  for (const n of document.querySelectorAll('.f-type')) n.value = ui.type;
  for (const n of document.querySelectorAll('.f-owned')) {
    n.checked = ui.owned;
    n.disabled = S.ownedBusy || S.user === 0;
  }
  for (const n of document.querySelectorAll('.f-busy')) show(n, S.ownedBusy);
}

function renderLibrary() {
  const list = $('libList');
  const key = `${ui.query}#${ui.sort}#${ui.type}#${ui.owned}#${ui.coll}`;
  const rows = visibleGames();
  setText($('libCount'), String(rows.length));
  show($('libEmpty'), rows.length === 0);
  offerAdd($('libAdd'), ui.query, rows.length === 0);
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
  c.$more = head.appendChild(el('button', 'plain remove'));
  c.$more.onclick = () => {
    if (ui.open.has(id)) ui.open.delete(id);
    else ui.open.add(id);
    render();
  };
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
  // "+10" vira meta total ao confirmar.
  const commit = () => {
    if (/^\s*\+/.test(c.$input.value)) api.call('editRelative', id, c.$input.value);
  };
  c.$input.onblur = commit;
  c.$input.onkeydown = (e) => {
    if (e.key === 'Enter') c.$input.blur();
  };
  c.$unit = line.appendChild(el('span', 'muted'));
  line.appendChild(el('span', 'grow'));
  c.$action = line.appendChild(el('button', 'native'));
  c.$action.onclick = () => api.call(S.wanted.includes(id) || S.active[id] ? 'pause' : 'start', id);
  c.$bar = c.appendChild(el('div', 'bar'));
  c.$fill = c.$bar.appendChild(el('div'));
  c.$sync = c.appendChild(el('button', 'link'));
  c.$sync.onclick = () => api.call('sync', id);
  c.$info = c.appendChild(el('div', 'info'));
  c.$left = c.$info.appendChild(el('span'));
  c.$right = c.$info.appendChild(el('span'));
  c.$pace = c.appendChild(el('div', 'small'));

  c.$extra = c.appendChild(el('div', 'extra-box'));
  const dateRow = c.$extra.appendChild(el('label', 'opt'));
  c.$dateLabel = dateRow.appendChild(el('span'));
  c.$date = dateRow.appendChild(el('input'));
  c.$date.type = 'date';
  c.$date.onchange = () => api.call('setDeadline', id, c.$date.value);
  const keepRow = c.$extra.appendChild(el('label', 'opt'));
  c.$keepLabel = keepRow.appendChild(el('span'));
  c.$keep = keepRow.appendChild(el('input'));
  c.$keep.type = 'checkbox';
  c.$keep.onchange = () => api.call('setKeepRecent', id, c.$keep.checked);
  const featRow = c.$extra.appendChild(el('label', 'opt'));
  c.$featLabel = featRow.appendChild(el('span'));
  c.$feat = featRow.appendChild(el('input'));
  c.$feat.type = 'checkbox';
  c.$feat.onchange = () => api.call('setFeatured', id);
  c.$hint = c.$extra.appendChild(el('div', 'muted tiny'));
  return c;
}
function updateGoalCard(c, g) {
  const id = g.id;
  const state = S.states[id] || '';
  const queued = S.wanted.includes(id);
  const busy = queued || !!S.active[id];
  const time = S.total[id] || 0;
  const goal = S.goalSecs[id];
  const hasGoal = goal !== null && goal !== undefined;
  const left = Math.max(0, (goal || 0) - time);
  const saved = S.saved[id];
  const text = S.goals[id] || '';
  const open = ui.open.has(id);

  setText(c.$steam, t('goals.steamTime', { time: short(saved || 0) }));
  setIcon(c.$more, open ? 'down' : 'sliders');
  c.$more.title = t('goals.more');
  c.$remove.title = t('goals.remove');
  show(c.$remove, !busy);
  setText(c.$label, t('goals.total'));
  setText(c.$unit, t('goals.unit'));
  c.$input.placeholder = t('goals.hours');
  c.$input.setAttribute('aria-label', t('goals.a11y', { name: g.name }));
  c.$input.disabled = queued;
  if (document.activeElement !== c.$input && c.$input.value !== text) c.$input.value = text;
  if (busy) {
    setText(c.$action, state === 'stopping' && !queued ? t('goals.stopping') : t('goals.pause'));
    c.$action.disabled = state === 'stopping' && !queued;
  } else {
    setText(c.$action, t('goals.start'));
    c.$action.disabled = !S.canStart[id];
  }
  show(c.$bar, hasGoal);
  if (hasGoal) c.$fill.style.width = `${Math.min(1, time / goal) * 100}%`;
  setText(c.$sync, t('goals.useSteam'));
  show(c.$sync, !busy && saved !== undefined && time > saved);

  let a = '';
  let b = '';
  let color = 'muted';
  const msg = S.messages[id];
  if (locked(id)) {
    a = t('goals.lordran');
    color = 'mint';
  } else if (msg && state !== 'running') {
    a = message(msg);
    color = left === 0 && hasGoal ? 'mint' : 'orange';
  } else if (!hasGoal) {
    const relative = /^\s*\+/.test(text);
    a = t(text === '' ? 'goals.hintEmpty' : relative ? 'goals.hintRelative' : 'goals.hintInvalid');
    color = text === '' || relative ? 'muted' : 'orange';
  } else if (left === 0) {
    a = t('goals.reached');
    color = 'mint';
  } else {
    a = state ? stateLabel(id) : t('goals.estimate');
    b = t('goals.remaining', { time: duration(left) });
    color = state === 'running' || state === 'connecting' ? 'mint' : state === 'held' ? 'orange' : 'muted';
  }
  setText(c.$left, a);
  setText(c.$right, b);
  c.$info.className = `info ${color}`;

  // Prazo: quantas horas por dia faltam para chegar lá.
  const deadline = S.deadlines[id] || '';
  let pace = '';
  let late = false;
  if (deadline && hasGoal && left > 0) {
    const end = new Date(`${deadline}T23:59:59`).getTime();
    const days = (end - Date.now()) / 86400000;
    const perDay = left / 3600 / Math.max(days, 1 / 24);
    late = days <= 0 || perDay > 24;
    const date = when(end, { dateStyle: 'medium' });
    pace = late ? t('goals.late', { date }) : t('goals.perDay', { h: perDay.toFixed(1), date });
  }
  setText(c.$pace, pace);
  c.$pace.className = `small ${late ? 'orange' : 'muted'}`;
  show(c.$pace, pace !== '');

  show(c.$extra, open);
  if (!open) return;
  setText(c.$dateLabel, t('goals.deadline'));
  if (document.activeElement !== c.$date && c.$date.value !== deadline) c.$date.value = deadline;
  setText(c.$keepLabel, t('goals.keepRecent'));
  c.$keep.checked = S.keepRecent.includes(id);
  setText(c.$featLabel, t('goals.featured'));
  c.$feat.checked = S.featured === id;
  const hints = [];
  const sug = S.suggest[id];
  if (sug) hints.push(t('goals.suggest', { average: short(sug.average), median: short(sug.median) }));
  if (S.last[id]) hints.push(t('goals.lastPlayed', { date: when(S.last[id] * 1000, { dateStyle: 'medium' }) }));
  setText(c.$hint, hints.join(' • '));
  show(c.$hint, hints.length > 0);
}

let groupKey = '';
function renderGoals() {
  const selected = S.selected.map((id) => byID.get(id)).filter(Boolean);
  setText($('goalCount'), String(selected.length));
  show($('goalEmpty'), selected.length === 0);
  show($('goalList'), selected.length > 0);
  syncList($('goalList'), goalCards, selected, createGoalCard, updateGoalCard);
  show($('lordranNote'), S.lordran);

  show($('tools'), ui.tools);
  const names = Object.keys(S.groups);
  const key = `${lang}|${names.join('\u0000')}`;
  const sel = $('groupSel');
  if (key !== groupKey) {
    groupKey = key;
    const current = sel.value;
    sel.textContent = '';
    if (names.length === 0) sel.appendChild(el('option', '', t('groups.none'))).value = '';
    for (const n of names) sel.appendChild(el('option', '', `${n} (${S.groups[n].length})`)).value = n;
    if (names.includes(current)) sel.value = current;
  }
  for (const b of [$('groupLoad'), $('groupStart'), $('groupDelete')]) b.disabled = names.length === 0;
  $('groupSave').disabled = selected.length === 0;

  const pending = S.wanted.length + S.cards.length;
  const pauseAll = $('pauseAll');
  show(pauseAll, S.suspended || pending > 0);
  setText(pauseAll, t(S.suspended ? 'goals.resume' : 'goals.pauseAll'));
  const ready = selected.filter((g) => S.canStart[g.id]).length;
  $('startAll').disabled = ready === 0;
  setText(
    $('startAllText'),
    ready === 0 ? t('goals.startSelected') : t('goals.startSelectedN', { n: ready })
  );
}

function renderHeader() {
  const activeCount = Object.keys(S.active).length;
  const queued = S.wanted.length + S.cards.length;
  setText(
    $('sessions'),
    activeCount > 0
      ? t('header.sessions', { n: activeCount })
      : queued > 0
        ? t('header.queued', { n: queued })
        : ''
  );
  for (const d of [$('dot'), $('dot2')]) d.classList.toggle('on', S.steam);
  setText($('steamText'), t(S.steam ? 'steam.open' : 'steam.closed'));
  for (const b of $('tabs').children) b.classList.toggle('on', Number(b.dataset.value) === ui.page);
  const pages = ['hours', 'awards', 'cardsPage', 'overview', 'activity', 'settings'];
  pages.forEach((id, i) => show($(id), !A.compact && ui.page === i));
  show($('compact'), !!A.compact);
  setText($('error'), S.error ? t(S.error) : '');
  show($('error'), !!S.error);
  const held = !!S.hold && queued > 0;
  show($('holdBar'), held);
  if (held) setText($('holdText'), t(S.hold));
  show($('holdResume'), S.hold === 'hold.user');
  const up = $('updateBtn');
  show(up, !!A.update);
  if (A.update) setText(up, t('up.available', { version: A.update.version }));
  renderFilters();
}

// ---------- Modo compacto ----------
const compactRows = new Map();
function createCompactRow(item) {
  const c = el('div', 'card');
  const head = c.appendChild(el('div', 'head'));
  const names = head.appendChild(el('div', 'names'));
  c.$name = names.appendChild(el('span', 'name'));
  c.$sub = names.appendChild(el('span', 'sub'));
  c.$stop = head.appendChild(el('button', 'plain remove'));
  c.$stop.innerHTML = icon('pause');
  c.$stop.onclick = () => api.call('pause', item.id);
  c.$bar = c.appendChild(el('div', 'bar'));
  c.$fill = c.$bar.appendChild(el('div'));
  return c;
}
function updateCompactRow(c, item) {
  const id = item.id;
  const g = byID.get(id);
  const time = S.total[id] || 0;
  const goal = S.goalSecs[id];
  const mode = (S.active[id] || {}).mode || (S.cards.includes(id) ? 'cards' : 'goal');
  setText(c.$name, g ? g.name : String(id));
  const parts = [stateLabel(id) || t('state.queued')];
  if (mode === 'goal' && goal) parts.push(t('goals.remaining', { time: duration(Math.max(0, goal - time)) }));
  if (mode === 'cards') parts.push(t('tab.cards'));
  if (mode === 'keep') parts.push(t('goals.keepRecent'));
  setText(c.$sub, parts.join(' • '));
  const state = S.states[id] || '';
  c.$sub.className = `sub ${state === 'running' || state === 'connecting' ? 'mint' : state === 'held' ? 'orange' : 'muted'}`;
  c.$stop.title = t('goals.pause');
  show(c.$bar, mode === 'goal' && !!goal);
  if (goal) c.$fill.style.width = `${Math.min(1, time / goal) * 100}%`;
}
function renderCompact() {
  const items = sessionIDs().map((id) => ({ id }));
  const running = Object.keys(S.active).length;
  setText($('compactTitle'), t('header.sessions', { n: running }));
  const toggle = $('compactToggle');
  show(toggle, S.suspended || items.length > 0);
  setText(toggle, t(S.suspended ? 'goals.resume' : 'goals.pauseAll'));
  const hold = $('compactHold');
  show(hold, !!S.hold && items.length > 0);
  setText(hold, S.hold ? t(S.hold) : '');
  show($('compactEmpty'), items.length === 0);
  show($('compactList'), items.length > 0);
  syncList($('compactList'), compactRows, items, createCompactRow, updateCompactRow);
}

renderers[0] = () => {
  renderLibrary();
  renderGoals();
};

function render() {
  if (!S || !T || !A || !C) return;
  renderHeader();
  if (A.compact) renderCompact();
  else if (renderers[ui.page]) renderers[ui.page]();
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
    if (b && !b.disabled) fn(b.dataset.id, e, b);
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
  if (renderers[`enter${page}`]) renderers[`enter${page}`]();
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
  collKey = '';
  groupKey = '';
  applyStatic();
}

inits.push(() => {
  bindSearch($('query'), 'query');
  $('sort').addEventListener('change', () => {
    ui.sort = Number($('sort').value);
    render();
  });
  $('reload').addEventListener('click', () => api.call('reload'));
  $('updateBtn').addEventListener('click', () => api.call('openUpdate'));
  $('compactBtn').addEventListener('click', () => api.call('setCompact', true));
  $('compactExit').addEventListener('click', () => api.call('setCompact', false));
  $('compactToggle').addEventListener('click', () => api.call(S.suspended ? 'resume' : 'pauseAll'));
  $('holdResume').addEventListener('click', () => api.call('resume'));
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setPage(Number(b.dataset.value));
  });
  const filters = () => {
    api.call('setConfig', 'type', ui.type);
    api.call('setConfig', 'owned', ui.owned);
  };
  for (const n of document.querySelectorAll('.f-type')) {
    n.addEventListener('change', () => {
      ui.type = n.value;
      filters();
      render();
    });
  }
  for (const n of document.querySelectorAll('.f-coll')) {
    n.addEventListener('change', () => {
      ui.coll = n.value;
      render();
    });
  }
  for (const n of document.querySelectorAll('.f-owned')) {
    n.addEventListener('change', () => {
      ui.owned = n.checked;
      filters();
      // A primeira vez precisa perguntar à Steam quais jogos são da conta.
      if (ui.owned && !S.owned) api.call('checkOwned');
      render();
    });
  }
  for (const b of [$('libAdd'), $('gameAdd')]) {
    b.addEventListener('click', () => api.call('addGame', Number(b.dataset.id)));
  }
  delegate($('libList'), '.lib-row', (id, e, row) => {
    if (e.target.closest('[data-star]')) {
      api.call('setFavorite', Number(id), !S.favorites.includes(Number(id)));
    } else if (!row.dataset.busy) {
      api.call('toggle', Number(id));
    }
  });
  $('toolsBtn').addEventListener('click', () => {
    ui.tools = !ui.tools;
    render();
  });
  $('allApply').addEventListener('click', () => {
    if ($('allGoal').value.trim()) api.call('setAllGoals', $('allGoal').value);
  });
  $('allGoal').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('allApply').click();
  });
  $('groupSave').addEventListener('click', () => {
    const name = $('groupName').value.trim();
    if (!name) return $('groupName').focus();
    api.call('saveGroup', name);
    $('groupName').value = '';
    return undefined;
  });
  $('groupLoad').addEventListener('click', () => api.call('loadGroup', $('groupSel').value, false));
  $('groupStart').addEventListener('click', () => api.call('loadGroup', $('groupSel').value, true));
  $('groupDelete').addEventListener('click', () => api.call('deleteGroup', $('groupSel').value));
  $('pauseAll').addEventListener('click', () => api.call(S.suspended ? 'resume' : 'pauseAll'));
  $('startAll').addEventListener('click', () => api.call('startReady'));
});

async function boot() {
  for (const n of document.querySelectorAll('[data-icon]')) n.innerHTML = icon(n.dataset.icon);
  const init = await api.init();
  S = init.state;
  T = init.trophies;
  C = init.cards;
  A = init.app;
  games = init.games;
  byID = new Map(games.map((g) => [g.id, g]));
  ui.catalogRev = S.catalogRev;
  ui.gameRev = T.gameRev;
  ui.resetRev = T.resetRev;
  ui.type = A.config.type;
  ui.owned = A.config.owned;
  ui.testing = init.testing;
  setLanguageData(init.i18n);
  applyTheme();
  if (init.preview && init.page < 2) {
    ui.query = 'dark souls';
    $('query').value = ui.query;
    syncClear($('query'));
    if (init.page === 1 && !init.statsPreview) {
      ui.gameQuery = 'dark souls';
      $('gameQuery').value = ui.gameQuery;
      syncClear($('gameQuery'));
    }
  }
  if (init.statsPreview) {
    ui.sub = 1;
    ui.statsEnabled = true;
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
  api.on('cards', (state) => {
    C = state;
    render();
  });
  api.on('app', (state) => {
    A = state;
    applyTheme();
    render();
  });
  api.on('i18n', (data) => {
    setLanguageData(data);
    render();
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  for (const fn of inits) fn(init);
  setPage(init.page);
  $('query').focus();
  // Contagens regressivas e prazos avançam mesmo sem novidade do processo principal.
  setInterval(() => {
    if (ui.page === 0 || A.compact) render();
  }, 30000);
}
