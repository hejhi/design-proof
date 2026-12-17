# design-proof

An agent skill that turns an idea into a design with claims that are proven in Lean 4.

You decide what the design must do; the orchestrating agent works out how. It drafts the design and states its required behavior as plain-language claims in the Semantic Claims format, and then asks you to approve them. After approval, the claims change only with your consent.

Each round, fresh subagents work on the design:

- **Modeler**: writes the design as a state machine in Lean.
- **Formalizer**: writes each claim as a Lean statement about the machine's runs.
- **Reader**: translates each formal statement back into plain language without seeing the claims, so that the orchestrator can check that the formal statement says what the claim says.
- **Provers**: one per claim section, in parallel. Each proves its claims or refutes them with a concrete run.

A claim counts as proven only when its evidence has three parts:

- **Proof**: the design satisfies the claim on every run.
- **Witness**: a run of the design that the claim applies to, so the claim is not true merely because its condition can never occur.
- **Mutant**: a changed design that breaks the claim, so the claim does not hold for every design.

A script builds the Lean project from a clean state, rechecks in Lean's kernel every declaration that is not from Lean's own library, compares the definitions the build used with the skill's shared definitions, and audits the evidence by reading the compiled project as data, so commands in the files it audits cannot change how it reads them. It does not guard against code that the build runs, such as `#eval` or `run_cmd`, which has the same access as a shell: the provers' instructions forbid such commands. It rejects a `lakefile.lean`, proofs that use `sorry` or any axiom beyond Lean's standard three, claims that changed since you approved them, formal claims that are not the formalizer's, and edits to the shared definitions.

The orchestrator classifies each refutation as one of:

- **Design bug**: the orchestrator changes the design and records the decision with the run that led to it. The refuted model and its refutation are kept in `rounds/`.
- **Model bug**: the model allows a run that the design does not; the modeler fixes it.
- **Formalization bug**: the formal claim fails where the approved claim holds; the formalizer fixes it.
- **Conflict**: no design the orchestrator can find satisfies every claim. You decide which claim yields, and how.

Rounds stop when every claim is proven, and are capped at 3. The report lists the claims' status, the design decisions and your rulings, and what the model leaves out. Proofs hold for the model, not for an implementation, but the approved claims can drive the implementation's tests.

## Install

```sh
npx skills add hejhi/design-proof
```

## Usage

```text
/design-proof <idea>                  # design something new
/design-proof <path to design doc>    # prove an existing design
```

The design, its claims, and the Lean project are written to the directory you name, or to a new directory named after the design.

## Requirements

An agent that runs subagents in parallel, such as Claude Code or Codex, and Node.js. The agent installs Lean 4 through `elan` if it is missing, and the first build downloads the Lean version pinned in `lean-toolchain`.

## Tests

```sh
node --test test/
```

## License

[MIT](LICENSE)
