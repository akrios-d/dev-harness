import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, convertStory, parseAcTable } from '../lib/intake.mjs';

const caps = 'status: pending_human_review\ncapabilities:\n  - id: CAP-001\n    description: Sign in\n';
const rules = 'business_rules:\n  - id: BR-001\n    description: Use LastURL\n    confidence: high\n';
const sc = 'behaviours:\n  - id: SC-001\n    description: ok\n';
const amb = 'ambiguities:\n  - id: AMB-F-001\n    description: idp\n';
const story = (extra = '') => ({ file: 'US-001.md', text: `---
id: US-001
screen: SCR-1
title: Sign in
status: draft_review_required
implementation_readiness: blocked
capabilities: [CAP-001]
business_rules: [BR-001]
scenarios: [SC-001]
ambiguities: [AMB-F-001${extra}]
---
# US-001
## User Story
**As a** user, **I want** x, **so that** y.

Screen: **Common.Login**.

## Acceptance Criteria
| ID | Given | When | Then |
|---|---|---|---|
| AC-01 | valid | submit | opens |
` });
const ctx = (decisions) => buildContext({ capsYaml: caps, rulesYaml: rules, behavioursYaml: sc, ambiguitiesYamls: [amb], decisions });

test('parses AC table', () => {
  assert.equal(parseAcTable('| AC-01 | a | b | c |\n').length, 1);
});

test('draft story with open ambiguity is blocked', () => {
  const r = convertStory(story(), ctx({}));
  assert.equal(r.ok, true);
  assert.equal(r.ready, false);
  assert.match(r.md, /Readiness: blocked/);
  assert.match(r.md, /- AC-01: Given valid When submit Then opens/);
});

test('approved story with resolved ambiguity is ready', () => {
  const r = convertStory(story(), ctx({ approved: ['US-001'], resolved: { 'AMB-F-001': 'ASSUMPTION: use Keycloak' } }));
  assert.equal(r.ready, true);
  assert.match(r.md, /ASSUMPTION: use Keycloak/);
});

test('dangling reference is an issue', () => {
  const r = convertStory(story(', AMB-X-9'), ctx({}));
  assert.equal(r.ok, false);
  assert.match(r.issues[0], /AMB-X-9/);
});

test('handles CRLF files', () => {
  const s = story();
  const r = convertStory({ ...s, text: s.text.replace(/\n/g, '\r\n') }, ctx({}));
  assert.equal(r.ok, true);
  assert.equal(r.md.includes('\r'), false);
});
