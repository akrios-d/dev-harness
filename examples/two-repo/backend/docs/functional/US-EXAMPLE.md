# US-EXAMPLE: Read an example

- Jira: (link)
- Module: `example`
- Contract impact: new
- Contract version: 0.1.0

## Story
As a user, I want to fetch an example by id, so that I can see its details.

## Acceptance criteria
- AC-01: Fetching an existing id returns 200 with id and name.
- AC-02: Fetching an unknown id returns 404.

## Rules, states, errors
- 404 when the id does not exist.
