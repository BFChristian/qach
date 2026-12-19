---
name: qach-conventions
description: Normas no negociables para escribir y revisar código de tests (Gherkin, steps, page objects, nombres, tags, datos, esperas). Usar al diseñar, implementar o revisar tests.
---
# Normas de tests

Aplican siempre. Las convenciones del repo (`.qach/conocimiento.md`) mandan sobre el estilo, nunca sobre estas reglas.

Detalle por stack (leé solo la del stack del repo, que dice `{{QACH}} status`): `referencias/wdio-cucumber.md`, `referencias/playwright.md` o `referencias/generico.md`.

## Gherkin
- Un feature por funcionalidad y un escenario por comportamiento. El nombre del escenario es el resultado esperado, sin "test" ni "verificar que".
- Pasos en el idioma que ya usa el repo, sin detalles de UI ("toco el botón azul") ni datos técnicos (selectores, ids).
- Given es el estado, When es una acción y Then es un resultado observable. Un solo When por escenario, salvo flujos encadenados justificados.
- Variaciones de datos: Scenario Outline con Examples, no escenarios copiados.
- Los valores de Examples y los argumentos de los pasos van en el idioma del feature, sobre todo los que se interpolan en el nombre del escenario: nada de nombres que mezclen idiomas. El texto de la app que se valida (labels, mensajes) vive en los datos de prueba del repo, con clave en el idioma del feature, y el step lo resuelve desde ahí.
- Background solo para precondiciones comunes a todos los escenarios del feature.
- Tags: los que pide el repo (issue, suite, plataforma). Cada escenario tiene al menos uno, propio o heredado del feature.
- Cada escenario automatizado lleva el tag del test case que cubre (`@KEY`, de `qach cases verify`) y un nombre coherente con el del caso.

## Steps
- Reutilizar antes que crear: el texto del paso tiene que coincidir con uno existente. Parametrizar con `{string}` o `{int}` en vez de duplicar.
- Un step no tiene lógica de negocio ni selectores: llama a page objects.
- Nada de esperas fijas (`pause`, `sleep`, `waitForTimeout`): se espera por condición.
- Sin `console.log` de depuración y sin `.only` ni `.skip` olvidados.

## Page y screen objects
- Un objeto por pantalla o componente, con los selectores agrupados y métodos con nombre de acción del usuario.
- Selectores estables (ids de accesibilidad, `data-testid`) antes que XPath o textos.

## Datos
- Nada de credenciales, tokens ni datos personales en el código: vienen de la config o de los datos de prueba del repo.
- No modificar archivos de datos compartidos ni `.env`.

## Archivos
- No crear `.spec` ni `.test` en repos Gherkin.
- No tocar las confs del runner sin un pedido explícito.
- Nunca editar ni versionar las confs envoltorio `.qach-*`: las genera qach en cada corrida y las borra al terminar. Un cambio de conf va en la original.
