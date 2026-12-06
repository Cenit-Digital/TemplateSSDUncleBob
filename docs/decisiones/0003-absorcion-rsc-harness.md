# ADR 0003 — v0.8: la plantilla absorbe ideas de rsc-harness, sin instalarlo

- **Estado:** Aceptado al fusionarse este PR. Decisión de Pablo Hurtado (CTO) del 2026-12-02, tras revisar el plan de
  la iniciativa «rsc-harness en la factoría y torre de control de agentes».
- **Procedencia:** **[R]** leído en el repositorio `ericrisco/rsc-harness` (v4.2.2, licencia MIT) y su web el
  2026-12-02 · **[V]** transcripción automática de los vídeos «Ninguna metodología de programación con IA es la
  correcta» y «Programar con agentes ya no basta: monta tu Software Factory», leída el 2026-12-02 · **[M]** medido en
  los 24 repos de Cenit-Digital ese día.

## Contexto

rsc-harness es un «meta-arnés» que se instala con `npx @ericrisco/rsc onboard`: memoria en Markdown, conexiones a
herramientas, 273 skills, tres carriles de trabajo (Answer, FTD, ASDD), un nivel de riesgo por cambio (0/1/2) con panel
de *refuters* y un verificador de hallazgos, alta en dos pasos con id de plan y versión fijada por repo **[R]**. Sus
vídeos critican el desarrollo guiado por especificaciones clásico (verificar solo con tests deja que el agente añada lo
que nadie pidió) y piden que el agente aparque las decisiones de producto en una cola en vez de tomarlas, que verifique
dentro de cada tarea y que la clasificación de riesgo la haga código y no un modelo **[V]**.

En Cenit-Digital ningún derivado estaba en la versión vigente de esta plantilla (dos en v0.4.2, cuatro en v0.5.x y el
resto en v0.6 con piezas de v0.7 copiadas a mano), no había fichero de versión por repo y seis repos no tenían arnés
**[M]**.

## Decisión

No se instala rsc-harness: se autoactualiza desde npm al empezar cada sesión con código de un único mantenedor, en un
servidor con credenciales de producción y agentes sin confirmación; duplicaría este arnés; y sus guardas solo actúan
en Claude Code **[R]**. La plantilla adopta, adaptadas, estas piezas:

| Idea | En la plantilla |
| --- | --- |
| Nivel de riesgo 0/1/2 por rutas, en código | `.harness/riesgo.mjs`, workflow «Riesgo del PR», `docs/riesgo.md` |
| Verificador que parte de que el hallazgo es falso, tres rondas | Agente `verificador_hallazgos` en las cuatro herramientas |
| Alta en dos pasos con id de plan | `harness-upgrade.mjs --plan` y `--apply --plan-id` |
| Versión fijada por repo | `.harness/plantilla.json` (versión y perfil), escrito por `--apply` |
| Diagnóstico | `bin/harness doctor` (`--json`, `--remote`) |
| Fuera de alcance, cola de decisiones, evidencia observada, verificación por tarea | Bloque gestionado de `AGENTS.md` y plantilla de issue |
| Adopción en repos sin código de aplicación | Perfil `minimo` del manifiesto |
| Deriva visible sin propagación automática | `harness-drift.yml`: una incidencia por repo mientras haya deriva; la actualización sigue siendo un PR revisado, como fijó el ADR 0001 |

No se adoptan la wiki `02-DOCS`, `01-TOOLS`, el catálogo de skills ni la autoactualización.

## Consecuencias

- Cada PR lleva `riesgo:N`. Qué hace cada nivel al fusionar lo decide la organización: en Cenit-Digital el fusionador
  automático retiene todo riesgo 2 y lo fusiona un socio con el botón de Hermes (la herramienta ⚠ `merge_pull_request`
  del Nodo, que fusiona con la App `cenit-factoria`). No hay etiqueta de aprobación en la plantilla: una etiqueta la puede
  poner la misma cuenta con la que trabajan los agentes, y retirarla a tiempo tras cada push depende de carreras de eventos. Como `AGENTS.md`, `CLAUDE.md` y `.harness/` son riesgo 2, toda
  actualización del arnés en un derivado necesita esa aprobación.
