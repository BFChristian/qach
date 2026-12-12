---
name: qach-casos
description: Test sets y test cases con la semántica de nombres y las plantillas del proyecto, la regla "sin test set y test cases no se automatiza" y el registro historia → test set → casos. Usar al sugerir, crear, validar o verificar casos de prueba.
---
# Test sets y test cases

## Semántica del proyecto
`{{QACH}} casos nombres` muestra los patrones y los ejemplos. Si devuelve `PREGUNTA:`, hay que configurarla primero.
- **Test set**: agrupa los casos de un producto o funcionalidad (patrón `casos.nombres.testSet`).
- **Test case**: patrón `casos.nombres.testCase`. Los de error pueden tener otro patrón (`casos.nombres.testCaseError`).
- Variables de los patrones: `{producto}`, `{testSet}`, `{caso}`. Imitá los ejemplos guardados (`casos.ejemplos`): orden, tiempos verbales, mayúsculas.

Validá siempre antes de mostrar:
```
{{QACH}} casos validar <<'EOF'
{"testSet": "<nombre>", "casos": [{"nombre": "<nombre>", "tipo": "positivo|error|borde"}]}
EOF
```

## Plantillas del equipo
`{{QACH}} plantilla mostrar test-set` y `{{QACH}} plantilla mostrar test-case` (la del equipo si existe; si no, la base). Completá todas las secciones y marcá `(completar)` lo que no sepas: no inventes datos.

## Qué casos sugerir
- Uno por regla de negocio o criterio de aceptación (camino feliz).
- Errores: validaciones, permisos, estados inválidos, servicios que no responden (si aplica).
- Bordes: mínimos, máximos, fechas, formatos.
- Prioridad: alta (dinero, datos, bloqueante), media o baja.
- Sin duplicar los que ya tiene el test set.
- Marcá cuáles son automatizables y cuáles no, y por qué.

Formato para mostrar: `| # | Nombre | Tipo | Prioridad | Automatizable |`.

## Regla: sin test set y test cases no se automatiza
`{{QACH}} casos verificar <KEY>`:
- **OK**: se puede automatizar, y devuelve los tags `@KEY` de los casos para los escenarios.
- **PREGUNTA**: faltan. El orden es análisis → casos (con el OK del usuario) → alta en Jira (con su sí) → registro, y recién después la automatización.

## Registrar
Después de crearlos en Jira, o si ya existían:
```
{{QACH}} casos registrar <KEY-historia> --test-set <KEY> --nombre "<test set>" --casos <K1,K2,…>
```

## Xray
Si `xray.modo` es `manual` (default), cargar los pasos de cada test y sumar los tests al test set en Xray lo hace el usuario: dejalo en el checklist final con las keys.
