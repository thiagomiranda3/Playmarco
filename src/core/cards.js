'use strict';
// Cartas colecionáveis: lê a página de insígnias da conta (sessão web da Steam)
// para saber quantas cartas ainda podem cair em cada jogo.
const BADGES = 'https://steamcommunity.com/my/badges/';

// Extrai { AppID: cartas restantes } do HTML de uma página de insígnias (em inglês).
function parseBadges(html) {
  const out = {};
  for (const block of String(html).split('<div class="badge_row').slice(1)) {
    const app = block.match(/\/gamecards\/(\d+)/);
    if (!app) continue;
    const drops = block.match(/progress_info_bold">\s*(\d+)\s+card drops? remaining/i);
    if (drops) out[Number(app[1])] = Number(drops[1]);
    else if (/progress_info_bold">\s*No card drops remaining/i.test(block)) out[Number(app[1])] = 0;
  }
  return out;
}

function pageCount(html) {
  let max = 1;
  for (const m of String(html).matchAll(/[?&]p=(\d+)/g)) max = Math.max(max, Number(m[1]));
  return Math.min(max, 60);
}

class Cards {
  // options: model, fetchPage(url) -> { url, text } | null, testing, onChange()
  constructor(options) {
    this.model = options.model;
    this.fetchPage = options.fetchPage;
    this.testing = !!options.testing;
    this.onChange = options.onChange || (() => {});
    this.logged = null; // null = ainda não verificado
    this.busy = false;
    this.error = '';
    this.checkedAt = 0;
    this.drops = {};
    this.timer = setInterval(() => this.tick(), 60000);
    if (this.timer.unref) this.timer.unref();
  }
  // Com jogos na fila de cartas, confere de novo a cada dez minutos.
  tick() {
    if (this.model.plan.cards.length > 0 && Date.now() - this.checkedAt > 600000) this.refresh();
  }
  async refresh() {
    if (this.testing || this.busy) return;
    this.busy = true;
    this.error = '';
    this.onChange();
    try {
      const first = await this.fetchPage(`${BADGES}?l=english&p=1`);
      if (!first) {
        this.error = 'c.failed';
      } else if (/\/login/.test(first.url) || !/badge_row|badges_sheet|profile_small_header/.test(first.text)) {
        this.logged = false;
      } else {
        this.logged = true;
        const drops = parseBadges(first.text);
        const pages = pageCount(first.text);
        for (let p = 2; p <= pages; p++) {
          const page = await this.fetchPage(`${BADGES}?l=english&p=${p}`);
          if (page) Object.assign(drops, parseBadges(page.text));
        }
        this.drops = drops;
        this.checkedAt = Date.now();
        // Jogos sem linha na página não têm mais cartas a cair.
        const left = {};
        for (const id of this.model.plan.cards) left[id] = drops[id] || 0;
        this.model.cardsLeft = { ...drops, ...left };
      }
    } catch {
      this.error = 'c.failed';
    }
    this.busy = false;
    this.onChange();
  }
  loggedOut() {
    this.logged = false;
    this.drops = {};
    this.model.cardsLeft = {};
    this.onChange();
  }
  snapshot() {
    const list = Object.entries(this.drops)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => ({ id: Number(id), remaining: n }));
    return { logged: this.logged, busy: this.busy, error: this.error, checkedAt: this.checkedAt, list };
  }
}

module.exports = { Cards, parseBadges, pageCount };
