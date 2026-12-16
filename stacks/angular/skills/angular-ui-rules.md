---
name: angular-ui-rules
description: Design and accessibility rules for Angular UI that work without a brand Design System, enforced by lint where possible.
---

# Angular UI rules (design-system independent)

Every screen must follow Socket Pattern (`skills/socket-pattern/SKILL.md`, `stacks/angular/README.md`); coding-guidelines is mandatory for implementation. Accessibility/design rules complement rather than replace the screen contracts.

Enforced by lint (`angular-eslint` `templateAccessibility` preset, enabled by default in the generated `eslint.config.js`; keep it on):
- Interactive elements are real `button`/`a`, keyboard operable, never click handlers on `div`.
- Images have `alt`; icon-only buttons have an accessible name; valid ARIA; no positive `tabindex`.
- Form controls have a label; errors are tied to the field and not conveyed by colour alone.

Reviewed by the reviewer (not scriptable yet):
- Visible focus state on every interactive element; never remove outlines without a replacement.
- Use spacing, colour, type and radius only from tokens/CSS variables; no magic numbers or hex colours in components.
- Forms: present backend validation decisions on blur or submit and bind backend-approved constraints/defaults; never invent or duplicate business validation rules. Preserve input on error, disable submit only while in flight.
- Loading, empty and error states exist for every data view.
- Responsive from 320px; touch targets at least 44px; respect `prefers-reduced-motion`.
- All text through i18n; layouts tolerate longer translations.

Layout and accessibility are measured, not only reviewed: run the visual-fidelity gate (`stacks/angular/visual-fidelity.md`). With a configured Design System package, run `scripts/ds-lookup.mjs` first (`stacks/angular/design-system/README.md`) and the `ui-ux-audit` skill against it. Client rules (`skills/client-rules/SKILL.md`) outrank these generic rules, never security/privacy.
