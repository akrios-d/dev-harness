#!/usr/bin/env node
// Per screen of a user story: which pieces the Design System provides, which the project already has, which must be built
// and which wait on a design decision. Reads the package catalog (offline), the project's own selectors and a screens file.
// Usage: node scripts/ds-lookup.mjs --screens <screens.json> [--package @demo/ui | --record <run-record.json>]
//          [--catalog <catalog.json>] [--root <project>] [--write]
//   screens.json: { "screens": [{ "id": "order", "pieces": [{ "name": "button", "selector": "demo-button", "inputs": ["variant"],
//     "variant": "primary", "build": false, "notInDs": "reason", "designDecision": "open question" }] }] }
//   catalog.json: { "components": [{ "name": "button", "selector": "demo-button", "class": "DemoButtonComponent",
//     "inputs": [{ "name": "variant", "required": false, "values": ["primary"] }], "deprecated": false }] }
//   --write: ds-gaps.json and ds-gaps.md beside the screens file. Exit: 0 ok, 2 errors, 1 usage.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, read } from '../gates/lib.mjs';

const USAGE = 'usage: ds-lookup.mjs --screens <screens.json> [--package <name> | --record <run-record.json>] [--catalog <file>] [--root <dir>] [--write]';
const list = (value) => (Array.isArray(value) ? value : []);
const norm = (value) => String(value ?? '').toLowerCase().replace(/component$/, '').replace(/[^a-z0-9]/g, '');
const selectorsOf = (component) => String(component.selector ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const selectorName = (selector) => (/\[([^\]=\s]+)/.exec(selector) ?? /^([\w-]+)/.exec(selector))?.[1] ?? '';
const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

function dsMatch(piece, components) {
  const wanted = piece.selector ? selectorName(piece.selector) : null;
  return components.find((c) => (wanted && selectorsOf(c).some((s) => selectorName(s) === wanted)))
    ?? components.find((c) => [c.name, c.class].some((n) => norm(n) && norm(n) === norm(piece.name)));
}

function localSelectors(root) {
  const found = new Map();
  for (const file of walk(join(root, 'src'), ['.ts'])) {
    if (/\.(?:spec|test)\.ts$/.test(file)) continue;
    for (const m of read(file).matchAll(/\bselector\s*:\s*['"`]([^'"`]+)['"`]/g)) found.set(norm(selectorName(m[1])), m[1]);
  }
  return found;
}

function inspectProvided(piece, component) {
  const warnings = [];
  const problems = [];
  const declared = list(component.inputs);
  if (component.deprecated) warnings.push(`deprecated${typeof component.deprecated === 'string' ? `: ${component.deprecated}` : ''}`);
  for (const input of list(piece.inputs)) {
    if (!declared.some((d) => d.name === input)) problems.push(`input "${input}" is not in the catalog for ${component.name}`);
  }
  for (const input of declared.filter((d) => d.required)) {
    if (!list(piece.inputs).includes(input.name)) problems.push(`required input "${input.name}" of ${component.name} is not provided`);
  }
  const variantInput = declared.find((d) => d.name === 'variant' && Array.isArray(d.values));
  if (piece.variant && variantInput && !variantInput.values.includes(piece.variant)) {
    problems.push(`variant "${piece.variant}" is not offered by ${component.name} (${variantInput.values.join(', ')})`);
  }
  return { warnings, problems };
}

export function dsLookup({ catalog, screens, locals = new Map(), packageName }) {
  const out = { ok: true, package: packageName, errors: [], warnings: [], screens: [] };
  const components = list(catalog?.components);
  if (!components.length) { out.ok = false; out.errors.push('catalog has no components'); return out; }
  for (const screen of list(screens?.screens)) {
    const entry = { id: screen.id, provided: [], local: [], toBuild: [], pending: [] };
    for (const piece of list(screen.pieces)) {
      const label = `${screen.id}/${piece.name}`;
      const component = dsMatch(piece, components);
      if (piece.designDecision) { entry.pending.push({ piece: piece.name, question: piece.designDecision }); continue; }
      if (component && !piece.build) {
        const { warnings, problems } = inspectProvided(piece, component);
        entry.provided.push({ piece: piece.name, selector: component.selector, class: component.class, warnings });
        for (const w of warnings) out.warnings.push(`${label}: ${w}`);
        for (const p of problems) out.errors.push(`${label}: ${p}`);
        continue;
      }
      if (component && piece.build && !piece.notInDs) {
        out.errors.push(`${label}: duplicates the Design System component ${component.name}; use it or state notInDs with the reason`);
      }
      const local = locals.get(norm(selectorName(piece.selector ?? piece.name)));
      if (local && !piece.build) entry.local.push({ piece: piece.name, selector: local });
      else entry.toBuild.push({ piece: piece.name, reason: piece.notInDs ?? 'not provided by the Design System or the project' });
    }
    out.screens.push(entry);
  }
  out.ok = out.errors.length === 0;
  return out;
}

export function render(result) {
  const lines = [`# Design System lookup (${result.package ?? 'unconfigured'})`, ''];
  for (const screen of result.screens) {
    lines.push(`## ${screen.id}`);
    for (const [title, items, text] of [
      ['Provided by the Design System', screen.provided, (i) => `${i.piece} -> ${i.selector}${i.warnings.length ? ` (${i.warnings.join('; ')})` : ''}`],
      ['Already in the project', screen.local, (i) => `${i.piece} -> ${i.selector}`],
      ['To build', screen.toBuild, (i) => `${i.piece}: ${i.reason}`],
      ['Pending design decision', screen.pending, (i) => `${i.piece}: ${i.question}`],
    ]) lines.push(`- ${title}: ${items.length ? items.map(text).join(' | ') : 'none'}`);
    lines.push('');
  }
  for (const e of result.errors) lines.push(`ERROR ${e}`);
  for (const w of result.warnings) lines.push(`WARN ${w}`);
  return `${lines.join('\n')}\n`;
}

function main(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--write') opts.write = true;
    else if (['--screens', '--package', '--record', '--catalog', '--root'].includes(key) && argv[i + 1]) opts[key.slice(2)] = argv[++i];
    else { console.error(USAGE); return 1; }
  }
  if (!opts.screens) { console.error(USAGE); return 1; }
  const root = resolve(opts.root ?? process.cwd());
  const record = opts.record ? readJson(resolve(root, opts.record)) : null;
  const packageName = opts.package ?? record?.designSystem?.package;
  const catalogFile = opts.catalog ? resolve(root, opts.catalog) : packageName ? join(root, 'node_modules', packageName, 'catalog.json') : null;
  if (!catalogFile) { console.error('ds-lookup: no Design System package configured (--package, or designSystem.package in the run-record); neutral components apply'); return 2; }
  if (!existsSync(catalogFile)) { console.error(`ds-lookup: catalog not found: ${catalogFile}`); return 2; }
  const screensFile = resolve(root, opts.screens);
  const screens = readJson(screensFile);
  const catalog = readJson(catalogFile);
  if (!screens || !catalog) { console.error('ds-lookup: screens or catalog is not valid JSON'); return 2; }
  const result = dsLookup({ catalog, screens, locals: localSelectors(root), packageName });
  const markdown = render(result);
  process.stdout.write(markdown);
  if (opts.write) {
    writeFileSync(join(dirname(screensFile), 'ds-gaps.json'), `${JSON.stringify(result, null, 2)}\n`);
    writeFileSync(join(dirname(screensFile), 'ds-gaps.md'), markdown);
  }
  return result.ok ? 0 : 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
