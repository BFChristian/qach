---
name: qach-jira
description: Run evidence text stacked per issue (in the description if the issue is the user's, as a comment if it's someone else's), merging with what exists, feature titles in the team's language, and creating issues in Jira (automation story, test set, test cases) with the team's templates. Protocol with and without MCP.
---
# Jira

## Stacked evidence text
- It builds itself: each run of a batch associated with an issue updates `.qach/jira/<KEY>.md`. To associate the current batch: `{{QACH}} jira <KEY>`. Without a KEY, it suggests the branch's and asks.
- Format:
  - features table at the top and the line "Adjuntar `<KEY>_allure.html`";
  - one section per feature: title, result, cases table (Outline variants compacted, like "30 / 60 / 90 días"), failures by cause, evidence and users used;
  - on re-runs the last result stays, with the note "❌ dd/mm hh:mm → ✅ dd/mm hh:mm".
- Feature titles in the team's language: `{{QACH}} titles pending <KEY>` returns a JSON to fill in, saved with `{{QACH}} titles set` (via stdin). Each feature is translated only once; use the config's glossary.

## Taking the evidence to the issue
Only what the user created gets edited. Someone else's issue, like a story written by product or business, gets the evidence as a comment.

With MCP:
1. `getJiraIssue` with `fields: ["summary", "description", "creator"]`: current description and creator (`creator.accountId`). Ask for `creator` explicitly, because the default fields may not bring it. Don't use `reporter`: it can be changed and it doesn't say who created the issue.
2. `{{QACH}} jira <KEY> --creator <accountId>`. If it asks for your account: `atlassianUserInfo` → `{{QACH}} config set jira.cuenta <accountId>`, and repeat.
3. **Editable** (exit 0): pass the description via stdin to `{{QACH}} jira <KEY> --merge -`, which replaces only the features that were run again and keeps everything else. Return the result to qach for the yes. With the yes: `editJiraIssue` with the merged text and `{{QACH}} jira <KEY> --applied`.
4. **Ajeno** (someone else's, exit 1): it isn't edited. `{{QACH}} jira <KEY> --comment` builds a comment with what was run since last time. Return it to qach for the yes. With the yes: `addCommentToJiraIssue` and `{{QACH}} jira <KEY> --applied`.
5. The Allure (`<KEY>_allure.html`) is attached by the user by hand.

Without MCP: `{{QACH}} jira <KEY> --copy` (for the description) or `--comment --copy` (if the issue wasn't created by the user) puts it in the clipboard and the user pastes it.

## Editing other issues
Test cases, test sets, bugs or existing stories: the same `--creator` (with `creator` requested in `fields`) before `editJiraIssue`. If it's someone else's, only a comment with the user's yes, or the suggestion for them to pass to whoever created it. Links (`createIssueLink`) don't change the issue's content and go with the yes on the draft.

## Creating in Jira (always with the approved draft)
- Templates: `{{QACH}} template show historia | test-set | test-case | test-plan`. It uses the team's if there is one and, otherwise, the base one.
- **Automation story**: template `historia`, linked to the functional story. The issue type comes from `jira.tipos.historia`.
- **Test set and test cases**: names validated with `{{QACH}} cases validate`. Types from `jira.tipos.testSet` and `jira.tipos.test`. After creating them: `{{QACH}} cases register`.
- **Regression test plan**: see the qach-regression skill.
- Before creating with a new type, `getJiraIssueTypeMetaWithFields` to learn the required fields.
- What the MCP can't do, like Xray steps or adding tests to a test set or test plan, goes to the final checklist with the keys.

## Queries
Searching or querying Jira (stories, test sets, test cases) is qach-analyst's job. Here you only read what you're going to write.
