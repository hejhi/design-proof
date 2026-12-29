# Claims

State what the design does for those who use it, never how, so that many designs could satisfy the claim. Use plain language only: no code, data structures, or words such as "returns" or "calls". If a behavior cannot be stated that way, do not claim it.

## Documents

Put invariants in `claims/<system>.invariants.md` and scenarios in `claims/<system>.scenarios.md`, in this form:

```markdown
# Print Queue

## §1 Adding jobs

### §1.1 Accept a job while there is room

WHILE the queue holds fewer than 10 jobs, WHEN a client adds a job, the Print Queue SHALL place that job after every job in the queue.
```

Under the `#` heading, define each term that the claims rely on, so that the user's approval covers its meaning.

Use each identifier once in a document. If you change one, change every citation of it.

## Statements

Write each claim as one sentence in the EARS pattern, with its keywords in uppercase and in this order:

`[WHERE <feature>, ][WHILE <state>, ][WHEN <trigger>, | IF <trigger>, THEN ]the <system name> SHALL <response>.`

- `WHERE` selects a feature that the system has or lacks for its whole existence, and `WHILE` a state that can change.
- `WHEN` states an event, and `IF … THEN` an unwanted one, such as a failure or an invalid request. A condition on what the event acts on, such as its input, is part of the trigger.
- An invariant has no trigger: it holds in every state that its `WHERE` and `WHILE` select. A scenario has one.
- Use each keyword at most once, and put no condition after `SHALL`.
- Give one response. Two responses that can be checked separately are two claims.
- State the response positively. If nothing happens, name what stays unchanged, or the event that occurs zero times, and over which interval.
- `<system name>` is the exact name in the document's `#` heading.

## Check each claim

It must have exactly one reading. Name the actor and the object of every event. Give bounds with their units, and say whether they are inclusive. Write "exactly" or "each" instead of "only", whose meaning depends on its position. Use one term for one concept throughout a document.

Its response must be true in every case that its condition allows, including each boundary value. If not, narrow the condition or split the claim.

For each limit or refusal, also claim when the design accepts. Otherwise a design that refuses everything satisfies the claims.

If something must finish or happen eventually, claim a deadline, as in "the Print Queue SHALL print each job within 10 minutes of accepting it": the proofs cover runs that end, and no such run shows that something never happens. If the design can give no deadline, list the behavior in `DESIGN.md` as out of scope, and tell the user when you present the claims that the proofs will not cover it.
