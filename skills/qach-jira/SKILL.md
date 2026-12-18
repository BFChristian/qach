---
name: qach-jira
description: Texto de evidencia de ejecución apilado por issue (en la descripción si el issue es del usuario, como comentario si es ajeno), fusión con lo existente, títulos en español, y altas en Jira (historia de automatización, test set, test cases) con las plantillas del equipo. Protocolo con y sin MCP.
---
# Jira

## Texto de evidencia apilado
- Se arma solo: cada corrida de un lote asociado a un issue actualiza `.qach/jira/<KEY>.md`. Para asociar el lote actual: `{{QACH}} jira <KEY>`. Sin KEY, sugiere la de la rama y pregunta.
- Formato:
  - tabla de features arriba y la línea "Adjuntar `<KEY>_allure.html`";
  - una sección por feature: título, resultado, tabla de casos (variantes de Outline compactadas, como "30 / 60 / 90 días"), fallas por causa, evidencia y usuarios usados;
  - en las re-corridas queda el último resultado con la nota "❌ dd/mm hh:mm → ✅ dd/mm hh:mm".
- Títulos en español: `{{QACH}} titulos pendientes <KEY>` devuelve un JSON para completar, y se guarda con `{{QACH}} titulos set` (por stdin). Cada feature se traduce una sola vez; usá el glosario de la config.

## Llevar la evidencia al issue
Solo se edita lo que creó el usuario. Lo ajeno, como una historia que escribió producto o negocio, recibe la evidencia como comentario.

Con MCP:
1. `getJiraIssue` con `fields: ["summary", "description", "creator"]`: descripción actual y creador (`creator.accountId`). Pedí `creator` explícito, porque los campos por defecto pueden no traerlo. No uses `reporter`: se puede cambiar y no dice quién creó el issue.
2. `{{QACH}} jira <KEY> --permiso <accountId>`. Si pregunta por tu cuenta: `atlassianUserInfo` → `{{QACH}} config set jira.cuenta <accountId>`, y repetí.
3. **Editable** (salida 0): pasale la descripción por stdin a `{{QACH}} jira <KEY> --fusionar -`, que reemplaza solo los features que se volvieron a correr y conserva todo lo demás. Devolvele el resultado a qach para el sí. Con el sí: `editJiraIssue` con el texto fusionado y `{{QACH}} jira <KEY> --aplicado`.
4. **Ajeno** (salida 1): no se edita. `{{QACH}} jira <KEY> --comentario` arma un comentario con lo corrido desde la última vez. Devolvelo a qach para el sí. Con el sí: `addCommentToJiraIssue` y `{{QACH}} jira <KEY> --aplicado`.
5. El Allure (`<KEY>_allure.html`) lo adjunta el usuario a mano.

Sin MCP: `{{QACH}} jira <KEY> --copiar` (para la descripción) o `--comentario --copiar` (si el issue no lo creó el usuario) lo deja en el portapapeles y el usuario lo pega.

## Editar otros issues
Test cases, test sets, bugs o historias existentes: el mismo `--permiso` (con `creator`, pedido en `fields`) antes de `editJiraIssue`. Si es ajeno, solo un comentario con el sí del usuario, o la sugerencia para que se la pase a quien lo creó. Los links (`createIssueLink`) no cambian el contenido del issue y van con el sí sobre el borrador.

## Altas en Jira (siempre con el borrador aprobado)
- Plantillas: `{{QACH}} plantilla mostrar historia | test-set | test-case | test-plan`. Usa la del equipo si existe y, si no, la base.
- **Historia de automatización**: plantilla `historia`, linkeada a la historia funcional. El tipo de issue sale de `jira.tipos.historia`.
- **Test set y test cases**: nombres validados con `{{QACH}} casos validar`. Tipos de `jira.tipos.testSet` y `jira.tipos.test`. Después del alta: `{{QACH}} casos registrar`.
- **Test plan de regresión**: ver la skill qach-regresion.
- Antes de crear con un tipo nuevo, `getJiraIssueTypeMetaWithFields` para saber los campos obligatorios.
- Lo que el MCP no puede hacer, como los pasos de Xray o sumar tests a un test set o test plan, va al checklist final con las keys.

## Consultas
Buscar o consultar Jira (historias, test sets, test cases) es de qach-analizar. Acá se lee solo lo que se va a escribir.
