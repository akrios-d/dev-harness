export const styles = `
*{box-sizing:border-box}
:root{--ink:#1d2336;--muted:#505a71;--rule:#e4e6ed;--accent:#5953cc;--ease:cubic-bezier(.23,1,.32,1);--rail:218px}
body{margin:0;color:var(--ink);background:#f6f7fa;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
[hidden]{display:none!important}
header{position:fixed;inset:0 auto 0 0;width:var(--rail);background:#191d30;color:#fff;display:flex;flex-direction:column;padding:27px 15px 20px;overflow:auto}
.brand,.row,nav button,header a,#mode{display:flex;align-items:center;gap:12px}
.brand{font-size:15px;letter-spacing:-.3px;gap:9px;padding-left:5px}
.brand svg{height:31px;width:31px}
nav{display:grid;gap:4px;margin:42px 0 20px}
nav:before{content:attr(data-caption);text-transform:uppercase;letter-spacing:.14em;color:#a6aec8;font-size:10px;font-weight:650;margin:0 12px 9px}
nav button,header a{color:#c5cbe1;background:none;border:0;text-align:left;white-space:nowrap;padding:11px 13px;font-size:14px;font-weight:500;box-shadow:none}
nav button[aria-pressed=true]{color:#fff;background:#393957}
nav button[aria-pressed=true] svg{color:#abaaff}
nav svg,article svg{width:18px;height:18px;flex-shrink:0}
#mode{order:9;margin-top:auto;border-top:1px solid #ffffff20;padding:18px 12px 2px;color:#c5cbe1;font-size:13px;gap:8px}
#mode:before,.tag:before{content:"";height:6px;width:6px;border-radius:50%;background:currentColor;flex:none}
#mode:before{background:#9eabcd}#mode[data-live=true]:before{background:#59d5ac}
main{width:min(1330px,calc(100% - var(--rail)));margin-left:var(--rail);padding:30px clamp(20px,3vw,48px)}
.row{flex-wrap:wrap}
main>.row:first-child{margin-bottom:24px}
h1,h2{margin:0;line-height:1.24;letter-spacing:-.03em;overflow-wrap:anywhere}
h1{font-size:clamp(23px,2.4vw,32px);font-weight:680;max-width:100%}
h2{font-size:17px;font-weight:650;margin-right:auto}
main>.row:first-child :is(button:first-of-type,select){margin-left:auto}
a{color:var(--accent);text-decoration:none}
button,select,input{font:inherit;font-size:14px;font-weight:500;border:1px solid #cdd2df;color:inherit;background:white;border-radius:8px;padding:7px 12px;max-width:100%;min-height:36px;box-shadow:0 1px 2px #12153105}
button,select{cursor:pointer;touch-action:manipulation}
select{appearance:none;padding-right:42px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none'%3E%3Cpath d='M3.5 6 8 10.5 12.5 6' stroke='%23737f97' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");background-position:right 12px center;background-size:16px;background-repeat:no-repeat;text-overflow:ellipsis}
@media(forced-colors:active){select{appearance:auto;background-image:none}}
input::placeholder{color:var(--muted);opacity:1}
button:disabled{cursor:default;opacity:.65}
button,a,select,input{transition:background-color 140ms ease,border-color 140ms ease,transform 150ms var(--ease)}
button:active:not(:focus-visible){transform:scale(.97)}
:focus-visible{outline:3px solid #8175fa;outline-offset:2px;transition:none}
main>.row:has(#exports){display:grid;grid-template-columns:minmax(0,auto) auto 1fr}
#exports{display:flex;justify-self:end;position:relative;border:1px solid var(--rule);border-radius:10px;background:white}
#exports button{display:grid;place-items:center;min-width:40px;height:38px;margin:0;padding:0;border:0;border-radius:0;box-shadow:none;color:var(--ink);transform:none}
#exports button+button{border-left:1px solid var(--rule)}
#exports button:first-child{border-radius:9px 0 0 9px}
#exports button:last-child{border-radius:0 9px 9px 0}
#exports svg{width:19px;height:19px}
#exports button:is(:hover,:focus-visible){color:var(--accent)}
#exports button:is(:hover,:focus-visible)::after{content:attr(aria-label);position:absolute;right:0;top:calc(100% + 7px);z-index:4;width:max-content;max-width:85vw;padding:7px 10px;border-radius:7px;color:white;background:#191d30;font-size:13px;pointer-events:none}
@media(pointer:coarse){#exports button{min-width:44px}}
@media(min-width:741px){main>.row:has(#usage-unit:not([hidden])){grid-template-columns:minmax(0,auto) auto 1fr auto}}
@media(max-width:740px){main>.row:first-child #usage-unit{grid-row:3;grid-column:1/-1;justify-self:start;margin:0}}
#usage-unit{white-space:nowrap;font-size:13px;padding:5px 12px;border-radius:20px}
#view-calls{display:block;background:transparent;color:var(--accent);border:0;box-shadow:none;padding:0;min-height:0;margin-top:5px;font:inherit;font-weight:600;transform:none}
#view-calls:after{content:"";position:absolute;inset:0;border-radius:inherit}
#kpi article:has(#view-calls:is(:hover,:focus-visible)){outline:2px solid var(--accent)}
.model-call{padding:14px 0;border-bottom:1px solid var(--rule);overflow-wrap:anywhere;line-height:1.55}
.model-call b{font-variant-numeric:tabular-nums}
.call-counts{font-size:13px;color:var(--accent)}
#failed{display:block;text-align:left;color:#a3321d;background:transparent;box-shadow:none;border:0;padding:0;min-height:0;font:inherit;font-weight:600;margin-top:5px;text-wrap:balance;letter-spacing:-.01em;transform:none}
#failed:disabled{display:none}
#failed:enabled:after{content:"";position:absolute;inset:0;border-radius:inherit}
#kpi article:has(#failed:enabled) strong{color:#ae3821}
#kpi article:has(#failed:focus-visible){outline:3px solid #8175fa}
#facets{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
#facets:empty{display:none}
#facets button{border-radius:16px;box-shadow:none;color:var(--muted);font-size:13px;min-height:32px;padding:5px 12px}
#follow[aria-pressed=true],#facets button[aria-pressed=true]{color:#4540a8;border-color:#c4c0f6;background:#efefff}
#detail label{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--ink);padding:0 6px;min-height:37px;cursor:pointer}
#errors{margin:0;min-height:0;width:18px;height:18px;box-shadow:none;accent-color:var(--accent)}
section,article{background:white;border:1px solid var(--rule);border-radius:15px;padding:22px;box-shadow:0 2px 4px #12153103;min-width:0;overflow-wrap:anywhere}
section{margin-top:18px}
.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:15px}
article{position:relative;padding:18px}
article strong{display:block;font-size:clamp(23px,2.4vw,33px);letter-spacing:-.045em;line-height:1.1;margin:13px 0 7px;overflow-wrap:anywhere}
article small:first-of-type{font-weight:550;font-size:13px;color:#484f65}
article svg{position:absolute;right:15px;top:15px;color:var(--accent)}
article:first-child svg{color:#118063}article:nth-child(3) svg{color:#bc641e}
small,p,label,footer{color:var(--muted)}
small,footer{font-size:13px}
p{font-size:13px;margin:10px 0 17px}
footer{padding:18px 0 28px}
.tag{display:inline-flex;align-items:center;gap:6px;background:#e3f6ef;color:#076950;border-radius:18px;font-size:12px;letter-spacing:.01em;font-weight:600;padding:4px 10px;justify-self:start;max-width:100%}
.tag:empty,.diff .tag:before{display:none}
.error,.interrupted{background:#feebe6;color:#ae3821}.waiting,.running{background:#fff3d9;color:#895405}
#overview{display:grid;grid-template-columns:1.07fr 1fr;gap:18px;align-items:stretch}
#overview:has(#cost[hidden]){display:none}
#overview h2{font-size:16px}
#overview select{font-size:13px;min-height:36px;padding:7px 38px 7px 12px}
#overview p{font-size:13px}
#overview .rank{padding:10px 3px}
.rank,.measure,.diff,.line{display:grid;align-items:center;gap:12px;padding:13px 0;overflow-wrap:anywhere}
.rank{width:100%;text-align:left;grid-template-columns:minmax(120px,42%) 1fr 54px;border-color:transparent;box-shadow:none}
.rank[aria-pressed=true]{background:#f0effe;border-color:#cccbfa}
.num{text-align:right}
.track{background:#eff0f5;position:relative;overflow:hidden;height:10px;border-radius:4px}
.track div{position:absolute;height:100%;border-radius:4px}
.rank .track{height:8px}
.measure,.diff,.line,.stat{border-top:1px solid #eceef3}
.line{grid-template-columns:minmax(140px,23%) 1fr 85px 90px;font-size:13px}
.line small{display:block}
#history .line{grid-template-columns:minmax(130px,1.4fr) 1fr .7fr .6fr 88px;padding:15px 4px}
#history .line a{font-weight:600;color:#343a51}
#history .row{margin-bottom:15px}
#history .flag{display:block;color:#a2491d;font-size:12px;margin-top:3px}
.legend{display:flex;gap:16px;align-items:center;font-size:13px;color:var(--muted);margin:14px 0}
.legend span:before{content:"";display:inline-block;background:var(--accent);width:8px;height:8px;border-radius:2px;margin-right:6px}
.legend span+span:before{background:#e58260}
.trend,#volume{display:flex;align-items:end;gap:4px;height:138px;background:repeating-linear-gradient(#ebedf3 0 1px,transparent 1px 25%);border-bottom:1px solid var(--rule)}
.trend a{flex:1;background:#7771df;max-width:42px;border-radius:4px 4px 0 0;position:relative}
.trend a.bad{background:#e58260}
.trend a:before{content:"";position:absolute;inset:auto -2px 0;height:138px}
#volume{height:95px;gap:2px;touch-action:none;user-select:none;cursor:crosshair;margin:18px 0 12px}
:root{--agent:#6840bc;--script:#006b92;--other:#68748b;--failure:#bc4327}
:root[data-theme=dark]{--agent:#c4a9ff;--script:#60d4fa;--other:#a5afc3;--failure:#ff8974}
[data-origin=agent]{--origin:var(--agent)}
[data-origin=script]{--origin:var(--script)}
[data-origin=other]{--origin:var(--other)}
[data-origin]::before{content:"";display:inline-block;width:8px;height:8px;margin-right:7px;vertical-align:1px;border-radius:50%;background:var(--origin)}
[data-origin=script]::before{border-radius:1px}
[data-origin=other]::before{background:transparent;box-shadow:inset 0 0 0 2px var(--origin)}
.origin-key{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:12px;font-size:13px;font-weight:600;color:var(--muted)}
:is(.event .event-name,#flow .step small,.origin-key span,dd,.rank span,.measure span,.stat b,.tree,.diagnosis small,#cost .line>div:first-child)[data-origin]:not([data-origin=other]){color:var(--origin)}
#volume span{flex:1;display:flex;flex-direction:column-reverse;overflow:hidden;border-radius:3px 3px 0 0;pointer-events:none}
#volume span.active{outline:2px solid var(--ink);outline-offset:1px;opacity:1!important;z-index:1}
#chart-tip{position:fixed;z-index:2;max-width:min(310px,calc(100vw - 24px));padding:8px 12px;border-radius:8px;background:#191d30;color:white;font-size:13px;box-shadow:0 4px 14px #191d3026;pointer-events:none;white-space:pre-line}
#search{margin-left:auto}
#rows{max-height:620px;overflow:auto;padding-right:4px}
.event{font-size:14px;display:grid;width:100%;text-align:left;align-items:center;gap:12px;grid-template-columns:85px minmax(0,1fr) 76px 106px;border-width:1px 0 0;border-radius:0;box-shadow:none;padding:12px 6px;overflow-wrap:anywhere;transition:none}
.line.event{grid-template-columns:85px minmax(150px,30%) 1fr 76px 106px}
.event:focus-visible{outline-offset:-3px}
.event:active:not(:focus-visible){transform:none;background:#ecebff}
.event time{color:var(--muted);font-size:13px}
.event-name{font-weight:600}
.event-name small{display:block;font-weight:400;margin-top:2px}
.event .tag{justify-self:end}
.reason{color:#a73520}
.diagnosis-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:12px;margin:18px 0}
.diagnosis{display:flex;flex-direction:column;align-items:start;background:#f8f9fc;box-shadow:none;border-radius:10px}
.diagnosis small:first-of-type{color:var(--accent);font-size:13px;font-weight:600}
h3{margin:6px 0 0;letter-spacing:-.02em;line-height:1.35;font-size:16px}
.diagnosis button{margin-top:auto;color:var(--accent)}
html:has(#inspect[open]){overflow:hidden}
#inspect{position:fixed;inset:0 0 0 auto;margin:0;width:min(calc(100% - 32px),520px);max-width:100%;height:100%;max-height:100%;border:0;padding:0;color:inherit;box-shadow:-10px 0 42px #12153124;overflow-wrap:anywhere;overscroll-behavior:contain}
#inspect::backdrop{background:#12153159}
#inspect>.row{position:sticky;top:0;background:white;z-index:1;padding:14px 5%;border-bottom:1px solid var(--rule)}
.inspector-body{padding:20px 5% max(24px,env(safe-area-inset-bottom))}
.inspector-body>.event:first-child{border-top:0}
.inspector-body h3:not(:first-child){margin-top:24px}
.inspector-body dl{display:grid;grid-template-columns:34% 1fr;gap:10px 12px;padding:16px 0;border-block:1px solid var(--rule);font-size:13px}
.inspector-body dt{color:var(--muted)}
.inspector-body dd{margin:0;font-weight:550;white-space:pre-wrap}
.inspector-body p.reason{padding:12px;background:#fff2ed;border-radius:8px;white-space:pre-wrap}
.measure{grid-template-columns:minmax(140px,28%) 1fr 100px}
.diff{grid-template-columns:2fr 1fr 1fr 85px}.diff .tag{justify-self:end}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:18px 0}.pair select{display:block;width:100%;margin-top:6px}
.stat{padding:12px 0}.stat b{margin-right:auto}section>*+h2{padding-top:20px}
.notice{background:#fff5e3;border-left:3px solid #db9037;padding:12px;border-radius:4px;color:#794314}.saving{color:#007960}
.mix{display:flex;height:19px;border-radius:5px;overflow:hidden;background:#d3e6e1;margin:7px 0 16px}.mix span{background:#755ac1}
.tree{border-left:2px solid #dbdafb;padding:5px 12px;margin:8px 0}
@media(hover:hover) and (pointer:fine){
#kpi article:has(#failed:enabled:hover){background:#fff5f1;border-color:#edb7a9}
.event:hover .event-name{color:var(--accent)}
button:where(:enabled):hover,select:hover,.rank:hover,.line:hover{background-color:#f5f5ff}
nav button:hover,header a:hover{background:#2b304b;color:white}
.trend a:hover{background:#4841ac}
#history .line a:hover{color:var(--accent);text-decoration:underline}
}
@media(min-width:1540px){main{margin-left:calc(50vw - 665px + var(--rail)/2)}}
@media(max-width:1180px){#overview{display:block}.grid{gap:10px}article svg{display:none}}
@media(max-width:1000px){
header{position:static;width:100%;padding:16px 3% 10px;display:grid;grid-template-columns:auto 1fr;align-items:center;gap:8px}
nav{grid-column:1/-1;order:10;display:flex;flex-wrap:wrap;margin:0;gap:4px}
nav:before{display:none}nav button{padding:8px 10px;min-height:40px;font-size:13px;gap:7px}
#mode{grid-column:2;grid-row:1;border:0;padding:0;justify-self:end;margin:0}
header a{grid-column:1/-1;padding:3px 5px}
main{width:100%;margin:0;padding:22px 3%}
}
#kpi:has(>article:nth-child(5)){gap:10px}
#kpi:has(>article:nth-child(5)) article{padding:13px 12px;border-radius:12px;font-size:13px;line-height:1.4}
#kpi:has(>article:nth-child(5)) svg{display:none}
#kpi:has(>article:nth-child(5)) strong{font-size:clamp(20px,1.5vw,24px);margin:7px 0}
#kpi:has(>article:nth-child(5)) small{display:block;font-size:13px}
#kpi:has(>article:nth-child(5)) small:first-of-type{color:var(--ink);font-weight:600;letter-spacing:-.01em}
@media(min-width:741px) and (max-width:1419px){
#kpi:has(>article:nth-child(5)) article{padding:10px 12px}
#kpi:has(>article:nth-child(5)) strong{margin:4px 0}
}
@media(min-width:1420px){
#kpi:has(>article:nth-child(5)){grid-template-columns:repeat(8,minmax(0,1fr))}
}
@media(min-width:741px) and (max-width:1000px){
body:has(#detail:not([hidden])){display:flex;flex-direction:column;height:100dvh}
body:has(#detail:not([hidden])) header{flex:none;padding:8px 14px;gap:4px}
body main:has(#detail:not([hidden])){height:auto;flex:1}
}
@media(min-width:741px){
main:has(#detail:not([hidden])){display:flex;flex-direction:column;height:100dvh;padding:18px 22px 0}
main:has(#detail:not([hidden]))>.row:first-child{margin-bottom:14px}
main:has(#detail:not([hidden])) h1{font-size:24px}
#detail{display:flex;flex-direction:column;flex:1 0 auto;margin-top:14px;padding:16px 18px;border-radius:12px}
#search{width:218px}
#detail #volume{height:clamp(42px,6vh,72px);margin:14px 0 10px}
#caption{font-size:13px;margin:8px 0}
#rows{flex:1 0 190px;max-height:none}
.line.event{padding:8px 6px;line-height:1.4;grid-template-columns:80px minmax(170px,40%) 1fr 74px 106px;gap:12px}
.line.event .event-name small{margin-top:3px}
.line.event .event-name small:not(.reason,.current-task){display:inline;margin-left:12px}
.line.event .track{height:7px}
#detail:not([hidden])~footer{padding:7px 0}
}
@media(min-width:1001px){
main:has(#detail:not([hidden])){margin-left:var(--rail);width:calc(100% - var(--rail))}
}
@media(max-width:740px){
main>.row:first-child:has(#exports){grid-template-columns:minmax(0,1fr) auto}
main>.row:first-child:has(#exports) h1{grid-column:1/-1}
main>.row:first-child:has(#exports) #status{justify-self:start}
#detail>.row:first-child h2{flex-basis:100%}
#detail :is(select,#search){flex:1 1 auto;min-width:0}
#detail select{width:45%;padding-left:10px}
#detail .row button{flex-grow:1}
.grid{grid-template-columns:repeat(2,minmax(0,1fr))}
article,section{padding:14px;border-radius:12px}
#history .line{grid-template-columns:minmax(0,1fr) 82px;gap:6px}
#history .tag{grid-area:1/2}
#history small{grid-column:1}
#history .runtime{grid-area:2/2}
nav svg{display:none}
.line{grid-template-columns:1fr 64px 78px;gap:6px}.line:not(.event) .track{grid-row:3;grid-column:1/-1}
.measure{grid-template-columns:1fr 90px;gap:5px}.measure .track{grid-row:2;grid-column:1/-1}
.diff{grid-template-columns:1.35fr 1fr 1fr 53px;gap:4px;font-size:13px}.diff b{padding:4px}
.pair{grid-template-columns:1fr}
input,select{font-size:16px}
#search,main>.row:first-child :is(button:first-of-type,select){margin-left:0}
.trend,#volume{gap:2px}
.row{gap:9px}
}
#watch:not([hidden]){display:flex;flex-wrap:wrap;gap:6px 16px;align-items:baseline;color:var(--muted);margin:7px 0;font-size:13px;overflow-wrap:anywhere}
#watch b{color:var(--ink)}
.active-tasks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:6px;flex:1 0 100%;min-width:0}
.active-tasks button{text-align:left;white-space:normal;overflow-wrap:anywhere;min-width:0;font-size:13px;font-weight:450;line-height:1.45;padding:8px 12px}
.active-tasks b{display:flex;justify-content:space-between;gap:8px}
.active-tasks button:active,#watch .shared-calls:active{transform:scale(.99)}
.active-tasks time{white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--accent)}
#watch .shared-calls{flex:1 0 100%;text-align:left;white-space:normal;min-width:0;font-size:13px;padding:6px 12px;color:var(--accent);font-weight:600}
#watch .quiet,#watch a{color:var(--alarm);font-weight:650}
#watch details{margin-left:auto;max-height:160px;overflow:auto}
#watch summary{cursor:pointer;color:var(--accent);font-weight:600}
#watch details[open]{width:100%}
#rows,#qa,#diagnostics,.inspector-body{container-type:inline-size}
.event-name .current-task{display:block;color:var(--ink);font-weight:550;white-space:normal;margin-top:3px}
.step-total{padding:14px 4px;border-top:1px solid var(--rule);font-weight:650;text-align:right}
.event-spend{display:block;color:var(--agent);font-size:13px;font-weight:550;line-height:1.4;overflow-wrap:anywhere}
@container (min-width:681px){
  .event:has(.event-spend){grid-template-columns:85px minmax(0,1fr) 158px 106px}
  #rows:has(.event-spend) .line.event{grid-template-columns:80px minmax(170px,38%) 1fr 158px 100px}
}
@container (min-width:950px){
  #rows:has(.event-spend) .line.event{grid-template-columns:80px minmax(170px,32%) 1fr 264px 100px}
  .line .num:has(.event-spend){display:flex;align-items:center;justify-content:flex-end;gap:10px}
  .line .event-spend{max-width:185px}
}
@container (max-width:680px){
.event:has(.event-spend){grid-template-columns:auto minmax(0,1fr) auto;gap:6px 10px}
.event,.line.event{grid-template-columns:1fr auto auto;gap:5px 12px;padding:12px 4px}
.event-name{grid-area:2/1/3/-1}
.event .num{font-size:13px}
.event .track{grid-area:3/1/4/-1;height:6px;margin-top:4px}
}
@media(max-width:374px){#detail select{width:100%}}
@media(pointer:coarse){button,select,input,#facets button,#detail label{min-height:44px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}button:active:not(:focus-visible){transform:none}}

main:has(#brief:not([hidden])) #kpi article{padding:12px 16px}
main:has(#brief:not([hidden])) #kpi strong{font-size:24px;margin:5px 0}
#brief{margin-top:12px;overflow-wrap:anywhere}
#brief summary{cursor:pointer;color:var(--accent);font-weight:600;padding:6px 0}
#brief-body{padding:6px 0}
.prior-failures summary{cursor:pointer;color:var(--accent);padding:10px 0;font-size:13px}
.prior-failures[open]{border-left:2px solid var(--rule);padding-left:12px}
#brief-body p{margin:8px 0}
.stage-row{width:100%;display:grid;grid-template-columns:1fr 1fr 1.2fr;align-items:center;text-align:left;gap:8px;border:0;border-bottom:1px solid var(--rule);border-radius:0;background:transparent;color:var(--ink);box-shadow:none;padding:10px}
.stage-row span:last-child{text-align:right}
#brief button.stage-row{--base:var(--surface,#fff);--tone:var(--muted);--tint:0%;background:color-mix(in srgb,var(--tone) var(--tint),var(--base));border-color:var(--rule);font-variant-numeric:tabular-nums}
#brief .stage-status{display:flex;align-items:center;gap:7px;color:var(--tone);font-weight:600}
#brief .stage-status:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
#brief button:is([data-state=Passed],[data-state=Closed]){--tone:#11734e}
[data-theme=dark] #brief button:is([data-state=Passed],[data-state=Closed]){--tone:#70dfb4}
#brief button[data-state=Current]{--tone:#154eaf;--tint:11%}
[data-theme=dark] #brief button[data-state=Current]{--tone:#93caff;--tint:17%}
#brief button[data-state=Waiting]{--tone:#8a5000;--tint:10%}
[data-theme=dark] #brief button[data-state=Waiting]{--tone:#ffcf80}
#brief button[data-state=Failed]{--tone:var(--failure);--tint:9%}
#brief button:is([data-state=Current],[data-state=Waiting],[data-state=Failed]){box-shadow:inset 4px 0 var(--tone)}
@media(hover:hover){#brief button.stage-row:hover{background:color-mix(in srgb,var(--tone) calc(var(--tint) + 6%),var(--base))}}
@media(max-width:600px){.stage-row{grid-template-columns:1fr auto}.stage-row span:last-child{grid-column:1/-1;text-align:left}}
`;
