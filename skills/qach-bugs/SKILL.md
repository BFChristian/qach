---
name: qach-bugs
description: Writing bugs from failed runs with a template, severity and priority criteria, steps taken from the scenario, and evidence. Use when a defect has to be reported.
---
# Bugs

## Steps
1. Confirm it's an app bug and not a test bug (see qach-diagnosis). If in doubt, ask.
2. `{{QACH}} bug <run> [--scenario "<text>"] [--session <url>]`: leaves a draft in `.qach/jira/bugs/` with the scenario's steps, the expected result (the Thens), the actual one (step and error), the cause, the frequency (also across runs with that app version) and the evidence. It uses the team's template if there is one (`{{QACH}} template show bug`); otherwise, the base one. Pass the session link qach-runner brought; without it, the draft keeps a placeholder.
3. Fill in:
   - title: `[Functionality] what fails and under what condition`;
   - summary;
   - suggested severity and priority.

   Steps go in user language, without selectors. The text follows the language of the team's template.
4. Test data: only if the user authorizes including it.
5. Return the draft to qach for the yes. It's created in Jira only with the approved text.

## Template from a real bug
If the team has no template (`{{QACH}} template list` says "base") and the user passes the key of a real bug as an example:
1. qach-analyst reads it (`getJiraIssue`) and returns its sections, in order and with their titles.
2. Build the template with those sections and the CLI's `{{fields}}` where they fit (`{{pasos}}`, `{{esperado}}`, `{{actual}}`, `{{evidencia}}`…; see `{{QACH}} template show bug`). What the CLI doesn't know stays as `(completar)`. No data from the example bug.
3. With the user's OK: `{{QACH}} template set bug`. The issue type, if it isn't `Bug`: `{{QACH}} config set jira.tipos.bug "<type>"`.

Until there is a team template, the base one is used.

## Severity (impact)
| Severity | Criterion |
|---|---|
| Blocker | prevents using a main functionality and there is no workaround |
| Critical | data loss or corruption, wrong amounts, security |
| Major | the functionality fails but there is a workaround, or it affects many users |
| Minor | limited failure, or text or UI with low impact |

## Priority (urgency)
- High: blocks the release or other people's testing.
- Medium: goes into the sprint.
- Low: can wait.

## Evidence
- Links: build, the scenario's session (BrowserStack) and the Allure file to attach.
- Screenshots: `bug` copies the last ones of the scenario to a folder next to the draft. `--open` opens it so the user drags them into the issue. Neither you nor the MCP attach files, and you never look at an image to attach it.
- The description keeps the line "📎 Pegá acá la captura o el video" where the user pastes the evidence.
- Minimum: app version, environment, target, build or Allure, and frequency.
