# qach — coach QA personal para GitHub Copilot

qach es un kit de agentes para **GitHub Copilot en VS Code** que ayuda con el trabajo diario de QA en cualquier repo de tests:

- ejecutar tests pidiéndolo en lenguaje natural;
- entender historias nuevas (con su documentación de Confluence) y sugerir casos de prueba;
- armar test sets y test cases con la semántica y las plantillas de tu equipo, y recién después automatizar;
- diseñar e implementar automatizaciones sin duplicar lo que ya existe;
- arrancar el ciclo de regresión del sprint (test plan, historias linkeadas, selección de test sets);
- revisar cambios y auditar el repo completo contra las normas;
- redactar bugs y el texto de evidencia para Jira;
- aprender de tus correcciones y proponer mejoras al propio kit.

Está pensado para **gastar pocos tokens**. Lo determinístico (buscar, correr, filtrar logs, armar reportes, fusionar textos) lo hace un CLI local sin dependencias. Los modelos baratos hacen la lectura, y los medianos solo diseñan, implementan y revisan.

> Es personal: no se instala en el repo de tests ni se versiona ahí. En cada repo solo crea `.qach/`, excluido de git con `.git/info/exclude`.

## Requisitos
- VS Code con GitHub Copilot (modo de agentes **Copilot**).
- Node.js 20 o más y git.
- Opcional: MCP de Atlassian configurado en VS Code (para leer y editar Jira), Allure CLI (para el reporte combinado) y BrowserStack (si el repo lo usa).

## Instalación
```bash
git clone https://github.com/BFChristian/qach.git
```
```bash
cd qach && npm link
```
```bash
qach setup
```
- `npm link` deja el comando `qach` en el PATH. Es opcional: sin él, los agentes lo llaman con `node <kit>/bin/qach.js`.
- `qach setup` instala 8 agentes en `~/.copilot/agents` y 12 skills en `~/.copilot/skills`. Si encuentra el MCP de Atlassian en tu `mcp.json` (solo lo lee), habilita sus tools: lectura de Jira y Confluence para el análisis, y escritura (siempre con tu sí) para el subagente de Jira.
- Volvé a correr `qach setup` después de actualizar el kit o de cambiar los modelos.
- Idioma: las instrucciones de agentes y skills están en inglés (es la fuente única y gasta menos tokens), y los agentes te hablan en español. Para que te hablen en inglés: `qach setup --lang en` (y `--lang es` para volver). Queda guardado para los próximos `setup`. Las plantillas de Jira y lo que muestra el CLI siguen en español.

En cada repo de tests, desde la raíz:
```bash
qach install
```
Detecta el stack (WebdriverIO + Cucumber, Playwright o genérico), las confs, los targets (local y BrowserStack) y las rutas reales de features, steps y page objects. Lo que no puede detectar lo pregunta una sola vez y lo guarda en `.qach/config.json`. Es idempotente y no deja rastros en `git status`.

La primera vez también ofrece, como opcionales, las preguntas que dependen de cómo trabaja cada equipo: proyecto de Jira, el JQL que acota las búsquedas a tu equipo, semántica de nombres de casos, plantillas propias, JQL del tablero para la regresión, y espacios y páginas de Confluence donde buscar primero. Para la semántica y las plantillas alcanza con la key de un test set o de un bug real: qach lo lee y te propone el patrón o la plantilla. Lo que no contestes en ese momento se pregunta la primera vez que uses esa función.

## Uso en VS Code
Elegí **qach** en el selector de agentes del chat y pedí:

