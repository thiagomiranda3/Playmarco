'use strict';
// Teste do núcleo: busca, biblioteca, metas, funções da biblioteca Steam e duas sessões simuladas.
// Nada é enviado à Steam: a API é apenas carregada e as sessões rodam em modo de ensaio.
const assert = require('assert');
const steam = require('../src/core/steam');
const { Run } = require('../src/core/model');
const { Session, SteamAwards } = require('../src/core/steamapi');

(async () => {
  assert.strictEqual(steam.target('1,5'), 5400);
  assert.strictEqual(steam.target('2.25'), 8100);
  for (const bad of ['0', '-1', 'abc', '', '1.2345']) assert.strictEqual(steam.target(bad), null);
  assert.strictEqual(steam.normalize('dArK sôuls™: II'), 'darksoulstmii');

  // Estatísticas: inteiros, decimais, limite de 32 bits, só incremento e protegidas.
  const int = { kind: 'int', value: 5, incrementOnly: true, protected: false };
  assert.strictEqual(steam.parseStat(int, '7'), 7);
  assert.strictEqual(steam.parseStat(int, '3'), null);
  assert.strictEqual(steam.parseStat(int, '1.5'), null);
  assert.strictEqual(steam.parseStat({ ...int, incrementOnly: false }, '-2147483649'), null);
  assert.strictEqual(steam.parseStat({ ...int, protected: true }, '9'), null);
  assert.strictEqual(steam.parseStat({ kind: 'float', value: 0 }, '1,5'), 1.5);
  assert.strictEqual(steam.parseStat({ kind: 'float', value: 0 }, 'abc'), null);

  // Alterações pendentes de conquistas: desbloquear, bloquear, inverter; protegidas ficam de fora.
  const { Trophies } = require('../src/core/model');
  const tr = new Trophies({ model: { byID: new Map(), user: 1 } });
  tr.trusted = true;
  tr.rows = [
    { id: 'a', earned: false, protected: false },
    { id: 'b', earned: true, protected: false },
    { id: 'c', earned: false, protected: true },
  ];
  const all = ['a', 'b', 'c'];
  tr.mark('unlock', all);
  assert.deepStrictEqual([...tr.changes], [['a', true]]);
  tr.mark('lock', all);
  assert.deepStrictEqual([...tr.changes], [['b', false]]);
  tr.mark('invert', all);
  assert.deepStrictEqual([...tr.changes].sort(), [['a', true]]);
  tr.flip('a');
  tr.flip('c');
  assert.strictEqual(tr.changes.size, 0);
  tr.flip('b');
  tr.rows[1].earned = false;
  tr.prune();
  assert.strictEqual(tr.changes.size, 0);

  const account = steam.accountIDs()[0] || 0;
  const list = steam.catalog();
  const values = steam.times(account);
  console.log('Steam:', steam.root);
  if (!account || list.length === 0) {
    console.log('Steam não encontrada neste computador: testes da biblioteca ignorados.');
  } else {
    assert(list.length > 100 && Object.keys(values).length > 0);
    const played = list.filter((g) => values[g.id] > 0);
    const sample = played[0] || list[0];
    assert(list.filter((g) => steam.matches(g, steam.normalize(sample.name.toUpperCase()))).some((g) => g.id === sample.id));
    assert(list.filter((g) => steam.matches(g, String(sample.id))).some((g) => g.id === sample.id));
    for (const g of played.slice(0, 40)) {
      const rows = steam.localAwards(g.id, account, 'pt-BR');
      if (!rows) continue;
      for (const stat of steam.localStats(g.id, account, 'en') || []) {
        assert(['int', 'float', 'rate'].includes(stat.kind) && Number.isFinite(stat.value));
      }
      const allowed = steam.eligible(rows, new Set(rows.map((r) => r.id)));
      assert(allowed.every((r) => !r.earned && !r.protected));
    }
    const first = played.find((g) => (steam.localAwards(g.id, account, 'en') || []).length > 0);
    if (first) {
      const rows = steam.localAwards(first.id, account, 'en');
      console.log(first.name, '-', rows.length, 'conquistas,', rows.filter((r) => r.earned).length, 'obtidas');
    }
    console.log(list.length, 'jogos,', Object.keys(values).length, 'tempos');
  }

  const a = list[0] ? list[0].id : 480;
  const b = list[1] ? list[1].id : 481;
  const first = new Run(a, account || 1, 0, 2, true);
  const second = new Run(b, account || 1, 0, 9, true);
  if ([...steam.apiLibraries()].length > 0) {
    const old = process.cwd();
    process.chdir(first.folder);
    const api = new Session(a);
    api.start(account, true);
    new SteamAwards(api);
    process.chdir(old);
    console.log('Biblioteca da Steam carregada e compatível.');
  } else {
    console.log('Biblioteca da API da Steam não encontrada: carga ignorada.');
  }
  assert.strictEqual(await first.exited, 0);
  assert.strictEqual(first.estimate(), 2);
  assert(second.running);
  second.stop();
  assert.strictEqual(await second.exited, 2);
  first.dispose();
  second.dispose();
  console.log('OK');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
