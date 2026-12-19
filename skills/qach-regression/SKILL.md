---
name: qach-regression
description: Start of the sprint's regression and backward-compatibility cycle - test plan in Jira, linked board stories, test set selection by the core and the capacity, version label and Xray checklist. Use on "start the regression", "the retro starts" or similar, in any language.
---
# Regression cycle

## 1. Data
- App version: propose the default from `{{QACH}} status`. Sprint: ask for it or take it from the stories.
- Board JQL: `{{QACH}} regression jql --sprint "<sprint>"`. If it returns `PREGUNTA:`, ask it and save it with `{{QACH}} config set regresion.jql "<jql>"`. Each board has its own.

## 2. Stories (qach-analyst, with MCP)
Delegate to qach-analyst: `searchJiraIssuesUsingJql` with that JQL (fields: key, summary, status, issuelinks), at most 100. For each story, its linked test sets: key, name and number of cases if known. Without MCP: ask the user for the list of keys.

## 3. Selection and draft
```
{{QACH}} regression prepare --version <v> --sprint "<sprint>" <<'EOF'
{"historias": [{"key": "ABC-120", "resumen": "…", "testSets": [{"key": "ABC-300", "nombre": "…", "casos": 8}]}]}
EOF
```
- It adds the **core** (the test sets that always go) and the stories' test sets, without duplicates, and trims by capacity (`regresion.capacidad`: days × cases per day).
- It shows title, labels, stories to link, chosen test sets, the ones left out and the stories without cases.
- User adjustments: `--include K1,K2` or `--exclude K3` (run `prepare` again, without stdin).
- Full test plan description: `{{QACH}} regression show`.

## 4. Creation in Jira (qach-jira, a single yes on the complete draft)
1. `createJiraIssue`: project, type (the draft's, `jira.tipos.testPlan`), summary = title, description = `regression show`, labels or fixVersion according to the draft.
2. `createIssueLink` from each story to the test plan (the draft's link type).
3. `{{QACH}} regression applied --key <TP> --linked <K1,K2,…>`.

## 5. Final checklist
`{{QACH}} regression checklist`: what was done and what stays manual (adding the test sets to the test plan in Xray, creating the execution). Show it to the user as is.

## Core
These are the test sets the user knows always go. They're loaded once:
```
{{QACH}} regression core add <KEY> "<name>" --cases <n> --priority alta|media|baja
```
`{{QACH}} regression core` lists them. If the user says "this one always goes" or "this one doesn't go anymore", update it.
