---
name: qach-execution
description: Protocol for running tests from natural language with qach (resolve the feature, target, app version, dry-run, the user's yes, batch and status) with anti-loop and token rules. Use on "run…", "execute…" or "how is it going?", in any language.
---
# Running

## From the request to the run
1. **What**: `{{QACH}} find "<what the user said>"`. If it resolves, go on. If it returns up to 3 candidates, show them numbered and ask which one. If it finds nothing, ask for another hint; don't list the repo.
2. **Where**: ask "Local or BrowserStack?", unless the user already said it in this request.
3. **App version** (if the repo uses one): propose the default that `status` shows ("Shall I use 1.2.3?"). The version travels with the run and `.env` is not touched.
4. **Dry-run**: `{{QACH}} run "<feature>" --target <t> --app <version|default> --dry-run`, adding `--tags` or `:line` if needed. Show the user the exact command and the version as they come out, and ask "Shall I launch it?".
5. **Only with "yes"**: `{{QACH}} run --plan <id>`. One yes covers one plan. If the plan expired or the repo changed, repeat the dry-run and ask again.
6. Tell them it runs in the background and that a notification will arrive. **End the turn**: no waiting and no checking.

## Several runs
If they ask for another one while the first is running, follow the same protocol: it joins the same batch and the same report. BrowserStack runs up to 2 in parallel and the rest wait in the queue. Never cancel or overwrite other runs to make room.

## Status and results
- "How is it going?": a single `{{QACH}} status`, and answer with what it says.
- When it ends: `{{QACH}} report`. If there are failures, offer a diagnosis (qach-runner) or a bug (qach-jira).
- If the batch has an associated issue, the Jira text is regenerated on its own; `{{QACH}} jira <KEY> --show` shows it.
- Runs made outside qach: `{{QACH}} import --results <folder> --since <HH:MM> [--jira KEY]`.

## Anti-loop and budget
- Exit 4 with "FRENO": the same failure repeated 2 times. Don't relaunch: diagnose. `--force` only if the user asks for it in those words.
- Exit 4 because of the number of runs in the batch: warn and ask whether to start a new batch later.
- Exit 3 (pre-run ceremony: VPN, environment): show the reason and the help, and wait for the user to say they fixed it.
- Logs: only `{{QACH}} logs <id> --failed` or `--grep "<regex>"`, at most 80 lines.
- Screenshots: only with the user's permission, at most 3 per batch.
- Cancel: `{{QACH}} cancel <id>` or `{{QACH}} cancel --batch`, only if the user asks.
