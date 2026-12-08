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
