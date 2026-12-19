# Arquitectura

## Piezas
```
VS Code (Copilot)                         Perfil del usuario              Repo de tests
┌───────────────┐   execute    ┌──────────────────────────┐        ┌─────────────────────┐
│ qach (agente) │─────────────▶│ CLI qach (Node, sin deps) │───────▶│ .qach/ (excluido)   │
│  └ subagentes │◀── salida ───│  comandos · supervisor    │        │ confs envoltorio    │
└───────────────┘   corta      └──────────────────────────┘        │ .qach-<run>.* (temp)│
        ▲  skills (~/.copilot/skills)                               └─────────────────────┘
        └─ agentes (~/.copilot/agents) generados por `qach setup`
```
- **Agentes** (`plantillas/copilot/*.agent.md`): cuerpos cortos con roles, reglas y a quién delegar. Están en inglés. `qach setup` los renderiza con el idioma en que le hablan al usuario (`--lang`), los modelos de `modelos.json` (o los tuyos), las tools del MCP de Jira si existe y el comando del CLI.
- **Skills** (`skills/qach-*`): el detalle que se carga solo cuando hace falta, más referencias por stack y plantillas. El campo `skills:` de cada agente limita qué skills ve.
- **CLI** (`src/`): todo lo determinístico. Cada comando devuelve `{codigo, lineas}`; la salida se recorta a 30 líneas.

## Módulos del CLI
| Módulo | Responsabilidad |
|---|---|
| `config.js` | Defaults, lectura y escritura de `.qach/config.json` y `estado.json` |
| `detectar.js` | Stack, plataforma, confs, targets y rutas (análisis estático de la conf de WDIO y Playwright) |
| `gherkin.js` · `steps.js` | Parser de features (EN/ES, Outline, Background) y de step definitions (Cucumber Expressions y regex) |
| `buscar.js` | Resolución de "lo que dijo el usuario" a un feature: ruta, alias o puntaje por tokens |
| `adaptadores/` | Comando y conf envoltorio por stack (wdio, playwright, genérico) |
| `lote.js` | Lotes y corridas en `.qach/runs/`, con lock por directorio |
| `supervisor/` | Proceso desacoplado por lote: paralelismo por target, cola, cancelación, post-proceso |
| `allure.js` · `resumen.js` · `causas.js` | Lectura de resultados, reintentos (del archivo entero o de un escenario), causa por regex y usuarios por hook |
| `entorno.js` | Versión de la app desde el `.env` (solo la variable de la app), ambientes de `.qach/ambientes/` y nombres de claves contra `.env.example` (`doctor`) |
| `reporte.js` | Reporte del lote, fallas por versión en todos los lotes (`report --app`) y Allure combinado (`--single-file`) |
| `pantalla.js` · `comandos/screen.js` | XML de Appium Inspector (Android e iOS) contra los selectores de un page object: siguen, faltan, nuevos y sin comparar |
| `consultas.js` · `comandos/query.js` | Colecciones `.http` del perfil, una por servicio con su ficha: parámetros, ambientes (`<nombre>.env`), `GET` o comando de solo lectura, campos pedidos y secretos tapados; `add`, `fields` y el guardado que conserva lo hecho a mano |
| `importar.js` | Postman (archivo o API, colecciones y environments) y Swagger/OpenAPI en JSON → colección `.http`: solo `GET`, hosts y credenciales al `.env`, campos sugeridos desde ejemplos o esquemas |
| `comandos/pr.js` | Chequeos de la rama (base, upstream, submódulos, sin commitear) y borrador del PR con la plantilla del equipo |
| `comandos/todo.js` | Pendientes del usuario (`.qach/pendientes.json`), visibles en `status` |
| `veredictos.js` · `comandos/verdict.js` | Veredicto de una falla (`veredictos.json` en la carpeta de la corrida): reporte, Jira y freno |
| `jira/` | Apilado por issue, render del texto y fusión con la descripción existente |
| `auditoria/reglas.js` | Reglas compartidas por `validate --changed` y `audit` |
| `perfil.js` · `comandos/setup.js` | Instalación en el perfil, modelos y detección de los MCP de Atlassian, BrowserStack y Postman |
| `plantillas.js` | Plantillas del equipo (`.qach/plantillas/`) con fallback a las del kit |
| `comandos/cases.js` | Semántica de nombres (patrón → regex), registro historia → test set → casos y gate "sin casos no se automatiza" |
| `comandos/analysis.js` | Análisis de historias guardado para reutilizar |
| `comandos/regression.js` | Selección de test sets (núcleo + historias, prioridad, capacidad), borrador del test plan y checklist |
| `mejoras.js` · `comandos/improvements.js` | Aprendizajes del repo y generales, propuesta para el kit y marcado de aplicados |

