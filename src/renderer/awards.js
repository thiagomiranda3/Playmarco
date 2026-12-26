'use strict';
/* global api, $, el, t, plural, message, icon, setIcon, setText, show, has, when, picture, syncList, syncClear,
   bindSearch, delegate, normalize, matches, listed, offerAdd, short, stateLabel, renderers, inits, render,
   ui, S, T, byID, games, lang */
// Aba de conquistas e estatísticas.

const gameRows = new Map();
const awardRows = new Map();
const statRows = new Map();
let gameKey = '';
let awardKey = '';
const RARE = 0.1; // abaixo disso quase ninguém tem: pode ser impossível de obter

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
  const state = S.states[g.id] || '';
  const saved = S.saved[g.id] || 0;
  const key = `${current}|${state}|${saved}|${T.busy}|${S.hold}|${lang}`;
  if (b.$stateKey === key) return;
  b.$stateKey = key;
  b.classList.toggle('on', current);
  b.disabled = T.busy;
  setText(b.$sub, state ? stateLabel(g.id) : short(saved));
  b.$sub.className = `sub ${state ? 'mint' : 'muted'}`;
  show(b.$chev, current);
}

function desired(a) {
  return has(T.changes, a.id) ? T.changes[a.id] : a.earned;
}
function percent(a) {
  return T.rarity && has(T.rarity, a.id) ? T.rarity[a.id] : null;
}
function friendHas(a) {
  return !!T.friend && T.friend.earned.includes(a.id);
}

function createAwardRow(a) {
  const b = el('button', 'item award-row');
  b.dataset.id = a.id;
  b.$badge = b.appendChild(el('span', 'badge'));
  const names = b.appendChild(el('span', 'names'));
  b.$name = names.appendChild(el('span', 'name'));
  b.$desc = names.appendChild(el('span', 'desc'));
  b.$meta = names.appendChild(el('span', 'meta'));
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
  const pct = percent(a);
  const friend = friendHas(a);
  const scheduled = !!T.drip && T.drip.ids.includes(a.id);
  const key = JSON.stringify([a, want, masked, T.busy, T.trusted, T.game, lang, pct, friend, scheduled]);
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

  // Linha de apoio: raridade, amigo e vínculo com estatística.
  const meta = [];
  if (pct !== null) meta.push(t('t.rarity', { p: pct < 10 ? pct.toFixed(1) : Math.round(pct) }));
  if (pct !== null && pct < RARE && !a.earned) meta.push(t('t.unobtainable'));
  if (friend) meta.push(t('f.has', { name: T.friend.name }));
  if (a.progress && !masked) meta.push(t('t.needsStat', { stat: a.progress.stat, n: a.progress.max }));
  setText(b.$meta, meta.join(' • '));
  b.$meta.className = `meta ${pct !== null && pct < RARE && !a.earned ? 'orange' : 'muted'}`;
  show(b.$meta, meta.length > 0);

  let label = '';
  let cls = 'state';
  let mark = '';
  if (changed) {
    label = t(want ? 't.willUnlock' : 't.willLock');
    cls = `state ${want ? 'mint' : 'orange'}`;
  } else if (scheduled) {
    label = t('d.scheduledTag');
    cls = 'state mint';
    mark = 'clock';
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
  const time = a.earned && a.unlockTime > 0 ? when(a.unlockTime * 1000) : '';
  setText(b.$when, time);
  show(b.$when, time !== '');
  show(b.$box, !a.protected);
  b.$box.className = `box${want ? ' mint' : ''}`;
  setIcon(b.$box, want ? 'checksquare' : 'square');
}

function filteredAwards() {
  const q = normalize(ui.awardQuery);
  const rows = T.rows.filter((a) => {
    if (ui.filter === 1 && a.earned) return false;
    if (ui.filter === 2 && !a.earned) return false;
    if (ui.filter === 3 && desired(a) === a.earned) return false;
    if (ui.filter === 4 && (!friendHas(a) || a.earned)) return false;
    return q === '' || normalize(`${a.title} ${a.detail} ${a.id}`).includes(q);
  });
  if (ui.awardSort && T.rarity) {
    const p = (a) => (percent(a) === null ? -1 : percent(a));
    rows.sort((x, y) => (ui.awardSort === 1 ? p(y) - p(x) : p(x) - p(y)));
  }
  return rows;
}

// ---- Estatísticas ----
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
  const edited = has(T.edits, r.id);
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
  if (edited && T.auto.includes(r.id)) extra.push(t('s.auto'));
  if (r.protected) extra.push(t('s.protected'));
  if (r.incrementOnly) extra.push(t('s.incrementOnly'));
  if (r.kind === 'float') extra.push(t('s.float'));
  if (r.kind === 'rate') extra.push(t('s.rate'));
  if (r.min !== null) extra.push(t('s.min', { n: number(r, r.min) }));
  if (r.max !== null) extra.push(t('s.max', { n: number(r, r.max) }));
  setText(d.$extra, extra.join(' • '));
  d.$extra.classList.toggle('orange', bad);
}

