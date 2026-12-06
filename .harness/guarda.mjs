#!/usr/bin/env node
// guarda.mjs — Guarda de órdenes de shell del arnés (plantilla v0.8.4). Hook PreToolUse(Bash) de Claude Code
// (.claude/settings.json) y de Codex (.codex/hooks.json), y comprobación de la CI:
//
//   node .harness/guarda.mjs claude            # hook: lee el JSON de PreToolUse por stdin
//   node .harness/guarda.mjs codex             # hook de Codex: no admite «ask», así que pedir confirmación es «deny»
//   node .harness/guarda.mjs ci --base A --head B   # local o CI con checkout: ficheros de credenciales entre dos commits
//   node .harness/guarda.mjs entrada --repo o/r --pr N   # «Riesgo del PR»: título con gitmoji y credenciales, por la API
//
// Qué hace (absorbe danger-guard y gitmoji-guard de rsc-harness v4.2.3, nivel «technical»):
//   - Pide confirmación ante lo que destruye trabajo o historia compartida sin vuelta atrás (la lista FOR_EVERYONE de
//     rsc): push forzado (también con lease) a la rama por defecto o a etiquetas, reset --hard, clean -f, checkout -- . /
//     restore ., --no-verify, branch -D, dd sobre /dev, mkfs y rm -rf de la raíz, el HOME, el proyecto o .git.
//     Adaptación nuestra: el push forzado a una rama de PR no pregunta, porque el rebase de un PR es el flujo normal.
//   - Pide confirmación antes de un commit o un push que lleve ficheros con nombre de credencial (.env, .env.*, *.pem,
//     *.key, secrets/), salvo .env.example/.sample/.template/.simulado. rsc no lo hace en nivel técnico; aquí sí.
//   - Exige gitmoji en los `git commit -m` que puede leer (`✨ feat(x): …` o `feat(x): ✨ …`); si no, lo deniega con la
//     forma de corregirlo, con el gitmoji de su tipo (fix → 🐛, docs → 📝…). Igual con el título de `gh pr create|edit
//     --title`, que es el asunto del squash; el modo `entrada` lo vuelve a comprobar en «Riesgo del PR».
// Lo que no puede leer con certeza lo deja pasar, y si algo falla por dentro también: una guarda que adivina o que rompe
// la shell acaba desactivada. Sin dependencias.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as SH from './shell-unwrap.mjs';
import { commitMessages, hasGitmoji } from './gitmoji.mjs';

const PREFIJO = 'Arnés de Cenit';
const EXCEPCIONES_ENV = ['example', 'sample', 'template', 'simulado'];

