# Riesgo del PR

> Un nivel de riesgo mecánico por PR, que decide cuánta revisión humana hace falta antes de fusionar. Lo calcula
> `.harness/riesgo.mjs` por las rutas que toca el cambio, **sin LLM**: un modelo que clasifica su propio trabajo es un
> punto único de fallo, y una regla escrita se puede leer, probar y discutir.

## Niveles

| Nivel | Qué cubre | Qué pasa al fusionar (en Cenit Digital) |
| --- | --- | --- |
| `riesgo:0` | Solo documentación: Markdown, `docs/`, plantillas de issue y PR, licencia | Se fusiona al verde |
| `riesgo:1` | El resto: código y configuración corrientes, dependencias | Se fusiona al verde; entra en el muestreo de revisión a posteriori |
| `riesgo:2` | CI y workflows; el arnés y las instrucciones de los agentes (`AGENTS.md`, `CLAUDE.md`, `.claude/`, `.codex/`…); migraciones y esquemas de datos; autenticación, sesiones y permisos; pagos y facturación; secretos y credenciales; infraestructura y despliegue (Kubernetes, Ansible, Terraform, Dockerfile, compose) | **No se fusiona** sin la etiqueta `aprobado-riesgo`, puesta por una persona; un push nuevo la retira |

El nivel del PR es el **máximo** de sus ficheros: un solo workflow tocado hace riesgo 2 un PR de documentación. Un
fichero que encaja en una regla de nivel 2 es 2 aunque sea Markdown (`AGENTS.md`). Un renombrado cuenta por sus dos
nombres: sacar un workflow de `.github/workflows/` no lo saca del nivel 2. Un PR sin ficheros o con más de los que
GitHub deja leer (3000) no baja de nivel por omisión.

El nivel de riesgo **no sustituye** al nivel de la tarea (trivial, pequeño, estándar, crítico): uno es mecánico y el
otro es juicio. Manda el más exigente de los dos.

## Cómo se aplica

- El workflow **«Riesgo del PR»** (`.github/workflows/riesgo.yml`) corre en cada PR con `pull_request_target`: usa el
  clasificador y la configuración **de la rama base**, así que un PR no puede rebajarse el nivel editando sus propias
  reglas, y no ejecuta nada del código del PR (lee sus ficheros por la API). Deja una sola etiqueta `riesgo:N`.
- Cuando llega código nuevo a un PR (`synchronize`), retira `aprobado-riesgo`: la aprobación vale para el código que se
  revisó.
- Qué hace cada nivel al fusionar no lo decide el repo sino la organización (en Cenit Digital, el fusionador automático
  del servidor y el botón de aprobación de Hermes). Fuera de Cenit Digital, la etiqueta sirve igual de señal para la
  protección de rama o para quien fusiona.

## Probarlo en local

```bash
node .harness/riesgo.mjs --base main              # lo que cambia tu rama frente a main
node .harness/riesgo.mjs --files src/a.ts kubernetes/x.yaml
git diff --name-only main... | node .harness/riesgo.mjs --stdin --json
```

## Reglas del proyecto

`harness.config.json` puede **añadir** reglas (globs con `**`, `*`, `?` y `{a,b}`):

```json
{
  "riesgo": {
    "alto": ["src/nucleo/**", "src/**/precios*.ts"],
    "bajo": ["ejemplos/**"]
  }
}
```

`alto` sube a riesgo 2 lo que el proyecto sabe que es delicado; `bajo` marca como documentación lo que no lo parece.
Una regla `bajo` nunca rebaja lo que la plantilla considera riesgo 2. Los nombres con «auth», «sesion», «pago»… se
detectan por palabra separada por `.`, `_`, `-` o `/` (`auth.ts`, `src/pagos/`): un `useAuth.ts` en camelCase no se
detecta, así que si tu proyecto nombra así sus ficheros delicados, añádelos a `riesgo.alto`.
