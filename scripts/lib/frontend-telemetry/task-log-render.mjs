const TIMELINE_ROWS = 60;
const RUN = 'node .harness/harness.mjs';
const one = (t, n = 110) => { const x = String(t ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };

export const dur = (x) => (x == null ? '—' : x < 950 ? `${Math.round(x)} ms` : x < 59500 ? `${(x / 1000).toFixed(x < 9950 ? 1 : 0)} s` : `${Math.floor(Math.round(x / 1000) / 60)} min ${String(Math.round(x / 1000) % 60).padStart(2, '0')} s`);
export const offset = (x) => `+${Math.floor(Math.round(x / 1000) / 60)}:${String(Math.round(x / 1000) % 60).padStart(2, '0')}`;
const cell = (x) => String(x ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head, lines) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...lines.map((l) => `| ${l.map(cell).join(' | ')} |`)];
const pct = (x, of) => (of ? `${Math.round((100 * x) / of)}%` : '—');

export function renderLog(d, jsonPath = `.harness/run/${d.run}/resume-task-log.json`) {
  const h = d.header; const L = [];
  L.push(`# Task log of run ${d.run}`, '',
    `Derived by script from the run folder${d.partial ? '; the run is still open, so this log is partial' : ''}. The same data, whole: \`${jsonPath}\`.`, '',
    `- Request: \`${h.request ?? '?'}\``,
    `- Result: ${h.result} · playbook ${h.playbook ?? '?'}`,
    `- Start ${h.start} · end ${h.end}${d.partial ? ' (last recorded step)' : ''} · wall clock ${dur(h.wallMs)}`,
    `- Loop calls: ${h.calls} (${h.callsSource}) · dispatches: ${h.dispatches} in ${h.dispatchActions} action(s)`,
    `- Tool: ${h.tool} · harness ${h.harness} · Node ${h.node} · ${h.os}`, '');

  L.push('## Timeline', '');
  const shown = d.timeline.slice(0, TIMELINE_ROWS);
  L.push(...table(['At', 'Who', 'What', 'Tier · model', 'Took', 'Outcome'], shown.map((r) => [
    offset(r.offsetMs), r.kind === 'agent' ? `${r.who} (${r.whoId})` : r.who, r.what, r.kind === 'agent' ? `${r.tier ?? '?'} · ${r.model ?? 'the agent\'s own'}` : null, dur(r.ms),
    r.fix ? `${r.outcome} · failed: ${one(r.fix.failed, 70)} · ${r.fix.closed === true ? 'closed' : r.fix.closed === false ? 'not closed' : 'not checked'}` : r.outcome])));
  if (d.timeline.length > shown.length) L.push('', `${d.timeline.length - shown.length} more row(s) in the JSON.`);
  const notes = [...new Set(d.timeline.filter((r) => r.kind === 'agent').flatMap((r) => [`agent time: ${r.timeSource}`, `model: ${r.modelSource}`]))];
  L.push('', `A script step's time is the gap since the previous logged step of the same call.${notes.length ? ` ${notes.join(' · ')}.` : ''}`, '');

  L.push('## Agents', '');
  if (!d.agents.length) L.push('No agent was dispatched.', '');
  for (const a of d.agents) {
    const g = a.gates; const red = g.filter((x) => x.exit !== 0).length;
    L.push(`### ${a.display} (${a.role})`,
      `- Tasks: ${a.tasks.map((t) => `${t.taskId} #${t.attempt}${t.fix ? ' fix' : ''} (\`${t.file ?? 'no task file'}\`, ${dur(t.ms)})`).join('; ')}`,
      `- Time: ${dur(a.ms)} in ${a.dispatches} dispatch(es)`,
      `- Input handed by the harness: ${a.input.max} characters at most per dispatch, ${a.input.total} in total (${a.input.perDispatch.map((p) => `#${p.attempt}: brief ${p.brief} + packet ${p.packet} + task ${p.task}`).join('; ')})`,
      ...a.input.perDispatch.filter(p => Object.keys(p.packetBytes ?? {}).length).map(p =>
        `- Packet bytes (#${p.attempt}) · ${Object.entries(p.packetBytes).map(([k,v]) => k + ' ' + v).join(' · ')}`),
      `- Files written: ${a.files.written ? `${a.files.written.length}${a.files.written.length ? ` (${a.files.written.slice(0, 4).join(', ')}${a.files.written.length > 4 ? ', …' : ''})` : ''}` : `unknown; locks: ${a.files.locks.join(', ') || 'none'}`}. Source: ${a.files.source}.`,
      `- Gates on its tasks: ${g.length ? `${g.length - red} green, ${red} red (${[...new Set(g.map((x) => x.step))].join(', ')})` : 'none recorded on its tasks'}`, '');
  }

  L.push('## Fix cycles', '');
  if (d.fixCycles.length) L.push(...table(['Task', 'Owner', 'What failed', 'Rounds', 'Closed', 'Agent time'], d.fixCycles.map((f) => [f.taskId, f.owner, `${f.source}: ${one(f.what, 90)}`, f.rounds, f.closed === true ? `yes (${one(f.closedBy, 60)})` : f.closed === false ? `no (${one(f.closedBy, 60)})` : 'not checked', dur(f.ms)])), '');
  else L.push('None.', '');

  L.push('## Fix rounds on the visual comparison', '');
  const rounds = Object.entries(d.rounds ?? {}).flatMap(([id, list]) => list.map((r) => [id, r]));
  if (rounds.length) L.push('Per screen. A round is one fix action on the major differences of the comparison with the screenshot (and axe); the pipeline measures it before the next one. The rounds go on while each one reduces the number.', '',
    ...table(['Screen', 'Round', 'Handed', 'Held back', 'Fixed', 'New', 'Remaining', 'Before'], rounds.map(([id, r]) => (r.reopened ? [id, 'reopened by a person', null, null, null, null, null, null]
      : [id, `${r.n}${r.strong?.length ? ' (strong model)' : ''}`, `${r.handed.length}: ${r.handed.map((h) => `${h.subject} [${h.owner}]`).join('; ')}`, r.held?.length ? `${r.held.length}: ${r.held.join('; ')}` : '0',
        r.after == null ? 'not measured' : `${r.fixed.length}${r.fixed.length ? `: ${r.fixed.join('; ')}` : ''}`, r.after == null ? '—' : `${r.added.length}${r.added.length ? `: ${r.added.join('; ')}` : ''}`, r.after ?? '—', r.before]))), '');
  else L.push('None.', '');

  const t = d.time;
  L.push('## Where the time went', '',
    `- Agents (dispatch to --done, parallel ones counted once): ${dur(t.agentsMs)} (${pct(t.agentsMs, t.wallMs)})`,
    `- Scripts: ${dur(t.scriptsMs)} (${pct(t.scriptsMs, t.wallMs)}), of which the pipeline: ${dur(t.pipelineMs)}`,
    `- Waiting for a person: ${dur(t.personMs)} · the lead between calls and anything not logged: ${dur(t.otherMs)}`,
    '- The five longest steps:', ...t.longest.map((r, i) => `  ${i + 1}. ${dur(r.ms)} · ${r.who} · ${r.what} (at ${offset(r.offsetMs)})`), '');

  L.push('## Tokens', '');
  const k = d.tokens;
  if (k.available) {
    L.push(k.source === 'normalized-assistant-usage' ? `Normalized assistant usage · ${k.calls} recorded model calls.`
      : h.tool === 'devin' ? `Devin · ${k.calls} recorded model calls in ${k.source}.`
        : `From Copilot's OpenTelemetry spans (\`${k.source}\`): ${k.calls} model call(s) inside this run's time. Credits are not in that file; they show only in the chat.`, '',
      ...table(['Agent', 'Model calls', 'Input', 'Output', 'Cache read', 'Cache write', 'Models', 'Attributed by'],
        [...k.perAgent.map((r) => [r.agent, r.calls, r.input, r.output, r.cacheRead, r.cacheWrite, r.models.join(', '), r.how.join(', ')]),
          ['Total', k.total.calls, k.total.input, k.total.output, k.total.cacheRead, k.total.cacheWrite, null, null]]), '');
    if (Number.isFinite(k.total.input) && Number.isFinite(k.total.output) && k.total.input + k.total.output > 0)
      L.push('Total tokens · '+(k.total.input+k.total.output), '');
  } else if (h.tool === 'devin') {
    L.push('No Devin token records for this run. Session counters do not report tokens.', '');
  } else {
    L.push(`Not available from Copilot for this run${k.source ? ` (${k.source})` : ''}: its hooks carry no usage and its credits show only in the chat.`,
      `To have them: before a run, in the VS Code settings set \`github.copilot.chat.otel.enabled\` to true, \`github.copilot.chat.otel.exporterType\` to \`file\` and \`github.copilot.chat.otel.outfile\` to \`${k.dropAt}\`; this log reads that file. Or export the session from the Agent Debug Logs panel and run \`${RUN} task-log --run ${d.run} --usage <file>\`.`, '',
      'The input the harness handed each agent is the only measure here. It is characters, not tokens:', '',
      ...(d.agents.length ? table(['Agent', 'Dispatches', 'Characters per dispatch (max)', 'Characters in total'], d.agents.map((a) => [a.role, a.dispatches, a.input.max, a.input.total])) : ['No agent was dispatched.']), '');
  }

  L.push('## What to look at', '', ...(d.look.length ? d.look.map((x) => `- ${x}`) : ['Nothing matched the rules.']), '');
  return L.join('\n');
}
