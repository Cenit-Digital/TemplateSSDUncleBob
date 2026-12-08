# ADR 0005 — v0.8.6: los PR de Renovate corren en los runners propios

- **Estado:** Aceptado al fusionarse este PR. Decisión de Pablo Hurtado (CTO) del 2026-12-08: Renovate (app de Mend)
  activo en «All repositories» de Cenit-Digital, para «el 100 % de los repositorios» pasados, presentes y futuros. El
  plan del 2026-12-06 recomendaba llevar sus PR a `cenit-runners` (B3 del ADR 0031 de KubernetesInfrastructure).
- **Procedencia:** **[M]** medido en la organización el 2026-12-08 · **[D]** documentación de GitHub Actions sobre
  `pull_request` y forks.

## Contexto

Hasta la v0.8.5, `harness-ci.yml` mandaba los PR de `renovate[bot]` a `ubuntu-latest` aunque el repo tuviera
`CI_RUNNER=cenit-runners`. La idea era no ejecutar en el servidor código de dependencias recién publicadas. Pero los
runners de GitHub están sin cupo en los repos privados **[M]**, así que esos PR se quedaban sin checks. El fusionador
al verde (`fusionar-al-verde`) no los fusionaba nunca, y las actualizaciones de seguridad no llegaban.

## Decisión

1. Los PR de Renovate siguen el mismo camino que cualquier PR del propio repo: con `CI_RUNNER=cenit-runners` corren los
   gemelos `-propio`. En los workflows propagados desaparecen todas las menciones a `renovate[bot]`: en los `if`, en
   `runs-on` y en `OWN_RUNNERS`.
2. Los PR de **forks** siguen fuera de los runners propios (`head.repo.full_name != github.repository`). Renovate empuja
   sus ramas al propio repo, así que no es un fork.
3. Un test (`.harness/test/workflows.test.mjs`) impide que vuelva a aparecer en los workflows propagados una exclusión
   por bot (`renovate[bot]` o `dependabot[bot]`).

## Riesgo aceptado (amplía el del ADR 0016 de KubernetesInfrastructure)

El ADR 0016 aceptó ejecutar en `cenit-runners` el código de los PR del propio repo. Esta decisión añade el **código de
terceros** que trae Renovate: una versión nueva de una dependencia corre en el pod de trabajo de ARC durante la
instalación (scripts de `postinstall`) y los tests.

Lo que lo acota:

- **Pod de ARC sin root, dentro de `container:`** con la imagen oficial de Node fijada por digest.
- **Token de solo lectura:** `permissions: contents: read` en los jobs de PR.
- **Sin credenciales de la plantilla:** `persist-credentials: false` en el checkout, y los secretos del repo no están
  en los jobs de prueba.
- **Sin fusión automática de lo sensible:** el riesgo de cada PR lo sigue clasificando `riesgo.yml`. Lo que toca rutas
  sensibles (workflows, por ejemplo) queda en riesgo 2.
- **Retraso de publicación:** el preset de la organización (`Cenit-Digital/renovate-config`) agrupa las actualizaciones
  ordinarias en la ventana de los lunes de 19 a 23 h (Europe/Madrid). Las de seguridad no esperan.

Lo que no cubre: una dependencia maliciosa podría leer durante el job lo que vea el pod (su red y el token de solo
lectura del run).

**Marcha atrás:** devolver la condición de bot a los gemelos y quitar el test.

## Consecuencias

- Las PR de Renovate tienen checks y se fusionan al verde, como las demás.
- Más trabajos en los runners propios cada lunes por la noche. La cola de ARC tiene tope por scale set, y la mutación
  sigue en su plaza única.
- Un derivado con workflows **propios** que excluyan a Renovate no queda cubierto por este test, porque solo mira los
  propagados. El despliegue de la v0.8.6 los busca y los lista.
