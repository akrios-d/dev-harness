// Serialized with the report. All dynamic labels are text nodes.
export function panels(ui, compare, zip) {
  const { add, el, duration, number, bar, mark } = ui;
  const format = (key,n) => key.endsWith('Ms') ? duration(n) : number(n);
  const title = (box,name,hint) => {
    add(box,'h2',name);
    if (hint) add(box,'p',hint);
  };
  function distribution(box,entries,color='#007960',fmt=number) {
    const total = entries.reduce((sum,[,n]) => sum+n,0);
    for (const [label,n] of entries) {
      const row = add(box,'div','','measure');
      const name = add(row,'span',label);
      if (box === el('time')) mark(name, label === 'Agent window' ? 'agent' : ['Driver','QA'].includes(label) ? 'script' : 'other');
      bar(row,0,100*n/(total || 1),name.dataset.origin ? 'var(--'+name.dataset.origin+')' : color);
      add(row,'b',fmt(n),'num');
    }
  }
  function comparison(runs) {
    const box = el('compare');
    box.hidden = false;
    const header = add(box,'div','','row');
    title(header,'Compare runs');
    const upload = add(header,'input');
    upload.type = 'file';
    upload.accept = '.zip';
    upload.hidden = true;
    const button = add(header,'button','Import metrics ZIP');
    button.onclick = () => upload.click();
    const message = add(box,'small');
    message.setAttribute('role','status');
    const controls = add(box,'div','','pair');
    const choices = runs.filter(r => r.metrics);
    const picker = label => {
      const field = add(controls,'label',label);
      const select = add(field,'select');
      for (const [i,r] of choices.entries()) select.add(new Option(r.run + (r.start ? ' · ' + new Date(r.start).toLocaleString() : ''),i));
      return select;
    };
    const left = picker('Baseline'), right = picker('Candidate');
    const results = add(box,'div');
    const current = choices.findIndex(x => x.closed);
    right.selectedIndex = Math.max(0,current);
    const recent = choices[right.selectedIndex];
    const prior = choices.findIndex((x,i) => i > right.selectedIndex && x.closed && x.cohort && x.cohort === recent?.cohort);
    left.selectedIndex = prior >= 0 ? prior : right.selectedIndex === 0 && choices.length > 1 ? 1 : 0;
    function draw() {
      results.replaceChildren();
      const a = choices[left.value], b = choices[right.value];
      if (!a || !b || a === b) return add(results,'p','Select two different runs or import an anonymized summary.');
      const report = compare(a,b);
      const alerts = report.rows.filter(x => x.regression).length + Number(report.lostPass);
      add(results,'p',report.compatible ? alerts + ' regression alerts · Same benchmark · +20% or any additional errors or retries.' :
        'Exploratory comparison only. Automatic alerts require two closed runs with the same benchmark label.');
      if (report.lostPass) add(results,'b','Candidate lost PASS','tag error');
      if (!report.rows.length) add(results,'p','No shared measurements.');
      for (const r of report.rows) {
        const line = add(results,'div','','diff');
        add(line,'span',r.label);
        add(line,'span',format(r.key,r.a),'num');
        add(line,'span',format(r.key,r.b),'num');
        add(line,'b',r.percent === null ? (r.delta ? 'New' : '—') : (r.percent > 0 ? '+' : '') + r.percent + '%',
          'num ' + (r.regression ? 'tag error' : r.delta < 0 ? 'saving' : ''));
      }
    }
    upload.onchange = async () => {
      const file = upload.files[0];
      if (!file) return;
      try {
        if (file.size > 4096) throw new Error();
        const metrics = zip.decode(new Uint8Array(await file.arrayBuffer()));
        const i = choices.push({ metrics }) - 1;
        left.add(new Option('Imported metrics #' + i,i));
        left.value = i;
        message.textContent = 'Imported locally for this view only.';
        draw();
      } catch { message.textContent = 'Invalid file. Choose an unmodified Harness Insights metrics ZIP.'; }
      upload.value = '';
    };
    left.onchange = right.onchange = draw;
    draw();
  }
  function details(data, p, view) {
    const metrics = p.metrics;
    const context = el('context'), time = el('time'), diagnostics = el('diagnostics'), components = el('components');
    for (const box of [context,time,diagnostics,components]) box.replaceChildren();
    title(time,'Elapsed time','Overlapping events count once, in the order below. Agent windows can include uninstrumented waits.');
    distribution(time,Object.entries(p.times).filter(([,n]) => n),'#007960',duration);
    add(time,'p','Concurrent agents · ' + duration(p.overlap) + '   /   Retry windows · ' + duration(metrics.retryMs) + '   /   Dependency waits require explicit events.');
    const agents = data.rows.filter(r => r.kind === 'agent');
    title(time,'Agent workload','Cumulative per role. Changes are files in scope, not individual write operations.');
    for (const role of new Set(agents.map(r => r.name))) {
      const group = agents.filter(r => r.name === role);
      const row = add(time,'div','','row stat');
      mark(add(row,'b',role),'agent');
      const writes = data.writes?.find(x => x.agent === role)?.count;
      add(row,'small',group.length + ' dispatches · ' + group.filter(r => r.attempt>1).length + ' retries · ' +
        duration(group.reduce((sum,x)=>sum+(x.ms || 0),0)) + ' · Files changed in scope ' + (writes ?? '—'));
    }
    const tools = data.rows.filter(r => ['tool','invocation'].includes(r.kind));
    title(time,'Agent calls & tools',tools.length ? 'Parent role → observed operation' : 'No executor spans for tools or agent calls.');
    const parents = new Set(tools.filter(x=>x.kind === 'invocation').map(x=>x.index).filter(Number.isInteger));
    const tree = new Map(), visited = new Set();
    for (const node of tools) {
      const key = parents.has(node.parentIndex) ? node.parentIndex : null;
      if (!tree.has(key)) tree.set(key,[]);
      tree.get(key).push(node);
    }
    function branch(node, depth) {
      if (visited.has(node)) return;
      visited.add(node);
      const item = add(time,'div',node.source + ' → ' + node.name + ' · ' + duration(node.ms) + ' · ' + node.status,'tree');
      mark(item,node.kind);
      item.tabIndex = 0;
      item.setAttribute('role','button');
      item.onclick = () => view.inspect(node);
      item.onkeydown = e => { if (['Enter',' '].includes(e.key)) { e.preventDefault(); item.click(); } };
      item.style.marginLeft = Math.min(5,depth)*12 + 'px';
      if (depth < 32 && Number.isInteger(node.index)) for (const child of tree.get(node.index) ?? []) branch(child,depth+1);
    }
    for (const item of tree.get(null) ?? []) branch(item,0);
    for (const item of tools) branch(item,0);
    title(context,'Harness share of model input','Purple shows fixed harness tokens reported by the executor. The remainder includes all other input.');
    if (metrics.fixed != null) {
      const total = data.metering.reduce((n,x)=>n+x.input,0);
      add(context,'p',number(metrics.fixed) + ' of ' + number(total) + ' input tokens' + (total ? ' · ' + (100*metrics.fixed/total).toFixed(1)+'%' : ''));
    } else add(context,'p','Complete fixed-token measurements unavailable.');
    for (const [i,entry] of p.mix.entries()) {
      if (!entry) continue;
      const total = entry.fixed + entry.rest;
      add(context,'small',(i ? 'Largest input' : 'First input') + ' · ' + number(entry.fixed) + ' fixed / ' + number(total) + ' total');
      const segment = add(add(context,'div','','mix'),'span');
      segment.style.width = (100*entry.fixed/(total||1))+'%';
    }
    title(context,'Dispatch context','Brief, packet and task sizes in characters, reconstructed from available files. References can repeat across attempts.');
    if (p.inputs.length) {
      distribution(context,['brief','packet','task'].map(k => [k,p.inputs.reduce((n,r)=>n+r.input[k],0)]),'#7561c4');
      if (metrics.chars == null) add(context,'p','Some files were unavailable. Only readable sizes are shown.');
      else add(context,'p',number(metrics.chars) + ' characters · Rough estimate ≈ ' + number(Math.ceil(metrics.chars/4)) + ' tokens at 4 characters per token. Excludes hidden instructions.');
      for (const x of p.inputs) {
        const line = add(context,'div','','row stat');
        add(line,'b',x.name + ' · #' + x.attempt);
        add(line,'small','Brief ' + number(x.input.brief) + ' · Packet ' + number(x.input.packet) + ' · Task ' + number(x.input.task));
      }
    } else add(context,'p','No packet sizes recorded.');
    if (data.inventory?.duplicateChars) add(context,'p',number(data.inventory.duplicateChars) + ' characters in repeated content at snapshot time. Actual cache savings unknown.');
    title(context,'Skill inventory','Available SKILL.md files in bytes. Availability does not imply the model loaded them.');
    distribution(context,(data.inventory?.skills ?? []).map(s => [s.name + (data.rows.some(x => x.kind === 'skill' && x.name === s.name) ? ' · observed' : ''),s.bytes]));
    title(components,'Component plan','Unique selectors from the first observed screen specifications and catalog. These are planned decisions, not verified deliveries.');
    const plan = data.inventory?.components;
    if (plan) distribution(components,Object.entries(plan));
    else add(components,'p','No component plan recorded.');
    const cost = el('cost');
    if (data.screens?.length) {
      title(cost, 'Metrics by screen');
      for (const { screen, metrics } of data.screens) {
        const block = add(cost, 'details');
        add(block, 'summary', screen);
        for (const [key, value] of Object.entries(metrics)) add(block, 'p', key + ': ' + format(key, value));
      }
    }
    title(cost,'Call-level measurements','Largest input · ' + number(p.peakInput) + ' tokens   /   Peak context · ' + number(metrics.peak) +
      (p.limit ? ' of ' + number(p.limit) : ''));
    const calls = data.metering ?? [];
    add(cost,'p','Attributed retry tokens · ' + number(metrics.retryTokens) + '   /   Attempt matched for ' + calls.filter(x=>x.attempt!=null).length + ' of ' + calls.length + ' metered calls.');
    for (const agent of new Set(calls.map(x=>x.agent))) {
      const mine = calls.filter(x=>x.agent===agent);
      if (mine.some(x => x.input == null || x.output == null)) continue;
      const sum = group => group.reduce((n,x)=>n+x.input+x.output,0);
      const row = add(cost,'div','','row stat');
      mark(add(row,'b',agent),'agent');
      add(row,'small','First ' + number(sum(mine.filter(x=>x.attempt===1))) + ' · Retry ' + number(sum(mine.filter(x=>x.attempt>1))) + ' · Unassigned ' + number(sum(mine.filter(x=>!x.attempt))));
    }
    el('share').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([zip.encode(metrics)], { type:'application/zip' }));
      a.download = 'insights.zip';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    };
  }
  return { comparison, details };
}
