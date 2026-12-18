export const themeStyles = `
#theme{order:8;margin-top:auto;align-self:flex-start;display:grid;place-items:center;min-height:34px;width:34px;height:34px;padding:0;color:#eef1ff;background:#262b42;border:1px solid #474e69;box-shadow:none}
#mode{margin-top:8px}
#theme svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round}
#theme:focus-visible{outline:2px solid #b0abff}
@media(max-width:1000px){
  header{grid-template-columns:1fr auto}
  #theme{grid-row:3;grid-column:2;justify-self:end;align-self:center;margin:0}
  #mode{grid-column:1;grid-row:3;justify-self:start;margin:0}
  nav{grid-row:2}
  header a{grid-column:2;grid-row:1;justify-self:end}
}
@media(max-width:440px){header a{grid-row:3;grid-column:1;justify-self:end;font-size:12px}}
:root[data-theme=dark]{color-scheme:dark;--ink:#eff2fa;--muted:#bbc3d7;--rule:#353c4e;--accent:#b4adff;--surface:#191e2a;--control:#242b3b;--alarm:#ffab94}
[data-theme=dark] body{background:#10141d}
[data-theme=dark] header{background:#151928;border-right:1px solid var(--rule)}
[data-theme=dark] :is(section,article,dialog,#inspect>.row,.event){background-color:var(--surface)}
[data-theme=dark] :where(main) :is(button,input,select){background-color:var(--control);border-color:#475169}
[data-theme=dark] main button.event{background-color:transparent;border-color:var(--rule)}
[data-theme=dark] #inspect::backdrop{background:#02040a99}
[data-theme=dark] #chart-tip{background:#32394d;border:1px solid #545f79}
[data-theme=dark] :is(#history .line a,article small:first-of-type){color:#d8deee}
[data-theme=dark] #exports{background:var(--control)}
[data-theme=dark] #exports button::after{background:#e5e9f4;color:#191d30}
[data-theme=dark] .tag{background:#143c37;color:#89edcc}
[data-theme=dark] :is(.error,.interrupted,.inspector-body p.reason){background:#432925;color:var(--alarm);border-color:#72433a}
[data-theme=dark] :is(.waiting,.running,.notice){color:#ffd590;background:#403322}
[data-theme=dark] :is(.reason,#failed,#history .flag,#kpi article:has(#failed:enabled) strong){color:var(--alarm)}
[data-theme=dark] #failed{background:transparent}
[data-theme=dark] :is(.saving,article:first-child svg){color:#7bdfc1}
[data-theme=dark] article:nth-child(3) svg{color:#ffd590}
[data-theme=dark] .track{background:#333b4e}
[data-theme=dark] :is(#context,#components) .track>*{filter:brightness(1.35)}
[data-theme=dark] :is(.trend,#volume){background:repeating-linear-gradient(var(--rule) 0 1px,transparent 1px 25%)}
[data-theme=dark] .diagnosis{background:#202635}
[data-theme=dark] :is(#facets button,#follow,.rank)[aria-pressed=true]{background:#36305d;color:#e0dbff;border-color:#8278d5}
[data-theme=dark] input::placeholder{color:#adb7cc}
@media(hover:hover) and (pointer:fine){
  #theme:hover{background:#393f60}
  [data-theme=dark] main :is(button:enabled,select,.line):hover{background-color:#30364b}
  [data-theme=dark] #kpi article:has(#failed:enabled:hover){background:#382826;border-color:#a86150}
}
`;

export function themeControl(button) {
  const preference = window.matchMedia('(prefers-color-scheme: dark)');
  const key = 'harness-dashboard-theme';
  let saved;
  try { saved = localStorage.getItem(key); } catch { /* Offline storage may be disabled. */ }
  function apply(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const label = dark ? 'Light mode' : 'Dark mode';
    button.setAttribute('aria-label',label);
    button.title = label;
    button.querySelector('path').setAttribute('d',dark
      ? 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5'
      : 'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z');
  }
  apply(saved ? saved === 'dark' : preference.matches);
  preference.onchange = () => { if (!saved) apply(preference.matches); };
  button.onclick = () => {
    saved = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    apply(saved === 'dark');
    try { localStorage.setItem(key,saved); } catch { /* Session only. */ }
  };
}