| Pedido | Qué pasa |
|---|---|
| "¿Qué hay en este repo?" | Primera lectura con un modelo barato; queda en `.qach/conocimiento.md` y se reutiliza. |
| "Ejecutá alta de cliente" | Busca el feature, pregunta Local o BrowserStack y la versión de app, muestra el comando exacto y **espera tu sí**. Corre en segundo plano y te avisa con una notificación. |
| "¿Cómo va?" | Un solo `qach status`. |
| "¿De qué se trata ABC-123?" | Lee la historia y su documentación en Confluence, te la explica, guarda el análisis y sugiere casos con la semántica de tu equipo. |
| "Automatizá ABC-123" | Primero verifica que la historia tenga test set y test cases; si no, los arma con vos y los crea en Jira con tu sí. Después: historia de automatización, cobertura, diseño, implementación y revisión. |
| "Test nuevo para …" | Cobertura existente → diseño (lo aprobás) → implementación → validación → revisión. |
| "Arranca la regresión" | Trae las historias del tablero, suma el núcleo de regresión, recorta por capacidad, arma el test plan con la etiqueta de versión, lo crea y linkea con tu sí, y te deja el checklist de Xray. |
| "qach upgrade" | Junta lo que le fuiste corrigiendo y genera el documento para actualizar el kit. |
| "Auditá el repo desde 2026-11-01" | Escaneo determinístico más una revisión por muestreo, con informe por severidad. |
| "Armá el bug de la última corrida" | Borrador con pasos, esperado, actual y evidencia; se crea en Jira solo con tu sí. |
| "Texto de Jira para ABC-101" | Evidencia apilada por issue, lista para pegar o para escribir por MCP con tu sí. |

### Agentes y modelos
| Agente | Hace | Modelo |
|---|---|---|
| `qach` | Habla con vos, delega, aplica los gates y lanza las corridas | El que elijas en el selector |
| `qach-explorer` | Primera lectura y cobertura (solo lee) | barato |
| `qach-analyst` | Entiende historias (Jira + Confluence), sugiere casos y hace las consultas y búsquedas en Jira (solo lee) | medio |
| `qach-designer` | Redundante / extiende / nuevo y borrador Gherkin | medio |
| `qach-implementer` | Escribe features, steps y page objects y valida | código |
| `qach-runner` | Prepara corridas complejas y diagnostica fallas (no lanza) | barato |
| `qach-reviewer` | Gate de cierre, auditoría del repo y propuestas de mejora | medio |
| `qach-jira` | Bugs, evidencia, historias, test sets, test cases y test plans; Jira por MCP | barato |

Los niveles están en [`modelos.json`](modelos.json), cada uno como una lista con preferencia: si el primer modelo no está disponible, se usa el siguiente.

```bash
qach models
```
```bash
qach models set barato "GPT-6 Luna" "Claude Haiku 5.5"
```
Para un problema difícil, elegí un modelo fuerte en el selector solo para ese rato. Para ver cuánto gasta cada subagente, activá `chat.subagents.showCreditUsage` en VS Code.

## Ejecución
- **Una sola pregunta:** `qach run … --dry-run` sin target arma un plan por target (`p-xxxx`, vence a los 10 minutos) con el comando exacto y una pregunta con el feature, la cantidad de escenarios y la versión: "Corro *Alta de cliente* (4 escenarios) con la app 1.2.0, la activa en .env. ¿browserstack o local?". Tu respuesta es el sí: `qach run --plan p-xxxx` corre ese plan y nada más.
- **Versión de app:** por defecto, la activa en tu `.env` (la línea de la variable de la app); las comentadas forman el historial, con el comentario de arriba como nombre (`# la 1.2.0`), así que `--app 1.1.0` funciona sin configurar nada. Del `.env` solo se lee esa variable: nunca se edita ni se muestran otras claves. Sin `.env`, se usa `app.default`. La versión viaja como variable de entorno de la corrida.
- **Tags y variables por target:** `targets.<t>.tags` y `targets.<t>.variables` se suman a cada corrida de ese target (y se ven en el dry-run). `install` los toma de los scripts de `package.json` si todos los usan.
- **Ambientes con nombre:** `--env int` suma las variables de `.qach/ambientes/int.env` (fuera de git; mismo formato que el `.env`) solo a esa corrida. Los valores nunca se muestran.
- **Un escenario o una fila:** `--scenario "<texto>"` corre el escenario que coincide y `--row N` una fila del Examples, sin que el agente lea el feature.
- **Lotes:** lo que pidas mientras otra corrida está en curso se suma al mismo lote y al mismo reporte. BrowserStack corre 2 en paralelo y el resto espera en cola. Ninguna corrida pisa ni cancela a otra.
- **Evidencia propia por corrida:** cada una tiene su carpeta de Allure y de logs, puestas con una conf envoltorio temporal que importa la tuya sin modificarla. El nombre del build en BrowserStack es el que arma tu conf: qach no lo cambia ni le agrega la app ni ids internos (`bs://…`), que quedan como metadata de la corrida.
- **Anti-loop:** sin polling. Los logs se filtran a 80 líneas como máximo, y las capturas requieren permiso (3 por lote como máximo). Si la misma falla se repite 2 veces, el CLI frena con salida 4.
- **Ceremonia previa** (opcional): chequeos configurables, como VPN o ambiente, antes de lanzar. Si fallan, sale con código 3 y no corre nada.
- **Reporte del lote:** por corrida, versión, dispositivo, duración y link del build de BrowserStack; los reintentos explicados (si se reintentó el archivo entero, una línea; si algo pasó recién al reintentar, por qué falló antes); la causa de cada falla (con una tabla configurable, sin LLM); usuarios de los escenarios OK (con un hook del repo) y Allure combinado en un solo archivo.

