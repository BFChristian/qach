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
| "Ejecutá alta de cliente" | Busca el feature y te hace **una sola pregunta**: cuántos escenarios, con qué versión de app (la activa en tu `.env`) y si va en local o BrowserStack. Tu respuesta lo lanza. Corre en segundo plano y te avisa con una notificación; al terminar, el reporte completo. |
| (después de una corrida con fallas) | Un paso por vez y siempre preguntando: "¿Las analizo?" → diagnóstico con el link de la sesión de cada falla → "¿Armo el bug?" o el veredicto (ambiente, datos, flaky, test) → "¿Lo creo en Jira?". |
| "¿Cómo le fue a la 1.2.0?" | `qach report --app 1.2.0`: las fallas de esa versión en todos los lotes, agrupadas por causa. |
| "¿Cómo va?" | Un solo `qach status`. |
| "¿En qué estado está el usuario 123?" | `qach query usuario 123`: una consulta de solo lectura de tu colección, fuera del repo, con los campos que pediste y los secretos tapados. |
| "¿Qué porcentaje está automatizado?" | `qach coverage --summary`: escenarios activos y excluidos por tag de feature, y el % automatizado de cada test set. |
| "Cambió la pantalla de login" (con el XML de Appium Inspector) | `qach screen login.xml --page <screen object>`: qué selectores siguen, cuáles ya no están y qué elementos son nuevos. El XML no pasa por el modelo. |
| "Prepará el PR" | `qach pr`: avisa si la rama está atrasada, sin pushear, con submódulos sin subir o archivos sin commitear, y deja el borrador de la descripción. No crea el PR. |
| "Después lo vemos" | Lo anota con `qach todo` y te lo recuerda en `status` hasta que se cierra. |
| "Me faltan variables en el .env" | `qach doctor` compara los nombres de las claves con `.env.example`, sin mostrar valores ni editar. |
| "¿De qué se trata ABC-123?" | Lee la historia y su documentación en Confluence, te la explica, guarda el análisis y sugiere casos con la semántica de tu equipo. |
| "Automatizá ABC-123" | Primero verifica que la historia tenga test set y test cases; si no, los arma con vos y los crea en Jira con tu sí. Después: historia de automatización, cobertura, diseño, implementación y revisión. |
| "Test nuevo para …" | Cobertura existente → diseño (lo aprobás) → implementación → validación → revisión. |
| "Arranca la regresión" | Trae las historias del tablero, suma el núcleo de regresión, recorta por capacidad, arma el test plan con la etiqueta de versión, lo crea y linkea con tu sí, y te deja el checklist de Xray. |
| "qach upgrade" | Junta lo que le fuiste corrigiendo y genera el documento para actualizar el kit. |
| "Auditá el repo desde 2026-11-01" | Escaneo determinístico más una revisión por muestreo, con informe por severidad. |
| "Armá el bug de la última corrida" | Borrador con pasos, esperado, actual y evidencia (links del build y de la sesión, y un espacio para pegar la captura); las capturas quedan en una carpeta para arrastrarlas al issue. Se crea en Jira solo con tu sí. |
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
- **Reporte del lote:** por corrida, versión, dispositivo, duración y link del build de BrowserStack; los reintentos explicados (si se reintentó el archivo entero, una línea; si algo pasó recién al reintentar, por qué falló antes); la causa de cada falla (con una tabla configurable, sin LLM); usuarios de los escenarios OK (con un hook del repo) y Allure combinado en un solo archivo. El link de la sesión de cada falla lo trae `qach-runner` con el MCP de BrowserStack, si lo tenés (`qach setup` lo detecta y le da solo `listSessions`).
- **Veredicto:** `qach verdict <run> "<escenario>" env "VPN caída"` marca una falla como `app`, `test`, `env`, `data` o `flaky`, con tu OK. Sale en el reporte y en el texto de Jira; las de ambiente, datos y flaky dejan de contar para el freno.
- **Fallas por versión:** `qach report --app 1.2.0` junta todos los lotes de esa versión: cuántas veces falló cada escenario, la causa (o el veredicto) y lo que pasó recién al reintentar.

## Bugs
`qach bug <run> [--scenario "<texto>"] [--session <url>]` arma el borrador con la plantilla del equipo. La evidencia no pasa por el modelo (una captura de celular cuesta unos 3.400 tokens y el MCP de Atlassian no adjunta archivos):
- links del build, de la sesión del escenario y el Allure para adjuntar;
- las últimas capturas del escenario, copiadas a una carpeta junto al borrador (`--open` te la abre para arrastrarlas al issue);
- la línea "📎 Pegá acá la captura o el video" en la descripción;
- la frecuencia, también entre corridas con la misma versión.

