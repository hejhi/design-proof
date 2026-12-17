import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const skill = fileURLToPath(new URL('../skills/design-proof/', import.meta.url));
const script = join(skill, 'scripts/check.mjs');
const dirs = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const CLAIM_1_1 = 'A request for a held lock keeps its holder';
const CLAIMS = `# Lock

The lock gives one client at a time the use of a resource.

## §1 Requests

### §1.1 ${CLAIM_1_1}

WHILE the lock is held, WHEN another client requests it, the lock SHALL keep its holder.
`;

const MODEL = `import DesignProof
open DesignProof

namespace Lock
inductive Event | acquire (who : Bool) | release (who : Bool)
deriving DecidableEq

abbrev State := Option Bool

def design : Machine State Event where
  init := none
  step
    | none, .acquire w => some (some w)
    | some h, .acquire _ => some (some h)
    | some h, .release w => if h = w then some none else none
    | none, .release _ => none

/-- Mutant: a request for a held lock takes it from the holder. -/
def stealing : Machine State Event where
  init := none
  step
    | _, .acquire w => some (some w)
    | some h, .release w => if h = w then some none else none
    | none, .release _ => none

def design2 : Machine State Event := design
end Lock
`;

const FORMAL = `import Design.Model
open DesignProof

namespace Lock
/-- claims/lock.scenarios.md §1.1 WHILE the lock is held, WHEN another client requests it, the lock SHALL keep
its holder. -/
def keepsHolder : Claim State Event :=
  .onStep (fun s e => ∃ h, s = some h ∧ e = .acquire (!h)) (fun s _ s' => s' = s)

/-- claims/lock.scenarios.md §1.1 again. -/
def keepsHolder' : Claim State Event := keepsHolder
end Lock
`;

const PROOF = `
  proof := Claim.onStep_sat_iff.mpr fun s e s' _ hstep ⟨h, hs, he⟩ => by
    subst hs he; simpa [design] using hstep.symm
  witness := ⟨[.acquire true, .acquire false], _, rfl, _, _, _, rfl, true, rfl, rfl⟩
  mutant := ⟨stealing, fun hsat => by
    have := Claim.onStep_sat_iff.mp hsat (some true) (.acquire false) (some false)
      (.step (e := .acquire true) .init rfl) rfl ⟨true, rfl, rfl⟩
    simp at this⟩`;

const evidence = (body) => `import Design.Claims
open DesignProof

namespace Lock
${body}
end Lock
`;

const PROVEN = `-- Claim: claims/lock.scenarios.md §1.1
theorem keepsHolder_evidence : Evidence keepsHolder design where${PROOF}`;

// Builds a design directory from the skill's template, with the given evidence, and approves its claims.
function design(body = PROVEN, claims = CLAIMS) {
  const dir = mkdtempSync(join(tmpdir(), 'design-proof-'));
  dirs.push(dir);
  cpSync(join(skill, 'assets/project'), dir, { recursive: true });
  mkdirSync(join(dir, 'claims'));
  mkdirSync(join(dir, 'Design'));
  writeFileSync(join(dir, 'claims/lock.scenarios.md'), claims);
  writeFileSync(join(dir, 'Design.lean'), 'import Design.Evidence\n');
  writeFileSync(join(dir, 'Design/Model.lean'), MODEL);
  writeFileSync(join(dir, 'Design/Claims.lean'), FORMAL);
  writeFileSync(join(dir, 'Design/Evidence.lean'), evidence(body));
  assert.equal(run('approve', dir).status, 0);
  return dir;
}

function run(command, dir) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, command, dir], { encoding: 'utf8' });
  return { status, out: stdout.trim().split('\n'), errors: stderr.trim().split('\n') };
}

const proven = `proven  claims/lock.scenarios.md §1.1 ${CLAIM_1_1} — Lock.keepsHolder by Lock.keepsHolder_evidence`;

test('a claim is proven by cited evidence with standard axioms', () => {
  assert.deepEqual(run('check', design()), { status: 0, out: [proven, 'design: Lock.design'], errors: [''] });
});

