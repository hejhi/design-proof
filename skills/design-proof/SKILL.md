---
name: design-proof
description: Turn an idea into a design whose claims are proven in Lean 4. Use when asked to design something and prove it correct, verify a design, protocol, or state machine before building it, formalize and prove a design's claims or requirements, or for "design-proof", even when the user does not mention Lean.
argument-hint: "[idea | path to a design document]"
---

# Design Proof

Turn the user's idea, or an existing design document, into a design whose claims are proven in Lean 4. The user decides what the design must do: the claims. You decide how the design does it. A claim counts as proven only when `check` reports it.

Work in the directory that the user names, or in a new one named after the design. If the scope of the idea or the directory is unclear, ask before writing anything.

`<skill-dir>` is the absolute path of the directory that contains this file. The script needs Node.js, and Lean's `lake` on the path. If `lake` is missing, install `elan` with its official installer.

```sh
node <skill-dir>/scripts/check.mjs approve <design>   # only after the user approves the claims
node <skill-dir>/scripts/check.mjs check <design>     # reports each claim as proven, refuted, or open
```

## 1. Claims

1. Read [claims.md](references/claims.md). Write `DESIGN.md`. Begin with the problem, who has it, what must hold for the design to succeed, and what is out of scope. Then describe the parts, the state each part keeps, and the events that change it, including failures and time. Give each decision with the alternatives considered, and each known cost.
2. Write the claim documents in the [Semantic Claims](https://github.com/hejhi/semantic-claims/blob/v0.4.0/.agents/skills/semantic-claims/SKILL.md) format. claims.md has the rules that you need, and decides where the two differ.
3. Review the design before the user sees the claims. Spawn one fresh reviewer subagent, giving it the path of [reviewing.md](references/reviewing.md), `DESIGN.md`, and the claim documents, but not what you expect it to find. Follow the run of each finding through the claims yourself, then accept the finding, list it in `DESIGN.md` as a cost, or reject it. Answer an accepted finding with the first of these that works: remove a part, merge two, change a decision, reword a claim, add a claim. Record the change in `DESIGN.md` with the run that caused it. A finding is serious if it is a lasting harm or flawed claims. Then take the first that applies:
   - **No serious finding was accepted**: go to step 4.
   - **This was the third review**: go to step 4, and tell the user which changes no review has seen.
   - **The same claim or decision had accepted serious findings in two reviews**: do not patch it again. Look for a simpler rule that makes those fixes unnecessary, ask the user to choose between the two, and repeat this step with a fresh reviewer.
   - **Otherwise**: repeat this step with a fresh reviewer.
4. Present the claims to the user, with each decision that a claim depends on, and each choice that the reviews left to the user: a finding that a constraint of theirs causes, or a choice between two harms. Revise the claims until the user approves them, then run `approve`.

After that, change the claims only with the user's approval, and run `approve` again.

## 2. Model

In round 1, copy `<skill-dir>/assets/project/` into the directory, and write `Design.lean` with the line `import Design.Model`: `lake build` builds only what `Design.lean` imports. Then:

1. Spawn one fresh modeler subagent, giving it the path of [modeling.md](references/modeling.md), `DESIGN.md`, and the claim documents. It writes `Design/Model.lean`. In `DESIGN.md`, settle each ambiguity that it returns, and list each simplification under "Not modeled". Repeat this step if the model must change.
2. Import `Design.Claims` in `Design.lean`, and spawn one fresh formalizer subagent, giving it the path of [proving.md](references/proving.md), the claim documents, and `Design/Model.lean`. It writes `Design/Claims.lean`.
3. Copy `DesignProof.lean`, `Design/Model.lean`, and `Design/Claims.lean` to a temporary folder outside the directory, and remove every comment from the copy of `Claims.lean`, because its comments quote the claims. Spawn one fresh reader subagent, giving it the path of [reading.md](references/reading.md) and of that folder, but not of the directory, the claim documents, or `DESIGN.md`. Compare each reading with its approved claim. Return each difference in condition or response to the formalizer, and repeat from step 2 until none remain.
4. Run `lake build` in the directory.

In later rounds, first copy `Design.lean` and `Design/` to `rounds/<n>/`, where `n` is the previous round, so that its refutations remain with the model they refute. Then repeat a step only for what the previous round changed.

## 3. Prove

1. Save copies of `Design/Model.lean` and `Design/Claims.lean`.
2. Spawn one fresh prover subagent, in parallel, for each claim document section with claims that are not `proven`, or with an evidence file that no longer builds. Give each the path of [proving.md](references/proving.md), its claims with their formal names, `DESIGN.md`, its file `Design/Evidence/<Name>.lean`, and the directory.
3. When all have returned, restore `Design/Model.lean` and `Design/Claims.lean` from the copies if a prover changed them. Import each evidence file in `Design.lean`, and run `check`.

## 4. Judge

Read the counterexample of each `refuted` claim as a run of events and states in plain language, and classify it:

- **Design bug**: a change to the design makes the claim hold without breaking another claim. Change `DESIGN.md` and record the decision with the run that caused it.
- **Model bug**: the run cannot happen in `DESIGN.md`. Record the difference for the modeler.
- **Formalization bug**: the formal claim fails where the approved claim holds. Record the difference for the formalizer.
- **Conflict**: no change you can find satisfies every claim. Show the user the run, the claims involved, and the options. Revise the claims as the user rules, then run `approve`.

For each `open` claim, give the prover's attempts and suspected counterexample to the next round's prover. If the attempts show that an unlimited number of parts blocks the proof, tell the modeler which number to bound.

Stop when `check` exits with 0, or after round 3. Otherwise start the next round at section 2, or at section 3 if only proofs are missing.

## 5. Report

Give the output of `check`, each design decision made during the loop with the run that caused it, the user's rulings, and what the model leaves out. Say that the proofs hold for the model, not for an implementation.

For each claim still `open` or `refuted`, give the prover's best attempt. For each review, give the number of serious findings reported and accepted, and the costs it added to `DESIGN.md`.
