---
name: qach-diagnosis
description: Diagnosis of failed runs with filtered reports, a table of known causes, a brake on repeated failures and limited use of logs and screenshots.
---
# Diagnosis

## Order (stop as soon as you have the cause)
1. `{{QACH}} report`: failed scenarios, classified cause, failed step and retries.
2. `{{QACH}} logs <run> --failed` (at most 80 filtered lines). For something specific, `--grep "<regex>"`.
3. One targeted read of the step or page object involved (`path:line`), 40 lines at a time.
4. Screenshots only if the user gave permission: `{{QACH}} screenshots <run>` (at most 3 per batch), and look only at the one for the failed step.

## Causes and suggested action
| Cause | Signals | Action |
|---|---|---|
| Session or infrastructure | remote session down, no device | retry once; if it repeats, warn |
| Network or environment | network timeouts, 5xx, DNS | check the environment or VPN; not a test bug |
| App closed | crash, the app terminated | app bug, with evidence |
| Element not found | selector, wait | check the page object; if the UI changed, adjust the test |
| Timeout | wait exhausted | check the wait condition or performance; don't raise timeouts blindly |
| Assertion | expected / received | compare with the acceptance criterion: bug or outdated test? |
| Undefined step | undefined step | the step definition is missing or the text doesn't match |
| Data | user blocked, no balance | check it with `{{QACH}} query` if there is a query for it (`--list`); otherwise ask the user for other data |

The repo's own causes are added in the config (`causas`, with a regex pattern and a cause) and take priority over these.

## Before blaming the selector
- "Element not found" doesn't prove the selector is broken: also check the previous step and the entry screen (the route may have changed).
- Separate evidence from hypothesis. Without confirmation, don't record it as the cause.
- Git history can show a previous implementation, but not how it was lost: attribute it to a merge only if the diff proves it.

## Verdict
Suggest one per failure; the user decides it and qach records it with `{{QACH}} verdict`:
| Verdict | When |
|---|---|
| `app` | the app does something the acceptance criterion doesn't allow, or crashes |
| `test` | the step, page object or data in the test is wrong or outdated |
| `env` | the environment, network, VPN or remote device failed |
| `data` | the test user or its data isn't in the needed state |
| `flaky` | it passed on retry, or fails and passes with no change |

A failure that passed only on retry is a `flaky` candidate: say so, even when everything ended OK.

## Brake
If the same failure signature shows up in 2 consecutive runs of the same feature and target, the CLI brakes with exit 4. Don't propose retrying: propose a bug, a test adjustment or a data change. Failures with an `env`, `data` or `flaky` verdict don't count.

## History of a version
`{{QACH}} report --app <version>` shows whether a failure is new or repeats across batches with that version.

## Output
One line per failure: `scenario — cause — evidence (path:line | build | session) — suggested verdict — action`. At most 20 lines. If a new error pattern shows up that will repeat, suggest adding it to `causas`.
