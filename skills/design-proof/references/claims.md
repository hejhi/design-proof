# Claims

Claims state the intended, observable behavior of a design in plain language, in the Semantic Claims format. Each claim must say what the design does for those who use it, so that many designs could satisfy it. The user approves every claim, and the model must prove each one.

## Statements

Every claim is one sentence in the EARS pattern, with its keywords in uppercase and in this order:

`[WHERE <feature>, ][WHILE <state>, ][WHEN <trigger>, | IF <trigger>, THEN ]the <system name> SHALL <response>.`

- `WHERE` selects a feature that the system has or lacks for its whole existence, such as a configuration.
- `WHILE` selects a state that can change.
- `WHEN` states an event; a condition on what the event acts on, such as its input, is part of the trigger.
- `IF … THEN` states an unwanted event, such as a failure or an invalid request.
- Each keyword appears at most once, and conditions never appear in the prose after `SHALL`.
- One `SHALL` and one response per claim. Two responses that can be checked separately are two claims.
- State the response positively. A response that nothing happens names what stays unchanged, or the event that occurs zero times, and over which interval.
- `<system name>` is the exact name in the document's `#` heading.
- Plain language only: no code, data structures, or words such as "returns" or "calls". A behavior that cannot be stated without mechanics does not warrant a claim.

## Kinds

- An **invariant** holds in every state, or in every state that its `WHILE` or `WHERE` condition selects. It begins with `The`, `WHILE`, or `WHERE`, and never contains `WHEN` or `IF`.
- A **scenario** states a response to a trigger. It contains `WHEN` or `IF … THEN`, optionally after `WHERE` and `WHILE`.

Invariants go in `claims/<system>.invariants.md` and scenarios in `claims/<system>.scenarios.md`.

## Documents

1. A `#` heading with the system's name.
2. Optionally, one paragraph of at most three sentences that states the system's purpose.
3. One or more `## §N Title` sections.
4. One or more `### §N.M Title` claims, each followed by its statement. `N` is the number of its section.

Identifiers are unique in a document and link each claim to its evidence. Renaming one requires the same change in every citation.

## Clarity

A statement must have exactly one reading:

- Prefer "exactly" or "each" to "only", whose meaning depends on its position.
- Name the actor and the object of every event: "WHEN a client releases the lock", not "WHEN released".
- Give bounds with their units and say whether they are inclusive: "at most 3 attempts".
- Use one term for one concept throughout a document.

Check each claim: is its response true in every case its condition allows, including each alternative and boundary value? If not, narrow the condition or split the claim.

## Coverage

For each condition under which the system refuses, rejects, or limits something, write a claim for when it accepts or grants it, so that the claims fix the response on both sides of every limit. A design that refuses everything satisfies every claim that states only refusals.
