import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, read } from './lib.mjs';

const business = /\b(?:amount|balance|price|cost|total|subtotal|tax|vat|fee|rate|discount|interest|premium|salary|income|credit|debit|payment|loan|installment|quantity|stock|quota|limit|minimum|maximum|threshold|eligible|eligibility|age|tenure)\b/i;
const presentation = /\b(?:width|height|size|pixel|px|opacity|font|spacing|padding|margin|animation|frame|loading|spinner|status|index|counter|length)\b/i;
const words = (value) => value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^a-zA-Z]+/g, ' ');
const businessName = (value) => business.test(words(value)) && !presentation.test(words(value))
  && !/\btotal(?:Items|Pages|Rows|Results|Count)\b/i.test(value);
const blank = (text) => text.replace(/[^\n]/g, ' ');
const mask = (text) => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, blank);
const number = String.raw`-?\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b`;
const identifier = String.raw`[a-zA-Z_$][\w$]*(?:\s*\(\s*\))?(?:\s*\.\s*[a-zA-Z_$][\w$]*(?:\s*\(\s*\))?)*`;

// Deliberately lexical: a small vocabulary and local expressions, not inferred types/data flow.
function codeProblems(text, report) {
  const code = mask(text);
  const initializer = new RegExp(String.raw`\b([a-zA-Z_$][\w$]*)\s*(?::\s*number\s*)?(?:=(?!=)|:)\s*(?:(?:signal|computed)\s*(?:<number>)?\s*\(\s*(?:\(\s*\)\s*=>\s*)?)?(${number})(?![\w.])`, 'g');
  for (const m of code.matchAll(initializer)) {
    if (businessName(m[1])) report(m.index, 'numeric business constant/default; obtain it from the approved backend contract');
  }
  const operand = `(?:${identifier}|${number})`;
  const binary = new RegExp(`(${operand})\\s*(\\*\\*|[*/%+\\-]|[<>]=?|===?|!==?|\\?\\?|\\|\\|)\\s*(${operand})`, 'g');
  for (const m of code.matchAll(binary)) {
    const arithmetic = /^[*/%+\-]/.test(m[2]);
    const numeric = new RegExp(`^${number}$`).test(m[1]) || new RegExp(`^${number}$`).test(m[3]);
    if ((arithmetic || numeric) && (businessName(m[1]) || businessName(m[3]))) {
      report(m.index, 'business formula, numeric threshold or fallback; backend must decide');
    }
  }
  for (const m of code.matchAll(/\bValidators\s*\.\s*(?:min|max|minLength|maxLength)\s*\(\s*-?\d/g)) {
    report(m.index, 'literal validation constraint; consume backend-approved constraints/decisions instead');
  }
}

function templateProblems(text, report) {
  const clean = text.replace(/<!--[\s\S]*?-->/g, blank);
  const numericConstraint = /\b(?:min|max|minlength|maxlength|step)\s*=\s*['"]\s*-?\d+(?:\.\d+)?\s*['"]|\[(?:attr\.)?(?:min|max|minlength|maxlength|step)\]\s*=\s*['"]\s*-?\d+(?:\.\d+)?\s*['"]/gi;
  for (const m of clean.matchAll(numericConstraint)) report(m.index, 'literal template constraint; bind backend-approved metadata instead');
  const expressions = /\{\{([\s\S]*?)\}\}|(?:\[[^\]]+\]|\([^)]+\)|\*[\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const m of clean.matchAll(expressions)) {
    const expression = m[1] ?? m[2] ?? m[3];
    codeProblems(expression, (offset, reason) => report(m.index + m[0].indexOf(expression) + offset, reason));
  }
  // Balanced Angular control flow, including nested signal calls.
  for (const m of clean.matchAll(/@(if|switch|for)\s*\(/g)) {
    let depth = 1;
    const start = m.index + m[0].length;
    let end = start;
    const code = mask(clean);
    for (; end < code.length && depth; end++) {
      if (code[end] === '(') depth++;
      if (code[end] === ')') depth--;
    }
    codeProblems(clean.slice(start, end - 1), (offset, reason) => report(start + offset, reason));
  }
}

export function checkFrontendBusinessRules(root) {
  const findings = new Set();
  const files = walk(join(root, 'src'), ['.ts', '.html']).filter((file) =>
    !/[/\\](?:generated|api-client|__generated__|__tests__)[/\\]/i.test(file)
    && !/\.(?:spec|test|generated|g|d)\.ts$/.test(file));
  for (const file of files) {
    const text = read(file);
    const report = (offset, reason) => findings.add(`${relative(root, file)}:${text.slice(0, offset).split('\n').length}: ${reason}`);
    if (file.endsWith('.html')) templateProblems(text, report);
    else {
      codeProblems(text, report);
      // Only literal inline Angular templates; styles and other strings stay masked.
      const clean = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, blank);
      for (const m of clean.matchAll(/\btemplate\s*:\s*(`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")/g)) {
        const start = m.index + m[0].indexOf(m[1]) + 1;
        templateProblems(m[1].slice(1, -1), (offset, reason) => report(start + offset, reason));
      }
    }
  }
  return { name: 'frontend-business-rules', ok: findings.size === 0, findings: [...findings] };
}

export function checkFrontendBusinessRulesEvidence(record) {
  const entry = record?.frontendBusinessRules;
  const text = (value) => typeof value === 'string' && value.trim().length > 0 && !/^<.*>$/.test(value.trim());
  const findings = [];
  if (entry?.status !== 'go') findings.push('frontendBusinessRules.status must be go (no not-applicable bypass)');
  if (!text(entry?.evidence)) findings.push('record frontend-business-rules command and passing execution evidence');
  if (!text(entry?.contract)) findings.push('reference the approved OpenAPI contract supplying business data, constraints, defaults and validation decisions');
  return { name: 'frontend-business-rules-evidence', ok: findings.length === 0, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = checkFrontendBusinessRules(process.cwd());
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} (lexical heuristic; independent ownership review required)`);
  for (const finding of r.findings) console.error(finding);
  process.exit(r.ok ? 0 : 1);
}