- La versión de la plantilla deja de deducirse de los commits: está en `.harness/plantilla.json` y la lee `doctor`.
- Para publicar una versión, `.harness/plantilla.json` de la plantilla debe llevar la misma versión que el tag.

## v0.8.1: lo que enseñó el primer despliegue

Antes de propagar la v0.8.0 se comparó cada fichero que difería en los 15 derivados con todas las versiones de la plantilla
**[M]**. Lo que coincidía con una versión antigua estaba solo desfasado; lo que no coincidía con ninguna era una mejora o una
personalización local, y la v0.8.1 la recoge antes de propagar nada:

- `harness.manifest.json` ya no se sustituye a ciegas: se conservan las entradas `project` que añadió el derivado (los tests
  de KubernetesInfrastructure comprueban las suyas y se habrían roto).
- La guarda de los repos de Nails pasa a la plantilla: un PR que viene de un fork nunca corre en los runners propios
  (`pr-body.yml` e `impeccable.yml`; `harness-ci.yml` ya la tenía), con un test que la exige en todo workflow.
- Toda acción de los workflows va fijada por SHA con su versión en un comentario (`actions/checkout` v7.0.1, como ya hacía
  KubernetesInfrastructure), también con un test.
- La documentación de CI propia de un proyecto va en `docs/ci-proyecto.md` (Actas y WebNails la tenían en el fichero de la
  plantilla).

## v0.8.2: los tests de la plantilla dentro de los derivados

Al abrir los primeros PR de despliegue, la CI de varios derivados falló **[M]**: conservan copias de los tests de la plantilla
(`.harness/test/`) y de la fuente del bloque (`.harness/agents-block.md`) y las ejecutan, y la plantilla pide que su manifiesto
clasifique cada fichero rastreado. La v0.8.2:

- Adapta el manifiesto del derivado a sus ficheros: conserva sus entradas `project` y `excluded` propias y quita las de la
  plantilla que allí no existen (las `optional` se quedan: borrar un especialista no es deriva).
- Marca como solo de la plantilla los tests que comprueban ficheros que en un derivado son del proyecto (su `harness-ci.yml`,
  su `incidencias-ci.yml`); fuera de la plantilla se saltan con el motivo. `workflows.test.mjs` solo mira, fuera de ella, los
  workflows que la plantilla propaga.
- El despliegue actualiza las copias de esos tests que el derivado conserva sin tocar, y respeta las personalizadas (las que no
  coinciden con ninguna versión de la plantilla, como la de Transcribir, que declara ahí sus ficheros).

Probado antes de publicar en seis derivados reales (Actas, Holded, Transcribir, ReunionesVdoNinja, Scrapear y Portal): 0 fallos
en los tests que ejecuta su CI.

## v0.8.3: deriva falsa en `harness-drift.yml`

El primer run de deriva en los derivados con perfil «minimo» (DocsTemplate, 2026-12-05) marcó `harness.manifest.json` como
diferente aunque el repo estaba al día **[M]**. Causa, comprobada en un run real con el mismo contenedor: `actions/checkout`
añade `safe.directory` a un HOME temporal que desaparece al terminar su paso; el job corre con `HOME=/github/home`, el checkout
es de otro uid (`1001`) y `git ls-files` falla con `fatal: detected dubious ownership`. `harness-upgrade` tolera ese fallo, no
puede adaptar el manifiesto a los ficheros rastreados y lo compara en crudo con el de la plantilla. Con `safe.directory` puesto,
el mismo check da «15 ficheros de plantilla sin deriva». La v0.8.3 añade al workflow el paso que ya usa `harness-ci.yml`
(`GIT_CONFIG_*` en `GITHUB_ENV`) y un test que lo exige. Sin cambios en la herramienta.
