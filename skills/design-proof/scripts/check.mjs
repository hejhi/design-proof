// Usage: node <skill-dir>/scripts/check.mjs <approve|check> <design-dir>
//
// approve: records fingerprints of the claim documents in claims/, after the user approves them.
// check: builds the Lean project, audits every theorem cited by a `-- Claim:` or `-- Refutes:` line,
// and prints each claim as proven, refuted, or open. It exits with 0 only if every claim is proven.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ALLOWED_AXIOMS = new Set(['propext', 'Classical.choice', 'Quot.sound']);
const TEMPLATE = fileURLToPath(new URL('../assets/project/', import.meta.url));
const AUDIT_FILE = '.design-proof-audit.lean';
const CITATION = /^-- (Claim|Refutes): (\S+) (§\d+\.\d+)\s*$/;
const KINDS = {
  Claim: { pattern: /^DesignProof\.Evidence (\S+) (\S+)$/, expected: 'DesignProof.Evidence <claim> <design>' },
  Refutes: { pattern: /^¬DesignProof\.Claim\.Sat (\S+) (\S+)$/, expected: '¬DesignProof.Claim.Sat <claim> <design>' },
};

const [command, dir] = process.argv.slice(2);
if (!['approve', 'check'].includes(command) || !dir) fail([`usage: node ${process.argv[1]} <approve|check> <design-dir>`]);

const claimFiles = existsSync(path.join(dir, 'claims'))
  ? readdirSync(path.join(dir, 'claims')).filter((name) => /\.(scenarios|invariants)\.md$/.test(name)).sort().map((name) => `claims/${name}`)
  : [];
if (!claimFiles.length) fail([`${dir} has no claim documents in claims/`]);
const fingerprints = Object.fromEntries(claimFiles.map((file) => [file, sha256(path.join(dir, file))]));

if (command === 'approve') {
  writeFileSync(path.join(dir, 'approved.json'), `${JSON.stringify(fingerprints, null, 2)}\n`);
  console.log(`approved: ${claimFiles.join(', ')}`);
} else {
  check();
}

