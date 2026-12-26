'use strict';
/* global api, $, el, t, icon, setText, show, normalize, matches, inits, render, renderReview, setPage, boot,
   ui, S, T, C, A, games, byID */
// Paleta de comandos, atalhos de teclado, navegação por controle e autoteste.

// ---------- Paleta de comandos ----------
let paletteItems = [];
let paletteIndex = 0;

function commands() {
  const list = [];
  const add = (label, run, hint) => list.push({ label, run, hint: hint || '', search: normalize(label) });
  ['tab.hours', 'tab.awards', 'tab.cards', 'tab.overview', 'tab.activity', 'tab.settings'].forEach((k, i) =>
    add(t('pal.go', { name: t(k) }), () => setPage(i), `${i + 1}`)
  );
  add(t('goals.startSelected'), () => api.call('startReady'));
  add(t(S.suspended ? 'goals.resume' : 'goals.pauseAll'), () => api.call(S.suspended ? 'resume' : 'pauseAll'));
  add(t('menu.compact'), () => api.call('setCompact', !A.compact));
  add(t('header.reload'), () => api.call('reload'));
  add(t('t.query'), () => {
    setPage(1);
    api.call('request', 'query');
  });
  add(t('up.check'), () => api.call('checkUpdate'));
  for (const theme of ['dark', 'light', 'system']) {
    add(`${t('set.theme')}: ${t(`set.theme.${theme}`)}`, () => api.call('setConfig', 'theme', theme));
  }
  return list;
}
function paletteSearch(text) {
  const q = normalize(text);
  const items = commands().filter((c) => q === '' || c.search.includes(q));
  if (q.length >= 2) {
    for (const g of games.filter((x) => matches(x, q)).slice(0, 30)) {
      const chosen = S.selected.includes(g.id);
      items.push({
        label: g.name,
        hint: t(chosen ? 'pal.achievements' : 'pal.addGoal'),
        run: () => {
          if (chosen) {
            api.call('choose', g.id);
            setPage(1);
          } else {
            api.call('toggle', g.id);
            setPage(0);
          }
        },
      });
    }
  }
  return items.slice(0, 40);
}
function renderPalette() {
  const box = $('paletteList');
  box.textContent = '';
  paletteItems = paletteSearch($('paletteInput').value);
  paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1));
  paletteItems.forEach((item, i) => {
    const b = box.appendChild(el('button', `item pal-row${i === paletteIndex ? ' on' : ''}`));
    b.appendChild(el('span', 'grow', item.label));
    b.appendChild(el('span', 'muted small', item.hint));
    b.onclick = () => runPalette(i);
  });
  const current = box.children[paletteIndex];
  if (current) current.scrollIntoView({ block: 'nearest' });
}
function runPalette(i) {
  const item = paletteItems[i];
  $('palette').close();
  if (item) item.run();
}
function openPalette() {
  if ($('palette').open) return;
  $('paletteInput').value = '';
  paletteIndex = 0;
  renderPalette();
  $('palette').showModal();
  $('paletteInput').focus();
}

// ---------- Navegação por controle (Steam Deck e afins) ----------
const pad = { last: {}, timer: 0 };
function focusable() {
  const scope = document.querySelector('dialog[open]') || document.body;
  return [...scope.querySelectorAll('button, input, select, textarea')].filter(
    (n) => !n.disabled && n.offsetParent !== null
  );
}
// Move o foco para o elemento mais próximo na direção pedida.
function moveFocus(dx, dy) {
  const list = focusable();
  const from = document.activeElement && list.includes(document.activeElement) ? document.activeElement : null;
  if (!from) return list[0] && list[0].focus();
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const n of list) {
    if (n === from) continue;
    const r = n.getBoundingClientRect();
    const x = r.left + r.width / 2 - ax;
    const y = r.top + r.height / 2 - ay;
    const along = x * dx + y * dy;
    if (along <= 4) continue;
    const across = Math.abs(x * dy) + Math.abs(y * dx);
    const score = along + across * 3;
    if (score < bestScore) {
      bestScore = score;
      best = n;
    }
  }
  if (best) {
    best.focus();
    best.scrollIntoView({ block: 'nearest' });
  }
  return undefined;
}
function pollPad() {
  const gp = [...navigator.getGamepads()].find(Boolean);
  if (!gp) return;
  const now = {
    up: gp.buttons[12] && gp.buttons[12].pressed,
    down: gp.buttons[13] && gp.buttons[13].pressed,
    left: gp.buttons[14] && gp.buttons[14].pressed,
    right: gp.buttons[15] && gp.buttons[15].pressed,
    a: gp.buttons[0] && gp.buttons[0].pressed,
    b: gp.buttons[1] && gp.buttons[1].pressed,
    y: gp.buttons[3] && gp.buttons[3].pressed,
    lb: gp.buttons[4] && gp.buttons[4].pressed,
    rb: gp.buttons[5] && gp.buttons[5].pressed,
  };
  if (gp.axes[1] < -0.6) now.up = true;
  if (gp.axes[1] > 0.6) now.down = true;
  if (gp.axes[0] < -0.6) now.left = true;
  if (gp.axes[0] > 0.6) now.right = true;
  const hit = (k) => now[k] && !pad.last[k];
  if (hit('up')) moveFocus(0, -1);
  if (hit('down')) moveFocus(0, 1);
  if (hit('left')) moveFocus(-1, 0);
  if (hit('right')) moveFocus(1, 0);
  if (hit('a') && document.activeElement && document.activeElement !== document.body) document.activeElement.click();
  if (hit('b')) {
    const d = document.querySelector('dialog[open]');
    if (d) d.close();
    else if (document.activeElement) document.activeElement.blur();
  }
  if (hit('y')) openPalette();
  if (hit('lb')) setPage((ui.page + 5) % 6);
  if (hit('rb')) setPage((ui.page + 1) % 6);
  pad.last = now;
}

