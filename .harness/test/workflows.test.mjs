// workflows.test.mjs — Reglas de seguridad de los workflows de la plantilla (los que se propagan y los suyos).
//
//   node --test .harness/test/workflows.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(REPO, '.github', 'workflows');
// En la plantilla, todos sus workflows; en un derivado que conserve este test, solo los que la plantilla propaga (los demás son
// del proyecto y siguen sus propias reglas).
const esLaPlantilla = (repo) => /(^|[/:])Cenit-Digital\/TemplateSSDUncleBob(\.git)?$/.test(repo);
const ES_PLANTILLA = esLaPlantilla(process.env.GITHUB_REPOSITORY
  ?? spawnSync('git', ['config', '--get', 'remote.origin.url'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
const PROPAGADOS = new Set(JSON.parse(fs.readFileSync(path.join(REPO, 'harness.manifest.json'), 'utf8')).template
  .filter((e) => e.startsWith('.github/workflows/')).map((e) => e.slice('.github/workflows/'.length)));
const FLOWS = fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f) && (ES_PLANTILLA || PROPAGADOS.has(f)))
  .map((f) => [f, fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\r\n/g, '\n')]);

/** Jobs de primer nivel bajo `jobs:` con su texto (hasta el siguiente job). */
function jobs(text) {
  const out = [];
  const body = text.slice(text.indexOf('\njobs:\n') + 7);
  for (const chunk of body.split(/\n(?=  [A-Za-z0-9_-]+:\n)/)) {
    const name = /^ {2}([A-Za-z0-9_-]+):/.exec(chunk)?.[1];
    if (name) out.push({ name, text: chunk });
  }
  return out;
}

test('el detector de jobs separa cada job con su texto', () => {
  const j = jobs('on: x\njobs:\n  a:\n    runs-on: r\n    if: x\n  b-propio:\n    runs-on: cenit-runners\n');
  assert.deepEqual(j.map((x) => x.name), ['a', 'b-propio']);
  assert.match(j[1].text, /cenit-runners/);
});

