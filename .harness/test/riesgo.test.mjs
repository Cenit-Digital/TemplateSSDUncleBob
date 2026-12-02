// riesgo.test.mjs — Tests de .harness/riesgo.mjs: el nivel de riesgo por rutas, sin LLM.
//
//   node --test .harness/test/riesgo.test.mjs

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { globARegex, clasificar, reglas, render, parseArgs, etiquetar, ficherosDelPr, main, TOPE_MOTIVOS } from '../riesgo.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'riesgo.mjs');
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'riesgo-')); dirs.push(d); return d; };
const nivel = (...f) => clasificar(f).nivel;

test('globARegex: ** cruza directorios (también ninguno), * y ? no cruzan /, {a,b} alterna', () => {
  const m = (g, f) => globARegex(g).test(f);
  assert.ok(m('**/*.sql', 'a.sql') && m('**/*.sql', 'x/y/a.sql'));
  assert.ok(m('docs/**', 'docs/a/b.md') && !m('docs/**', 'docsx/a.md'));
  assert.ok(m('*.md', 'a.md') && !m('*.md', 'x/a.md'));
  assert.ok(m('a?.txt', 'ab.txt') && !m('a?.txt', 'a/.txt'));
  assert.ok(m('**/compose*.{yml,yaml}', 'srv/compose.prod.yaml') && !m('**/compose*.{yml,yaml}', 'compose.json'));
  assert.ok(m('a.b', 'a.b') && !m('a.b', 'axb'), 'el punto es literal');
  for (const malo of ['', '/abs', 'a\\b', '{a,b']) assert.throws(() => globARegex(malo), /glob/);
});

test('nivel 0: solo documentación', () => {
  assert.equal(nivel('README.md', 'docs/guia/uso.md', 'docs/img/esquema.png', '.github/pull_request_template.md', 'LICENSE', 'NOTAS.txt'), 0);
});

test('lo que no es documentación dentro de docs/ o de las plantillas de issue no es nivel 0', () => {
  for (const f of ['docs/conf.py', 'docs/package.json', 'docs/.vitepress/config.ts', 'docs/index.html', '.github/ISSUE_TEMPLATE/config.yml']) {
    assert.equal(nivel(f), 1, f);
  }
  assert.equal(nivel('.github/ISSUE_TEMPLATE/tarea.md'), 0);
});

test('nivel 1: código corriente, y un solo fichero de código sube un cambio de documentación', () => {
  assert.equal(nivel('src/app.ts'), 1);
  assert.equal(nivel('README.md', 'src/ui/Boton.tsx'), 1);
  assert.equal(nivel('package.json', 'pnpm-lock.yaml'), 1, 'las dependencias van por la CI, no por la puerta humana');
  assert.equal(nivel('src/styles/tokens.css'), 1, 'los tokens de diseño no son credenciales');
  assert.equal(nivel('src/author/Autor.tsx', 'src/authors.ts'), 1, '«author» no es «auth»');
});

const ALTOS = [
  ['.github/workflows/ci.yml', /CI/],
  ['.github/CODEOWNERS', /CI/],
  ['CODEOWNERS', /CI/],
  ['docs/CODEOWNERS', /CI/],
  ['.github/dependabot.yaml', /CI/],
  ['packages/api/AGENTS.md', /agentes/],
  ['sub/CLAUDE.md', /agentes/],
  ['.github/copilot-instructions.md', /agentes/],
  ['.github/instructions/api.instructions.md', /agentes/],
  ['.cursor/rules/base.mdc', /agentes/],
  ['.cursorrules', /agentes/],
  ['db/Migrations/001.SQL', /migraciones/],
  ['Kubernetes/apps/x.yaml', /infraestructura/],
  ['srv/dockerfile', /infraestructura/],
  ['renovate.json', /CI/],
  ['AGENTS.md', /agentes/],
  ['CLAUDE.md', /agentes/],
  ['.claude/settings.json', /agentes/],
  ['.codex/agents/x.toml', /agentes/],
  ['.harness/riesgo.mjs', /agentes/],
  ['harness.config.json', /agentes/],
  ['apps/api/migraciones/007_x.sql', /migraciones/],
  ['db/migrations/0001_init.py', /migraciones/],
  ['prisma/schema.prisma', /migraciones/],
  ['src/auth/login.ts', /autenticación/],
  ['src/servicios/sesion.ts', /autenticación/],
  ['api/oauth-callback.go', /autenticación/],
  ['src/pagos/cobro.ts', /pagos/],
  ['web/checkout/index.tsx', /pagos/],
  ['config/app.sops.yaml', /secretos/],
  ['.env.production', /secretos/],
  ['certs/servidor.pem', /secretos/],
  ['kubernetes/apps/x/deployment.yaml', /infraestructura/],
  ['ansible/roles/x/tasks/main.yml', /infraestructura/],
  ['apps/web/Dockerfile', /infraestructura/],
  ['docker-compose.yml', /infraestructura/],
  ['infra/main.tf', /infraestructura/],
];
for (const [f, motivo] of ALTOS) {
  test(`nivel 2: ${f}`, () => {
    const r = clasificar([f]);
    assert.equal(r.nivel, 2);
    assert.match(r.motivos[0].motivo, motivo);
  });
}

