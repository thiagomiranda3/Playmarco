'use strict';
// Todos os idiomas precisam ter as mesmas chaves e os mesmos {marcadores} do inglês.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'locales');
const en = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8'));
const marks = (s) => (String(s).match(/\{[a-zA-Z]+\}/g) || []).sort().join();
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
assert(files.length >= 2, 'no translations found');
for (const file of files) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  assert.deepStrictEqual(Object.keys(data).sort(), Object.keys(en).sort(), `${file}: keys differ from en.json`);
  for (const key of Object.keys(en)) {
    assert(typeof data[key] === 'string' && data[key].trim() !== '', `${file}: ${key} is empty`);
    assert.strictEqual(marks(data[key]), marks(en[key]), `${file}: placeholders differ in ${key}`);
  }
}
console.log(`locales OK (${files.length} languages, ${Object.keys(en).length} keys)`);
