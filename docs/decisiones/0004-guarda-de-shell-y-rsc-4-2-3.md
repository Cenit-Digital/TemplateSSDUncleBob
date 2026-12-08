# ADR 0004 — v0.8.4: guarda de shell con hooks y lo nuevo de rsc-harness v4.2.3

- **Estado:** Aceptado al fusionarse este PR. Decisión de Pablo Hurtado (CTO) del 2026-12-06: plan `633be679a73f`
  («100 % de los repos de la organización», con gitmoji, guarda de credenciales, recuperación excepcional, modelos de
  Codex vigentes y guardián diario de la organización).
- **Procedencia:** **[R]** leído en `ericrisco/rsc-harness` v4.2.3 (MIT) el 2026-12-06 · **[D]** documentación oficial
  de Claude Code, Codex, GitHub Copilot y OpenCode leída ese día · **[M]** medido en los 27 repos de Cenit-Digital ese
  día.

## Contexto

El ADR 0001 dejó la plantilla **sin hooks**: uno síncrono que corra la suite cuesta minutos por edición y no hace
cumplir nada. El ADR 0003 adoptó ideas de rsc-harness v4.2.2 y dejó fuera sus guardas porque solo actuaban en Claude
Code **[R]**.

rsc-harness v4.2.3 trae cuatro cosas que nos faltan **[R]**:

- una guarda de órdenes peligrosas con un desenvolvedor de shell probado (`targets/shell-unwrap.mjs`);
- una guarda de gitmoji;
- una guarda de ficheros de credenciales;
- una vía de recuperación excepcional cuando la revisión se atasca.

Codex tiene ahora hooks con el mismo esquema que Claude Code (`.codex/hooks.json`, `PreToolUse` sobre `Bash`), pero
**no admite `ask`**: el hook falla y la orden se ejecuta. Además solo carga los hooks del proyecto si se confía en el
repo **[D]**. Copilot y OpenCode no ejecutan esos hooks **[D]**.

## Decisión

1. **Un solo hook, barato y sin red:** `.harness/guarda.mjs` en `PreToolUse`/`Bash`, para Claude Code y para Codex.
   - Gitmoji: deniega y propone el mensaje corregido.
   - Destrucción de trabajo o historia y ficheros de credenciales: `ask` en Claude Code y `deny` con la explicación en
     Codex.
   - Falla abierto.
   - No contradice el ADR 0001: lo que se descartó fueron los hooks de tests.
2. **Se copia** `shell-unwrap.mjs` tal cual y se extrae la lista de gitmoji de rsc, con su cabecera MIT. No se instala
   rsc ni se depende de npm.
3. **Push forzado adaptado a nuestro flujo.** Ramas + PR + squash: el rebase de una rama de PR es normal y pasa. Se
   pregunta solo ante la rama por defecto, `main`, `master`, etiquetas, `--all`, `--mirror`, `--tags` o HEAD separado.
4. **La comprobación vale para todos los asistentes en la CI.** El título con gitmoji y los ficheros de credenciales se
   comprueban en el workflow «Riesgo del PR» (`node .harness/guarda.mjs entrada`, solo API).
   - No van en `harness-ci.yml`, como decía el plan, porque en los derivados ese workflow es del proyecto y no se
     propaga. `riesgo.yml` llega a todos los perfiles y ya corre con la configuración de la rama base.
5. **Recuperación excepcional.** Una sola corrección autorizada por un socio tras la tercera ronda, revisada de forma
   independiente y con el resultado escrito («superada» o «bloqueada»). La comprueba `.harness/pr-body.mjs`
   (`docs/riesgo.md`).
