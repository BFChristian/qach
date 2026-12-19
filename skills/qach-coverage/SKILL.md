---
name: qach-coverage
description: Search for existing coverage step by step and the redundant, extends or new decision before designing a test case. Includes the implementation request template.
---
# Coverage

## Search (qach-explorer)
1. Write the requested case as tentative Gherkin steps, without inventing data.
2. `{{QACH}} coverage "<step 1>" "<step 2>" …`, or `{{QACH}} coverage --file <draft.feature>`.
3. Read each step's result (the CLI prints these labels):
   - `objeto de prueba?`: the same step is already in scenarios, so the case may already exist.
   - `camino: path:line`: there is a reusable step definition.
   - `sin cobertura` (with or without similar ones): a new step will be needed, or rephrase the step to reuse a similar one.
4. Return the table `| # | Step | Result | path:line |` and the scenarios that may mean "already covered".

## Decision (qach-designer)
- `redundant`: all the steps and the expected result are already in a scenario or in an Examples row.
- `extends <path:line>`: the scenario exists and the case is a data variant (new Examples row) or an additional result.
- `new`: it's a different behavior. It goes in that functionality's feature; a new feature only if there is none.

## Implementation request template
```
### Request: <short title>
- Decision: <redundant | extends path:line | new>
- Files: <feature> · <steps> · <page objects>
- Scenarios: (Gherkin draft)
- New steps: "<step text>" → <suggested steps file>
- Page objects: reuse <path> · new <name> (only if essential)
- Tags: <tags>
- Test data (never sensitive values):
  - Needs: how many users or entities per scenario and in what state (e.g. 2 users: one with balance, one without)
  - Source: fixed (repo test data, pool) or generated per run
  - Preconditions: set by API or by the team's tool (which one), checked with `{{QACH}} query` if there is a query for it
  - Restore: how the data goes back to its state after the run (replenishment), or if it's consumed
  - Reuse: can scenarios or parallel runs share it without colliding?
- Out of scope: <what is not touched>
```
If the data section has unknowns, they go as `PREGUNTA:` at the design gate: the user says which data exists or how to get it.