/** ¿Es un nombre de fichero de credenciales? La misma regla en el hook y en la CI. */
export function esNombreDeCredencial(ruta) {
  const p = String(ruta).replace(/\\/g, '/');
  if (/(?:^|\/)secrets\//i.test(p) || /\.(?:pem|key)$/i.test(p)) return true;
  const env = p.match(/(?:^|\/)\.env(?:\.([^/]+))?$/i);
  return Boolean(env) && !(env[1] && EXCEPCIONES_ENV.includes(env[1].toLowerCase()));
}

// Pathspecs para preguntar a git por el historial que se va a publicar (mismas reglas que esNombreDeCredencial).
const PATHSPECS = ['**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/secrets/**'].map((p) => ':(top,glob,icase)' + p)
  .concat(EXCEPCIONES_ENV.map((e) => ':(top,exclude,glob,icase)**/.env.' + e));

// --- Contexto de git (inyectable en los tests) ------------------------------------------------------------------------
export function contextoGit(cwd) {
  const git = (args) => spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'],
  });
  const salida = (args) => { const r = git(args); return r.status === 0 ? r.stdout.trim() : null; };
  return {
    esRepo: () => git(['rev-parse', '--git-dir']).status === 0,
    ramaPorDefecto: () => (salida(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']) || 'origin/main')
      .replace(/^[^/]+\//, ''),
    ramaActual: () => salida(['symbolic-ref', '--quiet', '--short', 'HEAD']),
    esEtiqueta: (nombre) => git(['show-ref', '--verify', '--quiet', `refs/tags/${nombre}`]).status === 0,
    git,
  };
}

// --- Qué ejecuta de verdad la orden (de danger-guard de rsc) ----------------------------------------------------------
const WRAPPERS = /^(sudo|doas|env|command|time|nohup|xargs)$/i;
const SHELLS = /^(bash|sh|zsh|dash|ksh)$/i;

function ejecuta(segmento, bin) {
  const tokens = segmento.trim().split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < tokens.length) {
    const limpio = tokens[i].replace(/^['"]/, '');
    if (WRAPPERS.test(limpio) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(limpio)) { i += 1; continue; }
    if (SHELLS.test(limpio)) {
      i += 1;
      while (i < tokens.length && /^-/.test(tokens[i])) i += 1;
      continue;
    }
    return limpio === bin || limpio.endsWith(`/${bin}`);
  }
  return false;
}

function segmentos(cmd) {
  let desenvueltos = [];
  try { desenvueltos = SH.expand(cmd); } catch { desenvueltos = []; }
  return [...new Set([...cmd.split(/\|\||&&|[|;&\n]/), ...desenvueltos].map((s) => s.trim()).filter(Boolean))];
}

// `git` con opciones globales delante del subcomando (`git -C . reset`, `git -c k=v push`).
const GIT = String.raw`\bgit\s+(?:(?:-[Cc]\s+\S+|--\S+)\s+)*`;
const GIT_PUSH = String.raw`${GIT}push\b`;

function rmRecursivoForzado(cmd) {
  if (!/\brm\b/.test(cmd)) return false;
  return segmentos(cmd).some((s) => {
    if (!ejecuta(s, 'rm')) return false;
    const flags = s.split(/\s+/).filter((t) => /^--?[A-Za-z]/.test(t));
    return flags.some((f) => /^--recursive$/i.test(f) || /^-[A-Za-z]*r/i.test(f))
      && flags.some((f) => /^--force$/i.test(f) || /^-[A-Za-z]*f/i.test(f));
  });
}

const OPCIONES_CON_VALOR = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);

/** Destinos de un `git push` forzado que reescriben historia compartida (vacío si solo toca ramas de PR). */
export function destinosProtegidos(segmento, ctx) {
  const palabras = (() => { try { return SH.words(segmento).map((w) => w.text); } catch { return segmento.split(/\s+/); } })();
  const i = palabras.findIndex((w) => w === 'push');
  if (i < 0) return [];
  const opciones = [];
  const posicionales = [];
  for (let j = i + 1; j < palabras.length; j++) {
    const w = palabras[j];
    if (OPCIONES_CON_VALOR.has(w)) { j++; continue; }
    if (w.startsWith('-')) opciones.push(w); else posicionales.push(w);
  }
  const refspecs = posicionales.slice(1);
  const forzado = opciones.some((o) => /^(--force|-f|--force-with-lease(=.*)?|--force-if-includes)$/.test(o) || /^-[a-z]*f/.test(o))
    || refspecs.some((r) => r.startsWith('+'));
  if (!forzado) return [];
  if (opciones.some((o) => ['--all', '--mirror', '--tags', '--branches'].includes(o))) return ['todas las ramas o etiquetas'];
  const porDefecto = ctx.ramaPorDefecto();
  const protegido = (rama) => rama === porDefecto || rama === 'main' || rama === 'master';
  if (refspecs.length === 0) {
    const actual = ctx.ramaActual();
    return actual && !protegido(actual) ? [] : [actual || 'HEAD separado'];
  }
  const salida = [];
  for (const spec of refspecs) {
    const destino = (spec.includes(':') ? spec.slice(spec.indexOf(':') + 1) : spec).replace(/^\+/, '');
    if (!destino) continue;
    const corto = destino.replace(/^refs\/heads\//, '');
    if (destino.startsWith('refs/tags/') || ctx.esEtiqueta(corto)) salida.push(`la etiqueta ${corto}`);
    else if (corto === 'HEAD' ? protegido(ctx.ramaActual() || '') : protegido(corto)) salida.push(`la rama ${corto}`);
  }
  return salida;
}

/** Reglas de peligro (lista FOR_EVERYONE de rsc) con la adaptación del push. Devuelve [{id, motivo}]. */
export function reglasDePeligro(cmd, ctx) {
  const git = (re) => segmentos(cmd).filter((s) => ejecuta(s, 'git') && re.test(s));
  const hallazgos = [];
  const push = git(new RegExp(String.raw`${GIT_PUSH}[^|;&]*(--force|\s-[a-z]*f\b|\s\+[^\s+])`, 'i'));
  const destinos = [...new Set(push.flatMap((s) => destinosProtegidos(s, ctx)))];
  {
    if (destinos.length) hallazgos.push({ id: 'git-push-force', motivo: `hace un push forzado a ${destinos.join(', ')} y reescribe historia compartida` });
  }
  const reglas = [
    ['git-reset-hard', new RegExp(String.raw`${GIT}reset\b[^|;&]*--hard\b`, 'i'), 'tira el trabajo sin commit, y commits si retrocede, sin vuelta atrás (git reset --hard)'],
    ['git-clean', new RegExp(String.raw`${GIT}clean\b[^|;&]*-[a-z]*f`, 'i'), 'borra para siempre los ficheros sin seguimiento (git clean -f)'],
    ['git-discard', new RegExp(String.raw`${GIT}(checkout\s+(--\s+)?\.|restore\s+(--(staged|worktree)\s+)*\.)(\s|$|[|;&])`, 'i'), 'descarta todos los cambios sin commit del árbol (git checkout -- . / git restore .)'],
    ['git-no-verify', new RegExp(String.raw`${GIT}(commit|push|merge|rebase|am|cherry-pick)\b.*\s--no-verify\b`, 'i'), 'se salta los hooks de git del proyecto (--no-verify)'],
    ['git-branch-D', new RegExp(String.raw`${GIT}branch\b[^|;&]*\s-D\b`), 'borra a la fuerza una rama aunque su trabajo no esté fusionado (git branch -D)'],
  ];
  for (const [id, re, motivo] of reglas) if (git(re).length) hallazgos.push({ id, motivo });
  if (/\bdd\b[^|;&]*\bof=\/dev\//i.test(cmd)) hallazgos.push({ id: 'dd-disk', motivo: 'sobrescribe un disco entero (dd of=/dev/…)' });
  if (/\bmkfs(\.\w+)?\b/i.test(cmd)) hallazgos.push({ id: 'mkfs', motivo: 'formatea un sistema de ficheros (mkfs)' });
  if (rmRecursivoForzado(cmd) && /\brm\b[^|;&]*\s(\/|~\/?|\$HOME\/?|\.\/?|\.\.\/?|\*|\.git\/?)(\s|$|[|;&])/.test(cmd)) {
    hallazgos.push({ id: 'rm-rf-root', motivo: 'borra de forma recursiva el proyecto, el HOME o la raíz' });
  }
  return hallazgos;
}

/** Ficheros con nombre de credencial que un `git commit` o `git push` de la orden llevaría (de danger-guard v4.2.3). */
export function credencialesQueSeEntregan(cmd, ctx) {
  if (!/\bgit\b/.test(cmd) || !/\b(?:commit|push)\b/.test(cmd) || !ctx.esRepo()) return [];
  const encontrados = new Set();
  for (const segmento of (() => { try { return SH.expand(cmd); } catch { return []; } })().concat(cmd.split(/&&|\|\||[;\n]/))) {
    if (!ejecuta(segmento, 'git')) continue;
    let palabras;
    try { palabras = SH.words(segmento).map((w) => w.text); } catch { continue; }
    const k = palabras.findIndex((w) => w === 'commit' || w === 'push');
    if (k < 0) continue;
    const [accion, ...args] = palabras.slice(k);
    if (accion === 'commit') {
      const seleccion = [];
      const rutas = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--') { rutas.push(...args.slice(i + 1)); break; }
        if (!a.startsWith('-')) { rutas.push(a); continue; }
        if (['--all', '--include', '--only'].includes(a)) seleccion.push(a);
        if (/^-[^-]/.test(a)) for (const f of ['a', 'i', 'o']) if (a.slice(1).split(/[mFCct]/)[0].includes(f)) seleccion.push('-' + f);
        if (/^-[^-]*[mFCct]$/.test(a) || ['--message', '--file', '--reuse-message', '--reedit-message', '--template',
          '--author', '--date', '--fixup', '--squash', '--cleanup', '--trailer'].includes(a)) i++;
      }
      const previa = ctx.git(['-c', 'status.renames=false', 'commit', '--dry-run', '--porcelain', '-z',
        '--untracked-files=no', ...seleccion, '--', ...rutas]);
      if (previa.status !== 0 && !previa.stdout) continue;
      for (const item of String(previa.stdout || '').split('\0')) {
        if (/^[AMTC]/.test(item) && esNombreDeCredencial(item.slice(3))) encontrados.add(item.slice(3));
      }
    } else {
      if (args.some((a) => ['--delete', '-d', '--dry-run', '-n'].includes(a))) continue;
      const r = ctx.git(['log', '--format=', '--name-only', '-m', '--full-history', '--no-renames', '--diff-filter=ACMT',
        'HEAD', '--not', '--remotes', '--', ...PATHSPECS]);
      if (r.status === 0) for (const p of r.stdout.split('\n').filter(Boolean)) encontrados.add(p);
    }
  }
  return [...encontrados].sort();
}

// Gitmoji que corresponde a cada tipo de commit convencional (gitmoji.dev); sin tipo conocido, ✨.
const GITMOJI_DEL_TIPO = {
  feat: '✨', fix: '🐛', docs: '📝', refactor: '♻️', test: '✅', perf: '⚡️', chore: '🔧', build: '📦️', ci: '👷',
  style: '🎨', revert: '⏪️', security: '🔒️', deps: '⬆️', release: '🔖',
};
const TIPO = /^([a-zA-Z]+)(\([^)]*\))?!?:\s*/;
const TABLA = '(✨ funcionalidad · 🐛 arreglo · 📝 docs · ♻️ refactor · ✅ tests · ⚡️ rendimiento · 🔧 configuración · 👷 CI · 🔖 versión; tabla en gitmoji.dev)';

/** Las dos formas válidas de un asunto sin gitmoji, con el gitmoji de su tipo: [delante, tras el tipo]. */
export function conGitmoji(asunto) {
  const t = String(asunto ?? '').trim();
  const tipo = TIPO.exec(t)?.[1]?.toLowerCase();
  const g = GITMOJI_DEL_TIPO[tipo] ?? '✨';
  return [`${g} ${t}`, TIPO.test(t) ? t.replace(TIPO, (m) => `${m.trimEnd()} ${g} `) : `${g} ${t}`];
}

/** Títulos legibles de `gh pr create|new|edit --title/-t` en la orden (sin variables de shell, que no se pueden leer). */
export function titulosDePr(cmd) {
  if (!/\bgh\b/.test(cmd) || !/\bpr\b/.test(cmd)) return [];
  let trozos;
  try { trozos = SH.expand(cmd); } catch { return []; }
  const titulos = new Set();
  for (const s of trozos) {
    if (!ejecuta(s, 'gh')) continue;
    let palabras;
    try { palabras = SH.words(s).map((w) => w.text); } catch { continue; }
    const k = palabras.findIndex((w, i) => w === 'pr' && ['create', 'new', 'edit'].includes(palabras[i + 1]));
    if (k < 0) continue;
    const args = palabras.slice(k + 2);
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const v = a === '--title' || a === '-t' ? args[i + 1]
        : a.startsWith('--title=') ? a.slice('--title='.length)
          : /^-t[^-]/.test(a) ? a.slice(2) : undefined;
      if (typeof v === 'string' && v.trim() && !v.includes('$') && !v.includes('`')) titulos.add(v);
    }
  }
  return [...titulos];
}

/** Decisión para una orden: {decision: 'deny'|'ask'|null, motivo}. deny gana a ask. */
export function evaluar(cmd, ctx) {
  const sinGitmoji = commitMessages(cmd).filter((m) => !hasGitmoji(m));
  if (sinGitmoji.length) {
    const asunto = sinGitmoji[0].split(/\r?\n/, 1)[0].trim();
    const [delante, tras] = conGitmoji(asunto);
    return {
      decision: 'deny',
      motivo: `${PREFIJO}: el mensaje del commit no lleva gitmoji («${asunto}»). Repite el commit con el gitmoji delante `
        + `o tras el tipo: «${delante}» o «${tras}» ${TABLA}.`,
    };
  }
  const titulo = titulosDePr(cmd).find((t) => !hasGitmoji(t));
  if (titulo !== undefined) {
    const [delante, tras] = conGitmoji(titulo.trim());
    return {
      decision: 'deny',
      motivo: `${PREFIJO}: el título del PR no lleva gitmoji («${titulo.trim()}») y es el asunto del squash; «Riesgo del PR» `
        + `lo dejaría en rojo. Repite la orden con «${delante}» o «${tras}» ${TABLA}.`,
    };
  }
  const motivos = reglasDePeligro(cmd, ctx).map((h) => h.motivo);
  const credenciales = credencialesQueSeEntregan(cmd, ctx);
  if (credenciales.length) motivos.push(`entregaría ficheros con nombre de credencial (${credenciales.slice(0, 5).join(', ')}); revisa qué se sube`);
  if (!motivos.length) return { decision: null, motivo: '' };
  return { decision: 'ask', motivo: `${PREFIJO}: esta orden ${motivos.join('; ')}. No tiene vuelta atrás: la confirma la persona.` };
}

function salidaHook(asistente, { decision, motivo }) {
  if (!decision) return null;
  // Codex no admite «ask» en PreToolUse (lo marca como fallo del hook y sigue): pedir confirmación es denegar y explicarlo.
  const final = asistente === 'codex' && decision === 'ask' ? 'deny' : decision;
  const texto = asistente === 'codex' && decision === 'ask'
    ? `${motivo} Codex no puede pedir esa confirmación: explícale el riesgo a la persona y, si la quiere, que la ejecute ella.`
    : motivo;
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: final, permissionDecisionReason: texto } };
}

