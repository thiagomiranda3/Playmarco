'use strict';
// Desbloqueio gradual: espalha conquistas ao longo do tempo, uma por vez.
const { runHelper } = require('./model');

class Drip {
  // options: model, trophies, testing
  constructor(options) {
    this.model = options.model;
    this.trophies = options.trophies;
    this.testing = !!options.testing;
    this.running = false;
    this.timer = setInterval(() => this.tick(), 5000);
    if (this.timer.unref) this.timer.unref();
  }
  get plan() {
    return this.model.plan.drip;
  }
  // Agenda os desbloqueios. options: { hours, order: [ids], minHours }.
  // Os horários são sorteados dentro do período e seguem a ordem pedida.
  schedule(app, ids, options) {
    const hours = Math.min(24 * 60, Math.max(0.1, Number(options.hours) || 1));
    const order = Array.isArray(options.order) ? options.order.map(String) : [];
    const rank = (id) => {
      const i = order.indexOf(id);
      return i < 0 ? order.length : i;
    };
    const sorted = [...new Set(ids.map(String))].sort((a, b) => rank(a) - rank(b));
    const span = hours * 3600000;
    const now = Date.now();
    const points = sorted.map(() => now + 60000 + Math.random() * span).sort((a, b) => a - b);
    const previous = (this.plan[app] || { items: [] }).items.filter((i) => !sorted.includes(i.id));
    this.plan[app] = {
      items: previous.concat(sorted.map((id, i) => ({ id, due: Math.round(points[i]) }))).sort((a, b) => a.due - b.due),
      minHours: Math.max(0, Number(options.minHours) || 0),
    };
    this.model.persist();
    this.model.log('drip.scheduled', { id: Number(app), count: sorted.length, hours });
    return sorted.length;
  }
  cancel(app) {
    if (!this.plan[app]) return;
    delete this.plan[app];
    this.model.persist();
    this.trophies.onChange();
  }
  // Fila de um jogo para a interface: quantidade, próximo horário e condição de horas.
  queue(app) {
    const d = this.plan[app];
    if (!d || d.items.length === 0) return null;
    return { count: d.items.length, next: d.items[0].due, minHours: d.minHours, ids: d.items.map((i) => i.id) };
  }
  tick() {
    const m = this.model;
    if (this.testing || this.running || !m.steam || m.user === 0) return;
    const now = Date.now();
    for (const [app, d] of Object.entries(this.plan)) {
      const id = Number(app);
      const item = d.items[0];
      if (!item) {
        delete this.plan[app];
        continue;
      }
      if (item.due > now) continue;
      if (d.minHours > 0 && m.time(id) < d.minHours * 3600) continue;
      if (this.trophies.busy && this.trophies.game && this.trophies.game.id === id) continue;
      this.unlock(id, d, item);
      return;
    }
  }
  unlock(app, d, item) {
    let pending;
    try {
      pending = runHelper(
        ['--conquistas', String(app), String(this.model.user), String(process.pid)],
        app,
        { 'selecao.json': { unlock: [item.id], lock: [], stats: {}, reset: null } },
        { METAS_LANG: this.trophies.lang },
        45000
      );
    } catch {
      item.due = Date.now() + 300000;
      return;
    }
    this.running = true;
    pending.then((reply) => {
      this.running = false;
      const code = reply && reply.message && reply.message.code;
      const row = reply && Array.isArray(reply.rows) ? reply.rows.find((r) => r.id === item.id) : null;
      // Sai da fila quando foi confirmada, já estava obtida ou não existe mais.
      if ((reply && reply.confirmed) || (row && (row.earned || row.protected)) || (reply && reply.rows.length > 0 && !row)) {
        d.items = d.items.filter((i) => i !== item);
        if (d.items.length === 0) delete this.plan[app];
        this.model.log('drip.unlock', { id: app, award: row ? row.title : item.id, ok: !!(reply && reply.confirmed) });
      } else {
        item.due = Date.now() + 300000;
        if (!item.failed) {
          item.failed = true;
          this.model.log('drip.retry', { id: app, award: item.id, reason: code || 't.aborted' });
        }
      }
      this.model.persist();
      this.trophies.absorb(app, reply);
      this.trophies.onChange();
    });
  }
}

module.exports = { Drip };
