---
name: qach-jira
description: Texto de evidencia de ejecución apilado por issue para la descripción de Jira, fusión con lo existente, títulos en español, y altas en Jira (historia de automatización, test set, test cases) con las plantillas del equipo. Protocolo con y sin MCP.
---
# Jira

## Texto de evidencia apilado
- Se arma solo: cada corrida de un lote asociado a un issue actualiza `.qach/jira/<KEY>.md`. Para asociar el lote actual: `{{QACH}} jira <KEY>`. Sin KEY, sugiere la de la rama y pregunta.
- Formato:
  - tabla de features arriba y la línea "Adjuntar `<KEY>_allure.html`";
  - una sección por feature: título, resultado, tabla de casos (variantes de Outline compactadas, como "30 / 60 / 90 días"), fallas por causa, evidencia y usuarios usados;
  - en las re-corridas queda el último resultado con la nota "❌ dd/mm hh:mm → ✅ dd/mm hh:mm".
- Títulos en español: `{{QACH}} titulos pendientes <KEY>` devuelve un JSON para completar, y se guarda con `{{QACH}} titulos set` (por stdin). Cada feature se traduce una sola vez; usá el glosario de la config.

## Actualizar la descripción
Con MCP:
1. Leé la descripción actual con `getJiraIssue`.
2. Pasale esa descripción por stdin a `{{QACH}} jira <KEY> --fusionar -`: reemplaza solo los features que se volvieron a correr y conserva todo lo demás.
3. Devolvele el resultado a qach para el sí del usuario. Con el sí: `editJiraIssue` con el texto fusionado y después `{{QACH}} jira <KEY> --aplicado`.
4. El Allure (`<KEY>_allure.html`) lo adjunta el usuario a mano.

Sin MCP: `{{QACH}} jira <KEY> --copiar` lo deja en el portapapeles y el usuario lo pega.

## Altas en Jira (siempre con el borrador aprobado)
- Plantillas: `{{QACH}} plantilla mostrar historia | test-set | test-case | test-plan`. Usa la del equipo si existe y, si no, la base.
- **Historia de automatización**: plantilla `historia`, linkeada a la historia funcional. El tipo de issue sale de `jira.tipos.historia`.
- **Test set y test cases**: nombres validados con `{{QACH}} casos validar`. Tipos de `jira.tipos.testSet` y `jira.tipos.test`. Después del alta: `{{QACH}} casos registrar`.
- **Test plan de regresión**: ver la skill qach-regresion.
- Antes de crear con un tipo nuevo, `getJiraIssueTypeMetaWithFields` para saber los campos obligatorios.
- Lo que el MCP no puede hacer, como los pasos de Xray o sumar tests a un test set o test plan, va al checklist final con las keys.

## Buscar información
Con MCP: `searchJiraIssuesUsingJql` con un JQL acotado (proyecto, key, fechas), como máximo 10 resultados.
