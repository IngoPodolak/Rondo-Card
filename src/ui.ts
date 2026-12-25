import { css, nothing } from "lit";
import { directive, Directive } from "lit/directive.js";
import type { Obj } from "./config.ts";
/** Gibt einer Karte ihre Konfiguration, aber nur wenn sie sich geändert hat. */
class ConfigRef extends Directive {
  private k = "";
  render(_c: Obj) { return nothing; }
  update(p: any, [c]: [Obj]) { const k = JSON.stringify(c); if (k !== this.k) try { p.element.setConfig(JSON.parse(k)); this.k = k; } catch { /* YAML gerade unvollständig */ } return nothing; }
}
export const cfgRef = directive(ConfigRef);
/** Gemeinsames Aussehen von Editor und Einstellungen. */
export const ui = css`
  :host{display:block;container-type:inline-size;--mdc-icon-size:20px;font-size:14px;line-height:1.4;text-align:left;color-scheme:dark}
  h2,h3,h4,p{margin:0}h2{font-size:18px;font-weight:640}h3,h4{font-size:14px;font-weight:620}.mut{color:var(--mut);font-size:13px}
  ha-icon{width:var(--mdc-icon-size);height:var(--mdc-icon-size);display:grid;place-items:center;flex:none;pointer-events:none}
  .seg{display:inline-flex;background:#2a2b30;border-radius:21px;padding:4px;gap:2px;flex:none}.seg button{height:34px;border-radius:17px;padding:0 12px;font-weight:560;font-size:13px;color:var(--mut);white-space:nowrap}.seg [aria-pressed=true]{background:var(--bl);color:#0c0d0f}
  .chip{min-height:38px;border-radius:19px;box-shadow:inset 0 0 0 1.5px var(--line);display:inline-flex;align-items:center;gap:7px;padding:0 13px;font-weight:550;font-size:13px;--mdc-icon-size:17px}.chip[aria-pressed=true]{box-shadow:inset 0 0 0 1.5px var(--bl);background:color-mix(in srgb,var(--bl) 24%,transparent)}
  .chipr{display:flex;gap:7px;flex-wrap:wrap}
  .f{display:flex;align-items:center;justify-content:space-between;gap:6px 14px;min-height:56px;padding:7px 0;border-bottom:1px solid #292b30;flex-wrap:wrap}.f>label{flex:1 1 100px}.f small{display:block;color:var(--mut)}
  select,input,textarea{font:inherit;font-size:14px;color:var(--ink);background:#2a2b30;border:0;border-radius:14px;height:42px;padding:0 12px;max-width:100%}.f>select,.f>input:not([type=range]){flex:0 1 218px;min-width:0;width:218px}select{cursor:pointer}optgroup,option{background:#2a2b30;color:var(--ink)}
  input[type=range]{padding:0;background:none;accent-color:var(--bl);flex:0 1 170px}
  ha-icon-picker{flex:0 1 218px}
  .tog{width:46px;height:28px;border-radius:14px;background:#5a5d66;position:relative;flex:none}.tog::after{content:"";position:absolute;left:3px;top:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .2s}.tog[aria-checked=true]{background:var(--bl)}.tog[aria-checked=true]::after{transform:translateX(18px)}.tog:disabled{opacity:.6;cursor:default}
  .ib{width:42px;height:42px;border-radius:50%;background:var(--btn);display:grid;place-items:center;flex:none}.ib:disabled{opacity:.35;cursor:default}
  .cta{height:48px;border-radius:24px;background:var(--bl);color:#0c0d0f;font-weight:650;font-size:15px;padding:0 34px;display:inline-flex;gap:9px;align-items:center;justify-content:center}.cta.sec{background:var(--btn);color:var(--ink)}
  .warn{background:color-mix(in srgb,var(--ye) 14%,transparent);border-radius:16px;padding:11px 14px;font-size:13px;flex:1 1 100%;margin-top:6px}.warn .chipr{margin-top:8px}`;
/** Fenster über dem Dialog von Home Assistant. Tasten bleiben darin, sonst schließt Escape beides. */
export function modal(host: HTMLElement, el: HTMLElement, label: string, w: number, h: number) {
  const d = document.createElement("dialog"), full = innerWidth <= 1000;
  d.setAttribute("aria-label", label);
  d.style.cssText = `border:0;padding:0;margin:auto;width:min(${w}px,100vw);height:min(${h}px,100dvh);max-width:none;max-height:none;background:#17181b;overflow:hidden;border-radius:${full && w > 700 ? 0 : 28}px`;
  d.addEventListener("keydown", (k) => k.stopPropagation()); d.addEventListener("close", (x) => { x.stopPropagation(); d.remove(); }); d.addEventListener("cancel", (x) => x.stopPropagation());
  el.addEventListener("done", () => d.close());
  d.append(el); const r = host.getRootNode(); (r instanceof ShadowRoot ? r : document.body).append(d); d.showModal();
  return d;
}
