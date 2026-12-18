// The Signal Forms control interfaces a piece can implement (`api.formControl` in the spec; `implements` in the code), and the
// template API they imply. The one table that every surface stating a piece API reads: the scaffold stub, merge-ui (the
// API check and the catalog), the developer's and the ui-builder's packets and the triage D4 check.

/** Members `[formField]` binds by itself on every control (the screen never passes them by hand). */
const BOUND = ['errors', 'invalid', 'touched', 'touch', 'required', 'disabled', 'disabledReasons', 'readonly', 'hidden', 'name', 'pending', 'dirty'];

/**
 * interface → `model`: the model() the component declares (the screen binds it with `[formField]`, or `[<model>]` + `(<model>Change)`);
 * `type(arg)`: its type from the generic argument; `bound`: what `[formField]` binds besides the model.
 */
export const FORM_CONTROLS = {
  FormValueControl: { model: 'value', type: (arg) => arg, bound: [...BOUND, 'min', 'max', 'minLength', 'maxLength', 'pattern'] },
  FormCheckboxControl: { model: 'checked', type: () => 'boolean', bound: BOUND },
};

/** `FormValueControl<string>` → { iface, model, type, bound }; `FormCheckboxControl` → model `checked: boolean`; anything else → null. */
export function formControlOf(fc) {
  const m = /^\s*(\w+)\s*(?:<(.+)>)?\s*$/.exec(String(fc ?? ''));
  const c = m && FORM_CONTROLS[m[1]];
  if (!c) return null;
  const type = c.type(m[2]?.trim() ?? null);
  return type ? { iface: m[1], model: c.model, type, arg: m[2]?.trim() ?? null, bound: c.bound } : null;
}

/** `FormValueControl` = `value`, `FormCheckboxControl` = `checked`: the table as one line of Markdown. */
export const formControlModels = () => Object.entries(FORM_CONTROLS).map(([k, c]) => `\`${k}\` = \`${c.model}\``).join(', ');

/** Name of an input/output/model entry: `{ name }` or the text `label: string`. */
export const nameOf = (x) => (typeof x === 'string' ? x.split(/[:\s]/)[0] : x?.name);
const names = (xs) => (Array.isArray(xs) ? xs : []).map(nameOf).filter(Boolean);
const uniq = (xs) => [...new Set(xs)];

/**
 * What a screen template may bind on a piece, from its API (read from the code by lib/piece-api.mjs; spec `missing[].api`;
 * flow `shared[].api`): `inputs` and `outputs` as `[x]` and `(x)` take them, `models` (declared, inputs marked
 * `model: true`, and the model of the form control: each is `[m]` + `(mChange)`) and `formField` (the interface and
 * what `[formField]` binds, or null).
 */
export function templateApi(meta) {
  const a = meta?.api ?? meta ?? {};
  const ins = meta?.inputs ?? a.inputs ?? []; const outs = meta?.outputs ?? a.outputs ?? [];
  const fc = formControlOf(meta?.formControl ?? a.formControl);
  const models = uniq([...names(meta?.model ?? a.model), ...names(ins.filter((i) => typeof i === 'object' && i?.model)), ...(fc ? [fc.model] : [])]);
  return {
    inputs: uniq([...names(ins), ...models]),
    outputs: uniq([...names(outs), ...models.map((m) => `${m}Change`)]),
    models,
    formField: fc ? { iface: String(meta?.formControl ?? a.formControl).trim(), bound: fc.bound } : null,
  };
}
