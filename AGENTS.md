# AGENTS.md — instrucciones para agentes de IA

> Punto de entrada para cualquier agente (Claude Code, Codex, Copilot, OpenCode, Gemini). Corto a propósito (menos de 200 líneas):
> lo detallado vive en `docs/`, léelo solo cuando lo necesites. Las cinco secciones son del proyecto; el bloque final lo gestiona la plantilla.

## 1. Resumen del proyecto

Plantilla de **desarrollo guiado por especificaciones (SSD)**, agnóstica al lenguaje: una política de trabajo (niveles de tarea, puerta humana en dos puntos, delegación por capacidad), un motor mínimo que ejecuta los comandos de tu stack y plantillas de issue y PR. Solo `harness.config.json` cambia por proyecto. Se versiona por tag y se propaga a los derivados con `scripts/harness-upgrade.mjs`.

*Proyecto derivado: sustituye las secciones 1 y 2 por las de tu proyecto; la 3, la 4 y la 5 sirven tal cual. El `/init` de tu herramienta te da un primer borrador (en Claude Code, vuélcalo en `AGENTS.md`, no en `CLAUDE.md`); recórtalo a estas cinco secciones.*

## 2. Ficheros clave

| Ruta | Qué contiene |
| --- | --- |
| `harness.config.json` | Los comandos de tu stack (instalar, test, lint, mutación, build): el único punto que depende del lenguaje (`docs/configuration.md`) |
| `src/` · `tests/` | Código de la aplicación y sus tests |
| `features/<capacidad>.feature` | Spec viva de una capacidad (Given/When/Then); el PR que cambia la capacidad actualiza su `.feature` |
| `docs/` | Detalle por tema: `tdd`, `gherkin`, `verification`, `conventions`, `architecture`, `mutation-testing`, `tooling` y `modelos` (qué modelo es cada nivel en cada herramienta) |
| `CHECKPOINTS.md` | Criterios objetivos de «estado final correcto», para autoevaluarte |
| `.claude/agents/` | Agentes de nivel (`worker_fast`, `worker_balanced`, `reviewer_frontier`), `verificador_hallazgos` y especialistas opt-in de solo lectura |
| `.github/agents/` · `.codex/agents/` · `.opencode/agents/` | Los agentes de nivel y `verificador_hallazgos` para Copilot, Codex y OpenCode, con el mismo cuerpo que los de `.claude/agents/`; el modelo de cada herramienta, en `docs/modelos.md` |
| `.claude/skills/impeccable/` · `.agents/skills/impeccable/` | Skill de diseño Impeccable (toda UI); `.harness/impeccable-gate.mjs` y el workflow «Diseño (Impeccable)» pasan su detector por `ui.paths` (`docs/impeccable.md`) |
| `.github/` | Plantillas de issue de tarea y de PR, y el check «Cuerpo del PR» (`node .harness/pr-body.mjs`) |
| `harness.manifest.json` · `scripts/harness-upgrade.mjs` | Qué es de la plantilla y qué del proyecto; `--check`, `--diff` y `--plan` miran la deriva, `--apply --plan-id` aplica el plan revisado |
| `.harness/plantilla.json` · `.harness/doctor.mjs` | Versión de la plantilla y perfil de este repo (lo escribe `--apply`); `bin/harness doctor` dice si el arnés está completo |
| `.harness/riesgo.mjs` · `.github/workflows/riesgo.yml` · `docs/riesgo.md` | Nivel de riesgo de cada PR por las rutas que toca, y la etiqueta `riesgo:N` |
| `.github/workflows/harness-drift.yml` | Cada semana compara el repo con la plantilla y mantiene una incidencia abierta mientras haya deriva |
| `.harness/impacto-tareas.mjs` | Candidatos de «Impacto en tareas anteriores»: PR e issues previos que tocaron los mismos ficheros (sin LLM, con tope fijo) |
| `docs/memoria-organizacional.md` · `docs/instrucciones-de-usuario.md` · `docs/autonomous.md` | Memoria de la organización, plantilla de instrucciones de usuario y bot de auto-mejora |

## 3. Desarrollo y validación

**Cómo se ejecuta.** Empieza siempre por el entorno: `./init.sh` (POSIX), `pwsh ./init.ps1` (Windows) o `bin/harness init` (`bin\harness.ps1 init` en Windows). Si falla, **para** y resuelve el entorno antes de tocar código. Los comandos de tu stack viven en `harness.config.json` y se invocan siempre a través del arnés, nunca copiados aquí.

| Comando | Para qué |
| --- | --- |
| `bin/harness init` | Verifica el entorno y el arnés |
| `bin/harness test` | La suite de tests |
| `bin/harness mutate [objetivo]` | Prueba de mutación; solo nivel crítico, sobre los módulos que fija el plan |
| `bin/harness verify` | `init` + mutación completa; solo antes de una entrega (el cierre ordinario es `init` + `test`) |

**Al empezar una tarea.** Lee el issue (objetivo, criterios y plan) o lo que pida la persona, y la «Política de trabajo» del final de este fichero. Opcional y no bloqueante, para cualquier herramienta y si tu repo conserva `scripts/sync-memoria.*`: sincroniza la memoria de la organización con `scripts/sync-memoria.sh` (`pwsh scripts/sync-memoria.ps1` en Windows) y revisa en `.memoria-cache/patterns/` los patrones de la categoría de tu tarea antes de diseñar desde cero, respetando su «Cuándo NO aplica»; si falla (sin red o sin acceso), sigue sin ella y anótalo en el PR (`docs/memoria-organizacional.md`).

