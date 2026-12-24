const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const folder = path.join(__dirname, '../src/page');
const files = fs.readdirSync(folder).filter(f => f.endsWith('.js'));
const text = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(folder, f), 'utf8')]));

test('no part of the page takes the name of another, and none calls a name that is not there', () => {
  const core = text['app.js'].slice(text['app.js'].lastIndexOf('\n  return {'));
  const names = [...core.matchAll(/^ {4}(?:async )?([\w$]+)(?=[,:(])/gm)].map(m => m[1]);
  assert.ok(names.includes('change') && names.includes('ask') && names.length > 25);
  for (const f of files) for (const m of text[f].matchAll(/^APP\.(\w+) = /gm)) names.push(m[1]);
  assert.deepEqual(
    names.filter((n, i) => names.indexOf(n) !== i),
    [],
  );
  for (const f of files)
    for (const m of text[f].matchAll(/\bAPP\.([\w$]+)/g)) assert.ok(names.includes(m[1]), `${f} uses APP.${m[1]}`);
});
