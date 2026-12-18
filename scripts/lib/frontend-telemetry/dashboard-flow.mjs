// The map follows the Draw.io lanes. State comes from the driver, never from a model.
export function flowModel(data) {
  const { tasks = [], pending, playbook } = data.flow ?? {};
  const stages = new Map([
    ['setup',['Setup',['setup','startup'],'Harness']],
    ['analysis',['Story & specs',['prefill','flow','spec'],'Harness Lead']],
    ['api',['API contract',['api'],'API Client']],
    ['prepare',['Scaffold',['scaffold'],'Harness']],
    ['ui',['Shared UI',['ui'],'UI Builder']],
    ['build',['Screens',['impl'],'Developer']],
    ['verify',['Pipeline',['merge-ui','pipeline','contract'],'QA scripts']],
    ['judge',['Visual review',['judge'],'Judge']],
    ['qa',['Final checks',['qa'],'QA gate']],
    ['fix',['Decision & fixes',['fix','fix-request','answers'],'Lead / Developer']],
    ['report',['Report',['runReport'],'Harness']],
    ['handoff',['Handoff',['handoff'],'Harness']],
    ['close',['Close run',['close'],'Harness']]
  ]);
  const repair = playbook?.startsWith('fix-');
  const keys = [...stages.keys()].filter(k=>!repair || !['analysis','api','prepare','ui','build'].includes(k));
  const locate = step => keys.find(k=>stages.get(k)[1].includes(step));
  const names = { analyse:'analysis', 'api-client':'api','ui-builder':'ui',developer:'build',judge:'judge' };
  const lookup = e => {
    if (e.kind==='decision' && e.name.startsWith('ask ')) return locate(e.name.slice(4)) ?? 'fix';
    if (e.kind==='decision') return locate(e.name.split(' ')[1]);
    if (e.kind==='agent' && repair && ['developer','ui-builder'].includes(e.name)) return 'fix';
    if (e.kind==='agent') return locate(e.taskId?.split(':').at(-1)) ?? names[e.name];
    if (e.kind==='person') return locate(e.name) ?? 'fix';
    if (e.kind==='driver' && e.name==='Install API tools') return 'api';
    if (e.kind==='driver' && ['Check project dependencies','Install project dependencies','Install design system','Install API dependencies'].includes(e.name)) return 'setup';
    if (e.kind==='driver') return locate(e.diagnostic?.stage) ?? locate(e.name.replace(/\.mjs$/,'')) ??
      (e.name==='gate.mjs' ? 'qa' : null);
    if (['pipeline','check'].includes(e.kind)) return 'verify';
  };
  const events = [...data.rows,...data.activity].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  const running = events.filter(e=>e.status==='running' && lookup(e));
  const waiting = !running.length && !data.closed && data.status!=='error' && ['ask','decide'].includes(pending?.type);
  const active = new Set();
  if (!data.closed && data.status!=='error') {
    for (const e of running) active.add(lookup(e));
    if (!active.size) {
      if (waiting) active.add(locate(pending.step) ?? 'fix');
      else {
        for (const t of tasks) if (t.status==='running' && locate(t.step)) active.add(locate(t.step));
        if (pending && (!active.size || pending.step==='judge') && locate(pending.step)) active.add(locate(pending.step));
        if (pending?.step==='build' && !active.size)
          for (const e of data.rows) if (e.kind==='agent' && e.status==='waiting' && lookup(e)) active.add(lookup(e));
      }
    }
  }
  const nodes = keys.map(key=>{
    const [label,steps,owner] = stages.get(key);
    const work = tasks.filter(t=>steps.includes(t.step));
    const list = events.filter(e=>lookup(e)===key);
    const last = list.find(e=>e.kind==='driver' || e.kind==='agent');
    const optional = ['api','ui','judge'].includes(key) || (key==='fix' && !repair);
    let status = optional ? 'Optional' : 'Pending';
    if (work.length && work.every(t=>t.status==='skipped')) status='Skipped';
    else if (work.some(t=>['failed','blocked'].includes(t.status))) status='Failed';
    else if (work.length && work.every(t=>['done','skipped'].includes(t.status))) status='Passed';
    else if (!work.length && last?.status==='ok') status='Passed';
    else if (!work.length && last?.status==='error') status='Failed';
    else if (list.length) status='Observed';
    if (key==='close') {
      if (data.closed) status='Closed';
      else if (status==='Passed') status='Pending';
    }
    if (active.has(key)) status=waiting && !running.length ? 'Waiting' : 'Current';
    return {key,label,owner,status,list,work,optional};
  });
  const byKey = k=>nodes.find(n=>n.key===k);
  const likely = new Set();
  if (!waiting && !data.closed && data.status!=='error') {
    for (const k of active) {
      const paths = {setup:repair?['fix']:['analysis'],analysis:['api','prepare'],api:['prepare'],prepare:['ui','build'],ui:['verify'],build:['verify'],verify:['judge','qa'],judge:['qa'],qa:['report'],fix:['verify'],report:['handoff'],handoff:['close']};
      for (const next of paths[k] ?? []) {
        const node = byKey(next);
        if (!node || active.has(next) || node.status==='Skipped') continue;
        if (node.status!=='Passed') likely.add(next);
        if (!node.optional || node.work.length) break;
      }
    }
  }
  const labels = set=>[...set].map(k=>byKey(k)?.label).filter(Boolean).join(' + ');
  const current = data.closed ? 'Closed · '+data.status : data.status==='error' ? 'Interrupted · '+(labels(active)||'driver') :
    (waiting && !running.length ? 'Waiting · '+pending.type+' · ' : '')+(labels(active)||'Awaiting driver update');
  const next = data.closed ? 'No further steps' : data.status==='error' ? 'Inspect the interruption' :
    waiting ? 'Depends on the decision' : labels(likely) || 'Awaiting driver update';
  return {repair,nodes,likely,current,next,active};
}

