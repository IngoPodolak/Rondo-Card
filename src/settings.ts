import { live, type Obj } from "./config.ts";
import type { Hass, Opt } from "./ha.ts";
import { HA_DESIGN } from "./design.js";
/** Zentrale Einstellungen. „Für alle“ liegt im Systemspeicher von Home Assistant, „nur mich“ beim Benutzer. */
export const BASE: Obj = {
  symg_tap: "toggle", symg_hold: "popup", symr_tap: "popup", symr_hold: "toggle", btn_tap: "toggle", btn_hold: "mode", tile_tap: "grow", tile_hold: "popup",
  press: 500, reset: 10, light_tile: "two", light_room: "one", light_color: true, cover: "closed", angle: "deg", angle0: 90, angle100: 0,
  style: "auto", glass: "auto", corners: "round", hc_card: true, lock: 120, ask_outlet: true, room_line: "climate", room_buttons: ["temperature", "cover", "motion", "light"], room_gap: "keep", room_fill: "light", media_links: {}, header: "show",
};
const OLD = { standard: "dark", glass: "frosted" };
export type Scope = "user" | "system";
class Settings extends EventTarget {
  /** Zählt jede Änderung, damit Kacheln wissen, ob ihre Farbwelt noch stimmt. */
  turn = 0;
  data: Record<Scope, Obj> = { user: {}, system: {} };
  hc?: Obj; ready = false; private conn: any; anim = "full";
  constructor() { super(); try { this.anim = localStorage.getItem("rondo-anim") || "full"; } catch { /* gesperrt */ } }
  /** Einmal je Verbindung abonnieren, jede Änderung erscheint sofort auf allen Geräten. */
  connect(h: Hass) {
    if (!h?.connection || this.conn === h.connection) return;
    this.conn = h.connection;
    const sub = (type: string, key: string, f: (v: any) => void) => h.connection.subscribeMessage((m: any) => { f(m.value); this.ping(); }, { type, key }).catch(() => {});
    sub("frontend/subscribe_user_data", "rondo", (v) => (this.data.user = v || {}));
    sub("frontend/subscribe_system_data", "rondo", (v) => { this.data.system = v || {}; this.ready = true; });
    sub("frontend/subscribe_user_data", "hc_glass", (v) => (this.hc = v || undefined));
    // Räume und Sperren kommen von der Integration. Fehlt sie, fragt Rondo nach jeder neuen Verbindung noch einmal.
    let on = false; const c = h.connection, ask = () => { if (on) return; on = true; c.subscribeMessage((m: any) => { live.server = !!m; live.rooms = m?.rooms ?? {}; live.locks = m?.locks ?? {}; live.plans = m?.plans ?? {}; live.house = m?.house; live.sun = m?.sun; live.thermostats = m?.thermostats ?? {}; live.reminders = m?.reminders; live.jobs = m?.jobs; this.ping(); }, { type: "rondo/subscribe" }).catch(() => { on = false; }); };
    ask(); c.addEventListener?.("ready", ask);
  }
  ping() {
    // „Für alle“ gewähltes Design ist die Vorgabe sämtlicher eigenen Karten, bis jemand selbst wählt
    const a = this.all, s = (OLD as Obj)[a.style] ?? a.style; HA_DESIGN.fallback(s && s !== "auto" ? { style: s === "frosted" && a.glass === "light" ? "frosted_light" : s, transparency: a.transparency ?? 55, blur: a.blur ?? 18 } : undefined);
    this.turn++; this.dispatchEvent(new Event("change")); }
  get all(): Obj { return { ...BASE, ...this.data.system, ...this.data.user }; }
  get opt(): Opt { return this.all as unknown as Opt; }
  /** Wert, der ohne eigene Angabe gelten würde. */
  under(scope: Scope, k: string) { return scope === "user" ? this.data.system[k] ?? BASE[k] : BASE[k]; }
  set(h: Hass, scope: Scope, k: string, v: any) {
    const d = { ...this.data[scope] };
    if (v === this.under(scope, k)) delete d[k]; else d[k] = v;
    // Wer „für alle“ ändert, soll das Ergebnis auch selbst sehen
    if (scope === "system" && k in this.data.user) { const u = { ...this.data.user }; delete u[k]; this.save(h, "user", u); }
    return this.save(h, scope, d);
  }
  save(h: Hass, scope: Scope, d: Obj) { this.data[scope] = d; this.ping(); return h.callWS({ type: `frontend/set_${scope}_data`, key: "rondo", value: d }); }
  setAnim(v: string) { this.anim = v; try { localStorage.setItem("rondo-anim", v); } catch { /* gesperrt */ } this.ping(); }
  /** Stil samt Glaswerten. Die Wahl liegt im gemeinsamen Speicher aller eigenen Karten. */
  get look(): { style: string; alpha: number; blur: number; light?: boolean } {
    const d = HA_DESIGN.now(), M: Obj = { none: "theme", dark: "standard", light: "light", oled: "oled", mirror: "mirror", frosted: "glass", frosted_light: "glass", liquid: "liquid", glow: "glow" };
    return { style: M[d.style], alpha: d.alpha, blur: d.blur, light: HA_DESIGN.glass(d.style) ? d.style === "frosted_light" : undefined };
  }
}
export const settings: Settings = ((globalThis as any).__rondoSettings ??= new Settings());

