import { FONT } from "./kit";

/** The shell round every game. Prefixed, so it can't touch the page it is opened on. */
const CSS = `
html.wpg-on,html.wpg-on *:not(input):not(textarea){-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important;-webkit-tap-highlight-color:transparent}
html.wpg-on input,html.wpg-on textarea{-webkit-user-select:text!important;user-select:text!important}
.wpg{position:absolute;inset:0;background:#0b0f0d;color:#eef4ee;font-family:${FONT};overflow:hidden;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;display:flex;flex-direction:column}
.wpg-see{background:none}
.wpg-see .wpg-stage{position:absolute;inset:0}
.wpg-see .wpg-head,.wpg-see .wpg-foot{position:relative;z-index:1;pointer-events:none}
.wpg-see .wpg-head button,.wpg-see .wpg-foot button{pointer-events:auto}
.wpg-see .wpg-foot{margin-top:auto}
.wpg-see .wpg-ring{background:conic-gradient(#58e08a calc(var(--p,0)*1turn),#0b0f0d99 0)}
.wpg *{box-sizing:border-box;margin:0}
.wpg button{font:inherit;color:inherit;cursor:pointer}
.wpg button:focus-visible{outline:2px solid #8ff0b4;outline-offset:2px}
.wpg:focus{outline:none}
.wpg-head{flex:none;padding:12px 12px 8px}
.wpg-foot{flex:none;padding:8px 12px 12px;display:flex;flex-direction:column;align-items:center;gap:10px}
.wpg-bar,.wpg-panel,.wpg-guide{background:linear-gradient(#123a31f2,#071c1af2);border:1.5px solid #3df08c;box-shadow:0 0 14px #3df08c59,inset 0 0 18px #3df08c1f}
.wpg-bar{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 18px;border-radius:32px}
.wpg-bar div{flex:1;min-width:0}
.wpg-bar p{font-size:12px;line-height:1.3;color:#ffd98a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wpg-bar h2{font-size:19px;font-weight:800;line-height:1.2;letter-spacing:.04em;text-transform:uppercase;color:#eafff2;text-shadow:0 0 12px #3df08cb3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wpg-round{flex:none;width:46px;height:46px;padding:0;display:grid;place-items:center;border-radius:50%;border:1.5px solid #c9a25a;background:radial-gradient(circle at 50% 30%,#1c5c49,#08201d);color:#ffe2a0!important;transition:transform .12s}
.wpg-round svg{width:22px;height:22px;display:block}
.wpg-round[aria-pressed=false]{color:#8fa79d!important;border-color:#8fa79d80}
.wpg-pill{min-height:46px;padding:0 20px;border:0;border-radius:23px;background:linear-gradient(#7dffb6,#22c36f);color:#04301a!important;font-size:15px!important;font-weight:700!important;box-shadow:0 0 16px #3df08c73,inset 0 1px 0 #ffffff80;transition:transform .12s}
.wpg-round:active,.wpg-pill:active{transform:scale(.94)}
.wpg-panel{width:100%;max-width:420px;min-height:92px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;padding:12px 18px;border-radius:24px;text-align:center}
.wpg-say{font-size:17px;font-weight:700;color:#8ff0b4}
.wpg-say:empty,.wpg-how:empty{display:none}
.wpg-how{text-wrap:balance;font-size:14px;line-height:1.35;color:#dcebe2;max-width:310px}
.wpg-progress{display:flex;gap:10px}
.wpg-progress i{width:14px;height:14px;border-radius:50%;border:1.5px solid #c9a25a;background:#08201d}
.wpg-progress i.on{background:#3df08c;box-shadow:0 0 10px #3df08c}
.wpg-guide{position:absolute;z-index:2;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:12px;padding:20px 24px;border-radius:26px;text-align:center;font-size:16px;white-space:nowrap}
.wpg-guide i{font-size:42px;line-height:1;font-style:normal;color:#ffd98a}
@media (prefers-reduced-motion:reduce){.wpg-round,.wpg-pill{transition:none}}
.wpg-stage{flex:1;min-height:0;position:relative}
.wpg-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
.wpg [hidden]{display:none!important}
.wpg-hold{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
.wpg-ring{position:relative;width:min(64vw,250px);aspect-ratio:1;border:0;border-radius:50%;background:conic-gradient(#58e08a calc(var(--p,0)*1turn),#ffffff1c 0);touch-action:none;padding:0}
.wpg-ring span{position:absolute;inset:10px;border-radius:50%;background:#123c2a center/cover no-repeat;display:flex;align-items:center;justify-content:center;font-size:90px;font-weight:700;color:#f1e6cc;pointer-events:none}
`;

export function addStyle() {
  if (document.getElementById("wpg-style")) return;
  const el = document.createElement("style");
  el.id = "wpg-style";
  el.textContent = CSS;
  document.head.append(el);
}
