---
name: qach-ejecucion
description: Protocolo para ejecutar tests en lenguaje natural con qach (resolver el feature, target, versión de app, dry-run, sí del usuario, lote y estado) con reglas anti-loop y de tokens. Usar ante "ejecutá…", "corré…" o "¿cómo va?".
---
# Ejecución

## Del pedido a la corrida
1. **Qué**: `{{QACH}} find "<lo que dijo el usuario>"`. Si resuelve, seguí. Si devuelve hasta 3 candidatos, mostralos numerados y preguntá cuál. Si no encuentra nada, pedí otra pista; no listes el repo.
2. **Dónde**: preguntá "¿Local o BrowserStack?", salvo que el usuario ya lo haya dicho en este pedido.
3. **Versión de app** (si el repo la usa): proponé la default que muestra `status` ("¿Uso la 1.2.3?"). La versión viaja con la corrida y el `.env` no se toca.
4. **Dry-run**: `{{QACH}} run "<feature>" --target <t> --app <versión|default> --dry-run`, sumando `--tags` o `:línea` si corresponde. Mostrale al usuario el comando exacto y la versión tal como salen, y preguntá "¿Lo lanzo?".
5. **Solo con "sí"**: `{{QACH}} run --plan <id>`. Un sí vale para un plan. Si el plan venció o cambió el repo, repetí el dry-run y volvé a preguntar.
6. Contale que corre en segundo plano y que le va a llegar una notificación. **Terminá el turno**: nada de esperar ni de consultar.

## Varias corridas
Si pide otra mientras corre la primera, seguí el mismo protocolo: se suma al mismo lote y al mismo reporte. BrowserStack corre hasta 2 en paralelo y el resto espera en cola. Nunca canceles ni pises otras corridas para hacer lugar.

## Estado y resultados
- "¿Cómo va?": un solo `{{QACH}} status`, y respondé con lo que dice.
- Al terminar: `{{QACH}} report`. Si hay fallas, ofrecé diagnóstico (qach-ejecutar) o bug (qach-jira).
- Si el lote tiene un issue asociado, el texto de Jira se regenera solo; `{{QACH}} jira <KEY> --mostrar` lo muestra.
- Corridas hechas por fuera de qach: `{{QACH}} importar --results <carpeta> --since <HH:MM> [--jira KEY]`.

## Anti-loop y presupuesto
- Salida 4 con "FRENO": la misma falla se repitió 2 veces. No relances: diagnosticá. `--forzar` solo si el usuario lo pide con esas palabras.
- Salida 4 por cantidad de corridas del lote: avisá y preguntá si arranca un lote nuevo más tarde.
- Salida 3 (ceremonia previa: VPN, ambiente): mostrá el motivo y la ayuda, y esperá a que el usuario diga que lo resolvió.
- Logs: solo `{{QACH}} logs <id> --failed` o `--grep "<regex>"`, como máximo 80 líneas.
- Capturas: solo con permiso del usuario, como máximo 3 por lote.
- Cancelar: `{{QACH}} cancel <id>` o `{{QACH}} cancel --lote`, solo si el usuario lo pide.
