---
name: qach-test-cases
description: Test sets and test cases with the project's naming and templates, the rule "no automation without a test set and test cases" and the story → test set → cases registry. Use when suggesting, creating, validating or verifying test cases.
---
# Test sets and test cases

## The project's naming
`{{QACH}} cases names` shows the patterns and the examples. If it returns `PREGUNTA:`, it has to be configured first.

**From a real test set** (`casos.referencia` or a key the user passes): read the test set and its linked cases (links or `issue in linkedIssues(<KEY>)`, at most 15) and deduce the pattern: order, separators, error prefixes, verb tenses. Return the pattern and 3 real examples; with the user's OK they're saved with `{{QACH}} config set casos.nombres.testCase "<pattern>"` (same for `testSet` and `testCaseError`) and `{{QACH}} config add casos.ejemplos "<name>"`. Don't invent a pattern the examples don't show: if they vary, ask.
- **Test set**: groups the cases of a product or functionality (pattern `casos.nombres.testSet`).
- **Test case**: pattern `casos.nombres.testCase`. Error cases may have another pattern (`casos.nombres.testCaseError`).
- Pattern variables: `{producto}`, `{testSet}`, `{caso}`. Imitate the saved examples (`casos.ejemplos`): order, verb tenses, capitalization, language.

Always validate before showing:
```
{{QACH}} cases validate <<'EOF'
{"testSet": "<name>", "casos": [{"nombre": "<name>", "tipo": "positivo|error|borde"}]}
EOF
```

## The team's templates
`{{QACH}} template show test-set` and `{{QACH}} template show test-case` (the team's if there is one; otherwise, the base one). Fill in every section and mark `(completar)` what you don't know: don't invent data.

## Which cases to suggest
- One per business rule or acceptance criterion (happy path).
- Errors: validations, permissions, invalid states, services that don't respond (if it applies).
- Edges: minimums, maximums, dates, formats.
- Priority: high (money, data, blocker), medium or low.
- No duplicates: before suggesting, look for the cases the test set already has and the related ones (the story's links, or a JQL with `jira.filtro` and 2 or 3 terms from the case). If one already covers what you were going to suggest, name it instead of proposing a new one.
- Mark which ones can be automated and which can't, and why.

Display format: `| # | Name | Type | Priority | Automatable |`.

## Rule: no automation without a test set and test cases
`{{QACH}} cases verify <KEY>`:
- **OK**: it can be automated, and it returns the cases' `@KEY` tags for the scenarios.
- **PREGUNTA**: they're missing. The order is analysis → cases (with the user's OK) → creation in Jira (with their yes) → registry, and only then the automation.

## Register
After creating them in Jira, or if they already existed:
```
{{QACH}} cases register <story-KEY> --test-set <KEY> --name "<test set>" --cases <K1,K2,…>
```

## Xray
If `xray.modo` is `manual` (default), loading each test's steps and adding the tests to the test set in Xray is done by the user: leave it in the final checklist with the keys.
