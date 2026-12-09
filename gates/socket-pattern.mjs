import { existsSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, read } from './lib.mjs';

// Mask comments and strings without changing offsets. Structural checks use code;
// imports and template locations use the original text at those offsets.
function mask(text, strings = true) {
  return text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g,
    (part) => !strings && !part.startsWith('/') ? part : part.replace(/[^\n]/g, ' '));
}

function imports(text) {
  const out = [];
  const clean = mask(text, false);
  for (const m of clean.matchAll(/\bimport\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
    out.push({ names: m[2], source: m[3], typeOnly: Boolean(m[1]) });
  }
  return out;
}

function localFile(file, source) {
  if (!source.startsWith('.')) return null;
  const base = resolve(dirname(file), source);
  return [base, `${base}.ts`, join(base, 'index.ts')].find((p) => p.endsWith('.ts') && existsSync(p));
}

function implementations(text) {
  return [...mask(text).matchAll(/\bclass\s+(\w+)(?:\s+extends\s+[\w.]+)?\s+implements\s+([^{]+)\{/g)]
    .map((m) => m[2].split(',').map((n) => n.trim()));
}

function portNames(text, role) {
  const names = [];
  const code = mask(text);
  const re = /\bexport\s+interface\s+(I\w*)(?:\s+extends\s+([\w.,\s]+))?\s*\{/g;
  for (const m of code.matchAll(re)) {
    let depth = 1;
    let end = m.index + m[0].length;
    for (; end < code.length && depth; end++) {
      if (code[end] === '{') depth++;
      if (code[end] === '}') depth--;
    }
    if (new RegExp(`^I(?:[A-Z]\\w*)?${role}$`).test(m[1])
      && (m[2]?.trim() || code.slice(m.index + m[0].length, end - 1).trim())) names.push(m[1]);
  }
  return names;
}

function templateProblems(text) {
  const clean = text.replace(/<!--[\s\S]*?-->/g, '');
  const expressions = [
    ...[...clean.matchAll(/\{\{([\s\S]*?)\}\}/g)].map((m) => m[1]),
    ...[...clean.matchAll(/(?:\[[^\]]+\]|\([^)]+\)|\*[\w-]+)\s*=\s*"([^"]*)"/g)].map((m) => m[1]),
  ];
  // Read balanced control-flow expressions, including nested signal calls.
  for (const m of clean.matchAll(/@(if|switch|for)\s*\(/g)) {
    let depth = 1;
    let end = m.index + m[0].length;
    const code = mask(clean);
    for (; end < code.length && depth; end++) {
      if (code[end] === '(') depth++;
      if (code[end] === ')') depth--;
    }
    expressions.push(clean.slice(m.index + m[0].length, end - 1));
  }
  return expressions.some((expr) => {
    const code = mask(expr);
    return /===?|!==?|&&|\|\||\?\?|[<>]=?|\?(?!\.)|\.(?:filter|map|reduce|sort|subscribe|then|set|update)\s*\(|\b(?:fetch|JSON\.parse)\s*\(/.test(code);
  });
}

export function checkSocketPattern(root) {
  const files = walk(join(root, 'src'), ['.ts'])
    .filter((f) => !/[/\\](?:generated|api-client)[/\\]/i.test(f) && !f.endsWith('.spec.ts') && !f.endsWith('.d.ts'));
  const contents = new Map(files.map((f) => [f, read(f)]));
  const routed = new Set();
  for (const [file, text] of contents) {
    const code = mask(text);
    for (const imp of imports(text)) {
      const names = [...imp.names.matchAll(/\b(\w+)(?:\s+as\s+(\w+))?/g)].map((m) => m[2] ?? m[1]);
      if (names.some((n) => new RegExp(`\\bcomponent\\s*:\\s*${n}\\b`).test(code))) {
        const target = localFile(file, imp.source);
        if (target) routed.add(target);
      }
    }
    // Conventional lazy routes: loadComponent: () => import('./x').then(m => m.X).
    const clean = mask(text, false);
    for (const m of clean.matchAll(/\bloadComponent\s*:\s*[\s\S]*?\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const target = localFile(file, m[1]);
      if (target) routed.add(target);
    }
  }
  const findings = [];
  const screens = [];
  const notApplicable = [];
  for (const [file, text] of contents) {
    if (!/@Component\s*\(/.test(mask(text))) continue;
    const label = relative(root, file);
    if (!/\.page\.ts$/.test(file) && !routed.has(file)) {
      notApplicable.push(label);
      continue;
    }
    screens.push(label);
    const stem = file.replace(/\.(?:page|component)\.ts$/, '').replace(/\.ts$/, '');
    const contracts = `${stem}.contracts.ts`;
    const vm = `${stem}.viewmodel.ts`;
    const fail = (reason) => findings.push(`${label}: ${reason}`);
    const screen = basename(stem);
    if (basename(dirname(file)) !== screen) {
      fail(`flat layout is a failure: each screen lives in its own folder (move to ${screen}/${basename(file)} with its sibling contracts, viewmodel and template)`);
    }
    if (!existsSync(contracts) || !existsSync(vm)) {
      fail(`requires sibling ${relative(dirname(file), contracts)} and ${relative(dirname(file), vm)}`);
    } else {
      const ports = read(contracts);
      const names = ['Model', 'View', 'Controller'].map((role) => portNames(ports, role));
      if (names.some((n) => n.length !== 1)) {
        fail('contracts must export one non-empty IModel, IView and IController (optional domain prefix)');
      } else {
        const [model, view, controller] = names.map((n) => n[0]);
        const vmText = read(vm);
        if (!implementations(vmText).some((ns) => ns.includes(model) && ns.includes(view))) {
          fail(`viewmodel must implement ${model} and ${view}`);
        }
        if (!implementations(text).some((ns) => ns.includes(view) && ns.includes(controller))) {
          fail(`component must implement ${view} and ${controller}`);
        }
        for (const [sourceFile, sourceText] of [[file, text], [vm, vmText]]) {
          if (!imports(sourceText).some((i) => localFile(sourceFile, i.source) === contracts)) {
            fail(`${relative(dirname(file), sourceFile)} must import the sibling contracts`);
          }
        }
      }
    }
    const code = mask(text);
    if (imports(text).some((i) => !i.typeOnly && /(?:@angular\/common\/http|generated|api-client|@team\/contracts)/.test(i.source))
      || /\b(?:HttpClient|fetch|XMLHttpRequest)\b|\.subscribe\s*\(|\.then\s*\(/.test(code)) {
      fail('move HTTP/data access and asynchronous data handling to the viewmodel');
    }
    const services = [...code.matchAll(/\binject\s*\(\s*(\w+Service|HttpClient)\b|(?:private|public|protected|readonly)\s+\w+\s*:\s*(\w+Service|HttpClient)\b/g)]
      .map((m) => m[1] ?? m[2]).filter((n) => !['TranslocoService', 'Title', 'Meta'].includes(n));
    if (services.length) fail(`inject data services in the viewmodel, not the component: ${services.join(', ')}`);
    if (/\b(?:signal|computed)\s*(?:<[^;]+?>)?\s*\(|\.(?:set|update|filter|map|reduce|sort)\s*\(/.test(code)) {
      fail('move mutable/derived data state and collection transformations to the viewmodel');
    }
    const clean = mask(text, false);
    const url = clean.match(/\btemplateUrl\s*:\s*['"]([^'"]+)['"]/);
    const inline = clean.match(/\btemplate\s*:\s*(`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")/);
    if (url) {
      const path = resolve(dirname(file), url[1]);
      if (!existsSync(path)) fail(`template not found: ${url[1]}`);
      else if (templateProblems(read(path))) fail('template must bind view state/controller actions; move data operations and derived conditions to the viewmodel');
    } else if (inline) {
      if (templateProblems(inline[1].slice(1, -1))) fail('inline template contains data operations or derived conditions');
    } else {
      fail('screen must declare a literal templateUrl or inline template');
    }
  }
  return { name: 'socket-pattern', ok: findings.length === 0,
    status: screens.length ? (findings.length ? 'no-go' : 'go') : 'not-applicable',
    findings, screens, notApplicable };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = checkSocketPattern(process.cwd());
  console.log(`${r.ok ? 'PASS' : 'FAIL'} socket-pattern (${r.status}, ${r.screens.length} screens, ${r.notApplicable.length} non-screen components)`);
  for (const finding of r.findings) console.error(finding);
  process.exit(r.ok ? 0 : 1);
}
