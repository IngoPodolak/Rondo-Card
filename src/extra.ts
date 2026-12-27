// Bausteine neben den Kacheln: Navigationsleiste, Knopfreihe, freies Fenster und der Raum neben der Liste.
import { LitElement, html, css, nothing } from "lit";
import { expand, list, live, type Obj, type Sel } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { iconOf } from "./auto.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks, named } from "./style.ts";
import { demo } from "./demo.ts";
import { anyOpen, besides, openWindow, windowFor } from "./window.ts";

const fire = (el: EventTarget, type: string, detail: any) => el.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
export const dash = () => location.pathname.split("/")[1] || "lovelace";
export const go = (path: string) => { if (/^https?:/.test(path)) return void window.open(path, "_blank", "noopener"); history.pushState(null, "", path); window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } })); };
/** Demogeräte kennt Home Assistant nicht, deshalb gibt es für sie keine Detailansicht. */
export const noDetails = (el: EventTarget, e: Event) => { e.stopPropagation(); fire(el, "hass-notification", { message: t("Im Demohaus gibt es keine Details und keinen Verlauf.") }); };
/** Oberfläche des offenen Dashboards, darin hängen freie Fenster. */
export function root(): any { let r: any = document; for (const s of ["home-assistant", "home-assistant-main", "ha-panel-lovelace", "hui-root"]) r = r?.querySelector(s)?.shadowRoot; return r; }

