---
name: qach-conventions
description: Non-negotiable rules for writing and reviewing test code (Gherkin, steps, page objects, names, tags, data, waits). Use when designing, implementing or reviewing tests.
---
# Test conventions

They always apply. The repo's conventions (`.qach/conocimiento.md`) rule over style, never over these rules.

Detail per stack (read only the one for the repo's stack, as `{{QACH}} status` says): `referencias/wdio-cucumber.md`, `referencias/playwright.md` or `referencias/generico.md`.

## Gherkin
- One feature per functionality and one scenario per behavior. The scenario's name is the expected result, without "test" or "verify that".
- Steps in the language the repo already uses, without UI details ("I tap the blue button") or technical data (selectors, ids).
- Given is the state, When is an action and Then is an observable result. A single When per scenario, except for justified chained flows.
- Data variations: Scenario Outline with Examples, not copied scenarios.
- Examples values and step arguments go in the feature's language, especially the ones interpolated into the scenario name: no names mixing languages. The app text being validated (labels, messages) lives in the repo's test data, with a key in the feature's language, and the step resolves it from there.
- Background only for preconditions common to every scenario in the feature.
- Tags: the ones the repo requires (issue, suite, platform). Every scenario has at least one, its own or inherited from the feature.
- Every automated scenario carries the tag of the test case it covers (`@KEY`, from `qach cases verify`) and a name consistent with the case's.

## Steps
- Reuse before creating: the step text has to match an existing one. Parameterize with `{string}` or `{int}` instead of duplicating.
- A step has no business logic or selectors: it calls page objects.
- No fixed waits (`pause`, `sleep`, `waitForTimeout`): wait for a condition.
- No debugging `console.log` and no forgotten `.only` or `.skip`.

## Page and screen objects
- One object per screen or component, with the selectors grouped and methods named after user actions.
- Stable selectors (accessibility ids, `data-testid`) before XPath or texts.

## Data
- No credentials, tokens or personal data in the code: they come from the config or the repo's test data.
- Don't modify shared data files or `.env`.

## Changes
- Minimal change: touch only what the request needs. No drive-by refactors, renames or reformatting.
- No obvious comments that repeat what the code says. A comment explains a non-evident why.
- Don't delete what falls out of use (steps, page object methods, data) as part of the change: list it in the answer and the user decides.
- Shared code (the config's `compartidos`, a submodule, a step or page object used by many features): before changing it, list who uses it and offer options (extend it or a new variant). `{{QACH}} validate --changed` warns when it's touched.
- If the task turns out bigger than requested, stop and say so with its size before going on.

## Files
- Don't create `.spec` or `.test` in Gherkin repos.
- Don't touch the runner confs without an explicit request.
- Never edit or commit the `.qach-*` wrapper confs: qach generates them on each run and deletes them at the end. A conf change goes in the original.
