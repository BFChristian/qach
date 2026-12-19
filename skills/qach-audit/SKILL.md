---
name: qach-audit
description: Audit of the test repo against the conventions, complete or since a date or commit (migrations, unreviewed PRs). First a deterministic scan, then a sampled review and a report by severity.
---
# Audit

## When and what scope
After a migration, a streak of unreviewed PRs, or at the user's request.
- The whole repo: `{{QACH}} audit`.
- Since the last audit: `--since last`.
- Since a commit or branch: `--since <ref>`.
- Since a date: `--since 2026-11-01`.

## Steps
1. `{{QACH}} audit [--since …]`: deterministic findings per rule, with `path:line`, and a report in `.qach/auditorias/`.
2. Judgment-based sampling (at most 8 files): the features and steps with the most findings and 2 or 3 random ones from the scope. Look for what the rules can't see:
   - scenarios that don't test what their name says, or a Then without a real assertion;
   - steps with UI details or technical data;
   - logic duplicated between steps or page objects;
   - hardcoded or shared test data that creates dependencies;
   - scenarios that depend on the order.
3. Add your section to the report:
   ```
   {{QACH}} audit --criteria <<'EOF'
   …
   EOF
   ```
4. Return the prioritized summary.

## Severity
- **High**: breaks or invalidates results (`.only`, credentials, ambiguous or undefined steps, broken conf paths, empty assertions).
- **Medium**: debt that causes flakiness or maintenance (fixed waits, duplicates, unused page objects, repeated names).
- **Low**: style and consistency (missing tags, unclear names).

## Output format
| Sev | Rule | path:line | What happens | Suggestion |
|---|---|---|---|---|

At most 25 rows; the rest stays in the report. You don't change anything: the fix is a separate request.