6. **Modelos de Codex vigentes** en `.codex/agents`, `.github/agents` y `docs/modelos.md`.
7. **`.github/copilot-instructions.md`** apunta a `AGENTS.md`, para los IDE de Copilot que no leen `AGENTS.md` **[D]**.
8. **El perfil `minimo` recibe la guarda** (`.harness/guarda.mjs` y sus dos módulos, `.codex/hooks.json` y los
   directorios de agentes de Codex, Copilot y OpenCode enteros).
   - El perfil solo lista entradas exactas de `template`, `optional` o `mixedBlock`: los derivados actualizan con su
     propia copia de `harness-upgrade.mjs`, y la de v0.8.0–v0.8.3 aborta (salida 2) ante cualquier otra entrada.
   - `.claude/settings.json` no entra en el perfil: es JSON mixto y el hook de la guarda lo pone el script de despliegue
     de la organización en cada PR de actualización. Si el fichero es el de una versión de la plantilla, lo reemplaza
     (`--replace-json .claude/settings.json`); si el repo tiene hooks propios (WebEmpresa), añade solo el de la guarda;
     si no existe, lo crea.
   - La primera adopción (un repo sin `harness.manifest.json`) se hace en una sola pasada: `--apply` escribe el manifiesto
     ya adaptado a los ficheros del derivado, y el perfil se elige al desplegar (`minimo` en un repo que nunca tuvo el
     arnés).

## Consecuencias

- En Codex, la primera sesión en cada repo tiene que confiar en el proyecto y aprobar sus hooks con `/hooks` (Codex
  guarda la aprobación contra el hash del hook). Hasta entonces solo rige la CI.
- En sesiones sin persona (`claude -p`, Jobs del Nodo, relevos) un `ask` no se puede contestar. El bloque de
  `AGENTS.md` manda aparcarlo en la «Cola de decisiones» en vez de buscar un rodeo.
- Un PR sin gitmoji en el título queda en rojo en «Riesgo del PR»: se arregla editando el título.
- La guarda necesita `node` en el entorno del asistente. Si falta, el hook falla y la orden sigue (falla abierto).
- El 100 % de la organización lo mide un guardián diario fuera de la plantilla (EcosistemaAgentes,
  `organizacion/guardian_arnes_org.py`).

## v0.8.5: Node 26, el checkout de «Riesgo del PR» y la deriva por el orden (2026-12-08, #108)

Tres arreglos que salieron al desplegar la v0.8.4 en la organización **[M]**:

1. **Node 26 por parejas.** Los workflows de la plantilla fijaban Node 22 dos veces: `setup-node` en el job alojado y
   `node:22-bookworm@sha256:…` en su gemelo propio. Node 26 es la LTS activa y Node 22 deja de tener soporte el
   2027-04-30. Renovate subió en KI solo la mitad propia de `riesgo.yml` y `harness-drift.yml` (KI#1013), y las parejas
   quedaron desparejadas. La v0.8.5 sube las dos mitades de cada pareja a la vez, en todos los workflows, con
   `node:26-bookworm@sha256:9f86aa4e…`, el digest que ya usa KI. Un test exige una sola versión mayor de Node en los
   workflows de la plantilla.
2. **«Riesgo del PR» hace checkout de `github.sha`.** Con `pull_request_target`, el workflow sale del último commit de la
   rama por defecto, pero el checkout iba a `pull_request.base.sha`, que es la base de cuando se abrió o se empujó la PR. Las PR
   abiertas antes de la v0.8.4 corrían el workflow nuevo con los scripts viejos y fallaban con `Cannot find module
   …/.harness/guarda.mjs` (KI#1010, Nodo#210). Ahora el checkout es `github.sha`, que en `pull_request_target` es el
   último commit de la rama por defecto (también en una PR apilada sobre otra rama): el workflow y sus scripts siempre
   coinciden, y sigue sin ser nunca el código del PR. Un test lo exige en todo workflow con `pull_request_target`, y otro,
   que `riesgo.yml` no tenga más disparadores (con `pull_request`, `github.sha` sería el merge con el código del PR). El
   ejemplo `.harness/examples/ci-selective.yml` también pasa a Node 26.
3. **`harness-upgrade --check` no mira el orden del manifiesto.** Comparaba `harness.manifest.json` byte a byte con el
   esperado. En Nodo y Radio, una PR que añadió sus entradas `project` en mitad de la lista dejó el repo «desfasado» sin
   que cambiara nada: la deriva semanal abrió incidencia (Nodo#211, Radio#102) y el guardián de la organización los
   marcó fuera. Ahora las categorías se comparan como conjuntos (claves y listas de rutas ordenadas, sin mirar el
   formato), y `--apply` no reescribe el fichero solo por el orden.