function pendingCount() {
  return Object.keys(T.changes).length + Object.keys(T.edits).length;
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
  if (ui.filter === 4 && !T.friend) ui.filter = 0;
  if ($('awardQuery').value !== ui.awardQuery) $('awardQuery').value = ui.awardQuery;
  $('reveal').checked = ui.reveal;
  $('statsEnable').checked = ui.statsEnabled;
  $('awardSort').value = String(ui.awardSort);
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
  const listKey = `${ui.gameQuery}#${ui.type}#${ui.owned}#${ui.coll}`;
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
  show($('spinner'), T.busy || T.friendBusy);
  const editable = T.trusted && !T.busy;
  $('queryBtn').disabled = !S.steam || T.busy || S.user === 0;
  $('undoBtn').disabled = !editable || !T.canUndo;
  $('exportBtn').disabled = !hasData;
  $('importBtn').disabled = !editable;
  show($('noAwards'), !hasData);
  show($('awardBody'), hasData);
  if (hasData) {
    show($('awardBar'), T.rows.length > 0);
    $('awardProgress').style.width = `${(unlocked / Math.max(T.rows.length, 1)) * 100}%`;
    setText($('subAwards'), t('t.subAwards', { n: T.rows.length }));
    setText($('subStats'), t('t.subStats', { n: T.stats.length }));
    for (const b of $('subtabs').children) b.classList.toggle('on', Number(b.dataset.value) === ui.sub);
    show($('awardPane'), ui.sub === 0);
    show($('statPane'), ui.sub === 1);
    $('friendBtn').disabled = T.friendBusy || T.rows.length === 0;
    show($('friendClear'), !!T.friend);
    if (ui.sub === 0) {
      show($('filterFriend'), !!T.friend);
      if (T.friend) setText($('filterFriend'), t('f.filter', { name: T.friend.name }));
      for (const b of $('filters').children) b.classList.toggle('on', Number(b.dataset.value) === ui.filter);
      setText($('filterSelection'), t('t.selectionTab', { n: Object.keys(T.changes).length }));
      $('awardSort').disabled = !T.rarity;
      const rows = filteredAwards();
      for (const b of $('bulk').querySelectorAll('button')) b.disabled = !editable || rows.every((a) => a.protected);
      show($('awardEmpty'), rows.length === 0);
      show($('awardList'), rows.length > 0);
      syncList($('awardList'), awardRows, rows, createAwardRow, updateAwardRow);
      const key = `${T.game}/${ui.filter}/${ui.awardQuery}/${ui.awardSort}`;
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
  show($('dripBar'), !!T.drip);
  if (T.drip) {
    const parts = [t('d.queue', { n: T.drip.count, time: when(T.drip.next) })];
    if (T.drip.minHours > 0) parts.push(t('d.after', { h: T.drip.minHours }));
    setText($('dripText'), parts.join(' • '));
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
  const n = pendingCount();
  setText($('selCount'), plural('t.pending', n));
  show($('clearSel'), n > 0);
  $('clearSel').disabled = T.busy;
  $('addBtn').disabled = !(T.trusted && n > 0 && S.steam && !T.busy && S.user > 0);
  if ($('review').open) renderReview();
}

// Ordem do desbloqueio gradual: como listado, das mais comuns às mais raras, ou seguindo um guia colado.
function dripOrder(unlocks) {
  const mode = $('dripOrder').value;
  if (mode === 'common' && T.rarity) {
    return [...unlocks].sort((a, b) => (percent(b) || 0) - (percent(a) || 0)).map((a) => a.id);
  }
  if (mode === 'guide') {
    const lines = $('dripGuide').value.split('\n').map(normalize).filter(Boolean);
    const rank = (a) => {
      const keys = [normalize(a.title), normalize(a.id)];
      const i = lines.findIndex((l) => keys.includes(l) || (l.length > 3 && keys[0].includes(l)));
      return i < 0 ? lines.length : i;
    };
    return [...unlocks].sort((a, b) => rank(a) - rank(b)).map((a) => a.id);
  }
  return unlocks.map((a) => a.id);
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
  const unlocks = changed.filter((a) => !a.earned);
  group(t('confirm.unlock'), 'trophy', unlocks.map((a) => a.title));
  group(t('confirm.lock'), 'lock', changed.filter((a) => a.earned).map((a) => a.title));
  group(
    t('confirm.stats'),
    'chevron',
    T.stats.filter((r) => has(T.edits, r.id)).map((r) => `${r.title}: ${number(r, r.value)} → ${T.edits[r.id]}`)
  );
  show($('gradual'), unlocks.length > 0);
  show($('dripOpts'), $('dripOn').checked);
  show($('dripGuide'), $('dripOrder').value === 'guide');
  $('reviewSend').disabled = T.busy || !S.steam || count === 0;
}

renderers[1] = renderTrophies;

inits.push(() => {
  bindSearch($('gameQuery'), 'gameQuery');
  bindSearch($('awardQuery'), 'awardQuery');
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
  $('awardSort').addEventListener('change', () => {
    ui.awardSort = Number($('awardSort').value);
    render();
  });
  delegate($('gameList'), '.game-row', (id) => api.call('choose', Number(id)));
  delegate($('awardList'), '.award-row', (id) => api.call('flip', id));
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
  $('queryBtn').addEventListener('click', () => api.call('request', 'query'));
  $('undoBtn').addEventListener('click', () => api.call('undo'));
  $('exportBtn').addEventListener('click', () => api.call('exportState'));
  $('importBtn').addEventListener('click', () => api.call('importState'));
  const compare = () => {
    if ($('friendInput').value.trim()) api.call('compare', $('friendInput').value);
  };
  $('friendBtn').addEventListener('click', compare);
  $('friendInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') compare();
  });
  $('friendClear').addEventListener('click', () => api.call('clearFriend'));
  $('dripCancel').addEventListener('click', () => api.call('cancelDrip'));
  $('clearSel').addEventListener('click', () => api.call('clearSelection'));
  $('addBtn').addEventListener('click', () => {
    $('dripOn').checked = false;
    renderReview();
    $('review').showModal();
  });
  for (const id of ['dripOn', 'dripOrder']) $(id).addEventListener('change', renderReview);
  $('reviewCancel').addEventListener('click', () => $('review').close());
  $('reviewSend').addEventListener('click', () => {
    const unlocks = T.rows.filter((a) => !a.protected && !a.earned && desired(a));
    const options = {};
    if ($('dripOn').checked && unlocks.length > 0) {
      options.drip = {
        hours: Number($('dripHours').value) || 24,
        minHours: Number($('dripMin').value) || 0,
        order: dripOrder(unlocks),
      };
    }
    $('review').close();
    api.call('request', 'store', options);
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
    api.call('request', 'reset', { achievements: $('resetAch').checked });
  });
});
