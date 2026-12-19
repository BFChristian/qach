---
name: qach-execution
description: Protocol for running tests from natural language with qach (resolve the feature, one question with version and target, the user's yes, batch, status and the final report) with anti-loop and token rules. Use on "run…", "execute…" or "how is it going?", in any language.
---
# Running

## From the request to the run
1. **What**: `{{QACH}} find "<what the user said>"`. If it resolves, go on. If it returns up to 3 candidates, show them numbered and ask which one. If it finds nothing, ask for another hint; don't list the repo.
2. **Dry-run**: `{{QACH}} run "<feature>" --dry-run`. Add only what the user asked for: `--target` if they said where, `--app <version>` for another version, `--tags`, `--scenario "<text>"` for a single scenario, `--row N` for an Examples row, `--env <name>` for a named environment. Don't read the feature: the CLI resolves scenarios and rows. The CLI picks the app version (the active one in `.env`, else `app.default`) and adds each target's tags and variables.
3. **A single question**: ask exactly the `PREGUNTA:` it returns, e.g. "Corro *Alta de cliente* (4 escenarios) con la app 1.2.0, la activa en tu .env. ¿BrowserStack o local?". If the user already said where, there is a single plan: ask with its `Resumen:` line ("…en BrowserStack. ¿Lo lanzo?"). Show the command only if they ask.
4. **Their answer is the yes**: `{{QACH}} run --plan <id>` of the chosen target. If the answer also changes something (another version, tags, scenario, environment), repeat the dry-run with that and `--target`, and launch that plan without asking again. One yes covers one plan. If the plan expired or the repo changed, repeat the dry-run and ask again.
5. Tell them it runs in the background and that a notification will arrive. **End the turn**: no waiting and no checking.

## Several runs
If they ask for another one while the first is running, follow the same protocol: it joins the same batch and the same report. BrowserStack runs up to 2 in parallel and the rest wait in the queue. Never cancel or overwrite other runs to make room.

## Status and results
- "How is it going?": a single `{{QACH}} status`, and answer with what it says.
- When it ends: `{{QACH}} report`, and relay it whole, not only the counts: per run the result, version, device, duration and build link; the retry line (a whole-file retry or what passed only on retry, and why it failed before); each failure with its step and cause; the Allure path. Leave out the test users' line unless asked.
- What happened to an app version across batches: `{{QACH}} report --app <version>` (failures grouped by cause or verdict, how many times each scenario failed, and what passed only on retry).

## After the run: one question per step
Never chain these steps on your own: each one waits for the user's yes.
1. **Failures, or something passed only on retry**: "¿Las analizo?". With the yes, delegate to qach-runner with the run ids. It returns, per failure, the cause, the evidence, the session link (if it has BrowserStack) and a suggested verdict.
2. **With the diagnosis in view**, per failure:
   - points to the app → "¿Armo el bug?";
   - environment, data or intermittent → offer to relaunch (new dry-run) and to record the verdict;
   - the test → offer the fix (the new-test flow or the implementer).

   The verdict is the user's: with their OK, `{{QACH}} verdict <run> "<scenario>" <app|test|env|data|flaky> "<short note>"`. It shows in the report and in the Jira text; env, data and flaky stop counting for the repeated-failure brake.
3. **Bug**: delegate to qach-jira with the run, the scenario, the session link and the diagnosis. Show the draft whole and ask "¿Lo creo en Jira?". After creating it, give the issue link and the folder with the screenshots to drag into it: the MCP can't attach files.
- If the batch has an associated issue, the Jira text is regenerated on its own; `{{QACH}} jira <KEY> --show` shows it.
- Runs made outside qach: `{{QACH}} import --results <folder> --since <HH:MM> [--jira KEY]`.

## Anti-loop and budget
- Exit 4 with "FRENO": the same failure repeated 2 times. Don't relaunch: diagnose. `--force` only if the user asks for it in those words.
- Exit 4 because of the number of runs in the batch: warn and ask whether to start a new batch later.
- Exit 3 (pre-run ceremony: VPN, environment): show the reason and the help, and wait for the user to say they fixed it.
- Logs: only `{{QACH}} logs <id> --failed` or `--grep "<regex>"`, at most 80 lines.
- Screenshots: only with the user's permission, at most 3 per batch.
- Cancel: `{{QACH}} cancel <id>` or `{{QACH}} cancel --batch`, only if the user asks.