## Consultas de datos (solo lectura)
Las consultas que usás para mirar el estado de los datos de prueba (un usuario, sus cuentas, un flag) viven en tu perfil, fuera de todo repo, porque son de tu proyecto y no del kit. Hay un archivo por servicio y se van sumando:

```
~/.config/qach/consultas/
├── .env               hosts y credenciales (qach nunca los muestra)
├── int.env, uat.env   valores por ambiente: qach query <nombre> --env uat
├── pedidos.http       vino de Postman
├── avisos.http        vino de un Swagger
└── datos.http         escrito a mano
```

- Cada `.http` usa el formato de REST Client de VS Code, así también lo podés correr a mano. Arranca con la ficha del servicio: qué hace, de dónde salió (`# origen:`) y el link a su documentación (`# docs:`).
- `consultas.colecciones` en la config del repo dice cuáles usa ese repo (sin valor, todas), y `consultas.ambiente`, el ambiente por defecto.

### Sumar un servicio
| Tenés | Comando |
|---|---|
| Un Swagger u OpenAPI en JSON | `qach query import https://<servicio>/v3/api-docs --as avisos` |
| Una colección exportada de Postman (y su environment) | `qach query import pedidos.postman_collection.json --environment uat.postman_environment.json` |
| La colección en tu Postman | `qach query import --postman "Pedidos" --postman-env "UAT"` (sin nombre, lista lo que hay) |
| Endpoints sueltos | `qach query add avisos estado "GET https://<host>/v1/avisos/{id}" --fields "id, estado"`, uno por endpoint |

- Importa solo `GET` y `HEAD`: lo que crea o cambia datos queda fuera y sigue en tu herramienta.
- Los hosts escritos en la URL y las credenciales (auth de la colección, headers como `Authorization` o `x-api-key`) van al `.env`; el `.http` queda solo con variables. Nunca pisa un valor que ya tenés en el `.env`.
- Los parámetros de ruta (`:id` en Postman, `{id}` en el Swagger) pasan a ser parámetros de la consulta.
- `# campos:` sale de las respuestas de ejemplo de Postman o del esquema de la respuesta 200 del Swagger (solo nombres de claves). Para cambiarlo: `qach query fields <nombre> "id, estado, cuentas[].tipo"`.
- `qach query sync [<servicio>]` vuelve a leer el origen (la colección de Postman, el archivo o la URL del Swagger). Actualiza lo importado y conserva lo que agregaste a mano (los pedidos sin `# fuente:`) y tus `# campos:`.
- Postman en la nube necesita una API key: la creás en Postman (Settings → API keys) y la guardás vos en el `.env` de las consultas como `POSTMAN_API_KEY=…`. De un environment, Postman comparte solo el valor inicial: lo que tenés únicamente como valor actual llega vacío y qach te dice qué claves completar.
- Los scripts de Postman no se corren. Si un token sale de un login con script, lo pegás en el `.env` cuando vence.
- Solo JSON: para un Swagger en YAML, usá su versión JSON (en Spring, `/v3/api-docs`).

### Usarlas
```http
### usuario
# descripcion: Estado y cuentas de un usuario por documento
# campos: id, estado, cuentas[].tipo
GET {{$dotenv USUARIOS_HOST}}/usuarios/{{documento}}
Authorization: Bearer {{$dotenv USUARIOS_TOKEN}}

### usuario-herramienta
# descripcion: La vista de la herramienta del equipo
# comando: node ~/herramientas/datos/cli.js show {{documento}} --json
```

- Solo `GET` (o un `# comando:` que marcás vos como de solo lectura).
- El agente ve una línea por consulta, agrupada por servicio (`qach query --list`; con texto filtra, por ejemplo `qach query --list impuestos`), y el resultado recortado a los `# campos:`. Nunca ve la URL, los headers ni el `.env`, y cualquier valor del `.env` que aparezca en una respuesta sale como `***`.
- Las variables que no están en el archivo ni en el `.env` son los parámetros: `qach query usuario 123` o `qach query usuario documento=123`.
- `Authorization: Basic usuario:clave` se manda codificado, como en REST Client.

### El MCP de Postman (opcional)
Sirve para que qach-analyst encuentre en qué colección está un endpoint: `qach setup` lo detecta por el nombre `postman` y le da solo las tools de buscar y listar. La colección la baja `qach query import`, sin pasar por el modelo. Si el conector de claude.ai no está disponible, Postman publica un servidor que corre en local con la misma API key. En el `mcp.json` de tu perfil de VS Code (qach no lo crea ni lo edita):
```json
{
  "servers": {
    "postman": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@postman/postman-mcp-server"],
      "envFile": "${userHome}/.config/qach/consultas/.env"
    }
  }
}
```
Con `envFile` lee `POSTMAN_API_KEY` del mismo `.env` que qach, sin escribirla en el archivo. Después, `qach setup`.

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

