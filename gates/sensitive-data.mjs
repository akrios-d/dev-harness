import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const privateFile = (file) => /(?:^|\/)private\/|(?:^|\/)application-private\.yaml$/.test(file);
const patterns = [
  ['internal host', /(?:https?:\/\/)?(?:[\w-]+\.)+(?:internal|corp|intranet|lan|local)(?=[:/\s"'`]|$)/i],
  ['private network address', /(?<![\w.])(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2})(?![\w.])/],
  ['private IPv6 address', /https?:\/\/\[(?:f[cd][\da-f]{2}:|fe[89ab][\da-f]:)/i],
  ['unqualified service host', /https?:\/\/(?!localhost(?=[:/]|$))[\w-]+(?=[:/](?!\/))/i],
  ['integration authentication path', /\/oauth(?:2)?\/[\w.~%/-]+/i],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['credential token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|sk_live_[A-Za-z0-9]{16,})\b/],
  ['URL credentials', /https?:\/\/[^/\s"'<>]+:[^/@\s"'<>]+@/i],
  ['URL secret query', /[?&](?:access[_-]?token|token|api[_-]?key|client[_-]?secret|password)=(?!\$|<|synthetic-|example-)[^&\s"'<>]+/i],
  ['literal bearer credential', /\bBearer\s+(?!synthetic-|example-|<|\$)[\w.+~/-]{20,}/i],
];
const secretKey = '(?:password|passwd|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret)';
const assignment = new RegExp(`\\b${secretKey}\\s*[:=]\\s*(["'])([^"'\\r\\n]+)\\1`, 'gi');
const plainSecret = new RegExp(`^\\s*${secretKey}\\s*[:=]\\s*([^#\\r\\n]+)`, 'i');
const placeholder = (value) => /^(?:\$\{[\w.-]+\}|<[^>]+>|synthetic-[\w-]+|example-[\w-]+|your-[\w-]+|changeme|xxx|\*+|null|~)$/i.test(value)
  || value === '' || value === "''" || value === '""';

function scan(text, denylist) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const categories = patterns.filter(([, pattern]) => pattern.test(line)).map(([label]) => label);
    const assignments = [...line.matchAll(assignment)].map((m) => m[2]);
    const plain = line.match(plainSecret)?.[1]?.trim().replace(/^['"]|['"]$/g, '');
    if (assignments.some((value) => !placeholder(value)) || (plain !== undefined && !placeholder(plain))) {
      categories.push('literal secret assignment');
    }
    if (denylist.some((term) => line.toLowerCase().includes(term))) categories.push('local denylist match');
    if (categories.length) findings.push({ line: index + 1, categories: [...new Set(categories)] });
  });
  return findings;
}

function git(root, args) {
  return spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

export function checkSensitiveData(root) {
  const findings = [];
  const notChecked = [];
  const listed = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.']);
  const prefix = git(root, ['rev-parse', '--show-prefix']);
  const cached = git(root, ['ls-files', '-z', '--cached', '--', '.']);
  if (listed.status !== 0 || prefix.status !== 0 || cached.status !== 0) {
    return { name: 'sensitive-data', ok: false, findings: ['Git file discovery failed; run in a Git worktree.'], notChecked };
  }
  const tracked = new Set(cached.stdout.split('\0').filter(Boolean));
  const denyFile = join(root, 'private/denylist.txt');
  const denyStat = lstatSync(denyFile, { throwIfNoEntry: false });
  let denylist = [];
  if (denyStat) {
    if (!denyStat.isFile() || denyStat.isSymbolicLink()) findings.push('private denylist must be a regular local file, not a symlink');
    else {
      const ignored = git(root, ['check-ignore', '-q', '--', 'private/denylist.txt']);
      if (ignored.status !== 0) findings.push('private/denylist.txt must be ignored and untracked');
      else denylist = readFileSync(denyFile, 'utf8').split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter((s) => s && !s.startsWith('#'));
    }
  }
  for (const candidate of ['private/.ignore-check', 'src/main/resources/application-private.yaml']) {
    const ignored = git(root, ['check-ignore', '-q', '--', candidate]);
    if (ignored.status !== 0) findings.push('Git ignores must protect private/ and application-private.yaml (rerun setup)');
  }
  const files = [...new Set(listed.stdout.split('\0').filter(Boolean))];
  for (const file of files) {
    const sensitiveName = scan(file, denylist).length > 0;
    const label = privateFile(file) || sensitiveName ? '[redacted file]' : file;
    if (privateFile(file)) {
      findings.push(`${label}: private integration material must not be tracked or eligible for staging`);
      continue;
    }
    if (sensitiveName) findings.push(`${label}: sensitive filename (value redacted)`);
    const path = join(root, file);
    const variants = [];
    if (tracked.has(file)) {
      const staged = git(root, ['show', `:${prefix.stdout.trim()}${file}`]);
      if (staged.status !== 0) findings.push(`${label}: unable to read Git index content`);
      else variants.push(['index', Buffer.from(staged.stdout)]);
    }
    if (existsSync(path)) {
      if (lstatSync(path).isSymbolicLink()) {
        findings.push(`${label}: symlink not scanned; keep private targets out of version control`);
        continue;
      }
      if (lstatSync(path).isFile()) variants.push(['worktree', readFileSync(path)]);
    }
    if (!variants.length) {
      findings.push(`${label}: unable to read index/worktree content`);
      continue;
    }
    for (const [source, buffer] of variants) {
      if (buffer.includes(0)) {
        notChecked.push(`${label} (${source}): binary content; manual sensitive-data review required`);
        continue;
      }
      for (const result of scan(buffer.toString('utf8'), denylist)) {
        findings.push(`${label}:${result.line} (${source}): ${result.categories.join(', ')} (value redacted)`);
      }
    }
  }
  return { name: 'sensitive-data', ok: findings.length === 0, findings: [...new Set(findings)], notChecked: [...new Set(notChecked)] };
}

export function checkSensitiveIntegrationsEvidence(record) {
  const entry = record?.sensitiveIntegrations;
  const findings = [];
  if (entry?.status !== 'go') findings.push('sensitiveIntegrations.status must be go');
  if (typeof entry?.evidence !== 'string' || !entry.evidence.trim() || /^<.*>$/.test(entry.evidence.trim())) {
    findings.push('record sensitive-data execution and generic ports/mocks/private-ignore verification evidence');
  }
  return { name: 'sensitive-integrations-evidence', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkSensitiveData(process.cwd());
  console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.name}`);
  for (const finding of result.findings) console.error(finding);
  for (const warning of result.notChecked) console.log(`NOT-CHECKED ${warning}`);
  process.exit(result.ok ? 0 : 1);
}
