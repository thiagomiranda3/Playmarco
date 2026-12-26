'use strict';
// Teste da interface: abre o aplicativo sobre uma instalação Steam falsa,
// percorre todas as telas e confere que nada quebra. Usado no CI nos três sistemas.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { makeFixture } = require('./fixture');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playmarco-ui-'));
makeFixture(dir);
const electron = require('electron');
const args = ['.', '--selftest', '--idioma', 'en'];
if (process.platform === 'linux') args.push('--no-sandbox', '--disable-gpu');
if (process.env.UI_SHOT) args.push('--shot', process.env.UI_SHOT);
const result = spawnSync(electron, args, {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, METAS_STEAM_DIR: dir, ELECTRON_ENABLE_LOGGING: '1' },
  encoding: 'utf8',
  timeout: 90000,
});
fs.rmSync(dir, { recursive: true, force: true });
const output = `${result.stdout || ''}`;
process.stdout.write(output.split('\n').filter((l) => /selftest|console:|exception|page |list|dialog|palette|catalog|untranslated|timeout/.test(l)).join('\n') + '\n');
if (result.status !== 0 || !/UI selftest OK/.test(output)) {
  process.stderr.write(`UI test failed (exit ${result.status}${result.error ? `, ${result.error.message}` : ''})\n${result.stderr || ''}\n`);
  process.exit(1);
}
