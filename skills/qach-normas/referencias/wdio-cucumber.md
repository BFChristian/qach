# WebdriverIO + Cucumber (mobile y web)

- Features en las rutas de `specs` de la conf y steps en las de `cucumberOpts.require`: no inventes carpetas nuevas.
- Imports: respetá el estilo del repo (`wdio.estiloImport` en la config: con `.js`, con `.ts` o sin extensión).
- Elementos con `$` y `$$` desde el page o screen object. Esperas con `waitForDisplayed`, `waitForEnabled`, `waitUntil` o las aserciones de `expect` de WebdriverIO, que ya esperan. Nunca `browser.pause`.
- Mobile: selectores por accessibility id (`~id`) o por id de recurso; evitá coordenadas, XPath largos y textos que cambian con el idioma.
- Plataformas: si el repo separa Android e iOS, usá el mismo mecanismo (tags, carpetas o selectores por plataforma) que ya existe.
- Expresiones de Cucumber: `{string}`, `{int}`, `{float}` y `{word}`. Las regex solo si el repo ya las usa.
- Hooks (`Before`, `After`): solo en los archivos de hooks que ya tenga el repo.
- BrowserStack: la conf de BrowserStack ya define capacidades y nombre de build; no se tocan desde los tests.
