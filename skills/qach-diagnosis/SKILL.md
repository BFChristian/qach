---
name: qach-diagnosis
description: Diagnóstico de corridas fallidas con reportes filtrados, tabla de causas conocidas, freno por falla repetida y uso limitado de logs y capturas.
---
# Diagnóstico

## Orden (cortá apenas tengas la causa)
1. `{{QACH}} report`: escenarios fallidos, causa clasificada, paso que falló y reintentos.
2. `{{QACH}} logs <run> --failed` (máximo 80 líneas filtradas). Para algo puntual, `--grep "<regex>"`.
3. Una lectura puntual del step o page object implicado (`ruta:línea`), de a 40 líneas.
4. Capturas solo si el usuario dio permiso: `{{QACH}} screenshots <run>` (máximo 3 por lote), y mirá solo la del paso que falló.

## Causas y acción sugerida
| Causa | Señales | Acción |
|---|---|---|
| Sesión o infraestructura | sesión remota caída, sin dispositivo | reintentar una vez; si se repite, avisar |
| Red o ambiente | timeouts de red, 5xx, DNS | revisar ambiente o VPN; no es un bug del test |
| App cerrada | crash, la app terminó | bug de la app, con evidencia |
| Elemento no encontrado | selector, espera | revisar el page object; si cambió la UI, ajustar el test |
| Timeout | espera agotada | revisar la condición de espera o la performance; no subir timeouts a ciegas |
| Aserción | expected / received | comparar con el criterio de aceptación: ¿bug o test desactualizado? |
| Step indefinido | undefined step | falta la step definition o el texto no coincide |
| Dato | usuario bloqueado, sin saldo | pedirle otro dato al usuario |

Las causas propias del repo se agregan en la config (`causas`, con patrón regex y causa) y tienen prioridad sobre estas.

## Antes de culpar al selector
- "Elemento no encontrado" no prueba que el selector esté roto: revisá también el paso anterior y la pantalla de entrada (puede haber cambiado la ruta).
- Separá evidencia de hipótesis. Sin confirmación, no la registres como causa.
- El historial de git puede mostrar una implementación anterior, pero no cómo se perdió: atribuilo a un merge solo si el diff lo demuestra.

## Freno
Si la misma firma de falla aparece en 2 corridas seguidas del mismo feature y target, el CLI frena con salida 4. No propongas reintentar: proponé bug, ajuste del test o cambio de dato.

## Salida
Una línea por falla: `escenario — causa — evidencia (ruta:línea | build) — acción`. Máximo 20 líneas. Si aparece un patrón de error nuevo que se va a repetir, sugerí agregarlo a `causas`.
