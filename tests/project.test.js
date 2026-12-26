// Konsistensi proyek: daftar berkas offline, kunci izin, dan aturan penulisan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { MODULES, MODULE_ACTIONS, DEFAULT_ROLES } from '../js/config/app.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const walk = dir => readdirSync(join(root, dir)).flatMap(name => {
  const path = join(dir, name);
  return statSync(join(root, path)).isDirectory() ? walk(path) : [path];
});
const read = path => readFileSync(join(root, path), 'utf8');

test('sw.js menyimpan semua berkas aplikasi untuk dipakai offline', () => {
  const box = { self: { addEventListener() {} } };
  vm.runInNewContext(`${read('sw.js')}\nglobalThis.shell = SHELL;`, box);
  const listed = [...box.shell].map(p => p.replace(/^\.\//, '')).sort();
  const actual = ['index.html', 'manifest.webmanifest', ...walk('css'), ...walk('js'), ...walk('fonts').filter(f => f.endsWith('.woff2'))]
    .map(p => relative(root, join(root, p))).sort();
  assert.deepEqual(listed, actual);
});

test('setiap pemeriksaan izin di aplikasi dan rules memakai modul dan aksi yang bisa diatur', () => {
  const sources = [read('firestore.rules'), ...walk('js').map(read)].join('\n');
  const checks = [...sources.matchAll(/\bcan\('([a-z_]+)'(?:,\s*'([a-z]+)')?\)/g)];
  assert.ok(checks.length > 50);
  for (const [, module, action = 'view'] of checks) {
    assert.ok(MODULES[module], `modul tidak dikenal: ${module}`);
    assert.ok(MODULE_ACTIONS[module].includes(action), `aksi ${module}.${action} tidak ada di matriks izin`);
  }
});

test('setiap role bawaan punya entri untuk semua modul', () => {
  for (const role of Object.values(DEFAULT_ROLES)) assert.deepEqual(Object.keys(role.permissions).sort(), Object.keys(MODULES).sort());
});

test('tidak ada tanda pisah panjang di kode, tampilan, dan dokumen', () => {
  const files = ['index.html', 'sw.js', 'manifest.webmanifest', 'firestore.rules', 'README.md',
    ...walk('js'), ...walk('css'), ...walk('docs'), ...walk('tools'), ...walk('tests')];
  for (const f of files) {
    const hit = read(f).split('\n').findIndex(line => /[\u2012-\u2015]/.test(line));
    assert.equal(hit, -1, `${f} baris ${hit + 1}`);
  }
});