export function hook(asistente, entrada, ctxDe = contextoGit) {
  const herramienta = entrada?.tool_name ?? entrada?.toolName;
  const cmd = entrada?.tool_input?.command ?? entrada?.toolInput?.command;
  if (herramienta !== 'Bash' || typeof cmd !== 'string' || !cmd) return null;
  return salidaHook(asistente, evaluar(cmd, ctxDe(entrada.cwd || process.cwd())));
}

/** CI: ficheros con nombre de credencial que el PR añade o cambia entre base y head. */
export function credencialesDelPr(base, head, cwd = process.cwd()) {
  const r = spawnSync('git', ['-C', cwd, 'diff', '--name-only', '--no-renames', '--diff-filter=ACMT', `${base}...${head}`],
    { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git diff ${base}...${head} falló: ${(r.stderr || '').trim()}`);
  return r.stdout.split('\n').filter(Boolean).filter(esNombreDeCredencial);
}

/** Título del PR: gitmoji como en los commits (el squash usa el título). Los PR de bots y de la App no se comprueban. */
export function problemaDelTitulo(titulo, tipoAutor) {
  if (tipoAutor === 'Bot') return null;
  return hasGitmoji(titulo ?? '') ? null
    : `el título del PR no lleva gitmoji («${String(titulo ?? '').trim()}»): edítalo a «${conGitmoji(titulo)[0]}» o «${conGitmoji(titulo)[1]}»`;
}

/** Entrada del PR por la API (sin ejecutar nada del PR): ficheros de credenciales añadidos o cambiados y título. */
export async function entradaDelPr({ repo, pr, token, titulo, tipoAutor, fetchImpl = fetch }) {
  const problemas = [];
  const t = problemaDelTitulo(titulo, tipoAutor);
  if (t) problemas.push(t);
  for (let pagina = 1; pagina <= 30; pagina++) {
    const r = await fetchImpl(`https://api.github.com/repos/${repo}/pulls/${pr}/files?per_page=100&page=${pagina}`, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (!r.ok) throw new Error(`GitHub respondió ${r.status} al listar los ficheros del PR`);
    const lote = await r.json();
    if (!Array.isArray(lote)) throw new Error('GitHub devolvió una lista de ficheros no válida');
    for (const f of lote) {
      if (f.status !== 'removed' && esNombreDeCredencial(f.filename)) problemas.push(`${f.filename}: nombre de credencial (.env, .pem, .key o secrets/); si es un ejemplo, usa .env.example`);
    }
    if (lote.length < 100) return problemas;
  }
  throw new Error('el PR tiene más de 3000 ficheros: no se puede comprobar entero');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const modo = process.argv[2];
  if (modo === 'ci') {
    const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
    if (!arg('--base') || !arg('--head')) { console.log('Uso: node .harness/guarda.mjs ci --base <sha> --head <sha>'); process.exit(2); }
    const ficheros = credencialesDelPr(arg('--base'), arg('--head'));
    if (ficheros.length === 0) console.log('[OK]    El PR no añade ni cambia ficheros con nombre de credencial.');
    for (const f of ficheros) console.log(`::error title=Ficheros de credenciales::${f.replace(/[\r\n%]/g, ' ')}: nombre de credencial (.env, .pem, .key o secrets/); si es un ejemplo, usa .env.example`);
    process.exitCode = ficheros.length ? 1 : 0;
  } else if (modo === 'entrada') {
    const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (!arg('--repo') || !arg('--pr') || !token) { console.log('Uso: GITHUB_TOKEN=… PR_TITLE=… node .harness/guarda.mjs entrada --repo o/r --pr N'); process.exit(2); }
    entradaDelPr({ repo: arg('--repo'), pr: arg('--pr'), token, titulo: process.env.PR_TITLE, tipoAutor: process.env.PR_AUTOR_TIPO })
      .then((problemas) => {
        if (problemas.length === 0) console.log('[OK]    Título con gitmoji y sin ficheros con nombre de credencial.');
        for (const p of problemas) console.log(`::error title=Entrada del PR::${p.replace(/[\r\n%]/g, ' ')}`);
        process.exitCode = problemas.length ? 1 : 0;
      })
      .catch((e) => { console.log(`::error title=Entrada del PR::${e.message}`); process.exitCode = 2; });
  } else if (modo === 'claude' || modo === 'codex') {
    try {
      const salida = hook(modo, JSON.parse(readFileSync(0, 'utf8') || '{}'));
      if (salida) process.stdout.write(JSON.stringify(salida));
    } catch { /* falla abierta: nunca rompe la shell */ }
  } else {
    console.log('Uso: node .harness/guarda.mjs claude|codex (hook, JSON por stdin) | ci --base <sha> --head <sha>');
    process.exitCode = 2;
  }
}
