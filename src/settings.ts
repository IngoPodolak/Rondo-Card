import { live, type Obj } from "./config.ts";
import type { Hass, Opt } from "./ha.ts";
/** Zentrale Einstellungen. „Für alle“ liegt im Systemspeicher von Home Assistant, „nur mich“ beim Benutzer. */
export const BASE: Obj = {
  symg_tap: "toggle", symg_hold: "popup", symr_tap: "popup", symr_hold: "toggle", btn_tap: "toggle", btn_hold: "mode", tile_tap: "grow", tile_hold: "popup",
  press: 500, reset: 10, light_tile: "two", light_room: "one", light_color: true, cover: "closed", angle: "deg", angle0: 90, angle100: 0,
  style: "auto", glass: "auto", transparency: 55, blur: 18, corners: "round", hc_card: true, lock: 120, ask_outlet: true, room_line: "climate",
};
export type Scope = "user" | "system";
class Settings extends EventTarget {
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
    let on = false; const c = h.connection, ask = () => { if (on) return; on = true; c.subscribeMessage((m: any) => { live.server = !!m; live.rooms = m?.rooms ?? {}; live.locks = m?.locks ?? {}; live.plans = m?.plans ?? {}; live.house = m?.house; live.sun = m?.sun; live.thermostats = m?.thermostats ?? {}; this.ping(); }, { type: "rondo/subscribe" }).catch(() => { on = false; }); };
    ask(); c.addEventListener?.("ready", ask);
  }
  ping() { this.dispatchEvent(new Event("change")); }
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
  /** Stil samt Glaswerten. „Wie das Dashboard“ nimmt Farben, Rundung und Unschärfe aus dem Design der Ansicht. */
  get look(): { style: string; alpha: number; blur: number } {
    const a = this.all;
    return { style: a.style === "auto" ? "theme" : a.style, alpha: (100 - a.transparency) / 100, blur: a.blur };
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
const inks = new WeakMap<Element, { t: number; v: boolean }>();
function inkDark(el: Element, or: boolean): boolean {
  const c = inks.get(el); if (c && Date.now() - c.t < 4000) return c.v; if (!el.isConnected) return c?.v ?? or;
  const x = getComputedStyle(el).getPropertyValue("--primary-text-color").trim(), m = /^#([0-9a-f]{3,8})$/i.exec(x)?.[1], r = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(x), l = m ? (m.length < 6 ? [0, 1, 2].map((i) => parseInt(m[i] + m[i], 16)) : [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16))) : r ? [+r[1], +r[2], +r[3]] : undefined, v = l ? lum(l[0], l[1], l[2]) < 0.5 : or;
  inks.set(el, { t: Date.now(), v }); return v;
}
/** Schwarzer Hintergrund und schwarze Kacheln: ein OLED-Design. Ein Hintergrundbild spricht dagegen. */
const blacks = new WeakMap<Element, { t: number; v: boolean }>();
export function rgba(x: string): number[] | undefined { x = x.trim(); if (x === "black") return [0, 0, 0, 1]; if (x === "transparent") return [0, 0, 0, 0]; const m = /^#([0-9a-f]{3,8})$/i.exec(x)?.[1]; if (m) { const w = m.length < 6 ? [...m].map((c) => parseInt(c + c, 16)) : m.match(/../g)!.map((c) => parseInt(c, 16)); return [w[0], w[1], w[2], w[3] === undefined ? 1 : w[3] / 255]; } const r = /^rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)(?:[,/ ]+([\d.]+)(%?))?\)$/.exec(x); return r ? [+r[1], +r[2], +r[3], r[4] === undefined ? 1 : +r[4] / (r[5] ? 100 : 1)] : undefined; }
function black(el: Element): boolean {
  const c = blacks.get(el); if (c && Date.now() - c.t < 4000) return c.v; if (!el.isConnected) return c?.v ?? false;
  const cs = getComputedStyle(el), g = (...k: string[]) => { for (const x of k) { const v = cs.getPropertyValue(x).trim(); if (v) return rgba(v); } return undefined; }, bg = g("--primary-background-color"), card = g("--bubble-button-main-background-color", "--bubble-main-background-color", "--ha-card-background", "--card-background-color"), pic = /url\(|gradient\(/.test(cs.getPropertyValue("--view-background") + cs.getPropertyValue("--lovelace-background"));
  const v = !!bg && !!card && !pic && lum(bg[0], bg[1], bg[2]) < 0.012 && lum(card[0], card[1], card[2]) * card[3] < 0.03; blacks.set(el, { t: Date.now(), v }); return v;
}
/** Farbwelt an ein Element schreiben: Stil, Ecken, Animation, Glaswerte. */
export function applyLook(el: HTMLElement, h: Hass) {
  const s = settings.all, l = settings.look, dark = h.themes?.darkMode !== false, bright = l.style === "glass" ? (s.glass === "auto" ? brightBg(el) ?? !dark : s.glass === "light") : false;
  const ink = l.style === "theme" && inkDark(el, !dark), mirror = l.style === "oled" || (l.style === "theme" && !ink && black(el)); el.toggleAttribute("frost", !mirror);
  el.setAttribute("look", l.style === "glass" ? (bright ? "glass-light" : "glass") : l.style === "theme" ? (ink ? "theme light" : mirror ? "theme mirror" : "theme") : l.style === "oled" ? "oled mirror" : dark ? "standard" : "light");
  el.setAttribute("corners", s.corners); el.setAttribute("anim", settings.anim);
  // Auf Glas bleibt immer so viel Fläche stehen, dass Text lesbar ist
  el.style.setProperty("--a", String(Math.min(0.95, Math.max(bright ? 0.5 : 0.38, l.alpha)))); el.style.setProperty("--blur", l.blur + "px");
}
