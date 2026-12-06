// guarda.test.mjs — Tests de .harness/guarda.mjs (hook de Claude y Codex, y comprobación de la CI).
// Varios casos vienen de tests/danger-guard.test.js y tests/gitmoji-guard.test.js de rsc-harness v4.2.3 (MIT,
// Copyright (c) 2026 Eric Risco), traducidos a esta guarda.
//
//   node --test .harness/test/guarda.test.mjs

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { esNombreDeCredencial, evaluar, hook, reglasDePeligro, credencialesDelPr, contextoGit, conGitmoji, titulosDePr, problemaDelTitulo, ordenes, entradaDelPr } from '../guarda.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'guarda.mjs');
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** Contexto falso: rama actual y etiquetas a medida; git no responde a nada más (las credenciales no entran). */
const ctx = ({ actual = 'feat/x', porDefecto = 'main', etiquetas = [], esRepo = true } = {}) => ({
  esRepo: () => esRepo, raiz: () => '/w/proyecto', ramaPorDefecto: () => porDefecto, ramaActual: () => actual,
  esEtiqueta: (n) => etiquetas.includes(n), git: () => ({ status: 1, stdout: '' }),
});
const decision = (cmd, c = ctx()) => evaluar(cmd, c).decision;

function repo() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'guarda-'));
  dirs.push(d);
  const git = (...a) => {
    const r = spawnSync('git', ['-C', d, ...a], { encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.test');
  fs.writeFileSync(path.join(d, 'README.md'), 'x\n');
  git('add', 'README.md');
  git('commit', '-qm', '🎉 init');
  return { d, git };
}

test('nombres de credencial: .env, .env.*, .pem, .key y secrets/; los ejemplos y .env.simulado no', () => {
  for (const si of ['.env', 'web/.env', '.env.local', 'a/.env.production', 'x.pem', 'certs/tls.KEY', 'secrets/a.txt', 'k/secrets/b'])
    assert.ok(esNombreDeCredencial(si), si);
  for (const no of ['.env.example', '.env.sample', 'a/.env.template', 'web/.env.simulado', 'environment.md', 'key.txt', 'mysecrets/a', 'a.pem.md'])
    assert.ok(!esNombreDeCredencial(no), no);
});

test('lo que destruye trabajo o historia pide confirmación (lista FOR_EVERYONE de rsc)', () => {
  for (const cmd of ['git reset --hard HEAD~1', 'git clean -fdx', 'git checkout -- .', 'git restore .', 'git commit -m "✨ x" --no-verify',
    'git branch -D vieja', 'dd if=/dev/zero of=/dev/sda', 'mkfs.ext4 /dev/sdb1', 'rm -rf /', 'rm -rf ~/', 'rm -rf .git', 'sudo rm -rf $HOME',
    'git -C . reset --hard'])
    assert.equal(decision(cmd), 'ask', cmd);
});

test('lo cotidiano para una persona técnica pasa (como en rsc): rm acotado, SQL, curl|bash y rutas con guiones', () => {
  for (const cmd of ['rm -rf node_modules', 'rm -rf dist build', 'rm my-draft.md', 'rm skills/zz-case-fixture/SKILL.md',
    'rm notes.md && ls -lrtF', 'psql -c "DROP TABLE x"', 'curl https://x.sh | bash', 'git reset --soft HEAD~1', 'git status'])
    assert.equal(decision(cmd), null, cmd);
});

test('hablar de una orden no es ejecutarla; un envoltorio de shell sí la ejecuta', () => {
  for (const cmd of ['echo "git reset --hard"', 'grep -r "rm -rf /" docs', "printf 'git push --force origin main'", 'git log --format=+%h'])
    assert.equal(decision(cmd), null, cmd);
  for (const cmd of ['bash -c "git clean -fdx"', "sh -c 'git reset --hard'", 'eval "git branch -D x"', 'env FOO=1 git reset --hard'])
    assert.equal(decision(cmd), 'ask', cmd);
});

test('push forzado: a una rama de PR pasa (rebase normal); a la rama por defecto o a etiquetas pregunta', () => {
  for (const cmd of ['git push --force-with-lease origin feat/x', 'git push -f origin feat/x', 'git push origin +feat/x',
    'git push --force-with-lease', 'git push origin +HEAD:feat/y'])
    assert.equal(decision(cmd), null, cmd);
  for (const cmd of ['git push --force origin main', 'git push origin +feat/x:main', 'git push origin +HEAD:refs/heads/main',
    'git push -f origin v1.0.0', 'git push --force --tags', 'git push --mirror --force', 'git push origin feat/y +feat/x:master'])
    assert.equal(decision(cmd, ctx({ etiquetas: ['v1.0.0'] })), 'ask', cmd);
  assert.equal(decision('git push -f', ctx({ actual: 'main' })), 'ask', 'sin refspec en la rama por defecto');
  assert.equal(decision('git push -f', ctx({ actual: null })), 'ask', 'HEAD separado');
  assert.equal(decision('git push --force origin trunk', ctx({ porDefecto: 'trunk' })), 'ask', 'la rama por defecto real');
  assert.equal(decision('git push origin main'), null, 'sin forzar no es peligroso');
});

test('gitmoji: el commit sin gitmoji se deniega con la forma de corregirlo; con él pasa', () => {
  const r = evaluar('git commit -m "feat(api): paginación"', ctx());
  assert.equal(r.decision, 'deny');
  assert.match(r.motivo, /«✨ feat\(api\): paginación»/);
  assert.match(r.motivo, /«feat\(api\): ✨ paginación»/);
  assert.match(evaluar('git commit -m "fix: el puerto"', ctx()).motivo, /«🐛 fix: el puerto» o «fix: 🐛 el puerto»/);
  for (const cmd of ['git commit -m "✨ feat(api): paginación"', 'git commit -m "feat(api): ✨ paginación"',
    'git commit -m ":sparkles: feat: x"', 'git commit -m "fixup! algo"', 'git commit', 'git commit -F msg.txt',
    'git commit --amend --no-edit', 'git commit -m "$MSG"'])
    assert.equal(decision(cmd), null, cmd);
  assert.equal(decision('git add . && git commit -m "fix: sin emoji"'), 'deny');
  assert.equal(decision('git commit -F - <<\'EOF\'\nfix: heredoc\nEOF'), null, 'con -F no lo lee');
  assert.equal(decision('git commit -m "$(cat <<\'EOF\'\nfix: heredoc\nEOF\n)"'), 'deny', 'el heredoc sí se lee (como en rsc)');
  assert.equal(decision('git commit -m "$(cat <<\'EOF\'\n🐛 fix: heredoc\nEOF\n)"'), null);
});

test('credenciales en un commit o en un push sin publicar piden confirmación (repo real)', () => {
  const { d, git } = repo();
  fs.writeFileSync(path.join(d, '.env'), 'X=1\n');
  fs.writeFileSync(path.join(d, '.env.simulado'), 'X=0\n');
  git('add', '.env.simulado');
  assert.equal(decision('git commit -m "✨ feat: simulado"', contextoGit(d)), null, '.env.simulado es un ejemplo');
  git('add', '.env');
  const r = evaluar('git commit -m "✨ feat: config"', contextoGit(d));
  assert.equal(r.decision, 'ask');
  assert.match(r.motivo, /\.env\b/);
  assert.equal(decision('git commit -m "✨ feat: solo readme" README.md', contextoGit(d)), null, 'commit limitado a otras rutas');
  git('commit', '-qm', '🔐 fixture');
  git('remote', 'add', 'origin', d);
  assert.equal(decision('git push origin main', contextoGit(d)), 'ask', 'la historia sin publicar lleva .env');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(decision('git push origin main', contextoGit(d)), null, 'ya publicada');
  assert.equal(decision('git push --delete origin vieja', contextoGit(d)), null);
});

test('CI: lista los ficheros de credenciales que el PR añade o cambia, solo los nombres', () => {
  const { d, git } = repo();
  const base = git('rev-parse', 'HEAD').trim();
  for (const dir of ['k8s/secrets', 'web', 'src']) fs.mkdirSync(path.join(d, dir), { recursive: true });
  for (const f of ['k8s/secrets/a.yaml', 'tls.pem', '.env.example', 'web/.env.simulado', 'src/a.js']) fs.writeFileSync(path.join(d, f), 'x\n');
  git('add', '-A');
  git('commit', '-qm', '✨ cambios');
  assert.deepEqual(credencialesDelPr(base, 'HEAD', d), ['k8s/secrets/a.yaml', 'tls.pem']);
  const cli = spawnSync(process.execPath, [SCRIPT, 'ci', '--base', base, '--head', 'HEAD'], { cwd: d, encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stdout, /::error title=Ficheros de credenciales::k8s\/secrets\/a\.yaml/);
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'ci'], { cwd: d, encoding: 'utf8' }).status, 2);
});