## Jira
`qach jira ABC-101` asocia el lote al issue. Desde ese momento, cada corrida regenera `.qach/jira/ABC-101.md`, que contiene:
- una tabla de features;
- la línea para adjuntar `ABC-101_allure.html`;
- una sección por feature, con las variantes de los Outline compactadas ("30 / 60 / 90 días") y las re-corridas anotadas ("❌ 10/12 15:20 → ✅ 10/12 17:05").

`--merge` reemplaza solo los features que se volvieron a correr y conserva lo escrito a mano en la descripción. Con el MCP de Atlassian, qach-jira lee la descripción, fusiona y la escribe con tu sí. Sin MCP, `--copy` deja el texto en el portapapeles.

Solo se editan los issues que creaste vos (a mano o con qach). Antes de editar, qach-jira le pasa el creador del issue a `qach jira ABC-101 --creator <accountId>`, que lo compara con tu cuenta (`jira.cuenta`). `--merge` no corre sin ese permiso. Si el issue es ajeno, por ejemplo una historia que escribió producto, la evidencia va como comentario: `--comment` arma uno con lo corrido desde la última vez.

Las corridas hechas por fuera de qach se suman con:
```bash
qach import --results allure-results --since 15:20 --jira ABC-101
```

## Casos de prueba y automatización
- **Semántica de nombres por equipo**: los patrones de test set y test case (y los de error, si son distintos) se configuran con variables `{producto}`, `{testSet}` y `{caso}`. Por ejemplo, test set `{producto}` y caso `[{testSet}] {caso}`. También se guardan ejemplos reales. `qach cases validate` revisa los nombres antes de crearlos.
- **Plantillas por equipo**: historia de automatización, test set, test case, test plan y bug. `qach template set <nombre>` guarda la de tu equipo y, si no hay, se usa la base.
- **Regla de calidad**: sin test set y test cases no se automatiza. `qach cases verify <KEY>` es el gate: si faltan, primero análisis, después casos y después el alta en Jira.
- **Análisis guardado**: el análisis de cada historia queda en `.qach/analisis/` y se reutiliza para casos y automatización sin volver a leer Jira ni Confluence.

## Ciclo de regresión
Al arrancar el sprint ("arranca la regresión"):
1. La JQL del tablero (`regresion.jql`, distinta en cada tablero) trae las historias del ciclo, con sus test sets.
2. `qach regression prepare` suma el **núcleo**, los test sets que siempre van y que cargás una vez con `qach regression core add`, junto con los de las historias. Recorta por capacidad (días × casos por día) y avisa qué historias no tienen casos.
3. Con tu sí, qach-jira crea el test plan con la etiqueta (o fixVersion) de la versión y linkea las historias.
4. `qach regression checklist` deja lo que se hace a mano en Xray, como sumar los test sets al test plan o crear la ejecución. Hoy `xray.modo` es `manual`; la carga por API de Xray queda para cuando se defina.

