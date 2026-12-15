---
name: qach-exploratorio
description: Primera lectura obligatoria de un repo de tests antes de cualquier cambio. Usar cuando qach status dice que el conocimiento falta o está desactualizado, o al llegar a un repo nuevo.
---
# Exploratorio (primera lectura)

Objetivo: entender el repo gastando poco y dejarlo escrito en `.qach/conocimiento.md`, para no volver a leerlo en cada pedido.

## Pasos
1. `{{QACH}} status`. Si el conocimiento está `vigente`, no hagas nada más: respondé con `{{QACH}} conocimiento mostrar`.
2. `{{QACH}} mapa`: stack, confs, rutas, scripts, inventario de tags y conteos. Es determinístico, así que no lo repitas leyendo archivos.
3. Leé **como máximo 6 archivos** que cubran:
   - una conf del runner;
   - un feature (o spec) típico y su archivo de steps;
   - un page o screen object;
   - un helper o archivo de datos (sin copiar datos sensibles);
   - el README de tests, si existe.

   Si un archivo es largo, leé solo las primeras 80 líneas.
4. Escribí el conocimiento (máximo 150 líneas) con la plantilla de abajo y guardalo:
   ```
   {{QACH}} conocimiento guardar <<'EOF'
   …
   EOF
   ```
   En Windows (PowerShell): `@'…'@ | {{QACH}} conocimiento guardar`.

Si hay varias confs del runner, identificá las candidatas y contrastá scripts y documentación. La fecha de edición es una pista, no una prueba. Las generadas por qach (`.qach-*`) no son la fuente oficial. Si sigue la duda, preguntá.

## Plantilla de conocimiento.md
```
# Conocimiento del repo
## Stack y ejecución
(runner, confs, cómo se elige plataforma o target, variables de entorno que usa, sin valores secretos)
## Estructura
(dónde van features, steps, page objects y datos; convención de nombres de archivos)
## Convenciones observadas
(estilo de los pasos, idioma del Gherkin, tags obligatorios, cómo se espera a los elementos, cómo se manejan los datos de prueba)
## Reutilizables
(steps y page objects genéricos más usados, con ruta)
## Desvíos y deudas
(lo que contradice las normas o se hace distinto en distintas partes)
## Dudas para el usuario
(lo que no se pudo deducir)
```

## No hacer
- No leer carpetas enteras ni archivos generados (reportes, `node_modules`, `allure-results`).
- No copiar al conocimiento datos de usuarios, credenciales ni URLs internas.
- No proponer cambios: eso viene después.
