---
name: qach-regresion
description: Arranque del ciclo de regresión y retrocompatibilidad del sprint - test plan en Jira, historias del tablero linkeadas, selección de test sets según el núcleo y la capacidad, etiqueta de versión y checklist de Xray. Usar ante "arranca la regresión", "empieza la retro" o similar.
---
# Ciclo de regresión

## 1. Datos
- Versión de app: proponé la default de `{{QACH}} status`. Sprint: preguntalo o tomalo de las historias.
- JQL del tablero: `{{QACH}} regresion jql --sprint "<sprint>"`. Si devuelve `PREGUNTA:`, hacela y guardala con `{{QACH}} config set regresion.jql "<jql>"`. Cada tablero tiene la suya.

## 2. Historias (qach-analizar, con MCP)
Delegá en qach-analizar: `searchJiraIssuesUsingJql` con esa JQL (campos: key, summary, status, issuelinks), como máximo 100. De cada historia, sus test sets linkeados: key, nombre y cantidad de casos si se sabe. Sin MCP: pedile al usuario la lista de keys.

## 3. Selección y borrador
```
{{QACH}} regresion preparar --version <v> --sprint "<sprint>" <<'EOF'
{"historias": [{"key": "ABC-120", "resumen": "…", "testSets": [{"key": "ABC-300", "nombre": "…", "casos": 8}]}]}
EOF
```
- Suma el **núcleo** (los test sets que siempre van) y los test sets de las historias, sin duplicar, y recorta por capacidad (`regresion.capacidad`: días × casos por día).
- Muestra título, etiquetas, historias a linkear, test sets elegidos, los que quedaron afuera y las historias sin casos.
- Ajustes del usuario: `--incluir K1,K2` o `--excluir K3` (se vuelve a correr `preparar`, sin stdin).
- Descripción completa del test plan: `{{QACH}} regresion mostrar`.

## 4. Alta en Jira (qach-jira, un solo sí sobre el borrador completo)
1. `createJiraIssue`: proyecto, tipo (el del borrador, `jira.tipos.testPlan`), resumen = título, descripción = `regresion mostrar`, etiquetas o fixVersion según el borrador.
2. `createIssueLink` de cada historia con el test plan (tipo de link del borrador).
3. `{{QACH}} regresion aplicado --key <TP> --linkeadas <K1,K2,…>`.

## 5. Checklist final
`{{QACH}} regresion checklist`: lo hecho y lo que queda manual (sumar los test sets al test plan en Xray, crear la ejecución). Mostralo tal cual al usuario.

## Núcleo
Son los test sets que el usuario sabe que siempre van. Se cargan una vez:
```
{{QACH}} regresion nucleo agregar <KEY> "<nombre>" --casos <n> --prioridad alta|media|baja
```
`{{QACH}} regresion nucleo` los lista. Si el usuario dice "este siempre va" o "este no va más", actualizalo.
