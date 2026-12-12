# Decisiones de diseño

| # | Decisión | Por qué |
|---|---|---|
| 1 | Diseñar para el modo **Copilot** de VS Code (`model` con preferencia, `skills:`, `user-invocable: false`) y no usar `agents:` ni `handoffs` | El modo Local deja de existir en febrero de 2027. En el modo Copilot los subagentes se invocan en lenguaje natural. |
| 2 | Agentes y skills en el **perfil del usuario**; en cada repo solo `.qach/`, excluido con `.git/info/exclude` | Es un kit personal: no ensucia el repo del equipo ni aparece en `git status`. |
| 3 | El agente principal usa el modelo del selector; los subagentes tienen niveles fijos (barato, medio, código) | El modelo de un subagente sale de su archivo. El selector permite subir de modelo solo cuando hace falta, y Auto tiene descuento. |
| 4 | Un CLI determinístico hace buscar, correr, filtrar, reportar y fusionar | El modelo nunca lee logs crudos ni archivos enteros: gasta tokens solo donde aporta criterio. |
| 5 | Aprobación con plan `p-xxxx`: `--dry-run` y después `--plan` | El "sí" del usuario se ata a un comando concreto que no puede cambiar en el medio. Vence a los 10 minutos y se invalida si cambian los archivos. |
| 6 | Supervisor desacoplado por lote, sin polling del agente | La corrida no bloquea el chat. "¿Cómo va?" es una sola consulta, y la notificación avisa el final. |
| 7 | Conf envoltorio por corrida en vez de tocar la conf o el `.env` | Cada corrida tiene su Allure y su build sin pisar a otras, y la conf del repo queda intacta. |
| 8 | Causas de falla por tabla de regex (base más la del repo), sin LLM | Es barato, repetible, y cada repo lo ajusta con `config.causas`. |
| 9 | Freno tras 2 fallas iguales seguidas (salida 4) | Evita el loop de reintentos que gasta tiempo, créditos y sesiones de BrowserStack. |
| 10 | Un solo subagente para bugs y Jira | Comparten plantillas, el MCP y el tipo de trabajo (redactar), así que hay menos agentes que mantener. |
| 11 | Fusión del texto de Jira sin marcadores HTML | El formato de Jira puede borrar los comentarios. Se reconocen las secciones por título y por prefijos de línea. |
| 12 | Reglas de auditoría compartidas entre `validar --changed` y `auditar` | La misma vara para el gate de cierre y para la auditoría del repo. El criterio humano va después, por muestreo. |
| 13 | Exploratorio obligatorio y persistente (`conocimiento.md`, vigente hasta que cambian las confs o la lista de tests) | Se lee el repo una vez y se reutiliza. Nadie cambia código sin entender el repo primero. |
| 14 | Subagentes que no preguntan: devuelven `PREGUNTA:` | Un solo interlocutor para el usuario, y el agente principal agrupa las preguntas. |
| 15 | Términos prohibidos en un archivo local no versionado | El control de limpieza no puede publicar justamente lo que quiere evitar. |
| 16 | Hook de usuarios como `.mjs` | Carga como ESM en cualquier repo, tenga o no `"type": "module"`. |
| 17 | La configuración por equipo (semántica de casos, plantillas, JQL, núcleo) se ofrece una vez al instalar y, si no se contesta, la pide cada función al usarse | Cada célula trabaja distinto, y obligar a contestar todo al instalar frena a quien solo quiere correr tests. |
| 18 | Gate determinístico `casos verificar` antes de automatizar | La regla de calidad (no automatizar sin test set y test cases) no puede depender de que el modelo se acuerde. |
| 19 | Subagente `qach-analizar` (medio, solo lectura: análisis, consultas y búsquedas) separado de `qach-jira` (barato, escribe) | Entender una historia con su documentación pide criterio; redactar y dar de alta es mecánico. También separa lectura de escritura en las tools del MCP. |
| 20 | Análisis de historias guardado en `.qach/analisis/` | Los cambios del usuario y los pasos siguientes no vuelven a leer Jira ni Confluence. |
| 21 | Regresión con núcleo + historias + capacidad, calculado por el CLI | La selección es repetible y explicable ("quedó afuera por capacidad"), y el usuario carga una sola vez lo que hoy sabe de memoria. |
| 22 | Xray manual por defecto, con checklist | Los pasos y la pertenencia a test sets o test plans no se cargan con el API estándar de Jira. La integración por API de Xray queda para cuando se defina. |
| 23 | Aprendizajes en dos alcances (repo y general) y propuesta de mejoras fuera de todo repo | Lo del proyecto se aplica enseguida; lo general mejora el kit, que es público, así que la propuesta se generaliza y pasa por `npm run limpio` antes de entrar. |
| 24 | Lectura de stdin con espera máxima de 2 segundos sin datos | Algunas herramientas de agentes dejan stdin abierto sin escribir; el CLI no se puede quedar colgado. |
| 25 | En Claude Code, `qach-jira` y `qach-analizar` con lista cerrada de tools solo si el MCP está en la config; si no, `disallowedTools` de edición | Los conectores de claude.ai no figuran en ningún archivo y sus tools tienen un nombre que no se puede predecir: una lista cerrada los dejaría sin Jira. |
| 26 | Solo se editan los issues que creó el usuario; en los ajenos, la evidencia va como comentario. Lo decide el CLI (`qach jira KEY --permiso <creador>` contra `jira.cuenta`) y `--fusionar` no corre sin ese permiso | Editar una historia de producto o negocio es riesgoso. Ninguna tool del MCP filtra por issue, así que el control queda en el CLI y no en el criterio del modelo. Las consultas y búsquedas pasan a `qach-analizar`, y `qach-jira` lee solo lo que va a escribir. |
