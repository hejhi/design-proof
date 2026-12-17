---
name: design-proof
description: Turn an idea into a design whose claims are proven in Lean 4. The orchestrating agent drafts the design and its Semantic Claims, gets the user's approval of the claims, then has fresh subagents model the design as a state machine and prove each claim, with evidence that the claim applies to a run of the design and fails for a changed design. Lean-checked counterexamples become design fixes or decisions for the user. Use when asked to design something and prove it correct, verify a design, protocol, or state machine before building it, formalize and prove a design's claims or requirements, or for "design-proof", even when the user does not mention Lean.
argument-hint: "[idea | path to a design document]"
---

# Design Proof

Orchestrate a loop of up to three rounds that turns the user's idea into a design, claims the user approves, and a Lean 4 model of the design in which every claim is proven. The user decides what the design must do: the claims. You decide how the design does it, and own the model and the formal statements of the claims. Subagents write the model and the proofs, and Lean checks them, so a claim counts as proven only when `check` reports it.

- **Idea**: the user's description of what to build, or an existing design document to verify.
- **Directory**: the folder the user names, or a new folder named after the design in the current directory.
- **Instructions**: any other instructions from the user apply in every round.

If the scope of the idea or the directory is unclear, confirm them with the user before writing anything.

## Files

```text
<design>/
├── DESIGN.md          the design: its parts, state, events, and decisions, and what the model leaves out
├── claims/            Semantic Claims documents: <system>.scenarios.md and <system>.invariants.md
├── approved.json      fingerprints of the claim documents, written by approve
├── DesignProof.lean   shared definitions, with lakefile.toml and lean-toolchain: copied from the skill, never edited
├── Design.lean        imports every file in Design/
├── Design/
│   ├── Model.lean     the design as a DesignProof.Machine named `design`
│   ├── Claims.lean    one DesignProof.Claim for each approved claim
│   └── Evidence/      one file per prover: the evidence and refutations it proved
└── rounds/<n>/        Design.lean and Design/ as round n left them, before a later round changed them
```

`<skill-dir>` is the absolute path of the directory that contains this file. Run its script with Node.js:

- `node <skill-dir>/scripts/check.mjs approve <design>` records the claim documents as approved. Run it only after the user approves them.
- `node <skill-dir>/scripts/check.mjs check <design>` builds the project from a clean state, audits every cited theorem with `scripts/audit.lean`, rechecks in Lean's kernel every declaration that is not from Lean's own library, compares the definitions the build used with the skill's `DesignProof.lean`, and prints each claim as `proven`, `refuted`, or `open`. The audit reads the compiled project as data, so commands in the audited files cannot change how it reads them; it does not guard against code that the build runs, such as `#eval` or `run_cmd`, which provers must not write. It rejects a `lakefile.lean`, claim documents that changed since approval, shared files that differ from the skill's copy, theorems that rely on `sorry` or on any axiom except `propext`, `Classical.choice`, and `Quot.sound`, formal claims not defined in `Design/Claims.lean` with the cited claim's identifier, designs not defined in `Design/Model.lean`, and evidence about more than one design or with more than one formal statement of a claim.

The script needs Lean's `lake` on the path. If it is missing, install `elan`, Lean's version manager, with its official installer for the platform; the first build then downloads the Lean version that `lean-toolchain` names.

## 1. Claims

1. Read [claims.md](references/claims.md). Write `DESIGN.md`: the parts of the design, the state each part keeps, the events that change it (requests, failures, and time), and each decision with the alternatives considered.
2. Write the claim documents: what the design must do for those who use it, never how. For each limit or refusal, also claim when the design accepts, as claims.md describes.
3. Present the claims to the user, with each decision in `DESIGN.md` that a claim depends on. Revise them until the user approves them, then run `approve`.

The claims change only with the user's approval, followed by `approve`. `check` fails until then.

## 2. Model

In round 1, copy `<skill-dir>/assets/project/` into the directory. Then:

1. Spawn one fresh modeler subagent, giving it the path of [modeling.md](references/modeling.md), `DESIGN.md`, and the claim documents. It writes `Design/Model.lean` and returns how the model maps to `DESIGN.md` and each ambiguity it found. Settle each ambiguity in `DESIGN.md` and repeat this step if the model must change.
2. Spawn one fresh formalizer subagent, giving it the path of [proving.md](references/proving.md), the claim documents, and `Design/Model.lean`. It writes `Design/Claims.lean`.
3. Spawn one fresh reader subagent, giving it the path of [reading.md](references/reading.md), `Design/Model.lean`, and `Design/Claims.lean`, but neither the claim documents nor `DESIGN.md`. Compare each reading with its approved claim. Return each difference in condition or response to the formalizer, and repeat from step 2 until none remain.
4. Run `lake build` in the directory.

In later rounds, first copy `Design.lean` and `Design/` to `rounds/<n>/`, where `n` is the previous round, so that its refutations remain with the model they refute. Then repeat a step only for what the previous round changed.

## 3. Prove

1. Save copies of `Design/Model.lean` and `Design/Claims.lean`.
2. Spawn one fresh prover subagent, in parallel, for each claim document section with claims that are not `proven`, or with an evidence file that no longer builds. Give each the path of [proving.md](references/proving.md), its claims with their formal names, `DESIGN.md`, its file `Design/Evidence/<Name>.lean`, and the directory.
3. When all have returned, restore `Design/Model.lean` and `Design/Claims.lean` from the copies if a prover changed them. Import each evidence file in `Design.lean`, and run `check`.

## 4. Judge

Proven claims need nothing more, because `check` rechecks every proof after each change. For each `refuted` claim, read the counterexample as a run of events and states in plain language, and classify it:

- **Design bug**: a change to the design makes the claim hold without breaking another claim. Change `DESIGN.md` and record the decision with the run that caused it.
- **Model bug**: the run cannot happen in `DESIGN.md`. Record the difference for the modeler.
- **Formalization bug**: the formal claim fails where the approved claim holds. Record the difference for the formalizer.
- **Conflict**: no change you can find satisfies every claim. Ask the user, showing the run, the claims involved, and the options, such as which claim yields and how. Revise the claims as the user rules, then run `approve`.

For each `open` claim, give the prover's attempts and suspected counterexample to the next round's prover.

## 5. Repeat or stop

- **Stop** when `check` exits with 0: every claim is proven.
- **Pause** while a conflict waits for the user.
- **Repeat** from step 2 after a design change, a model or formalization bug, or a claim revision, or from step 3 for `open` claims. Stop after round 3.

## 6. Report

- The output of `check`.
- Each design decision made during the loop, with the run that caused it.
- The user's rulings.
- Each claim still `open` or `refuted`, with the prover's best attempt.
- What the model leaves out, from `DESIGN.md`. The proofs hold for the model, not for an implementation: the claim documents can drive the implementation's tests.
