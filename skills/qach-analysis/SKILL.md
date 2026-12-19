---
name: qach-analysis
description: Functional analysis of a Jira story with its Confluence documentation (what it's about, rules, flows, data, doubts) and whether it already has a test set and test cases. Use on "analyze ABC-123", "what is this story about?", or before suggesting cases or automating, in any language.
---
# Analysis of a story

## Before reading anything
`{{QACH}} analysis show <KEY>`. If there is already a saved analysis, start from it. Read Jira again only if the user says the story changed.

## Read (with MCP)
1. `getJiraIssue <KEY>`: summary, description, acceptance criteria and links (epic, related stories, test sets and tests). Comments: only the last 5, and only if the description isn't enough.
2. Confluence: `searchConfluenceUsingCql` with 2 or 3 business terms from the story. First under the pages of `{{QACH}} config get confluence.paginas` (`ancestor in (<ids>)`), then in the spaces of `confluence.espacios` and only after that in the whole site. Read at most 3 pages with `getConfluencePage`, and from each one only the relevant sections.
3. Without MCP: ask with `PREGUNTA:` for the user to paste the story and the documentation.

## Search Jira
First with the team's filter: `({{QACH}} config get jira.filtro) AND <what was asked>`. Widen to the whole site only if there aren't enough results, and say that you widened it. Without a configured filter, use `project = <jira.proyecto>`.

## Write the analysis (at most 80 lines)
Write it in the language you answer in, with these sections:
```
## <KEY> · <title>
### What it's about
(3 to 5 lines, no technical jargon: what changes, for whom and why)
### Business rules
### Flows
(main and alternatives)
### Data and preconditions
### Out of scope
### Doubts
(each one as a concrete question for the user or the team)
### Coverage in Jira
test set <KEY and name | none> · test cases <count and keys | none>
### Sources
<KEY> · <Confluence pages with their title>
```
Save it:
```
{{QACH}} analysis save <KEY> <<'EOF'
…
EOF
```

## After
- Suggest cases: follow the qach-test-cases skill. Don't create them: qach-jira does that with the user's yes.
- User changes: adjust the saved analysis (without reading Jira or Confluence again) and save it again.
