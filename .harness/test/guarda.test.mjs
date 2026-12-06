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
import { esNombreDeCredencial, evaluar, hook, reglasDePeligro, credencialesDelPr, contextoGit, conGitmoji, titulosDePr, problemaDelTitulo } from '../guarda.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'guarda.mjs');
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** Contexto falso: rama actual y etiquetas a medida, sin repo (las credenciales no entran). */
const ctx = ({ actual = 'feat/x', porDefecto = 'main', etiquetas = [] } = {}) => ({
  esRepo: () => false, ramaPorDefecto: () => porDefecto, ramaActual: () => actual,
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