## Flujo de una corrida
1. `run --dry-run`:
   - resuelve el feature y, si se pidió, el escenario o la fila (`ruta:línea`);
   - elige la versión (la activa en el `.env`, `--app` o `app.default`) y lee el ambiente (`--env`);
   - chequea el presupuesto (corridas por lote y falla repetida);
   - por cada target (el pedido, o todos si son 4 o menos) guarda un plan `p-xxxx` con sus tags y variables, la huella de los archivos implicados y los ids de corrida ya asignados;
   - muestra el comando exacto y cuántos escenarios corre; con más de un plan, una sola `PREGUNTA:` para elegir dónde.
2. `run --plan p-xxxx`:
   1. verifica el vencimiento y la huella;
   2. corre la ceremonia previa;
   3. con el lock tomado, suma las corridas al lote activo (o crea uno);
   4. escribe las confs envoltorio;
   5. arranca el supervisor si no está vivo y vuelve enseguida.
3. **Supervisor:** cada `QACH_TICK_MS` (500 ms por defecto) lanza las corridas en cola mientras haya lugar en su target (BrowserStack: 2). Cada corrida es un grupo de procesos propio con estas variables:
   - `QACH_RUN`, `QACH_ALLURE_DIR`, `QACH_BUILD`, `QACH_LOGS_DIR`;
   - `QACH_APP_VERSION` y la variable de versión del repo;
   - las variables del target y las del ambiente (por debajo de las anteriores).
4. **Al terminar cada corrida:**
   1. arma `resumen.json` (escenarios, reintentos, causas, usuarios, build);
   2. actualiza el historial;
   3. manda una notificación;
   4. si el lote tiene issue, regenera el texto de Jira;
   5. borra la conf envoltorio.
5. **Al vaciarse el lote:** escribe `reporte.md` y el Allure combinado, y cierra el lote.

**Cancelar** escribe una marca, y el supervisor manda SIGTERM al grupo de procesos registrado. Nunca se mata un proceso que no lanzó qach.

**En Windows:**
- El comando de la corrida se lanza sin `shell: true`: los `.exe` van directo y los `.cmd`/`.bat` (`npx`, `npm`) por `cmd.exe`, citando cada argumento (`util/proc.js`, `paraSpawn`).
- La corrida no va desacoplada (un hijo desacoplado lanzado por `cmd.exe` pierde la salida), y cancelar usa `taskkill /T /F` sobre su árbol: no hay SIGTERM, así que el runner no alcanza a limpiar.
- La ceremonia previa y `validar.comandos` corren en `cmd.exe`, como los scripts de npm.

## Confs envoltorio
`config/.qach-r-1a2b.wdio.bs.conf.ts` importa la conf original y solo sobreescribe rutas propias de qach:
- el `outputDir` del reporter de Allure, para que cada corrida tenga sus resultados;
- el `outputDir` de los logs.

Capabilities y `bstack:options` (incluido `buildName`) quedan como los define la conf del repo, así que BrowserStack muestra la misma nomenclatura que en una corrida manual. La app, la versión, el id de corrida y los ids internos de la plataforma (`bs://…`) quedan solo como metadata: `run.json`, las variables de la corrida y el reporte. `QACH_BUILD` es una etiqueta interna (`qach <feature> <id>`), sin la app.

Los envoltorios no son fuente de configuración: se generan en cada corrida y se borran al terminar. Un cambio de conf va en la original, y solo con un pedido explícito.

