# Playwright

- Locators: `getByRole`, `getByLabel`, `getByTestId` and `getByText`, in that order of preference. CSS or XPath only if there's no alternative.
- Assertions that wait (`await expect(locator).toBeVisible()`, `toHaveText`, etc.). Never `page.waitForTimeout`.
- One `test` per behavior, grouped with `test.describe`. Tags with the repo's convention (`@tag` in the title or the `tag` option).
- Data and state: the repo's fixtures (`test.extend`) instead of `beforeAll` with shared state. Each test can run on its own.
- API: the `request` fixture or the client the repo already has. Validate the status and the body's minimum contract, not the whole response.
- No `test.only`, and no `test.skip` without a reason and a ticket.
- The config (`playwright.config.*`) isn't touched from the tests: projects, reporters and `baseURL` come from there.