// ---------- Hell oder dunkel aus dem Hintergrundbild erkennen ----------
const lum = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const seen = new Map<string, boolean | undefined>();
export function brightBg(el: Element): boolean | undefined {
  const cs = getComputedStyle(el), v = (cs.getPropertyValue("--view-background") || cs.getPropertyValue("--lovelace-background")).trim();
  if (!v || v === "none") return undefined;
  if (seen.has(v)) return seen.get(v);
  seen.set(v, undefined);
  const url = /url\(["']?([^"')]+)/.exec(v)?.[1];
  if (!url) {
    const cols = [...v.matchAll(/#([0-9a-f]{6})\b|rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/gi)].map((m) => (m[1] ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [+m[2], +m[3], +m[4]]));
    if (cols.length) seen.set(v, cols.reduce((s, c) => s + lum(c[0], c[1], c[2]), 0) / cols.length > 0.55);
    return seen.get(v);
  }
  const im = new Image(); im.crossOrigin = "anonymous";
  im.onload = () => {
    try {
      const c = document.createElement("canvas"), x = c.getContext("2d")!; c.width = c.height = 16; x.drawImage(im, 0, 0, 16, 16);
      const d = x.getImageData(0, 0, 16, 16).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += lum(d[i], d[i + 1], d[i + 2]);
      seen.set(v, s / 256 > 0.55); settings.ping();
    } catch { /* fremder Server erlaubt kein Auslesen */ }
  };
  im.src = url;
  return undefined;
}

/** Dunkle Schrift heißt helles Design. Eine Ansicht darf ein anderes Design haben als Home Assistant selbst. */
let inks = new WeakMap<Element, { t: number; v: boolean }>();
function inkDark(el: Element, or: boolean): boolean {
  const c = inks.get(el); if (c && Date.now() - c.t < 4000) return c.v; if (!el.isConnected) return c?.v ?? or;
  const x = getComputedStyle(el).getPropertyValue("--primary-text-color").trim(), m = /^#([0-9a-f]{3,8})$/i.exec(x)?.[1], r = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(x), l = m ? (m.length < 6 ? [0, 1, 2].map((i) => parseInt(m[i] + m[i], 16)) : [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16))) : r ? [+r[1], +r[2], +r[3]] : undefined, v = l ? lum(l[0], l[1], l[2]) < 0.5 : or;
  inks.set(el, { t: Date.now(), v }); return v;
}
const bent = new WeakMap<HTMLElement, () => void>();
/** Farbwelt an ein Element schreiben: Stil, Ecken, Animation, Glaswerte. */
const worn = new WeakMap<Element, { n: number; th: any; at: number }>();
export function applyLook(el: HTMLElement, h: Hass) {
  HA_DESIGN.pane(el.shadowRoot, ".t,.mini,.sep");
  // Das Design zu ermitteln ist teuer und ändert sich selten: höchstens alle paar Sekunden nachsehen
  const w = worn.get(el), now = Date.now(); if (w && w.n === settings.turn && w.th === h.themes && now - w.at < 8000 && el.hasAttribute("look")) return;
  if (el.isConnected) worn.set(el, { n: settings.turn, th: h.themes, at: now + Math.random() * 4000 }); else worn.delete(el);
  const s = settings.all, l = settings.look, dark = h.themes?.darkMode !== false, G = ["glass", "liquid", "glow"].includes(l.style), bright = l.style === "liquid" ? false : G ? l.light ?? (s.glass === "auto" ? brightBg(el) ?? !dark : s.glass === "light") : false;
  const black = l.style === "oled" || l.style === "mirror", ink = l.style === "theme" && inkDark(el, !dark), g = bright ? "glass-light" : "glass"; el.toggleAttribute("frost", !black && l.style !== "theme" && l.style !== "glass");
  el.setAttribute("look", G ? (l.style === "glass" ? g : `${g} ${l.style}`) : l.style === "theme" ? (ink ? "theme light" : "theme") : l.style === "mirror" ? "oled mirror" : l.style === "light" ? "light" : l.style === "oled" ? "oled" : l.style === "standard" && s.style === "auto" ? "standard" : dark ? "standard" : "light");
  el.setAttribute("corners", s.corners); el.setAttribute("anim", settings.anim);
  // Auf Glas bleibt immer so viel Fläche stehen, dass Text lesbar ist
  el.style.setProperty("--a", String(Math.min(0.95, Math.max(bright ? 0.5 : l.style === "glass" ? 0.04 : 0.3, l.alpha)))); el.style.setProperty("--blur", l.blur + "px");
  const lq = l.style === "liquid", Q = HA_DESIGN.GLASS, V: Obj = lq ? { "--lq-face": Q.face(l.alpha), "--lq-rim": Q.rim, "--lq-ink": Q.ink, "--lq-blur": Q.blur(l.blur) } : {};
  for (const k of ["--lq-face", "--lq-rim", "--lq-ink", "--lq-blur"]) V[k] ? el.style.setProperty(k, V[k]) : el.style.removeProperty(k);
  if (el.shadowRoot && (lq || bent.has(el))) { if (!bent.has(el)) bent.set(el, HA_DESIGN.lens(el.shadowRoot, ".t,.mini", () => settings.look.style === "liquid")); bent.get(el)!(); }
}
// Der Umschalter wirkt sofort, auch in der Vorschau
let after: any; const fresh = () => { inks = new WeakMap(); settings.ping(); };
globalThis.addEventListener?.("ha-design", () => { fresh(); /* Die Ansicht wird bis zu 1,3 Sekunden später fertig eingefärbt */ clearTimeout(after); after = setTimeout(fresh, 1500); });
