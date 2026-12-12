---
name: qach-auditoria
description: Auditoría del repo de tests contra las normas, completa o desde una fecha o commit (migraciones, PRs sin revisar). Primero escaneo determinístico, después revisión por muestreo e informe por severidad.
---
# Auditoría

## Cuándo y qué alcance
Después de una migración, de una racha de PRs sin revisar, o a pedido del usuario.
- Todo el repo: `{{QACH}} auditar`.
- Desde la última auditoría: `--since ultima`.
- Desde un commit o rama: `--since <ref>`.
- Desde una fecha: `--since 2026-11-01`.

## Pasos
1. `{{QACH}} auditar [--since …]`: hallazgos determinísticos por regla, con `ruta:línea`, e informe en `.qach/auditorias/`.
2. Muestreo con criterio (máximo 8 archivos): los features y steps con más hallazgos y 2 o 3 al azar del alcance. Buscá lo que las reglas no ven:
   - escenarios que no prueban lo que dice su nombre, o Then sin aserción real;
   - pasos con detalles de UI o datos técnicos;
   - lógica duplicada entre steps o page objects;
   - datos de prueba hardcodeados o compartidos que crean dependencias;
   - escenarios que dependen del orden.
3. Agregá tu sección al informe:
   ```
   {{QACH}} auditar --criterio <<'EOF'
   …
   EOF
   ```
4. Devolvé el resumen priorizado.

## Severidad
- **Alta**: rompe o invalida resultados (`.only`, credenciales, steps ambiguos o indefinidos, rutas de conf rotas, aserciones vacías).
- **Media**: deuda que causa flakiness o mantenimiento (esperas fijas, duplicados, page objects sin uso, nombres repetidos).
- **Baja**: estilo y consistencia (tags faltantes, nombres poco claros).

## Formato de salida
| Sev | Regla | ruta:línea | Qué pasa | Sugerencia |
|---|---|---|---|---|

Máximo 25 filas; el resto queda en el informe. No cambiás nada: la corrección es un pedido aparte.