**Flujo.**
- Trabaja en una **rama nueva** desde la rama por defecto y usa **commits convencionales con gitmoji** (`✨ feat:`, `🐛 fix:`, `📝 docs:`, `♻️ refactor:`, `✅ test:`, `🔧 chore:`).
- Antes de pedir revisión, **revisa tu propio diff**: `/code-review` (Claude Code), `/review` (Codex y Copilot CLI) o, si tu herramienta no trae un comando de revisión, pide el diff a otro agente (`reviewer_frontier` o el equivalente).
- El PR sigue la plantilla de `.github/`; si el cambio es visual, adjunta imágenes o vídeo de antes y después.

## 4. Guardarraíles

- **No saltes la puerta humana:** plan aprobado antes de implementar y diff revisado en local antes de cualquier `git push`.
- **Un test por criterio** del issue; TDD estricto (`docs/tdd.md`) y mutación solo en nivel crítico.
- **Un tema por tarea y por PR**, pequeño y fácil de revisar.
- **Una tarea, una sesión:** el traspaso es el issue y el PR, no el chat. Si lo que te piden se sale del objetivo de la sesión, avisa y propón abrir una sesión nueva con un título; no la sigas aquí. Gasta poco contexto: lee solo lo necesario y resume en vez de pegar.
- **Si no sabes algo, busca en `docs/`** antes de inventarlo.
- **Si te bloqueas** (una herramienta no hace lo que esperas), no inventes un workaround: documenta el bloqueo en el issue o en el PR y para.

## 5. Definición de hecho

Una tarea está hecha cuando se cumple todo esto:

- `bin/harness init` y `bin/harness test` en verde; en nivel crítico, además, la mutación sobre los módulos del plan por encima de `mutation.threshold` (0,8 por defecto).
- Cada criterio del issue tiene su test; si cambió una capacidad, su `features/<capacidad>.feature` está actualizado en el mismo diff.
- El diff está revisado (por ti y, en local, por la persona) y el PR rellena sus bloques y marca la casilla de revisión local.
- El issue tiene las casillas del plan marcadas y «Resultados de la ejecución» rellena.
- El repo queda limpio: sin logs de debug, sin ficheros temporales, sin TODOs sin contexto.

<!-- harness:begin — bloque gestionado por la plantilla: no lo edites aquí; lo reemplaza scripts/harness-upgrade.mjs al aplicar -->
## Arnés SSD (gestionado por la plantilla)

- Entorno y arnés: `bin/harness init` · tests: `bin/harness test` · mutación: `bin/harness mutate [target]`.
- ¿Al día con la plantilla? `bin/harness doctor` (estado local; `--remote` compara con la plantilla publicada). Para actualizar: `node scripts/harness-upgrade.mjs --plan` (solo lectura, da un id) y `--apply --plan-id <id>`.
- Qué es de la plantilla y qué del proyecto: `harness.manifest.json`.

### Invariantes

Esto no se negocia; casi todo lo comprueba la CI o la guarda de shell. Cómo abordar la tarea lo decides tú.

- **Puerta humana.** La persona aprueba el plan antes de implementar y revisa el diff en local antes de cualquier `git push`; un agente interactivo no empuja sin esa revisión.
- **Riesgo 2.** El workflow «Riesgo del PR» etiqueta cada PR (`riesgo:0`, `riesgo:1` o `riesgo:2`) por las rutas que toca (`docs/riesgo.md`). Riesgo 2 (CI, arnés e instrucciones de los agentes, migraciones, autenticación, pagos, secretos, infraestructura) no se fusiona sin que una persona lo apruebe para ese commit, y un agente nunca se lo aprueba a sí mismo.
- **Alcance.** Lo que no pide ningún criterio del issue no se construye.
- **Cola de decisiones.** Una decisión de producto, negocio o arquitectura que el plan no cubre no la toma el agente: va a la «Cola de decisiones» del issue, con opciones y una recomendación, y sigues con lo que no depende de ella.
- **Evidencia.** Nada se da por hecho sin haberlo visto (comando y salida, test, captura); nunca «debería funcionar». Cada criterio de aceptación tiene su test.
- **Issue y PR.** Toda tarea tiene su issue y su PR, que lo enlaza con `Closes #N` y sigue la plantilla de `.github/` (lo comprueba `node .harness/pr-body.mjs`).
- **Commits.** Convencionales con gitmoji (`✨ feat(x): …`); el título del PR también. `.harness/guarda.mjs` deniega lo que no lo cumpla y pide confirmación ante lo que destruye trabajo o historia compartida y ante ficheros con nombre de credencial. Sin persona que conteste (`-p`), no busques otro camino para el mismo resultado: anótalo en la «Cola de decisiones».
- **Secretos.** Ni se escriben en el repo ni se imprimen.
- **Toda interfaz con Impeccable** (`docs/impeccable.md`); Claude Design y la skill `frontend-design` están retirados.

### Método

El método de trabajo (niveles de tarea, delegación por capacidad en `frontier`, `balanced` y `fast`, issues y PR, revisión en dos pasos con `verificador_hallazgos`, diseño y bucle de aprendizaje) está en la skill **`metodo-ssd`** (`.agents/skills/metodo-ssd/SKILL.md`, la misma en `.claude/skills/`). Cárgala al planificar, al delegar, al redactar el issue o el PR y al cerrar.
<!-- harness:end -->
