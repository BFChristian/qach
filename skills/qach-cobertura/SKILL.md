---
name: qach-cobertura
description: Búsqueda de cobertura existente por paso y decisión redundante, extiende o nuevo antes de diseñar un caso de prueba. Incluye la plantilla de solicitud de implementación.
---
# Cobertura

## Búsqueda (qach-explorar)
1. Escribí el caso pedido como pasos Gherkin tentativos, sin inventar datos.
2. `{{QACH}} cobertura "<paso 1>" "<paso 2>" …`, o `{{QACH}} cobertura --archivo <borrador.feature>`.
3. Interpretá cada paso:
   - `objeto de prueba?`: el mismo paso ya está en escenarios, así que puede que el caso ya exista.
   - `camino: ruta:línea`: hay una step definition reutilizable.
   - `sin cobertura` (con o sin parecidos): hará falta un step nuevo, o reformular el paso para reutilizar uno parecido.
4. Devolvé la tabla `| # | Paso | Resultado | ruta:línea |` y los escenarios candidatos a "ya cubierto".

## Decisión (qach-disenar)
- `redundante`: todos los pasos y el resultado esperado ya están en un escenario o en una fila de Examples.
- `extiende <ruta:línea>`: el escenario existe y el caso es una variante de datos (fila nueva en Examples) o un resultado adicional.
- `nuevo`: es un comportamiento distinto. Va en el feature de esa funcionalidad; un feature nuevo solo si no hay ninguno.

## Plantilla de solicitud de implementación
```
### Solicitud: <título corto>
- Decisión: <redundante | extiende ruta:línea | nuevo>
- Archivos: <feature> · <steps> · <page objects>
- Escenarios: (borrador Gherkin)
- Steps nuevos: "<texto del paso>" → <archivo de steps sugerido>
- Page objects: reutilizar <ruta> · nuevo <nombre> (solo si es imprescindible)
- Tags: <tags>
- Datos: <de dónde salen; nunca valores sensibles>
- Fuera de alcance: <lo que no se toca>
```
