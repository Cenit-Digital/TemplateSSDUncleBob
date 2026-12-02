import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { ejecutarProyecto, seleccionar, mutarSelector, ejecutarMotor } from '../ci-template.mjs';

// Cada prueba lanza un proceso node --test independiente, igual que hace Actions.
const contextoPadre = process.env.NODE_TEST_CONTEXT;
test.beforeEach(() => {
  delete process.env.NODE_TEST_CONTEXT;
});
test.afterEach(() => {
  if (contextoPadre !== undefined) process.env.NODE_TEST_CONTEXT = contextoPadre;
});

test('la copia de primer commit usa instalación, lint, tests, build y los objetivos y umbral del proyecto', () => {
  const copia = fs.mkdtempSync(path.join(os.tmpdir(), 'proyecto-plantilla-'));
  const anterior = process.cwd();
  try {
    for (const dir of ['.harness', 'src', 'tests']) fs.mkdirSync(path.join(copia, dir));
    const manifest = JSON.parse(fs.readFileSync('harness.manifest.json'));
    for (const file of ['harness.mjs', 'ci-template.mjs', 'ci-scope.mjs', 'ci-map.schema.json']) {
      assert.ok(manifest.template.includes('.harness/' + file));
      fs.copyFileSync(path.join('.harness', file), path.join(copia, '.harness', file));
    }
    fs.copyFileSync('harness.manifest.json', path.join(copia, 'harness.manifest.json'));
    process.chdir(copia);
    for (const f of ['AGENTS.md', 'CLAUDE.md', 'CHECKPOINTS.md', 'src/a.js', 'src/b.js'])
      fs.writeFileSync(f, '');
    fs.writeFileSync(
      'tests/uno.test.mjs',
      "import fs from 'node:fs'; fs.appendFileSync('ejecucion', 'seleccion\\n')",
    );
    const commands = Object.fromEntries(
      ['install', 'lint', 'test', 'build'].map((k) => [k, 'echo ' + k + ' >> ejecucion']),
    );
    commands.mutate = 'echo {{target}} {{threshold_pct}} >> ejecucion';
    const cfg = {
      commands,
      mutation: { threshold: 0.8, targets: ['src/a.js', 'src/b.js'] },
      rules: { require_tests_to_close: true, require_mutation_to_close: true },
    };
    fs.writeFileSync('harness.config.json', JSON.stringify(cfg));
    fs.writeFileSync('.harness/ci-map.json', JSON.stringify({
      version: 1, affectedRunner: [process.execPath, '--test'],
      smoke: ['tests/uno.test.mjs'], sensitive: [],
      families: [{ name: 'producto', paths: ['src/'], tests: ['tests/uno.test.mjs'] }],
    }));
    execFileSync('git', ['init', '-q']);
    execFileSync('git', ['add', '.']);
    execFileSync('git', [
      '-c',
      'user.name=CI',
      '-c',
      'user.email=ci@example.org',
      'commit',
      '-qm',
      'generado',
    ]);
    assert.equal(execFileSync('git', ['rev-list', '--count', 'HEAD'], { encoding: 'utf8' }).trim(), '1');
    const full = seleccionar({ GITHUB_EVENT_NAME: 'push' });
    assert.equal(full.mode, 'full');
    ejecutarProyecto(full);
    assert.deepEqual(fs.readFileSync('ejecucion', 'utf8').trim().split('\n'), [
      'install',
      'lint',
      'test',
      'build',
      'src/a.js 80',
      'src/b.js 80',
    ]);
    fs.unlinkSync('ejecucion');
    ejecutarProyecto({ mode: 'affected', tests: ['tests/uno.test.mjs'] });
    assert.deepEqual(fs.readFileSync('ejecucion', 'utf8').trim().split('\n'), [
      'install',
      'lint',
      'seleccion',
    ]);
    cfg.commands.mutate = 'exit 9';
    fs.writeFileSync('harness.config.json', JSON.stringify(cfg));
    assert.throws(() => ejecutarProyecto(full));
  } finally {
    process.chdir(anterior);
    fs.rmSync(copia, { recursive: true, force: true });
  }
});

test('la campaña real detecta tres cambios de comportamiento en el selector', () => {
  assert.equal(mutarSelector(), 3);
});