/** Eine Kamera mit Klingel öffnet ihr Fenster selbst, dafür braucht es weder Automation noch Helfer. */
export const bellWin = (x: Obj): Obj => ({ ...x, kind: "camwin", ring: true, id: x.id ?? `klingel-${String(x.cameras?.[0] ?? x.entity ?? "").split(".")[1] ?? "1"}`, trigger: x.bell, state: "on", close: x.close ?? "180", place: x.name, name: t("Es klingelt"), icon: "mdi:doorbell-video" });
/** Aufbau des offenen Dashboards: Ansichten für die Navigationsleiste, freie Fenster zum Öffnen. */
class Board {
  key = ""; ready = false; /** Gibt es hier überhaupt eine Rondo-Karte, und steht unten eine Leiste? */ has = false; nav = false; views: Obj[] = []; frees: Obj[] = []; energy?: Obj; alerts?: Obj; cars: Obj[] = []; weather?: string; private c: any; private off?: () => void; private seen = new Map<string, any>(); private gen = 0;
  /** Läuft mit jeder Kachel mit, macht aber nur bei neuem Dashboard etwas. */
  connect(h: Hass) {
    if (!h?.connection || h.demo) return;
    if (this.c !== h.connection) { this.c = h.connection; h.connection.subscribeEvents(() => this.load(), "lovelace_updated").catch(() => {}); for (const e of ["location-changed", "popstate", "hashchange"]) addEventListener(e, () => { if (dash() !== this.key) this.load(); this.hash(); settings.ping(); }); }
    if (this.key !== dash()) this.load();
  }
  private async load() {
    const key = (this.key = dash()), n = ++this.gen; let cfg: any;
    try { cfg = await this.c.sendMessagePromise({ type: "lovelace/config", url_path: key === "lovelace" ? null : key }); } catch { cfg = {}; }
    if (n !== this.gen) return;
    this.energy = this.alerts = this.weather = undefined; this.cars = []; this.has = this.nav = false; const note = (x: any) => { this.has = true; if (x.kind === "nav") this.nav = true; if (x.kind === "energy") this.energy ??= x; else if (x.kind === "alerts") this.alerts ??= x; else if (x.kind === "car" && x.device && !this.cars.some((y) => y.device === x.device)) this.cars.push(x); else if (!x.kind && H.dom(x.entity) === "weather") this.weather ??= x.entity; };
    const found: Obj[] = [], hide = new Set<string>(), walk = (x: any) => { if (!x || typeof x !== "object") return; if (x.type === "custom:rondo-card" && !x.demo) note(x); if (x.type === "custom:rondo-card" && x.kind === "trade" && !x.demo && Array.isArray(x.hide)) x.hide.forEach((id: string) => hide.add(id)); if (x.type === "custom:rondo-card" && x.kind === "window" && x.id) found.push(x); if (x.type === "custom:rondo-card" && x.kind === "cam" && x.bell && !x.demo) found.push(bellWin(x)); Object.values(x).forEach(walk); };
    walk(cfg.views); this.frees = found; live.hide = [...hide];
    this.views = (cfg.views ?? []).map((v: any, i: number) => ({ ...v, path: `/${key}/${v.path ?? i}`, i })).filter((v: any) => !v.subview && v.visible !== false && !(Array.isArray(v.visible) && !v.visible.some((u: any) => u.user === (document.querySelector("home-assistant") as any)?.hass?.user?.id)));
    this.ready = true; this.watch(n); this.hash(); settings.ping();
  }
  /** Zustände, die ein Fenster öffnen. Beim Laden der Seite öffnet sich nichts, nur bei einer Änderung. */
  private async watch(n: number) {
    this.off?.(); this.off = undefined; this.seen.clear();
    const ids = [...new Set(this.frees.map((f) => f.trigger).filter(Boolean))]; if (!ids.length) return;
    const off = await this.c.subscribeMessage((m: any) => {
      for (const [id, s] of Object.entries<any>(m.a ?? {})) { const was = this.seen.get(id); this.seen.set(id, s.s); if (was !== undefined) this.change(id, was, s.s); }
      for (const [id, d] of Object.entries<any>(m.c ?? {})) { const v = d["+"]?.s; if (v === undefined) continue; const was = this.seen.get(id); this.seen.set(id, v); this.change(id, was, v); }
    }, { type: "subscribe_entities", entity_ids: ids }).catch(() => undefined);
    if (n === this.gen) this.off = off; else off?.();
  }
  private change(id: string, was: string, now: string) {
    if (was === now || /[?&]edit=1/.test(location.search)) return;
    const pulse = ["event", "button", "input_button"].includes(H.dom(id)), dead = ["unavailable", "unknown"];
    for (const f of this.frees.filter((x) => x.trigger === id)) {
      const want = f.state || "on", open = pulse ? !dead.includes(now) && was !== "unavailable" : now === want && !dead.includes(was);
      if (open) this.open(f.id, true); else if (f.close === "state" && was === want && this.auto.has(f.id)) this.auto.get(f.id)!(true);
    }
  }
  private auto = new Map<string, (soft?: boolean) => void>();
  open(id: string, self = false): boolean {
    const f = this.frees.find((x) => x.id === id), h = (document.querySelector("home-assistant") as any)?.hass; if (!f || !h || this.auto.has(id)) return !!f;
    const at = root(), close = openWindow(at?.host ?? document.body, f, h, () => { clearTimeout(tm); this.auto.delete(id); }, at); let tm: any; if (!close) return true;
    // Ein laufendes Gespräch wird nicht abgeschnitten
    const busy = () => !!(close.el as any).busy?.(); this.auto.set(id, (soft) => { if (!soft || !busy()) close.close(); });
    // Wer das Fenster gerade benutzt, dem wird es nicht weggenommen
    const s = +(f.close ?? 60), arm = () => { clearTimeout(tm); tm = setTimeout(() => (busy() ? arm() : close.close()), s * 1000); }; if (self && s > 0) { arm(); close.el.addEventListener("pointerdown", arm); }
    return true;
  }
  /** Jede HA-Karte kann ein Fenster öffnen: Navigation nach „#name“. */
  private hash() { const id = decodeURIComponent(location.hash.slice(1));
    if (id === "rondo-reminders") { history.replaceState(history.state, "", location.pathname + location.search); const at = root(), h = (document.querySelector("home-assistant") as any)?.hass; if (h) openWindow(at?.host ?? document.body, { kind: "remind" }, h, undefined, at); return; }
    if (!id || !this.frees.some((f) => f.id === id)) return; 
    // Kam der Aufruf aus einem offenen Fenster, geht es erst einen Schritt zurück. So bleibt dieses Fenster beim Schließen stehen.
    if (anyOpen() && !history.state?.rondoWindow) { addEventListener("popstate", () => this.open(id), { once: true }); return history.back(); }
    history.replaceState(history.state, "", location.pathname + location.search); this.open(id);
  }
}
export const board: Board = ((window as any).__rondoBoard ??= new Board());

