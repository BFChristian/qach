---
name: qach-improvement
description: Convierte los aprendizajes registrados (del repo y generales) en mejoras - ajustes de la config y el conocimiento del repo, y una propuesta de cambios al kit qach lista para aplicar. Usar ante "upgrade", "qach upgrade", "documento de mejora" o cuando qach status muestra aprendizajes pendientes.
---
# Mejora continua

## Cómo se aprende
Durante el trabajo, qach registra lo que el usuario corrige o enseña:
- del proyecto: `{{QACH}} decision "<…>"` (va a `.qach/decisiones.md`);
- general, que sirve en cualquier proyecto: `{{QACH}} decision "<…>" --scope kit` (va a `~/.config/qach/aprendizajes.md`, fuera de todo repo). Registralo ya generalizado: sin nombres de producto, pantallas, keys, cuentas ni personas.

## "upgrade": solo el documento
Ante "upgrade", "qach upgrade" o "generá el documento de mejora", hacé solo los pasos 1, 3 y 4:
- no preguntes ni apliques nada, ni en el repo ni en el kit;
- **no abras, leas ni edites el repo del kit**: para elegir el archivo usá el mapa de abajo. Los cambios los aplica el usuario después, en otra conversación y con el modelo que elija.

Si no hay aprendizajes para redactar, `{{QACH}} upgrade`.

## Preparar las mejoras
1. `{{QACH}} improvements`: aprendizajes pendientes y fallas sin causa conocida.
2. **Del repo**: se aplican ya, con el OK del usuario (nunca en "upgrade").
   - Causas nuevas: `{{QACH}} config add causas '{"patron":"<regex>","causa":"<causa>"}'`.
   - Convenciones, rutas de navegación, alcance de plataformas: `{{QACH}} knowledge show`, ajustar y `{{QACH}} knowledge save`.
   - Alias de features, glosario, núcleo de regresión, nombres de casos, plantillas.
   - Después: `{{QACH}} improvements applied repo`.
3. **Del kit**: para cada aprendizaje general, a qué archivo del kit va (ver el mapa), el cambio propuesto en texto y por qué.
   - **Generalizá**: nada de nombres de empresa, proyecto, producto, personas, keys reales, accountIds, URLs internas ni datos. Ejemplos neutros (`ABC-101`, "Alta de cliente"). El repo del kit es público.
   - Una corrección del repo entra solo si es una regla técnica que sirve en cualquier proyecto: registrala antes con `--scope kit`, ya generalizada.
4. Guardá la propuesta. El comando arma el documento final (tu propuesta más los aprendizajes generales) en `.qach/mejoras/` y reemplaza a los documentos anteriores sin aplicar. Decile al usuario la ruta:
   ```
   {{QACH}} improvements save <<'EOF'
   …
   EOF
   ```

## Qué no va en la propuesta del kit
- Errores funcionales o fallas puntuales de una corrida (van a `causas` o al diagnóstico del repo).
- Rutas de navegación, pantallas, textos de la app y datos de negocio (van al conocimiento del repo).
- Alcance del proyecto (plataformas activas, carpetas en desuso), keys de issues, cuentas, tableros y espacios concretos (van a la config o al conocimiento del repo).

## Mapa del kit (para elegir el archivo sin abrir el repo)
| Tema | Archivo |
|---|---|
| Reglas del agente principal y a quién delega | `plantillas/copilot/qach.agent.md` |
| Reglas de cada subagente | `plantillas/copilot/qach-<nombre>.agent.md` |
| Procedimientos (ejecución, diagnóstico, Jira, casos, bugs, análisis, regresión, normas, mejora) | `skills/qach-<tema>/SKILL.md` |
| Normas por stack | `skills/qach-conventions/referencias/<stack>.md` |
| Plantillas base de Jira | `skills/qach-jira/plantillas/`, `skills/qach-bugs/plantillas/` |
| Confs envoltorio por corrida | `src/adaptadores/` |
| Plan, lote y lanzamiento de corridas | `src/comandos/run.js`, `src/lote.js`, `src/supervisor/` |
| Detección del repo y preguntas de instalación | `src/detectar.js`, `src/comandos/install.js` |
| Config por defecto | `src/config.js` |
| Instalación en el perfil y MCP de Atlassian | `src/comandos/setup.js`, `src/perfil.js` |
| Texto de Jira y permisos | `src/jira/`, `src/comandos/jira.js` |
| Documento de mejora | `src/comandos/mejoras.js` |

## Formato de la propuesta
```
# Propuesta de mejoras qach · <fecha>
<contexto en una línea>

| # | Aprendizaje (generalizado) | Archivo del kit | Cambio propuesto | Motivo |
|---|---|---|---|---|

## Instrucciones
Aplicá estos cambios en el repo del kit qach, corré npm test y npm run limpio, y mostrame el diff antes de commitear.
```

## Cómo se aplica (lo hace el usuario)
1. Abre el repo del kit en VS Code o Claude Code y pega el documento más reciente (`{{QACH}} improvements show`).
2. Revisa el diff y commitea.
3. `{{QACH}} setup` para que los agentes instalados tomen los cambios.
4. `{{QACH}} improvements applied <id>`.