test('el workflow admite solo pruebas verificables y los controles completos llegan al reportero', () => {
  const yaml = fs.readFileSync('.github/workflows/harness-ci.yml', 'utf8');
  for (const texto of [
    'fetch-depth: 0',
    'safe.directory',
    '- *checkout_git',
    '.harness/scan-secrets.sh',
    '.harness/test/probar-historial.mjs',
    'trivy fs',
    'ci-template.mjs plan',
    'ci-template.mjs proyecto',
    'ci-template.mjs mutar',
    'ci-report.mjs',
    'ci-template.test.mjs',
    'head.repo.full_name',
  ])
    assert.ok(yaml.includes(texto), texto);
  const res = spawnSync(process.execPath, ['.harness/ci-template.mjs', 'plan'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: '/inexistente',
      GITHUB_OUTPUT: '',
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).mode, 'full');
});

function proyectoNuevo(layout, run) {
  const original = process.cwd();
  const copia = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-stack-'));
  try {
    fs.mkdirSync(path.join(copia, '.harness'), { recursive: true });
    for (const f of ['harness.mjs', 'ci-template.mjs', 'ci-scope.mjs'])
      fs.copyFileSync(path.join(original, '.harness', f), path.join(copia, '.harness', f));
    process.chdir(copia);
    fs.mkdirSync(layout, { recursive: true });
    fs.writeFileSync(layout + '/test_producto.py', "open('producto-verificado', 'w').write('ok')");
    const cfg = {
      standalone: false,
      commands: Object.fromEntries(['install', 'lint', 'test', 'build', 'mutate'].map(k =>
        [k, `echo ${k} >> ejecucion`])),
      mutation: { targets: ['producto/a', 'producto/b'] },
    };
    cfg.commands.mutate = 'echo mutate {{target}} >> ejecucion';
    fs.writeFileSync('harness.config.json', JSON.stringify(cfg));
    const map = { version: 1, smoke: [layout + '/test_producto.py'], sensitive: [],
      families: [{ name: 'producto', paths: ['producto/'], tests: [layout + '/test_producto.py'] }],
      affectedRunner: ['python3', '-c', "import sys,json,runpy;open('seleccion.json','w').write(json.dumps(sys.argv[1:]));[runpy.run_path(p) for p in sys.argv[1:]]"] };
    fs.writeFileSync('.harness/ci-map.json', JSON.stringify(map));
    execFileSync('git', ['init', '-q']);
    execFileSync('git', ['add', '.']);
    const commit = () => execFileSync('git', ['-c', 'user.name=CI', '-c', 'user.email=ci@example.org', 'commit', '-qam', 'producto']);
    commit();
    assert.equal(execFileSync('git', ['rev-list', '--count', 'HEAD'], { encoding: 'utf8' }).trim(), '1');
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    fs.mkdirSync('producto');
    fs.writeFileSync('producto/cambio', 'cambio');
    execFileSync('git', ['add', '.']);
    commit();
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    fs.writeFileSync('evento.json', JSON.stringify({ pull_request: { base: { sha: base }, head: { sha: head } } }));
    run({ cfg, map, env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: 'evento.json' } });
  } finally {
    process.chdir(original);
    fs.rmSync(copia, { recursive: true, force: true });
  }
}

test('una copia nueva ejecuta pruebas de producto con otro stack por argv', () => {
  proyectoNuevo('spec/producto', ({ env }) => {
    const plan = seleccionar(env);
    assert.equal(plan.mode, 'affected');
    ejecutarProyecto(plan);
    assert.equal(fs.readFileSync('producto-verificado', 'utf8'), 'ok');
    assert.deepEqual(JSON.parse(fs.readFileSync('seleccion.json')), ['spec/producto/test_producto.py']);
    assert.equal(fs.readFileSync('ejecucion', 'utf8'), 'install\nlint\n');
  });
});