// SVG connections and HTML controls share a single world transform. Keep the
// camera and the pointer handlers alive when a new event snapshot arrives.
export function drawFlow(box,data,view,add,model,metrics,spendLabel=view.tokenLabel(metrics.tokens)) {
  const state=model(data);
  const totals=[data.wallMs>0 && view.duration(data.wallMs),spendLabel].filter(Boolean);
  state.total=totals.length ? 'Run total · '+totals.join(' · ') : '';
  box.tick=()=>{
    if (data.start) {
      const ms=Date.now()-Date.parse(data.start);
      if (ms>0) box.querySelector('.run-total').textContent='Run total · '+[view.duration(ms),spendLabel].filter(Boolean).join(' · ');
    }
    for (const p of state.nodes) if (p.list.some(x=>x.pendingSince)) {
      const button=box.querySelector('[data-node="'+p.key+'"]');
      button.lastChild.textContent=view.total(p.list,true);
      button.title=view.total(p.list);
    }
  };
  if (box.updateGraph) return box.updateGraph(state);
  const W=226,H=120, pitch=312;
  const toolbar=add(box,'div','','map-tools');
  add(toolbar,'h2','Run flow');
  const controls=add(toolbar,'div');
  const summary=add(box,'div','','flow-summary');
  const now=add(summary,'b'),next=add(summary,'span');
  const canvas=add(box,'div','','map-window');
  canvas.tabIndex=0;
  canvas.setAttribute('aria-label','Workflow graph. Drag or use arrow keys to pan, plus and minus to zoom, Home to fit.');
  const world=add(canvas,'div','','map-world');
  const svg=(parent,tag,attrs={})=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
    parent.append(node);
    return node;
  };
  const links=svg(world,'svg',{class:'links','aria-hidden':true});
  const inset=svg(canvas,'svg',{class:'map-inset','aria-label':'Overview. Click to recenter'});
  const foot=add(box,'div','','map-legend');
  for(const [tone,text] of [['done','Passed'],['live','Active'],['future','Possible'],['retry','Retry']]) add(foot,'span',text,tone);
  add(foot,'small','Drag to pan · Scroll to zoom · Select a step for events');
  const sum=add(foot,'strong','','run-total');
  sum.title='Elapsed time includes waits.';
  let z=1,x=0,y=0,follow=true,width,height=556,points=[],viewport,layout;
  const buttons=new Map();
  const control=(name,label,fn)=>{
    const b=add(controls,'button',name);
    b.title=label;
    b.setAttribute('aria-label',label);
    b.onclick=fn;
    return b;
  };
  const tracking=control('Follow','Follow current step',()=>{follow=!follow;position();});
  control('−','Zoom out',()=>zoom(z/1.2));
  const scale=control('100%','Reset zoom',()=>zoom(1));
  control('+','Zoom in',()=>zoom(z*1.2));
  const fit=control('Fit','Fit graph',()=>{
    follow=false;
    z=Math.min(1,(canvas.clientWidth-24)/width,(canvas.clientHeight-24)/height);
    center(width/2,height/2);
  });
  const expand=control('Expand','Expand graph',()=>{
    const large=box.classList.toggle('expanded');
    const background=[document.querySelector('header'),...box.parentElement.children];
    for(const element of background) {
      if(element!==box && element.tagName!=='DIALOG') element.inert=large;
    }
    expand.focus({preventScroll:true});
    expand.textContent=large?'Exit':'Expand';
    expand.setAttribute('aria-label',large?'Exit expanded graph':'Expand graph');
    expand.setAttribute('aria-pressed',String(large));
  });
  box.onkeydown=e=>{
    if(!box.classList.contains('expanded')) return;
    if(e.key==='Escape') expand.click();
    if(e.key==='Tab'){
      const controls=box.querySelectorAll('button:not(:disabled),[tabindex="0"]');
      const first=controls[0],last=controls[controls.length-1];
      if((e.shiftKey && e.target===first) || (!e.shiftKey && e.target===last)){
        e.preventDefault();
        (e.shiftKey ? last : first).focus({preventScroll:true});
      }
    }
  };
  const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
  function paint(){
    const cw=canvas.clientWidth,ch=canvas.clientHeight;
    if(!cw || !viewport) return;
    x=clamp(x,Math.min(cw-width*z-64,(cw-width*z)/2),Math.max(64,(cw-width*z)/2));
    y=clamp(y,Math.min(ch-height*z-48,(ch-height*z)/2),Math.max(48,(ch-height*z)/2));
    world.style.transform='translate('+x+'px,'+y+'px) scale('+z+')';
    tracking.setAttribute('aria-pressed',String(follow));
    scale.textContent=Math.round(100*z)+'%';
    scale.setAttribute('aria-label',scale.textContent+' · Reset zoom');
    for (const [k,v] of Object.entries({x:-x/z,y:-y/z,width:cw/z,height:ch/z})) viewport.setAttribute(k,v);
  }
  function center(cx,cy){
    x=canvas.clientWidth/2-cx*z;
    y=canvas.clientHeight/2-cy*z;
    paint();
  }
  function position(){
    if(!follow) return paint();
    const focus=points.filter(p=>p.active);
    const targets=focus.length ? focus : [points.findLast(p=>p.status==='Failed') ?? points.findLast(p=>p.list.length) ?? points[0]];
    const mean=k=>targets.reduce((s,p)=>s+p[k],0)/targets.length;
    center(mean('x')+W/2,mean('y')+H/2);
  }
  function zoom(value,cx=canvas.clientWidth/2,cy=canvas.clientHeight/2){
    follow=false;
    const prev=z;
    z=clamp(value,Math.min(.25,(canvas.clientWidth-24)/width),2);
    x=cx-(cx-x)*z/prev;
    y=cy-(cy-y)*z/prev;
    paint();
  }
  canvas.onwheel=e=>{
    e.preventDefault();
    const r=canvas.getBoundingClientRect();
    if(e.shiftKey || Math.abs(e.deltaX)>Math.abs(e.deltaY)){
      follow=false;x-=e.deltaX||e.deltaY;paint();
    }else zoom(z*Math.exp(-clamp(e.deltaY,-150,150)*.002),e.clientX-r.left,e.clientY-r.top);
  };
  canvas.onkeydown=e=>{
    const moves={ArrowLeft:[80,0],ArrowRight:[-80,0],ArrowUp:[0,80],ArrowDown:[0,-80]};
    if(moves[e.key]){
      follow=false;x+=moves[e.key][0];y+=moves[e.key][1];paint();
    }else if(e.key==='+' || e.key==='=') zoom(z*1.2);
    else if(e.key==='-') zoom(z/1.2);
    else if(e.key==='Home') fit.click();
    else return;
    e.preventDefault();
  };
  const fingers=new Map();
  let dragged=false;
  canvas.onpointerdown=e=>{
    if(e.button!==0 || inset.contains(e.target)) return;
    if(!fingers.size) dragged=false;
    e.target.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId,[e.clientX,e.clientY]);
  };
  canvas.onpointermove=e=>{
    const old=fingers.get(e.pointerId);
    if(!old) return;
    const dx=e.clientX-old[0],dy=e.clientY-old[1];
    if(!dragged && Math.hypot(dx,dy)<4) return;
    dragged=true; follow=false;
    canvas.classList.add('panning');
    const other=[...fingers].find(([id])=>id!==e.pointerId)?.[1];
    if(other){
      const r=canvas.getBoundingClientRect();
      const distance=(a,b)=>Math.max(1,Math.hypot(a-other[0],b-other[1]));
      zoom(z*distance(e.clientX,e.clientY)/distance(...old),other[0]-r.left,other[1]-r.top);
    }else {x+=dx;y+=dy;paint();}
    fingers.set(e.pointerId,[e.clientX,e.clientY]);
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    fingers.delete(e.pointerId);
    if(!fingers.size) canvas.classList.remove('panning');
  };
  inset.onclick=e=>{
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(inset.getScreenCTM().inverse());
    follow=false;center(p.x,p.y);
  };
  new ResizeObserver(position).observe(canvas);
  box.updateGraph=({nodes,active,repair,likely,current,next:prediction,total})=>{
    sum.textContent=total;
    now.textContent='Now · '+current;
    next.textContent='Possible next · '+prediction;
    if(layout!==repair){
      layout=repair;
      for(const b of buttons.values()) b.remove();
      buttons.clear();
    }
    const grid=repair ? {setup:[0,0],fix:[1,0]} :
      {setup:[0,0],analysis:[1,0],api:[2,-1],prepare:[3,0],ui:[4,-1],build:[4,1],fix:[6,1]};
    const offset=repair?2:5;
    Object.assign(grid,{verify:[offset,0],judge:[offset+1,-1],qa:[offset+2,0],report:[offset+3,0],handoff:[offset+4,0],close:[offset+5,0]});
    width=(offset+5)*pitch+W+86;
    world.style.width=width+'px';world.style.height=height+'px';
    links.setAttribute('width',width); links.setAttribute('height',height);
    inset.setAttribute('viewBox','-25 -50 '+(width+50)+' '+(height+100));
    links.replaceChildren();inset.replaceChildren();
    points=nodes.map(n=>({...n,x:43+grid[n.key][0]*pitch,y:231+grid[n.key][1]*158,active:active.has(n.key)}));
    const find=k=>points.find(p=>p.key===k);
    const defs=svg(links,'defs');
    for(const tone of ['done','live','future','retry','idle']){
      const marker=svg(defs,'marker',{id:'head-'+tone,markerWidth:8,markerHeight:8,refX:7,refY:4,orient:'auto',markerUnits:'userSpaceOnUse'});
      svg(marker,'path',{d:'M0 0 L8 4 L0 8 Z',class:tone,fill:'currentColor'});
    }
    function wire(from,to,route='',label=''){
      const a=find(from),b=find(to);
      const left=a.x+W,right=b.x-3,ay=a.y+H/2,by=b.y+H/2;
      const mid=(left+right)/2;
      let d='M'+left+' '+ay+' C'+mid+' '+ay+' '+mid+' '+by+' '+right+' '+by;
      let lx=mid,ly=(ay+by)/2-12;
      if(route==='back'){
        const h=repair?484:ay+158;
        const sx=a.x+W/2,tx=b.x+W/2;
        d='M'+sx+' '+(a.y+H)+' V'+(h-22)+' Q'+sx+' '+h+' '+(sx-22)+' '+h+' H'+(tx+22)+' Q'+tx+' '+h+' '+tx+' '+(h-22)+' V'+(b.y+H+3);
        ly=h-12;lx=(sx+tx)/2;
      }else if(route==='return'){
        const sx=a.x,tx=b.x+W/2;
        d='M'+sx+' '+ay+' H'+(tx+22)+' Q'+tx+' '+ay+' '+tx+' '+(ay-22)+' V'+(b.y+H+3);
        lx=(sx+tx)/2;ly=ay-12;
      }else if(route==='fail'){
        const sx=a.x+W/2,tx=b.x+W;
        d='M'+sx+' '+(a.y+H)+' V'+(by-22)+' Q'+sx+' '+by+' '+(sx-22)+' '+by+' H'+(tx+3);
        lx=(sx+tx)/2;ly=by-12;
      }
      const retry=['return','fail','back'].includes(route);
      const passed=p=>['Passed','Closed'].includes(p.status);
      const tone=a.active && likely.has(to)?'future': b.active && (passed(a)||a.status==='Failed'||retry)?'live':
        retry?'retry':passed(a)&&passed(b)?'done':'idle';
      const attrs={d,fill:'none',stroke:'currentColor',class:'wire '+tone,'marker-end':'url(#head-'+tone+')'};
      svg(links,'path',attrs);
      svg(inset,'path',{d,fill:'none',stroke:'currentColor','stroke-width':12,class:tone});
      if(label) svg(links,'text',{x:lx,y:ly,'text-anchor':'middle'}).textContent=label;
    }
    if(repair){
      wire('setup','fix');wire('fix','verify');wire('qa','fix','back','Retry');
    }else{
      wire('setup','analysis');
      if(find('api').status!=='Skipped'){wire('analysis','api');wire('api','prepare');}
      if(!find('api').work.length || find('api').status==='Skipped') wire('analysis','prepare','','No API');
      for(const k of ['ui','build']) if(find(k).status!=='Skipped'){wire('prepare',k);wire(k,'verify');}
      wire('qa','fix','fail','Fix required');wire('fix','verify','return','Recheck');
    }
    wire('verify','judge');wire('judge','qa');wire('verify','qa','','Direct check');
    wire('qa','report','','Result');wire('report','handoff');wire('handoff','close');
    for(const p of points){
      let button=buttons.get(p.key);
      if(!button){
        button=add(world,'button','','step');
        button.dataset.node=p.key;
        button.style.left=p.x+'px'; button.style.top=p.y+'px';
        view.mark(add(button,'small',p.owner),['analysis','api','ui','build','judge','fix'].includes(p.key) ? 'agent' : 'script');
        add(button,'b',p.label);
        add(button,'span');
        add(button,'div','','step-metrics');
        buttons.set(p.key,button);
        button.onfocus=()=>{if(button.matches(':focus-visible')){follow=false;center(p.x+W/2,p.y+H/2);}};
      }
      button.dataset.state=p.status;
      button.classList.toggle('possible',likely.has(p.key));
      button.lastChild.textContent=view.total(p.list,true);
      button.title=view.total(p.list);
      button.querySelector('span').textContent=[likely.has(p.key)?'Possible next':p.status,p.list.length?p.list.length+(p.list.length===1?' event':' events'):''].filter(Boolean).join(' · ');
      button.setAttribute('aria-disabled',String(!p.list.length));
      button.onclick=e=>{if(p.list.length && (!dragged || !e.detail)) view.group(p.label,p.list,()=>points.find(n=>n.key===p.key)?.list ?? [],true);};
      svg(inset,'rect',{x:p.x,y:p.y,width:W,height:H,rx:14,fill:'currentColor',class:p.active?'live':p.status==='Failed'?'retry':p.status==='Passed'?'done':'idle'});
    }
    viewport=svg(inset,'rect',{class:'mini-camera',rx:24});
    position();
  };
  box.updateGraph(state);
}
export const flowStyles = `
#flow{--surface:#fff;--dot:#d9ddea;--paper:#f7f8fc;--wire:#9aa7bd;--success:#148473;--hot:#7052e1;--retry:#b4442b;padding:0;overflow:hidden}
[data-theme=dark] #flow{--surface:#212838;--paper:#101521;--dot:#30394a;--wire:#63728b;--success:#53c3a4;--hot:#b1a3ff;--retry:#f0876e}
body:has(#flow.expanded:not([hidden])){overflow:hidden}
#flow.expanded{position:fixed;inset:0;z-index:5;display:flex;flex-direction:column;border-radius:0}
#flow.expanded .map-window{flex:1}
.map-tools,.map-tools div,.flow-summary,.map-legend{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.map-tools{justify-content:space-between;padding:14px 18px 8px}
.map-tools h2{margin:0}
.map-tools div{gap:4px}
.map-tools button{min-width:34px;padding:5px 10px;font-size:14px;min-height:34px}
.map-tools button[aria-pressed=true]{color:var(--accent);border-color:var(--accent)}
.map-tools button:nth-child(3){width:66px}
.flow-summary{padding:4px 18px 14px;gap:6px 24px;color:var(--muted)}
.flow-summary b{color:var(--ink)}
.map-window{position:relative;isolation:isolate;overflow:clip;cursor:grab;height:clamp(470px,57vh,780px);touch-action:none;user-select:none;background:radial-gradient(var(--dot) 1px,transparent 1.3px) 0 0/19px 19px var(--paper);border-block:1px solid var(--rule)}
.map-window:focus-visible{outline-offset:-3px}
.map-window.panning,.map-window.panning *{cursor:grabbing}
.map-world{position:absolute;inset:0 auto auto 0;transform-origin:0 0}
.links{position:absolute;inset:0;overflow:visible}
.links text{font:550 13px system-ui;fill:var(--muted);stroke:var(--paper);stroke-width:6;paint-order:stroke;stroke-linejoin:round}
.wire{stroke-width:2;stroke-linecap:round}
#flow .done{color:var(--success)}
#flow .idle{color:var(--wire)}
#flow :is(.live,.future){color:var(--hot)}
#flow .retry{color:var(--retry)}
.wire.retry{stroke-dasharray:4 6}
.wire.future{stroke-dasharray:8 7}
.wire.live{stroke-width:3;stroke-dasharray:9 6}
@media(prefers-reduced-motion:no-preference){.wire.live,.wire.future{animation:move-edge 1.1s linear infinite}}
@keyframes move-edge{to{stroke-dashoffset:-30}}
#flow .step{position:absolute;display:flex;flex-direction:column;justify-content:center;align-items:start;gap:4px;text-align:left;width:226px;height:120px;max-width:none;padding:11px 15px;line-height:1.2;background:var(--surface);border:1.5px solid var(--wire);border-radius:13px;box-shadow:0 3px 8px #1119360a;transition:none}
#flow .step::before,#flow .step::after{content:'';position:absolute;top:calc(50% - 5px);height:8px;width:8px;border:2px solid var(--surface);background:var(--port,var(--wire));border-radius:50%}
.step::before{left:-6px}.step::after{right:-6px}
.step[aria-disabled=true]{cursor:grab}
.step-metrics{font-size:13px;font-weight:600;line-height:1.25;color:var(--ink);white-space:normal;text-wrap:balance}
.step-metrics:empty,.run-total:empty{display:none}
.run-total{font-size:14px}
.step b{font-size:16px;letter-spacing:-.3px}
.step small,.step span{font-size:13px}
.step span{color:var(--muted)}
#flow .step[data-state=Passed]{--port:var(--success);background:color-mix(in srgb,var(--paper),var(--success) 6%);border-color:color-mix(in srgb,var(--success) 60%,var(--rule));color:var(--muted)}
#flow .step:is([data-state=Current],[data-state=Waiting]){--port:var(--hot);background:color-mix(in srgb,var(--surface),var(--hot) 11%);border:2px solid var(--hot);box-shadow:0 0 0 5px color-mix(in srgb,var(--hot) 14%,transparent)}
#flow .step:is([data-state=Current],[data-state=Waiting]) span{color:var(--accent);font-weight:620}
#flow .step[data-state=Failed]{--port:var(--retry);border-color:var(--retry)}
#flow .step[data-state=Failed] span{color:#ac391e}
[data-theme=dark] #flow .step[data-state=Failed] span{color:var(--alarm)}
#flow .step.possible{--port:var(--hot);border:2px dashed var(--hot)}
@media(hover:hover) and (pointer:fine){#flow .step[aria-disabled=false]:hover{border-color:var(--hot);box-shadow:0 4px 14px #4e419529}}
.map-inset{position:absolute;bottom:12px;right:12px;width:min(245px,50%);border:1px solid var(--rule);border-radius:9px;background:var(--surface);cursor:crosshair;box-shadow:0 3px 10px #12163512}
.mini-camera{fill:var(--hot);fill-opacity:.13;stroke:var(--hot);stroke-width:17}
.map-legend{padding:12px 18px;gap:8px 18px}
.map-legend span{display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:600}
.map-legend span::before{content:'';width:18px;border-top:2px solid currentColor}
.map-legend .future::before,.map-legend .retry::before{border-top-style:dashed}
.map-legend small{margin-left:auto}
@media(max-width:600px){.map-window{height:470px}.map-legend small{margin-left:0}.map-tools{padding-inline:12px}}
`;