En Playwright cambia el `resultsDir` de `allure-playwright`. Se respeta el estilo de import del repo (`.js`, `.ts` o sin extensión) y el formato CJS o ESM. El patrón `.qach-*` está en `.git/info/exclude`.

## Texto de Jira
- `.qach/jira/<KEY>.json` guarda, por feature, los casos (con variantes), las últimas 3 corridas y los títulos usados.
- `render.js` arma una tabla de encabezado y una sección por feature (`### Título (KEY) · App · ambiente · fecha`).
- `fusionar.js` no usa marcadores HTML, porque el formato de Jira puede borrarlos:
  - reconoce las secciones por su título (actual o anterior) y por prefijos conocidos de línea (`Resultado:`, `|`, `Fallas:`, `Evidencia:`, `Usuarios:`);
  - reconoce el encabezado por su fila de títulos.
- Solo se reemplazan los features corridos después de la última aplicación (`--applied`).

## Auditoría y validación
Las reglas son determinísticas y comparten implementación:
- pasos sin definir o ambiguos, y step definitions duplicadas o sin uso;
- page objects sin uso;
- esperas fijas, `.only`/`.skip` y credenciales;
- escenarios sin tags o con nombres repetidos;
- rutas de la config que no existen;
- `.spec` nuevos en repos Gherkin y archivos protegidos modificados.

`audit --since last` usa el último commit auditado guardado en `estado.json`. El informe queda en `.qach/auditorias/<fecha>.md` y qach-reviewer agrega su sección de criterio con `audit --criteria`.

## Jira y Confluence: quién hace qué
El CLI no habla con Jira: no guarda credenciales ni hace llamadas de red. Los agentes leen y escriben con el MCP de Atlassian y le pasan al CLI los datos por stdin (historias, descripciones). El CLI devuelve borradores, validaciones y checklists determinísticos.
- **qach-analyst** (nivel medio, solo lectura): `getJiraIssue`, `searchJiraIssuesUsingJql`, `getJiraIssueRemoteIssueLinks`, `searchConfluenceUsingCql` y `getConfluencePage`. Busca primero con el filtro del equipo (`jira.filtro`) y bajo las páginas de `confluence.paginas`, y amplía solo si no alcanza.
- **qach-jira** (nivel barato): `getJiraIssue` (con `creator` pedido en `fields`, para el permiso), más `createJiraIssue`, `editJiraIssue`, `addCommentToJiraIssue`, `createIssueLink` y metadatos de tipos. Escribe solo con el borrador aprobado.
- Los dos tienen `getAccessibleAtlassianResources`: cada tool pide el `cloudId` del sitio, que se resuelve una vez y queda en `jira.sitio`.
- El MCP puede ser un conector o un servidor local por stdio (`mcp-remote` hacia el endpoint remoto de Atlassian): la detección lo reconoce por el nombre o por la URL.
- **Xray**: los pasos de los tests y la pertenencia a test sets y test plans no se cargan con el API estándar de Jira. Con `xray.modo: manual`, qach los deja en el checklist.

## Selección de la regresión
1. Los test sets de las historias del ciclo entran con prioridad alta; los del núcleo, con la prioridad configurada.
2. Se ordena así:
   - primero los forzados con `--include`;
   - después por prioridad;
   - a igual prioridad, primero los de historias y después los del núcleo;
   - por último, de menos a más casos.
3. Se suman hasta `capacidad.dias × capacidad.casosPorDia`; el resto queda en "fuera por capacidad".
4. `--include` y `--exclude` se acumulan entre corridas de `prepare` para el mismo ciclo (versión).

## Pruebas
`npm test` usa `node:test` y fixtures (`test/fixtures/{mobile,web,playwright,generico}`), convertidos en repos git temporales. Las corridas usan `test/fixtures/runner-falso.js`, que escribe resultados de Allure, simula reintentos, fallas, URL de build y cancelación. Ningún test lanza un runner real ni toca el perfil del usuario: `QACH_HOME` y `QACH_VSCODE_USER` apuntan a carpetas temporales.
