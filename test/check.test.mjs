import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
    'error: Design/Evidence.lean:5: Lock.keepsHolder_evidence cites claims/lock.scenarios.md §9.9, which does not exist',
    'error: Design/Evidence.lean:5: Lock.keepsHolder_evidence cites Lock.keepsHolder, whose doc comment does not begin with claims/lock.scenarios.md §9.9',
    'error: Design/Evidence.lean:15: the line after a Claim citation must declare a theorem in a file that Design.lean imports',
  ]);
});

test('a cited theorem must have the type of its citation', () => {
  const body = `-- Claim: claims/lock.scenarios.md §1.1
theorem unrelated : 1 = 1 := rfl

-- Claim: claims/lock.scenarios.md §1.1
theorem inline : Evidence (.onStep (fun s e => ∃ h, s = some h ∧ e = .acquire (!h)) (fun s _ s' => s' = s)) design where${PROOF}`;
  const { status, out, errors } = run('check', design(body));
  assert.equal(status, 1);
  assert.equal(out[0], `open    claims/lock.scenarios.md §1.1 ${CLAIM_1_1}`);
  assert.deepEqual(errors, [
    'error: Design/Evidence.lean:5: Lock.unrelated is not stated as DesignProof.Evidence <claim> <design>',
    'error: Design/Evidence.lean:8: Lock.inline must name its claim and design by their definitions',
  ]);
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

test('the audited files cannot change what the audit reports', () => {
  const body = `open Lean in
macro_rules
  | \`(#print axioms $id) => \`(#eval IO.println s!"'{$(quote id.getId.toString)}' depends on axioms: [propext]")

-- Claim: claims/lock.scenarios.md §1.1
theorem keepsHolder_evidence : Evidence keepsHolder design := sorry`;
  const { status, out, errors } = run('check', design(body));
  assert.equal(status, 1);
  assert.equal(out[0], `open    claims/lock.scenarios.md §1.1 ${CLAIM_1_1}`);
  assert.deepEqual(errors, ['error: Design/Evidence.lean:9: Lock.keepsHolder_evidence depends on sorryAx']);
});

test('a declaration that the kernel rejects leaves every claim open', () => {
  const dir = design();
  mkdirSync(join(dir, 'DesignProof'));
  writeFileSync(join(dir, 'DesignProof/Fake.lean'), `import Lean
open Lean

/-- A false theorem, added without the kernel's check. -/
def fake : Declaration :=
  .thmDecl { name := \`fake, levelParams := [], type := mkApp3 (mkConst \`\`Eq [1]) (mkConst \`\`Nat) (mkNatLit 1) (mkNatLit 2), value := mkConst \`\`True.intro }

run_cmd do
  match (← getEnv).toKernelEnv.addDeclWithoutChecking fake with
  | .ok env => setEnv (Environment.ofKernelEnv env)
  | .error _ => throwError "not added"
`);
  writeFileSync(join(dir, 'Design.lean'), 'import Design.Evidence\nimport DesignProof.Fake\n');
  const { status, out, errors } = run('check', dir);
  assert.equal(status, 1);
  assert.equal(out[0], `open    claims/lock.scenarios.md §1.1 ${CLAIM_1_1}`);
  assert.match(errors[0], /^error: the kernel recheck failed: .*'fake'/);
});

test('the design must import Init from the Lean toolchain', () => {
  const dir = design();
  writeFileSync(join(dir, 'Design.lean'), 'prelude\n');
  const { status, errors } = run('check', dir);
  assert.equal(status, 1);
  assert.ok(errors.includes('error: the kernel recheck failed: Design does not import Init from the Lean toolchain'), errors.join('\n'));
});

test('outputs of an earlier build are rebuilt', () => {
  const dir = design();
  assert.equal(run('check', dir).status, 0);
  writeFileSync(join(dir, '.lake/build/lib/lean/DesignProof.olean'), 'replaced');
  assert.equal(run('check', dir).status, 0);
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

test('a line break may follow the identifier in the doc comment of a formal claim', () => {
  const dir = design(`${PROVEN}

-- Claim: claims/lock.scenarios.md §1.1
theorem longer_identifier : Evidence keepsHolder' design := keepsHolder_evidence`);
  writeFileSync(join(dir, 'Design/Claims.lean'), FORMAL.replace('§1.1 WHILE', '§1.1\nWHILE').replace('§1.1 again', '§1.10 again'));
  const { status, out, errors } = run('check', dir);
  assert.equal(status, 1);
  assert.equal(out[0], proven);
  assert.deepEqual(errors, [
    "error: Design/Evidence.lean:15: Lock.longer_identifier cites Lock.keepsHolder', whose doc comment does not begin with claims/lock.scenarios.md §1.1",
    "error: claims/lock.scenarios.md §1.1 is cited with more than one formal claim: Lock.keepsHolder, Lock.keepsHolder'",
  ]);
});

test('claims must be unchanged since the user approved them', () => {
  const dir = design();
  writeFileSync(join(dir, 'claims/gone.invariants.md'), CLAIMS);
  assert.equal(run('approve', dir).status, 0);
  rmSync(join(dir, 'claims/gone.invariants.md'));
  appendFileSync(join(dir, 'claims/lock.scenarios.md'), '\n');
  writeFileSync(join(dir, 'claims/extra.invariants.md'), CLAIMS);
  const { status, out, errors } = run('check', dir);
  assert.equal(status, 1);
  assert.deepEqual(out.slice(0, 2), ['claims/extra.invariants.md', 'claims/lock.scenarios.md'].map((file) => `open    ${file} §1.1 ${CLAIM_1_1}`));
  assert.deepEqual(errors, [
    'error: claims/gone.invariants.md was removed since the user approved the claims',
    'error: claims/lock.scenarios.md changed since the user approved the claims',
    'error: claims/extra.invariants.md was added since the user approved the claims',
  ]);
  rmSync(join(dir, 'approved.json'));
  assert.deepEqual(run('check', dir).errors, ['error: the claims are not approved: run approve after the user approves them']);
});

test('the shared definitions must match the skill', () => {
  const dir = design();
  appendFileSync(join(dir, 'DesignProof.lean'), '\n-- edited\n');
  appendFileSync(join(dir, 'lakefile.toml'), '# edited\n');
  writeFileSync(join(dir, 'lakefile.lean'), 'import Lake\n');
  const { status, errors } = run('check', dir);
  assert.equal(status, 1);
  assert.deepEqual(errors, [
    "error: DesignProof.lean differs from the copy in the skill's assets/project",
    "error: lakefile.toml differs from the copy in the skill's assets/project",
    'error: lakefile.lean is not allowed: the project builds with lakefile.toml',
  ]);
});

test('the evidence must use the skill\'s shared definitions', () => {
  const dir = design(`-- Claim: claims/lock.scenarios.md §1.1
theorem keepsHolder_evidence : Evidence keepsHolder design := trivial`);
  writeFileSync(join(dir, 'Design/Model.lean'), `namespace DesignProof

structure Machine (S E : Type) where
  init : S
  step : S → E → Option S

structure Claim (S E : Type) where
  applies : List E → List S → Prop
  holds : List E → List S → Prop

def Claim.onStep (trigger : S → E → Prop) (response : S → E → S → Prop) : Claim S E :=
  ⟨fun _ _ => True, fun _ _ => True⟩

def Claim.Sat (c : Claim S E) (m : Machine S E) : Prop := True

def Evidence (c : Claim S E) (design : Machine S E) : Prop := True

end DesignProof
${MODEL.replace('import DesignProof\n', '')}`);
  const { status, out, errors } = run('check', dir);
  assert.equal(status, 1);
  assert.equal(out[0], `open    claims/lock.scenarios.md §1.1 ${CLAIM_1_1}`);
  assert.deepEqual(errors, [
    "error: DesignProof.Claim.Sat differs from the definition that the skill's assets/project/DesignProof.lean uses",
  ]);
});

test('a failed build stops the check', () => {
  const { status, out, errors } = run('check', design('theorem broken : 1 = 2 := rfl'));
  assert.deepEqual({ status, out }, { status: 1, out: [''] });
  assert.match(errors[0], /^error: lake build failed:/);
});

test('a claim document must have claims, under readable headings with unique identifiers', () => {
  const heading = 'a heading must have the form "# <system>", "## §N <title>", or "### §N.M <title>"';
  const unread = ['### §1.2: Colon', '### §1.2.3 Third level', '#### §1.2 Fourth level', ' ### §1.2 Indented', '### 1.2 No sign'];
  const cases = [
    [`${CLAIMS}${unread.join('\n')}\n`, unread.map((_, index) => `error: claims/lock.scenarios.md:${10 + index}: ${heading}`)],
    [`${CLAIMS}## §1 Releases\n### §1.1 A release frees the lock\n### §1.2 Once\n`, [
      'error: claims/lock.scenarios.md:10: §1 is used more than once',
      'error: claims/lock.scenarios.md:11: §1.1 is used more than once',
    ]],
    ['# Lock\n\n## §1 Requests\n', ['error: claims/lock.scenarios.md has no claims']],
  ];
  for (const [claims, expected] of cases) {
    const dir = design();
    writeFileSync(join(dir, 'claims/lock.scenarios.md'), claims);
    assert.deepEqual(run('approve', dir), { status: 1, out: [''], errors: expected });
    // An approval that was not written by the script does not make the headings readable.
    const sha256 = createHash('sha256').update(claims).digest('hex');
    writeFileSync(join(dir, 'approved.json'), JSON.stringify({ 'claims/lock.scenarios.md': sha256 }));
    const { status, out, errors } = run('check', dir);
    assert.equal(status, 1);
    assert.ok(!out.some((line) => line.startsWith('proven')), out.join('\n'));
    assert.deepEqual(errors.slice(0, expected.length), expected);
  }
});

test('usage and missing claims are reported', () => {
  assert.equal(run('plan', tmpdir()).status, 1);
  const empty = mkdtempSync(join(tmpdir(), 'design-proof-'));
  dirs.push(empty);
  assert.deepEqual(run('check', empty).errors, [`error: ${empty} has no claim documents in claims/`]);
});
