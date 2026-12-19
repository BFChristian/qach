# Automatizar: <nombre del test set> (<KEY de la historia funcional>)

**Objetivo:** automatizar los test cases de <KEY> para incluirlos en la regresión.

## Alcance
| Test case | Nombre | Automatizable | Motivo si no |
|---|---|---|---|
| <KEY> | <nombre con la semántica del proyecto> | Sí / No | <…> |

## Enfoque técnico
- Feature: <ruta del .feature> (nuevo o existente)
- Steps a reutilizar: <ruta:línea>
- Steps nuevos: <cantidad y descripción corta>
- Page / screen objects: <reutilizados · nuevos>
- Datos de prueba: <tipo de usuario o dato; sin valores sensibles>
- Plataformas y targets: <local · BrowserStack · Android / iOS / web>

## Criterios de terminado
- Escenarios con el tag de cada test case automatizado.
- `qach validate --changed` sin errores y revisión aprobada.
- Corrida en <target> en verde y evidencia adjunta.

## Dependencias y riesgos
- <…>
