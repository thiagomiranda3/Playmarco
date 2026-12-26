'use strict';
/* global api, $, el, t, icon, setText, show, when, picture, syncList, short, stateLabel, renderers, inits, render,
   ui, S, T, C, A, byID, games, lang, setPage */
// Abas de cartas, painel, atividade e ajustes.

// ---------- Cartas ----------
const cardRows = new Map();
function createCardRow(item) {
  const d = el('div', 'item card-row');
  const art = d.appendChild(el('span', 'art'));
  picture(art, `metas://cover/${item.id}`, 'cards');
  const names = d.appendChild(el('span', 'names'));
  d.$name = names.appendChild(el('span', 'name'));
  d.$sub = names.appendChild(el('span', 'sub'));
  d.$button = d.appendChild(el('button', 'native'));
  d.$button.onclick = () => api.call('setCards', item.id, !S.cards.includes(item.id));
  return d;
}
function updateCardRow(d, item) {
  const g = byID.get(item.id);
  const farming = S.cards.includes(item.id);
  const state = S.states[item.id] || '';
  setText(d.$name, g ? g.name : `AppID ${item.id}`);
  const parts = [t(item.remaining === 1 ? 'c.drops.one' : 'c.drops.other', { n: item.remaining })];
  if (state) parts.push(stateLabel(item.id));
  setText(d.$sub, parts.join(' • '));
  d.$sub.className = `sub ${state === 'running' || state === 'connecting' ? 'mint' : 'muted'}`;
  d.classList.toggle('on', farming);
  setText(d.$button, t(farming ? 'c.stop' : 'c.farm'));
  d.$button.disabled = !g;
}
renderers[2] = () => {
  const list = C.list.slice().sort((a, b) => b.remaining - a.remaining);
  const logged = C.logged === true;
  show($('cardsSpin'), C.busy);
  show($('cardsLogin'), !logged);
  show($('cardsLogout'), logged);
  show($('cardsRefresh'), logged);
  $('cardsRefresh').disabled = C.busy;
  const farmable = list.filter((i) => byID.has(i.id) && !S.cards.includes(i.id));
  show($('cardsAll'), logged && farmable.length > 0);
  setText(
    $('cardsNote'),
    C.error ? t(C.error) : C.checkedAt ? t('c.checked', { time: when(C.checkedAt) }) : ''
  );
  $('cardsNote').className = `small ${C.error ? 'orange' : 'muted'}`;
  const empty = $('cardsEmpty');
  show(empty, list.length === 0);
  setText(empty, t(C.logged === false ? 'c.needLogin' : C.logged === null ? 'c.unknown' : 'c.none'));
  show($('cardsList'), list.length > 0);
  syncList($('cardsList'), cardRows, list, createCardRow, updateCardRow);
};
renderers.enter2 = () => {
  if (C.logged === null && !C.busy) api.call('cardsRefresh');
};

// ---------- Painel ----------
let overviewData = null;
function tile(box, value, label) {
  const d = box.appendChild(el('div', 'tile'));
  d.appendChild(el('strong', '', value));
  d.appendChild(el('span', 'muted small', label));
}
function progressRow(box, id, text, ratio, onClick) {
  const g = byID.get(id);
  if (!g) return;
  const b = box.appendChild(el('button', 'item over-row'));
  const art = b.appendChild(el('span', 'art'));
  picture(art, `metas://cover/${id}`, 'controller');
  const names = b.appendChild(el('span', 'names'));
  names.appendChild(el('span', 'name', g.name));
  names.appendChild(el('span', 'sub muted', text));
  const bar = names.appendChild(el('span', 'bar'));
  bar.appendChild(el('span')).style.width = `${Math.min(1, ratio) * 100}%`;
  b.onclick = onClick;
}
renderers[3] = () => {
  const tiles = $('tiles');
  tiles.textContent = '';
  const times = Object.entries(S.saved).filter(([id]) => byID.has(Number(id)));
  const totalTime = times.reduce((sum, [, v]) => sum + v, 0);
  tile(tiles, short(totalTime), t('o.totalTime'));
  tile(tiles, String(times.filter(([, v]) => v > 0).length), t('o.played'));
  const rows = overviewData || [];
  const earned = rows.reduce((s, r) => s + r.earned, 0);
  const total = rows.reduce((s, r) => s + r.total, 0);
  tile(tiles, overviewData ? `${earned} / ${total}` : '…', t('o.achievements'));
  tile(tiles, overviewData ? String(rows.filter((r) => r.earned === r.total).length) : '…', t('o.perfect'));
  tile(tiles, String(Object.keys(S.active).length), t('o.running'));

  const almost = rows
    .filter((r) => r.earned < r.total && r.earned / r.total >= 0.5)
    .sort((a, b) => b.earned / b.total - a.earned / a.total)
    .slice(0, 12);
  const box = $('almostList');
  box.textContent = '';
  show($('almostEmpty'), overviewData !== null && almost.length === 0);
  for (const r of almost) {
    const pct = Math.round((r.earned / r.total) * 100);
    progressRow(box, r.id, t('o.progress', { a: r.earned, b: r.total, p: pct }), r.earned / r.total, () => {
      api.call('choose', r.id);
      setPage(1);
    });
  }
  const played = $('playedList');
  played.textContent = '';
  const top = times.sort((a, b) => b[1] - a[1]).slice(0, 12);
  const max = top.length > 0 ? top[0][1] : 1;
  for (const [id, v] of top) progressRow(played, Number(id), short(v), v / max, () => {
    ui.query = String(id);
    $('query').value = ui.query;
    setPage(0);
  });
};
renderers.enter3 = () => {
  api.overview().then((rows) => {
    overviewData = rows;
    if (ui.page === 3) render();
  });
};

