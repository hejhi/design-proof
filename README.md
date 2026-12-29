# design-proof

An agent skill that turns an idea into a design with claims that are proven in Lean 4.

## Install

```sh
npx skills add hejhi/design-proof
```

Or copy `skills/design-proof/` into your agent's skills folder. To update, run `npx skills update`, or replace the folder that you copied.

You need Node.js and an agent that can run subagents. The agent installs Lean 4 if it is missing.

## Use

```text
/design-proof <idea, or path to a design document>
```

The agent asks you to approve the claims before it proves them. Read them closely: the proofs show that the design meets its claims, not that they are the right ones.

The proofs do not cover your implementation. Use the claims to write its tests.

design-proof writes its claims in the [Semantic Claims](https://github.com/hejhi/semantic-claims) format. It works without the Semantic Claims skill, but I recommend installing it: your agent can then write tests from the approved claims, and keep both up to date as the code changes.

```sh
npx skills add hejhi/semantic-claims#v0.4.0
```

To check the result yourself:

```sh
node <skill-folder>/scripts/check.mjs check <design-folder>
```

This runs the design's Lean code with the same access as a shell, so only check designs that you trust.

## Tests

```sh
node --test test/
```

## License

[MIT](LICENSE)
