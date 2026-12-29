// Kopfzeile von Home Assistant ausblenden, solange ein Dashboard mit Rondo offen ist. Ein kleiner Griff ganz oben holt sie zurück.
import { settings } from "./settings.ts";
import { board, dash, root } from "./extra.ts";
import { t } from "./i18n.ts";

// Beim Bearbeiten und in Unteransichten (Zurück-Pfeil) bleibt die Kopfzeile immer stehen
const sel = (peek: string) => (x: string) => ["phone", "hide"].map((w) => `:host([rondo-bare=${w}]${peek})>div${w === "phone" ? ".narrow" : ""}:not(.edit-mode):not(:has(>.header ha-icon-button-arrow-prev))${x}`).join(","), all = sel(""), at = sel("[rondo-peek]");
const css = `#rondo-grip{display:none}
${all(">.header")}{transform:translateY(-100%);visibility:hidden;transition:transform .22s ease,visibility .22s}
${at(">.header")}{transform:none;visibility:visible}
${all(">hui-view-container")}{--header-height:0px;padding-top:calc(var(--safe-area-inset-top,0px) + 16px)}
${all("~#rondo-grip")}{display:block;position:absolute;z-index:3;top:var(--safe-area-inset-top,0px);left:50%;width:96px;height:24px;margin:0 0 0 -48px;padding:0;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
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
/** Passt die offene Oberfläche an. Läuft bei jeder Änderung mit, macht aber nur bei einem Unterschied etwas. */
export function bare() {
  const r = root(), h = r?.host as HTMLElement | undefined; if (!r || !h) return;
  const w = board.has && board.key === dash() && ["phone", "hide"].includes(settings.all.header) ? settings.all.header : "";
  if (!w) { if (h.hasAttribute("rondo-bare")) { h.removeAttribute("rondo-bare"); h.removeAttribute("rondo-peek"); } return; }
  if (!r.querySelector("#rondo-grip")) {
    const s = document.createElement("style"), b = document.createElement("button"); s.textContent = css; b.id = "rondo-grip"; b.type = "button"; b.onclick = show; r.append(s, b);
  }
  r.querySelector("#rondo-grip").setAttribute("aria-label", t("Kopfzeile zeigen")); if (h.getAttribute("rondo-bare") !== w) h.setAttribute("rondo-bare", w);
}
if (!(globalThis as any).__rondoBar && globalThis.document) {
  (globalThis as any).__rondoBar = true; settings.addEventListener("change", bare);
  addEventListener("scroll", () => { if (Math.abs(scrollY - from) > 30) hide(); }, { passive: true }); addEventListener("location-changed", hide);
  // Antippen außerhalb der Kopfzeile schließt sie wieder, ihr eigenes Menü nicht
  addEventListener("pointerdown", (e) => { const h = host(); if (h?.hasAttribute("rondo-peek") && !e.composedPath().some((x) => x instanceof Element && (x.id === "rondo-grip" || x.classList.contains("header") || /dropdown|menu|dialog/i.test(x.tagName)))) hide(); }, true);
}
