// doctor.test.mjs — Tests de .harness/doctor.mjs (estado del arnés en un repo, sin red) y de `bin/harness doctor`.
//
//   node --test .harness/test/doctor.test.mjs

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { diagnosticar } from '../doctor.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const MANIFEST = { template: ['.harness/riesgo.mjs', '.github/workflows/riesgo.yml', 'bin/'], executable: ['bin/run'], perfiles: { minimo: ['.harness/riesgo.mjs', '.github/workflows/riesgo.yml'] } };
const BASE = {
  '.harness/plantilla.json': '{"version":"v0.8.0","perfil":"completo"}',
  'harness.manifest.json': JSON.stringify(MANIFEST),
  '.harness/riesgo.mjs': '//',
  '.github/workflows/riesgo.yml': 'on: x',
  'bin/run': '#!/bin/sh',
  'AGENTS.md': '# A\n<!-- harness:begin -->\nx\n<!-- harness:end -->\n',
  'harness.config.json': JSON.stringify({ commands: { install: 'i', lint: 'l', test: 't', build: 'b' } }),
};
function repo(cambios = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'doctor-'));
  dirs.push(d);
  for (const [f, body] of Object.entries({ ...BASE, ...cambios })) {
    if (body === null) continue;
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    fs.writeFileSync(path.join(d, f), body);
  }
  return d;
}
const estados = (d) => Object.fromEntries(diagnosticar(d).checks.map((c) => [c.id, c.estado]));
const cli = (cwd, ...args) => {
  const r = spawnSync(process.execPath, [path.join(REPO, '.harness', 'harness.mjs'), 'doctor', ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { code: r.status, out: r.stdout + r.stderr };
};

test('un repo sano: todo ok, versión y perfil leídos', () => {
  const d = diagnosticar(repo());
  assert.deepEqual([d.version, d.perfil], ['v0.8.0', 'completo']);
  assert.ok(d.checks.every((c) => c.estado === 'ok'), JSON.stringify(d.checks));
});

test('sin versionFile, sin bloque en AGENTS.md o sin clasificador de riesgo: fallo con su motivo', () => {
  assert.equal(estados(repo({ '.harness/plantilla.json': null })).version, 'fallo');
  assert.equal(estados(repo({ '.harness/plantilla.json': '{no' })).version, 'fallo');
  assert.equal(estados(repo({ 'AGENTS.md': '# sin bloque\n' })).agents, 'fallo');
  assert.equal(estados(repo({ 'AGENTS.md': null })).agents, 'fallo');
  const sinRiesgo = repo({ '.github/workflows/riesgo.yml': null });
  assert.equal(estados(sinRiesgo).riesgo, 'fallo');
  assert.equal(estados(sinRiesgo).piezas, 'fallo');
});

test('comandos del stack: sin test es fallo, sin lint es aviso; el perfil mínimo no los exige', () => {
  assert.equal(estados(repo({ 'harness.config.json': JSON.stringify({ commands: { install: 'i', lint: '', test: 't', build: 'b' } }) })).stack, 'aviso');
  assert.equal(estados(repo({ 'harness.config.json': JSON.stringify({ commands: { test: '' } }) })).stack, 'fallo');
  const minimo = estados(repo({ '.harness/plantilla.json': '{"version":"v0.8.0","perfil":"minimo"}', 'harness.config.json': null, 'bin/run': null }));
  assert.equal(minimo.stack, undefined);
  assert.equal(minimo.piezas, 'ok', 'bin/ no es del perfil mínimo');
});

test('un perfil que el manifiesto no define es fallo', () => {
  assert.equal(estados(repo({ '.harness/plantilla.json': '{"version":"v0.8.0","perfil":"raro"}' })).perfil, 'fallo');
});

test('bin/harness doctor: texto con salida 1 si hay fallos, --json en una línea y un argumento malo da 2', () => {
  const sano = cli(repo());
  assert.equal(sano.code, 0, sano.out);
  assert.match(sano.out, /Doctor: sano\./);
  const roto = cli(repo({ 'AGENTS.md': null }));
  assert.equal(roto.code, 1);
  assert.match(roto.out, /\[FAIL\]\s+agents: no hay AGENTS\.md/);
  const j = cli(repo({ 'harness.config.json': JSON.stringify({ commands: { test: 't' } }) }), '--json');
  assert.equal(j.code, 0, j.out);
  const r = JSON.parse(j.out);
  assert.deepEqual([r.estado, r.version], ['aviso', 'v0.8.0']);
  assert.equal(cli(repo(), '--raro').code, 2);
});

test('la propia plantilla: su versionFile es JSON con versión vX.Y.Z y perfil completo, y está en project', () => {
  const v = JSON.parse(fs.readFileSync(path.join(REPO, '.harness', 'plantilla.json'), 'utf8'));
  assert.match(v.version, /^v\d+\.\d+\.\d+$/);
  assert.equal(v.perfil, 'completo');
  const m = JSON.parse(fs.readFileSync(path.join(REPO, 'harness.manifest.json'), 'utf8'));
  assert.equal(m.versionFile, '.harness/plantilla.json');
  assert.ok(m.project.includes('.harness/plantilla.json'));
  for (const e of m.perfiles.minimo) assert.ok([...m.template, ...m.optional, ...m.mixedBlock].includes(e), `minimo: ${e}`);
});

test('AGENTS.md de más de 32 KiB: aviso, porque Codex deja de leer ahí (project_doc_max_bytes)', () => {
  const grande = repo({ 'AGENTS.md': `# A\n<!-- harness:begin -->\nx\n<!-- harness:end -->\n${'x'.repeat(33 * 1024)}\n` });
  assert.equal(estados(grande)['agents-tamano'], 'aviso');
  assert.match(diagnosticar(grande).checks.find((c) => c.id === 'agents-tamano').detalle, /Codex deja de leer/);
  assert.equal(estados(repo())['agents-tamano'], undefined, 'uno corto no avisa');
  assert.equal(estados(REPO)['agents-tamano'], undefined, 'el de la plantilla cabe');
});
