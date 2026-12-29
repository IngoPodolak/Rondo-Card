// Kopfzeile von Home Assistant ausblenden, solange ein Dashboard mit Rondo offen ist. Ein kleiner Griff ganz oben holt sie zurück.
import { settings } from "./settings.ts";
import { board, dash, root } from "./extra.ts";
import { t } from "./i18n.ts";

// Beim Bearbeiten und in Unteransichten (Zurück-Pfeil) bleibt die Kopfzeile immer stehen
const sel = (peek: string) => (x: string) => ["phone", "hide"].map((w) => `:host([rondo-bare=${w}]${peek})>div${w === "phone" ? ".narrow" : ""}:not(.edit-mode):not(:has(>.header ha-icon-button-arrow-prev))${x}`).join(","), all = sel(""), at = sel("[rondo-peek]");
const css = `#rondo-grip,#rondo-top{display:none}
${all(">.header")}{transform:translateY(-100%);visibility:hidden;transition:transform .22s ease,visibility .22s}
${at(">.header")}{transform:none;visibility:visible}
${all(">hui-view-container")}{--header-height:0px;padding-top:calc(var(--safe-area-inset-top,0px) + 20px)}
${all("~#rondo-grip")}{display:block;position:absolute;z-index:3;top:var(--safe-area-inset-top,0px);left:50%;width:96px;height:24px;margin:0 0 0 -48px;padding:0;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
/* Unter Uhr und Kamera liegt beim Scrollen nur der Hintergrund, keine Kachel */
${all("~#rondo-top")}{--e:var(--safe-area-inset-top,0px);display:block;position:fixed;inset:0;z-index:3;pointer-events:none;background:var(--primary-background-color);-webkit-mask:linear-gradient(#000 var(--e),transparent calc(var(--e)*1.14));mask:linear-gradient(#000 var(--e),transparent calc(var(--e)*1.14))}
#rondo-top::before{content:"";position:absolute;inset:0;background:var(--view-background,var(--lovelace-background,var(--ha-panel-background,var(--primary-background-color))));opacity:var(--view-background-opacity)}
#rondo-grip::before{content:"";position:absolute;left:50%;top:7px;width:38px;height:4px;margin-left:-19px;border-radius:2px;background:#fff;opacity:.7;box-shadow:0 0 0 .5px rgba(0,0,0,.35),0 1px 3px rgba(0,0,0,.35)}
#rondo-grip:focus-visible{outline:2.5px solid #5ba4fc;outline-offset:-3px;border-radius:12px}
@media (prefers-reduced-motion:reduce){${all(">.header")}{transition:none}}`;

let tm: any, from = 0;
const host = (): HTMLElement | undefined => root()?.host;
const hide = () => { clearTimeout(tm); host()?.removeAttribute("rondo-peek"); };
function show() {
  const h = host(); if (!h) return; if (h.hasAttribute("rondo-peek")) return hide();
  h.setAttribute("rondo-peek", ""); from = scrollY; clearTimeout(tm); tm = setTimeout(hide, 10000);
}
/** Das Hintergrundbild steht nur am Hintergrund selbst, der Streifen oben übernimmt es von dort. */
const seen = new WeakSet<Element>(), VB = ["--view-background", "--view-background-opacity"];
function paint(r: any) {
  const b = r.querySelector("hui-view-background") as HTMLElement | null, s = r.querySelector("#rondo-top") as HTMLElement | null; if (!b || !s) return;
  for (const k of VB) { const v = b.style.getPropertyValue(k); if (s.style.getPropertyValue(k) !== v) v ? s.style.setProperty(k, v) : s.style.removeProperty(k); }
  if (!seen.has(b)) { seen.add(b); new MutationObserver(() => paint(r)).observe(b, { attributes: true, attributeFilter: ["style"] }); }
}
/** Passt die offene Oberfläche an. Läuft bei jeder Änderung mit, macht aber nur bei einem Unterschied etwas. */
export function bare() {
  const r = root(), h = r?.host as HTMLElement | undefined; if (!r || !h) return;
  const w = board.has && board.key === dash() && ["phone", "hide"].includes(settings.all.header) ? settings.all.header : "";
  if (!w) { if (h.hasAttribute("rondo-bare")) { h.removeAttribute("rondo-bare"); h.removeAttribute("rondo-peek"); } return; }
  if (!r.querySelector("#rondo-grip")) {
    const s = document.createElement("style"), b = document.createElement("button"), o = document.createElement("div"); o.id = "rondo-top"; s.textContent = css; b.id = "rondo-grip"; b.type = "button"; b.onclick = show; r.append(s, b, o);
  }
  r.querySelector("#rondo-grip").setAttribute("aria-label", t("Kopfzeile zeigen")); if (h.getAttribute("rondo-bare") !== w) h.setAttribute("rondo-bare", w); paint(r);
}
if (!(globalThis as any).__rondoBar && globalThis.document) {
  (globalThis as any).__rondoBar = true; settings.addEventListener("change", bare);
  addEventListener("scroll", () => { if (Math.abs(scrollY - from) > 30) hide(); }, { passive: true }); addEventListener("location-changed", () => { hide(); setTimeout(bare, 400); });
  // Antippen außerhalb der Kopfzeile schließt sie wieder, ihr eigenes Menü nicht
  addEventListener("pointerdown", (e) => { const h = host(); if (h?.hasAttribute("rondo-peek") && !e.composedPath().some((x) => x instanceof Element && (x.id === "rondo-grip" || x.classList.contains("header") || /dropdown|menu|dialog/i.test(x.tagName)))) hide(); }, true);
}