test('sin ejecutor optativo válido se ejecuta full, sin interpretar selecciones como shell u opciones', () => {
  proyectoNuevo('spec', ({ env, map }) => {
    for (const runner of [undefined, [], 'node --test', [''], ['-opcion'], ['node', null]]) {
      map.affectedRunner = runner;
      fs.writeFileSync('.harness/ci-map.json', JSON.stringify(map));
      assert.equal(seleccionar(env).mode, 'full');
      ejecutarProyecto({ mode: 'affected', tests: ['spec/test_producto.py'] });
      assert.match(fs.readFileSync('ejecucion', 'utf8'), /test\nbuild\nmutate producto\/a\nmutate producto\/b\n/);
      fs.unlinkSync('ejecucion');
    }
    map.affectedRunner = ['python3', '-c', 'raise Exception("no ejecutar")'];
    fs.writeFileSync('.harness/ci-map.json', JSON.stringify(map));
    for (const tests of [['--help'], ['spec/$(touch comprometido)'], ['../fuera']])
      assert.throws(() => ejecutarProyecto({ mode: 'affected', tests }));
    assert.equal(fs.existsSync('comprometido'), false);
  });
});

for (const layout of ['src', 'spec/producto', '.spec']) {
  test('full ejecuta test y mutación configurados en layout ' + layout, () => {
    proyectoNuevo(layout, () => {
      ejecutarProyecto({ mode: 'full' });
      assert.deepEqual(fs.readFileSync('ejecucion', 'utf8').trim().split('\n'), [
        'install', 'lint', 'test', 'build', 'mutate producto/a', 'mutate producto/b',
      ]);
    });
  });
}

test('Motor conserva su check y solo ejecuta su suite si full o la selección incluye motor', () => {
  const llamadas = [];
  const run = (...args) => llamadas.push(args);
  ejecutarMotor({ mode: 'affected', tests: ['spec/test_producto.py'] }, run);
  assert.equal(llamadas.length, 0);
  for (const plan of [{ mode: 'full' }, { mode: 'affected', tests: ['.harness/test/engine.test.mjs'] }])
    ejecutarMotor(plan, run);
  assert.equal(llamadas.length, 2);
  for (const args of llamadas) assert.deepEqual(args[1], ['--test', '.harness/test/engine.test.mjs']);
  const yaml = fs.readFileSync('.github/workflows/harness-ci.yml', 'utf8');
  assert.ok(yaml.includes('name: Motor (tests)'));
  assert.ok(yaml.includes('ci-template.mjs motor'));
  assert.match(yaml, /- \*setup_node\n      - \*motor/);
});

test('la plantilla sin comandos de producto ejecuta el adaptador completo sin avisos de tests vacíos', () => {
  proyectoNuevo('spec', ({ cfg }) => {
    cfg.commands = {};
    cfg.mutation.targets = [];
    cfg.rules = { require_tests_to_close: false, require_mutation_to_close: false };
    fs.writeFileSync('harness.config.json', JSON.stringify(cfg));
    const r = spawnSync(process.execPath, ['.harness/ci-template.mjs', 'proyecto'], {
      encoding: 'utf8', env: { ...process.env, CI_PLAN: JSON.stringify({ mode: 'full' }) },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /commands.test vacío|No hay comando de tests/);
  });
});

test('el manifiesto propaga ejecutor, motor, selector y esquema y conserva el mapa del producto', () => {
  const manifest = JSON.parse(fs.readFileSync('harness.manifest.json'));
  for (const file of ['ci-template.mjs', 'harness.mjs', 'ci-scope.mjs', 'ci-map.schema.json'])
    assert.ok(manifest.template.includes('.harness/' + file));
  assert.ok(manifest.project.includes('.harness/ci-map.json'));
  assert.ok(manifest.project.includes('.github/workflows/harness-ci.yml'));
});

test('full falla si hay objetivos de mutación sin ejecutor configurado', () => {
  proyectoNuevo('spec', ({ cfg }) => {
    cfg.commands.mutate = '';
    cfg.rules = { require_tests_to_close: true, require_mutation_to_close: false };
    fs.writeFileSync('harness.config.json', JSON.stringify(cfg));
    const r = spawnSync(process.execPath, ['.harness/ci-template.mjs', 'proyecto'], {
      encoding: 'utf8', env: { ...process.env, CI_PLAN: JSON.stringify({ mode: 'full' }) },
    });
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, /commands.mutate vacío/);
    assert.match(fs.readFileSync('ejecucion', 'utf8'), /lint\ntest\nbuild\n/);
  });
});
