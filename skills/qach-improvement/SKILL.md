---
name: qach-improvement
description: Turns the recorded learnings (the repo's and general ones) into improvements - adjustments to the repo's config and knowledge, and a proposal of changes to the qach kit ready to apply. Use on "upgrade", "qach upgrade", "improvement document" or when qach status shows pending learnings.
---
# Continuous improvement

## How it learns
While working, qach records what the user corrects or teaches:
- about the project: `{{QACH}} decision "<…>"` (goes to `.qach/decisiones.md`);
- general, useful in any project: `{{QACH}} decision "<…>" --scope kit` (goes to `~/.config/qach/aprendizajes.md`, outside every repo). Record it already generalized: no product names, screens, keys, accounts or people.

## "upgrade": only the document
On "upgrade", "qach upgrade" or "generate the improvement document", do only steps 1, 3 and 4:
- don't ask or apply anything, neither in the repo nor in the kit;
- **don't open, read or edit the kit repo**: use the map below to pick the file. The changes are applied by the user later, in another conversation and with the model they choose.

If there are no learnings to write up, `{{QACH}} upgrade`.

## Prepare the improvements
1. `{{QACH}} improvements`: pending learnings and failures without a known cause.
2. **The repo's**: applied right away, with the user's OK (never on "upgrade").
   - New causes: `{{QACH}} config add causas '{"patron":"<regex>","causa":"<cause>"}'`.
   - Conventions, navigation routes, platform scope: `{{QACH}} knowledge show`, adjust and `{{QACH}} knowledge save`.
   - Feature aliases, glossary, regression core, case names, templates.
   - After that: `{{QACH}} improvements applied repo`.
3. **The kit's**: for each general learning, which kit file it goes to (see the map), the proposed change in text and why.
   - **Generalize**: no company, project, product or people names, real keys, accountIds, internal URLs or data. Neutral examples (`ABC-101`, "Customer signup"). The kit repo is public.
   - A repo correction goes in only if it's a technical rule useful in any project: record it first with `--scope kit`, already generalized.
4. Save the proposal. The command builds the final document (your proposal plus the general learnings) in `.qach/mejoras/` and supersedes the previous unapplied documents. Tell the user the path:
   ```
   {{QACH}} improvements save <<'EOF'
   …
   EOF
   ```

## What doesn't go in the kit proposal
- Functional errors or one-off failures of a run (they go to `causas` or to the repo's diagnosis).
- Navigation routes, screens, app texts and business data (they go to the repo's knowledge).
- Project scope (active platforms, unused folders), issue keys, accounts, boards and specific spaces (they go to the repo's config or knowledge).

## Kit map (to pick the file without opening the repo)
| Topic | File |
|---|---|
| Rules of the main agent and who it delegates to | `plantillas/copilot/qach.agent.md` |
| Rules of each subagent | `plantillas/copilot/qach-<name>.agent.md` |
| Procedures (execution, diagnosis, Jira, test cases, bugs, analysis, regression, conventions, improvement) | `skills/qach-<topic>/SKILL.md` |
| Conventions per stack | `skills/qach-conventions/referencias/<stack>.md` |
| Base Jira and PR templates | `skills/qach-jira/plantillas/`, `skills/qach-bugs/plantillas/`, `plantillas/pr/` |
| Per-run wrapper confs | `src/adaptadores/` |
| Plan, batch and run launch | `src/comandos/run.js`, `src/lote.js`, `src/supervisor/` |
| Repo detection and install questions | `src/detectar.js`, `src/comandos/install.js` |
| Default config | `src/config.js` |
| Profile install, answer language and Atlassian MCP | `src/comandos/setup.js`, `src/perfil.js` |
| Jira text and permissions | `src/jira/`, `src/comandos/jira.js` |
| Improvement document | `src/comandos/improvements.js` |
| Run report, failures per version and verdicts | `src/reporte.js`, `src/veredictos.js`, `src/comandos/verdict.js` |
| Bug draft and its evidence | `src/comandos/bug.js`, `skills/qach-bugs/plantillas/bug.md` |
| Screen XML against page objects | `src/pantalla.js`, `src/comandos/screen.js` |
| Read-only data queries (`.http` collections in the profile) | `src/consultas.js`, `src/comandos/query.js` |
| PR checks and draft | `src/comandos/pr.js`, `plantillas/pr/pr.md` |
| Coverage per step and per test set | `src/comandos/coverage.js` |
| Pending items (`todo`) and `status` | `src/comandos/todo.js`, `src/comandos/status.js` |
| Repo checks, including `.env` against `.env.example` | `src/comandos/doctor.js`, `src/entorno.js` |
| Changed-file validation, `protegidos` and `compartidos` | `src/comandos/validate.js`, `src/auditoria/reglas.js` |

The agents' and skills' instructions are written in English; the user-facing language is chosen at install time.

## Proposal format
Write it in the language you answer in:
```
# qach improvement proposal · <date>
<context in one line>

| # | Learning (generalized) | Kit file | Proposed change | Reason |
|---|---|---|---|---|

## Instructions
Apply these changes in the qach kit repo, run npm test and npm run limpio, and show me the diff before committing.
```

## How it's applied (the user does it)
1. Opens the kit repo in VS Code or Claude Code and pastes the latest document (`{{QACH}} improvements show`).
2. Reviews the diff and commits.
3. `{{QACH}} setup` so the installed agents pick up the changes.
4. `{{QACH}} improvements applied <id>`.