function check() {
  const problems = [...approvalProblems(), ...templateProblems()];
  const claims = claimFiles.flatMap((file) =>
    [...readFileSync(path.join(dir, file), 'utf8').matchAll(/^### (§\d+\.\d+) (.+)$/gm)].map(([, id, title]) => ({ file, id, title: title.trim() })),
  );

  const build = run('lake', ['build']);
  if (build.status !== 0) fail([...problems, `lake build failed:\n${tail(build.output)}`]);

  const citations = leanFiles(path.join(dir, 'Design')).flatMap(citationsIn);
  for (const { kind, name, at } of citations) if (!name) problems.push(`${at}: the line after a ${kind} citation must declare the theorem`);
  const names = [...new Set(citations.map(({ name }) => name).filter(Boolean))];
  writeFileSync(
    path.join(dir, AUDIT_FILE),
    [
      'import Design',
      'import Lean',
      'set_option pp.fieldNotation false',
      ...names.flatMap((name) => [`#check @${name}`, `#print axioms ${name}`]),
      // For each name in each theorem's type: the module that defines it, and its doc comment.
      ...names.map((name) => `#eval show Lean.CoreM Unit from do
  let env ← Lean.getEnv
  let some info := env.find? ${JSON.stringify(name)}.toName | return
  for name in info.type.getUsedConstants do
    let module := (env.getModuleIdxFor? name).bind fun i => env.header.moduleNames[i.toNat]?
    let doc := ((← Lean.findDocString? env name).getD "").replace "\\n" " "
    IO.println s!"defines {module.getD \`none} {name} {doc}"`),
    ].join('\n'),
  );
  const audit = run('lake', ['env', 'lean', AUDIT_FILE]);
  rmSync(path.join(dir, AUDIT_FILE));
  const { types, axioms, definitions, errors } = parseAudit(audit.output, names);
  problems.push(...errors);

  const designs = new Set();
  const formal = new Map();
  const status = new Map();
  for (const { kind, file, id, name, at } of citations.filter(({ name }) => name)) {
    const key = `${file} ${id}`;
    const issues = [];
    if (!claims.some((claim) => claim.file === file && claim.id === id)) issues.push(`cites ${key}, which does not exist`);
    for (const axiom of axioms.get(name) ?? []) if (!ALLOWED_AXIOMS.has(axiom)) issues.push(`depends on ${axiom}`);
    const match = types.has(name) && KINDS[kind].pattern.exec(types.get(name));
    if (types.has(name) && !match) issues.push(`has type ${types.get(name)}, not ${KINDS[kind].expected}`);
    if (match) {
      const [, claim, design] = match;
      const formalClaim = definitions.get(claim);
      if (formalClaim?.module !== 'Design.Claims') issues.push(`cites ${claim}, which is not defined in Design/Claims.lean`);
      else if (!formalClaim.doc.startsWith(`${key} `)) issues.push(`cites ${claim}, whose doc comment does not begin with ${key}`);
      if (definitions.get(design)?.module !== 'Design.Model') issues.push(`is about ${design}, which is not defined in Design/Model.lean`);
      designs.add(design);
      formal.set(key, new Set([...(formal.get(key) ?? []), claim]));
      if (!issues.length) status.set(key, [...(status.get(key) ?? []), { kind, name, claim }]);
    }
    problems.push(...issues.map((issue) => `${at}: ${name} ${issue}`));
  }
  if (designs.size > 1) problems.push(`the cited theorems are about more than one design: ${[...designs].join(', ')}`);
  for (const [key, claimsOf] of formal) {
    if (claimsOf.size > 1) problems.push(`${key} is cited with more than one formal claim: ${[...claimsOf].join(', ')}`);
  }

  for (const { file, id, title } of claims) {
    const results = status.get(`${file} ${id}`) ?? [];
    const refuted = results.find(({ kind }) => kind === 'Refutes');
    const proven = results.find(({ kind }) => kind === 'Claim');
    const result = refuted ?? proven;
    const label = refuted ? 'refuted' : proven ? 'proven ' : 'open   ';
    console.log(`${label} ${file} ${id} ${title}${result ? ` — ${result.claim} by ${result.name}` : ''}`);
  }
  if (designs.size === 1) console.log(`design: ${[...designs][0]}`);
  if (problems.length) fail(problems);
  const isProven = ({ file, id }) => status.get(`${file} ${id}`)?.every(({ kind }) => kind === 'Claim');
  process.exit(claims.every(isProven) ? 0 : 1);
}

function approvalProblems() {
  const file = path.join(dir, 'approved.json');
  if (!existsSync(file)) return ['the claims are not approved: run approve after the user approves them'];
  const approved = JSON.parse(readFileSync(file, 'utf8'));
  const files = new Set([...Object.keys(approved), ...claimFiles]);
  return [...files]
    .filter((name) => approved[name] !== fingerprints[name])
    .map((name) => `${name} ${!fingerprints[name] ? 'was removed' : !approved[name] ? 'was added' : 'changed'} since the user approved the claims`);
}

// The shared definitions decide what counts as evidence, so a copy that differs from the skill's is rejected.
function templateProblems() {
  return readdirSync(TEMPLATE)
    .filter((name) => !existsSync(path.join(dir, name)) || sha256(path.join(dir, name)) !== sha256(path.join(TEMPLATE, name)))
    .map((name) => `${name} differs from the copy in the skill's assets/project`);
}

// Each `-- Claim:` or `-- Refutes:` line cites the theorem declared on the next line.
function citationsIn(file) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const scopes = [];
  const found = [];
  lines.forEach((line, index) => {
    const opened = /^(namespace|(?:noncomputable )?section|mutual)\b\s*(\S*)/.exec(line);
    if (opened) scopes.push(opened[1] === 'namespace' ? opened[2] : '');
    else if (/^end\b/.test(line)) scopes.pop();
    const citation = CITATION.exec(line);
    if (!citation) return;
    const at = `${path.relative(dir, file)}:${index + 1}`;
    const theorem = /^theorem\s+([^\s:({[]+)/.exec(lines[index + 1] ?? '');
    if (!theorem) {
      found.push({ kind: citation[1], file: citation[2], id: citation[3], name: null, at });
      return;
    }
    const name = theorem[1].startsWith('_root_.') ? theorem[1].slice(7) : [...scopes.filter(Boolean), theorem[1]].join('.');
    found.push({ kind: citation[1], file: citation[2], id: citation[3], name, at });
  });
  return found;
}

// `#check` prints `<name> : <type>` and `#print axioms` prints the axioms of a theorem; Lean continues a long
// message on indented lines.
function parseAudit(output, names) {
  const types = new Map();
  const axioms = new Map();
  const definitions = new Map();
  const errors = [];
  for (const line of output.replace(/\n\s+/g, ' ').split('\n')) {
    const name = names.find((candidate) => line.startsWith(`${candidate} : `));
    if (name) types.set(name, line.slice(name.length + 3));
    const printed = /^'([^']+)' (?:depends on axioms: \[([^\]]*)\]|does not depend on any axioms)/.exec(line);
    if (printed) axioms.set(printed[1], printed[2] ? printed[2].split(',').map((axiom) => axiom.trim()) : []);
    const defined = /^defines (\S+) (\S+) (.*)$/.exec(line);
    if (defined) definitions.set(defined[2], { module: defined[1], doc: defined[3].trim() });
    if (/^\S+:\d+:\d+: error/.test(line)) errors.push(line.replace(`${AUDIT_FILE}:`, 'audit:'));
  }
  for (const name of names) if (!axioms.has(name) && !errors.length) errors.push(`${name}: no axiom report`);
  return { types, axioms, definitions, errors };
}

function leanFiles(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).sort().flatMap((name) => {
    const file = path.join(folder, name);
    if (statSync(file).isDirectory()) return leanFiles(file);
    return name.endsWith('.lean') ? [file] : [];
  });
}

function run(program, args) {
  const result = spawnSync(program, args, { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (result.error) fail([`${program} could not run: ${result.error.message}; install Lean through elan and put it on PATH`]);
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function tail(output) {
  return output.trimEnd().split('\n').filter((line) => !/^(✔|trace:)/.test(line)).slice(-40).join('\n');
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function fail(problems) {
  console.error(problems.map((problem) => `error: ${problem}`).join('\n'));
  process.exit(1);
}
