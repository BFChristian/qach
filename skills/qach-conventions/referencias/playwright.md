# Playwright

- Locators: `getByRole`, `getByLabel`, `getByTestId` y `getByText`, en ese orden de preferencia. CSS o XPath solo si no hay alternativa.
- Aserciones que esperan (`await expect(locator).toBeVisible()`, `toHaveText`, etc.). Nunca `page.waitForTimeout`.
- Un `test` por comportamiento, agrupados con `test.describe`. Tags con la convención del repo (`@tag` en el título o la opción `tag`).
- Datos y estado: fixtures del repo (`test.extend`) en vez de `beforeAll` con estado compartido. Cada test se puede correr solo.
- API: fixture `request` o el cliente que ya tenga el repo. Validá status y el contrato mínimo del body, no la respuesta entera.
- Sin `test.only`, ni `test.skip` sin motivo y ticket.
- La config (`playwright.config.*`) no se toca desde los tests: proyectos, reporters y `baseURL` vienen de ahí.
