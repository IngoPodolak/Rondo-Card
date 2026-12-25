// Auswahlmenü im Kachelstil. Es liegt über allem, auch über Fenstern, und schließt beim Tippen daneben.
import { html, css, nothing, render } from "lit";
export interface Choice { v: string; n: string; i?: string; c?: string }
let live: HTMLElement | undefined;
export function openMenu(root: ShadowRoot, anchor: HTMLElement, label: string, items: Choice[], cur: string, run: (v: string) => void) {
  const again = live && (live as any).from === anchor; live?.hidePopover(); if (again) return;
  const m = document.createElement("div"), close = () => m.hidePopover(); (m as any).from = anchor;
  m.className = "menu"; m.setAttribute("popover", "auto"); m.setAttribute("role", "menu"); m.setAttribute("aria-label", label);
  render(html`${items.map((x) => html`<button role="menuitemradio" aria-checked=${x.v === cur} style="--k:${x.c ?? "var(--bl)"}" @click=${() => { close(); if (x.v !== cur) run(x.v); }}>${x.i ? html`<i><ha-icon .icon=${x.i}></ha-icon></i>` : nothing}<span>${x.n}</span>${x.v === cur ? html`<ha-icon class="ok" icon="mdi:check"></ha-icon>` : nothing}</button>`)}`, m);
  for (const t of ["pointerdown", "click"]) m.addEventListener(t, (e) => e.stopPropagation());
  m.addEventListener("keydown", (e) => { e.stopPropagation(); const l = [...m.querySelectorAll("button")], i = l.indexOf((m.getRootNode() as ShadowRoot).activeElement as any), d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); l[(i + d + l.length) % l.length].focus(); } else if (e.key === "Tab") close(); });
  const away = (e: Event) => { if (!e.composedPath().includes(m)) close(); };
  m.addEventListener("toggle", (e: any) => { if (e.newState !== "closed") return; removeEventListener("scroll", away, true); removeEventListener("resize", close); if (live === m) live = undefined; anchor.setAttribute("aria-expanded", "false"); if ((m.getRootNode() as ShadowRoot).activeElement && m.contains((m.getRootNode() as ShadowRoot).activeElement)) anchor.focus({ preventScroll: true }); m.remove(); });
  root.append(m); m.showPopover(); live = m; anchor.setAttribute("aria-expanded", "true");
  // Unter die Taste, und nach oben, wenn darunter kein Platz ist
  const a = anchor.getBoundingClientRect(), w = Math.max(m.offsetWidth, Math.min(a.width, 420)), up = innerHeight - a.bottom - 16, down = a.top - 16, top = m.scrollHeight > up && down > up, h = Math.min(m.scrollHeight, top ? down : up);
  m.style.width = w + "px"; m.style.maxHeight = h + "px"; m.style.left = Math.max(8, Math.min(innerWidth - w - 8, a.width > 120 ? a.left : a.right - w)) + "px"; m.style.top = (top ? a.top - h - 8 : a.bottom + 8) + "px"; m.style.transformOrigin = top ? "bottom right" : "top right";
  (m.querySelector<HTMLElement>("[aria-checked=true]") ?? m.querySelector("button"))?.focus({ preventScroll: true }); m.querySelector("[aria-checked=true]")?.scrollIntoView({ block: "nearest" });
  addEventListener("scroll", away, true); addEventListener("resize", close);
}
export const menuCss = css`
  .menu{position:fixed;inset:auto;margin:0;border:0;padding:7px;min-width:210px;max-width:min(420px,calc(100vw - 16px));overflow:auto;overscroll-behavior:contain;border-radius:min(28px,calc(var(--r) + 2px));background:var(--menu,#26272c);color:var(--ink);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ink) 9%,transparent),0 16px 44px rgba(0,0,0,.5);font-size:14.5px;scrollbar-width:none}
  .menu:popover-open{display:grid;gap:3px;animation:menu .16s cubic-bezier(.2,.8,.2,1)}@keyframes menu{from{opacity:0;transform:scale(.94)}}
  .menu button{display:flex;align-items:center;gap:12px;width:100%;min-height:46px;padding:4px 14px 4px 5px;border-radius:min(23px,var(--r));font-weight:560;text-align:left;transition:background .15s}.menu button:not(:has(i)){padding-left:16px}.menu button:hover,.menu button:focus-visible{background:color-mix(in srgb,var(--ink) 9%,transparent)}.menu button:focus-visible{outline-offset:-2px}
  .menu i{width:36px;height:36px;border-radius:min(18px,var(--r));display:grid;place-items:center;background:var(--btn);color:var(--k);--mdc-icon-size:20px}.menu span{flex:1}.menu .ok{--mdc-icon-size:18px;color:var(--ink)}
  .menu [aria-checked=true]{background:color-mix(in srgb,var(--k) 24%,transparent)}.menu [aria-checked=true] i{background:var(--k);color:#0a0b0d}
  :host([look~=light]) .menu i,:host([look~=glass-light]) .menu i{color:color-mix(in srgb,var(--k) 62%,#000)}
  :host([look~=oled]) .menu{--menu:#131417}:host([look~=light]) .menu{--menu:#fff}:host([look~=glass]) .menu{--menu:rgba(30,32,42,.88)}:host([look~=glass-light]) .menu{--menu:rgba(250,252,255,.94)}:host([look^=glass]) .menu{-webkit-backdrop-filter:blur(24px);backdrop-filter:blur(24px)}`;