test('theorems are found by their namespace and section, however long Lean prints them', () => {
  // A name this long makes Lean print its type and axioms on more than one line.
  const inner = 'ANamespaceLongEnoughThatLeanWrapsTheTypeAndTheAxiomsOfTheTheoremsInItOntoMoreThanOneLine';
  const nested = `section\nnamespace ${inner}\n${PROVEN.replace('theorem keepsHolder_evidence', 'theorem nested')}\nend ${inner}\nend\n`;
  const { status, out } = run('check', design(nested));
  assert.equal(status, 0);
  assert.equal(out[0], `proven  claims/lock.scenarios.md §1.1 ${CLAIM_1_1} — Lock.keepsHolder by Lock.${inner}.nested`);
});

test('a claim without evidence is open', () => {
  const claims = `${CLAIMS}\n### §1.2 A release frees the lock\n\nWHILE the lock is held, WHEN its holder releases it, the lock SHALL become free.\n`;
  const { status, out, errors } = run('check', design(PROVEN, claims));
  assert.deepEqual({ status, errors }, { status: 1, errors: [''] });
  assert.equal(out[1], 'open    claims/lock.scenarios.md §1.2 A release frees the lock');
});

test('a refutation of the design marks its claim refuted', () => {
  const body = `-- Refutes: claims/lock.scenarios.md §1.1
theorem stealing_breaks : ¬ Claim.Sat keepsHolder stealing := fun hsat => by
  have := Claim.onStep_sat_iff.mp hsat (some true) (.acquire false) (some false)
    (.step (e := .acquire true) .init rfl) rfl ⟨true, rfl, rfl⟩
  simp at this`;
  const { status, out } = run('check', design(body));
  assert.equal(status, 1);
  assert.deepEqual(out, [`refuted claims/lock.scenarios.md §1.1 ${CLAIM_1_1} — Lock.keepsHolder by Lock.stealing_breaks`, 'design: Lock.stealing']);
});

test('evidence that depends on sorry or another axiom leaves its claim open', () => {
  const { status, out, errors } = run('check', design(`-- Claim: claims/lock.scenarios.md §1.1
theorem keepsHolder_evidence : Evidence keepsHolder design := by sorry`));
  assert.equal(status, 1);
  assert.equal(out[0], `open    claims/lock.scenarios.md §1.1 ${CLAIM_1_1}`);
  assert.deepEqual(errors, ['error: Design/Evidence.lean:5: Lock.keepsHolder_evidence depends on sorryAx']);
});

test('a citation must name an existing claim and precede its theorem', () => {
  const body = `${PROVEN.replace('§1.1', '§9.9')}\n\n-- Claim: claims/lock.scenarios.md §1.1\n\ntheorem late : True := trivial`;
  const { status, errors } = run('check', design(body));
  assert.equal(status, 1);
  assert.deepEqual(errors, [
    'error: Design/Evidence.lean:15: the line after a Claim citation must declare the theorem',
    'error: Design/Evidence.lean:5: Lock.keepsHolder_evidence cites claims/lock.scenarios.md §9.9, which does not exist',
    'error: Design/Evidence.lean:5: Lock.keepsHolder_evidence cites Lock.keepsHolder, whose doc comment does not begin with claims/lock.scenarios.md §9.9',
  ]);
});

test('a cited theorem must have the type of its citation', () => {
  const body = `-- Claim: claims/lock.scenarios.md §1.1\ntheorem unrelated : 1 = 1 := rfl`;
  const { status, out, errors } = run('check', design(body));
  assert.equal(status, 1);
  assert.equal(out[0], `open    claims/lock.scenarios.md §1.1 ${CLAIM_1_1}`);
  assert.deepEqual(errors, ['error: Design/Evidence.lean:5: Lock.unrelated has type 1 = 1, not DesignProof.Evidence <claim> <design>']);
});

