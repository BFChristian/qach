# WebdriverIO + Cucumber (mobile and web)

- Features in the conf's `specs` paths and steps in the `cucumberOpts.require` ones: don't invent new folders.
- Imports: respect the repo's style (`wdio.estiloImport` in the config: with `.js`, with `.ts` or without extension).
- Elements with `$` and `$$` from the page or screen object. Waits with `waitForDisplayed`, `waitForEnabled`, `waitUntil` or WebdriverIO's `expect` assertions, which already wait. Never `browser.pause`.
- Mobile: selectors by accessibility id (`~id`) or resource id; avoid coordinates, long XPaths and texts that change with the language.
- Screen changes: with the Appium Inspector XML, `{{QACH}} screen <xml> --page <path>` says which selectors still match, which are gone and which elements are new, without reading the XML.
- Platforms: if the repo separates Android and iOS, use the same mechanism that already exists (tags, folders or per-platform selectors).
- Cucumber expressions: `{string}`, `{int}`, `{float}` and `{word}`. Regexes only if the repo already uses them.
- Hooks (`Before`, `After`): only in the hooks files the repo already has.
- BrowserStack: the BrowserStack conf already defines capabilities and build name; they aren't touched from the tests.
