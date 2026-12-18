// Serialized into both live and offline views. Only consumes the projected events.
export function inspector({ add, el, duration, number, bar, jump, mark }) {
  const dialog = el('inspect'), body = dialog.querySelector('.inspector-body');
  const clock = t => Number.isFinite(+new Date(t)) ? new Date(t).toTimeString().slice(0,8) : '—';
  const finish = x => Date.parse(x.at) + (x.ms ?? 0);
  const recent = (a,b) => Date.parse(b.at) - Date.parse(a.at);
  const bad = x => ['error','interrupted'].includes(x.status);
  const label = x => x.name + (x.attempt ? ' · #' + x.attempt : '');
  const id = x => x.id ?? JSON.stringify([x.kind,x.name,x.taskId,x.attempt,x.action,x.index,x.at]);
  const owner = x => x.owner || x.diagnostic?.owner || (['agent','invocation'].includes(x.kind) ? x.name :
    ['skill','tool','dependency'].includes(x.kind) ? x.source : x.kind === 'person' ? 'Decision' : 'Harness') || 'Unreported';
  const reason = x => x.diagnostic?.issues?.[0] || context.get(x) || (x.status === 'interrupted' ? 'No completion event recorded.' :
    x.status === 'error' && Number.isInteger(x.diagnostic?.exit) ? x.name+' exited with code '+x.diagnostic.exit+' · No additional diagnostic recorded.' :
    x.status === 'error' ? 'No error detail was recorded.' : '');
  const advice = x => {
    const msg = reason(x);
    if (x.kind === 'driver-error') return 'Check the last driver decision and confirm the run closed before delivery.';
    if (/Missing API import/i.test(msg)) return 'Check the Import column in CATALOG.md for the operation and its module path.';
    if (/outside the viewport/i.test(msg)) return 'Reproduce at the reported width. Check wrapping, minimum widths and overflow in the parent container.';
    if (/color #.*ΔE/i.test(msg)) return 'Check that the selector measures the element that paints the text. A component host and its button can have different computed colours.';
    if (/\.verified/.test(msg)) return 'Run verify in the project and resolve its first failing check before retrying.';
    if (/api\.yaml|OpenAPI|API contract/i.test(msg)) return 'Check the supplied API contract and operation IDs against the story.';
    if (/assertion|test failed/i.test(msg)) return 'Compare the expected value with the observed result in the failing test.';
    if (/fidelity/i.test(msg)) return 'Compare the reference and implementation in the visual evidence.';
    if (x.status === 'waiting') return x.kind === 'person' ? 'Review the pending driver question.' : 'Check the outstanding task or dependency.';
    return bad(x) ? 'Inspect the failed check in the local run log before retrying.' : '';
  };
  let events, byId, children, context, first, failures, selected, opener;
  // Each call appears once. Prefer its dispatch over a nested invocation.
  const spend = new Map();
  let requests=[];
  let largestFirst=false;
  function indexSpend(data) {
    spend.clear();
    requests=[];
    const agents = new Map();
    for (const x of data.rows) if (x.kind === 'agent') {
      const key = JSON.stringify([x.name,x.attempt]);
      if (!agents.has(key)) agents.set(key,[]);
      agents.get(key).push(x);
    }
    const invocations = new Map(data.rows.filter(x => x.kind === 'invocation').map(x => [x.index,x]));
    for (const c of data.metering ?? []) {
      const candidates = c.attempt == null ? [] : agents.get(JSON.stringify([c.agent,c.attempt])) ?? [];
      const matches = candidates.filter(x => (!c.taskId || c.taskId === x.taskId) && (c.action != null ?
        x.action === c.action : Date.parse(x.at) <= c.at && c.at < finish(x)));
      const target = matches.length === 1 ? matches[0] : Number.isInteger(c.invocation) && invocations.get(c.invocation);
      const item={call:c,target,n:requests.length+1};
      requests.push(item);
      if (!target) continue;
      const totals = spend.get(target) ?? { calls:0, input:0, output:0, items:[] };
      totals.items.push(item);
      totals.calls++;
      for (const k of ['input','output'])
        totals[k] = totals[k] != null && Number.isFinite(c[k]) ? totals[k]+c[k] : null;
      spend.set(target,totals);
    }
  }
  const current = new Map();
  const taskFiles = new Map();
  function callActivity(list) {
    const c=list.at(-1)?.call;
    if (!c) return '';
    const action=c.tools?.length ? 'Requested '+c.tools.join(', ') : 'Last model call';
    return list.length+(list.length===1?' call':' calls')+' · '+action+' · '+clock(c.at);
  }
  function unassigned(since,until=Infinity) {
    return requests.filter(({target,call})=>!target && call.at>=since && call.at<until);
  }
  function sharedActivity(since) {
    return callActivity(unassigned(since));
  }
  function checksFor(x) {
    const prefix={'ui-builder':'UI: ',developer:'Screen: '}[x.name];
    return prefix ? events.filter(e=>e.kind==='check' && e.name.startsWith(prefix) &&
      Date.parse(e.at)>=Date.parse(x.at) && (x.pendingSince || Date.parse(e.at)<=finish(x))) : [];
  }
  function indexCurrent(data) {
    current.clear();
    taskFiles.clear();
    if (data.closed || data.status==='error') return;
    const jobs = {analyse:'Analyse story and prepare specs','api-client':'Prepare API contract',
      developer:'Implement screen','ui-builder':'Build shared UI',judge:'Review visuals'};
    const pending = data.rows.filter(x=>x.kind==='agent' && ['waiting','running'].includes(x.status));
    for (const x of pending) {
      if (x.hookActive===false) {
        current.set(x,'Agent stopped · Awaiting driver confirmation');
        continue;
      }
      const job = x.taskId?.endsWith(':fix') ? 'Apply requested fixes' : jobs[x.name] ?? x.taskId ?? x.name;
      const latest = events.find(e=>['skill','tool'].includes(e.kind) && e.source===x.name &&
        Date.parse(e.at)>=Date.parse(x.at) && pending.filter(a=>a.name===x.name).length===1);
      const files=data.monitor?.files?.filter(f=>x.taskId && f.task===x.taskId && f.modified>=Date.parse(x.at)) ?? [];
      taskFiles.set(x,files);
      const detail=latest && 'Last recorded '+latest.kind+' · '+latest.name+' · '+clock(latest.at);
      const calls=callActivity(spend.get(x)?.items ?? []);
      const observed=files.length && files.length+(files.length===1?' file':' files')+' in scope · '+files[0].path+' · '+clock(files[0].modified);
      const check=checksFor(x)[0];
      const checkLabel=check && [check.name,check.status,clock(check.at)].join(' · ');
      const waiting=!check && !detail && !calls && !observed && (x.status==='waiting' ? 'Awaiting agent response' : 'Running')+' · No task-specific updates yet';
      current.set(x,[job,checkLabel,detail,calls,observed,waiting].filter(Boolean).join(' · '));
    }
    for (const x of data.activity) if (x.status==='running') {
      const action=x.name.startsWith('Install ') ? 'Installing '+x.name.slice(8) : 'Running '+x.name;
      current.set(x,action+(x.diagnostic?.stage ? ' · '+x.diagnostic.stage : ''));
    }
  }
  const compact = new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2});
  function acuLabel(devin,includeScope=false) {
    const n=devin?.acu;
    if (!Number.isFinite(n) || n<=0) return '';
    return (n<0.001 ? '<0.001' : n.toLocaleString('en-US',{maximumFractionDigits:3}))+' ACUs'+(includeScope && devin.partial?' since connection':'');
  }
  function tokenLabel(tokens,short=false) {
    return tokens>0 ? (short ? compact.format(tokens) : number(tokens))+' tokens' : '';
  }
  function total(list,short=false) {
    // Merge overlapping intervals, excluding idle gaps and nested checks.
    let ms=0, end=-Infinity, tokens=0;
    for (const x of [...list].sort((a,b)=>-recent(a,b))) {
      if (x.pendingSince) x.ms=Math.max(0,Date.now()-Date.parse(x.pendingSince));
      if (x.ms>0 && Number.isFinite(finish(x))) {
        ms+=Math.max(0,finish(x)-Math.max(end,Date.parse(x.at)));
        end=Math.max(end,finish(x));
      }
      const u=spend.get(x);
      if (u?.input!=null && u.output!=null) tokens+=u.input+u.output;
    }
    return [ms>0 && duration(ms),tokenLabel(tokens,short)].filter(Boolean).join(' · ');
  }
  function index(data) {
    indexSpend(data);
    events = [...data.rows,...data.activity].sort(recent);
    indexCurrent(data);
    // Older runs lack event IDs in the driver log. Only accept one-to-one
    // matches for a failed command with the same name and completion time.
    const old = data.legacy ?? [];
    const matches = (x,r) => x.kind==='driver' && x.status==='error' && x.name===r.name && Math.abs(finish(x)-r.end)<=100;
    for (const r of old) {
      const candidates = events.filter(x=>matches(x,r));
      if (candidates.length!==1 || old.filter(o=>matches(candidates[0],o)).length!==1) continue;
      const x = candidates[0];
      x.diagnostic ??= r.diagnostic;
      for (const step of r.evidence ?? []) {
        const same = e=>e.name===step.name && Math.abs(e.ms-step.ms)<=2;
        const hits = data.activity.filter(e=>e.kind==='pipeline' && bad(e) && same(e) &&
          Date.parse(e.at)>=Date.parse(x.at) && finish(e)<=finish(x)+1);
        if (hits.length!==1 || r.evidence.filter(same).length!==1) continue;
        hits[0].diagnostic ??= step.diagnostic;
        hits[0].parent ??= x.id;
      }
      for (const a of data.rows) if (a.kind==='agent' && a.checkAt===r.end) a.checkId ??= x.id;
    }
    byId = new Map(events.map(x => [id(x),x]));
    const spans = new Map(events.filter(x => Number.isInteger(x.index)).map(x => [x.index,x]));
    children = new Map();
    context = new Map();
    const drivers = data.activity.filter(x=>x.kind==='driver' && x.name==='pipeline.mjs');
    for (const x of data.activity) {
      if (x.kind!=='pipeline' || !bad(x) || x.diagnostic?.issues?.length) continue;
      const candidates = x.parent ? [byId.get(x.parent)] : drivers.filter(d=>
        Date.parse(d.at)<=Date.parse(x.at) && finish(d)>=finish(x)-1);
      const command = candidates.length===1 ? candidates[0] : null;
      if (command?.diagnostic?.stage === x.name && command.diagnostic.issues?.length)
        context.set(x,'Pipeline report · '+command.diagnostic.issues[0]);
    }
    for (const x of events) {
      const parent = byId.get(x.parent) ?? spans.get(x.containerIndex ?? x.parentIndex);
      if (!parent || parent === x) continue;
      if (!children.has(parent)) children.set(parent,[]);
      children.get(parent).unshift(x);
    }
    failures = events.filter(bad);
    first = failures.filter(x => !byId.has(x.checkId)).sort((a,b) => finish(a)-finish(b))[0] ?? failures.at(-1);
    if (dialog.open && selected && byId.has(selected)) inspect(byId.get(selected), true);
  }
  let openGroup;
  function show(title, x) {
    openGroup=null;
    if (!dialog.open) opener = document.activeElement;
    selected = x && id(x);
    el('inspect-title').textContent = title;
    body.replaceChildren();
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  dialog.querySelector('button').onclick = () => dialog.close();
  // The chart opens on pointerup. Only dismiss a gesture that began on the backdrop.
  const outside = e => e.target === dialog && e.clientX < dialog.getBoundingClientRect().left;
  let startedOutside = false;
  dialog.onpointerdown = e => { startedOutside = outside(e); };
  dialog.onclick = e => { if (startedOutside && outside(e)) dialog.close(); };
  dialog.onclose = () => {
    openGroup=null;
    if (opener?.isConnected) opener.focus({preventScroll:true});
    else if (opener?.id && el(opener.id)) el(opener.id).focus({preventScroll:true});
    else if (opener?.dataset.event) {
      const target=[...document.querySelectorAll('section:not([hidden]) [data-event]')].find(b=>b.dataset.event===opener.dataset.event);
      target?.focus({preventScroll:true});
    }
    else if (selected) jump(byId.get(selected), false);
    selected = null;
  };
  // Compare completed checks only. An unrelated successful command cannot clear a failure.
  function recovered(x) {
    return bad(x) && events.some(y=>y.kind===x.kind && y.name===x.name && y.taskId===x.taskId &&
      y.status==='ok' && Date.parse(y.at)>=finish(x) && Date.parse(y.at)>Date.parse(x.at) &&
      (y.diagnostic?.stage===x.diagnostic?.stage || (x.kind==='driver' && x.name==='pipeline.mjs' && y.diagnostic?.stage==='pipeline')));
  }
  function row(parent, x, chart) {
    const button = add(parent,'button','',chart ? 'event line' : 'event stat');
    button.dataset.event = id(x);
    add(button,'time',clock(x.at)).dateTime = x.at;
    const name = mark(add(button,'span',label(x),'event-name'),x.kind);
    add(name,'small',[x.kind,owner(x) !== x.name ? owner(x) : '',x.diagnostic?.stage,x.taskId].filter(Boolean).join(' · '));
    if (reason(x)) add(name,'small',reason(x),'reason');
    if (chart && current.has(x)) add(name,'small',current.get(x),'current-task');
    if (chart) bar(button,(Date.parse(x.at)-chart.start)*100/chart.span,(x.ms || 0)*100/chart.span,
      bad(x) ? 'var(--failure)' : 'var(--'+name.dataset.origin+')');
    const timing = add(button,'span',x.ms>0 ? duration(x.ms) : '','num');
    if (x.pendingSince) timing.dataset.since=x.pendingSince;
    const usage = spend.get(x);
    const tokens = usage?.input!=null && usage.output!=null ? usage.input+usage.output : null;
    const text = tokenLabel(tokens);
    if (text) add(timing,'small',text,'event-spend');
    const passed=recovered(x);
    add(button,'span',passed?'Passed later':x.status,'tag ' + (passed?'ok':x.status));
    button.title = [clock(x.at),owner(x),label(x),reason(x)].filter(Boolean).join(' · ');
    button.onclick = () => inspect(x);
    return button;
  }
  function callList(list) {
    if (!list.length) {
      add(body,'p','No individual model calls reported yet.');
      return;
    }
    const size=c=>c.input!=null && c.output!=null ? c.input+c.output : null;
    const largest=[...list].sort((a,b)=>(size(b.call)??-1)-(size(a.call)??-1));
    const peak=largest[0];
    add(body,'h3',number(list.length)+' model '+(list.length===1?'call':'calls'));
    if (size(peak.call)>0) add(body,'p','Largest call · #'+peak.n+' · '+tokenLabel(size(peak.call)));
    add(body,'p','Cached tokens are included in input. Tools shown were requested by the model.');
    const section=add(body,'div');
    const order=add(section,'button');
    order.dataset.callOrder='true';
    const rows=add(section,'div');
    function draw() {
      order.textContent=largestFirst?'Sort by time':'Largest first';
      rows.replaceChildren();
      for (const {call:c,target,n} of largestFirst?largest:list) {
        const line=add(rows,'div',null,'model-call');
        add(line,'b',['#'+n,clock(c.at),tokenLabel(size(c))].filter(Boolean).join(' · '));
        const who=target ? [label(target),target.taskId].filter(Boolean).join(' · ') : (c.agent || 'Unknown')+' · No unique task';
        add(line,'div',[who,c.how].filter(Boolean).join(' · '));
        const reason=({stop:'Completed',tool_calls:'Tool request',length:'Length limit',error:'Error'})[c.reason];
        const description=[c.model,reason,Array.isArray(c.tools) && c.tools.join(', ')].filter(Boolean).join(' · ');
        if (description) add(line,'div',description);
        const counts=[number(c.input)+' in',number(c.output)+' out'];
        if (c.cacheRead!=null && c.input!=null && c.cacheRead<=c.input)
          counts.push(number(c.cacheRead)+' cached',number(c.input-c.cacheRead)+' uncached input');
        add(line,'div',counts.join(' · '),'call-counts');
      }
    }
    order.onclick=()=>{largestFirst=!largestFirst;draw();};
    draw();
  }
  function showCalls(since,until) {
    show(Number.isFinite(since)?'Calls without a unique task':'Model calls');
    openGroup={calls:true,since,until};
    refreshGroup();
  }
  function inspect(x, refresh = false) {
    if (!x) return;
    const scroll = dialog.scrollTop, focus = document.activeElement;
    const key = focus.dataset.event;
    const wasJump = body.contains(focus) && !key;
    show(label(x),x);
    add(body,'span',x.status,'tag ' + x.status);
    const d = x.diagnostic ?? {};
    const issues = d.issues?.length ? d.issues : [reason(x)].filter(Boolean);
    if (issues.length) {
      add(body,'h3',x.kind === 'agent' && x.diagnostic ? 'Following check' : 'What happened');
      for (const issue of issues) add(body,'p',issue,'reason');
      if (advice(x)) add(body,'p',advice(x));
    }
    const meta = add(body,'dl');
    function fact(k,v) { if (v != null && v !== '') { add(meta,'dt',k); const value = add(meta,'dd',v); if (k==='Activity') mark(value,x.kind); } }
    fact('Responsible',owner(x));
    fact('Activity',x.kind);
    if (x.checkAt) fact('Check completed',clock(x.checkAt));
    fact('Task',x.taskId);
    fact('Stage',d.stage);
    fact('Attempt',x.attempt);
    fact('Exit code',d.exit ?? x.exit);
    fact('Decision',x.decision);
    fact('Started',new Date(x.at).toLocaleString());
    fact('Finished',x.ms == null || ['waiting','running'].includes(x.status) ? null : clock(finish(x)));
    fact('Duration',duration(x.ms));
    if (current.has(x)) fact('Current task',current.get(x));
    const usage = spend.get(x);
    const since=Date.parse(x.at), until=x.pendingSince ? undefined : finish(x);
    const shared=x.kind==='agent' ? unassigned(since,until) : [];
    if (usage) {
      fact('Model calls',number(usage.calls));
      fact('Input tokens',number(usage.input));
      fact('Output tokens',number(usage.output));
    } else if (['agent','invocation'].includes(x.kind)) fact('Model usage',shared.length?'Shared activity · individual usage unknown':'No calls attributed to this event');
    fact('Timing',x.kind === 'agent' ? x.source : null);
    if (x.input) for (const k of ['brief','packet','task']) if (x.input[k] != null) fact(k,number(x.input[k]) + ' characters');
    if (d.passed?.length) {
      add(body,'h3','Passed checks');
      for (const text of d.passed) add(body,'p',text);
    }
    if (shared.length) {
      add(body,'h3','Shared activity during this task');
      add(body,'p',callActivity(shared)+'. These calls have no unique task and are excluded from this task’s totals.');
      const button=add(body,'button','View shared calls →');
      button.dataset.shared='true';
      button.onclick=()=>showCalls(since,until);
    }
    const files=taskFiles.get(x);
    if (files?.length) {
      add(body,'h3','Files modified in scope');
      for (const f of files) add(body,'div',clock(f.modified)+' · '+f.path);
    }
    if (usage) callList(usage.items);
    const related = new Set(children.get(x) ?? []);
    if (byId.has(x.parent)) related.add(byId.get(x.parent));
    if (x.kind==='agent') {
      for (const check of checksFor(x)) related.add(check);
      for (const op of events) if (op.kind==='invocation' && op.name===x.name &&
        Date.parse(op.at)>=Date.parse(x.at) && finish(op)<=finish(x)) related.add(op);
    }
    if (x.checkId && byId.has(x.checkId)) related.add(byId.get(x.checkId));
    for (const r of events) {
      if (r !== x && ((x.id && r.checkId === x.id) || (x.taskId && r.taskId === x.taskId))) related.add(r);
    }
    if (related.size) {
      add(body,'h3','Recorded steps & related attempts');
      for (const r of [...related].sort((a,b)=>recent(b,a))) row(body,r);
    } else if (!shared.length && !usage && !files?.length && ['skill','agent','invocation','decision'].includes(x.kind))
      add(body,'p','No individual steps were reported for this event.','notice');
    const locate = timelineLink(x);
    if (refresh) {
      const target = focus.dataset.shared ? body.querySelector('[data-shared]') : focus.dataset.callOrder ? body.querySelector('[data-call-order]') : wasJump ? locate : key == null ? null : [...body.querySelectorAll('[data-event]')].find(b=>b.dataset.event===key);
      target?.focus({preventScroll:true});
      dialog.scrollTop = scroll;
    }
  }
  function timelineLink(x) {
    const locate = add(body,'button','Show in timeline');
    locate.onclick = () => { opener = selected = null; dialog.close(); jump(x,true); };
    return locate;
  }
  function group(title, list, latest, stage=false) {
    if (!stage && list.length === 1) return inspect(list[0]);
    show(title);
    const keys=list.map(id);
    openGroup={stage, failures:title==='Failed commands', read:latest ?? (()=>keys.map(key=>byId.get(key)).filter(Boolean))};
    refreshGroup();
  }
  function refreshGroup() {
    if (!dialog.open || !openGroup) return;
    if (openGroup.calls) {
      const scroll=dialog.scrollTop, focus=document.activeElement.dataset.callOrder;
      body.replaceChildren();
      callList(Number.isFinite(openGroup.since) ? unassigned(openGroup.since,openGroup.until) : requests);
      if (focus) body.querySelector('[data-call-order]')?.focus({preventScroll:true});
      dialog.scrollTop=scroll;
      return;
    }
    const list=openGroup.read(), scroll=dialog.scrollTop, focus=document.activeElement.dataset.event;
    body.replaceChildren();
    if (!list.length) add(body,'p','No events recorded.');
    const groups=new Map();
    for (const x of list) {
      const key=openGroup.failures && x.diagnostic?.issues?.length
        ? JSON.stringify([x.name,x.taskId,owner(x),x.diagnostic.stage,x.diagnostic.issues,recovered(x)]) : x;
      const newer=groups.get(key)?.at(-1);
      if (newer && Date.parse(x.at)<Date.parse(newer.at) && finish(x)<=Date.parse(newer.at)) groups.get(key).push(x);
      else groups.set(newer ? x : key,[x]);
    }
    for (const [key,[x,...earlier]] of groups) {
      const button=row(body,x);
      if (earlier.length) {
        const details=add(body,'details','','prior-failures');
        const summary=add(details,'summary','Same failure · '+(earlier.length+1)+' attempts · Show earlier attempts');
        summary.dataset.event=id(earlier.at(-1))+'-earlier';
        details.open=earlier.some(a=>id(a)===focus) || !!openGroup.expanded?.has(key);
        const expanded=openGroup.expanded ??= new Set();
        details.ontoggle=()=>details.open ? expanded.add(key) : expanded.delete(key);
        if (focus===summary.dataset.event) summary.focus({preventScroll:true});
        for (const attempt of earlier) {
          const prior=row(details,attempt);
          if (prior.dataset.event===focus) prior.focus({preventScroll:true});
        }
      }
      if (button.dataset.event===focus) button.focus({preventScroll:true});
    }
    if (openGroup.stage) {
      if (list.length===1) timelineLink(list[0]);
      const value=total(list);
      if (value) add(body,'div','Step total · '+value,'step-total').title='Recorded time excluding overlaps · Attributed measurements only';
    }
    dialog.scrollTop=scroll;
  }
  function diagnostics(data,p) {
    const qa = el('qa'), box = el('diagnostics');
    const commands = data.activity.filter(x=>x.kind === 'driver');
    const failed = commands.filter(x=>x.status==='error').length;
    const interrupted = commands.filter(x=>x.status==='interrupted').length;
    const checks = events.filter(x => bad(x) || ['check','pipeline'].includes(x.kind));
    qa.replaceChildren();
    add(qa,'h2','QA & failures');
    add(qa,'p',failed + ' failed commands · '+interrupted+' interrupted commands · ' + failures.length + ' error events including related checks and retries. A single failure can appear on multiple rows.');
    if (first) add(qa,'button','First failure · ' + clock(finish(first))).onclick = () => inspect(first);
    for (const x of checks) row(qa,x);
    if (!checks.length) add(qa,'p','No checks or failures reported.');
    box.replaceChildren();
    add(box,'h2','Diagnostics');
    add(box,'p',(data.closed ? 'Run closed' : 'Run closure unconfirmed') + ' · ' + data.status + ' · Local analysis');
    const grid = add(box,'div','','diagnosis-grid');
    function card(k,x,title,text) {
      const a = add(grid,'article','','diagnosis');
      mark(add(a,'small',k),x.kind);
      add(a,'h3',title);
      add(a,'p',text);
      if (x) add(a,'button','Inspect · ' + clock(x.at)).onclick = () => inspect(x);
    }
    const stop = failures.find(x=>x.kind==='driver-error');
    if (stop) card('Driver interruption',stop,reason(stop),advice(stop));
    const latest=commands.filter(bad).sort((a,b)=>finish(b)-finish(a)).find(x=>!recovered(x));
    if (latest) card('Latest failure without a confirmed pass',latest,reason(latest),owner(latest)+' · '+advice(latest));
    else if (first) card('First observed failure · ' + clock(finish(first)),first,reason(first),recovered(first)?'A later attempt passed.':advice(first));
    const waiting = events.find(x=>x.kind==='person' && x.status==='waiting');
    if (waiting) card('Decision pending',waiting,waiting.name,advice(waiting));
    const slow = events.filter(x=>x.ms>0 && x.kind!=='person').sort((a,b)=>b.ms-a.ms)[0];
    if (slow) card('Longest recorded event',slow,label(slow)+' · '+duration(slow.ms),owner(slow)+' · Timings can overlap nested steps.');
    const retries = events.filter(x=>x.kind==='agent' && x.attempt>1);
    if (retries.length) card('Repeated work',retries[0],retries.length+' retry attempts',duration(p.metrics.retryMs)+' in retry windows'+(p.metrics.retryTokens>0?' · '+number(p.metrics.retryTokens)+' attributed tokens':''));
    for (const note of p.notes) add(box,'p',note,'notice');
    if (failures.length) {
      add(box,'h3','Failed checks & commands');
      const groups = new Map();
      const signature=x=>[x.kind,x.name,x.diagnostic?.stage,reason(x)].join('|');
      for (const x of failures.filter(x=>!byId.has(x.checkId))) {
        const key = signature(x);
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(x);
      }
      for (const [key,list] of groups) {
        const button = row(box,list[0]);
        if (list.length>1) {
          add(button.querySelector('.event-name'),'small',list.length+' occurrences · View all');
          button.onclick = () => group('Repeated failure',list,()=>failures.filter(x=>!byId.has(x.checkId) && signature(x)===key));
        }
      }
    } else add(box,'p','No failed events recorded.');
  }
  function markdown(data,p) {
    const start = new Date(data.start);
    const lines = ['# Run report · '+data.run,'',data.status+' · '+(data.closed?'Closed':'Closure unconfirmed'),
      start.toLocaleString()+' · '+Intl.DateTimeFormat().resolvedOptions().timeZone+' · '+duration(data.wallMs),
      '', '## Measurements','', 'Model tokens · '+number(p.metrics.tokens),
      ...(acuLabel(data.devin) ? ['Devin session change · '+acuLabel(data.devin,true)] : []),
      'Retry windows · '+duration(p.metrics.retryMs)+' · Attributed tokens · '+number(p.metrics.retryTokens),
      'Failed commands · '+data.activity.filter(x=>x.kind==='driver' && x.status==='error').length,
      'Interrupted commands · '+data.activity.filter(x=>x.kind==='driver' && x.status==='interrupted').length,
      'Decision wait · '+duration(p.metrics.waitMs),
      'Peak context · '+number(p.metrics.peak),
      'Error events including related checks · '+failures.length, ...p.notes.map(s=>'- '+s)];
    if (data.usage.length) {
      lines.push('', '## Usage by agent','');
      for (const u of data.usage) lines.push('- '+u.agent+' · '+number(u.calls)+' calls · '+number(u.input)+' input · '+number(u.output)+' output · '+number(u.cacheRead)+' cache reads · '+(u.attribution || 'attribution unknown'));
    }
    if (first) lines.push('','## First observed failure','',clock(finish(first))+' · '+owner(first)+' · '+reason(first),advice(first));
    lines.push('','## Execution record','','Includes nested events. Durations overlap. Times are local.','');
    for (const x of [...events].reverse()) {
      const d = x.diagnostic ?? {};
      lines.push('- '+[clock(x.at),x.kind,label(x),x.taskId,owner(x),duration(x.ms),x.status,d.stage,
        (d.exit ?? x.exit) != null ? 'exit '+(d.exit ?? x.exit) : ''].filter(Boolean).join(' · '));
      for (const issue of d.issues?.length ? d.issues : [reason(x)].filter(Boolean)) lines.push('  - '+issue);
      if (advice(x)) lines.push('  - Next step · '+advice(x));
      if (d.passed?.length) lines.push('  - Passed · '+d.passed.join(', '));
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.map(line=>line.replace(/[\r\n]/g,' ').replace(/[<>]/g,c=>c==='<'?'&lt;':'&gt;').replaceAll('[','\\[')).join('\n')],{type:'text/markdown;charset=utf-8'}));
    a.download = 'run-report.md';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  function tickGroup() {
    if (!dialog.open || !openGroup?.stage) return;
    const footer=body.querySelector('.step-total');
    if (footer) footer.textContent='Step total · '+total(openGroup.read());
  }
  return { recovered, tickGroup, mark, total, tokenLabel, acuLabel, showCalls, current, sharedActivity, duration, index, clock, id, owner, row, inspect, group, refreshGroup, diagnostics, markdown };
}
