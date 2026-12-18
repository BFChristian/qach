---
name: qach-analisis
description: Análisis funcional de una historia de Jira con su documentación de Confluence (de qué se trata, reglas, flujos, datos, dudas) y si ya tiene test set y test cases. Usar ante "analizá ABC-123", "¿de qué se trata esta historia?", o antes de sugerir casos o automatizar.
---
# Análisis de una historia

## Antes de leer nada
`{{QACH}} analisis mostrar <KEY>`. Si ya hay un análisis guardado, partí de ese. Volvé a leer Jira solo si el usuario dice que la historia cambió.

## Leer (con MCP)
1. `getJiraIssue <KEY>`: resumen, descripción, criterios de aceptación y links (épica, historias relacionadas, test sets y tests). Comentarios: solo los últimos 5, y solo si la descripción no alcanza.
2. Confluence: `searchConfluenceUsingCql` con 2 o 3 términos de negocio de la historia. Primero bajo las páginas de `{{QACH}} config get confluence.paginas` (`ancestor in (<ids>)`), después en los espacios de `confluence.espacios` y recién después en todo el sitio. Leé como máximo 3 páginas con `getConfluencePage`, y de cada una solo las secciones relevantes.
3. Sin MCP: pedí con `PREGUNTA:` que el usuario pegue la historia y la documentación.

## Buscar en Jira
Primero con el filtro del equipo: `({{QACH}} config get jira.filtro) AND <lo pedido>`. Ampliá a todo el sitio solo si no hay resultados suficientes, y decí que ampliaste. Sin filtro configurado, usá `project = <jira.proyecto>`.

## Escribir el análisis (máximo 80 líneas)
```
## <KEY> · <título>
### De qué se trata
(3 a 5 líneas, sin jerga técnica: qué cambia, para quién y por qué)
### Reglas de negocio
### Flujos
(principal y alternativos)
### Datos y precondiciones
### Fuera de alcance
### Dudas
(cada una como pregunta concreta para el usuario o el equipo)
### Cobertura en Jira
test set <KEY y nombre | no tiene> · test cases <cantidad y keys | no tiene>
### Fuentes
<KEY> · <páginas de Confluence con su título>
```
Guardalo:
```
{{QACH}} analisis guardar <KEY> <<'EOF'
…
EOF
```

## Después
- Sugerir casos: seguí la skill qach-casos. No los crees: eso lo hace qach-jira con el sí del usuario.
- Cambios del usuario: ajustá sobre el análisis guardado (sin volver a leer Jira ni Confluence) y guardalo de nuevo.
