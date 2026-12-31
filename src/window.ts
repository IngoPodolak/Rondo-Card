// Fenster für Räume und einzelne Geräte. Es besteht aus denselben Kacheln wie das Dashboard, eine zweite Bauart gibt es nicht.
import { LitElement, html, css, nothing } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { expand, live, merged, type Obj } from "./config.ts";
import { Foreign } from "./foreign.ts";
import * as P from "./plan.ts";
import { isRoomTherm, joinable } from "./therm.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { effective, goalColor, iconOf, SECTIONS, type Eff } from "./auto.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks } from "./style.ts";
import { canTrend } from "./trends.ts";
import { cfgRef } from "./ui.ts";
import { player } from "./twins.ts";
import { carState } from "./car.ts";
import { car } from "./vehicle.ts";
import { since } from "./trade.ts";

const TR: Record<string, [string, string, string]> = { heat: ["Heizung", "mdi:radiator", "var(--or)"], cover: ["Beschattung", "mdi:window-shutter", "var(--bl)"], light: ["Licht", "mdi:lightbulb", "var(--ye)"], open: ["Fenster und Türen", "mdi:shield-home", "var(--gr)"] };
const HC = "home-connect-card", EFC = "energy-flow-price-card", OWN = ["light", "cover", "climate", "fan", "humidifier", "media_player", "water_heater", "weather", "calendar"], HCD = ["climate", "humidifier", "vacuum", "lawn_mower"];
export const useHc = (h: Hass) => !h.demo && settings.all.hc_card !== false && !!customElements.get(HC);
/** Gibt es für diese Kachel ein eigenes Fenster? Schlösser und Tore bleiben bei der Detailansicht von Home Assistant. */
export function windowFor(h: Hass, c: Obj): boolean {
  if (!c.entity) return !!c.area && c.kind !== "section";
  return !H.critical(h, c.entity) && (OWN.includes(H.dom(c.entity)) || (useHc(h) && (HCD.includes(H.dom(c.entity)) || H.appliance(h, c.entity))));
}
interface Beside { active: boolean; shown?: Obj; show(c: Obj, h: Hass): void }
/** Karten „Raum neben der Liste“ auf dem offenen Dashboard. */
export const besides: Set<any> = new Set();
const beside = (): Beside | undefined => [...besides].find((b) => b.active);
export const isBeside = (c: Obj) => { const s = beside()?.shown; return !!s && (c.entity ? s.entity === c.entity : !!c.area && !s.entity && s.area === c.area); };
const open = new Set<RondoWindow>();
/** Freie Fenster und die Klingel erscheinen auch über einem anderen Fenster. */
/** Klingelt es wirklich, oder hat jemand das Fenster von Hand geöffnet? Ein Melder, der nur kurz anspringt, zählt drei Minuten. */
const rings = (h: Hass, c: Obj): boolean => { const s = h.states[c.bell]; return !!c.ring && (!s || s.state === "on" || (!["input_boolean", "switch"].includes(H.dom(c.bell)) && !["unavailable", "unknown"].includes(s.state) && Date.now() - +new Date(s.last_changed) < 18e4)); };
const own = (c?: Obj) => c?.kind === "window" || (c?.kind === "camwin" && !!c.ring);
export const anyOpen = () => open.size > 0;
/** Steht gerade ein freies Fenster offen, zum Beispiel die Klingel? */
export const freeOpen = () => [...open].some((w) => own(w.stack[0]));
/** Alle übrigen Fenster schließen. */
export const shut = () => [...open].filter((w) => !own(w.stack[0])).forEach((w) => w.dispatchEvent(new CustomEvent("done")));
/** Steckt dieses Element in dem Fenster? */
const within = (w: RondoWindow, el?: any): boolean => { while (el) { if (el === w) return true; el = el.parentNode ?? el.host; } return false; };
/** Neue Zustände an alle offenen Fenster weitergeben. Karten im Fenster selbst zählen nicht: Home Assistant ab 2027.1 gibt jeder Karte ein eigenes hass-Objekt, Karte und Fenster würden sich sonst endlos gegenseitig neu zeichnen. */
export const tick = (h: Hass, from?: HTMLElement) => { for (const w of open) if (w.hass !== h && !!w.hass.demo === !!h.demo && !within(w, from)) w.hass = h; };
/** Aus einem Fenster heraus wird weitergeblättert. Steht der Raum neben der Liste, wechselt er dort. Sonst öffnet sich ein neues Fenster. */
export function openWindow(host: HTMLElement, c: Obj, h: Hass, gone?: () => void, into?: ShadowRoot): { close: () => void; el: HTMLElement } | undefined {
  const root = into ?? host.getRootNode(); let up: any = host; while (up) { if (up instanceof RondoWindow && up !== host) { up.push(c); return; } up = up.parentNode ?? up.host; }
  const side = own(c) ? undefined : beside(); if (side) { side.show(c, h); return; }
  if (!own(c) && [...open].some((w) => !own(w.stack[0]))) return;
  const d = document.createElement("dialog"), w = document.createElement("rondo-window") as RondoWindow;
  w.hass = h; w.stack = [c]; open.add(w); d.append(w);
  // Das Fenster steht über der Spalte des Dashboards und ist so breit wie sie, nicht über der Seitenleiste
  const fit = () => {
    const down = ["home-assistant-main", "ha-panel-lovelace", "hui-root", "hui-view"].reduce((e: any, x) => e?.shadowRoot?.querySelector(x), document.querySelector("home-assistant")), view = down?.firstElementChild ?? down;
    const all: DOMRect[] = [...view?.shadowRoot?.querySelectorAll("hui-section") ?? []].map((e: any) => e.getBoundingClientRect()).filter((x) => x.width), one = all.length > 0 && all.every((x) => Math.abs(x.left - all[0].left) < 4), r = one ? all[0] : view?.getBoundingClientRect();
    if (!r?.width || innerWidth < 600) { w.style.removeProperty("--wx"); w.style.removeProperty("--ww"); return; }
    w.style.setProperty("--wx", `${Math.round(r.left + r.width / 2 - innerWidth / 2)}px`); w.style.setProperty("--ww", `${Math.round(one ? Math.max(480, Math.min(900, r.width)) : 640)}px`);
  };
  // Klappt die Seitenleiste auf oder zu, wandert das offene Fenster mit
  fit(); addEventListener("resize", fit); const ro = new ResizeObserver(fit); ro.observe(host.isConnected && host.clientWidth ? host : document.body); const vw = document.querySelector("home-assistant")?.shadowRoot?.querySelector("home-assistant-main")?.shadowRoot?.querySelector("ha-panel-lovelace"); if (vw) ro.observe(vw);
  d.style.cssText = "border:0;padding:0;margin:0;width:100vw;height:100dvh;max-width:none;max-height:none;background:none;overflow:hidden";
  d.addEventListener("keydown", (e) => e.stopPropagation());
  d.addEventListener("cancel", (e) => { e.stopPropagation(); if (e.target !== d) return; e.preventDefault(); w.back(); });
  // Zurück-Taste am Handy schließt das Fenster, nicht das Dashboard
  // Wer mit Finger oder Maus geöffnet hat, sieht nach dem Schließen keinen Rahmen für die Tastaturbedienung
  const act = () => { let e: any = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e as HTMLElement | null; }, keys = !!act()?.matches(":focus-visible");
  const key = `r${Date.now()}${Math.random()}`; let popped = false; const pop = () => { if (history.state?.rondoWindow !== key && ![...open].some((x) => x !== w && x.key === history.state?.rondoWindow && x.key > key)) { popped = true; d.close(); } };
  w.key = key; history.pushState({ ...history.state, rondoWindow: key }, ""); addEventListener("popstate", pop);
  d.addEventListener("close", (e) => { if (e.target !== d) return; e.stopPropagation(); removeEventListener("popstate", pop); removeEventListener("resize", fit); ro.disconnect(); open.delete(w); d.remove(); if (!keys && !open.size) act()?.blur(); gone?.(); if (!popped && history.state?.rondoWindow === key) history.back(); });
  const close = () => w.leave(() => d.close());
  w.addEventListener("done", close);
  (root instanceof ShadowRoot ? root : document.body).append(d); d.showModal(); dispatchEvent(new Event("rondo-window"));
  return { close, el: d };
}

