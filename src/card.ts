import { LitElement, html, css, svg, nothing, type TemplateResult } from "lit";
import { expand, isList, KINDS, live, merged, tidy, validate, type Obj, type Sel } from "./config.ts";
import * as H from "./ha.ts";
import type { Fn, Hass } from "./ha.ts";
import { slotsOf, LOCK, effective, target, tracked, primary, iconOf, hvacColor, goalColor, hvacIcon, type Eff, type Target } from "./auto.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks, named } from "./style.ts";
import { isBeside, openWindow, tick, windowFor } from "./window.ts";
import { canTrend } from "./trends.ts";
import { board, noDetails } from "./extra.ts";
import { demo } from "./demo.ts";
import { Foreign } from "./foreign.ts";
import { cfgRef } from "./ui.ts";
import * as P from "./plan.ts";
import { lampIcon } from "./lamp.ts";
import { shade, shadeCss } from "./shade.ts";
import { menuCss, openMenu } from "./menu.ts";

const WHITE = "linear-gradient(90deg,#ff9234,#ffdfae 50%,#bcd9ff)", HUE = "linear-gradient(90deg,#ff7a6b,#ffc447 14%,#8fdc7a 30%,#5fd6d0 48%,#6da8ff 62%,#b78cff 76%,#ff7fb8 90%,#ff7a6b)";
const HUES: [number, string][] = [[15, "Rot"], [40, "Orange"], [70, "Gelb"], [160, "Grün"], [185, "Türkis"], [205, "Himmelblau"], [255, "Blau"], [320, "Violett"], [361, "Rot"]];
const LABEL: Record<string, string> = { bri: "Helligkeit", white: "Weißton", hue: "Farbe", pos: "Rollladen", tilt: "Winkel", temp: "Solltemperatur", hum: "Sollfeuchte", fan: "Stufe", vol: "Lautstärke", seek: "Stelle", lock: "Sperrdauer", num: "Wert" };
const fire = (el: EventTarget, type: string, detail: any) => el.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
const clamp = (v: number, a = 0, b = 100) => Math.min(b, Math.max(a, v));
/** Bilder, die sich nicht laden ließen. Dann erscheint das Symbol. */
const bad = new Set<string>();
interface Act { zone: "sym" | "btn" | "tile"; x?: Target; b?: Obj }

