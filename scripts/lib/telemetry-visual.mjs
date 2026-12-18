import { createHash } from 'node:crypto';
import { readPrivateInput } from './private-store.mjs';

const identifier = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const sha = /^[0-9a-f]{64}$/;
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function loadVisualMeasurement(root, path) {
  const raw = readPrivateInput(root, path);
  if (!raw) throw new Error('visual measurement file is missing or empty');
  const report = JSON.parse(raw);
  if (!sha.test(report.referenceSha256 ?? '') || !Array.isArray(report.screens) || !report.screens.length) {
    throw new Error('visual report requires a reference SHA-256 and measured screens');
  }
  const seen = new Set();
  return report.screens.map(({ id, viewport, majorDiffs, axeViolations }) => {
    if (!identifier.test(id ?? '') || !identifier.test(viewport ?? '') || seen.has(id)) {
      throw new Error('each visual measurement needs a unique screen and a viewport');
    }
    seen.add(id);
    const keys = (entries, kind) => {
      if (!Array.isArray(entries) || entries.some((item) => typeof item !== 'string' || !item.trim())) {
        throw new Error(`visual report needs explicit ${kind} IDs for ${id}`);
      }
      return entries.map((item) => digest([kind, item]));
    };
    return { id, binding: digest([report.referenceSha256, viewport]),
      items: [...new Set([...keys(majorDiffs, 'major differences'), ...keys(axeViolations, 'accessibility violations')])] };
  });
}

export function compareVisualRounds(initial, final, role) {
  if (!initial?.length || !final?.length) throw new Error('visual measurement requires a dispatched baseline and a follow-up report');
  if (initial.length !== final.length) throw new Error('visual reports must measure the same screens');
  return initial.map(({ id, binding, items }) => {
    const after = final.find((screen) => screen.id === id && screen.binding === binding);
    if (!after) throw new Error('visual reports must use the same screens, viewports and reference');
    const labels = new Map([...new Set([...items, ...after.items])].map((key, index) => [key, `item-${index + 1}`]));
    return { id, before: items.length, after: after.items.length,
      handed: items.map((key) => ({ subject: labels.get(key), owner: role })), held: [],
      fixed: items.filter((key) => !after.items.includes(key)).map((key) => labels.get(key)),
      added: after.items.filter((key) => !items.includes(key)).map((key) => labels.get(key)), strong: [] };
  });
}