export class RondoWindow extends LitElement {
  static properties = { hass: { attribute: false }, stack: { state: true }, inline: { type: Boolean, reflect: true }, panel: { type: Boolean, reflect: true }, fixed: { type: Boolean }, _gone: { state: true }, _pt: { state: true }, _sure: { state: true }, _tr: { state: true } };
  declare hass: Hass; declare stack: Obj[]; declare inline: boolean; declare panel: boolean; declare fixed: boolean; key = ""; declare _gone: boolean; declare _pt?: { x?: any }; declare _sure?: any; declare _tr: boolean; private st?: any;
  private fx = new Foreign(() => this.requestUpdate()); private sw?: { y: number; id: number; dy: number };
  constructor() { super(); this.stack = []; this._gone = this._tr = false; }
  private on = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); settings.addEventListener("change", this.on); }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.on); this.fx.clear(); }
  push(c: Obj) { this.stack = [...this.stack, c]; this._gone = false; this.updateComplete.then(() => { this.renderRoot.querySelector(".b")?.scrollTo(0, 0); this.renderRoot.querySelector<HTMLElement>("header button")?.focus({ preventScroll: true }); }); }
  /** Ungespeicherte Zeitpläne halten das Fenster einmal offen. */
  private held() { return !!this.renderRoot.querySelector<any>("rondo-plan")?.guard(); }
  back() { if (this.held() || this.renderRoot.querySelector<any>("rondo-reminders")?.back()) return; if (this.stack.length > 1) this.stack = this.stack.slice(0, -1); else this.dispatchEvent(new Event("done")); }
  private close = () => { if (!this.held()) this.dispatchEvent(new Event("done")); };
  leave(run: () => void) { const s = this.renderRoot.querySelector<HTMLElement>(".sheet"); if (settings.anim === "off" || !s?.animate) return run(); s.animate([{}, { transform: "translateY(40px)", opacity: 0 }], { duration: 160, easing: "ease-in", fill: "forwards" }).finished.then(run, run); }
  willUpdate(ch: Map<string, any>) { if (ch.has("stack")) { this._pt = undefined; this._tr = false; } const h = this.hass; if (!h) return; setLang(h); settings.connect(h); applyLook(this, h); }

  private more(entityId: string, view?: string) { this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId, ...(view ? { view } : {}) }, bubbles: true, composed: true })); }
  /** Verlauf im Fenster: für einzelne Bereiche als eigene Seite, für Raum und Gerät aufklappbar. */
  private trend(c: Obj) { return this._tr ? html`<div class="tv"><rondo-trends .hass=${this.hass} .config=${c}></rondo-trends></div>` : nothing; }
  private history(ids: string[], name = "", area?: string) {
    if (canTrend(this.hass, { ids })) return this.push({ kind: "trend", ids, name, area });
    if (ids.length === 1) return this.more(ids[0], "history");
    this.close(); setTimeout(() => { history.pushState(null, "", `/history?entity_id=${ids.join(",")}`); window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } })); }, 260);
  }
  private head() { const a = this.hass.areas?.[this.stack.at(-1)?.area]?.name; return a ? `${a}, ` : ""; }
  private rb(icon: string, l: string, run: () => void) { return html`<button class="rb" aria-label=${l} title=${l} @click=${run}><ha-icon .icon=${icon}></ha-icon></button>`; }
  private sep(k: string, info = "", hist: string[] = [], open?: Obj, plan?: any) {
    const [n, i] = SECTIONS[k];
    return html`<div class="sep"><ha-icon .icon=${i}></ha-icon><h3>${t(n)}</h3><i></i>${info ? html`<span>${info}</span>` : nothing}${plan ?? nothing}${hist.length ? this.rb("mdi:chart-line", `${t(n)}: ${t("Verlauf")}`, () => this.history(hist, `${this.head()}${t(n)}`, this.stack.at(-1)?.area)) : nothing}${open ? this.rb("mdi:arrow-expand", `${t(n)}: ${t("Öffnen")}`, () => this.push(open)) : nothing}</div>`;
  }
  /** Uhr am Abschnitt: farbig, wenn ein Plan läuft. Sie fehlt, wo keiner möglich ist. */
  private clock(kind: P.Kind, c: Obj) {
    const h = this.hass, x = P.canPlan(h) ? P.targetFor(h, kind, c) : undefined; if (!x) return nothing; const p = P.plansOf(h)[x.id]; if (!p && !P.canEdit(h)) return nothing; const l = `${t("Zeitplan")}: ${p ? P.nextText(h, p, settings.all.cover) : t("anlegen")}`;
    return html`<button class="rb ${p?.enabled ? "pl" : ""}" style="--k:${P.KIND[kind].c}" aria-label=${l} title=${l} @click=${() => this.push({ kind: "plan", plan: kind, target: x })}><ha-icon .icon=${p ? "mdi:clock-outline" : "mdi:clock-plus-outline"}></ha-icon></button>`;
  }
  private tile(c: Obj, area?: string, bare = false, expanded = false) { return html`<rondo-card .hass=${this.hass} .room=${area} ?bare=${bare} .expanded=${expanded || undefined} ${cfgRef(c)}></rondo-card>`; }
  private card(c: Obj) { return this.fx.get(c, this.hass) ?? nothing; }
  /** Home-Connect-Gerät kompakt. Antippen öffnet die große Ansicht im selben Fenster. */
  private hc(id: string, compact: boolean) {
    const h = this.hass, base = H.appliance(h, id) ? { device: h.entities[id].device_id, name: h.devices?.[h.entities[id].device_id]?.name_by_user ?? h.devices?.[h.entities[id].device_id]?.name } : { entity: id, name: H.label(h, id) };
    const el = this.card({ type: "custom:" + HC, ...base, ...(compact ? { layout: "compact", navigation_path: "#" } : this.embeds ? { embedded: true } : {}) });
    if (compact && el !== nothing) el._navigate = () => this.push({ entity: id });
    return el;
  }
  private get embeds() { return !!(customElements.get(HC) as any)?.embeds; }
  /** Freies Fenster mit genau einer großen Home Connect Card oder Stromkarte: deren Kopfzeile ist die des Fensters. */
  private solo(c: Obj): Obj | undefined { const can = (n: string) => !!(customElements.get(n) as any)?.embeds, l = (c.cards ?? []).filter((x: Obj) => (x.type === "custom:" + HC && x.layout !== "compact" && can(HC)) || (x.type === "custom:" + EFC && ["modern", "mirror"].includes(x.layout) && can(EFC))); return l.length === 1 ? { ...l[0], embedded: true } : undefined; }
  /** Knöpfe aus der Kopfzeile der Home Connect Card. Ein Türschloss fragt immer erst nach. */
  private press(el: any, a: Obj) { clearTimeout(this.st); if (a.act === "vlock" && this._sure !== a.act) { this._sure = a.act; this.st = setTimeout(() => (this._sure = undefined), 6000); return; } this._sure = undefined; el.headerAction(a.act); }
  private dev(id: string, area?: string) { return useHc(this.hass) && (H.appliance(this.hass, id) || ["humidifier", "vacuum", "lawn_mower"].includes(H.dom(id))) ? this.hc(id, true) : this.tile({ entity: id }, area); }

  // ---------- Raum ----------
  private room(c: Obj) {
    const h = this.hass, e: Eff = effective(h, c, settings.all), r = e.r, k = H.contents(h, r), a = c.area, on = k.lights.filter((id) => H.isOn(h, id)).length;
    const base = { area: a, ...(c.cover ? { cover: c.cover } : {}), ...(c.shade ? { shade: c.shade } : {}) }, watts = [...k.power, ...[...k.devices, ...k.media].map((id) => H.powerOf(h, id)!).filter(Boolean)];
    const tilt = (id: string) => (H.isBlind(h, id, { shade: c.shade } as any) ? ["tilt"] : []), W = (l: string[]) => l.reduce((s, id) => s + +h.states[id].state * (h.states[id].attributes.unit_of_measurement === "kW" ? 1000 : 1), 0);
    const S: Record<string, () => any> = {
      scenes: () => (k.scenes.length || k.lights.length > 1 ? html`<div class="chips">${k.scenes.map((id) => html`<button class="chip" @click=${() => h.callService("scene", "turn_on", { entity_id: id })}><ha-icon .icon=${iconOf(h, id)}></ha-icon>${H.short(h, id, a)}</button>`)}${k.lights.length ? html`<button class="chip" ?disabled=${!on} @click=${() => h.callService("light", "turn_off", { entity_id: k.lights })}><ha-icon icon="mdi:lightbulb-off-outline"></ha-icon>${t("Licht aus")}</button>` : nothing}</div>` : nothing),
      lights: () => (k.lights.length ? html`${this.sep("lights", k.lights.length > 1 ? `${on} ${t("von")} ${k.lights.length} ${t("an")}` : "", k.lights, undefined, this.clock("light", c))}${k.lights.length > 1 ? html`${this.tile({ ...base, lights: k.lights, footer: ["brightness", "white", "color"] }, a, true)}${k.lights.map((id) => this.tile({ entity: id }, a))}` : this.tile({ entity: k.lights[0], footer: ["brightness", "white", "presets", "color"] }, a, true)}` : nothing),
      covers: () => (k.covers.length ? html`${this.sep("covers", "", k.covers, undefined, this.clock("cover", c))}${k.covers.map((id) => this.tile({ entity: id, ...(c.cover ? { cover: c.cover } : {}), ...(c.shade ? { shade: c.shade } : {}), footer: [{ entity: "cover", name: H.short(h, id, a) }, ...tilt(id)] }, a, true))}` : nothing),
      climates: () => {
        const cl = k.climates.filter((id) => H.dom(id) === "climate"), rest = k.climates.filter((id) => !cl.includes(id)), room = cl.find((id) => isRoomTherm(h, id)); if (!k.climates.length) return nothing;
        return html`${this.sep("climates", "", [...cl, r.temp, r.hum].filter((x): x is string => !!x), cl[0] && (room || useHc(this.hass)) ? { entity: room ?? cl[0] } : undefined, cl.length ? this.clock("heat", c) : nothing)}${cl.map((id) => this.tile({ entity: id, footer: [{ entity: "climate", name: H.short(h, id, a) }] }, a, true))}${!room && P.canEdit(h) && joinable(h, a).length > 1 ? html`<button class="chip" @click=${() => this.push({ kind: "therm", area: a })}><ha-icon icon="mdi:link-variant"></ha-icon>${t("Zu einem Raumthermostat verbinden")}</button>` : nothing}${rest.map((id) => this.dev(id, a))}`;
      },
      motions: () => {
        const m = k.motions.filter((id) => H.dom(id) === "binary_sensor"), inv = r.inv ? { guard_on: "off" } : {}, end = r.guards.length > 1; if (!m.length && !r.guards.length) return nothing;
        return html`${this.sep("motions", "", m)}${m.map((id) => this.tile({ entity: id }, a))}${r.guards.map((id) => this.tile({ area: a, guard: id, ...inv, footer: [{ entity: "motion", name: end ? H.short(h, id, a) : t("Sperre") }] }, a, true))}${H.tuning(h, m).map((id) => this.tile({ entity: id }, a))}`;
      },
      media: () => (k.media.length ? html`${this.sep("media")}${k.media.map((id) => this.tile({ entity: id }, a))}` : nothing),
      devices: () => (k.devices.length + k.appliances.length ? html`${this.sep("devices")}${k.appliances.map((id) => this.dev(id, a))}${k.devices.map((id) => this.dev(id, a))}` : nothing),
      power: () => (watts.length || k.sum ? html`${this.sep("power", `${num(W(k.sum ? [k.sum] : watts), 0)} W`, k.sum ? [k.sum] : watts)}${k.power.map((id) => this.tile({ entity: id }, a))}` : nothing),
    };
    const out = e.popup.map((raw) => { const b = expand("popup", raw), x = b.card ? this.card(b.card) : S[b.entity] ? S[b.entity]() : h.states[b.entity] ? this.dev(b.entity, a) : nothing; return x === nothing ? nothing : html`<section>${x}</section>`; }), some = out.filter((x) => x !== nothing).length;
    return html`<div class="b ${some > 3 ? "cols" : ""}">${this.trend(c)}${out}${some ? nothing : html`<p class="mut">${t("In diesem Raum wurde noch nichts gefunden. Über den Editor kannst du Geräte zuordnen.")}</p>`}
      ${k.gone.length ? html`<section><button class="gone" aria-expanded=${this._gone} @click=${() => (this._gone = !this._gone)}>${k.gone.length} ${t("nicht erreichbar")}<ha-icon icon=${this._gone ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon></button>${this._gone ? k.gone.map((id) => this.tile({ entity: id }, a)) : nothing}</section>` : nothing}</div>`;
  }
  private info(c: Obj): string {
    const h = this.hass, r = effective(h, c, settings.all).r, v = (id?: string) => { const x = parseFloat(H.dom(id) === "climate" ? H.attr(h, id).current_temperature : h.states[id!]?.state); return isNaN(x) ? undefined : x; };
    const a = v(r.temp), b = v(r.hum), d = v(r.co2); return [a === undefined ? "" : `${num(a)} °C`, b === undefined ? "" : `${Math.round(b)} % ${t("Feuchte")}`, d === undefined ? "" : `${Math.round(d)} ppm CO₂`].filter(Boolean).join(", ");
  }
  // ---------- Einzelnes Gerät ----------
  private single(c: Obj) {
    if (isRoomTherm(this.hass, c.entity)) { const area = H.attr(this.hass, c.entity).area_id; return html`<div class="b">${this.trend(c)}<rondo-therm .hass=${this.hass} .entity=${c.entity}>${P.canEdit(this.hass) ? html`<div class="chips" style="margin-top:14px"><button class="chip" @click=${() => this.push({ kind: "therm", area })}><ha-icon icon="mdi:tune-variant"></ha-icon>${t("Geräte und Aufgaben")}</button></div>` : nothing}</rondo-therm></div>`; }
    if (H.dom(c.entity) === "media_player") return html`<div class="b">${this.trend(c)}<rondo-media big .hass=${this.hass} .config=${c}></rondo-media></div>`;
    if (H.dom(c.entity) === "weather") return html`<div class="b"><rondo-weather big .hass=${this.hass} .config=${c}></rondo-weather></div>`;
    if (H.dom(c.entity) === "calendar") return html`<div class="b"><rondo-calendar big .hass=${this.hass} .config=${c}></rondo-calendar></div>`;
    const h = this.hass, id = c.entity, d = H.dom(id), conf = { ...c, size: undefined, buttons: undefined, footer: d === "light" ? ["brightness", "white", "presets", "color"] : d === "cover" ? ["cover", ...(H.isBlind(h, id, { shade: c.shade } as any) ? ["tilt"] : [])] : d === "climate" ? ["climate"] : undefined };
    return html`<div class="b">${this.trend(c)}<section>${useHc(this.hass) && (HCD.includes(d) || H.appliance(h, id)) ? this.hc(id, false) : ["light", "cover", "climate"].includes(d) ? this.tile(conf, undefined, true) : this.tile(conf, undefined, false, true)}</section></div>`;
  }
  // Nach unten schieben schließt
  private down = (e: PointerEvent) => { if (this.inline || this.panel || e.button || (e.target as HTMLElement).closest("button")) return; this.sw = { y: e.clientY, id: e.pointerId, dy: 0 }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
  private mv = (e: PointerEvent) => { const s = this.sw; if (!s || s.id !== e.pointerId) return; s.dy = Math.max(0, e.clientY - s.y); this.renderRoot.querySelector<HTMLElement>(".sheet")!.style.transform = `translateY(${s.dy}px)`; };
  private up = () => { const s = this.sw, el = this.renderRoot.querySelector<HTMLElement>(".sheet")!; this.sw = undefined; if (!s) return; if (s.dy > 90) return this.close(); if (s.dy) el.animate?.([{ transform: el.style.transform }, { transform: "none" }], 180); el.style.transform = ""; };
  render() {
    const h = this.hass, top = this.stack.at(-1); if (!h || !top) return nothing; const c = merged(top), free = c.kind === "window", sp = c.kind === "plan" ? { i: P.KIND[c.plan as P.Kind].i, n: (this._pt ? this._pt.x : c.target) ? `${t(P.KIND[c.plan as P.Kind][c.plan === "heat" ? "plan" : "n"])} ${(this._pt ? this._pt.x : c.target).name}` : `${t(P.KIND[c.plan as P.Kind].n)}, ${t("alle Räume")}` } : c.kind === "tradewin" ? { i: TR[c.trade][1], n: t(TR[c.trade][0]) + (h.floors?.[c.floor] ? `, ${h.floors[c.floor].name}` : "") } : c.kind === "carwin" ? { i: expand("icon", c.icon).icon ?? "mdi:car", n: c.name ?? h.devices?.[c.device]?.name_by_user ?? h.devices?.[c.device]?.name ?? t("Auto") } : c.kind === "chargewin" ? { i: "mdi:car-electric", n: c.name } : c.kind === "trend" ? { i: "mdi:chart-line", n: c.name || t("Verlauf") } : c.kind === "camwin" ? { i: expand("icon", c.icon).icon ?? "mdi:cctv", n: (c.ring && !rings(h, c) ? c.place : c.name) ?? t("Kamera") } : c.kind === "remind" ? { i: this._pt?.x?.i ?? "mdi:bell-ring", n: this._pt?.x?.n ?? t("Erinnerungen") } : c.kind === "therm" ? { i: "mdi:thermostat", n: `${t("Raumthermostat")} ${h.areas?.[c.area]?.name ?? ""}` } : undefined;
    const area = h.areas?.[c.area], id = c.entity, dev = id && H.appliance(h, id) ? h.devices?.[h.entities[id].device_id] : undefined, mp = H.dom(id) === "media_player" ? player(h, id) : undefined, icon = sp?.i ?? expand("icon", c.icon).icon ?? (mp?.tv ? "mdi:television" : id ? iconOf(h, id) : free ? "mdi:window-maximize" : area?.icon ?? "mdi:home"), name = sp?.n ?? c.name ?? (H.dom(id) === "weather" ? t("Wetter") : H.dom(id) === "calendar" ? t("Kalender") : undefined) ?? (dev ? dev.name_by_user ?? dev.name : mp ? mp.name : id ? H.label(h, id) : area?.name) ?? "Rondo", sub = c.kind === "camwin" ? (rings(h, c) ? `${c.place ? c.place + ", " : ""}${since(h.states[c.bell]?.last_changed)}` : "Live") : c.kind === "remind" ? (this._pt?.x ? "" : ((n) => (n ? `${n} ${t(n === 1 ? "ist an" : "sind an")}` : t("Keine ist an")))((live.reminders?.all ?? []).filter((x) => x.enabled).length)) : c.kind === "carwin" ? carState(h, car(h, c)) : id || free || sp ? "" : this.info(c), kd = id && P.kindOf(id), own0 = id && useHc(this.hass) && !isRoomTherm(h, id) && (HCD.includes(H.dom(id)) || H.appliance(h, id));
    const one = free ? this.solo(c) : undefined, el: any = one ? this.card(one) : own0 && this.embeds ? this.hc(id, false) : undefined, hd = el && el !== nothing ? el.headerInfo : undefined, own = own0 && !hd && !this.embeds, ask = hd?.actions.find((x: Obj) => x.act === this._sure);
    return html`<div class="veil" @click=${this.close}></div><div class="sheet ${hd ? "hc" : ""} ${id || c.kind === "therm" ? "one" : ""} ${sp && !["therm", "trend", "carwin", "remind", "camwin", "chargewin"].includes(c.kind) ? "wide" : ""}" @hc-header=${(e: Event) => { e.stopPropagation(); this.requestUpdate(); }} role=${this.panel ? "region" : "dialog"} aria-label=${name}><header @pointerdown=${this.down} @pointermove=${this.mv} @pointerup=${this.up} @pointercancel=${this.up}><span class="grab"></span>
        ${this.stack.length > 1 || (c.kind === "remind" && this._pt?.x) ? this.rb("mdi:arrow-left", t("Zurück"), () => this.back()) : own ? nothing : hd?.icon && !c.icon ? html`<span class="sym" style=${hd.off ? "--sc:var(--mut)" : ""}>${unsafeHTML(hd.icon)}</span>` : html`<span class="sym" style=${H.dom(id) === "weather" ? "--sc:var(--bl)" : mp ? "--sc:var(--te)" : H.dom(id) === "calendar" ? "--sc:var(--re)" : H.dom(id) === "climate" ? `--sc:${H.isOn(h, id) ? goalColor(h, id) : "var(--mut)"}` : sp ? `--sc:${c.plan ? P.KIND[c.plan as P.Kind].c : c.kind === "carwin" ? "var(--te)" : c.kind === "chargewin" ? "var(--gr)" : c.kind === "camwin" ? (rings(h, c) ? "var(--or)" : "var(--bl)") : c.kind === "remind" ? this._pt?.x?.c ?? "var(--or)" : TR[c.trade]?.[2] ?? "var(--or)"}` : ""}><ha-icon .icon=${icon}></ha-icon></span>`}<div class="tx">${own ? nothing : html`<h2>${ask ? `${ask.label}?` : hd && !c.name ? hd.name : name}</h2>`}${ask ? html`<span>${t("Zum Bestätigen noch einmal drücken")}</span>` : sub || hd?.state ? html`<span>${sub || hd.state}</span>` : nothing}</div>
        ${hd ? hd.actions.map((a: Obj) => html`<button class="rb ${a.on ? "pl" : ""}" style="--k:${a.act === "vlock" ? "var(--gr)" : "var(--or)"}" aria-label=${a.label} title=${a.label} ?disabled=${a.disabled} @click=${() => this.press(el, a)}>${unsafeHTML(this._sure === a.act ? "✓" : a.icon)}</button>`) : nothing}
        ${c.kind === "camwin" ? this.rb("mdi:fullscreen", t("Vollbild"), () => this.renderRoot.querySelector<any>("rondo-cam")?.full()) : nothing}${c.kind === "remind" && this._pt?.x?.on !== undefined ? html`<button class="tog" role="switch" aria-checked=${this._pt.x.on} aria-label=${name} @click=${() => this.renderRoot.querySelector<any>("rondo-reminders").flip()}></button>` : nothing}${kd && !H.critical(h, id) ? this.clock(kd, c) : nothing}${(id ? !["calendar", "weather"].includes(H.dom(id)) : area && !c.kind) && canTrend(h, id ? { entity: id } : c) ? html`<button class="rb ${this._tr ? "pl" : ""}" style="--k:var(--bl)" aria-pressed=${this._tr} aria-label=${t("Verlauf")} title=${t("Verlauf")} @click=${() => { this._tr = !this._tr; if (this._tr) this.updateComplete.then(() => this.renderRoot.querySelector(".b")?.scrollTo({ top: 0, behavior: "smooth" })); }}><ha-icon icon="mdi:chart-line"></ha-icon></button>` : nothing}${(id && !isRoomTherm(h, id)) || (c.kind === "trend" && c.ids.length === 1) ? this.rb("mdi:dots-horizontal", t("HA-Details"), () => this.more(id ?? c.ids[0])) : nothing}${this.inline || (this.fixed && this.stack.length < 2) ? nothing : this.rb("mdi:close", t("Schließen"), this.close)}</header>
      ${id ? this.single(c) : c.kind === "plan" ? html`<div class="b"><rondo-plan .hass=${h} .kind=${c.plan} .target=${c.target} @title=${(e: CustomEvent) => (this._pt = { x: e.detail })} @removed=${() => (this.stack.length > 1 ? this.back() : this.close())}></rondo-plan></div>` : c.kind === "tradewin" ? html`<div class="b"><rondo-trade big .hass=${h} .config=${{ kind: "trade", trade: c.trade, hide: c.hide, floor: c.floor }}></rondo-trade></div>` : c.kind === "chargewin" ? html`<div class="b"><rondo-charge .hass=${h} .config=${c}></rondo-charge></div>` : c.kind === "carwin" ? html`<div class="b"><rondo-car big .hass=${h} .config=${c}></rondo-car></div>` : c.kind === "camwin" ? html`<div class="b"><rondo-cam big .hass=${h} .config=${c}></rondo-cam></div>` : c.kind === "remind" ? html`<div class="b"><rondo-reminders .hass=${h} @title=${(e: CustomEvent) => (this._pt = { x: e.detail })}></rondo-reminders></div>` : c.kind === "therm" ? html`<div class="b"><rondo-therm-setup .hass=${h} .area=${c.area} @saved=${() => this.back()}></rondo-therm-setup></div>` : c.kind === "trend" ? html`<div class="b"><rondo-trends .hass=${h} .config=${{ ...(c.ids.length === 1 && !c.names ? { entity: c.ids[0] } : { ids: c.ids, names: c.names }), area: c.ids.length === 1 && !c.names ? undefined : c.area }}></rondo-trends></div>` : free ? html`<div class="b"><section>${(c.cards ?? []).length ? c.cards.map((x: Obj) => this.card(one && x.type === one.type && x.layout !== "compact" ? one : x)) : html`<p class="mut">${t("Dieses Fenster ist noch leer. Füge im Editor Karten hinzu.")}</p>`}</section></div>` : this.room(c)}</div>`;
  }
  static styles = [colors, looks, css`
    :host{display:block;height:100%;font-size:14px;--mdc-icon-size:21px;--sheet:#0b0c0e;position:relative;-webkit-user-select:none;user-select:none}:host([look~=oled]){--sheet:#000}:host([look~=theme]){--sheet:linear-gradient(var(--bubble-pop-up-background-color,var(--ha-dialog-surface-background,var(--ha-card-background,transparent))) 0 0),linear-gradient(var(--primary-background-color,#111) 0 0);--edge:color-mix(in srgb,var(--ink) 9%,transparent)}:host([look~=light]){--sheet:#f1f3f6}:host([look~=glass]){--sheet:rgba(14,16,22,.74)}:host([look~=glass-light]){--sheet:rgba(240,245,250,.84)}
    ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}h2,h3,p{margin:0}.mut{color:var(--mut)}
    .veil{position:absolute;inset:0;background:rgba(0,0,0,.55);animation:fade .25s}@keyframes fade{from{opacity:0}}
    .sheet{position:absolute;left:0;right:0;bottom:0;margin:0 auto;width:100%;max-width:var(--ww,600px);translate:var(--wx,0);max-height:92dvh;display:flex;flex-direction:column;background:var(--sheet);border-radius:min(34px,calc(var(--r) + 6px)) min(34px,calc(var(--r) + 6px)) 0 0;box-shadow:inset 0 0 0 1px var(--edge),0 20px 60px rgba(0,0,0,.5);animation:rise .32s cubic-bezier(.2,.85,.2,1);overflow:hidden;container-type:inline-size}@keyframes rise{from{transform:translateY(70px);opacity:0}}
    :host([look^=glass]) .sheet{-webkit-backdrop-filter:blur(34px) saturate(1.4);backdrop-filter:blur(34px) saturate(1.4)}
    /* Im Fenster ist schon alles matt, Kacheln darin brauchen keine eigene Unschärfe */
    :host([look=glass]) .sheet,:host([look=glass-light]) .sheet{--ha-frost-f:none;--ha-ice:off;--ha-card-background:var(--sheet);--ha-card-backdrop-filter:none;--hc-glass-bg:var(--sheet);--hc-glass-filter:none}
    /* Frosted: das Fenster ist dieselbe matte Scheibe wie die Kacheln und scheint durch */
    :host([look~=liquid]){--sheet:linear-gradient(135deg,rgba(255,255,255,.1),transparent 45%),rgba(16,18,24,.55)}:host([look~=liquid]) .sheet{box-shadow:var(--lq-rim)}
    :host([look=glass]){--sheet:rgba(22,24,28,var(--a))}:host([look=glass-light]){--sheet:rgba(255,255,255,max(.45,var(--a)))}:host([look=glass]) .sheet,:host([look=glass-light]) .sheet{-webkit-backdrop-filter:blur(var(--blur));backdrop-filter:blur(var(--blur))}:host([look=glass]) .veil,:host([look=glass-light]) .veil{background:rgba(0,0,0,.2)}
    header{position:relative;display:flex;align-items:center;gap:10px;padding:20px 16px 12px;touch-action:none;flex:none}.grab{position:absolute;left:50%;top:8px;width:38px;height:4px;margin-left:-19px;border-radius:2px;background:var(--line)}
    .sym,.rb{width:42px;height:42px;border-radius:min(21px,var(--r));display:grid;place-items:center;flex:none;background:var(--btn)}.sym{color:var(--sc,var(--or));background:color-mix(in srgb,var(--sc,var(--or)) var(--sym),var(--btn))}
    :host([frost]:not([look^=glass])) .sheet{background:var(--sheen),linear-gradient(color-mix(in srgb,var(--fs) var(--fo,80%),transparent) 0 0);box-shadow:var(--rim),0 20px 60px rgba(0,0,0,.5);-webkit-backdrop-filter:blur(26px) saturate(1.5);backdrop-filter:blur(26px) saturate(1.5)}:host([frost]){--fs:#0f1013}:host([frost][look~=theme]){--fs:var(--primary-background-color,#111)}:host([frost][look=light]){--fs:#f1f3f6}:host([frost][look~=light]){--fo:95%}:host([frost]:not([anim=full]):not([look^=glass])) .sheet,:host([frost][inline]) .sheet,:host([frost][panel]) .sheet{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;background:var(--sheen),linear-gradient(var(--fs) 0 0)!important}:host([look~=mirror]){--sheet:#000!important}
    .tog{width:46px;height:28px;border-radius:14px;background:color-mix(in srgb,var(--ink) 26%,transparent);position:relative;flex:none;margin-right:4px;transition:background .2s}.tog::after{content:"";position:absolute;left:3px;top:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .2s}.tog[aria-checked=true]{background:var(--te)}.tog[aria-checked=true]::after{transform:translateX(18px)}
    .tx{flex:1;min-width:0;line-height:1.3}h2{font-size:19px;font-weight:640;overflow:hidden;mask:var(--fd);-webkit-mask:var(--fd);white-space:nowrap}.tx span{font-size:13px;color:var(--mut)}
    .b{overflow-y:auto;overscroll-behavior:contain;padding:2px 14px calc(22px + env(safe-area-inset-bottom));flex:1;min-height:0}section{display:grid;gap:9px;margin-bottom:16px;grid-template-columns:minmax(0,1fr)}
    .sep{display:flex;align-items:center;gap:9px;padding:4px 4px 0;--mdc-icon-size:19px}.sep h3{font-size:15px;font-weight:620}.sep i{flex:1;height:1.5px;background:var(--line)}.sep span{font-size:13px;color:var(--mut)}.sep .rb{width:36px;height:36px}.rb.pl{background:var(--k);color:#0a0b0d}
    .chips{display:flex;gap:7px;flex-wrap:wrap}.chip{height:38px;border-radius:min(19px,var(--r));padding:0 14px;box-shadow:inset 0 0 0 1.5px var(--line);font-size:13.5px;font-weight:560;display:inline-flex;gap:7px;align-items:center;--mdc-icon-size:17px}.chip:active{background:var(--btn)}.chip:disabled{opacity:.45;cursor:default}
    .tv{column-span:all;margin:0 0 16px}.gone{color:var(--mut);display:flex;gap:6px;align-items:center;justify-content:center;min-height:40px;font-size:13px}
    @media(min-width:760px){.veil+.sheet{bottom:auto;top:50%;transform:translateY(-50%);border-radius:min(34px,calc(var(--r) + 6px));animation:fade .25s}.grab{display:none}header{touch-action:auto}.sheet:has(.cols){max-width:max(var(--ww,0px),900px)}.cols{columns:2;column-gap:18px}.cols section{break-inside:avoid}.sheet.wide{max-width:max(var(--ww,0px),820px);min-height:min(72vh,600px)}}
    :host([inline]){height:auto}:host([inline]) .veil{display:none}:host([inline]) .sheet{position:static;translate:none;transform:none!important;max-height:none;max-width:none;animation:none;border-radius:var(--r);box-shadow:inset 0 0 0 1px var(--edge)}:host([inline]) .cols{columns:1}:host([inline]) .grab{display:none}
    :host([panel]) .veil,:host([panel]) .grab{display:none}:host([panel]) .veil+.sheet{position:static;translate:none;transform:none;max-width:none;height:100%;max-height:none;border-radius:min(34px,calc(var(--r) + 6px));box-shadow:inset 0 0 0 1px var(--edge);animation:none}:host([panel][look~=standard]){--sheet:#121316}:host([panel]) header{touch-action:auto}:host([panel]) .cols{columns:1}
    @container (min-width:720px){:host([panel]) .cols{columns:2;column-gap:18px}}`];
}