test('el nivel de un cambio es el máximo, y los motivos son solo los de ese nivel', () => {
  const r = clasificar(['README.md', 'src/a.ts', '.github/workflows/x.yml']);
  assert.deepEqual([r.nivel, r.etiqueta, r.ficheros], [2, 'riesgo:2', 3]);
  assert.deepEqual(r.motivos.map((m) => m.fichero), ['.github/workflows/x.yml']);
});

test('sin ficheros es nivel 1 (nunca 0 por omisión), y las rutas se limpian y no se repiten', () => {
  assert.equal(clasificar([]).nivel, 1);
  assert.equal(clasificar(['', '  ']).nivel, 1);
  assert.equal(clasificar(['./README.md', 'README.md', ' README.md ']).ficheros, 1);
});

test('los motivos se cortan al tope y se cuenta el resto', () => {
  const r = clasificar(Array.from({ length: TOPE_MOTIVOS + 5 }, (_, i) => `kubernetes/x${i}.yaml`));
  assert.equal(r.motivos.length, TOPE_MOTIVOS);
  assert.equal(r.omitidos, 5);
  assert.match(render(r), new RegExp(`y 5 más del mismo nivel \\(tope ${TOPE_MOTIVOS}\\)`));
});

test('el proyecto añade reglas propias de nivel alto y bajo, pero no puede rebajar las de la plantilla', () => {
  const rs = reglas({ riesgo: { alto: ['src/nucleo/**'], bajo: ['ejemplos/**', '.github/workflows/**'] } });
  assert.equal(clasificar(['src/nucleo/motor.ts'], rs).nivel, 2);
  assert.match(clasificar(['src/nucleo/motor.ts'], rs).motivos[0].motivo, /riesgo\.alto/);
  assert.equal(clasificar(['ejemplos/demo.ts'], rs).nivel, 0);
  assert.equal(clasificar(['.github/workflows/ci.yml'], rs).nivel, 2, 'lo alto de la plantilla gana a una regla baja del proyecto');
  for (const malo of [{ riesgo: { alto: 'x' } }, { riesgo: { bajo: [1] } }]) assert.throws(() => reglas(malo), /lista de globs/);
});

test('parseArgs: una sola fuente, --pr con número y repo, --etiquetar solo con --pr', () => {
  assert.deepEqual(parseArgs(['--files', 'a', 'b', '--json']).files, ['a', 'b']);
  assert.equal(parseArgs(['--pr', '7', '--repo', 'o/r', '--etiquetar']).etiquetar, true);
  for (const malo of [[], ['--stdin', '--files', 'a'], ['--pr', 'x', '--repo', 'o/r'], ['--pr', '1'], ['--stdin', '--etiquetar'], ['--base'], ['--raro']]) {
    assert.throws(() => parseArgs(malo), /Uso:/, malo.join(' '));
  }
});

/** API de GitHub de juguete: registra las llamadas y responde con lo que le digas. */
function apiFalsa(rutas) {
  const llamadas = [];
  const fetchImpl = async (url, init) => {
    const ruta = url.replace('https://api.github.com', '');
    llamadas.push(`${init.method} ${ruta}${init.body ? ` ${init.body}` : ''}`);
    const r = rutas[`${init.method} ${ruta.split('?')[0]}`] ?? rutas[init.method] ?? [];
    const cuerpo = typeof r === 'function' ? r(ruta) : r;
    return { ok: true, status: init.method === 'DELETE' ? 204 : 200, json: async () => cuerpo };
  };
  return { fetchImpl, llamadas, token: 't' };
}

test('ficherosDelPr: pagina de 100 en 100 e incluye el nombre anterior de un renombrado', async () => {
  const pagina = (ruta) => (/[?&]page=1$/.test(ruta)
    ? Array.from({ length: 100 }, (_, i) => ({ filename: `f${i}` }))
    : [{ filename: 'nuevo.md', previous_filename: '.github/workflows/viejo.yml' }]);
  const a = apiFalsa({ 'GET /repos/o/r/pulls/3/files': pagina });
  const f = await ficherosDelPr('o/r', 3, a);
  assert.equal(f.length, 102);
  assert.equal(clasificar(f).nivel, 2, 'mover un workflow fuera de su sitio no lo saca del nivel 2');
});

