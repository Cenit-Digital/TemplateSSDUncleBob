import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { selectScope } from '../ci-scope.mjs';

const config = {
  version: 1, smoke: ['test_smoke.py'], sensitive: ['secrets/'],
  families: [
    { name: 'api', paths: ['src/api/', 'tests/test_api.py'], tests: ['test_api.py'] },
    { name: 'docs', paths: ['docs/'], tests: ['test_docs.py'] },
  ],
};
const select = (paths, extra = {}) => selectScope(config, paths, { event: 'pull_request', configPath: 'scripts/ci-map.json', ...extra });

test('PR cubierto combina humo fijo y todas las familias afectadas sin duplicados', () => {
  assert.deepEqual(select(['src/api/a.py', 'docs/a.md']), {
    mode: 'affected', reason: 'covered', tests: ['test_smoke.py', 'test_api.py', 'test_docs.py'], families: ['api', 'docs'],
  });
});
test('rutas sensibles fijas, adicionales y el propio mapa exigen suite completa', () => {
  for (const p of ['.github/workflows/a.yml', '.harness/a.mjs', 'scripts/verify.sh', 'harness.config.json', 'scripts/ci-map.json', 'secrets/a']) {
    assert.equal(select([p]).mode, 'full', p);
  }
});
test('desconocidos, diff vacío y rutas no canónicas exigen suite completa', () => {
  for (const paths of [[], ['unknown'], ['src/api/a.py', 'unknown'], ['../src/api/a.py'], ['/src/api/a.py'], ['src//api/a.py']]) {
    assert.equal(select(paths).mode, 'full', JSON.stringify(paths));
  }
});
test('push, nocturno y dispatch ejecutan suite completa aunque estén cubiertos', () => {
  for (const event of ['push', 'schedule', 'workflow_dispatch', 'pull_request_target', '']) assert.equal(select(['src/api/a.py'], { event }).mode, 'full');
});
test('mapas ausentes, vacíos o inválidos exigen suite completa', () => {
  for (const bad of [null, {}, { ...config, version: 2 }, { ...config, smoke: [] }, { ...config, families: [] }, { ...config, sensitive: ['../'] }, { ...config, families: [{ name: 'api', paths: ['src/'], tests: ['a;touch p'] }] }]) {
    assert.equal(selectScope(bad, ['src/api/a.py'], { event: 'pull_request' }).mode, 'full');
  }
});
test('el diff real incluye ruta borrada y destino de renombrado y falla cerrado sin base', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-scope-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'test@example.org'); git('config', 'user.name', 'test');
    fs.mkdirSync(path.join(dir, 'src/api'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/api/a.py'), 'a');
    fs.writeFileSync(path.join(dir, 'map.json'), JSON.stringify(config));
    git('add', '.'); git('commit', '-qm', 'base'); const base = git('rev-parse', 'HEAD');
    fs.renameSync(path.join(dir, 'src/api/a.py'), path.join(dir, 'unknown.py'));
    git('add', '-A'); git('commit', '-qm', 'move'); const head = git('rev-parse', 'HEAD');
    const run = (sha) => {
      const r = spawnSync(process.execPath, [path.resolve('.harness/ci-scope.mjs'), '--event', 'pull_request', '--base', sha, '--head', head, '--config', 'map.json'], { cwd: dir, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout);
    };
    assert.equal(run(base).mode, 'full');
    assert.equal(run('0'.repeat(40)).reason, 'unavailable-diff');
    fs.writeFileSync(path.join(dir, 'unknown.py'), 'b');
    git('add', '-A'); git('commit', '-qm', 'known base');
    const coveredBase = git('rev-parse', 'HEAD');
    fs.mkdirSync(path.join(dir, 'src/api'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/api/b.py'), 'b');
    git('add', '-A'); git('commit', '-qm', 'covered');
    const coveredHead = git('rev-parse', 'HEAD');
    const r = spawnSync(process.execPath, [path.resolve('.harness/ci-scope.mjs'), '--event', 'pull_request', '--base', coveredBase, '--head', coveredHead, '--config', 'map.json'], { cwd: dir, encoding: 'utf8' });
    assert.equal(JSON.parse(r.stdout).mode, 'affected');
    fs.symlinkSync('map.json', path.join(dir, 'linked.json'));
    const linked = spawnSync(process.execPath, [path.resolve('.harness/ci-scope.mjs'), '--event', 'pull_request', '--base', coveredBase, '--head', coveredHead, '--config', 'linked.json'], { cwd: dir, encoding: 'utf8' });
    assert.equal(JSON.parse(linked.stdout).reason, 'invalid-config');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
