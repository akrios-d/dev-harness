import { flowStyles, drawFlow, flowModel } from './dashboard-flow.mjs';
import { themeStyles, themeControl } from './dashboard-theme.mjs';
import { inspector } from './dashboard-inspector.mjs';
import { styles } from './dashboard-style.mjs';
import { panels } from './dashboard-panels.mjs';
import { summaryZip } from './summary-zip.mjs';
import { summarize, profile, compare } from './insights.mjs';
// The same view runs offline and on the temporary loopback server.
export function page(data, live = false) {
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'">
<title>Run monitor · Dev Harness</title><style>${styles}${themeStyles}${flowStyles}</style>
<header><div class="brand"><b>Dev Harness</b></div>
<nav aria-label="Views"></nav><button id="theme"><svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg></button><span id="mode" role="status"></span>${!live && !data.runs ? '<a href="../../index.html">Run history</a>' : ''}</header>
<main><div class="row"><h1 id="title"></h1><span id="status"></span></div><div id="watch" hidden></div><div id="kpi" class="grid"></div>
<details id="brief" hidden><summary>Run summary</summary><div id="brief-body"></div></details>
<section id="flow" hidden></section><section id="compare" hidden></section>
<section id="cost"></section>
<section id="time" hidden></section><section id="context" hidden></section>
<section id="qa" hidden></section><section id="components" hidden></section><section id="diagnostics" hidden></section>
<section id="detail"><div class="row"><h2>Execution timeline</h2>
<select id="kind" aria-label="Activity type"><option value="">All activity</option></select>
<select id="order" aria-label="Order"><option>Newest first</option><option>Longest first</option><option>Oldest first</option></select>
<label><input id="errors" type="checkbox"> Errors only</label><button id="follow" hidden>Follow latest</button>
</div>
<div id="facets"></div><div class="origin-key"><span data-origin="agent">Agents</span><span data-origin="script">Scripts</span><span data-origin="other">Other activity</span></div><div id="volume" title="Drag to select a time range"></div><div class="row"><small id="range" aria-live="polite"></small>
<button id="clear" hidden>Reset range</button><input id="search" type="search" placeholder="Search events" aria-label="Search events"></div><p id="caption"></p><div id="rows" role="region" aria-label="Timeline events" tabindex="0"></div></section>
<div id="chart-tip" role="tooltip" hidden></div>
<dialog id="inspect" aria-labelledby="inspect-title"><div class="row"><h2 id="inspect-title"></h2><button>Close</button></div><div class="inspector-body"></div></dialog>
<footer>Local report · Script timings may overlap agent work and nested checks. Elapsed time counts each instant once.</footer></main>
<script>(${themeControl.toString()})(document.getElementById("theme"));(${render.toString()})(${json},${live},${data.runs ? summarize.toString() : "null"},${panels.toString()},${profile.toString()},${compare.toString()},${summaryZip.toString()},${data.runs ? "null" : inspector.toString()},${data.runs ? "null,null" : [drawFlow,flowModel].join(",")})</script></html>`;
}

function render(initial, live, summarize, panels, profile, compare, summaryZip, inspector, drawFlow, flowModel) {
  const el = id => document.getElementById(id);
  const number = n => n == null ? 'Unavailable' : n.toLocaleString('en-US');
  const duration = ms => ms == null ? '—' : ms < 1000 ? Math.round(ms) + ' ms' : ms < 60000 ? (ms / 1000).toFixed(1) + ' s' : Math.floor(ms / 60000) + 'm ' + Math.floor(ms % 60000 / 1000) + 's';
  const add = (parent, tag, value, cls) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    parent.append(node);
    return node;
  };
  function origin(kind) {
    if (['agent','invocation'].includes(kind)) return 'agent';
    if (['script','driver','driver-error','decision','pipeline','check'].includes(kind)) return 'script';
    return 'other';
  }
  function mark(node,kind) {
    node.dataset.origin = origin(kind);
    return node;
  }
  function bar(parent, start, width, color) {
    const track = add(parent,'div','','track');
    const strip = add(track,'div');
    if (!width && parent.classList.contains('line')) strip.style.minWidth = '2px';
    Object.assign(strip.style, { left: Math.min(99, Math.max(0, start)) + '%', width: Math.max(0, width) + '%', background: color });
  }
  const paths = {
    markdown:'M5 2h9l5 5v15H5zM14 2v6h5M8.5 17v-6l3.5 4 3.5-4v6',
    share:'M4 4h16v5H4zM5 9v12h14V9M10 13h4',
    export:'M3 4h18v16H3zM3 10h18M3 15h18M9 10v10M15 10v10',
    Overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    History:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
    Compare:'M4 6h16l-4-4M20 18H4l4 4M20 6l-4 4M4 18l4-4',
    Timeline:'M4 5h12M8 12h12M4 19h8',
    Flow:'M4 3h7v6H4zM13 15h7v6h-7zM7 9v9h6',
    Execution:'M2 12h5l3-9 4 18 3-9h5',
    Context:'m3 7 9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
    'Tokens':'M3 7a9 4 0 1 0 18 0 9 4 0 1 0-18 0M3 7v10a9 4 0 0 0 18 0V7M3 12a9 4 0 0 0 18 0',
    Components:'M3 4h7v7H3zM14 14h7v7h-7zM14 7h7m-3.5-3.5v7M3 17h7m-3.5-3.5v7',
    'QA & failures':'m12 2 8 4v6q0 6-8 10-8-4-8-10V6zM8 12l3 3 5-6',
    Diagnostics:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M10 7v4M10 13v.1',
    Retry:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  };
  function icon(parent,name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path = document.createElementNS(svg.namespaceURI,'path');
    for (const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linejoin':'round','stroke-linecap':'round','aria-hidden':'true'})) svg.setAttribute(k,v);
    path.setAttribute('d',paths[name]);
    svg.append(path);
    parent.prepend(svg);
  }
  function card(label, value, hint) {
    const box = add(el('kpi'), 'article');
    icon(box,(initial.runs ? ['QA & failures','History','Retry','Tokens'] : ['History','Retry','Tokens','QA & failures'])[box.parentNode.children.length-1]);
    add(box, 'small', label);
    add(box, 'strong', value);
    add(box, 'small', hint);
    return box;
  }
  const cost = el('cost');
  const panel = panels({ add, el, duration, number, bar, mark },compare,summaryZip());
  function navigation(groups) {
    const nav = document.querySelector('nav');
    nav.dataset.caption = initial.runs ? 'Workspace' : 'Run inspector';
    for (const [label,ids] of Object.entries(groups)) {
      const button = add(nav,'button',label);
      icon(button,label);
      button.onclick = event => {
        for (const id of Object.values(groups).flat()) el(id).hidden = !ids.includes(id);
        for (const b of nav.children) b.setAttribute('aria-pressed',String(b===button));
        if (event.isTrusted && !initial.runs) {
          const section=el(ids[0]);
          if (section.getBoundingClientRect().top > innerHeight/2) {
            section.tabIndex=-1;
            section.focus({preventScroll:true});
            section.scrollIntoView({block:'start'});
          }
        }
      };
    }
    nav.firstChild.click();
  }
  el('mode').textContent = live ? 'Connecting' : 'Offline report';
  if (!initial.runs && initial.exports) {
    const links = add(el('mode').parentNode, 'span');
    for (const [name, file] of [['Markdown', 'resume-task-log.md'], ['JSON', 'resume-task-log.json']]) {
      add(links, 'a', name).href = initial.exports + '/' + file;
    }
  }
  if (!initial.runs && initial.comparison) panel.comparison(initial.comparison);
  if (initial.runs) {
    el('title').textContent = 'Harness Insights';
    el('detail').hidden = true;
    const select = (parent, label, options) => {
      const box = add(parent, 'select');
      box.setAttribute('aria-label', label);
      for (const [value,text] of options) add(box, 'option', text).value = value;
      return box;
    };
    const range = select(el('title').parentNode, 'Run window', [['10','Latest 10'],['30','Latest 30'],['0','All runs']]);
    range.value = '30';
    const head = add(cost, 'div', '', 'row');
    add(head, 'h2', 'Where to investigate');
    const order = select(head, 'Rank activity', [['affected','Runs with errors'],['retries','Agent retries'],['ms','Total time']]);
    const caption = add(cost, 'p');
    const chart = add(cost, 'div');
    const list = add(cost.parentNode, 'section');
    cost.after(list);
    list.id = 'history';
    panel.comparison(initial.runs);
    const overview = add(list.parentNode,'div');
    overview.id = 'overview';
    list.before(overview);
    const trend = add(overview,'section');
    trend.id = 'trend';
    overview.append(cost);
    navigation({ Overview:['cost','trend','history'], History:['history'], Compare:['compare'] });
    const listHead = add(list, 'div', '', 'row');
    const heading = add(listHead, 'h2');
    const reset = add(listHead, 'button', 'Clear filter');
    const links = add(list, 'div');
    const refreshTrend = titleTrend();
    function titleTrend() {
      const head = add(trend,'div','','row');
      add(head,'h2','Performance history');
      const metric = select(head,'Trend metric',[['wallMs','Duration'],['tokens','Tokens'],['retries','Retries'],['chars','Dispatch characters'],['errors','Error events']]);
      const legend = add(trend,'div','','legend');
      add(legend,'span','Pass');
      add(legend,'span','Other outcomes');
      const graph = add(trend,'div','','trend');
      const hint = add(trend,'p');
      hint.setAttribute('role','status');
      metric.onchange = () => {
        graph.replaceChildren();
        const all = initial.runs.slice(0,+range.value||undefined).filter(r => r.closed && Number.isFinite(r.metrics?.[metric.value])).slice(0,30).reverse();
        const max = Math.max(1,...all.map(r => r.metrics[metric.value]));
        const summary = all.length + ' measured runs · Last 30 at most · Oldest to newest';
        graph.onmouseleave = () => { hint.textContent = summary; };
        for (const r of all) {
          const n = r.metrics[metric.value];
          const a = add(graph,'a');
          if (r.status !== 'PASS') a.className = 'bad';
          a.style.height = Math.max(2,n*100/max)+'%';
          a.href = r.path + '/index.html';
          a.title = r.run + ' · ' + r.status + ' · ' + (metric.value === 'wallMs' ? duration(n) : number(n));
          a.setAttribute('aria-label',a.title);
          a.onfocus = a.onmouseenter = () => { hint.textContent = a.title; };
        }
        hint.textContent = summary;
      };
      return metric.onchange;
    }
    const search = add(listHead,'input');
    search.type = 'search';
    search.placeholder = 'Find a run';
    search.setAttribute('aria-label','Find a run');
    search.oninput = () => redraw();
    const flags = new Map(), latest = new Map();
    for (const r of [...initial.runs].reverse()) if (r.closed && r.cohort) {
      const diff = compare(latest.get(r.cohort),r);
      const issues = diff.rows.filter(x => x.regression).map(x => x.label);
      if (diff.lostPass) issues.push('Lost PASS');
      if (issues.length) flags.set(r,issues.join(', '));
      latest.set(r.cohort,r);
    }
    let focus = '';
    function redraw() {
      const runs = initial.runs.slice(0, +range.value || undefined);
      refreshTrend();
      const s = summarize(runs);
      el('kpi').replaceChildren();
      card('Pass rate', s.closed ? Math.round(100*s.passed/s.closed) + '%' : '—', s.passed + ' of ' + s.closed + ' closed runs');
      card('Median duration', duration(s.median), 'Closed runs · wall time');
      card('Runs with retries', s.covered ? s.retried : '—', s.covered + ' with activity data');
      card('Tokens observed', number(s.tokens), s.measured + ' of ' + runs.length + ' runs metered');
      const metric = order.value;
      const ranked = s.stages.filter(x => x[metric] > 0).sort((a,b) => b[metric]-a[metric] || a.label.localeCompare(b.label)).slice(0,8);
      caption.textContent = !s.covered ? 'No stage data in this window. New runs will appear here.' :
        !ranked.length ? 'No matching activity in the recorded runs.' :
        ({ affected: 'Includes recovered errors. Each run counts once per activity.', retries: 'Each dispatch after the first attempt counts once.', ms: 'Activities can overlap. Totals are cumulative.' })[metric] + ' Select a bar to filter history.';
      chart.replaceChildren();
      for (const x of ranked) {
        const row = add(chart, 'button', '', 'rank');
        row.setAttribute('aria-pressed', String(x.label === focus));
        const label = mark(add(row, 'span', x.label),x.label.split(' ')[0]);
        bar(row, 0, 100*x[metric]/ranked[0][metric], metric === 'affected' ? 'var(--failure)' : 'var(--'+label.dataset.origin+')');
        add(row, 'b', metric === 'ms' ? duration(x.ms) : x[metric], 'num');
        row.onclick = () => { focus = focus === x.label ? '' : x.label; redraw(); chart.children[ranked.indexOf(x)].focus(); };
      }
      const visible = runs.filter(r => (r.run+' '+r.status+' '+(flags.has(r)?'regression':'')).toLowerCase().includes(search.value.trim().toLowerCase())).filter(r => !focus || r.signals?.some(x => x.label === focus && x[metric === 'affected' ? 'errors' : metric] > 0));
      reset.hidden = !focus;
      heading.textContent = 'Run history · ' + visible.length + (focus ? ' · ' + focus : '');
      links.replaceChildren();
      for (const r of visible) {
        const row = add(links, 'div', '', 'line');
        const name = add(row,'div');
        add(name,'a',r.run).href = r.path + '/index.html';
        if (flags.has(r)) {
          const info = add(name,'span','Regression · ' + flags.get(r),'flag');
          info.title = 'Compared with the previous closed run in this benchmark';
        }
        add(row,'small',new Date(r.start).toLocaleString());
        add(row,'small',r.tokens == null ? 'Unmetered' : number(r.tokens)+' tokens');
        add(row, 'span', duration(r.wallMs),'runtime');
        add(row, 'span', r.status, 'tag ' + (/FAIL|BLOCKED|error/.test(r.status) ? 'error' : ''));
      }
    }
    range.onchange = order.onchange = reset.onclick = () => { focus = ''; redraw(); };
    redraw();
    return;
  }
  const exports = add(el('title').parentNode,'div');
  exports.id = 'exports';
  exports.setAttribute('role','group');
  exports.setAttribute('aria-label','Export');
  function format(id,label) {
    const button = add(exports,'button');
    button.id = id;
    button.setAttribute('aria-label',label);
    icon(button,id);
    return button;
  }
  const markdown = format('markdown','Export run report · Markdown');
  format('share','Export metrics · ZIP');
  const csvOption = format('export','Export timeline · CSV');
  navigation({ Timeline:['detail'], Flow:['flow'], Execution:['time'], Context:['context'], 'Tokens':['cost'], Components:['components'], 'QA & failures':['qa'], Diagnostics:['diagnostics'] });
  let data, rows, slice, anchor, buckets = [], following = true;
  const list = el('rows'), tip = el('chart-tip');
  const view = inspector({add,el,duration,number,bar,jump,mark});
  let acuMode=false;
  try { acuMode=localStorage.getItem('harness.usage.unit')==='acu'; } catch {}
  const unit=add(el('status').parentElement,'button');
  exports.before(unit);
  unit.id='usage-unit';
  unit.onclick=()=>{
    acuMode=!acuMode;
    try { localStorage.setItem('harness.usage.unit',acuMode?'acu':'tokens'); } catch {}
    update(data);
  };
  const findRow = key => [...list.children].find(r=>r.dataset.event === key);
  function jump(x, reset) {
    if (!x) return;
    if (reset) {
      setFollow(false);
      el('flow').querySelector('.map-tools button[aria-label="Exit expanded graph"]')?.click();
      document.querySelector('nav button').click();
      if (!findRow(view.id(x))) {
        if (!buckets.some(b=>b.events.some(e=>view.id(e)===view.id(x)))) {
          el('search').value = el('kind').value = '';
          el('errors').checked = false;
        }
        slice = null;
        timeline();
      }
    }
    const target = findRow(view.id(x));
    if (reset) target?.scrollIntoView({block:'center'});
    target?.focus({preventScroll:true});
  }
  const follow = el('follow');
  function setFollow(on) {
    following = on;
    follow.hidden = !live || data?.closed || el('order').selectedIndex !== 0;
    follow.textContent = on ? 'Following latest' : 'Follow latest ↑';
    follow.setAttribute('aria-pressed',String(on));
  }
  follow.onclick = () => { if (!following) list.scrollTop = 0; setFollow(!following); };
  list.onscroll = () => { if (list.scrollTop > 2 && following) setFollow(false); };
  function openBin(i) {
    const matches = buckets[i]?.events ?? [];
    if (!matches.length) return;
    tip.hidden = true;
    jump(matches[0],true);
    view.group('Events · '+view.clock(matches.at(-1).at),matches);
  }
  const volume = el('volume'), count = 48;
  const index = e => Math.max(0,Math.min(count-1,Math.floor(count*(e.clientX-volume.getBoundingClientRect().left)/volume.clientWidth)));
  volume.onpointerdown = e => { if (!e.isPrimary || e.button !== 0 || anchor != null) return; anchor = index(e); volume.setPointerCapture(e.pointerId); };
  volume.onpointermove = e => {
    const i = index(e);
    if (anchor == null) {
      const group = buckets[i]?.events ?? [];
      for (const [j,node] of [...volume.children].entries()) node.classList.toggle('active',i===j && !!group.length);
      tip.hidden = !group.length;
      if (group.length) {
        tip.textContent = group.slice(0,4).map(x=>view.clock(x.at)+' · '+view.owner(x)+' · '+x.name+' · '+x.status).join('\n') +
          (group.length>4 ? '\n+'+(group.length-4)+' more' : '');
        tip.style.left = Math.max(8, Math.min(innerWidth-tip.offsetWidth-12,e.clientX+10))+'px';
        tip.style.top = Math.max(8,e.clientY-tip.offsetHeight-12)+'px';
      }
      return;
    }
    if (!e.isPrimary) return;
    tip.hidden = true;
    slice = [Math.min(anchor,i),Math.max(anchor,i)];
    timeline();
  };
  volume.onpointerleave = () => { tip.hidden = true; volume.querySelector('.active')?.classList.remove('active'); };
  volume.onpointerup = e => {
    if (!e.isPrimary || anchor == null) return;
    if (anchor === index(e)) openBin(anchor);
    else volume.onpointermove(e);
    anchor = null;
  };
  volume.onpointercancel = volume.onlostpointercapture = e => { if (e.isPrimary) anchor = null; };
  volume.tabIndex = 0;
  volume.setAttribute('role','group');
  volume.setAttribute('aria-label','Event starts. Use arrow keys to select a bin, Shift to extend, Enter to inspect and Escape to reset.');
  volume.onkeydown = e => {
    if (e.key === 'Enter' && slice) { e.preventDefault(); openBin(slice[0]); return; }
    if (e.key === 'Escape') { slice = null; timeline(); return; }
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const right = e.key === 'ArrowRight';
    const i = !slice ? (right ? 0 : count-1) : right ? Math.min(count-1,slice[1]+1) : Math.max(0,slice[0]-1);
    slice = slice && e.shiftKey ? [Math.min(i,slice[0]),Math.max(i,slice[1])] : [i,i];
    timeline();
  };
  volume.ondblclick = el('clear').onclick = () => { slice = null; timeline(); };
  el('search').oninput = () => timeline();
  function timeline(refresh = false) {
    const all = [...data.rows, ...data.activity];
    const facets = el('facets'), kind = el('kind');
    const active = facets.contains(document.activeElement) && document.activeElement.dataset.kind;
    const counts = new Map([['',all.length]]);
    for (const x of all) counts.set(x.kind,(counts.get(x.kind) || 0)+1);
    facets.replaceChildren();
    for (const [key,total] of counts) {
      const button = add(facets,'button',(key || 'All')+' · '+total);
      button.dataset.kind = key;
      if (key) mark(button,key);
      button.setAttribute('aria-pressed',String(kind.value === key));
      button.onclick = () => { kind.value = kind.value === key ? '' : key; timeline(); };
      if (active === key) button.focus({preventScroll:true});
    }
    rows = all.filter(x => (!el('kind').value || x.kind === el('kind').value) && (!el('errors').checked || ['error','interrupted'].includes(x.status)));
    rows.sort((a,b) => el('order').selectedIndex === 1 ? (b.ms || 0) - (a.ms || 0) : (el('order').selectedIndex === 2 ? 1 : -1)*(Date.parse(a.at) - Date.parse(b.at)));
    const start = all.reduce((n,x) => Math.min(n,Date.parse(x.at)),Date.parse(data.start || all[0]?.at || 0));
    const span = all.reduce((n,x)=> Math.max(n,Date.parse(x.at)-start+(x.ms || 0)),Math.max(1,data.wallMs || 0));
    const bin = x => Math.max(0,Math.min(count-1,Math.floor((Date.parse(x.at)-start)*count/span)));
    const bins = buckets = Array.from({length:count},()=>({total:0,events:[]}));
    const query = el('search').value.toLowerCase().trim();
    rows = rows.filter(x =>
      [x.kind,x.name,x.status,x.taskId,view.owner(x),view.clock(x.at),x.diagnostic?.stage,...(x.diagnostic?.issues ?? [])].join(' ').toLowerCase().includes(query));
    for (const x of rows) {
      const b = bins[bin(x)];
      if (b) { b.events.push(x); b.total++; }
    }
    const max = Math.max(1,...bins.map(b=>b.total));
    volume.replaceChildren();
    for (const [i,b] of bins.entries()) {
      b.events.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
      const node = add(volume,'span');
      node.style.height = b.total ? Math.max(3,100*b.total/max)+'%' : '0';
      const counts = { agent:0, script:0, other:0, failure:0 };
      for (const x of b.events) counts[['error','interrupted'].includes(x.status) ? 'failure' : origin(x.kind)]++;
      for (const [type,n] of Object.entries(counts)) {
        if (!n) continue;
        const segment = add(node,'i');
        segment.style.flex = String(n);
        segment.style.background = 'var(--'+type+')';
      }
      if (slice && (i<slice[0] || i>slice[1])) node.style.opacity = '.15';
    }
    el('clear').hidden = !slice;
    el('range').textContent = slice ? 'Starts between ' + view.clock(start+span*slice[0]/count) + ' and ' + view.clock(start+span*(slice[1]+1)/count) :
      view.clock(start)+' – '+view.clock(start+span)+' · Event starts · Click to inspect · Drag to filter · Red indicates errors';
    if (slice) rows = rows.filter(x => bin(x) >= slice[0] && bin(x) <= slice[1]);
    csvOption.setAttribute('aria-label','Export timeline · CSV · ' + rows.length + ' of ' + all.length + ' events');
    el('caption').textContent = rows.length + ' of ' + all.length + ' events · ' + (rows.length ? new Date(start).toLocaleString() + ' · ' + duration(span) : 'No matching activity');
    const pinned = refresh === true && !following && list.offsetHeight > 0 ?
      [...list.children].find(n => n.getBoundingClientRect().bottom > list.getBoundingClientRect().top) : null;
    const top = pinned?.getBoundingClientRect().top;
    const focused = list.contains(document.activeElement) && document.activeElement.dataset.event;
    list.replaceChildren();
    for (const x of rows) view.row(list,x,{start,span});
    if (pinned) {
      const updated = findRow(pinned.dataset.event);
      if (updated) list.scrollTop += updated.getBoundingClientRect().top - top;
    } else if (following || refresh !== true) list.scrollTop = 0;
    if (focused) findRow(focused)?.focus({preventScroll:true});
    setFollow(following);
  }
  let lastActivity=0, lastChart=0, connected=live;
  function tick() {
    if (!connected || !data?.monitor || data.monitor.newer || data.closed || data.status==='error') return;
    const now=Date.now();
    for (const node of document.querySelectorAll('[data-since]')) {
      const ms=now-Date.parse(node.dataset.since);
      if (ms<0) continue;
      if (node.firstChild?.nodeType===3) node.firstChild.nodeValue=duration(ms);
      else node.prepend(duration(ms));
    }
    if (now-lastChart>=10000 && !document.hidden && !el('detail').hidden && anchor==null && !slice && data.start) {
      lastChart=now;
      data.wallMs=Math.max(data.wallMs||0,now-Date.parse(data.start));
      for (const x of [...data.rows,...data.activity]) if (x.pendingSince) x.ms=Math.max(0,now-Date.parse(x.at));
      timeline(true);
    }
    el('flow').tick?.();
    view.tickGroup();
    if (el('brief').open) for (const node of el('brief-body').querySelectorAll('span')) node.refresh?.();
    const age=el('age');
    if (age && lastActivity) {
      const idle=Math.max(0,now-lastActivity);
      age.textContent=(idle>=120000?'No recorded activity for ':'Last activity ')+duration(idle)+(idle>=120000?'':' ago');
      age.classList.toggle('quiet',idle>=120000);
    }
  }
  function watch(d) {
    const box=el('watch'), monitor=d.monitor;
    if (!live || !monitor) return;
    const {project,newer,files,changedAt}=monitor;
    const open=box.querySelector('details')?.open;
    box.replaceChildren();
    box.hidden=false;
    if (project) add(box,'b',project);
    if (newer) {
      const link=add(box,'a','Open newer run · '+newer.run);
      link.href=newer.url;
      link.rel='noreferrer';
    }
    if (newer || d.closed || d.status==='error') return;
    lastActivity=changedAt || 0;
    for (const file of files??[]) if (file.modified>=Date.parse(d.start)) lastActivity=Math.max(lastActivity,file.modified);
    for (const x of [...d.rows,...d.activity]) {
      const active=x.status==='running' || (x.status==='waiting' && ['person','agent'].includes(x.kind));
      if (active && (x.source!=='subagent hooks' || x.hookActive)) {
        x.pendingSince=x.at;
        x.ms=Math.max(0,Date.now()-Date.parse(x.at));
      }
      lastActivity=Math.max(lastActivity,(Date.parse(x.at)||0)+(active && x.hookActive!==false?0:x.ms||0));
    }
    for (const c of d.metering??[]) if (Number.isFinite(c.at)) lastActivity=Math.max(lastActivity,c.at);
    if (d.start && Number.isFinite(Date.parse(d.start))) d.wallMs=Math.max(d.wallMs||0,Date.now()-Date.parse(d.start));
    const pending=d.rows.filter(x=>x.kind==='agent' && x.pendingSince);
    if (d.rows.some(x=>x.kind==='person' && x.pendingSince)) add(box,'span','Waiting for a decision');
    if (pending.length) {
      add(box,'span',pending.length===1?'1 pending task':pending.length+' pending tasks');
      if (pending.length>1) add(box,'span','Shared dispatch · execution order unconfirmed');
    }
    add(box,'span').id='age';
    if (files?.length) {
      const details=add(box,'details');
      details.open=!!open;
      const lines=files.reduce((n,f)=>n+f.plus,0);
      add(details,'summary',files.length+(files.length===1?' source file':' source files')+(files[0].recent?' modified since start':' vs HEAD')+(Number.isFinite(lines)?' · +'+lines+' −'+files.reduce((n,f)=>n+f.minus,0):''));
      add(details,'small',files[0].recent?'Based on modification times. Git comparison unavailable.':'Project changes include pre-existing edits. Scope indicates ownership, not validation.');
      for (const f of files) add(details,'div',[f.path,f.task,f.plus==null?'':'+'+f.plus+' −'+f.minus].filter(Boolean).join(' · '));
    }
    if (files===null) add(box,'span','Source changes unavailable');
  }
  function progress(d) {
    if (!live || !d.monitor || d.monitor.newer || d.closed || d.status==='error') return;
    const installs=d.activity.filter(x=>x.kind==='driver' && x.status==='running' && x.name.startsWith('Install '));
    const pending=[...installs,...d.rows.filter(x=>x.kind==='agent' && x.pendingSince)];
    if (!pending.length) return;
    const strip=add(el('watch'),'div',null,'active-tasks');
    for (const x of pending) {
      const button=add(strip,'button');
      button.dataset.event=view.id(x);
      const heading=add(button,'b',installs.includes(x) ? 'Setup' : [x.name,x.taskId].filter(Boolean).join(' · '));
      add(heading,'time',duration(x.ms)).dataset.since=x.at;
      add(button,'span',view.current.get(x));
      button.onclick=()=>view.inspect(x);
    }
    if (installs.length) return;
    const since=Math.min(...pending.map(x=>Date.parse(x.at)));
    const shared=view.sharedActivity(since);
    if (shared) {
      const button=add(el('watch'),'button','Shared activity · '+shared+' →','shared-calls');
      button.id='shared-calls';
      button.onclick=()=>view.showCalls(since);
    }
  }
  function update(d) {
    const focus=document.activeElement;
    const scope=focus.closest('#qa,#diagnostics,#kpi,#brief-body,#watch');
    watch(d);
    data = d;
    view.index(d);
    progress(d);

    const flow=flowModel(d);
    const pending=d.rows.filter(x=>x.kind==='agent' && x.status==='waiting');
    const stage=flow.active.size ? flow.current : pending.length ? [...new Set(pending.map(view.owner))].join(' + ') : flow.current;
    el('title').textContent = d.setup ? 'Project setup' : d.closed ? 'Run report' : (live && !d.monitor?.newer ? 'Current step' : 'Last recorded step')+' · '+stage;
    el('status').className = 'tag ' + (/FAIL|BLOCKED|error/.test(d.status) ? 'error' : '');
    el('status').textContent = ({dispatch:pending.length>1?'Awaiting '+pending.length+' task returns':'Awaiting agent',ask:'Decision needed',decide:'Decision needed'})[d.status] ?? d.status;
    el('kpi').replaceChildren();
    const sum = k => d.usage.length && d.usage.every(x => Number.isFinite(x[k])) ? d.usage.reduce((a,x) => a + x[k], 0) : null;
    const analysis = profile(d), m=analysis.metrics, tokens=m.tokens;
    unit.hidden=!(d.devin || d.devinStatus || d.usage.length || d.metering?.length);
    unit.textContent=acuMode?'Show tokens':'Show ACUs';
    const spendLabel=acuMode ? view.acuLabel(d.devin,true) || 'ACUs unavailable' : view.tokenLabel(tokens);
    drawFlow(el('flow'),d,view,add,flowModel,m,spendLabel);
    const failures = d.activity.filter(x => x.kind === 'driver' && x.status === 'error');
    const countLabel=(n,label)=>number(n)+' '+label+(n===1?'':'s');
    const tasks=countLabel(d.dispatches ?? d.rows.filter(x=>x.kind==='agent').length,'agent task');
    const elapsed=card('Elapsed', duration(d.wallMs),m.waitMs ? duration(m.waitMs)+' waiting for decisions' : tasks);
    if (d.monitor && !d.closed && d.start) elapsed.querySelector('strong').dataset.since=d.start;
    const repeat=d.rows.filter(x=>x.kind==='agent' && x.attempt>1).length;
    card('Retry time',duration(m.retryMs),countLabel(repeat,'repeat attempt')+(m.retryTokens>0?' · '+number(m.retryTokens)+' tokens':''));
    const sessionHint = ({
      noDatabase:'Devin database not found. Open a local session in this project.',
      noSQLite:'Node cannot read SQLite. Use a Node version with node:sqlite.',
      unreadable:'Devin database unavailable. Check access and CLI compatibility.',
      missingSession:'The selected Devin session is unavailable.',
      ambiguous:'Multiple Devin sessions. Keep one active for this project or select its ID.',
      noSession:'No active Devin session found for this project.',
      noMetrics:'This Devin database lacks request metrics.',
      connected:'Devin connected',
      selected:'Devin connected'
    })[d.devinStatus];
    const linked=['connected','selected'].includes(d.devinStatus);
    const explanation=linked ? sessionHint+(d.closed?' · No measured calls in this run':' · Waiting for completed requests') : sessionHint;
    const acu=view.acuLabel(d.devin);
    const calls=countLabel(sum('calls'),'model call');
    let usageCard;
    if (acuMode) {
      const hint=acu ? [view.tokenLabel(tokens),tokens!=null && calls].filter(Boolean).join(' · ') :
        linked || d.devin ? (d.devin?.acu===0?'No ACU increase reported':'ACU counter unavailable') : sessionHint || 'Requires Devin session data';
      usageCard=card(d.devin?.partial?'Devin · since connection':'Devin · this run',acu || '—',hint || 'Session usage');
    } else {
      const hint=tokens==null ? (d.usage.length ? 'Incomplete counts' : explanation || 'No tokens reported') :
        calls+(linked?' · Devin':'');
      usageCard=card('Model tokens',tokens==null?'—':number(tokens),hint);
    }
    const inspectCalls=add(usageCard,'button','View model calls →');
    inspectCalls.id='view-calls';
    inspectCalls.onclick=view.showCalls;
    const resolved = failures.filter(x=>view.recovered(x)).length;
    const box = card('Failed commands', failures.length, failures.length ? resolved+' passed later · '+(failures.length-resolved)+' unconfirmed' : 'No failures recorded');
    const failed = add(box,'button','View failures (' + failures.length + ') →');
    failed.id = 'failed';
    failed.disabled = !failures.length;
    failed.onclick = () => view.group('Failed commands',failures.slice().reverse(),()=>data.activity.filter(e=>e.kind==='driver' && e.status==='error').reverse());
    const brief=el('brief'), body=el('brief-body');
    brief.hidden=false;
    brief.querySelector('summary').textContent='Run summary · '+(d.run || 'Opening run');
    body.replaceChildren();
    const steps=flow.nodes.filter(n=>n.list.length);
    for (const step of steps) {
      const row=add(body,'button','','stage-row');
      row.id='summary-'+step.key;
      row.dataset.state=step.status;
      add(row,'b',step.label);
      add(row,'span',step.status,'stage-status');
      const measured=add(row,'span',view.total(step.list));
      if(step.list.some(x=>x.pendingSince)) measured.refresh=()=>{measured.textContent=view.total(step.list);};
      row.onclick=()=>view.group(step.label,step.list,()=>flowModel(data).nodes.find(n=>n.key===step.key)?.list??[],true);
    }
    const summaryTotal=add(body,'div','','stage-row');
    add(summaryTotal,'b','Run total');
    const runTime=add(summaryTotal,'span',duration(d.wallMs));
    if (d.monitor && !d.closed && d.start) runTime.dataset.since=d.start;
    add(summaryTotal,'span',spendLabel);
    if (acuMode) add(body,'p','ACUs measure the change in the Devin session counter, including other work in the same chat. Individual steps and calls show tokens.');
    const checks=d.activity.filter(x=>['check','pipeline'].includes(x.kind));
    const tools=d.rows.filter(x=>x.kind==='tool');
    add(body,'p',[d.calls!=null && countLabel(d.calls,'driver call'),tasks,countLabel(checks.length,'QA step'),
      tools.length && countLabel(tools.length,'tool call'),m.peak!=null && 'Peak context '+number(m.peak)].filter(Boolean).join(' · '));
    if (steps.length) add(body,'p','Steps can overlap. Elapsed time counts each moment once. Only tokens linked to a step appear beside it.');
    if (tokens==null) add(body,'p','Token counts require a usage import for the selected run.');
    tick();
    markdown.onclick = () => view.markdown(d,analysis);
    cost.replaceChildren();
    add(cost, 'h2', 'Token usage by agent');
    add(cost, 'p', tokens == null ? explanation || 'Complete usage unavailable. Dispatches alone do not measure tokens.' :
      number(sum('input')) + ' input · ' + number(sum('output')) + ' output');
    const meteredCalls = d.metering ?? [];
    if (tokens != null && meteredCalls.length && meteredCalls.every(c => Number.isFinite(c.cacheRead) && c.cacheRead >= 0 && c.cacheRead <= c.input)
        && meteredCalls.reduce((n,c)=>n+c.input,0) === sum('input')) {
      const cached = meteredCalls.reduce((n,c)=>n+c.cacheRead,0);
      const reads = meteredCalls.filter(c=>c.tools?.some(t=>['read','grep','search','glob','list_files'].includes(t))).length;
      add(cost,'p',number(cached)+' cached · '+number(sum('input')-cached)+' uncached input · Cache is included in input.');
      if (reads) add(cost,'p',reads+' of '+meteredCalls.length+' calls requested a read or search.');
    }
    for (const x of tokens == null ? [] : d.usage) {
      const row = add(cost, 'div', '', 'line');
      const name = mark(add(row, 'div', x.agent),'agent');
      add(name, 'small', (x.attribution === 'inferred' ? 'Inferred role · ' : '') + (x.how ?? []).join(', '));
      bar(row, 0, (x.input + x.output) * 100 / (tokens || 1), 'var(--agent)');
      add(row, 'span', number(x.input + x.output), 'num');
      add(row, 'small', x.calls + ' calls');
      row.title = x.input + ' input · ' + x.output + ' output';
    }
    for (const x of [...d.rows, ...d.activity]) {
      if (![...el('kind').options].some(o => o.value === x.kind)) el('kind').add(new Option(x.kind, x.kind));
    }
    panel.details(d, analysis, view);
    view.diagnostics(d,analysis);
    timeline(true);
    view.refreshGroup();
    if (scope && !focus.isConnected) {
      const match=[...scope.querySelectorAll('button')].find(b=>focus.dataset.event ?
        b.dataset.event===focus.dataset.event : focus.id ? b.id===focus.id : b.textContent===focus.textContent);
      match?.focus({preventScroll:true});
    }
  }
  el('errors').onchange = el('kind').onchange = el('order').onchange = () => timeline();
  el('export').onclick = () => {
    const csv = ['time,kind,name,ms,status', ...rows.map(x => [x.at,x.kind,x.name,x.ms,x.status].map(v =>
      '"' + String(v ?? '').replace(/^[=+@-]/, "'$&").replaceAll('"','""') + '"').join(','))].join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = 'timeline.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  update(initial);
  if (live) {
    setInterval(tick,1000);
    const events = new EventSource('events');
    events.onerror = () => { connected=false; el('mode').dataset.live = 'false'; el('mode').textContent = 'Disconnected'; };
    events.onmessage = event => {
      connected=true;
      const next=JSON.parse(event.data);
      if (next.setup && next.monitor?.newer) {
        events.close();
        window.location.replace(next.monitor.newer.url);
        return;
      }
      update(next);
      el('mode').dataset.live = String(!data.closed);
      el('mode').textContent = data.closed ? 'Completed' : 'Live';
      // Keep listening for a reopened run while this tab is open.
    };
  }
}