test('the evidence must be about one design, with one formal claim for each claim', () => {
  const body = `${PROVEN}

-- Claim: claims/lock.scenarios.md §1.1
theorem other_design : Evidence keepsHolder design2 := keepsHolder_evidence

-- Claim: claims/lock.scenarios.md §1.1
theorem other_claim : Evidence keepsHolder' design := keepsHolder_evidence`;
  const { status, errors } = run('check', design(body));
  assert.equal(status, 1);
  assert.deepEqual(errors, [
    'error: the cited theorems are about more than one design: Lock.design, Lock.design2',
    "error: claims/lock.scenarios.md §1.1 is cited with more than one formal claim: Lock.keepsHolder, Lock.keepsHolder'",
  ]);
});

test('a cited claim and design must be defined in the claims and the model', () => {
  const claims = `${CLAIMS}\n### §1.2 A release frees the lock\n\nWHILE the lock is held, WHEN its holder releases it, the lock SHALL become free.\n`;
  const body = `${PROVEN}

/-- claims/lock.scenarios.md §1.1, weakened. -/
def weak : Claim State Event := .always (fun _ => True) (fun _ => True)

/-- A copy of the design. -/
def copy : Machine State Event := design

-- Claim: claims/lock.scenarios.md §1.1
theorem weak_evidence : Evidence weak copy := sorry

-- Claim: claims/lock.scenarios.md §1.2
theorem wrong_claim : Evidence keepsHolder design := keepsHolder_evidence`;
  const { status, out, errors } = run('check', design(body, claims));
  assert.equal(status, 1);
  assert.deepEqual(out.slice(0, 2), [proven, 'open    claims/lock.scenarios.md §1.2 A release frees the lock']);
  assert.deepEqual(errors, [
    'error: Design/Evidence.lean:21: Lock.weak_evidence depends on sorryAx',
    'error: Design/Evidence.lean:21: Lock.weak_evidence cites Lock.weak, which is not defined in Design/Claims.lean',
    'error: Design/Evidence.lean:21: Lock.weak_evidence is about Lock.copy, which is not defined in Design/Model.lean',
    'error: Design/Evidence.lean:24: Lock.wrong_claim cites Lock.keepsHolder, whose doc comment does not begin with claims/lock.scenarios.md §1.2',
    'error: the cited theorems are about more than one design: Lock.design, Lock.copy',
    'error: claims/lock.scenarios.md §1.1 is cited with more than one formal claim: Lock.keepsHolder, Lock.weak',
  ]);
});

test('claims must be unchanged since the user approved them', () => {
  const dir = design();
  appendFileSync(join(dir, 'claims/lock.scenarios.md'), '\n');
  writeFileSync(join(dir, 'claims/extra.invariants.md'), '# Extra\n');
  const { status, errors } = run('check', dir);
  assert.equal(status, 1);
  assert.deepEqual(errors, [
    'error: claims/lock.scenarios.md changed since the user approved the claims',
    'error: claims/extra.invariants.md was added since the user approved the claims',
  ]);
  rmSync(join(dir, 'approved.json'));
  assert.deepEqual(run('check', dir).errors, ['error: the claims are not approved: run approve after the user approves them']);
});

test('the shared definitions must match the skill', () => {
  const dir = design();
  appendFileSync(join(dir, 'DesignProof.lean'), '\n-- edited\n');
  const { status, errors } = run('check', dir);
  assert.equal(status, 1);
  assert.deepEqual(errors, ["error: DesignProof.lean differs from the copy in the skill's assets/project"]);
});

test('a failed build stops the check', () => {
  const { status, out, errors } = run('check', design('theorem broken : 1 = 2 := rfl'));
  assert.deepEqual({ status, out }, { status: 1, out: [''] });
  assert.match(errors[0], /^error: lake build failed:/);
});

test('usage and missing claims are reported', () => {
  assert.equal(run('plan', tmpdir()).status, 1);
  const empty = mkdtempSync(join(tmpdir(), 'design-proof-'));
  dirs.push(empty);
  assert.deepEqual(run('check', empty).errors, [`error: ${empty} has no claim documents in claims/`]);
});