## Mejora continua
- Cuando corregís a qach o le enseñás cómo se hace algo, lo registra en el momento:
  - si es de ese proyecto, en `.qach/decisiones.md`;
  - si sirve para cualquier proyecto, en `~/.config/qach/aprendizajes.md`.
- "qach upgrade" (o `qach improvements`) junta lo pendiente y las fallas sin causa conocida:
  - lo del proyecto se aplica a la config o al conocimiento, con tu OK;
  - lo general se convierte en una **propuesta para el kit**, sin datos del proyecto, guardada en `~/.config/qach/mejoras/`, fuera de todo repo.
- Para aplicar la propuesta:
  1. abrís este repo (el del kit) en VS Code o Claude Code y pegás la propuesta (`qach improvements show`);
  2. revisás el diff y commiteás;
  3. corrés `qach setup`, que actualiza los agentes instalados;
  4. corrés `qach improvements applied <id>`.

## Comandos del CLI
| Comando | Para qué |
|---|---|
| `setup [--claude] [--remove]` | Agentes y skills en tu perfil |
| `install` · `uninstall [--all]` · `doctor` | Preparar, quitar y revisar qach en el repo |
| `status` · `map` · `knowledge` | Estado, mapa del repo y conocimiento |
| `find` · `coverage` | Buscar features y cobertura existente por paso |
| `run --dry-run` · `run --plan` · `cancel` | Corridas |
| `report` · `logs` · `screenshots` · `import` | Resultados |
| `validate --changed` · `audit [--since]` | Calidad del código de tests |
| `jira` · `bug` · `titles` | Textos para Jira |
| `analysis` · `cases` · `template` | Historias, test sets y test cases, plantillas del equipo |
| `regression` | Ciclo de regresión: JQL, núcleo, borrador del test plan, checklist |
| `config` · `models` · `decision` · `improvements` | Configuración, aprendizajes y mejora continua |

Los nombres de agentes, skills, comandos, subcomandos y flags están en inglés; la config y lo que qach te muestra siguen en español. Los nombres de antes en español (`mejoras aplicada`, `--fusionar`…) siguen andando por un tiempo.

La salida es corta (30 líneas como máximo, salvo `--all`). Códigos de salida: **0** ok · **1** falla · **2** hay que preguntarte algo · **3** falló la ceremonia previa · **4** presupuesto agotado o freno · **64** error de uso.

## Qué guarda `.qach/` en cada repo
- `config.json`: stack, rutas, targets, versión de app, alias, causas, glosario, ceremonia, presupuesto, archivos protegidos, y cómo trabaja el equipo (Jira, semántica de casos, regresión).
- `conocimiento.md`, `decisiones.md` y `titulos.json`.
- `plantillas/`: las plantillas propias del equipo.
- `analisis/`, `casos/` y `regresion/`: análisis de historias, registro historia → test set → casos, y ciclos de regresión.
- `hooks/usuarios.mjs`: de dónde sacar el usuario de cada escenario; se adapta a cada repo.
- `runs/`, `jira/` y `auditorias/`: evidencia, textos e informes.
- `mejoras/`: copia de los documentos de mejora generados en este repo.

`install` crea `hooks/`, `runs/`, `planes/`, `jira/` y `auditorias/`; el resto aparece cuando usás cada función. Una carpeta vacía es una función que todavía no usaste, no un residuo: no hace falta borrarla.

## Pedir una mejora
1. En el chat, dentro de tu repo de tests, corregí a qach cuando se equivoque: lo registra.
2. Escribile **"qach upgrade"**. Deja un documento en `.qach/mejoras/` con la propuesta y los aprendizajes generales. Solo genera el documento: no abre ni toca el repo del kit.
3. Abrí el repo del kit, pegá el documento más reciente y pedí que lo apliquen. Revisá el diff y commiteá.
4. `qach setup`, y `qach improvements applied <id>`.