test('ningún job de los runners propios corre con el código de un PR que viene de un fork', () => {
  let vistos = 0;
  for (const [f, text] of FLOWS) {
    if (!/^\s{2}pull_request:/m.test(text)) continue; // pull_request_target corre el código de la base, no el del PR
    for (const j of jobs(text)) {
      if (!/runs-on: cenit-runners/.test(j.text)) continue;
      vistos++;
      // Vale la forma directa (== en el propio) o la negada del gemelo: !( … || head.repo.full_name != github.repository).
      assert.match(j.text, /head\.repo\.full_name == github\.repository|!\([^\n]*head\.repo\.full_name != github\.repository/, `${f} → ${j.name}: un PR de un fork no debe llegar a cenit-runners`);
    }
  }
  assert.ok(vistos >= (ES_PLANTILLA ? 3 : 2), `el detector solo vio ${vistos} jobs propios con pull_request: la comprobación no vale`);
});

test('el gemelo de GitHub recoge los PR de fork que el propio rechaza, para que el check no desaparezca', () => {
  for (const [f, text] of FLOWS) {
    if (!/^\s{2}pull_request:/m.test(text)) continue;
    const js = jobs(text);
    for (const j of js.filter((x) => /runs-on: cenit-runners/.test(x.text) && x.name.endsWith('-propio'))) {
      const gemelo = js.find((x) => x.name === j.name.replace(/-propio$/, ''));
      assert.ok(gemelo, `${f}: ${j.name} sin gemelo`);
      assert.match(gemelo.text, /head\.repo\.full_name != github\.repository/, `${f} → ${gemelo.name}: debe correr para los PR de fork`);
    }
  }
});

test('los PR de Renovate van a los runners propios como cualquier PR del repo (decisión 0005)', () => {
  // Con los runners de GitHub sin cupo, excluir a renovate[bot] dejaba sus PR sin checks y el fusionador no las fusionaba.
  // Solo se excluyen los forks (test anterior): un bot del propio repo no es un fork.
  for (const [f, text] of FLOWS) {
    for (const linea of text.split('\n').filter((l) => !/^\s*#/.test(l))) {
      assert.doesNotMatch(linea, /renovate\[bot\]|dependabot\[bot\]/, `${f}: «${linea.trim()}» aparta a un bot de los runners propios`);
    }
  }
});

test('toda acción externa va fijada por un SHA de 40 caracteres, con su versión en un comentario', () => {
  for (const [f, text] of FLOWS) {
    for (const m of text.matchAll(/uses: ([^\s@]+)@(\S+)(.*)$/gm)) {
      if (m[1].startsWith('./')) continue;
      assert.match(m[2], /^[0-9a-f]{40}$/, `${f}: ${m[1]}@${m[2]} no está fijada por SHA`);
      assert.match(m[3], /# v\d/, `${f}: ${m[1]} sin la versión en el comentario`);
    }
  }
});

test('la deriva del arnés autoriza el checkout antes de comparar: en el contenedor git lo rechaza por «dubious ownership»', () => {
  const f = FLOWS.find(([n]) => n === 'harness-drift.yml');
  if (!f) return;
  const t = f[1];
  const a = t.indexOf('GIT_CONFIG_KEY_$index=safe.directory');
  const b = t.indexOf('node scripts/harness-upgrade.mjs --check');
  assert.ok(a !== -1 && b !== -1 && a < b, 'harness-drift.yml debe autorizar el directorio (safe.directory) antes de ejecutar --check');
});

/** Los `ref:` de cada `actions/checkout` del texto (null si el paso no lo fija). */
function refsDeCheckout(text) {
  const lineas = text.split('\n');
  const out = [];
  lineas.forEach((l, i) => {
    const col = l.indexOf('uses: actions/checkout@');
    if (col === -1) return;
    let ref = null;
    for (let j = i + 1; j < lineas.length; j++) {
      const s = lineas[j];
      if (!s.trim() || s.trim().startsWith('#')) continue;
      const ind = s.length - s.trimStart().length;
      if (ind < col || (ind === col - 2 && s.trimStart().startsWith('- '))) break;
      const m = /^\s+ref:\s*(.+)$/.exec(s);
      if (m) ref = m[1].trim();
    }
    out.push(ref);
  });
  return out;
}

test('refsDeCheckout lee el ref de cada checkout y para en el paso siguiente', () => {
  const t = '    steps:\n      - &c\n        uses: actions/checkout@x # v1\n        with:\n          # nota\n          ref: ${{ github.sha }}\n'
    + '      - uses: actions/checkout@x # v1\n      - run: echo\n        with:\n          ref: otro\n';
  assert.deepEqual(refsDeCheckout(t), ['${{ github.sha }}', null]);
});

test('con pull_request_target, el checkout es github.sha (último commit de la rama por defecto): ni el PR ni una base vieja', () => {
  let vistos = 0;
  for (const [f, text] of FLOWS) {
    if (!/^\s{2}pull_request_target:/m.test(text)) continue;
    for (const ref of refsDeCheckout(text)) {
      vistos++;
      // Se exige explícito: con base.sha sería la base de cuando se empujó la PR, sin los scripts de una versión posterior
      // (#108) y, en una PR apilada, el código de otra rama sin fusionar; con head, el código del PR.
      assert.equal(ref, '${{ github.sha }}', `${f}: el checkout de pull_request_target debe ser github.sha, no ${ref}`);
    }
  }
  assert.ok(vistos >= 1, `no se vio ningún checkout con pull_request_target: la comprobación no vale`); // riesgo.yml: uno, el propio lo reutiliza con un ancla
});

test('riesgo.yml solo se dispara con pull_request_target: con otro evento, github.sha podría ser código del PR', () => {
  const f = FLOWS.find(([n]) => n === 'riesgo.yml');
  if (!f) return;
  const bloque = /\non:\n((?:[ #][^\n]*\n|\n)*)/.exec(f[1])?.[1] ?? '';
  const eventos = [...bloque.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
  assert.deepEqual(eventos, ['pull_request_target'], `riesgo.yml se dispara con ${eventos.join(', ')}`);
});

test('Node va por parejas: setup-node del job alojado y la imagen del gemelo propio, la misma versión mayor en todos', () => {
  const mayores = new Map();
  // También el ejemplo que la plantilla propaga: un derivado que lo copie arranca con su Node.
  const EJEMPLOS = path.join(REPO, '.harness', 'examples');
  const ejemplos = fs.existsSync(EJEMPLOS) ? fs.readdirSync(EJEMPLOS).filter((x) => /\.ya?ml$/.test(x))
    .map((x) => [`examples/${x}`, fs.readFileSync(path.join(EJEMPLOS, x), 'utf8')]) : [];
  for (const [f, text] of [...FLOWS, ...ejemplos]) {
    for (const m of text.matchAll(/node-version:\s*["']?(\d+)|image:\s*\S*\bnode:(\d+)|(node-version-file)/g)) {
      assert.ok(!m[3], `${f}: node-version-file no se puede comparar con su pareja; fija la versión mayor`);
      const v = m[1] ?? m[2];
      mayores.set(v, [...(mayores.get(v) ?? []), f]);
    }
  }
  assert.ok(mayores.size > 0, 'no se vio ninguna versión de Node: la comprobación no vale');
  assert.equal(mayores.size, 1, `más de una versión mayor de Node en los workflows: ${JSON.stringify(Object.fromEntries(mayores))}`);
});