## Antes del PR
`qach pr` revisa la rama contra la base (`pr.base`, o la de `origin/HEAD`) y deja el borrador en `.qach/pr/`:
- avisa si la rama está atrasada (según el último fetch; `--fetch` lo actualiza), si tiene commits sin pushear o archivos sin commitear, y si un submódulo quedó en un commit sin registrar, con cambios o sin subir a su remoto;
- el borrador usa la plantilla `pr` del equipo (`qach template set pr`) con la key de la rama, los commits, los archivos por tipo y la última corrida de cada feature tocado, con el link del build;
- `--copy` lo deja en el portapapeles. No crea el PR ni pushea.

## Cobertura por test set
`qach coverage --summary` cuenta los escenarios (con los Outline expandidos) activos y excluidos según los tags del target por defecto, agrupados por los tags de feature con forma de key. Para cada test set registrado (`qach cases register`) da el % automatizado: un caso está automatizado si algún escenario tiene su tag `@KEY`. Para uno que no está registrado, qach-analyst trae sus casos de Jira y se pasan con `--set <KEY> --cases <K1,K2,…>`.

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
| `find` · `coverage [--summary]` | Buscar features, cobertura existente por paso y % automatizado por test set |
| `screen <xml> [--page]` | Pantalla de Appium Inspector contra un page object |
| `query [--list [texto]]` · `query import` · `query add` · `query sync` · `query fields` | Consultas de datos de solo lectura desde tus colecciones fuera del repo; suma servicios desde Postman, un Swagger o endpoints sueltos |
| `run --dry-run` · `run --plan` · `cancel` | Corridas |
| `report [--app <versión>]` · `logs` · `screenshots` · `verdict` · `import` | Resultados y veredictos |
| `validate --changed` · `audit [--since]` | Calidad del código de tests |
| `jira` · `bug` · `titles` | Textos para Jira |
| `analysis` · `cases` · `template` | Historias, test sets y test cases, plantillas del equipo |
| `regression` | Ciclo de regresión: JQL, núcleo, borrador del test plan, checklist |
| `pr [--fetch] [--copy]` | Chequeos de la rama y borrador de la descripción del PR |
| `todo` | Pendientes para después, visibles en `status` |
| `config` · `models` · `decision` · `improvements` | Configuración, aprendizajes y mejora continua |

Los nombres de agentes, skills, comandos, subcomandos y flags están en inglés; la config y lo que qach te muestra siguen en español. Los nombres de antes en español (`mejoras aplicada`, `--fusionar`…) siguen andando por un tiempo.

La salida es corta (30 líneas como máximo, salvo `--all`). Códigos de salida: **0** ok · **1** falla · **2** hay que preguntarte algo · **3** falló la ceremonia previa · **4** presupuesto agotado o freno · **64** error de uso.

## Qué guarda `.qach/` en cada repo
- `config.json`: stack, rutas, targets, versión de app, alias, causas, glosario, ceremonia, presupuesto, archivos protegidos y compartidos, y cómo trabaja el equipo (Jira, semántica de casos, regresión, base de los PR, colecciones de consultas).
- `conocimiento.md`, `decisiones.md` y `titulos.json`.
- `plantillas/`: las plantillas propias del equipo.
- `analisis/`, `casos/` y `regresion/`: análisis de historias, registro historia → test set → casos, y ciclos de regresión.
- `hooks/usuarios.mjs`: de dónde sacar el usuario de cada escenario; se adapta a cada repo.
- `runs/`, `jira/` y `auditorias/`: evidencia, textos e informes.
- `pendientes.json` y `pr/`: lo que quedó para después y los borradores de PR.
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
  "/^(qach|node \"[^\"]*qach\\.js\") (status|map|find|coverage|report|logs|doctor)\\b[^;&|<>`$]*$/": true
}
```

## Límites que qach respeta
- No commitea ni pushea.
- No toca `.env`, `commons/`, los `protegidos` de la config ni tus cambios sin commitear.
- El código compartido (`compartidos` en la config; `install` suma los submódulos) se toca solo con tu OK, después de listar quién lo usa: `validate --changed` avisa.
- Cambio mínimo: no refactoriza de paso, no agrega comentarios obvios ni borra lo que queda en desuso (te lo lista); si la tarea crece más de lo pedido, frena y te avisa.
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
