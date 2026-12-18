import { nameOf as name } from './form-control.mjs';

// Plan additions against the published API. A partial request does not remove older bindings.
const list = x => Array.isArray(x) ? x : [];
const typeOf = item => typeof item === 'string' ? item.match(/^[^:]+:\s*(.+)$/)?.[1] : item?.type;
const slot = s => s === 'default' ? 'content' : s;
const compact = value => String(value).replace(/\s/g, '');
const typed = (a, b) => typeOf(a) && typeOf(b) && String(typeOf(a)).trim() !== String(typeOf(b)).trim();
export function localChange(previous, request) {
  const changes = [], errors = [];
  if (previous.type && request.type && previous.type !== request.type)
    errors.push('already belongs to ' + previous.type + '; reuse its original folder');
  for (const field of ['inputs', 'outputs', 'model', 'public']) {
    const available = field === 'model' ? list(previous.inputs).filter(i => i.model) : list(previous[field]);
    for (const wanted of list(request.api?.[field])) {
      const key = name(wanted);
      const old = available.find(x => name(x) === key);
      if (field === 'inputs' && wanted?.required && !old?.required) errors.push('cannot require ' + key + ' on existing consumers');
      else if (!old) changes.push(field + '.' + key);
      else if (typed(old, wanted)) errors.push('incompatible ' + key + ': ' + typeOf(old) + ' → ' + typeOf(wanted));
    }
  }
  for (const s of list(request.api?.slots).map(slot))
    if (!list(previous.slots).map(slot).includes(s)) changes.push('slots.' + s);
  const control = request.api?.formControl;
  if (control && !previous.formControl) changes.push('formControl');
  else if (control && compact(control) !== compact(previous.formControl)) errors.push('incompatible form control ' + control);
  return { changes, errors };
}

// Compare the actual built implementation before replacing the previous catalog.
export function breakingChanges(before, after) {
  const errors = [];
  for (const field of ['inputs', 'outputs']) {
    for (const old of list(before[field])) {
      const next = list(after[field]).find(x => name(x) === name(old));
      if (!next) errors.push('removed ' + field + '.' + name(old));
      else if (typed(old, next)) errors.push('changed type of ' + field + '.' + name(old));
      else if (old.model && !next.model) errors.push('removed model output ' + name(old) + 'Change');
      else if (next.required && !old.required) errors.push('made ' + name(old) + ' required');
    }
  }
  for (const input of list(after.inputs)) {
    if (input.required && !list(before.inputs).some(x => name(x) === name(input))) errors.push('added required input ' + name(input));
  }
  for (const s of list(before.slots).map(slot))
    if (!list(after.slots).map(slot).includes(s)) errors.push('removed slot ' + s);
  if (before.formControl && compact(before.formControl) !== compact(after.formControl))
    errors.push('changed form control ' + before.formControl);
  return errors;
}