// ---------- Atividade ----------
let logData = [];
let logRev = -1;
function logText(e) {
  const params = { ...e, name: e.name || (e.id ? `AppID ${e.id}` : '') };
  if (e.reason) params.reason = t(e.reason);
  if (e.type === 'awards.store' || e.type === 'awards.reset') {
    return t(e.ok ? `log.${e.type}` : 'log.awards.failed', params);
  }
  return t(`log.${e.type}`, params);
}
function loadLog() {
  logRev = S.logRev;
  api.log().then((list) => {
    logData = list;
    if (ui.page === 4) render();
  });
}
renderers[4] = () => {
  if (S.logRev !== logRev) loadLog();
  const box = $('logList');
  box.textContent = '';
  show($('logEmpty'), logData.length === 0);
  show(box, logData.length > 0);
  $('logExport').disabled = logData.length === 0;
  $('logClear').disabled = logData.length === 0;
  for (const e of logData.slice().reverse()) {
    const row = box.appendChild(el('div', 'log-row'));
    row.appendChild(el('span', 'muted digits', when(e.t)));
    const bad = e.type === 'session.error' || e.type === 'session.retry' || e.ok === false;
    row.appendChild(el('span', bad ? 'orange' : '', logText(e)));
  }
};
renderers.enter4 = loadLog;

// ---------- Ajustes ----------
function renderSettings() {
  const c = A.config;
  for (const n of document.querySelectorAll('[data-config]')) {
    const key = n.dataset.config;
    if (document.activeElement === n) continue;
    if (n.type === 'checkbox') n.checked = !!c[key];
    else if (n.type === 'password') {
      n.value = '';
      n.placeholder = c[key] ? t('set.saved') : '';
    } else if (String(n.value) !== String(c[key])) n.value = c[key];
  }
  $('lang').value = lang;
  const account = $('account');
  const key = S.accounts.map((a) => a.id + a.name).join();
  if (account.dataset.key !== key) {
    account.dataset.key = key;
    account.textContent = '';
    for (const a of S.accounts) account.appendChild(el('option', '', `${a.name} (${a.id})`)).value = a.id;
  }
  account.value = String(S.user);
  account.disabled = S.accounts.length < 2;
  setText($('versionText'), t('up.version', { version: A.version }) + (A.update ? ` • ${t('up.available', { version: A.update.version })}` : ''));
  show($('importSpin'), S.importing);
  $('importOwned').disabled = S.importing || !c.webApiKey;
  const info = $('remoteInfo');
  if (A.remoteError) {
    setText(info, t(A.remoteError));
    info.className = 'small orange';
  } else if (c.remote && A.addresses.length > 0) {
    setText(info, `${t('set.remoteAt')} ${A.addresses.join('  ')}`);
    info.className = 'small mint selectable';
  } else {
    setText(info, '');
  }
}
renderers[5] = renderSettings;

inits.push(() => {
  $('cardsLogin').addEventListener('click', () => api.call('cardsLogin'));
  $('cardsLogout').addEventListener('click', () => api.call('cardsLogout'));
  $('cardsRefresh').addEventListener('click', () => api.call('cardsRefresh'));
  $('cardsAll').addEventListener('click', () => {
    for (const i of C.list) if (byID.has(i.id) && !S.cards.includes(i.id)) api.call('setCards', i.id, true);
  });
  $('logExport').addEventListener('click', () => api.call('exportLog'));
  $('logClear').addEventListener('click', () => api.call('clearLog'));

  for (const n of document.querySelectorAll('[data-config]')) {
    const key = n.dataset.config;
    n.addEventListener('change', () => {
      if (n.type === 'checkbox') api.call('setConfig', key, n.checked);
      else if (n.type === 'number') api.call('setConfig', key, Number(n.value));
      else if (n.type === 'password') {
        api.call('setConfig', key, n.value);
        n.value = '';
        n.blur();
      } else api.call('setConfig', key, n.value);
    });
  }
  $('lang').addEventListener('change', () => api.call('setLanguage', $('lang').value));
  $('account').addEventListener('change', () => api.call('setAccount', Number($('account').value)));
  $('updateNow').addEventListener('click', () => api.call('checkUpdate'));
  $('apiKeyLink').addEventListener('click', () => api.call('open', 'apikey'));
  $('importOwned').addEventListener('click', () => api.call('importOwned'));
});
