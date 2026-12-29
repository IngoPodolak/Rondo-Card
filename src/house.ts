// Bausteine für die Übersicht: Etagen-Trennlinie, wichtige Meldungen, Strom, Kamera und Auswahl.
import { LitElement, html, css, nothing } from "lit";
import { expand, list, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import * as P from "./plan.ts";
import { iconOf } from "./auto.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks, named } from "./style.ts";
import { openWindow, windowFor } from "./window.ts";
import { board, noDetails } from "./extra.ts";
import { openings, since } from "./trade.ts";
import { Foreign } from "./foreign.ts";
import { history } from "./history.ts";
import { prices } from "./prices.ts";
import { power, shares, strip, tone, watt, ways } from "./power.ts";
import { menuCss, openMenu } from "./menu.ts";

const fire = (el: EventTarget, type: string, detail: any) => el.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
const unit = (h: Hass, id: string) => String(H.attr(h, id).unit_of_measurement ?? "");
const val = (h: Hass, id?: string) => { const v = parseFloat(h.states[id!]?.state); return isNaN(v) ? undefined : v; };
/** Preis in Cent, egal ob der Sensor Euro oder Cent liefert. */
export const cents = (h: Hass, id?: string, v = val(h, id)) => (v === undefined ? undefined : /^(€|EUR|\$|USD|£|GBP|CHF)/i.test(unit(h, id!)) ? v * 100 : v);

// ---------- Etage ----------
export interface Floor { lamps: string[]; on: string[]; open: string[]; total: number }
/** Gezählt wird genauso wie in den Gewerke-Kacheln, damit überall dieselbe Zahl steht. „all“ meint das ganze Haus. */
export function floorOf(h: Hass, floor: string, hide: string[] = []): Floor {
  const at = (area?: string) => floor === "all" || (!!area && h.areas?.[area]?.floor_id === floor);
  const lamps = P.targets(h, "light", hide).filter((x) => at(x.area)).flatMap((x) => x.entities), wins = openings(h, hide).filter((x) => H.dom(x.id) !== "lock" && at(H.areaOf(h, x.id)));
  return { lamps, on: lamps.filter((id) => H.isOn(h, id)), open: wins.filter((x) => x.bad).map((x) => x.id), total: wins.length };
}

// ---------- Meldungen ----------
export interface Alert { id: string; n: string; s: string; i: string; key: string; window?: string; at?: string }
const HAZARD: Obj = { smoke: ["Rauch erkannt", "mdi:smoke-detector-variant-alert"], gas: ["Gas erkannt", "mdi:gas-cylinder"], carbon_monoxide: ["Kohlenmonoxid erkannt", "mdi:molecule-co"], moisture: ["Wasser erkannt", "mdi:water-alert"] };
/** Häufige Kürzel von Saugrobotern und Geräten im Klartext. */
const CODE: Record<string, string> = { empty: "Leer", nearly_empty: "Fast leer", nearlyempty: "Fast leer", low: "Fast leer", low_water: "Frischwasser fast leer", clean_water_tank_low_water: "Frischwasser fast leer", clean_water_tank_not_installed: "Frischwassertank fehlt", dirty_water_tank_full: "Schmutzwassertank voll", dirty_water_tank_not_installed: "Schmutzwassertank fehlt", dirty_water_tank_not_installed_or_full: "Schmutzwassertank voll oder fehlt", dust_bag_full: "Staubbeutel voll", dust_bag_not_installed: "Staubbeutel fehlt", not_inserted: "Nicht eingesetzt", stuck: "Hängt fest", robot_stuck: "Hängt fest", error: "Störung", jammed: "Klemmt", unavailable: "Nicht erreichbar" };
export const plain = (s: string): string => (CODE[s.toLowerCase()] ? t(CODE[s.toLowerCase()]) : s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()));
const BAD: Obj = { lock: ["jammed"], vacuum: ["error"], climate: ["unavailable"], lawn_mower: ["error"], cover: ["unavailable"], alarm_control_panel: ["triggered"] };
/** Trifft eine eingetragene Bedingung zu? Ohne Angabe gilt: an, Störung oder leer. */
export function hits(h: Hass, b: Obj): boolean {
  const s = h.states[b.entity]; if (!s) return false; const v = String(b.attribute ? s.attributes?.[b.attribute] ?? "" : s.state).toLowerCase(), n = parseFloat(v), dead = v === "unavailable" || v === "unknown";
  if (b.below !== undefined || b.above !== undefined) return !isNaN(n) && (b.below === undefined || n < +b.below) && (b.above === undefined || n > +b.above);
  const w = list(b.state)?.flatMap((x) => String(x).split(",")).map((x) => x.trim().toLowerCase()).filter(Boolean); if (w?.length) return w.includes(v); if (b.state_not !== undefined) return !dead && !list(b.state_not)!.map((x) => String(x).toLowerCase()).includes(v);
  return (BAD[H.dom(b.entity)] ?? ["on", "empty", "nearly_empty", "nearlyempty", "low", "problem", "present"]).includes(v);
}
export function alerts(h: Hass, c: Obj): Alert[] {
  const own = (list(c.items) ?? []).map((x) => expand("items", x)).filter((b) => b.entity), dev = (id: string) => h.entities?.[id]?.device_id, seen = new Set(own.flatMap((b) => [b.entity, dev(b.entity)]).filter(Boolean)), hide = new Set<string>(list(c.hide) ?? []), out: Alert[] = [];
  const add = (id: string, n: string, s: string, i: string, w?: string) => out.push({ id, n, s, i, window: w, key: `${id}|${h.states[id].state}|${s}`, at: h.states[id].last_changed });
  for (const b of own) if (hits(h, b)) { const s = h.states[b.entity], a = s.attributes ?? {}, code = a.code ?? a.error ?? (H.dom(b.entity) === "binary_sensor" ? undefined : s.state); add(b.entity, b.name ?? H.label(h, b.entity), b.text ?? (code ? plain(String(code)) : t("Bitte nachsehen")), b.icon ?? iconOf(h, b.entity), b.window); }
  if (String(c.auto) === "false") return out;
  const free = (id: string) => !seen.has(id) && !(dev(id) && seen.has(dev(id))) && !hide.has(id) && !h.entities?.[id]?.hidden && !h.entities?.[id]?.entity_category;
  for (const id of H.ofDom(h, "binary_sensor")) { const z = HAZARD[H.attr(h, id).device_class]; if (z && h.states[id].state === "on" && free(id)) { const a = H.areaOf(h, id); out.unshift({ id, n: t(z[0]), s: [h.areas?.[a]?.name, H.label(h, id)].filter(Boolean).join(", "), i: z[1], key: `${id}|on`, at: h.states[id].last_changed }); } }
  for (const d of ["vacuum", "lawn_mower", "lock", "alarm_control_panel"]) for (const id of H.ofDom(h, d)) if (free(id) && BAD[d].includes(h.states[id].state)) add(id, H.label(h, id), plain(String(H.attr(h, id).error ?? h.states[id].state)), iconOf(h, id));
  // Eine Klima gilt erst nach zwei Minuten als ausgefallen, damit ein Neustart nichts meldet
  const twin = H.cloudTwins(h, H.ofDom(h, "climate")); for (const id of H.ofDom(h, "climate")) if (free(id) && !twin.has(dev(id)) && h.states[id].state === "unavailable" && Date.now() - +new Date(h.states[id].last_changed) > 12e4) add(id, H.label(h, id), t("Ausgefallen, nicht erreichbar"), "mdi:air-conditioner");
  return out;
}
const KEY = "rondo-seen"; const quiet = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } };

export class RondoHouse extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, edit: { type: Boolean }, preview: { type: Boolean }, expanded: { attribute: false }, _open: { state: true }, _all: { state: true }, _q: { state: true }, _ix: { state: true } };
  declare hass: Hass; declare config: Obj; declare edit: boolean; declare preview: boolean; declare expanded?: boolean; declare _open?: boolean; declare _all: boolean; declare _q: string[]; /** Platz der Zeichen im Strombalken, leer heißt: steht vor dem Text */ declare _ix: string;
  private fx = new Foreign(() => this.requestUpdate()); private force = false; private at = 0; private tm: any;
  constructor() { super(); this._ix = ""; this._all = false; this._q = quiet(); }
  private upd = () => { this.force = true; this.requestUpdate(); };
  connectedCallback() { super.connectedCallback(); settings.addEventListener("change", this.upd); history.addEventListener("change", this.upd); prices.addEventListener("change", this.upd); this.tm = setInterval(this.upd, 6e4); }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.upd); history.removeEventListener("change", this.upd); prices.removeEventListener("change", this.upd); clearInterval(this.tm); this.ro?.disconnect(); this.ro = undefined; }
  private get mode(): string { const c = this.config; return c.kind === "section" ? "floor" : c.kind ?? H.dom(c.entity); }
  /** Nur neu zeichnen, wenn sich etwas ändert, das hier auch zu sehen ist. */
  shouldUpdate(ch: Map<string, any>) {
    const h = this.hass, o = ch.get("hass"); if (this.config && this.mode === "camera") this.fx.update(h);
    if (this.force) { this.force = false; return true; } if (!h || !o || ch.size !== 1 || h.demo) return true;
    if ((["locale", "themes", "entities", "areas", "floors"] as const).some((k) => (o as any)[k] !== (h as any)[k])) return true;
    const c = this.config, l = H.changed(o, h), m = this.mode, ids = m === "floor" ? [c.power] : m === "alerts" ? (list(c.items) ?? []).map((x) => (typeof x === "string" ? x : x.entity)) : m === "energy" ? [c.power, c.price, c.energy, c.cost, c.solar, c.grid, c.battery, c.soc, ...(list(c.floors) ?? []).map((x) => x.entity ?? x)] : [c.entity], d = m === "floor" ? ["light", "cover"] : m === "alerts" ? ["vacuum", "lock", "climate", "lawn_mower", "alarm_control_panel"] : [];
    return l.some((id) => ids.includes(id) || d.includes(H.dom(id)) || (m === "floor" && H.isWindow(h, id)) || (m === "alerts" && H.dom(id) === "binary_sensor" && H.attr(h, id).device_class in HAZARD));
  }
  willUpdate() { if (!this.hass) return; setLang(this.hass); applyLook(this, this.hass); }
  /** Ohne Meldung verschwindet die Karte ganz, damit im Raster keine Lücke bleibt. */
  updated() { if (this.config?.kind === "energy") return this.place(); if (this.config?.kind !== "alerts") return; const off = !this.edit && !this.preview && !this.at, host = (this.getRootNode() as ShadowRoot).host as HTMLElement; if (host && host.hidden !== off) { host.hidden = off; fire(host, "card-visibility-changed", { value: !off }); } }
  private win(c: Obj) { if (!this.edit) openWindow(this, c, this.hass); }
  private go(id?: string, w?: string) { if (this.edit) return; if (w && board.open(w)) return; if (!id) return; if (windowFor(this.hass, { entity: id })) return this.win({ entity: id }); if (this.hass.demo) return noDetails(this, new Event("x")); fire(this, "hass-more-info", { entityId: id }); }

  // ---------- Etagen-Trennlinie ----------
  private floor() {
    const h = this.hass, c = this.config, f = h.floors?.[c.floor], F = floorOf(h, c.floor, list(c.hide) ?? []), ic = expand("icon", c.icon), w = c.power ? watt(h, c.power) : undefined, n = F.on.length, o = F.open.length, name = c.name ?? f?.name ?? t("Haus");
    const icon = ic.icon ?? f?.icon ?? (c.floor === "all" || !f ? "mdi:home" : f.level < 0 ? "mdi:home-floor-negative-1" : f.level > 3 || f.level == null ? "mdi:layers" : `mdi:home-floor-${f.level}`);
    const b = (on: boolean, i: string, txt: string, l: string, run: () => void) => html`<button class="ch ${on ? "on" : ""}" aria-label=${l} title=${l} @click=${(e: Event) => { e.stopPropagation(); run(); }}><ha-icon .icon=${i}></ha-icon><span>${txt}</span></button>`;
    return html`<div class="sep"><ha-icon .icon=${icon} style="color:${named(ic.color) ?? "inherit"}"></ha-icon><h2>${name}</h2><i></i>
      ${F.lamps.length ? b(n > 0, n ? "mdi:lightbulb" : "mdi:lightbulb-outline", String(n), `${name}: ${n} ${t(n === 1 ? "Lampe an" : "Lampen an")}`, () => this.win({ kind: "tradewin", trade: "light", floor: c.floor, hide: c.hide })) : nothing}
      ${F.total ? b(o > 0, o ? "mdi:window-open-variant" : "mdi:window-closed-variant", String(o), `${name}: ${o} ${t("offen")}`, () => this.win({ kind: "tradewin", trade: "open", floor: c.floor, hide: c.hide })) : nothing}
      ${c.power ? b(false, "mdi:flash", power(w), `${name}: ${power(w)}`, () => this.go(c.power, c.window)) : nothing}</div>`;
  }

  // ---------- Wichtige Meldungen ----------
  private alerts() {
    const h = this.hass, every = alerts(h, this.config), l = every.filter((x) => !this._q.includes(x.key)), show = this._all ? l : l.slice(0, 3); this.at = l.length;
    if (!l.length) return this.edit || this.preview ? html`<div class="al"><div class="t ok"><span class="sym" style="--c:var(--gr)"><ha-icon icon="mdi:check-circle-outline"></ha-icon></span><span class="tx"><b>${t("Alles in Ordnung")}</b><span>${t("Die Karte erscheint nur, wenn es etwas zu melden gibt")}</span></span></div></div>` : nothing;
    const hush = (x: Alert) => { this._q = [...quiet().filter((k) => every.some((y) => y.key === k)), x.key]; try { localStorage.setItem(KEY, JSON.stringify(this._q)); } catch { /* nur für jetzt */ } };
    return html`<div class="al" role="alert">${show.map((x) => html`<div class="t re"><button class="hit" @click=${() => this.go(x.id, x.window)}><span class="sym"><ha-icon .icon=${x.i}></ha-icon></span><span class="tx"><b>${x.n}</b><span>${[x.s, since(x.at)].filter(Boolean).join(", ")}</span></span></button><button class="rb" aria-label="${x.n}: ${t("Ausblenden, bis sich etwas ändert")}" title=${t("Ausblenden, bis sich etwas ändert")} @click=${() => !this.edit && hush(x)}><ha-icon icon="mdi:close"></ha-icon></button></div>`)}${l.length > 3 ? html`<button class="more" @click=${() => (this._all = !this._all)}>${this._all ? t("Weniger zeigen") : t("Noch {0} Meldungen").replace("{0}", String(l.length - 3))}</button>` : nothing}</div>`;
  }

  // ---------- Strom ----------
  private energy() {
    const h = this.hass, c = this.config, w = watt(h, c.power), big = this._open ?? (c.size === "large" || c.start === "open" || !!this.expanded), P = prices.all(h, c), now = Date.now(), cur = [...P].reverse().find((q) => q[0] <= now)?.[1], ct = cents(h, c.price) ?? cur, d0 = new Date(now); d0.setHours(0, 0, 0, 0);
    const day = P.filter((q) => q[0] >= +d0), V = day.map((q) => q[1]), lo = Math.min(...V, ct ?? Infinity), hi = Math.max(...V, ct ?? -Infinity), kwh = val(h, c.energy), eur = val(h, c.cost);
    const day0 = kwh === undefined ? "" : `, ${t("heute")} ${num(kwh, 1)} kWh`, line = html`${power(w)}${day0}${eur === undefined ? nothing : html`<s>, ${day0 ? "" : `${t("heute")} `}${num(eur, 2)} €</s>`}`;
    const L = c.flow === "bars" ? shares(ways(h, c)) : [], thin = strip(c), sum = L.reduce((n, x) => n + x.p, 0), at = this._ix.split(",");
    const inl = thin ? [] : L.filter((_, i) => at[i] === "-"), seg = L.length ? html`<div class="fl ${thin ? "thin" : ""}" aria-hidden="true">${L.map((x) => html`<i style="flex:${x.p / sum} 1 0;background:${x.c}"></i>`)}${thin ? nothing : L.map((x, i) => (at[i] && at[i] !== "-" ? html`<ha-icon style="left:${at[i]}px" .icon=${x.i}></ha-icon>` : nothing))}</div>` : nothing;
    return html`<div class="t en" style="--c:var(--ye)"><div class="hd ${L.length ? (thin ? "ln" : "full") : ""}">${seg}<button class="sym" aria-label="${c.name ?? t("Strom")}: ${t("Öffnen")}" @click=${() => this.go(c.power, c.window)}><ha-icon .icon=${expand("icon", c.icon).icon ?? "mdi:lightning-bolt"}></ha-icon></button><button class="tx" aria-expanded=${big} @click=${() => { if (!this.edit && c.size !== "large") this._open = !big; }}><b>${c.name ?? t("Strom")}</b><span>${inl.map((x) => html`<ha-icon class="in" .icon=${x.i}></ha-icon>`)}<u>${line}</u></span></button>
      ${!big && !L.length && V.length > 2 ? this.spark(day, now) : nothing}${ct === undefined ? nothing : html`<button class="pr" style="--k:${tone(ct, lo, hi)}" aria-label="${t("Strompreis")} ${num(ct, 1)} ct" @click=${() => this.go(c.price)}>${num(ct, ct < 10 ? 1 : 0)} ct</button>`}</div>
      ${big ? html`<div class="mo"><rondo-power .hass=${h} .config=${c} ?edit=${this.edit} @rondo-open=${(e: CustomEvent) => { e.stopPropagation(); this.go(e.detail); }}></rondo-power></div>` : nothing}</div>`;
  }
  /** Kleine Preiskurve mit Vorschau, der Punkt steht auf jetzt. */
  private spark(p: [number, number][], now: number) {
    const v = p.map((q) => q[1]), lo = Math.min(...v), hi = Math.max(...v), a = p[0][0], w = p[p.length - 1][0] - a || 1, n = Math.max(1, Math.floor(p.length / 48)), X = (x: number) => ((x - a) / w) * 70 + 3, Y = (y: number) => 24 - ((y - lo) / Math.max(1, hi - lo)) * 20, k = Math.max(0, p.findLastIndex((q) => q[0] <= now));
    return html`<svg class="sp" width="76" height="28" viewBox="0 0 76 28" aria-hidden="true"><defs><linearGradient id="pg" gradientUnits="userSpaceOnUse" x1="0" y1="24" x2="0" y2="4"><stop offset="0" stop-color="var(--gr)"/><stop offset=".5" stop-color="var(--ye)"/><stop offset="1" stop-color="var(--re)"/></linearGradient></defs><path d="M${p.filter((_, i) => i % n === 0 || i === p.length - 1).map((q) => `${X(q[0]).toFixed(1)} ${Y(q[1]).toFixed(1)}`).join("L")}" fill="none" stroke="url(#pg)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx=${X(p[k][0]).toFixed(1)} cy=${Y(p[k][1]).toFixed(1)} r="3.4" fill="var(--ink)"/></svg>`;
  }

  // ---------- Kamera ----------
  private camera() {
    const h = this.hass, c = this.config, id = c.entity, dead = H.dead(h, id), el = dead ? undefined : this.fx.get({ type: "picture-entity", entity: id, camera_view: c.live === false ? "auto" : "live", show_name: false, show_state: false, tap_action: { action: "none" }, hold_action: { action: "none" } }, h);
    const full = () => { const v = this.renderRoot.querySelector<HTMLElement>(".cam"); if (document.fullscreenElement) document.exitFullscreen(); else v?.requestFullscreen?.().catch(() => this.go(id)); };
    return html`<div class="cam"><button class="pic" aria-label="${c.name ?? H.label(h, id)}: ${t("Öffnen")}" @click=${() => this.go(id)}>${dead ? html`<span class="mut"><ha-icon icon="mdi:camera-off"></ha-icon>${t("Nicht erreichbar")}</span>` : el}</button><span class="nm">${c.name ?? H.label(h, id)}</span><button class="rb" aria-label=${t("Vollbild")} title=${t("Vollbild")} @click=${full}><ha-icon icon="mdi:fullscreen"></ha-icon></button></div>`;
  }
  // ---------- Auswahl ----------
  private select() {
    const h = this.hass, c = this.config, id = c.entity, s = h.states[id], o: string[] = H.attr(h, id).options ?? [], say = (v: string) => (["unknown", "unavailable", ""].includes(v) ? "" : h.formatEntityState?.(s, v) ?? v), n = c.name ?? H.label(h, id);
    return html`<div class="t" style="--c:var(--bl)"><button class="hd" aria-haspopup="menu" aria-label="${n}: ${t("Auswählen")}" ?disabled=${!o.length} @click=${(e: Event) => !this.edit && openMenu(this.renderRoot as ShadowRoot, e.currentTarget as HTMLElement, n, o.map((v) => ({ v, n: say(v) })), s?.state, (v) => h.callService(H.dom(id), "select_option", { entity_id: id, option: v }))}><span class="sym"><ha-icon .icon=${expand("icon", c.icon).icon ?? iconOf(h, id)}></ha-icon></span><span class="tx"><b>${n}</b><span>${s ? say(s.state) || t("Auswählen") : t("Nicht gefunden")}</span></span><span class="rb"><ha-icon icon="mdi:chevron-down"></ha-icon></span></button></div>`;
  }
  private ro?: ResizeObserver;
  /** Zeichen sitzen in ihrem Abschnitt zwischen Text und Preis. Ist dort kein Platz, stehen sie vor dem Text. */
  private place() {
    const hd = this.renderRoot.querySelector<HTMLElement>(".hd.full"); if (!hd) return; if (!this.ro) { this.ro = new ResizeObserver(() => this.place()); this.ro.observe(this); }
    const B = hd.getBoundingClientRect(), k = B.width / (hd.offsetWidth || 1) || 1, W = B.width / k; if (!W) return; const X = (v: number) => (v - B.left) / k, r = document.createRange(), width = (q: string) => { const e = hd.querySelector(q); if (!e) return 0; r.selectNodeContents(e); return r.getBoundingClientRect().width / k; };
    const tx = X(hd.querySelector(".tx b")!.getBoundingClientRect().left), S = [...hd.querySelectorAll<HTMLElement>(".fl i")].map((e) => parseFloat(e.style.flexGrow)), pr = hd.querySelector(".pr"), stop = (pr ? X(pr.getBoundingClientRect().left) : W) - 4; let out: string[] = [], n = 0;
    for (let pass = 0; pass <= S.length; pass++) { const from = tx + Math.max(width(".tx b"), width(".tx u") + n * 18) + 6; let a = 0; out = S.map((s) => { const lo = Math.max(from, a * W + 2), hi = Math.min(stop, (a += s) * W - 2); return hi - lo >= 22 ? String(Math.round((lo + hi) / 2)) : "-"; }); const m = out.filter((x) => x === "-").length; if (m === n) break; n = m; }
    const v = out.join(","); if (v !== this._ix) this._ix = v;
  }
  render() { const h = this.hass, c = this.config; if (!h || !c) return nothing; const m = this.mode; return m === "floor" ? this.floor() : m === "alerts" ? this.alerts() : m === "energy" ? this.energy() : m === "camera" ? this.camera() : this.select(); }
  static styles = [colors, looks, menuCss, css`:host{display:block;font-size:14px;--mdc-icon-size:20px;-webkit-user-select:none;user-select:none;container-type:inline-size}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}
    .sep{display:flex;align-items:center;gap:8px;min-height:50px;padding:0 4px;--mdc-icon-size:22px}.sep h2{margin:0;font-size:16px;font-weight:620;white-space:nowrap;overflow:hidden;min-width:0;flex:0 1 auto}.sep i{flex:1;min-width:8px;height:1.5px;background:var(--line)}
    .ch{height:36px;padding:0 6px;border-radius:min(18px,var(--r));display:inline-flex;align-items:center;gap:5px;font-size:13.5px;font-weight:600;font-variant-numeric:tabular-nums;--mdc-icon-size:18px;flex:none;white-space:nowrap;color:var(--ink);opacity:.78;transition:transform .12s,opacity .2s}.ch.on{opacity:1}.ch:active,.rb:active,.pr:active{transform:scale(.94)}
    :host([look^=glass]) .sep{padding:0 7px 0 14px;border-radius:var(--r);background:var(--card);-webkit-backdrop-filter:var(--ha-frost-f,blur(var(--blur)));backdrop-filter:var(--ha-frost-f,blur(var(--blur)))}:host([look~=liquid]) .sep{background:var(--lq-face);box-shadow:var(--lq-rim);text-shadow:var(--lq-ink);-webkit-backdrop-filter:var(--lq-blur);backdrop-filter:var(--lq-blur)}
    @container (max-width:300px){.sep h2{font-size:14.5px}.ch{padding:0 4px}}
    .t{border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);overflow:hidden}.hd,.hit{display:flex;align-items:center;gap:6px;height:50px;padding:0 6px;width:100%}.sym{width:38px;height:38px;border-radius:min(19px,var(--r));display:grid;place-items:center;color:var(--c);background:color-mix(in srgb,var(--c) var(--sym),var(--btn));flex:none;--mdc-icon-size:22px}.tx{flex:1;min-width:0;text-align:left;padding-left:5px;line-height:1.28}.tx b,.tx span{display:block;white-space:nowrap;overflow:hidden;mask:var(--fd);-webkit-mask:var(--fd)}.tx b{font-weight:600;font-size:13px}.tx span{font-size:12px;color:color-mix(in srgb,var(--ink) 90%,transparent)}
    .rb{width:36px;height:36px;border-radius:min(18px,var(--r));background:var(--btn);display:grid;place-items:center;flex:none;transition:transform .12s}
    .al{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:7px}.al .t{display:flex;align-items:center;padding-right:7px}.hit{flex:1;min-width:0}.t.re{background:#c8332f!important;box-shadow:none!important;color:#fff;--ink:#fff;text-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}.re .sym{background:#fff!important;color:#c8332f!important}.re .rb{background:rgba(0,0,0,.2)!important;box-shadow:none!important}.re .tx b{font-weight:680!important}.more{grid-column:1/-1;height:34px;text-align:center;font-size:13px;font-weight:580;color:var(--mut)}
    :host([look~=oled]) .t.re{background:#a51f1d!important}:host([look~=oled]) .re .sym{color:#a51f1d!important}:host([look~=mirror]) .t.re{background:#000!important;box-shadow:inset 0 0 0 1.5px var(--re)!important}:host([look~=mirror]) .re .sym{background:none!important;color:var(--re)!important}:host([look~=mirror]) .re .tx b{color:var(--re)}
    .pr{height:36px;min-width:52px;padding:0 12px;border-radius:min(18px,var(--r));background:var(--k);color:#0a0b0d;font-weight:680;font-size:13px;flex:none;text-shadow:none}:host([look~=mirror]) .pr{background:none;color:var(--k);box-shadow:inset 0 0 0 1.5px var(--k)}.sp{flex:none}@container (max-width:330px){.sp{display:none}}
    .en .hd{position:relative;border-radius:min(25px,var(--r));overflow:hidden}.fl{position:absolute;inset:0;display:flex;color:#0a0b0d;--mdc-icon-size:18px}.fl i{min-width:0;transition:flex .4s}.fl ha-icon{position:absolute;top:50%;transform:translate(-50%,-50%)}.fl.thin{top:auto;height:5px}.hd>:not(.fl){position:relative}.tx :is(u,s){text-decoration:none}@container (max-width:350px){.full .tx s{display:none}}.in{display:inline-grid!important;vertical-align:-3px;margin-right:3px;--mdc-icon-size:15px}
    .full{--ink:#0a0b0d;color:#0a0b0d;text-shadow:none}.full .sym{background:rgba(0,0,0,.17)!important;color:#0a0b0d!important;box-shadow:none!important}.full .pr{box-shadow:0 0 0 2px rgba(10,11,13,.3)}.full .tx span{font-weight:520}
    /* Flüssiges Glas: Die Farben sind durchscheinend und liegen unter der Lichtkante */
    :host([look~=liquid]) .full{--ink:#fff;color:#fff;text-shadow:var(--lq-ink)}:host([look~=liquid]) .full .fl{color:#fff}:host([look~=liquid]) .full .fl i{opacity:.66}:host([look~=liquid]) .full .sym{background:rgba(0,0,0,.26)!important;color:#fff!important}:host([look~=liquid]) .full::after{content:"";position:absolute!important;inset:0;border-radius:inherit;box-shadow:var(--lq-rim);pointer-events:none}:host([look~=liquid]) .t.re{background:color-mix(in srgb,#d3231f 66%,transparent)!important;box-shadow:var(--lq-rim)!important;-webkit-backdrop-filter:var(--lq-blur)!important;backdrop-filter:var(--lq-blur)!important}
    .mo{padding:4px 10px 11px;animation:in .22s}@keyframes in{from{opacity:0;transform:translateY(-8px)}}.mut{color:var(--mut);text-align:center;font-size:13px}
    .cam{position:relative;border-radius:min(26px,var(--r));overflow:hidden;background:#000;--ha-card-border-width:0;--ha-card-box-shadow:none;--ha-card-border-radius:0}.pic{display:block;width:100%;min-height:150px}.pic .mut{display:grid;place-items:center;gap:6px;min-height:170px;place-content:center;--mdc-icon-size:30px;color:#a2a5ad}.cam .rb{position:absolute;right:8px;bottom:8px;background:rgba(10,11,13,.62);color:#fff}.nm{position:absolute;left:8px;bottom:8px;height:36px;padding:0 14px;border-radius:18px;background:rgba(10,11,13,.62);color:#fff;font-size:13px;font-weight:600;display:grid;place-items:center;pointer-events:none}.cam:fullscreen{border-radius:0;display:grid;align-content:center}
    .hd:disabled{cursor:default;opacity:.6}`];
}