test('etiquetar: deja una sola riesgo:N y no toca las etiquetas ajenas', async () => {
  const a = apiFalsa({ 'GET /repos/o/r/issues/5/labels': [{ name: 'riesgo:1' }, { name: 'otra' }] });
  const hechas = await etiquetar('o/r', 5, clasificar(['kubernetes/a.yaml']), a);
  assert.deepEqual(hechas, ['-riesgo:1', '+riesgo:2']);
  assert.ok(a.llamadas.includes('POST /repos/o/r/issues/5/labels {"labels":["riesgo:2"]}'));
  assert.ok(!a.llamadas.some((l) => l.includes('/labels/otra')), 'no toca etiquetas ajenas');
});

test('etiquetar: si ya está bien no escribe nada', async () => {
  const a = apiFalsa({ 'GET /repos/o/r/issues/5/labels': [{ name: 'riesgo:2' }, { name: 'aprobado-riesgo' }] });
  assert.deepEqual(await etiquetar('o/r', 5, clasificar(['kubernetes/a.yaml']), a), []);
  assert.equal(a.llamadas.filter((l) => !l.startsWith('GET')).length, 0);
});

test('main --pr: sin token falla antes de llamar a la API', async () => {
  await assert.rejects(main(['--pr', '1', '--repo', 'o/r'], { env: {}, fetchImpl: () => assert.fail('no debe llamar') }), /GITHUB_TOKEN/);
});

test('main --pr --etiquetar --json: clasifica los ficheros del PR y lo cuenta en una línea JSON', async () => {
  const a = apiFalsa({ 'GET /repos/o/r/pulls/9/files': [{ filename: 'README.md' }], 'GET /repos/o/r/issues/9/labels': [] });
  const salida = [];
  const log = console.log;
  console.log = (s) => salida.push(s);
  try { await main(['--pr', '9', '--repo', 'o/r', '--etiquetar', '--json'], { env: { GITHUB_TOKEN: 't' }, fetchImpl: a.fetchImpl }); } finally { console.log = log; }
  const r = JSON.parse(salida[0]);
  assert.deepEqual([r.nivel, r.cambios], [0, ['+riesgo:0']]);
});

const cli = (args, { cwd, input } = {}) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, input, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { code: r.status, out: r.stdout + r.stderr };
};

test('CLI: --files y --stdin dan el mismo nivel; un argumento malo sale con 2', () => {
  const d = tmp();
  assert.match(cli(['--files', 'src/a.ts', 'README.md'], { cwd: d }).out, /^Riesgo 1 \(código corriente\)/);
  assert.match(cli(['--stdin'], { cwd: d, input: 'docs/a.md\n.github/workflows/x.yml\n' }).out, /^Riesgo 2 \(alto/);
  const malo = cli(['--raro'], { cwd: d });
  assert.equal(malo.code, 2);
  assert.match(malo.out, /\[FAIL\]\s+Argumento desconocido/);
});

test('CLI: lee las reglas del proyecto de harness.config.json y rechaza un JSON roto', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'harness.config.json'), JSON.stringify({ riesgo: { alto: ['nucleo/**'] } }));
  assert.match(cli(['--files', 'nucleo/a.go'], { cwd: d }).out, /^Riesgo 2/);
  fs.writeFileSync(path.join(d, 'harness.config.json'), '{roto');
  const r = cli(['--files', 'a.go'], { cwd: d });
  assert.equal(r.code, 2);
  assert.match(r.out, /no es JSON válido/);
});

test('CLI --base: clasifica lo que cambia la rama desde el ancestro común', () => {
  const d = tmp();
  const g = (...a) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: d }).status, 0);
  g('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(d, 'a.md'), '1');
  g('add', '-A'); g('commit', '-q', '-m', 'base');
  g('switch', '-q', '-c', 'rama');
  fs.mkdirSync(path.join(d, 'kubernetes'));
  fs.writeFileSync(path.join(d, 'kubernetes', 'x.yaml'), 'a: 1');
  g('add', '-A'); g('commit', '-q', '-m', 'infra');
  const r = cli(['--base', 'main', '--json'], { cwd: d });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(JSON.parse(r.out).motivos.map((m) => m.fichero), ['kubernetes/x.yaml']);
});

test('ficherosDelPr: un PR con más de 3000 ficheros (tope de GitHub) es nivel 2 y no se lee sin fin', async () => {
  const a = apiFalsa({ 'GET /repos/o/r/pulls/4/files': () => Array.from({ length: 100 }, (_, i) => ({ filename: `src/f${i}.ts` })) });
  const f = await ficherosDelPr('o/r', 4, a);
  assert.equal(a.llamadas.length, 30);
  assert.equal(clasificar(f).nivel, 2);
});
