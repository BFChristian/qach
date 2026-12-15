---
name: qach-mejora
description: Convierte los aprendizajes registrados (del repo y generales) en mejoras - ajustes de la config y el conocimiento del repo, y una propuesta de cambios al kit qach lista para aplicar. Usar ante "upgrade", "qach upgrade", "documento de mejora" o cuando qach status muestra aprendizajes pendientes.
---
# Mejora continua

## Cómo se aprende
Durante el trabajo, qach registra lo que el usuario corrige o enseña:
- del proyecto: `{{QACH}} decision "<…>"` (va a `.qach/decisiones.md`);
- general, que sirve en cualquier proyecto: `{{QACH}} decision "<…>" --alcance kit` (va a `~/.config/qach/aprendizajes.md`, fuera de todo repo).

## "upgrade": generar el documento
Solo los pasos 1, 3 y 4: no preguntes ni apliques nada. Si no hay aprendizajes para redactar, `{{QACH}} upgrade`.

## Preparar las mejoras
1. `{{QACH}} mejoras`: aprendizajes pendientes y fallas sin causa conocida.
2. **Del repo**: se aplican ya, con el OK del usuario.
   - Causas nuevas: `{{QACH}} config agregar causas '{"patron":"<regex>","causa":"<causa>"}'`.
   - Convenciones: `{{QACH}} conocimiento mostrar`, ajustar y `{{QACH}} conocimiento guardar`.
   - Alias de features, glosario, núcleo de regresión, nombres de casos, plantillas.
   - Después: `{{QACH}} mejoras aplicada repo`.
3. **Del kit**: para cada aprendizaje general, a qué archivo del kit va (agente en `plantillas/copilot/`, skill en `skills/`, plantilla o regla del CLI en `src/`), el cambio propuesto en texto y por qué.
   - **Generalizá**: nada de nombres de empresa, proyecto, personas, keys reales, URLs ni datos. Ejemplos neutros (`ABC-101`, "Alta de cliente"). El repo del kit es público.
4. Guardá la propuesta. El comando arma el documento final (tu propuesta más todo lo registrado) en `.qach/mejoras/`; decile al usuario la ruta:
   ```
   {{QACH}} mejoras guardar <<'EOF'
   …
   EOF
   ```

Si no hay nada que redactar y el usuario quiere el documento igual: `{{QACH}} upgrade`.

## Formato de la propuesta
```
# Propuesta de mejoras qach · <fecha>
<contexto en una línea>

| # | Aprendizaje (generalizado) | Archivo del kit | Cambio propuesto | Motivo |
|---|---|---|---|---|

## Instrucciones
Aplicá estos cambios en el repo del kit qach, corré npm test y npm run limpio, y mostrame el diff antes de commitear.
```

## Cómo se aplica (lo hace el usuario)
1. Abre el repo del kit en VS Code o Claude Code y pega la propuesta (`{{QACH}} mejoras mostrar`).
2. Revisa el diff y commitea.
3. `{{QACH}} setup` para que los agentes instalados tomen los cambios.
4. `{{QACH}} mejoras aplicada <id>`.
