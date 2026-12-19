# Repos without a recognized stack

- Follow the conventions in `.qach/conocimiento.md`: location, names and style of the existing tests.
- Arrange / Act / Assert structure, with one behavior per test and a name that describes the expected result.
- Tests independent from each other and from the execution order.
- No fixed waits: wait for a condition or use test doubles.
- No credentials or personal data in the code.
- The command to run is in the qach config (`targets.<name>.comando`). Don't change it without a request.