export class RondoCard extends LitElement {
  static properties = { hass: { attribute: false }, sel: { attribute: false }, edit: { type: Boolean }, bare: { type: Boolean }, room: { attribute: false }, expanded: { attribute: false }, preview: { attribute: false }, _c: { state: true }, _open: { state: true }, _m: { state: true }, _ask: { state: true }, _tight: { state: true } };
  declare hass: Hass; declare sel?: Sel; declare edit: boolean; declare bare: boolean; declare room?: string; declare preview: boolean; connectedWhileHidden = true; declare expanded?: boolean;
  declare _c?: Obj; declare _open: boolean; declare _m?: { k: string; fn: Fn }; declare _ask?: { n: string; q: string; at?: string; run: () => void }; declare _tight: number;
  private raw_?: Obj; private rooms?: any; private fx = new Foreign(() => this.requestUpdate());
  private e!: Eff; private ids: string[] = []; private fns: Fn[] = []; private pend = new Map<string, { p: number; t: number; s: any[] }>();
  private g?: any; private last = 0; private ate = false; private ro?: ResizeObserver; private tm: any; private askT: any; private w = 0; private seen = false;
  constructor() { super(); this._open = false; this._tight = 0; }
  static getConfigElement() { return document.createElement("rondo-card-editor"); }
  static getStubConfig() { return {}; }
  setConfig(c: Obj) { validate(c); this.raw_ = c; this._c = merged(c); this.toggleAttribute("part", KINDS.includes(c.kind)); }
  getCardSize() { return this._c?.size === "large" ? 4 : 1; }
  getGridOptions() { const s = this._c?.size; if (["trade", "energy"].includes(this._c?.kind)) return { columns: 12, rows: "auto", min_columns: 6 }; if (KINDS.includes(this._c?.kind)) return { columns: "full", rows: "auto", min_columns: 6 }; return { columns: s === "mini" ? 2 : s === "half" || (s === "square" && H.dom(this._c?.entity) === "sensor") ? 6 : 12, rows: "auto", min_columns: s === "mini" ? 1 : s === "half" ? 4 : 6 }; }
  private force = false;
  private onSet = () => { this.force = true; if (this.rooms !== live.rooms && this.raw_) { this.rooms = live.rooms; this._c = merged(this.raw_); } this.requestUpdate(); };
  connectedCallback() {
    super.connectedCallback(); this.toggleAttribute("grid", !((this.getRootNode() as ShadowRoot).host?.localName ?? "").startsWith("rondo-")); if (this.raw_) this._c = merged(this.raw_); settings.addEventListener("change", this.onSet);
    this.ro = new ResizeObserver(() => { const w = this.offsetWidth; if (Math.abs(w - this.w) > 2) { this.w = w; this._tight = 0; this.requestUpdate(); } }); this.ro.observe(this);
  }
  private clk: any;
  /** Die Stelle im Titel läuft mit, solange der Regler sichtbar ist. */
  private run() { const c = this._c, on = !!c?.entity && H.dom(c.entity) === "media_player" && this.isConnected && !!this.renderRoot.querySelector(".open [aria-label='" + t("Stelle") + "']") && H.player(this.hass, c.entity).playing; if (on && !this.clk) this.clk = setInterval(() => { if (!document.hidden) this.requestUpdate(); }, 1000); else if (!on && this.clk) { clearInterval(this.clk); this.clk = undefined; } }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.onSet); this.ro?.disconnect(); clearTimeout(this.tm); clearTimeout(this.askT); clearInterval(this.clk); this.clk = undefined; this.stop(); }
  shouldUpdate(ch: Map<string, any>) {
    if (ch.has("hass") && this.hass) { if (!this.edit) { tick(this.hass, this); board.connect(this.hass); } this.fx.update(this.hass); }
    // Kommt gleichzeitig ein neuer Zustand an, darf eine geänderte Einstellung nicht verloren gehen
    if (this.force) { this.force = false; return true; }
    // Freie Fenster sind auf der Seite unsichtbar, ihre Auslöser prüft die Zeile darüber
    if (this._c?.kind === "window" && !this.edit && this.hasUpdated && ch.size === 1 && ch.has("hass")) return false;
    // Hüllen reichen neue Zustände nur weiter, ob etwas zu zeichnen ist, weiß der Baustein darin
    if (this.pass(ch)) return false;
    if ((KINDS.includes(this._c?.kind) && this._c?.kind !== "section") || this._c?.demo || this._c?.floor) return true;
    if (ch.size !== 1 || !ch.has("hass")) return true;
    const o = ch.get("hass"), h = this.hass;
    return !o || o.locale !== h.locale || o.themes !== h.themes || o.entities !== h.entities || o.areas !== h.areas || this.ids.some((id) => o.states[id] !== h.states[id]);
  }
  private pass(ch: Map<string, any>): boolean {
    const o = ch.get("hass"), h = this.hass, c = this._c; if (!this.hasUpdated || ch.size !== 1 || !o || !h || !c || c.demo || h.demo || !(KINDS.includes(c.kind) || c.floor)) return false;
    if ((["locale", "themes", "entities", "devices", "areas", "floors"] as const).some((k) => o[k] !== h[k])) return false;
    const el = this.renderRoot.firstElementChild as any; if (!el?.localName.startsWith("rondo-") || el.localName === "rondo-card") return false; el.hass = h; return true;
  }
  /** Dieselbe Einstellung bleibt dasselbe Objekt, sonst hielte der Baustein sie für geändert. */
  private mc?: { c: Obj; r: any; o: Obj };
  private get mediaCfg(): Obj { const c = this._c!, r = this.room; if (this.mc?.c !== c || this.mc?.r !== r) this.mc = { c, r, o: { ...c, room: r } }; return this.mc!.o; }
  willUpdate(ch: Map<string, any>) {
    const h = this.hass; if (!h || !this._c) return;
    settings.connect(h); setLang(h);
    if (ch.has("_c")) { this._tight = 0; if (ch.get("_c")?.entity !== this._c.entity || ch.get("_c")?.area !== this._c.area) this._m = undefined; }
    const s = settings.all;
    if (!this.e || !KINDS.includes(this._c.kind) || this._c.kind === "section" || ch.has("_c")) { this.e = effective(h, this._c, s); this.ids = tracked(h, this._c, this.e); }
    applyLook(this, h);
  }
  /** Reicht der Platz für den Namen nicht, weicht erst die zweite Zeile, dann der Temperaturknopf. */
  updated() { this.run();
    const b = this.renderRoot.querySelector<HTMLElement>(".r .tx b"); if (!b || this._tight >= 2 || !b.clientWidth) return;
    if (this._tight === 0 ? b.scrollWidth > b.clientWidth + 1 : b.scrollHeight > b.clientHeight + 3 || b.scrollWidth > b.clientWidth + 1) { const n = this._tight + 1; queueMicrotask(() => (this._tight = n)); }
  }

  // ---------- Werte ----------
  private key = (f: Fn) => f.id + f.ids.join();
  private pct(f: Fn): number {
    const p = this.pend.get(this.key(f));
    if (p) { if (this.g?.fn && this.key(this.g.fn) === this.key(f)) return p.p; if (Date.now() - p.t < 2500 && f.ids.every((id, i) => this.hass.states[id] === p.s[i])) return p.p; this.pend.delete(this.key(f)); }
    return H.toPct(this.hass, f, H.raw(this.hass, f), this.e.o);
  }
  private val(f: Fn) { return this.pend.has(this.key(f)) ? H.fromPct(this.hass, f, this.pct(f), this.e.o) : H.raw(this.hass, f); }
  private text(f: Fn): string {
    if (f.id === "seek") { const T = (q: number) => { q = Math.max(0, Math.round(q || 0)); const m = Math.floor(q / 60), z = String(q % 60).padStart(2, "0"); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${z}` : `${m}:${z}`; }; return `${T(this.val(f))} / ${T(H.attr(this.hass, f.ids[0]).media_duration)}`; }
    const h = this.hass, o = this.e.o, p = Math.round(this.pct(f)), v = this.val(f);
    if (f.ids.every((id) => H.dead(h, id))) return t("Nicht erreichbar");
    switch (f.id) {
      case "bri": return v < 1 ? t("Aus") : `${Math.round(v)} %`;
      case "white": return isNaN(v) ? (H.anyOn(h, f.ids) ? "–" : t("Aus")) : `${num(Math.round(v / 10) * 10, 0)} K`;
      case "hue": return isNaN(v) ? "–" : t(HUES.find((x) => v < x[0])![1]);
      case "pos": { const s = o.cover === "closed" ? (p <= 0 ? t("Offen") : p >= 100 ? t("Zu") : `${p} % ${t("zu")}`) : p <= 0 ? t("Zu") : p >= 100 ? t("Offen") : `${p} % ${t("offen")}`; return H.moving(h, f.ids) && !this.g ? `${t("Fährt")}, ${s}` : s; }
      case "tilt": return isNaN(v) ? "–" : o.angle === "deg" ? `${H.angle(v, o)}°` : `${Math.round(v)} %`;
      case "hum": return isNaN(v) ? "–" : `${Math.round(v)} %`;
      case "temp": return isNaN(v) ? "–" : `${num(v)} ${h.config?.unit_system?.temperature ?? "°C"}`;
      case "num": return isNaN(v) ? "–" : `${num(v, 2, 0)}${h.states[f.ids[0]]?.attributes.unit_of_measurement ? " " + h.states[f.ids[0]].attributes.unit_of_measurement : ""}`;
      case "lock": { const m = H.STEPS[Math.round(v)]; if (this.g?.fn || this.pend.has(this.key(f))) return m === 0 ? t("Freigeben") : m < 0 ? t("Dauerhaft") : m < 60 ? `${m} ${t("Min.")}` : `${m / 60} ${t("Std.")}`; return v < 1 ? t("Melder aktiv") : `${t("Gesperrt")} ${this.until()}`.trim(); }
      case "fan": return v < 1 ? t("Aus") : `${Math.round(v)} %`;
      default: return isNaN(v) ? "–" : `${Math.round(v)} %`;
    }
  }
  /** Ausgeschaltetes Thermostat: Sollwert bleibt sichtbar, aber grau. */
  private rest(f: Fn) { return (f.id === "temp" || f.id === "hum") && f.ids.every((id) => this.hass.states[id]?.state === "off"); }
  private color(f: Fn): string {
    if (f.id === "seek") return "var(--te)";
    if (this.rest(f)) return "var(--mut)";
    const h = this.hass, on = H.anyOn(h, f.ids);
    if (["bri", "white", "hue"].includes(f.id)) return on ? (this.e.o.lightColor ? H.lightColor(h, f.ids) : "var(--ye)") : "var(--mut)";
    return { pos: "var(--bl)", tilt: "var(--bl)", temp: goalColor(h, f.ids[0], this.val(f)), hum: "var(--te)", fan: on ? "var(--cy)" : "var(--mut)", vol: "var(--te)", num: "var(--bl)", lock: this.val(f) >= 1 ? "var(--re)" : "var(--gr)" }[f.id as string]!;
  }
  private active(): Fn | undefined { return this._m?.fn ?? this.e.fn; }
  private temp(): string {
    const h = this.hass, r = this.e.r, id = r.temp; if (!id) return "–";
    const v = H.dom(id) === "sensor" ? h.states[id].state : H.attr(h, id).current_temperature;
    return isNaN(parseFloat(v)) ? "–" : num(v) + "°";
  }
  private state(id: string): string {
    const h = this.hass, s = h.states[id]; if (!s) return t("Nicht gefunden");
    if (s.state === "unavailable") return t("Nicht erreichbar");
    if (!isNaN(+s.state) && s.state !== "") { const v = +s.state; return `${num(v, Math.abs(v) >= 100 ? 0 : 1, 0)}${s.attributes.unit_of_measurement ? " " + s.attributes.unit_of_measurement : ""}`; }
    return h.formatEntityState?.(s) ?? s.state;
  }

  // ---------- Aktionen ----------
  private haptic(k = "light") { fire(window, "haptic", k); if (k === "medium") navigator.vibrate?.(18); }
  private ask(n: string, run: () => void, q = "Wirklich auslösen?", at?: string) { this._ask = { n, run, q, at }; clearTimeout(this.askT); this.askT = setTimeout(() => (this._ask = undefined), 7000); this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(".ask .yes")?.focus({ preventScroll: true })); }
  /** Jede Auslösung läuft hier durch, damit Schlösser und Tore ohne Ausnahme nachfragen. */
  private guard(ids: string[], ask: boolean, n: string, run: () => void) { if (ask || ids.some((id) => H.critical(this.hass, id))) this.ask(n, run); else if (settings.all.ask_outlet && H.asksOff(this.hass, ids)) this.ask(n, run, "Wirklich ausschalten?"); else run(); }
  private setMode(x: Target | undefined): boolean {
    let fns = x?.fns ?? []; const a = this.active();
    if (x?.word === "color") fns = [...x.fns, ...(this.e.fn && !x.fns.some((f) => f.id === this.e.fn!.id) ? [this.e.fn] : [])];
    else if (x && ["light", "power"].includes(x.word) && this.e.buttons.some((b) => expand("buttons", b).entity === "color")) fns = fns.filter((f) => f.id === "bri");
    if (!fns.length) return false;
    const i = a ? fns.findIndex((f) => this.key(f) === this.key(a)) : -1;
    this._m = { k: x!.word + x!.ids.join(), fn: fns[(i + 1) % fns.length] }; this.rearm(); return true;
  }
  private rearm() { clearTimeout(this.tm); const s = settings.all.reset; if (s && this._m) this.tm = setTimeout(() => { if (this.g) this.rearm(); else this._m = undefined; }, s * 1000); }
  /** Eigener Verlauf mit Auslösern, sonst der von Home Assistant. */
  private trend(id?: string) { if (id && canTrend(this.hass, { entity: id })) openWindow(this, { kind: "trend", ids: [id], name: H.label(this.hass, id) }, this.hass); else this.more(id, "history"); }
  private more(id?: string, view?: string) { if (id) fire(this, "hass-more-info", { entityId: id, ...(view ? { view } : {}) }); }
  private act(a: Act, how: "tap" | "hold") {
    const c = this._c!, h = this.hass, s = settings.all, ids = a.x?.ids ?? primary(c, this.e.r);
    if (a.x && this.direct(a.x)) return;
    const own = a.zone === "btn" ? a.b![how] : a.zone === "sym" ? expand("icon", c.icon)[how] : c[how] ?? "global";
    const zone = a.zone === "sym" ? (c.entity ? "symg" : "symr") : a.zone;
    const what = own === "global" ? s[`${zone}_${how}`] : own, first = ids[0] ?? this.e.r.temp;
    if (what && typeof what === "object") return fire(this, "hass-action", { config: { entity: first, tap_action: what }, action: "tap" });
    const x = a.x ?? target(h, c, this.e.r, this.e.o, c.entity ? "power" : this.e.r.lights.length ? "light" : this.e.r.covers.length ? "cover" : "temperature");
    switch (what) {
      case "toggle": {
        if (x.word === "motion") return this.e.r.guards.length ? this.lock(H.guarded(h, this.e.r) ? false : { minutes: settings.all.lock }) : this.more(first);
        if (["temperature", "color"].includes(x.word) && x.fns.length) return void this.setMode(x);
        const can = ids.length && !["sensor", "binary_sensor"].includes(H.dom(first)) && x.word !== "temperature";
        if (!can) return this.more(x.word === "temperature" ? this.e.r.temp ?? first : first);
        return this.guard(ids, !!a.b?.confirm, a.b?.name ?? (ids.length === 1 ? H.label(h, first) : x.name), () => { if (!H.toggle(this.hass, ids) && !this.setMode(x)) this.more(first); });
      }
      case "mode": if (!this.setMode(x)) this.more(x.word === "temperature" ? this.e.r.temp ?? first : first); return;
      case "popup": {
        // Knopf mit genau einem Gerät öffnet dieses Gerät, sonst öffnet sich der Raum
        const cfg = a.zone === "btn" && ids.length === 1 && !c.entity ? { entity: first } : c;
        if (a.zone === "btn" && !ids.length) return this.more(first);
        if (cfg === c && c.window && board.open(c.window)) return;
        return windowFor(h, cfg) ? void openWindow(this, cfg === c ? this.raw_! : cfg, h) : ["switch", "input_boolean", "sensor", "binary_sensor", "fan"].includes(H.dom(first)) && canTrend(h, { entity: first }) ? this.trend(first) : this.more(first);
      }
      case "grow": if ((c.size ?? "row") === "row" && this.e.footer.length) this._open = !this._open; else if (c.size !== "large") { if (c.window && board.open(c.window)) return; if (windowFor(h, c)) openWindow(this, this.raw_!, h); else this.more(first); } return;
      case "history": return this.trend(x.word === "temperature" ? this.e.r.climate ?? this.e.r.temp ?? first : first);
      case "more-info": return this.more(first);
    }
  }
  private lock(end: Parameters<typeof H.setLock>[3]) { this.haptic(); return void H.setLock(this.hass, this.e.r.guards, this.e.r.inv, end); }
  /** „bis 18:42“, an einem anderen Tag mit Wochentag. */
  private until(): string { const d = H.lockEnd(this.hass, this.e.r.guards, this.e.r.inv); if (!d) return ""; const l = this.hass.locale?.language, z = this.hass.locale?.time_zone === "server" ? this.hass.config?.time_zone : undefined, o = { hour: "2-digit", minute: "2-digit", timeZone: z } as const; return `${t("bis")} ${d.toLocaleString(l, +d - Date.now() > 72e6 || new Date().toLocaleDateString(l, { timeZone: z }) !== d.toLocaleDateString(l, { timeZone: z }) ? { weekday: "short", ...o } : o)}`; }
  /** Knöpfe mit eindeutiger Aktion führen immer genau diese aus. */
  private direct(x: Target): boolean {
    const h = this.hass, e = { entity_id: x.ids }, svc = { up: "open_cover", stop: "stop_cover", down: "close_cover" }[x.word];
    if (x.word === "hvac" || x.word === "fanmode") return true;
    const mp = { prev: "media_previous_track", next: "media_next_track", play: H.attr(h, x.ids[0]).supported_features & 16385 ? "media_play_pause" : "media_stop" }[x.word];
    if (mp) { h.callService("media_player", mp, e); return true; }
    if (x.word === "power" && H.dom(x.ids[0]) === "media_player") { const on = H.player(h, x.ids[0]).on, F = H.attr(h, x.ids[0]).supported_features; if (F & (on ? 256 : 128)) h.callService("media_player", on ? "turn_off" : "turn_on", e); return true; }
    if (svc) { this.guard(svc === "stop_cover" ? [] : x.ids, false, `${H.label(h, x.ids[0])}: ${x.name}`, () => this.hass.callService("cover", svc, e)); return true; }
    if (x.word === "minus" || x.word === "plus") {
      const f = x.fns[0]; if (!f) return true;
      const [lo, hi, st] = H.range(h, f), step = f.id === "temp" || f.id === "num" ? st : Math.max(st, f.id === "fan" ? 10 : 5), v = this.val(f);
      const n = clamp((isNaN(v) ? lo : v) + (x.word === "plus" ? step : -step), lo, hi); this.commit(f, H.toPct(h, f, n, this.e.o), n); return true;
    }
    return false;
  }
  private commit(f: Fn, p: number, v = H.fromPct(this.hass, f, p, this.e.o)) {
    this.pend.set(this.key(f), { p, t: Date.now(), s: f.ids.map((id) => this.hass.states[id]) });
    H.write(this.hass, f, v)?.catch?.(() => { this.pend.delete(this.key(f)); this.requestUpdate(); });
    this.requestUpdate(); setTimeout(() => this.requestUpdate(), 2600); this.rearm();
  }

  // ---------- Gesten: kurz, lang, wischen ----------
  private down = (e: PointerEvent) => {
    if (this.edit || e.button || this._ask) return;
    const path = e.composedPath() as HTMLElement[], z = path.find((x) => x.dataset?.z), s = path.find((x) => x.dataset?.fs); if (!z && !s) return;
    const row = path.find((x) => x.classList?.contains("r")), fn = s ? this.fns[+s.dataset.fs!] : row && this.active()?.id !== "temp" ? this.active() : undefined, box = (s ?? row ?? z!).getBoundingClientRect();
    this.ate = false; this.stop(); this.g = { x: e.clientX, y: e.clientY, id: e.pointerId, z, s, box, fn: undefined, cand: fn, p0: fn ? this.pct(fn) : 0, el: z };
    z?.classList.add("press");
    if (z) this.g.tm = setTimeout(() => { const g = this.g; if (!g || g.mv) return; g.done = true; z.classList.remove("press"); this.haptic("medium"); if (settings.anim !== "off") z.animate?.([{ filter: "brightness(1.6)" }, { filter: "none" }], 260); this.act(this.actOf(z), "hold"); }, settings.all.press);
    addEventListener("pointermove", this.mv, { passive: true }); addEventListener("pointerup", this.up); addEventListener("pointercancel", this.cancel);
  };
  private actOf(z: HTMLElement): Act {
    if (z.dataset.z === "btn") { const b = expand("buttons", this.e.buttons[+z.dataset.i!]); return { zone: "btn", b, x: target(this.hass, this._c!, this.e.r, this.e.o, b.entity) }; }
    return { zone: z.dataset.z as any };
  }
  private mv = (e: PointerEvent) => {
    const g = this.g; if (!g || g.done || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.mv) { if (Math.hypot(dx, dy) < 8) return; clearTimeout(g.tm); g.z?.classList.remove("press"); g.mv = true; if (Math.abs(dy) > Math.abs(dx) || !g.cand) { g.cand = undefined; return; } g.fn = g.cand; this.toggleAttribute("drag", true); }
    if (!g.fn) return;
    const p = g.s ? ((e.clientX - g.box.left) / g.box.width) * 100 : g.p0 + (dx / g.box.width) * 100;
    this.pend.set(this.key(g.fn), { p: clamp(p), t: Date.now(), s: [] }); this.requestUpdate();
  };
  private up = (e: PointerEvent) => {
    const g = this.g; if (!g || e.pointerId !== g.id) return;
    const p = g.fn && this.pend.get(this.key(g.fn))?.p; this.stop(); this.last = Date.now(); this.ate = true;
    if (g.done) return;
    // Gesendet wird erst beim Loslassen, das schont Antriebe und Funk
    if (g.fn && p !== undefined) return this.commit(g.fn, p);
    if (g.mv) return;
    if (g.s) return this.commit(this.fns[+g.s.dataset.fs], clamp(((e.clientX - g.box.left) / g.box.width) * 100));
    this.haptic(); this.act(this.actOf(g.z), "tap");
  };
  private cancel = () => { const g = this.g; if (g?.fn) this.pend.delete(this.key(g.fn)); this.stop(); this.requestUpdate(); };
  private stop() { const g = this.g; this.g = undefined; if (!g) return; clearTimeout(g.tm); g.z?.classList.remove("press"); this.toggleAttribute("drag", false); removeEventListener("pointermove", this.mv); removeEventListener("pointerup", this.up); removeEventListener("pointercancel", this.cancel); }
  /** Tastatur und Vorlesefunktion lösen Klicks ohne Zeiger aus. */
  private onClick = (e: MouseEvent) => {
    const path = e.composedPath() as HTMLElement[];
    if (this.edit) { const x = path.find((n) => n.dataset?.part); fire(this, "rondo-select", { part: x?.dataset.part ?? "tile", index: x?.dataset.i === undefined ? undefined : +x.dataset.i }); return; }
    const z = path.find((n) => n.dataset?.z); // Der Klick nach einer Geste gehört noch zu ihr, auch wenn er auf langsamen Geräten spät kommt
    if (!z) return; const late = this.ate && e.detail > 0; this.ate = false; if (late || Date.now() - this.last < 600) return;
    this.act(this.actOf(z), "tap");
  };
  private keyd = (e: KeyboardEvent) => {
    if (this.edit) return;
    const path = e.composedPath() as HTMLElement[], s = path.find((n) => n.dataset?.fs), z = path.find((n) => n.dataset?.z);
    if (z && e.key === "Enter" && e.shiftKey) { e.preventDefault(); this.act(this.actOf(z), "hold"); return; }
    if (s && /^(Arrow|Home|End)/.test(e.key)) {
      e.preventDefault(); const f = this.fns[+s.dataset.fs!], [lo, hi, st] = H.range(this.hass, f), step = Math.max(5, (st / (hi - lo)) * 100), p = this.pct(f);
      this.commit(f, e.key === "Home" ? 0 : e.key === "End" ? 100 : clamp(p + (/Right|Up/.test(e.key) ? 1 : -1) * (f.id === "temp" ? (st / (hi - lo)) * 100 : step)));
    }
  };

  // ---------- Zeichnen ----------
  private cls(p: string, i?: number) { const s = this.sel; if (!this.edit || !s || s.part === "tile") return ""; return s.part === p && (s.index === undefined || s.index === i) ? "sel" : "dim"; }
  private fill(f: Fn) {
    if (f.id === "temp") { const q = H.gauge(this.hass, f.ids[0], this.val(f)); return q ? html`<div class="fill" style="width:${q.pct}%;--c:${this.color(f)}"></div>` : nothing; }
    const p = this.pct(f), g = f.id === "white" ? WHITE : f.id === "hue" ? HUE : "";
    return g ? html`<div class="grad" style="background:${g}"></div>${isNaN(this.val(f)) ? nothing : html`<div class="pin" style="left:${clamp(p, 3, 97)}%"></div>`}` : html`<div class="fill ${this.g?.fn && this.key(this.g.fn) === this.key(f) ? "live" : ""}" style="width:${p}%;--c:${this.color(f)}"></div>`;
  }
  private slider(f: Fn, name = t(LABEL[f.id]), extra: any = nothing) {
    const i = this.fns.push(f) - 1, g = f.id === "white" || f.id === "hue";
    return html`<div class="s ${g ? "ink" : ""}" data-fs=${i} role="slider" tabindex="0" aria-label=${name} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(this.pct(f))} aria-valuetext=${this.text(f)}>${this.fill(f)}<span>${extra}${name}</span><b>${this.text(f)}</b></div>`;
  }
  private round(icon: string, l: string, run: () => void, on = "") { return html`<button class="b ${on ? "on" : ""}" style="--k:${on}" aria-label=${l} @click=${(e: Event) => { if (this.edit) return; e.stopPropagation(); this.haptic(); run(); }}><ha-icon .icon=${icon}></ha-icon></button>`; }
  private button(raw: any, i: number) {
    const h = this.hass, b = expand("buttons", raw), x = target(h, this._c!, this.e.r, this.e.o, b.entity), id = x.ids[0], d = H.dom(id), w = x.word, f = this.active();
    let name = x.name, icon = b.icon ?? x.icon, on = false, free = false, c = "var(--bl)", v = "", show = b.show;
    const gone = w === "temperature" ? (this.e.r.climate ? H.dead(h, this.e.r.climate) : this.temp() === "–") : !x.ids.length || x.ids.every((e) => H.dead(h, e));
    const mine = !!f && !!this._m && x.fns.some((q) => this.key(q) === this.key(f));
    if (w === "temperature" && !this.e.r.climate && !this.edit) return nothing; // Gemessenes steht im Text der Kachel, nicht als Knopf
    if (w === "temperature") { v = this.temp(); const k = this.e.r.climate && h.states[this.e.r.climate], act = k?.attributes.hvac_action, m = k?.state; on = !!k && (act ? ["heating", "cooling", "drying", "preheating"].includes(act) : !["off", "unavailable", "unknown"].includes(m)); c = act === "drying" ? "var(--te)" : k ? goalColor(h, this.e.r.climate!) : hvacColor(m); if (mine && f?.id === "temp") on = true; if (show === "auto") show = b.icon || k ? "icon" : "value"; }
    else if (w === "color") { on = f?.id === "white" || f?.id === "hue"; c = this.e.o.lightColor ? H.lightColor(h, x.ids) : "var(--ye)"; }
    else if (w === "motion") { const L = H.guarded(h, this.e.r), G = this.e.r.guards.length > 0; on = L || this.e.r.motion.some((e) => H.isOn(h, e)); free = G && !on; c = L ? "var(--re)" : "var(--gr)"; if (G) { v = L ? this.until() || t("Gesperrt") : t("Automatik aktiv"); name = t("Lichtsperre"); if (!b.icon) icon = LOCK[+L]; } }
    else if (["prev", "play", "next"].includes(w)) { on = w === "play" && H.player(h, id).playing; c = "var(--te)"; v = ""; }
    else if (w === "power" && d === "media_player") { on = H.player(h, id).on; c = "var(--te)"; }
    else if (["up", "stop", "down", "minus", "plus"].includes(w)) { const m = H.moving(h, x.ids); on = (w === "up" && m === "opening") || (w === "down" && m === "closing"); }
    else if (d === "light") { on = H.anyOn(h, x.ids); c = this.e.o.lightColor ? H.lightColor(h, x.ids) : "var(--ye)"; if (!b.icon && w !== "power") icon = mine && f!.id !== "bri" ? "mdi:palette" : lampIcon(h, x.ids, on); v = this.text({ id: "bri", ids: x.ids }); }
    else if (d === "cover") { on = x.ids.some((e) => H.coverPos(h, e) < 100) && !gone; v = this.text({ id: "pos", ids: x.ids }); if (H.moving(h, x.ids)) icon = H.canStop(h, x.ids) ? "mdi:stop" : icon; }
    else if (d === "sensor") { v = gone ? "–" : this.state(id); if (show === "auto") show = "value"; }
    else if (id) { on = !["scene", "button", "input_button"].includes(d) && H.isOn(h, id); c = d === "lock" ? "var(--re)" : d === "climate" ? goalColor(h, id) : d === "fan" ? "var(--cy)" : d === "media_player" ? "var(--te)" : c; if (d === "lock" && !b.icon) icon = on ? "mdi:lock-open-variant" : "mdi:lock"; v = d === "climate" && H.attr(h, id).current_temperature !== undefined ? num(H.attr(h, id).current_temperature) + "°" : this.state(id); }
    if (w === "hvac" || w === "fanmode") {
      const st = h.states[id], hv = w === "hvac", cur = hv ? st?.state : st?.attributes.fan_mode, o: string[] = (hv ? st?.attributes.hvac_modes : st?.attributes.fan_modes) ?? [];
      return html`<button class="b ${hv && cur !== "off" && !gone ? "on" : ""} ${gone ? "gone" : ""} ${this.cls("buttons", i)}" style="--k:${named(b.color) ?? hvacColor(cur)}" data-part="buttons" data-i=${i} aria-haspopup="menu" aria-expanded="false" aria-label="${b.name ?? x.name}${cur ? ", " + this.modeName(id, hv ? "hvac_mode" : "fan_mode", cur) : ""}" ?disabled=${gone}
        @pointerdown=${(e: Event) => !this.edit && e.stopPropagation()} @click=${(e: Event) => !this.edit && this.menu(e, id, hv ? "hvac_mode" : "fan_mode", b.name ?? x.name, o, cur)}><ha-icon .icon=${b.icon ?? x.icon}></ha-icon></button>`;
    }
    if (b.visible === "active" && !on && !this.edit) return nothing;
    if (show === "auto") show = "icon";
    return html`<button class="b ${on && !gone && b.state_color ? "on" : ""} ${free ? "free" : ""} ${gone ? "gone" : ""} ${this.cls("buttons", i)}" style="--k:${named(b.color) ?? c}" data-z="btn" data-part="buttons" data-i=${i} aria-label="${b.name ?? name}${v ? ", " + v : ""}">
      ${show !== "value" ? html`<ha-icon class=${d === "fan" && on && w !== "power" ? "spin" : ""} .icon=${icon}></ha-icon>` : nothing}${show !== "icon" && v ? html`<span>${v}</span>` : nothing}</button>`;
  }
  private line(f?: Fn): string {
    const c = this._c!, h = this.hass, r = this.e.r, out: string[] = [];
    // Raum in Ruhe: Temperatur und Feuchte. Beim Wischen und kurz danach steht dort der Wert, der sich gerade ändert.
    if (!c.entity && !this._m && !this.g?.fn && !(f && this.pend.has(this.key(f))) && settings.all.room_line === "climate") {
      const G = H.guarded(h, r), a = this.temp(), b = parseFloat(h.states[r.hum!]?.state), lock = G ? (this.until() ? `${t("Gesperrt")} ${this.until()}` : t("Melder gesperrt")) : "", more = [...this.doors(), ...(c.values || []).filter((id: string) => h.states[id]).map((id: string) => this.state(id))];
      if (a !== "–" || !isNaN(b)) return [lock, a === "–" ? "" : a.replace("°", ` ${h.config?.unit_system?.temperature ?? "°C"}`), isNaN(b) ? "" : G && a !== "–" ? "" : `${Math.round(b)} %`, ...more].filter(Boolean).join(", ");
    }
    const showTemp = !c.entity && r.temp;
    if (showTemp && f && !this._m && !this.g?.fn && !this.pend.has(this.key(f))) out.push(this.temp());
    if (c.entity && H.dom(c.entity) === "climate" && f?.id === "temp") {
      const st = h.states[c.entity], cur = st.attributes.current_temperature, off = st.state === "off";
      return [H.dead(h, c.entity) ? t("Nicht erreichbar") : this.modeName(c.entity, "hvac_mode", st.state), off && !this.g ? (cur === undefined ? "" : num(cur) + " °C") : `${cur === undefined ? "" : num(cur) + "° → "}${this.text(f)}`].filter(Boolean).join(", ");
    }
    if (f?.id === "lock") return this.text(f);
    if (c.entity && H.dom(c.entity) === "media_player" && !this.g?.fn && !(f && this.pend.has(this.key(f)))) { const p = H.player(h, c.entity), a = H.attr(h, c.entity); if (p.on) return p.title ? [p.by, p.title].filter(Boolean).join(" – ") : [a.app_name ?? a.source ?? this.state(c.entity), ...(c.values || []).filter((q: string) => h.states[q]).map((q: string) => this.state(q))].join(", "); }
    if (f && this.rest(f) && !this.g) out.push(t("Aus"));
    if (f) out.push(c.entity || f.id === "white" || f.id === "hue" ? (c.entity && f.id === "temp" ? `${t("Soll")} ${this.text(f)}` : this.text(f)) : f.id === "bri" ? (H.anyOn(h, f.ids) || this.g ? `${t("Licht")} ${this.text(f)}` : f.ids.every((i) => H.dead(h, i)) ? this.text(f) : t("Licht aus")) : f.id === "temp" ? `${this.temp()} → ${this.text(f)}` : this.text(f));
    else if (c.entity) out.push(this.state(c.entity));
    else if (r.lights.length) out.push(t(H.anyOn(h, r.lights) ? "Licht" : "Licht aus") + (H.anyOn(h, r.lights) ? ` ${t("an")}` : ""));
    else if (showTemp) out.push(this.temp());
    else { const b = H.badges(h, c, r, { window: t("Fenster offen"), motion: t("Bewegung erkannt") }).filter((x) => x.n); if (b[0]) out.push(b[0].n); }
    if (c.entity && H.attr(h, c.entity).current_temperature !== undefined) out.push(num(H.attr(h, c.entity).current_temperature) + "°");
    if (!c.entity && !this.g && !this._m) out.push(...this.doors());
    if (!c.entity && !this.g && H.guarded(h, r)) out.push(`${t("Melder gesperrt")} ${this.until()}`.trim());
    const pw = c.entity && !c.values && H.dom(c.entity) !== "sensor" && H.powerOf(h, c.entity); if (pw) out.push(this.state(pw));
    for (const id of c.values || []) if (h.states[id]) out.push(this.state(id));
    if (!c.entity && f?.id === "pos" && !this._m && !this.g?.fn && out.length) out[0] = `${t(H.attr(h, f.ids[0]).device_class === "blind" ? "Jalousie" : "Rollladen")} ${out[0]}`;
    if (!c.entity && !out.length) out.push(t("Keine Geräte"));
    const s = out.join(", "); return s && s[0].toUpperCase() + s.slice(1);
  }
  /** Schloss oder Tor des Raums, zum Beispiel „verriegelt“. */
  private doors() { return this._c!.entity ? [] : this.e.r.all.filter((id) => H.critical(this.hass, id) && !H.dead(this.hass, id) && H.dom(id) !== "alarm_control_panel").slice(0, 2).map((id) => this.state(id).toLowerCase()); }
  private window(ids: string[]) {
    const h = this.hass, id = ids[0], g = this.g?.fn, closed = clamp(100 - (g?.id === "pos" && g.ids.includes(id) ? this.val(g) : H.coverPos(h, id))), tilt = g?.id === "tilt" && g.ids.includes(id) ? this.val(g) : H.attr(h, id).current_tilt_position ?? 0;
    return shade(h, { closed, tilt: clamp(isNaN(tilt) ? 0 : tilt), blind: H.isBlind(h, id, this.e.o), move: H.moving(h, ids) });
  }
  private foot(raw: any): TemplateResult | typeof nothing {
    if (raw?.card) return this.fx.get(raw.card, this.hass) ?? nothing;
    const h = this.hass, b = expand("footer", raw), x = target(h, this._c!, this.e.r, this.e.o, b.entity), f = this.active(), call = (d: string, s: string, a: Obj = {}) => () => this.hass.callService(d, s, { entity_id: x.ids, ...a });
    const fns = (ids: Fn[]) => ids.map((q) => this.slider(q, b.name));
    const shown = (q: Fn) => !this.edit && !this.bare && !this._c!.footer && f && this.key(q) === this.key(f);
    const arrows = (ids: string[]) => { const go = (s: string, w: string) => () => this.guard(s === "stop_cover" ? [] : ids, b.confirm, `${H.label(h, ids[0])}: ${t(w)}`, () => this.hass.callService("cover", s, { entity_id: ids })); return html`${this.round("mdi:arrow-up", t("Auf"), go("open_cover", "Auf"))}${H.canStop(h, ids) ? this.round("mdi:stop", t("Stopp"), go("stop_cover", "Stopp")) : nothing}${this.round("mdi:arrow-down", t("Ab"), go("close_cover", "Ab"))}`; };
    if (this.bare && x.word === "brightness") return html`<div class="ctl">${x.fns.length ? this.slider(x.fns[0], b.name) : html`<div class="s flat"><span>${t("Alle Lampen")}</span><b>${t(H.anyOn(h, this.e.r.lights) ? "An" : "Aus")}</b></div>`}${this.round("mdi:power", t("Licht schalten"), () => H.toggle(this.hass, this.e.r.lights), H.anyOn(h, this.e.r.lights) ? (this.e.o.lightColor ? H.lightColor(h, this.e.r.lights) : "var(--ye)") : "")}</div>`;
    if (["brightness", "white"].includes(x.word)) return x.fns.length && !shown(x.fns[0]) ? html`${fns(x.fns)}` : nothing;
    if (x.word === "color") { const q = this._c!.footer && !this.bare ? x.fns : x.fns.filter((y) => y.id === "hue"); return q.length && !shown(q[0]) ? html`${fns(q)}` : nothing; }
    if (x.word === "presets") return x.fns.length ? html`<div class="chips">${[["Kerze", 2200], ["Warm", 2700], ["Neutral", 4000], ["Kalt", 6500]].map(([n, k]) => { const [lo, hi] = H.range(h, x.fns[0]), v = clamp(+k, lo, hi); return html`<button class="chip" aria-pressed=${Math.abs(this.val(x.fns[0]) - v) < 60} style="--k:rgb(${H.kelvin(+k).join(" ")})" @click=${() => !this.edit && this.commit(x.fns[0], H.toPct(h, x.fns[0], v, this.e.o), v)}>${t(n as string)}</button>`; })}</div>` : nothing;
    if (x.word === "cover" || (!x.word && H.dom(x.ids[0]) === "cover")) {
      if (!x.ids.length) return nothing;
      const pos = x.fns.find((q) => q.id === "pos"), name = b.name ?? (x.word ? x.name : H.label(h, x.ids[0]));
      return html`${this.window(x.ids)}<div class="ctl">${pos ? this.slider(pos, name) : html`<div class="s flat"><span>${name}</span><b>${this.text({ id: "pos", ids: x.ids })}</b></div>`}${arrows(x.ids)}</div>${this.bare && pos ? html`<div class="chips">${[["Offen", 100], ["Schatten", 50], ["Lüften", 15], ["Zu", 0]].map(([n, v]) => html`<button class="chip" style="--k:var(--bl)" aria-pressed=${Math.abs(this.val(pos) - +v) < 3} @click=${() => !this.edit && this.commit(pos, H.toPct(h, pos, +v, this.e.o), +v)}>${t(n as string)}</button>`)}</div>` : nothing}`;
    }
    if (x.word === "climate" || (!x.word && H.dom(x.ids[0]) === "climate")) return x.ids.length ? this.climate(x.ids[0], true, b.name) : nothing;
    if (x.word === "temperature" && x.ids.length) return this.climate(x.ids[0], false, b.name);
    if (x.word === "motion") {
      const r = this.e.r; if (!r.guards.length) return html`<div class="s flat"><span><ha-icon .icon=${x.icon}></ha-icon>${b.name ?? x.name}</span><b>${t(r.motion.some((e) => H.isOn(h, e)) ? "Bewegung erkannt" : "Ruhe")}</b></div>`;
      const L = H.guarded(h, r), end = H.lockEnd(h, r.guards, r.inv), dead = r.guards.every((e) => H.dead(h, e)), chip = (n: string, e: any, on: boolean) => html`<button class="chip" style="--k:${e ? "var(--re)" : "var(--gr)"}" aria-pressed=${on} ?disabled=${dead} @click=${() => !this.edit && this.lock(e)}>${t(n)}</button>`;
      return html`<div class="lab"><span>${b.name ?? x.name}</span><b class=${L ? "lk" : ""}>${dead ? t("Nicht erreichbar") : L ? html`<ha-icon icon="mdi:lock"></ha-icon>${t("Gesperrt")} ${this.until()}` : !this.bare && r.motion.some((e) => H.isOn(h, e)) ? t("Bewegung erkannt") : t("Aktiv")}</b></div>
        <div class="chips">${chip("Aktiv", false, !L && !dead)}${live.server || h.demo ? html`${chip("30 Min.", { minutes: 30 }, false)}${chip("2 Std.", { minutes: 120 }, false)}${chip("Bis morgen", { until: "06:00:00" }, false)}` : nothing}${chip(live.server || h.demo ? "Dauerhaft" : "Sperren", {}, L && !end)}</div>`;
    }
    if (x.word === "plan") return this.plans();
    if (["now", "seek", "volume", "source", "sound"].includes(x.word)) return x.ids.length ? this.media(x, b) : nothing;
    if (x.word === "tilt") {
      if (x.fns.length) return html`${fns(x.fns)}`;
      const ids = this.e.r.covers.filter((id) => (H.attr(h, id).supported_features ?? 0) & 48); if (!ids.length) return nothing;
      const go = (s: string) => () => this.hass.callService("cover", s, { entity_id: ids });
      return html`<div class="ctl"><div class="s flat"><span>${t("Winkel")}</span></div>${this.round("mdi:blinds-horizontal", t("Lamellen auf"), go("open_cover_tilt"))}${(H.attr(h, ids[0]).supported_features ?? 0) & 64 ? this.round("mdi:stop", t("Stopp"), go("stop_cover_tilt")) : nothing}${this.round("mdi:blinds-horizontal-closed", t("Lamellen zu"), go("close_cover_tilt"))}</div>`;
    }
    if (x.word === "temperature" || (!x.word && ["climate", "water_heater", "humidifier"].includes(H.dom(x.ids[0])))) {
      const q = x.fns[0], a = H.attr(h, x.ids[0]).hvac_action, st = a === "heating" ? "heizt" : a === "cooling" ? "kühlt" : a === "idle" ? "hält" : "";
      const now = x.word ? this.temp() : H.attr(h, x.ids[0]).current_temperature !== undefined ? num(H.attr(h, x.ids[0]).current_temperature) + "°" : "";
      const step = (s: number) => () => { const [lo, hi, g] = H.range(h, q), v = this.val(q), n = clamp((isNaN(v) ? lo : v) + s * g, lo, hi); this.commit(q, H.toPct(h, q, n, this.e.o), n); };
      return html`<div class="lab"><span>${b.name ?? (x.word ? x.name : H.label(h, x.ids[0]))}${now ? `, ${now}` : ""}</span>${st ? html`<b class=${a}>${a === "heating" ? html`<ha-icon icon="mdi:radiator"></ha-icon>` : a === "cooling" ? html`<ha-icon icon="mdi:snowflake"></ha-icon>` : nothing}${t(st)}</b>` : nothing}</div>${q ? html`<div class="ctl">${this.round("mdi:minus", t("Weniger"), step(-1))}${q.id === "temp" ? this.goal(q) : this.slider(q)}${this.round("mdi:plus", t("Mehr"), step(1))}</div>` : nothing}`;
    }
    if (x.word === "power" && x.ids.length && H.dom(x.ids[0]) === "media_player") { const on = H.player(h, x.ids[0]).on; return html`<button class="s flat tg ${on ? "on" : ""}" style="--k:var(--te)" aria-pressed=${on} @click=${() => { if (!this.edit) { this.haptic(); this.direct(x); } }}><span><ha-icon icon="mdi:power"></ha-icon>${b.name ?? t(on ? "Ausschalten" : "Einschalten")}</span></button>`; }
    if (x.word === "lamps") return html`<div class="lamps">${x.ids.map((id) => this.lamp(id))}</div>`;
    if (x.word) return nothing;
    if (!x.ids.length) return html`<div class="s flat"><span>${b.entity}</span><b>${t("Nicht gefunden")}</b></div>`;
    const id = x.ids[0], n = b.name ?? H.label(h, id);
    if (H.dom(id) === "sensor") return html`<button class="s flat" @click=${() => !this.edit && this.trend(id)}><span><ha-icon .icon=${b.icon ?? x.icon}></ha-icon>${n}</span><b>${this.state(id)}</b></button>`;
    if (x.fns.length) return this.lamp(id, n, b);
    const on = !["scene", "script", "button", "input_button"].includes(H.dom(id)) && H.isOn(h, id);
    return html`<button class="s flat tg ${on ? "on" : ""}" style="--k:${named(b.color) ?? (H.dom(id) === "lock" ? "var(--re)" : "var(--bl)")}" aria-pressed=${on} @click=${() => { if (this.edit) return; this.haptic(); this.guard([id], b.confirm, n, () => H.toggle(this.hass, [id])); }}><span><ha-icon .icon=${b.icon ?? x.icon}></ha-icon>${n}</span><b>${["scene", "script", "button", "input_button"].includes(H.dom(id)) ? "" : this.state(id)}</b></button>`;
  }
  // ---------- Medien ----------
  private media(x: Target, b: Obj): TemplateResult | typeof nothing {
    const h = this.hass, id = x.ids[0], p = H.player(h, id), a = H.attr(h, id), call = (s: string, d: Obj = {}) => () => { if (!this.edit) this.hass.callService("media_player", s, { entity_id: x.ids, ...d }); };
    if (x.word === "now") { if (!p.title) return nothing; const pic = a.entity_picture && !bad.has(a.entity_picture) ? a.entity_picture : undefined; return html`<div class="now">${pic ? html`<img class="bgi" alt="" src=${pic}><img alt="" src=${pic} @error=${() => { bad.add(pic); this.requestUpdate(); }}>` : html`<span class="art"><ha-icon icon=${a.media_content_type === "tvshow" || a.media_content_type === "movie" || a.media_content_type === "video" ? "mdi:movie-open" : "mdi:music-note"}></ha-icon></span>`}<div><b>${p.title}</b>${p.by ? html`<span>${p.by}</span>` : nothing}${a.media_album_name && a.media_album_name !== p.by ? html`<small>${a.media_album_name}</small>` : a.app_name ? html`<small>${a.app_name}</small>` : nothing}</div></div>`; }
    if (x.word === "seek") return x.fns.length ? this.slider(x.fns[0], b.name) : nothing;
    if (x.word === "volume") {
      const m = !!a.is_volume_muted, mute = p.mute ? this.round(m ? "mdi:volume-off" : "mdi:volume-high", t(m ? "Ton an" : "Stumm"), call("volume_mute", { is_volume_muted: !m }), m ? "var(--re)" : "") : nothing;
      if (x.fns.length && p.on) return html`<div class="ctl">${mute}${this.slider(x.fns[0], b.name)}</div>`;
      return p.step ? html`<div class="ctl">${mute}<div class="s flat"><span>${b.name ?? x.name}</span>${a.volume_level === undefined ? nothing : html`<b>${Math.round(a.volume_level * 100)} %</b>`}</div>${this.round("mdi:volume-minus", t("Leiser"), call("volume_down"))}${this.round("mdi:volume-plus", t("Lauter"), call("volume_up"))}</div>` : nothing;
    }
    const src = x.word === "source", o: string[] = (src ? a.source_list : a.sound_mode_list) ?? [], cur = src ? a.source : a.sound_mode; if (!(src ? p.source : p.sound)) return nothing;
    return html`<button class="dd" aria-haspopup="menu" aria-expanded="false" @click=${(e: Event) => { if (this.edit) return; e.stopPropagation(); this.haptic(); openMenu(this.renderRoot as ShadowRoot, e.currentTarget as HTMLElement, x.name, o.map((v) => ({ v, n: v, c: "var(--te)" })), cur, (v) => this.hass.callService("media_player", src ? "select_source" : "select_sound_mode", { entity_id: id, [src ? "source" : "sound_mode"]: v })); }}><ha-icon .icon=${b.icon ?? x.icon}></ha-icon><span>${b.name ?? x.name}</span><b>${cur ?? ""}</b><ha-icon icon="mdi:chevron-down"></ha-icon></button>`;
  }
  // ---------- Klima: dieselbe Bedienung wie in der Home Connect Card ----------
  private modeName(id: string, attr: string, m: string): string { const s = this.hass.states[id]; return (attr === "hvac_mode" ? this.hass.formatEntityState?.(s, m) : this.hass.formatEntityAttributeValue?.(s, attr, m)) ?? m; }
  private mode(id: string, attr: string, v: string, at?: string) {
    const go = () => { this.haptic(); this.hass.callService("climate", `set_${attr}`, { entity_id: id, [attr]: v }); };
    if (attr === "hvac_mode" && v === "off" && settings.all.ask_outlet && H.isOn(this.hass, id)) this.ask(H.label(this.hass, id), go, "Wirklich ausschalten?", at); else go();
  }
  /** Zeichen der Auswahl, wo es ein passendes gibt. */
  private modeIcon(attr: string, m: string): string | undefined {
    const FAN: Obj = { off: "mdi:fan-off", auto: "mdi:fan-auto", quiet: "mdi:volume-mute", silent: "mdi:volume-mute", low: "mdi:fan-speed-1", "1": "mdi:fan-speed-1", medium: "mdi:fan-speed-2", mid: "mdi:fan-speed-2", "2": "mdi:fan-speed-2", high: "mdi:fan-speed-3", "3": "mdi:fan-speed-3", on: "mdi:fan", turbo: "mdi:weather-windy", powerful: "mdi:weather-windy" }, k = m.toLowerCase();
    return attr === "hvac_mode" ? hvacIcon(m) : attr === "fan_mode" ? FAN[k] ?? "mdi:fan" : attr === "preset_mode" ? ({ none: "mdi:circle-outline", eco: "mdi:leaf", away: "mdi:home-export-outline", home: "mdi:home", sleep: "mdi:power-sleep", boost: "mdi:rocket-launch-outline", comfort: "mdi:sofa" } as Obj)[k] ?? "mdi:tune-variant" : k === "off" ? "mdi:close" : /both/.test(k) ? "mdi:arrow-all" : /horiz/.test(attr + k) ? "mdi:arrow-left-right" : "mdi:arrow-up-down";
  }
  private menu(e: Event, id: string, attr: string, label: string, o: string[], cur: string, at?: string) {
    e.stopPropagation(); if (this.edit) return; this.haptic();
    openMenu(this.renderRoot as ShadowRoot, e.currentTarget as HTMLElement, label, o.map((m) => ({ v: m, n: this.modeName(id, attr, m), i: this.modeIcon(attr, m), c: attr === "hvac_mode" ? (m === "off" ? "var(--mut)" : hvacColor(m)) : hvacColor(this.hass.states[id]?.state) })), cur, (v) => this.mode(id, attr, v, at));
  }
  /** Ist und Soll als Balken, daneben stehen Minus und Plus. */
  private goal(f: Fn) {
    const g = H.gauge(this.hass, f.ids[0], this.val(f));
    return html`<div class="s flat"><div class="fill" style="width:${g?.pct ?? 0}%;--c:${this.color(f)}"></div><span>${g?.reached ? t("Solltemperatur erreicht") : g ? `${t("noch")} ${num(g.gap)}°` : t("Solltemperatur")}</span><b>${this.text(f)}</b></div>`;
  }
  /** Raumkachel nach Tipp auf das Thermometer: Minus und Plus, bis sie von selbst zurückspringt. */
  private stepper(f: Fn) {
    const step = (s: number) => () => { const [lo, hi, g] = H.range(this.hass, f), v = this.val(f), n = clamp((isNaN(v) ? lo : v) + s * g, lo, hi); this.commit(f, H.toPct(this.hass, f, n, this.e.o), n); };
    return html`${this.round("mdi:minus", t("Weniger"), step(-1))}${this.round("mdi:plus", t("Mehr"), step(1))}${this.round("mdi:close", t("Zurück"), () => (this._m = undefined))}`;
  }
  private askBox() { const a = this._ask!; return html`<div class="ask ${a.at ? "flow" : ""}" role="alertdialog" aria-label=${a.n}><span class="sym" style="--c:var(--re)"><ha-icon icon="mdi:alert"></ha-icon></span><div class="tx"><b>${a.n}</b><span>${t(a.q)}</span></div><div class="kn"><button class="b" aria-label=${t("Abbrechen")} @click=${(e: Event) => { e.stopPropagation(); this._ask = undefined; }}><ha-icon icon="mdi:close"></ha-icon></button><button class="b on yes" style="--k:var(--re)" aria-label=${t("Bestätigen")} @click=${(e: Event) => { e.stopPropagation(); this._ask = undefined; this.haptic("medium"); a.run(); }}><ha-icon icon="mdi:check"></ha-icon></button></div></div>`; }
  private climate(id: string, full: boolean, name?: string) {
    const h = this.hass, st = h.states[id], a = st.attributes, q = H.fnsOf(h, [id], this.e.o)[0], act = a.hvac_action, gone = H.dead(h, id), off = st.state === "off", c = hvacColor(st.state);
    const now = act === "heating" ? "heizt" : act === "cooling" ? "kühlt" : H.gauge(h, id, q && this.val(q))?.reached ? "Ziel erreicht" : act === "idle" ? "hält" : act === "drying" ? "entfeuchtet" : "", cur = this._c!.entity ? (a.current_temperature === undefined ? "" : num(a.current_temperature) + "°") : this.temp();
    const step = (s: number) => () => { const [lo, hi, g] = H.range(h, q), v = this.val(q), n = clamp((isNaN(v) ? lo : v) + s * g, lo, hi); this.commit(q, H.toPct(h, q, n, this.e.o), n); };
    // Auswahl als Symbolreihe, sonst als Liste
    const pick = (attr: string, l: string, o: string[] | undefined, v: string, icon: (m: string) => string | undefined) => {
      if (!o || o.length < 2) return nothing;
      const ic = o.map(icon), ok = o.length <= 7 && ic.every(Boolean) && new Set(ic).size === o.length, dis = gone || this.edit;
      return html`<div class="opt"><div class="lab"><span>${t(l)}</span><b>${v ? this.modeName(id, attr, v) : "–"}</b></div>${attr === "hvac_mode" && this._ask?.at === "mode" ? this.askBox() : ok ? html`<div class="iseg" role="group" aria-label=${t(l)}>${o.map((m, i) => html`<button style="--k:${attr === "hvac_mode" ? (m === "off" ? "var(--mut)" : hvacColor(m)) : c}" aria-pressed=${m === v} title=${this.modeName(id, attr, m)} aria-label=${this.modeName(id, attr, m)} ?disabled=${dis} @click=${() => m !== v && this.mode(id, attr, m, "mode")}><ha-icon .icon=${ic[i]!}></ha-icon></button>`)}</div>`
        : html`<button class="dd" aria-haspopup="menu" aria-expanded="false" aria-label=${t(l)} ?disabled=${dis} @click=${(e: Event) => this.menu(e, id, attr, t(l), o, v)}><ha-icon .icon=${this.modeIcon(attr, v ?? "")}></ha-icon><span>${v ? this.modeName(id, attr, v) : "–"}</span><ha-icon icon="mdi:chevron-down"></ha-icon></button>`}</div>`;
    };
    // Auswahl mit zwei Werten wird zur Taste
    const tiles: TemplateResult[] = [], rest: any[] = [], tile = (l: string, icon: string, on: boolean, run: () => void) => tiles.push(html`<button class="tile" aria-pressed=${on} style="--k:${c}" ?disabled=${gone || this.edit} @click=${() => { this.haptic(); run(); }}><ha-icon .icon=${icon}></ha-icon><span>${t(l)}</span></button>`);
    const two = (attr: string, l: string, o: string[] | undefined, v: string, icon: string, rx: RegExp) => { const i = o?.findIndex((m) => rx.test(m)) ?? -1; if (o?.length === 2 && i >= 0) tile(l, icon, v === o[i], () => this.mode(id, attr, v === o[i] ? o[1 - i] : o[i])); else rest.push(pick(attr, l === "Eco" ? "Profil" : l, o, v, () => undefined)); };
    if (full) {
      two("swing_mode", "Lamellen ↕", a.swing_modes, a.swing_mode, "mdi:arrow-up-down", /^(on|vertical|both)$/i); two("swing_horizontal_mode", "Lamellen ↔", a.swing_horizontal_modes, a.swing_horizontal_mode, "mdi:arrow-left-right", /^(on|horizontal|both)$/i); two("preset_mode", "Eco", a.preset_modes, a.preset_mode, "mdi:leaf", /eco/i);
      const disp = Object.keys(h.entities ?? {}).find((e) => ["light", "switch"].includes(H.dom(e)) && H.sameDev(h, e, id) && /display|anzeige|hintergrund|backlight|beleuchtung|panel_?light|led/i.test(e) && !H.dead(h, e));
      if (disp) tile("Display", "mdi:dock-window", H.isOn(h, disp), () => H.toggle(this.hass, [disp]));
    }
    return html`<div class="lab"><span>${name ?? (this._c!.entity ? t("Temperatur") : H.label(h, id))}${cur ? `, ${cur}` : ""}</span>${gone ? html`<b>${t("Nicht erreichbar")}</b>` : now ? html`<b class=${act}>${act === "heating" ? html`<ha-icon icon="mdi:radiator"></ha-icon>` : act === "cooling" ? html`<ha-icon icon="mdi:snowflake"></ha-icon>` : nothing}${t(now)}</b>` : off ? html`<b>${t("Aus")}</b>` : nothing}</div>
      ${q ? html`<div class="ctl">${this.round("mdi:minus", t("Weniger"), step(-1))}${q.id === "temp" ? this.goal(q) : this.slider(q)}${this.round("mdi:plus", t("Mehr"), step(1))}</div>` : nothing}
      ${pick("hvac_mode", "Betriebsart", a.hvac_modes, st.state, hvacIcon)}${full ? html`${pick("fan_mode", "Lüfter", a.fan_modes, a.fan_mode, (m) => this.modeIcon("fan_mode", m))}${rest}${tiles.length ? html`<div class="tiles">${tiles}</div>` : nothing}` : nothing}`;
  }
  /** Zeitpläne der Kachel: Uhr öffnet, Schalter hält an. Steht nur dort, wo es einen Plan gibt oder geben kann. */
  private plans() {
    const h = this.hass, c = this._c!, r = this.e.r, K = (c.entity ? [P.kindOf(c.entity)] : [r.climate ? "heat" : undefined, r.covers.length ? "cover" : undefined, r.lights.length && P.planFor(h, "light", c.area, r.lights) ? "light" : undefined]).filter((k): k is P.Kind => !!k); if (!P.canPlan(h)) return nothing;
    const l = K.map((k) => { const x = P.targetFor(h, k, c), p = x && P.plansOf(h)[x.id]; if (!x || (!p && !P.canEdit(h))) return nothing; const go = () => !this.edit && openWindow(this, { kind: "plan", plan: k, target: x }, h);
      return html`<div class="ctl"><button class="s flat pn ${p?.enabled ? "on" : ""}" style="--k:${P.KIND[k].c}" @click=${go}><span><ha-icon .icon=${p ? "mdi:clock-outline" : "mdi:clock-plus-outline"}></ha-icon>${t(k === "heat" ? "Heizplan" : K.length > 1 ? P.KIND[k].plan : "Zeitplan")}</span><b>${p ? P.nextText(h, p, this.e.o.cover) : t("anlegen")}</b></button>${p ? html`<button class="tog" role="switch" aria-checked=${p.enabled} aria-label="${t(P.KIND[k].plan)}" @click=${() => { if (this.edit) return; this.haptic(); P.planState(h, p.id, { enabled: !p.enabled }); }}></button>` : nothing}</div>`; }).filter((x) => x !== nothing);
    return l.length ? html`${l}` : nothing;
  }
  /** Einzelnes Gerät als Regler mit Schalter. */
  private lamp(id: string, n = this.shortName(id), b: Obj = {}) {
    const f = H.fnsOf(this.hass, [id], this.e.o)[0], on = H.isOn(this.hass, id) && !H.dead(this.hass, id), c = H.dom(id) === "light" ? (this.e.o.lightColor ? H.lightColor(this.hass, [id]) : "var(--ye)") : f ? this.color(f) : "var(--bl)";
    const li = H.dom(id) === "light" ? html`<ha-icon class="li" .icon=${lampIcon(this.hass, [id], on)}></ha-icon>` : nothing;
    return html`<div class="ctl">${f ? this.slider(f, n, li) : html`<div class="s flat"><span>${li}${n}</span><b>${this.state(id)}</b></div>`}${this.round(b.icon ?? "mdi:power", `${n}: ${t("Schalten")}`, () => this.guard([id], b.confirm, n, () => H.toggle(this.hass, [id])), on ? named(b.color) ?? c : "")}</div>`;
  }
  /** „Licht Wohnzimmer Couch“ heißt im Wohnzimmer einfach „Couch“. */
  private shortName(id: string) { return H.short(this.hass, id, this.room ?? this._c!.area); }
  private section() {
    const c = this._c!, h = this.hass, r = this.e.r, n = r.lights.filter((id) => H.isOn(h, id)).length, vals = (c.values || []).filter((id: string) => h.states[id]).map((id: string) => this.state(id));
    const info = vals.length ? vals.join(", ") : r.lights.length ? (n ? `${n} ${t(n === 1 ? "Licht an" : "Lichter an")}` : t("alles aus")) : "";
    const ic = expand("icon", c.icon);
    return html`<div class="sep" @click=${this.onClick}>${ic.icon || h.areas?.[c.area]?.icon ? html`<ha-icon data-part="icon" class=${this.cls("icon")} style="color:${named(ic.color) ?? "inherit"}" .icon=${ic.icon ?? h.areas[c.area].icon}></ha-icon>` : nothing}<h2 data-part="name" class=${this.cls("name")}>${c.name ?? h.areas?.[c.area]?.name ?? t("Abschnitt")}</h2><i></i>${info ? html`<span data-part="name">${info}</span>` : nothing}</div>`;
  }
  /** Mediaplayer ohne eigene Knöpfe bekommen die gemeinsame Musikkachel. */
  private get plainMedia() { const c = this._c!; return !c.kind && !!c.entity && H.dom(c.entity) === "media_player" && !c.buttons && !c.footer && !c.slider && !this.bare && ["row", "large"].includes(c.size ?? "row"); }
  /** Messwerte ohne eigene Knöpfe bekommen die Wert-Kachel mit Kurve. */
  private get plainValue() { const c = this._c!; return !c.kind && !!c.entity && H.dom(c.entity) === "sensor" && !c.buttons && !c.footer && !c.slider && !c.values && !c.badge && !this.bare && ["row", "large", "square"].includes(c.size ?? "row"); }
  render() {
    const h = this.hass, c = this._c; if (!h || !c) return nothing;
    const house = () => html`<rondo-house .hass=${h} .config=${c} ?edit=${this.edit} ?preview=${this.preview} .expanded=${this.expanded}></rondo-house>`;
    if (c.kind === "section" && !(c.demo && !h.demo)) return c.floor ? house() : this.section();
    if (c.demo && !h.demo) return html`<rondo-card .hass=${demo.hass(h)} ?edit=${this.edit} .preview=${this.preview} .sel=${this.sel} .expanded=${this.expanded} @hass-more-info=${(e: Event) => noDetails(this, e)} ${cfgRef(c)}></rondo-card>`;
    if (c.entity && H.dom(c.entity) === "weather" && !c.kind) return html`<rondo-weather .hass=${h} .config=${c} ?edit=${this.edit} .expanded=${this.expanded}></rondo-weather>`;
    if (c.entity && H.dom(c.entity) === "calendar" && !c.kind) return html`<rondo-calendar .hass=${h} .config=${c} ?edit=${this.edit} .expanded=${this.expanded}></rondo-calendar>`;
    if (c.kind === "alerts" || c.kind === "energy" || (!c.kind && c.entity && ["camera", "select", "input_select"].includes(H.dom(c.entity)) && !c.buttons && (c.size ?? "row") === "row")) return house();
    if (c.kind === "playing" || this.plainMedia) return html`<rondo-media .hass=${h} .config=${this.mediaCfg} ?edit=${this.edit} ?preview=${this.preview} .expanded=${this.expanded}></rondo-media>`;
    if (c.kind === "car") return html`<rondo-car .hass=${h} .config=${c} ?edit=${this.edit} .expanded=${this.expanded}></rondo-car>`;
    if (c.kind === "cam") return html`<rondo-cam .hass=${h} .config=${c} ?edit=${this.edit} .expanded=${this.expanded}></rondo-cam>`;
    if (c.kind === "jobs") return html`<rondo-jobs .hass=${h} .config=${c} ?edit=${this.edit} ?preview=${this.preview}></rondo-jobs>`;
    if (c.kind === "sun") return html`<rondo-sun .hass=${h} .config=${c}></rondo-sun>`;
    if (c.kind === "rest") return html`<rondo-rest-card .hass=${h} .config=${c} ?edit=${this.edit} ?preview=${this.preview}></rondo-rest-card>`;
    if (c.kind === "values" || this.plainValue) return html`<rondo-value .hass=${h} .config=${c} .room=${this.room} ?edit=${this.edit} .expanded=${this.expanded}></rondo-value>`;
    if (c.kind === "trade") return html`<rondo-trade .hass=${h} .config=${c} ?edit=${this.edit}></rondo-trade>`;
    if (KINDS.includes(c.kind)) return html`<rondo-extra .hass=${h} .config=${c} ?edit=${this.edit} ?preview=${this.preview} .sel=${this.sel}></rondo-extra>`;
    if (!c.area && !c.entity) return html`<div class="t"><div class="r"><span class="sym" style="--c:var(--bl)"><ha-icon icon="mdi:shape-plus-outline"></ha-icon></span><span class="tx"><b>Rondo</b><span>${t("Raum oder Gerät wählen")}</span></span></div></div>`;
    this.fns = [];
    if (this.bare) { this.seen = true; return html`<div class="bare" style="--c:var(--bl)" @pointerdown=${this.down} @click=${this.onClick} @keydown=${this.keyd} @contextmenu=${this.noMenu}>${this.e.footer.map((b) => { const x = this.foot(b); return x === nothing ? nothing : html`<div class="fi">${x}</div>`; })}</div>`; }
    const area = h.areas?.[c.area], ic = expand("icon", c.icon), size = c.size ?? "row", f = size === "row" || size === "large" || this._m ? this.active() : this.e.fn;
    // Vorlage für Räume: Jede Raumkachel ist gleich aufgebaut. Farbe bekommt sie nur vom Licht, alles andere zeigen seine Knöpfe.
    const calm = !c.entity && !c.slider && !this._m && !this.g?.fn && settings.all.room_fill !== "all" && !!f && !this.e.r.lights.length;
    const st = c.entity && h.states[c.entity], idle = calm || (f ? (f.id === "pos" || f.id === "tilt" ? f.ids.every((id) => H.coverPos(h, id) >= 100) : this.rest(f)) : !(st && H.isOn(h, c.entity) && !["sensor", "button", "scene", "person"].includes(H.dom(c.entity))));
    const col = named(ic.color) ?? (idle ? "var(--mut)" : f ? this.color(f) : H.dom(c.entity) === "lock" ? "var(--re)" : "var(--bl)"), icon = ic.icon ?? (H.dom(c.entity) === "lock" && H.isOn(h, c.entity) ? "mdi:lock-open-variant" : c.entity ? iconOf(h, c.entity) : area?.icon ?? "mdi:home");
    const name = c.name ?? (c.entity ? (this.room ? this.shortName(c.entity) : H.label(h, c.entity)) : area?.name ?? c.area), bs = H.badges(h, c, this.e.r, { window: t("Fenster offen"), motion: t("Bewegung erkannt"), locked: `${t("Melder gesperrt")} ${this.until()}`.trim() }).slice(0, 2), grad = f && (f.id === "white" || f.id === "hue") && size !== "half";
    const spin = c.entity && H.dom(c.entity) === "fan" && H.isOn(h, c.entity) && settings.anim === "full";
    const sym = html`<button class="sym ${(idle || col === "var(--mut)") && !named(ic.color) ? "idle" : ""} ${this.cls("icon")} ${spin ? "spin" : ""}" data-z="sym" data-part="icon" aria-label="${name}${bs.length ? ", " + bs.map((b) => b.n).join(", ") : ""}">${H.attr(h, c.entity).entity_picture && !ic.icon && !bad.has(H.attr(h, c.entity).entity_picture) ? html`<img alt="" src=${H.attr(h, c.entity).entity_picture} @error=${() => { bad.add(H.attr(h, c.entity).entity_picture); this.requestUpdate(); }}>` : html`<ha-icon .icon=${icon}></ha-icon>`}</button>
      ${bs.map((b, i) => html`<span class="badge b${i} ${this.cls("badge")}" data-z="sym" data-part="badge" title=${b.n} style="--k:${named(b.c)}"><ha-icon .icon=${b.icon}></ha-icon></span>`)}`;
    const ev = { p: this.down, c: this.onClick, k: this.keyd };
    if (size === "mini") return html`<div class="mini" style="--c:${col}" @pointerdown=${ev.p} @click=${ev.c} @keydown=${ev.k} @contextmenu=${this.noMenu}>${sym}</div>`;
    const open = this.expanded ?? (size === "large" || (this._open && size === "row"));
    if (open) this.seen = true;
    const heat = f?.id === "temp", line = this.line(f), i = f && !heat && size !== "half" ? this.fns.push(f) - 1 : -1;
    return html`<div class="t ${!this.edit && !this.room && isBeside(c) ? "cur" : ""} ${open ? "open" : ""} ${grad ? "ongrad" : ""}" style="--c:${col}" @pointerdown=${ev.p} @click=${ev.c} @keydown=${ev.k} @contextmenu=${this.noMenu}>
      <div class="r ${f && i >= 0 ? "can" : ""}">${f && (i >= 0 || (heat && size !== "half")) ? html`<div class="bgs ${H.dom(f.ids[0] ?? "") === "light" ? "lit" : heat ? "goal" : ""} ${this.cls("slider")}" data-part="slider">${calm ? nothing : this.fill(f)}</div>` : nothing}
        ${sym}<button class="tx ${this._tight ? "tight" : ""} ${this.cls("name")}" data-z="tile" data-part="name" aria-expanded=${size === "row" && this.e.footer.length ? open : nothing}><b>${name}</b>${line ? html`<span>${line}</span>` : nothing}</button>
        ${i >= 0 ? html`<div class="a11y" data-fs=${i} role="slider" tabindex=${this.edit ? -1 : 0} aria-label="${name}: ${t(LABEL[f!.id])}" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(this.pct(f!))} aria-valuetext=${this.text(f!)}></div>` : nothing}
        ${size !== "half" && (this.e.buttons.length || this.gaps) ? html`<div class="kn">${heat && this._m && !c.entity ? this.stepper(f!) : this.slots()}</div>` : nothing}
        ${this._ask && !this._ask.at ? this.askBox() : nothing}</div>
      ${size === "row" || size === "large" || this.edit ? html`<div class="more" ?inert=${!open}><div><div class="in">${this.seen ? this.e.footer.map((b, j) => { const x = this.foot(b); return x === nothing && !this.edit ? nothing : html`<div class="fi ${this.cls("footer", j)}" data-part="footer" data-i=${j}>${x === nothing ? html`<div class="s flat"><span>${target(h, c, this.e.r, this.e.o, expand("footer", b).entity ?? "").name}</span></div>` : x}</div>`; }) : nothing}</div></div></div>` : nothing}</div>`;
  }
  /** Räume ohne eigene Knopfwahl halten fehlende Knöpfe frei, damit gleiche Knöpfe in allen Räumen untereinander stehen. */
  private get gaps() { const c = this._c!, s = settings.all; return !c.entity && !c.kind && !c.buttons && (c.gap && c.gap !== "global" ? c.gap : s.room_gap) === "keep" && s.light_room !== "two"; }
  private slots() {
    const B = this.e.buttons; if (!this.gaps) return B.map((b, j) => this.button(b, j));
    return slotsOf(settings.all).map((w) => { const j = B.indexOf(w); return j < 0 ? html`<span class="b no" aria-hidden="true"></span>` : this.button(B[j], j); });
  }
  private noMenu = (e: Event) => e.preventDefault();
  static styles = [colors, looks, menuCss, shadeCss, css`
    :host([grid]) rondo-weather,:host([grid]) rondo-calendar,:host([grid]) rondo-trade{display:block;margin:3px 0}
    :host{display:block;container-type:inline-size;--mdc-icon-size:22px;font-size:14px;-webkit-user-select:none;user-select:none}
    ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}
    .t{border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);overflow:hidden;position:relative}
    .r{position:relative;height:var(--h);display:flex;align-items:center;gap:10px;padding:0 6px;overflow:hidden}
    .r.can,.s[data-fs]{touch-action:pan-y}.r.can{cursor:ew-resize}.r>*{position:relative}
    .r>.bgs{position:absolute;inset:0}.fill{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,color-mix(in srgb,var(--c) var(--f0),transparent),color-mix(in srgb,var(--c) var(--f1),transparent));transition:width .3s cubic-bezier(.2,.8,.2,1)}
    :host([look~=mirror]) .fill{background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--c) 24%,transparent));box-shadow:inset 0 -2px 0 color-mix(in srgb,var(--c) 85%,transparent)}
    :host([drag]) .fill{transition:none}.fill.live{border-right:2px solid var(--c)}.grad{position:absolute;inset:0}
    .pin{position:absolute;top:0;bottom:0;width:6px;margin-left:-3px;background:#fff;box-shadow:0 0 0 2px rgba(0,0,0,.4)}
    .sym{width:var(--s);height:var(--s);border-radius:min(19px,var(--r));display:grid;place-items:center;flex:none;color:var(--c);background:color-mix(in srgb,var(--c) var(--sym),var(--btn));transition:background .3s,color .3s;overflow:hidden}.sym.idle{background:var(--btn)}.sym img{width:100%;height:100%;object-fit:cover}
    .badge{position:absolute!important;left:28px;width:18px;height:18px;border-radius:50%;background:var(--k);color:#0a0b0d;display:grid;place-items:center;--mdc-icon-size:12px;box-shadow:0 0 0 2px color-mix(in srgb,var(--card) 70%,#000);animation:pop .25s}.badge.b0{top:3px}.badge.b1{bottom:3px}@keyframes pop{from{transform:scale(.3)}}
    :host([look~=light]) .badge,:host([look~=glass-light]) .badge{box-shadow:0 0 0 2px #fff}
    :host([look~=mirror]) .grad{opacity:.62}.mini{width:var(--h);height:var(--h);display:grid;place-items:center;border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);position:relative}.mini .badge{left:31px}
    .tx{flex:1 1 0;min-width:0;line-height:1.28;align-self:stretch;display:flex;flex-direction:column;justify-content:center;cursor:inherit}.tx b,.tx span{display:block;white-space:nowrap;overflow:hidden;mask:var(--fd);-webkit-mask:var(--fd)}
    .tx b{font-weight:600;font-size:13px}.tx span{font-size:12px;color:color-mix(in srgb,var(--ink) 90%,transparent)}
    .tx.tight b{-webkit-mask:none;mask:none;white-space:normal;max-height:2.3em;line-height:1.12;font-size:12.5px;overflow-wrap:anywhere;hyphens:auto}.tx.tight span{font-size:11px;line-height:1.25}
    .ongrad .r .tx b,.ongrad .r .tx span{color:#15161a}.ongrad .r>.sym{background:rgba(0,0,0,.2);color:#15161a}.ongrad .kn .b:not(.on){background:rgba(18,19,23,.84);color:#fff}
    .a11y{position:absolute!important;inset:3px;border-radius:var(--r);pointer-events:none}
    .kn{display:flex;gap:6px;flex:none}.b.no{background:none!important;box-shadow:none!important;pointer-events:none}@container (max-width:330px){.b.no{display:none}}
    .b{height:var(--k36);min-width:var(--k36);border-radius:min(18px,var(--r));background:var(--btn);display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:0 6px;font-weight:600;font-size:12px;flex:none;white-space:nowrap;transition:background .25s,color .25s,transform .12s,opacity .2s;--mdc-icon-size:20px}
    .b.on{background:var(--k);color:#0a0b0d}.b.free{color:var(--k)}:host([look~=light]) .b.free{color:color-mix(in srgb,var(--k) 58%,#000)}.gone{color:var(--mut);opacity:.6}.press,.b:active{transform:scale(.93)}.tx.press{transform:none}
    .dim{opacity:.26}:host([part]){container-type:normal}.t.cur::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 2px var(--bl);pointer-events:none}.lab .lk{color:var(--re)}:host([look~=glass]) .lab .lk{color:#ffc2bc}:host([look~=light]) .lab .lk,:host([look~=glass-light]) .lab .lk{color:#a3231a}
    .more{display:grid;grid-template-rows:0fr;transition:grid-template-rows .32s cubic-bezier(.2,.8,.2,1)}.open .more{grid-template-rows:1fr}.more>div{overflow:hidden;min-height:0;visibility:hidden;transition:visibility .32s}.open .more>div{visibility:visible}
    .in{padding:8px 10px 14px;display:grid;gap:9px}.in:empty{padding:0}.fi{display:grid;gap:9px;transition:opacity .2s}
    .s{position:relative;height:42px;min-width:0;border-radius:min(21px,var(--r));overflow:hidden;background:var(--trk);display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 15px;font-size:13.5px;font-weight:580;width:100%;cursor:ew-resize}.s>span,.s>b{position:relative;white-space:nowrap}.s>span{overflow:hidden;padding-right:14px;mask:var(--fd2);-webkit-mask:var(--fd2);display:flex;align-items:center;gap:9px;--mdc-icon-size:19px}.s b{font-weight:660;font-variant-numeric:tabular-nums}
    .s.flat{cursor:default}button.s{cursor:pointer}.s.ink{color:#15161a}.tg.on{background:color-mix(in srgb,var(--k) 38%,var(--trk))}
    .li{display:inline-grid;vertical-align:-5px;margin-right:9px;--mdc-icon-size:20px}
    .pn.on{background:color-mix(in srgb,var(--k) 24%,var(--trk))}.pn b{overflow:hidden;padding-right:14px;margin-right:-14px;mask:var(--fd2);-webkit-mask:var(--fd2)}.tog{width:46px;height:28px;border-radius:14px;background:#6b6e78;position:relative;flex:none;margin:0 4px}.tog::after{content:"";position:absolute;left:3px;top:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .2s}.tog[aria-checked=true]{background:var(--gr)}.tog[aria-checked=true]::after{transform:translateX(18px)}
    .now{position:relative;isolation:isolate;overflow:hidden;display:flex;align-items:center;gap:14px;padding:12px;border-radius:min(24px,var(--r));background:var(--trk)}.now img:not(.bgi),.art{width:84px;height:84px;border-radius:min(16px,var(--r));object-fit:cover;flex:none}.art{display:grid;place-items:center;background:color-mix(in srgb,var(--te) 34%,var(--btn));--mdc-icon-size:36px}.bgi{position:absolute;inset:-20px;width:calc(100% + 40px);height:calc(100% + 40px);object-fit:cover;filter:blur(22px) brightness(.42);z-index:-1}.now:has(.bgi){color:#fff}.now div{min-width:0;display:grid;gap:3px}.now b{font-size:16px;font-weight:640;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.now span:not(.art),.now small{overflow:hidden;mask:var(--fd);-webkit-mask:var(--fd);white-space:nowrap}.now small{font-size:12.5px;opacity:.82}.dd b{padding-right:14px;margin-right:-14px;font-weight:620;max-width:50%;overflow:hidden;mask:var(--fd2);-webkit-mask:var(--fd2);white-space:nowrap}
    .bare{display:grid;gap:9px}.opt{display:grid;gap:7px}.iseg{display:flex;gap:3px;padding:4px;border-radius:min(24px,var(--r));background:var(--trk)}.iseg button{flex:1;height:40px;min-width:0;border-radius:min(20px,var(--r));display:grid;place-items:center;color:var(--mut);--mdc-icon-size:20px;transition:background .2s,color .2s}.iseg [aria-pressed=true]{background:var(--k);color:#0a0b0d}
    .dd{font:inherit;color:var(--ink);background:var(--trk);border:0;border-radius:min(21px,var(--r));height:42px;padding:0 14px;width:100%}.dd{display:flex;align-items:center;gap:10px;font-weight:580;--mdc-icon-size:20px}.dd span{flex:1;text-align:left}
    .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(72px,1fr));gap:7px}.tile{height:62px;border-radius:min(20px,var(--r));background:var(--trk);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:12px;font-weight:560;color:var(--mut);--mdc-icon-size:20px;white-space:nowrap}.tile[aria-pressed=true]{background:color-mix(in srgb,var(--k) 34%,var(--trk));color:var(--ink)}
    button:disabled,select:disabled{opacity:.55;cursor:default}.ask.flow{position:relative!important;height:var(--h);border-radius:var(--r)}
    .ctl{display:flex;gap:5px;align-items:center}.ctl .s{flex:1}.lamps{display:grid;gap:8px}
    .chips{display:flex;gap:7px;flex-wrap:wrap}.chip{height:36px;border-radius:min(18px,var(--r));padding:0 13px;box-shadow:inset 0 0 0 1.5px var(--line);font-size:13.5px;font-weight:560}.chip[aria-pressed=true]{background:color-mix(in srgb,var(--k) 30%,transparent);box-shadow:inset 0 0 0 1.5px var(--k)}
    .lab{display:flex;justify-content:space-between;font-size:13px;padding:0 6px;color:var(--mut)}.lab b{color:var(--ink);font-weight:500;display:flex;gap:6px;align-items:center;--mdc-icon-size:17px}.heating ha-icon{color:var(--re)}.cooling ha-icon{color:var(--bl)}
    :host([anim=full]) .open .heating ha-icon{animation:heat 1.8s ease-in-out infinite alternate}@keyframes heat{from{opacity:.45;transform:translateY(1.5px)}to{transform:translateY(-1.5px)}}
    .spin ha-icon,ha-icon.spin{animation:spin 2.4s linear infinite}@keyframes spin{to{transform:rotate(1turn)}}
    .ask{position:absolute!important;inset:0;display:flex;align-items:center;gap:9px;padding:0 7px;background:color-mix(in srgb,var(--re) 26%,var(--ask,#1d1e22));animation:in .18s;z-index:2}:host([look~=light]) .ask,:host([look~=glass-light]) .ask{--ask:#fff}@keyframes in{from{opacity:0}}
    /* Auf einem Hintergrundbild brauchen Überschriften dieselbe matte Fläche wie die Kacheln, sonst sind sie nicht lesbar */
    :host([grid][look^=glass]) .sep{margin:3px 0;padding:0 16px;border-radius:var(--r);background:var(--card);-webkit-backdrop-filter:var(--ha-frost-f,blur(var(--blur)));backdrop-filter:var(--ha-frost-f,blur(var(--blur)))}
    :host([grid][look~=liquid]) .sep{background:var(--lq-face);box-shadow:var(--lq-rim);text-shadow:var(--lq-ink);-webkit-backdrop-filter:var(--lq-blur);backdrop-filter:var(--ha-lens,var(--lq-blur))}
    .sep{display:flex;align-items:center;gap:9px;height:50px;padding:0 6px;--mdc-icon-size:20px}.sep h2{margin:0;font-size:15px;font-weight:620;white-space:nowrap}.sep i{flex:1;height:2px;border-radius:2px;background:color-mix(in srgb,var(--ink) 14%,transparent)}.sep span{font-size:13px;color:color-mix(in srgb,var(--ink) 74%,transparent);white-space:nowrap}
    @container (max-width:372px){.r{gap:7px}.b{padding:0 4px}.kn{gap:4px}}`];
}
export { tidy, isList };
