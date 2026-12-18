---
name: qach-bugs
description: Redacción de bugs a partir de corridas fallidas con plantilla, criterios de severidad y prioridad, pasos que salen del escenario y evidencia. Usar cuando hay que reportar un defecto.
---
# Bugs

## Pasos
1. Confirmá que es un bug de la app y no del test (ver qach-diagnostico). Si hay dudas, preguntá.
2. `{{QACH}} bug <run> [--escenario "<texto>"]`: deja un borrador en `.qach/jira/bugs/` con los pasos del escenario, el resultado esperado (los Then), el actual (paso y error), la causa, la frecuencia y la evidencia. Usa la plantilla del equipo si existe (`{{QACH}} plantilla mostrar bug`); si no, la base.
3. Completá:
   - título: `[Funcionalidad] qué falla y en qué condición`;
   - resumen;
   - severidad y prioridad sugeridas.

   Los pasos van en lenguaje de usuario, sin selectores.
4. Datos de prueba: solo si el usuario autoriza incluirlos.
5. Devolvé el borrador a qach para el sí. Se crea en Jira solo con el texto aprobado.

## Plantilla desde un bug real
Si el equipo no tiene plantilla (`{{QACH}} plantilla lista` dice "base") y el usuario pasa la key de un bug real como ejemplo:
1. qach-analizar lo lee (`getJiraIssue`) y devuelve sus secciones, en orden y con sus títulos.
2. Armá la plantilla con esas secciones y los `{{campos}}` del CLI donde correspondan (`{{pasos}}`, `{{esperado}}`, `{{actual}}`, `{{evidencia}}`…; ver `{{QACH}} plantilla mostrar bug`). Lo que el CLI no sabe queda como `(completar)`. Sin datos del bug de ejemplo.
3. Con el OK del usuario: `{{QACH}} plantilla set bug`. El tipo de issue, si no es `Bug`: `{{QACH}} config set jira.tipos.bug "<tipo>"`.

Hasta que haya plantilla propia, se usa la base.

## Severidad (impacto)
| Severidad | Criterio |
|---|---|
| Bloqueante | impide usar una funcionalidad principal y no hay alternativa |
| Crítica | pérdida o corrupción de datos, error en montos, seguridad |
| Mayor | la funcionalidad falla pero hay alternativa, o afecta a muchos usuarios |
| Menor | falla acotada, o texto o UI con impacto bajo |

## Prioridad (urgencia)
- Alta: bloquea la release o las pruebas de otros.
- Media: entra en el sprint.
- Baja: puede esperar.

## Evidencia mínima
Versión de app, ambiente, target, build o Allure, captura del paso que falló (si hay permiso) y frecuencia (intentos).