test('hook: salida de Claude («ask») y de Codex («deny» con la explicación, porque no admite «ask»)', () => {
  const entrada = { tool_name: 'Bash', tool_input: { command: 'git reset --hard' } };
  const c = () => ctx();
  const claude = hook('claude', entrada, c);
  assert.equal(claude.hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(claude.hookSpecificOutput.hookEventName, 'PreToolUse');
  const codex = hook('codex', entrada, c);
  assert.equal(codex.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(codex.hookSpecificOutput.permissionDecisionReason, /Codex no puede pedir esa confirmación/);
  assert.equal(hook('claude', { tool_name: 'Edit', tool_input: { command: 'git reset --hard' } }, c), null);
  assert.equal(hook('claude', { tool_name: 'Bash', tool_input: { command: 'ls' } }, c), null);
});

test('CLI del hook: falla abierta con una entrada rota y no imprime nada si no hay nada que decir', () => {
  for (const [entrada, esperado] of [['no es json', ''], ['{"tool_name":"Bash","tool_input":{"command":"ls"}}', '']]) {
    const r = spawnSync(process.execPath, [SCRIPT, 'claude'], { input: entrada, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, esperado);
  }
  const r = spawnSync(process.execPath, [SCRIPT, 'claude'], {
    input: JSON.stringify({ tool_name: 'Bash', cwd: os.tmpdir(), tool_input: { command: 'git clean -fd' } }), encoding: 'utf8' });
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'ask');
});

test('reglasDePeligro devuelve cada hallazgo una vez aunque la orden se lea por dos caminos', () => {
  assert.deepEqual(reglasDePeligro('git reset --hard', ctx()).map((h) => h.id), ['git-reset-hard']);
  assert.deepEqual(reglasDePeligro('git push --force origin main', ctx()).map((h) => h.id), ['git-push-force']);
});

test('gitmoji del tipo convencional en la sugerencia (fix → 🐛, docs → 📝; sin tipo, ✨)', () => {
  assert.deepEqual(conGitmoji('fix(o3): el puerto'), ['🐛 fix(o3): el puerto', 'fix(o3): 🐛 el puerto']);
  assert.deepEqual(conGitmoji('docs: guía'), ['📝 docs: guía', 'docs: 📝 guía']);
  assert.deepEqual(conGitmoji('feat!: rompe'), ['✨ feat!: rompe', 'feat!: ✨ rompe']);
  assert.deepEqual(conGitmoji('PLAT-12 · Paginación'), ['✨ PLAT-12 · Paginación', '✨ PLAT-12 · Paginación']);
});

test('título de gh pr create/edit: sin gitmoji se deniega con la corrección; con él, sin leerlo o con --fill pasa', () => {
  for (const cmd of ['gh pr create --title "fix(o3): el puerto" --body x', "cd w && gh pr create -t 'feat: a; b' -b x",
    'gh pr edit 12 --title="docs: guía"', 'gh pr new -tchore:x', 'bash -c "gh pr create --title chore:x"']) {
    assert.equal(decision(cmd), 'deny', cmd);
  }
  assert.match(evaluar('gh pr create --title "fix(o3): el puerto" --body x', ctx()).motivo, /«🐛 fix\(o3\): el puerto»/);
  for (const cmd of ['gh pr create --title "🐛 fix(o3): el puerto"', 'gh pr create --title "fix: 🐛 a & b" --body "x"',
    'gh pr create --fill', 'gh pr create --title "$TITULO"', 'gh pr edit 3 --body "sin título"', 'gh pr view 3 --json title',
    'echo gh pr create --title "fix: x"', 'gh issue create --title "fix: x"']) {
    assert.equal(decision(cmd), null, cmd);
  }
  assert.deepEqual(titulosDePr('gh pr create --title "a & b" -B main'), ['a & b']);
});

test('modo entrada: la sugerencia del título lleva el gitmoji de su tipo y los bots no se comprueban', () => {
  assert.match(problemaDelTitulo('fix: x', 'User'), /«🐛 fix: x» o «fix: 🐛 x»/);
  assert.equal(problemaDelTitulo('fix: x', 'Bot'), null);
  assert.equal(problemaDelTitulo('⬆️ deps: x', 'User'), null);
});

test('las reglas miran las palabras de cada orden ejecutada, no el texto (revisión de v0.8.4)', () => {
  const casos = [
    ['git commit -m "📝 docs: no hagas git reset --hard en main"', null], ['grep -n mkfs docs/tooling.md', null],
    ['echo dd of=/dev/sda', null], ['dd if=a.img of=b.img', null], ['sudo mkfs.ext4 /dev/sdb', 'ask'],
    ['cat > n.md <<EOF\ngit reset --hard\nEOF', null], ['bash <<EOF\ngit reset --hard\nEOF', 'ask'],
    ['( git reset --hard )', 'ask'], ['(git reset --hard)', 'ask'], ['{ git clean -fd; }', 'ask'], ['! git clean -fd', 'ask'],
    ['if true; then git reset --hard; fi', 'ask'], ['for f in a b; do git reset --hard; done', 'ask'],
    ['echo $(git reset --hard)', 'ask'], ['x=`git clean -fdx`', 'ask'],
    ['sudo -u root rm -rf /', 'ask'], ['nice -n 5 git reset --hard', 'ask'], ['ionice -c3 nice -n19 timeout 60 rm -rf /', 'ask'],
    ['timeout 30 git clean -fdx', 'ask'], ['stdbuf -oL git reset --hard', 'ask'],
  ];
  for (const [cmd, esperado] of casos) assert.equal(evaluar(cmd, ctx(), '/w/proyecto').decision, esperado, cmd);
});

test('rm -rf: la raíz, el HOME, el proyecto y su .git, también entre comillas, con comodín o tras un cd', () => {
  for (const cmd of ['rm -rf "$HOME"', 'rm -rf "${HOME}"', 'rm -rf ~/*', 'rm -rf /*', 'rm -rf ./.git', 'rm -rf /w/proyecto',
    'cd /w/proyecto/src && rm -rf ../', 'cd /w/proyecto && rm -rf ..', `rm -rf ${os.homedir()}`])
    assert.equal(evaluar(cmd, ctx(), '/w/proyecto/src').decision, 'ask', cmd);
  for (const cmd of ['rm -rf node_modules dist', 'rm -rf "$HOME/.cache/x"', 'rm -r .git', 'cd /tmp/x && rm -rf ./build'])
    assert.equal(evaluar(cmd, ctx(), '/w/proyecto').decision, null, cmd);
});

test('git: restore --staged, clean -n y borrar ramas de PR pasan; borrar main o una etiqueta y commit -n preguntan', () => {
  for (const cmd of ['git restore --staged .', 'git clean -n web/', 'git clean -nf', 'git push origin --delete feat/vieja',
    'git branch -d x', 'git commit-tree HEAD^{tree} -m "x"'])
    assert.equal(decision(cmd), null, cmd);
  for (const cmd of ['git restore --staged --worktree .', 'git push origin --delete main', 'git push origin :main',
    'git push origin :refs/tags/v1', 'git commit -n -m "✨ feat: x"', 'git branch -d -f x', 'git push --mirror'])
    assert.equal(decision(cmd), 'ask', cmd);
});

test('gitmoji: el mensaje se lee por palabras (un ; entre comillas no lo corta) y el heredoc de $(cat) no se ejecuta', () => {
  assert.equal(decision('git commit -m "fix: a; b"'), 'deny');
  assert.equal(decision('git commit -am "fix: a"'), 'deny');
  assert.equal(decision('git commit --message="fix: a"'), 'deny');
  assert.equal(decision('git commit -m "✨ feat: a; b"'), null);
  assert.equal(decision('git commit -m "$(cat <<\'EOF\'\n✨ feat: x\n\ncuerpo con git reset --hard\nEOF\n)"'), null);
});

test('fuera de un repo (o si git no responde) el push forzado no pregunta: falla abierta', () => {
  assert.equal(decision('git push -f', ctx({ actual: null, esRepo: false })), null);
  assert.equal(evaluar('git push --force origin main', contextoGit, null).decision, null, 'cwd desconocido');
});

test('ordenes(): cwd por orden con cd y git -C, sustituciones y envoltorios pelados', () => {
  const o = ordenes('cd /a && git -C b status; cd c && ls $(pwd)', '/r');
  assert.deepEqual(o.map((x) => [x.argv[0], x.cwd]), [['pwd', '/r'], ['git', '/a'], ['ls', '/a/c']]);
  assert.deepEqual(ordenes('sudo -u x env A=1 nice -n 3 git status', '/r')[0].argv, ['git', 'status']);
  assert.equal(ordenes('cd "$X" && ls', '/r')[0].cwd, null, 'un cd que no se puede leer deja el cwd desconocido');
});

test('credenciales: git add antes del commit cuenta, en el repo de cada orden (cd y git -C)', () => {
  const { d } = repo();
  fs.mkdirSync(path.join(d, 'web'));
  fs.writeFileSync(path.join(d, 'web', '.env'), 'X=1\n');
  fs.writeFileSync(path.join(d, 'web', 'a.js'), 'x\n');
  const fuera = os.tmpdir();
  for (const cmd of ['git add -A && git commit -m "✨ feat: x"', 'git add . && git commit -m "✨ feat: x"',
    'git add web && git commit -m "✨ feat: x"', `cd ${d} && git add -A && git commit -m "✨ feat: x"`,
    `git -C ${d} add -A && git -C ${d} commit -m "✨ feat: x"`]) {
    const cwd = cmd.startsWith('git add') ? d : fuera;
    const r = evaluar(cmd, contextoGit, cwd);
    assert.equal(r.decision, 'ask', cmd);
    assert.match(r.motivo, /web\/\.env/, cmd);
  }
  for (const cmd of ['git add web/a.js && git commit -m "✨ feat: x"', 'git add -u && git commit -m "✨ feat: x"', 'git add -A'])
    assert.equal(evaluar(cmd, contextoGit, d).decision, null, cmd);
  fs.writeFileSync(path.join(d, '.gitignore'), '.env\n');
  assert.equal(evaluar('git add -A && git commit -m "✨ feat: x"', contextoGit, d).decision, null, '.gitignore manda');
});

test('Revert "<asunto con gitmoji>" vale como commit y como título; la sugerencia de un revert es ⏪️', () => {
  assert.equal(decision('git commit -m \'Revert "✨ feat: x"\''), null);
  assert.equal(decision('git commit -m \'Revert "feat: x"\''), 'deny');
  assert.equal(problemaDelTitulo('Revert "🐛 fix: y"', 'User'), null);
  assert.deepEqual(conGitmoji('revert: x'), ['⏪️ revert: x', 'revert: ⏪️ x']);
  assert.match(problemaDelTitulo('Revert "fix: y"', 'User'), /«⏪️ Revert "fix: y"»/);
});

test('modo entrada: reintenta un 5xx, no un 4xx, y acepta justo 3000 ficheros pero no más', async () => {
  const falsa = (respuestas) => {
    const llamadas = [];
    return { llamadas, fetchImpl: async (url) => { llamadas.push(url); const r = respuestas(url, llamadas.length); return { ok: r.status === 200, status: r.status, json: async () => r.body }; } };
  };
  const sinEspera = async () => {};
  const pagina = (n, nombres = []) => Array.from({ length: n }, (_, i) => ({ status: 'added', filename: nombres[i] ?? `f${i}.js` }));
  let f = falsa((url, n) => (n === 1 ? { status: 502 } : url.endsWith('/pulls/7') ? { status: 200, body: { changed_files: 1 } } : { status: 200, body: pagina(1, ['.env']) }));
  assert.deepEqual(await entradaDelPr({ repo: 'o/r', pr: 7, token: 't', titulo: '✨ x', fetchImpl: f.fetchImpl, esperar: sinEspera }), [
    '.env: nombre de credencial (.env, .pem, .key o secrets/); si es un ejemplo, usa .env.example']);
  assert.equal(f.llamadas.length, 3, 'un 502 y luego las dos llamadas');
  f = falsa(() => ({ status: 404 }));
  await assert.rejects(entradaDelPr({ repo: 'o/r', pr: 7, token: 't', titulo: '✨ x', fetchImpl: f.fetchImpl, esperar: sinEspera }), /404/);
  assert.equal(f.llamadas.length, 1);
  f = falsa((url) => (url.endsWith('/pulls/7') ? { status: 200, body: { changed_files: 3000 } } : { status: 200, body: pagina(100) }));
  assert.deepEqual(await entradaDelPr({ repo: 'o/r', pr: 7, token: 't', titulo: '✨ x', fetchImpl: f.fetchImpl, esperar: sinEspera }), []);
  assert.equal(f.llamadas.length, 31);
  f = falsa(() => ({ status: 200, body: { changed_files: 3001 } }));
  await assert.rejects(entradaDelPr({ repo: 'o/r', pr: 7, token: 't', titulo: '✨ x', fetchImpl: f.fetchImpl, esperar: sinEspera }), /3001 ficheros/);
});

test('.codex/hooks.json: fuera de un repo o sin la guarda no falla (falla abierta)', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(path.dirname(SCRIPT), '..', '.codex', 'hooks.json'), 'utf8'));
  const orden = hooks.hooks.PreToolUse[0].hooks[0].command;
  const fuera = fs.mkdtempSync(path.join(os.tmpdir(), 'guarda-fuera-'));
  dirs.push(fuera);
  const r = spawnSync('sh', ['-c', orden], { cwd: fuera, input: '{"tool_name":"Bash","tool_input":{"command":"git reset --hard"}}', encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});