export const navAuto = (): Obj[] => board.views.slice(0, 6).map((v) => ({ path: v.path }));
export const itemsOf = (c: Obj): any[] => list(c.items) ?? (c.kind === "nav" ? navAuto() : []);
/** Name und Symbol eines Eintrags, auch für den Editor. */
export function itemMeta(h: Hass, b: Obj): { n: string; i: string } {
  const a = h.areas?.[b.area], f = b.window && board.frees.find((x) => x.id === b.window), v = b.path && board.views.find((x) => x.path === b.path);
  return { n: b.name ?? (b.entity ? H.label(h, b.entity) : a?.name ?? f?.name ?? v?.title ?? b.window ?? b.path ?? t("Eintrag")), i: b.icon ?? (b.entity ? iconOf(h, b.entity) : a ? a.icon ?? "mdi:home" : f ? expand("icon", f.icon).icon ?? "mdi:window-maximize" : v ? v.icon ?? (v.i ? "mdi:view-dashboard-outline" : "mdi:home") : "mdi:open-in-new") };
}
const VALUE = ["sensor", "zone", "person", "device_tracker", "weather", "number", "input_number", "select", "input_select", "climate", "lock", "alarm_control_panel", "calendar", "sun", "counter", "timer"];

/** Schloss, Tor und Alarm fragen immer nach, auch wenn es in der Aktion nicht eingetragen ist. */
export const asked = (a: Obj): Obj => (a?.confirmation || !/^(lock|alarm_control_panel)\.|^cover\..*(open|toggle)/.test(a?.perform_action ?? a?.service ?? "") ? a : { ...a, confirmation: { text: t("Wirklich auslösen?") } });
export class RondoExtra extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, edit: { type: Boolean }, preview: { type: Boolean }, sel: { attribute: false }, _ask: { state: true }, _s: { state: true }, _wide: { state: true } };
  declare hass: Hass; declare config: Obj; declare edit: boolean; declare preview: boolean; declare sel?: Sel; declare _s: Obj[]; declare _ask?: number; declare _wide: boolean;
  private ro?: ResizeObserver; private view?: HTMLElement; private tm: any; private held = false;
  constructor() { super(); this._s = []; this._wide = false; }
  private on = () => { this.requestUpdate(); if (this.config?.kind === "nav") this.place(); };
  connectedCallback() {
    super.connectedCallback(); settings.addEventListener("change", this.on);
    let n: any = this; while (n && !this.view) { n = n.assignedSlot ?? n.parentNode ?? n.host; if (n instanceof HTMLElement && /^(hui-view|hui-panel-view|hui-sections-view|hui-masonry-view|hui-sidebar-view)$/i.test(n.tagName)) this.view = n; }
    this.ro = new ResizeObserver(() => this.place()); this.ro.observe(this.view ?? document.body); addEventListener("resize", this.on); besides.add(this);
  }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.on); this.ro?.disconnect(); removeEventListener("resize", this.on); this.view = undefined; besides.delete(this); clearTimeout(this.tm); }
  /** Lage der Ansicht neben der Seitenleiste, gleichzeitig die Breite für die Entscheidung daneben oder Pop-up. */
  private place() { 
    const r = (this.view ?? document.body).getBoundingClientRect(); if (!r.width) return;
    this.style.setProperty("--x", r.left + "px"); this.style.setProperty("--w", r.width + "px"); this.toggleAttribute("placed", true);
    this._wide = r.width >= +(this.config?.min ?? 900);
  }
  willUpdate() { const h = this.hass; if (!h) return; setLang(h); applyLook(this, h); }
  /** Karte ganz ausblenden, damit im Raster keine Lücke bleibt. */
  updated() { const k = this.config?.kind, off = !this.edit && !this.preview && (k === "window" || (k === "beside" && !this._wide)), host = (this.getRootNode() as ShadowRoot).host as HTMLElement; if (host && host.hidden !== off) { host.hidden = off; fire(host, "card-visibility-changed", { value: !off }); } }

  // ---------- Raum neben der Liste ----------
  get active() { return this.isConnected && this.config?.kind === "beside" && this._wide && !this.edit && !this.preview; }
  get shown(): Obj | undefined { return this._s.at(-1) ?? (this.config?.area ? { area: this.config.area } : undefined); }
  show(c: Obj, h: Hass) { this._s = [h.demo ? { ...c, demo: true } : c]; settings.ping(); }
  private beside() {
    const c = this.config, own = this._s.length > 0, now = this.edit ? (c.area ? { area: c.area } : undefined) : this.shown;
    return html`<div class="side ${this.edit ? "ed" : ""} ${[...besides].some((b) => b.config?.kind === "nav") ? "lift" : ""}">${now ? html`<rondo-window panel ?fixed=${!own} .hass=${now.demo ? demo.hass(this.hass) : this.hass} .stack=${[now]} @hass-more-info=${(e: Event) => now.demo && noDetails(this, e)} @done=${() => { this._s = []; settings.ping(); }}></rondo-window>`
      : html`<div class="none"><ha-icon icon="mdi:gesture-tap"></ha-icon><b>${t("Raum antippen")}</b><span>${t("Er erscheint dann hier neben der Liste.")}</span></div>`}</div>`;
  }

  // ---------- Einträge ----------
  private run(b: Obj, hold = false, i = -1) {
    const h = this.hass, id = b.entity;
    if (b.tap && !hold) return fire(this, "hass-action", { config: { entity: id, tap_action: asked(b.tap) }, action: "tap" });
    if (b.path) return go(b.path);
    if (b.window) return void board.open(b.window);
    if (b.area) return void openWindow(this, { area: b.area }, h);
    if (!id) return;
    // Schlösser und Tore löst eine Leiste nie direkt aus
    if (!hold && this._ask !== i && settings.all.ask_outlet && H.outletOn(h, [id])) { this._ask = i; setTimeout(() => (this._ask = undefined), 4000); return; }
    this._ask = undefined;
    if (!hold && !H.critical(h, id) && !VALUE.includes(H.dom(id)) && H.toggle(h, [id])) return;
    if (windowFor(h, { entity: id })) return void openWindow(this, { entity: id }, h);
    fire(this, "hass-more-info", { entityId: id });
  }
  private down(b: Obj) { this.held = false; clearTimeout(this.tm); if (!this.edit) this.tm = setTimeout(() => { this.held = true; navigator.vibrate?.(18); this.run(b, true); }, settings.all.press); }
  private press(e: Event, b: Obj, i: number) { clearTimeout(this.tm); if (this.edit) { e.stopPropagation(); return fire(this, "rondo-select", { part: "items", index: i }); } if (this.held) { this.held = false; return; } fire(window, "haptic", "light"); this.run(b, false, i); }
  private value(b: Obj): string {
    const h = this.hass, s = h.states[b.entity]; if (!s) return "–"; if (["unavailable", "unknown"].includes(s.state)) return "–";
    if (H.dom(b.entity) === "zone") return `${s.state} ${b.name ?? t("zu Hause")}`;
    if (s.state !== "" && !isNaN(+s.state)) return `${num(s.state, Math.abs(+s.state) >= 100 ? 0 : 1, 0)}${s.attributes.unit_of_measurement ? " " + s.attributes.unit_of_measurement : ""}`;
    if (H.dom(b.entity) === "climate" && s.attributes.current_temperature !== undefined) return num(s.attributes.current_temperature) + "°";
    return h.formatEntityState?.(s) ?? s.state;
  }
  private lit(b: Obj) { const h = this.hass, id = b.entity, s = h.states[id]; return !!s && (H.dom(id) === "zone" ? +s.state > 0 : ["sensor", "number", "input_number", "select", "input_select", "weather", "event", "scene", "button", "input_button"].includes(H.dom(id)) ? false : H.isOn(h, id)); }
  private cls(i: number) { const s = this.sel; return !this.edit || !s || s.part === "tile" ? "" : s.part === "items" && (s.index === undefined || s.index === i) ? "sel" : "dim"; }
  private item(raw: any, i: number, nav: boolean) {
    const h = this.hass, b = expand("items", raw), m = itemMeta(h, b), here = !!b.path && (location.pathname === b.path || (board.views[0]?.path === b.path && /^\/[^/]+\/?(0)?$/.test(location.pathname))), on = here || (!!b.entity && this.lit(b));
    if (b.visible === "active" && !on && !this.edit) return nothing;
    const val = b.entity ? this.value(b) : "", show = b.show === "auto" ? (nav ? (b.entity && VALUE.includes(H.dom(b.entity)) ? "value" : here && this.config.labels !== "never" ? "both" : this.config.labels === "always" ? "both" : "icon") : b.entity && VALUE.includes(H.dom(b.entity)) ? "value" : "both") : b.show;
    const text = this._ask === i ? t("Ausschalten?") : show === "icon" ? "" : show === "value" ? val || m.n : b.entity && H.dom(b.entity) !== "zone" && (VALUE.includes(H.dom(b.entity)) || b.show === "both") ? `${m.n} ${val}` : b.entity && H.dom(b.entity) === "zone" ? val : m.n;
    const c = this._ask === i ? "var(--re)" : named(b.color) ?? (b.entity ? (H.dom(b.entity) === "light" ? H.lightColor(h, [b.entity]) : H.dom(b.entity) === "lock" ? "var(--re)" : H.dom(b.entity) === "zone" || H.dom(b.entity) === "person" ? "var(--gr)" : "var(--bl)") : "var(--bl)");
    return html`<button class="i ${on || this._ask === i ? "on" : ""} ${named(b.color) ? "own" : ""} ${text ? "" : "sq"} ${this.cls(i)}" style="--k:${c}" data-part="items" data-i=${i} aria-label=${m.n + (val && !text.includes(m.n) ? ", " + val : "")} aria-current=${here ? "page" : nothing}
      @pointerdown=${() => this.down(b)} @pointerleave=${() => clearTimeout(this.tm)} @pointercancel=${() => clearTimeout(this.tm)} @contextmenu=${(e: Event) => e.preventDefault()} @click=${(e: Event) => this.press(e, b, i)}><ha-icon .icon=${m.i}></ha-icon>${text ? html`<span>${text}</span>` : nothing}</button>`;
  }
  render() {
    const c = this.config, h = this.hass; if (!c || !h) return nothing;
    const l = itemsOf(c), empty = html`<span class="hint">${t("Noch leer. Füge im Editor Einträge hinzu.")}</span>`;
    if (c.kind === "nav" && !l.length && !c.items && !board.ready) return nothing;
    if (c.kind === "nav") return html`<div class="nav ${this.edit || this.preview ? "flow" : ""}"><nav aria-label=${t("Navigationsleiste")}>${l.length ? l.map((b, i) => this.item(b, i, true)) : empty}</nav></div>`;
    if (c.kind === "chips") return html`<div class="row ${c.stretch ? "st" : ""}" role="group">${l.length ? l.map((b, i) => this.item(b, i, false)) : this.edit || this.preview ? empty : nothing}</div>`;
    if (c.kind === "beside") return this.edit || this.preview || this._wide ? this.beside() : nothing;
    if (this.edit) return html`<rondo-window inline .hass=${h} .stack=${[c]}></rondo-window>`;
    return this.preview ? html`<div class="note"><ha-icon .icon=${expand("icon", c.icon).icon ?? "mdi:window-maximize"}></ha-icon><span><b>${c.name ?? t("Freies Fenster")}</b><small>${t("Nur beim Bearbeiten sichtbar")}</small></span></div>` : nothing;
  }
  static styles = [colors, looks, css`
    :host{display:block;font-size:14px;--mdc-icon-size:21px;-webkit-user-select:none;user-select:none}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}
    .i{height:42px;min-width:42px;border-radius:min(21px,var(--r));display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:0 14px 0 12px;font-weight:600;font-size:13.5px;white-space:nowrap;flex:none;transition:background .2s,transform .12s,color .2s}.i.sq{padding:0;width:42px}.i:active{transform:scale(.94)}.dim{opacity:.3}
    .row{display:flex;gap:7px;overflow-x:auto;scrollbar-width:none;padding:2px;margin:-2px;overscroll-behavior-x:contain}.row::-webkit-scrollbar{display:none}
    .row .i{background:var(--card);box-shadow:inset 0 0 0 1px var(--edge)}.row .i.on,.row .i.own{background:color-mix(in srgb,var(--k) 24%,var(--card));box-shadow:inset 0 0 0 1.5px var(--k)}
    .nav{height:76px}.nav nav{position:fixed;z-index:5;left:calc(var(--x,0px) + max(12px,(var(--w,100vw) - 520px)/2));width:min(520px,calc(var(--w,100vw) - 24px));bottom:calc(12px + env(safe-area-inset-bottom));visibility:hidden}:host([placed]) .nav nav{visibility:visible}
    nav{display:flex;align-items:center;justify-content:space-around;gap:6px;height:60px;padding:0 9px;border-radius:min(30px,calc(var(--r) + 2px));background:color-mix(in srgb,var(--btn) 60%,var(--card));box-shadow:inset 0 0 0 1px var(--edge),0 10px 30px rgba(0,0,0,.45);overflow-x:auto;scrollbar-width:none}:host([look^=glass]) nav{background:var(--card);-webkit-backdrop-filter:blur(24px) saturate(1.4);backdrop-filter:blur(24px) saturate(1.4)}
    :host([frost]:not([look^=glass])) .nav:not(.flow) nav{background:var(--sheen),color-mix(in srgb,var(--btn) 50%,color-mix(in srgb,var(--primary-background-color,#111) 62%,transparent));box-shadow:var(--rim),0 10px 30px rgba(0,0,0,.45)}:host([frost][anim=full]:not([look^=glass])) .nav:not(.flow) nav{-webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5)}:host([frost]) .row .i:not(.on):not(.own){background:var(--sheen),var(--card);box-shadow:var(--rim)}:host([look~=mirror]) nav{background:#000;box-shadow:inset 0 0 0 1px var(--ring)}:host([look~=mirror]) nav .i{background:none}:host([look~=mirror]) nav .i.on{background:none;color:var(--k);box-shadow:inset 0 0 0 1.5px var(--k)}:host([look~=mirror]) .row .i.on,:host([look~=mirror]) .row .i.own{background:none}
    .nav::before{content:"";position:fixed;z-index:4;left:var(--x,0);width:var(--w,100vw);bottom:0;height:calc(92px + env(safe-area-inset-bottom));background:linear-gradient(transparent,var(--primary-background-color,#111) 62%);pointer-events:none}:host([look^=glass]) .nav::before,.nav.flow::before{display:none}
    .nav.flow{height:auto}.nav.flow nav{position:static;width:100%;visibility:visible}nav .i{background:var(--btn)}nav .i.on{background:var(--k);color:#0a0b0d}
    .row.st{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));overflow:visible}.st .i{height:50px;font-size:14px;border-radius:var(--r)}.st .i.own{background:var(--k)!important;box-shadow:none!important;color:#0a0b0d}:host([look~=mirror]) .st .i.own{background:none!important;color:var(--k);box-shadow:inset 0 0 0 1.5px var(--k)!important}
    .hint{color:var(--mut);font-size:13px;padding:10px}
    .side{position:sticky;top:calc(var(--header-height,56px) + 10px);height:calc(100dvh - var(--header-height,56px) - 34px);display:block}.side.lift{height:calc(100dvh - var(--header-height,56px) - 102px)}.side.ed{position:static;height:auto;max-height:560px;overflow:auto}
    .none,.note{border-radius:var(--r);box-shadow:inset 0 0 0 1.5px var(--line);color:var(--mut)}.none{height:100%;min-height:180px;display:grid;place-content:center;justify-items:center;gap:6px;text-align:center;--mdc-icon-size:34px}.none b{color:var(--ink);font-size:16px}
    .note{display:flex;gap:12px;align-items:center;height:56px;padding:0 16px}.note b,.note small{display:block}.note b{color:var(--ink)}`];
}
