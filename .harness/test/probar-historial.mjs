import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Ejercita el binario de Gitleaks fijado en CI con un marcador sin valor real.
const scanner = fileURLToPath(new URL('../scan-secrets.sh', import.meta.url));
const binary = resolve(process.argv[2]);
const root = mkdtempSync(join(tmpdir(), 'plantilla-secretos-'));
const cwd = join(root, 'repo');
const marker = 'public-test-' + 'fixture-only';
const env = { ...process.env, GITLEAKS_CONFIG: join(root, 'config.toml'),
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'CI', GIT_AUTHOR_EMAIL: 'ci@example.invalid',
  GIT_COMMITTER_NAME: 'CI', GIT_COMMITTER_EMAIL: 'ci@example.invalid' };
const git = (...args) => execFileSync('git', args, {cwd, env, encoding: 'utf8'}).trim();

function commit(text) {
  writeFileSync(join(cwd, 'README.md'), text);
  git('add', 'README.md');
  git('commit', '-qm', 'fixture');
  return git('rev-parse', 'HEAD');
}
function check(mode, base, head, leak) {
  const result = spawnSync('bash', [scanner, binary, mode],
    {cwd, env: {...env, BASE_SHA: base, HEAD_SHA: head}, encoding: 'utf8'});
  assert.equal(result.status, leak ? 1 : 0, result.stderr);
  if (leak) assert.match(result.stderr, /leaks found/);
}

try {
  mkdirSync(cwd);
  writeFileSync(env.GITLEAKS_CONFIG, `[[rules]]\nid="synthetic"\ndescription="CI fixture"\nregex="${marker}"\n`);
  git('init', '-q');
  const base = commit('start');
  const clean = commit('clean');
  check('affected', base, clean, false);
  writeFileSync(join(cwd, 'untracked.txt'), marker);
  check('full', '', '', true);
  rmSync(join(cwd, 'untracked.txt'));
  commit(marker);
  const head = commit('removed');
  check('affected', base, head, true);
  for (const invalid of ['', '--all', 'f'.repeat(40)]) check('affected', invalid, head, true);
  check('full', '', '', true);
  const safe = commit('new clean revision');
  check('affected', head, safe, false);
  writeFileSync(join(cwd, 'untracked.txt'), marker);
  check('affected', head, safe, true);
  rmSync(join(cwd, 'untracked.txt'));

  function checkGitFailure(mode, extraEnv) {
    const result = spawnSync('bash', [scanner, binary, mode], {
      cwd, env: {...env, LC_ALL: 'C', ...extraEnv}, encoding: 'utf8',
    });
    assert.equal(result.status, 128, result.stderr);
  }
  checkGitFailure('full', {GIT_TEST_ASSUME_DIFFERENT_OWNER: '1'});

  // El commit sigue siendo válido cuando falta el contenido de su versión anterior.
  const blob = git('rev-parse', head + ':README.md');
  rmSync(join(cwd, '.git/objects', blob.slice(0, 2), blob.slice(2)));
  checkGitFailure('full', {});
  checkGitFailure('affected', {BASE_SHA: head, HEAD_SHA: safe});
} finally {
  rmSync(root, {recursive: true, force: true});
}
