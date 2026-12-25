// Karten von Home Assistant und anderen Entwicklern innerhalb von Rondo.
import type { Obj } from "./config.ts";
import type { Hass } from "./ha.ts";
const HC = "home-connect-card";
let helpers: any;
export const loadHelpers = async () => (helpers ??= await (window as any).loadCardHelpers?.());
/** Erstellte Karten bleiben erhalten, solange ihr Besitzer sichtbar ist. */
export class Foreign {
  private made = new Map<string, any>();
  private later: () => void;
  constructor(later: () => void) { this.later = later; }
  get(c: Obj, h: Hass): any {
    const k = JSON.stringify(c); let el = this.made.get(k);
    if (!el) {
      if (c.type === "custom:" + HC && customElements.get(HC)) { el = document.createElement(HC); el.setConfig(c); }
      else if (helpers) el = helpers.createCardElement(c);
      else { loadHelpers().then(this.later); return undefined; }
      el.addEventListener("ll-rebuild", (e: Event) => { e.stopPropagation(); this.made.delete(k); this.later(); });
      this.made.set(k, el);
    }
    el.hass = h; return el;
  }
  update(h: Hass) { for (const el of this.made.values()) el.hass = h; }
  clear() { this.made.clear(); }
}
/** Mehrere Karten werden zu einem Stapel, eine einzelne bleibt, wie sie ist. */
export const cardsOf = (c?: Obj): Obj[] => (!c ? [] : c.type === "vertical-stack" ? c.cards ?? [] : [c]);
export const cardOf = (l: Obj[]): Obj => (l.length === 1 ? l[0] : { type: "vertical-stack", cards: l });
