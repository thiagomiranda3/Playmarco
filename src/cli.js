'use strict';
// Linha de comando do Playmarco. Usa o mesmo núcleo do aplicativo, sem janela.
//   node src/cli.js <comando>        (desenvolvimento)
//   Playmarco --cli <comando>        (aplicativo instalado)
const path = require('path');
const steam = require('./core/steam');
const { Config, defaultDir } = require('./core/config');
const { Web } = require('./core/web');
const { Model, Trophies } = require('./core/model');

const HELP = `Playmarco command line

  status                         account, Steam state and your goals
  list [text]                    games in the library (filter by name or AppID)
  goal <appid> <hours>           set a total-hours goal ("+10" adds to current time)
  run [appid ...]                run the given goals (or every ready one) until done
  achievements <appid> [--query] list achievements (local cache, or live with --query)
  stats <appid> [--query]        list statistics
  unlock <appid> <id ...> --yes  unlock achievements
  lock <appid> <id ...> --yes    lock achievements
  stat <appid> <name> <value> --yes   set a statistic

Changes are only sent to Steam when --yes is given.`;

const hours = (s) => `${(Math.max(0, s || 0) / 3600).toFixed(1)} h`;

async function run(argv, options) {
  const out = (options && options.out) || ((line) => process.stdout.write(line + '\n'));
  const dir = (options && options.storageDir) || defaultDir();
  const args = argv.filter((a) => !a.startsWith('--'));
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const [command, ...rest] = args;
  if (!command || command === 'help' || flags.has('--help')) {
    out(HELP);
    return 0;
  }
  const config = new Config(path.join(dir, 'settings.json'));
  const model = new Model({ storageDir: dir, config, web: new Web(path.join(dir, 'cache')), passive: true });
  const trophies = new Trophies({ model, lang: config.get('language') || 'en' });
  const done = async (code) => {
    await model.quit();
    return code;
  };
  const game = (text) => {
    const id = steam.toID(text);
    const g = id === null ? null : model.byID.get(id);
    if (!g) out(`Unknown AppID: ${text}`);
    return g;
  };
  // Espera uma consulta ou gravação terminar.
  const settle = () =>
    new Promise((resolve) => {
      const check = () => (trophies.busy ? setTimeout(check, 200) : resolve());
      setTimeout(check, 200);
    });
  const text = (m) => (m ? [m.code, ...Object.values(m.params || {})].join(' ') : '');
  await model.clients();

  if (command === 'status') {
    out(`Account: ${model.user || 'none'}   Steam: ${model.steam ? 'running' : 'closed'}   Games: ${model.games.length}`);
    for (const g of model.selected) {
      const goal = model.goal(g.id);
      out(`  ${String(g.id).padEnd(9)} ${hours(model.time(g.id)).padStart(9)} / ${goal ? hours(goal) : '   -'}  ${g.name}`);
    }
    return done(0);
  }
  if (command === 'list') {
    const q = steam.normalize(rest.join(' '));
    for (const g of model.games.filter((x) => steam.matches(x, q))) {
      out(`${String(g.id).padEnd(9)} ${hours(model.saved[g.id]).padStart(9)}  ${g.name}`);
    }
    return done(0);
  }
  if (command === 'goal') {
    const g = game(rest[0]);
    if (!g || rest[1] === undefined) return done(2);
    if (!model.plan.selected.includes(g.id)) model.toggle(g.id);
    if (!model.editRelative(g.id, rest[1])) model.edit(g.id, rest[1]);
    const goal = model.goal(g.id);
    out(goal ? `${g.name}: goal ${hours(goal)}` : `Invalid hours: ${rest[1]}`);
    return done(goal ? 0 : 2);
  }
  if (command === 'run') {
    const ids = rest.length > 0 ? rest.map(steam.toID).filter((v) => v !== null) : model.ready.map((g) => g.id);
    if (!model.steam) {
      out('Steam is not running.');
      return done(1);
    }
    model.passive = false;
    model.plan.wanted = [];
    model.plan.cards = [];
    await model.start(ids);
    if (model.plan.wanted.length === 0) {
      out('Nothing to run: set a goal above the current playtime first.');
      return done(1);
    }
    let stop = false;
    process.once('SIGINT', () => {
      stop = true;
    });
    let last = 0;
    while (!stop && model.plan.wanted.length > 0) {
      await new Promise((r) => setTimeout(r, 1000));
      if (Date.now() - last < 30000) continue;
      last = Date.now();
      for (const id of model.plan.wanted) {
        const g = model.byID.get(id);
        out(`${model.stateOf(id).padEnd(10)} ${hours(model.time(id))} / ${hours(model.goal(id))}  ${g ? g.name : id}`);
      }
      if (model.holdReason) out(`waiting: ${model.holdReason}`);
    }
    out(stop ? 'Stopped.' : 'All goals reached.');
    return done(0);
  }
  if (['achievements', 'stats', 'unlock', 'lock', 'stat'].includes(command)) {
    const g = game(rest[0]);
    if (!g) return done(2);
    trophies.choose(g.id);
    if (flags.has('--query') || !['achievements', 'stats'].includes(command)) {
      if (!model.steam) {
        out('Steam is not running.');
        return done(1);
      }
      trophies.request('query');
      await settle();
      if (!trophies.trusted) {
        out(`Steam query failed: ${text(trophies.notice)}`);
        return done(1);
      }
    }
    if (command === 'achievements') {
      for (const r of trophies.rows) {
        out(`${r.earned ? '[x]' : '[ ]'}${r.protected ? ' (protected)' : ''} ${r.id.padEnd(28)} ${r.title}`);
      }
      return done(0);
    }
    if (command === 'stats') {
      for (const r of trophies.stats) out(`${r.id.padEnd(32)} ${String(r.value).padStart(12)}  ${r.title}`);
      return done(0);
    }
    if (command === 'stat') {
      trophies.editStat(String(rest[1]), String(rest[2]));
      if (!trophies.edits.has(String(rest[1]))) {
        out('Nothing to change (unknown, protected or already at that value).');
        return done(2);
      }
    } else {
      trophies.mark(command, rest.slice(1));
      if (trophies.changes.size === 0) {
        out('Nothing to change (unknown, protected or already in that state).');
        return done(2);
      }
    }
    for (const [id, want] of trophies.changes) out(`${want ? 'unlock' : 'lock  '} ${id}`);
    for (const [id, value] of trophies.edits) out(`set    ${id} = ${value}`);
    if (!flags.has('--yes')) {
      out('Dry run. Add --yes to send these changes to Steam.');
      return done(0);
    }
    trophies.request('store');
    await settle();
    out(`${trophies.success ? 'Stored' : 'Not confirmed'}: ${text(trophies.notice)}`);
    return done(trophies.success ? 0 : 1);
  }
  out(`Unknown command: ${command}\n\n${HELP}`);
  return done(2);
}

module.exports = { run };

if (require.main === module) {
  run(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      process.stderr.write(String((e && e.message) || e) + '\n');
      process.exit(1);
    }
  );
}