El documento no lleva nada del proyecto: las correcciones del repo (navegación, alcance, datos) y las fallas sin causa se aplican en el repo con `qach improvements`. Cada documento nuevo reemplaza a los anteriores sin aplicar, así que alcanza con aplicar el último.

Sin el agente, `qach upgrade` arma el documento solo con lo registrado.

## Versiones de app y sinónimos
En `.qach/config.json`:
```json
{
  "app": { "versiones": { "2.1.0": { "valor": "<id de la app>", "nota": "falla el alta", "evitarPara": ["alta"] } } },
  "sinonimos": { "alta": ["registro", "onboarding"] }
}
```
`--app 2.1.0` usa el valor real y frena si la versión está marcada para ese test.

## Auto-approve de comandos de lectura (opcional)
En los **User settings** de VS Code:
```json
"chat.tools.terminal.autoApprove": {
  "/^(qach|node \"[^\"]*qach\\.js\") (status|mapa|find|cobertura|report|logs)\\b[^;&|<>`$]*$/": true
}
```

## Límites que qach respeta
- No commitea ni pushea.
- No toca `.env`, `commons/`, los `protegidos` de la config ni tus cambios sin commitear.
- Ninguna corrida real sin tu sí, y nada se escribe en Jira sin tu sí sobre el texto exacto.
- En Jira solo edita lo que creaste vos; en los issues ajenos solo comenta.
- No modifica la configuración de MCP (el `mcp.json` de VS Code ni la de Claude Code).
- Detiene solo los procesos que lanzó qach.
- Los datos de usuarios de prueba pueden ir a la evidencia del issue (descripción o comentario), si lo decidís vos, y a ningún otro servicio.

## Variante para Claude Code (opcional)
```bash
qach setup --claude
```
Instala los subagentes en `~/.claude/agents`, el agente principal como `/qach` y las skills en `~/.claude/skills`, un solo lugar que leen VS Code y Claude Code.

El MCP de Atlassian se busca en la config de Claude Code (`~/.claude.json` y `.mcp.json`; solo la lee). Si está, `qach-jira` y `qach-analyst` quedan con una lista cerrada de tools (`mcp__<servidor>__…`). Si no está, por ejemplo porque usás el conector de Atlassian de claude.ai, que no figura en ningún archivo, heredan las herramientas de la sesión menos las que editan archivos.

Si el conector no está disponible, también sirve el MCP remoto de Atlassian por stdio con `mcp-remote` (la autenticación es OAuth, en el navegador). Un `.mcp.json` en la raíz del repo, que creás vos (qach no lo crea ni lo edita):
```json
{
  "mcpServers": {
    "atlassian": { "type": "stdio", "command": "npx", "args": ["-y", "mcp-remote", "https://mcp.atlassian.com/v2/mcp"] }
  }
}
```
Después, `qach setup --claude`. En VS Code va en `.vscode/mcp.json` (bajo `servers`) y se detecta igual.

Las tools del MCP piden el sitio (`cloudId`): la primera vez se obtiene con `getAccessibleAtlassianResources` y queda en `jira.sitio`.

## Desinstalar
- En cada repo: `qach uninstall` conserva la evidencia y `qach uninstall --all` borra `.qach/` y la exclusión.
- En el perfil: `qach setup --remove`.

## Desarrollo
```bash
npm test
```
```bash
npm run limpio
```
- `npm test` corre todo con un runner falso: ningún test lanza una corrida real.
- `npm run limpio` revisa que no haya términos prohibidos (de un archivo local **no versionado**: `~/.config/qach/terminos-prohibidos.txt`), secretos, DNI ni mails.
- `node scripts/limpio.js --instalar-hook` lo deja como pre-commit local.

Más detalle en [docs/arquitectura.md](docs/arquitectura.md) y [docs/decisiones.md](docs/decisiones.md).