// ---------- Autoteste (usado no CI) ----------
// Percorre todas as telas e confere que cada uma desenha sem erro.
window.__selftest = async () => {
  const problems = [];
  const check = (ok, what) => {
    if (!ok) problems.push(what);
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    check(games.length > 0, 'catalog is empty');
    check(S.user !== 0, 'no account detected');
    for (let page = 0; page < 6; page++) {
      setPage(page);
      await wait(150);
      const visible = ['hours', 'awards', 'cardsPage', 'overview', 'activity', 'settings'].filter((id) => !$(id).hidden);
      check(visible.length === 1, `page ${page}: ${visible.length} sections visible`);
    }
    setPage(0);
    check($('libList').children.length > 0, 'library list is empty');
    const first = games[0];
    await api.call('toggle', first.id);
    await api.call('edit', first.id, '9999');
    await wait(300);
    check($('goalList').children.length > 0, 'goal card was not created');
    await api.call('choose', first.id);
    for (const g of games) {
      if (T.rows.length > 0) break;
      await api.call('choose', g.id);
      await wait(60);
    }
    setPage(1);
    await wait(300);
    check(!$('details').hidden, 'achievement details are hidden');
    if (T.rows.length > 0) {
      check($('awardList').children.length > 0, 'achievement list is empty');
      const free = T.rows.find((a) => !a.protected);
      if (free && T.trusted) {
        await api.call('flip', free.id);
        await wait(200);
        check(Object.keys(T.changes).length === 1, 'pending change was not registered');
        // O botão de gravar fica desabilitado sem a Steam aberta (caso do CI), então abre direto.
        renderReview();
        $('review').showModal();
        check($('review').open && $('reviewList').children.length > 0, 'review dialog is empty');
        $('review').close();
        await api.call('clearSelection');
      }
      if (T.stats.length > 0) {
        ui.sub = 1;
        render();
        check($('statList').children.length === T.stats.length, 'statistics list is incomplete');
      }
    }
    openPalette();
    check($('palette').open && $('paletteList').children.length > 5, 'command palette is empty');
    $('palette').close();
    const missing = [...document.querySelectorAll('[data-i18n]')].filter((n) => n.textContent === n.dataset.i18n);
    check(missing.length === 0, `untranslated: ${missing.slice(0, 5).map((n) => n.dataset.i18n).join(', ')}`);
    setPage(0);
  } catch (e) {
    problems.push(`exception: ${e && e.stack ? e.stack : e}`);
  }
  return problems;
};

inits.push((init) => {
  $('paletteBtn').addEventListener('click', openPalette);
  $('paletteInput').addEventListener('input', () => {
    paletteIndex = 0;
    renderPalette();
  });
  $('paletteInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = paletteItems.length || 1;
      paletteIndex = (paletteIndex + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      renderPalette();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runPalette(paletteIndex);
    }
  });
  api.on('command', (name) => {
    if (name === 'palette') openPalette();
  });
  // Atalhos: Ctrl/Cmd + 1–6 troca de aba, F busca, Enter inicia, ponto pausa ou retoma.
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (/^[1-6]$/.test(key)) {
      e.preventDefault();
      setPage(Number(key) - 1);
    } else if (key === 'f') {
      e.preventDefault();
      if (ui.page > 1) setPage(0);
      (ui.page === 1 ? $('gameQuery') : $('query')).focus();
    } else if (key === 'enter') {
      e.preventDefault();
      api.call('startReady');
    } else if (key === '.') {
      e.preventDefault();
      api.call(S.suspended ? 'resume' : 'pauseAll');
    }
  });
  window.addEventListener('gamepadconnected', () => {
    if (!pad.timer) pad.timer = setInterval(pollPad, 60);
  });
  if (init.compactPreview) api.call('setCompact', true);
});

boot();
