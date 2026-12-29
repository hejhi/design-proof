// Usage: node <skill-dir>/scripts/check.mjs <approve|check> <design-dir>
//
// approve: records fingerprints of the claim documents, after the user approves them.
// check: prints each claim as proven, refuted, or open, and exits with 0 only if every claim is proven.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ALLOWED_AXIOMS = new Set(['propext', 'Classical.choice', 'Quot.sound']);
const TEMPLATE = fileURLToPath(new URL('../assets/project/', import.meta.url));
const AUDIT = fileURLToPath(new URL('./audit.lean', import.meta.url));
const HEADING = /^(?:#|## (?<section>§\d+)|### (?<claim>§\d+\.\d+)) +\S/;
const CITATION = /^-- (Claim|Refutes): (\S+) (§\d+\.\d+)\s*$/;
const STATEMENTS = { Claim: 'DesignProof.Evidence <claim> <design>', Refutes: '¬ DesignProof.Claim.Sat <claim> <design>' };

const [command, dir] = process.argv.slice(2);
if (!['approve', 'check'].includes(command) || !dir) fail([`usage: node ${process.argv[1]} <approve|check> <design-dir>`]);

const claimFiles = existsSync(path.join(dir, 'claims'))
  ? readdirSync(path.join(dir, 'claims')).filter((name) => /\.(scenarios|invariants)\.md$/.test(name)).sort().map((name) => `claims/${name}`)
  : [];
if (!claimFiles.length) fail([`${dir} has no claim documents in claims/`]);
const fingerprints = Object.fromEntries(claimFiles.map((file) => [file, sha256(path.join(dir, file))]));

if (command === 'approve') {
  const problems = claimProblems();
  if (problems.length) fail(problems);
  writeFileSync(path.join(dir, 'approved.json'), `${JSON.stringify(fingerprints, null, 2)}\n`);
  console.log(`approved: ${claimFiles.join(', ')}`);
} else {
  check();
}

function check() {
  const problems = [...claimProblems(), ...approvalProblems(), ...templateProblems()];
  const claims = claimFiles.flatMap((file) =>
    [...readFileSync(path.join(dir, file), 'utf8').matchAll(/^### (§\d+\.\d+) (.+)$/gm)].map(([, id, title]) => ({ file, id, title: title.trim() })),
  );

  // Lake would run a lakefile.lean in place of the skill's lakefile.toml.
  if (existsSync(path.join(dir, 'lakefile.lean'))) fail([...problems, 'lakefile.lean is not allowed: the project builds with lakefile.toml']);
  // The audit runs this toolchain's own lean: `lake env` would put the build's bin directory first on PATH.
  const prefix = run('lean', ['--print-prefix']);
  if (prefix.status !== 0) fail([...problems, `lean failed:\n${tail(prefix.output)}`]);
  const sysroot = prefix.stdout.trim();

  // Outputs of an earlier build are not trusted: a prover could have replaced them.
  rmSync(path.join(dir, '.lake'), { recursive: true, force: true });
  const build = run('lake', ['build']);
  if (build.status !== 0) fail([...problems, `lake build failed:\n${tail(build.output)}`]);

  const citations = leanFiles(path.join(dir, 'Design')).flatMap(citationsIn);
  const audit = run(path.join(sysroot, 'bin', 'lean'), ['--run', AUDIT, path.join(TEMPLATE, 'DesignProof.lean'), ...citations.map(({ target }) => target)],
    { ...process.env, LEAN_PATH: path.resolve(dir, '.lake/build/lib/lean'), LEAN_SYSROOT: sysroot });
  const results = audit.output.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
  if (audit.status !== 0 || results.length !== citations.length + 1) fail([...problems, `the audit failed:\n${tail(audit.output)}`]);
  const { template, kernel } = results.pop();
  if (template) problems.push(`${template} differs from the definition that the skill's assets/project/DesignProof.lean uses`);
  if (kernel !== 'ok') problems.push(`the kernel recheck failed: ${kernel}`);
  // Unreadable or unapproved claims, changed shared files, or a failed recheck leave every claim open.
  const trusted = !problems.length;

  const designs = new Set();
  const formal = new Map();
  const status = new Map();
  for (const [index, { kind, file, id, at }] of citations.entries()) {
    const result = results[index];
    if (!result.theorem) {
      problems.push(`${at}: the line after a ${kind} citation must declare a theorem in a file that Design.lean imports`);
      continue;
    }
    const key = `${file} ${id}`;
    const issues = [];
    if (!claims.some((claim) => claim.file === file && claim.id === id)) issues.push(`cites ${key}, which does not exist`);
    for (const axiom of result.axioms) if (!ALLOWED_AXIOMS.has(axiom)) issues.push(`depends on ${axiom}`);
    if (result.kind !== kind) issues.push(`is not stated as ${STATEMENTS[kind]}`);
    else if (!result.claim) issues.push('must name its claim and design by their definitions');
    else {
      const { claim, design } = result;
      if (claim.module !== 'Design.Claims') issues.push(`cites ${claim.name}, which is not defined in Design/Claims.lean`);
      else if (!(claim.doc ?? '').replace(/\s+/g, ' ').startsWith(`${key} `)) issues.push(`cites ${claim.name}, whose doc comment does not begin with ${key}`);
      if (design.module !== 'Design.Model') issues.push(`is about ${design.name}, which is not defined in Design/Model.lean`);
      designs.add(design.name);
      formal.set(key, new Set([...(formal.get(key) ?? []), claim.name]));
      if (!issues.length && trusted) status.set(key, [...(status.get(key) ?? []), { kind, name: result.theorem, claim: claim.name }]);
    }
    problems.push(...issues.map((issue) => `${at}: ${result.theorem} ${issue}`));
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

// A claim under a heading that this script cannot read would be missing from the report,
// and evidence for one of two claims that share an identifier would count for both.
function claimProblems() {
  return claimFiles.flatMap((file) => {
    const ids = new Set();
    let hasClaims = false;
    const problems = readFileSync(path.join(dir, file), 'utf8').split('\n').flatMap((line, index) => {
      if (!/^\s*#/.test(line)) return [];
      const heading = HEADING.exec(line);
      if (!heading) return [`${file}:${index + 1}: a heading must have the form "# <system>", "## §N <title>", or "### §N.M <title>"`];
      const { section, claim } = heading.groups;
      const id = section ?? claim;
      if (claim) hasClaims = true;
      if (ids.has(id)) return [`${file}:${index + 1}: ${id} is used more than once`];
      if (id) ids.add(id);
      return [];
    });
    return problems.length || hasClaims ? problems : [`${file} has no claims`];
  });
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

function templateProblems() {
  return readdirSync(TEMPLATE).sort()
    .filter((name) => !existsSync(path.join(dir, name)) || sha256(path.join(dir, name)) !== sha256(path.join(TEMPLATE, name)))
    .map((name) => `${name} differs from the copy in the skill's assets/project`);
}

// Each `-- Claim:` or `-- Refutes:` line cites the theorem whose name is on the next line.
function citationsIn(file) {
  const parts = path.relative(dir, file).split(path.sep);
  const module = parts.join('.').slice(0, -'.lean'.length);
  return readFileSync(file, 'utf8').split('\n').flatMap((line, index) => {
    const citation = CITATION.exec(line);
    if (!citation) return [];
    const [, kind, cited, id] = citation;
    return [{ kind, file: cited, id, at: `${parts.join('/')}:${index + 1}`, target: `${module}:${index + 2}` }];
  });
}

function leanFiles(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).sort().flatMap((name) => {
    const file = path.join(folder, name);
    if (statSync(file).isDirectory()) return leanFiles(file);
    return name.endsWith('.lean') ? [file] : [];
  });
}

function run(program, args, env = process.env) {
  const result = spawnSync(program, args, { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28, env });
  if (result.error) fail([`${program} could not run: ${result.error.message}; install Lean through elan and put it on PATH`]);
  return { status: result.status, stdout: result.stdout, output: `${result.stdout}${result.stderr}` };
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
