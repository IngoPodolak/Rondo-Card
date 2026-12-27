// Wert-Kacheln: ein Messwert mit Kurve über die ganze Breite, ein Zeitpunkt, ein Akku, ein Text oder mehrere Werte in einer Kachel.
import { LitElement, html, svg, css, nothing } from "lit";
import { expand, list, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { iconOf } from "./auto.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks, named } from "./style.ts";
import { curve, type Pt } from "./chart.ts";
import { history } from "./history.ts";
import { records, canTrend } from "./trends.ts";
import { hourly } from "./prices.ts";
import { drift, extremes } from "./runs.ts";
import { Press } from "./press.ts";
import { openWindow } from "./window.ts";

const fire = (el: EventTarget, type: string, detail: any) => el.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
export type Sort = "num" | "bat" | "time" | "text";
const COL: Record<string, string> = { temperature: "var(--or)", humidity: "var(--bl)", moisture: "var(--bl)", power: "var(--ye)", energy: "var(--ye)", current: "var(--ye)", voltage: "var(--ye)", carbon_dioxide: "var(--gr)", illuminance: "var(--ye)", battery: "var(--gr)", timestamp: "var(--te)", date: "var(--te)", signal_strength: "var(--pu)", monetary: "var(--gr)", water: "var(--bl)", gas: "var(--or)", pressure: "var(--pu)" };
const val = (h: Hass, id: string) => parseFloat(h.states[id]?.state), unit = (h: Hass, id: string) => String(H.attr(h, id).unit_of_measurement ?? "");
/** Was für ein Wert ist das? */
export function sortOf(h: Hass, id: string): Sort {
  const a = H.attr(h, id), s = h.states[id]?.state; if (["timestamp", "date"].includes(a.device_class)) return "time"; if (a.device_class === "battery" && !isNaN(parseFloat(s))) return "bat";
  return a.device_class !== "enum" && (a.state_class || a.unit_of_measurement) && (!isNaN(parseFloat(s)) || H.dead(h, id)) ? "num" : "text";
}
export const charge = (v: number) => (v <= 15 ? "var(--re)" : v <= 35 ? "var(--ye)" : "var(--gr)");
/** „vor 2 Stunden“, „in 3 Tagen“ */
export function ago(h: Hass, d: Date, now = Date.now()): string {
  const s = (+d - now) / 1000, F = new Intl.RelativeTimeFormat(h.locale?.language ?? "de", { numeric: "auto" }), a = Math.abs(s); return a < 45 ? t("gerade eben") : a < 3600 ? F.format(Math.round(s / 60), "minute") : a < 86400 ? F.format(Math.round(s / 3600), "hour") : a < 86400 * 45 ? F.format(Math.round(s / 86400), "day") : F.format(Math.round(s / 2592000), "month");
}
export const clock = (h: Hass, d: Date): string => { const n = new Date(), l = h.locale?.language ?? "de", k = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) / 864e5), w = d.toLocaleTimeString(l, { hour: "2-digit", minute: "2-digit" }); return `${k === 0 ? t("heute") : k === 1 ? t("morgen") : k === -1 ? t("gestern") : d.toLocaleDateString(l, { day: "numeric", month: "short", ...(Math.abs(k) > 300 ? { year: "numeric" } : {}) })}, ${w}${l.startsWith("de") ? " Uhr" : ""}`; };
/** Für „seit“ und „voll um“: heute genügt die Uhrzeit. */
export const brief = (h: Hass, d: Date): string => { const s = clock(h, d), k = `${t("heute")}, `; return s.startsWith(k) ? s.slice(k.length) : s; };
/** Verbrauch seit Mitternacht aus der Leistungskurve, in kWh. */
export function today(p: Pt[], watt: boolean, to = Date.now()): number | undefined { const d = new Date(to); d.setHours(0, 0, 0, 0); if (!p.length) return undefined; const v = hourly(p, +d, 24, to); return v.reduce<number>((s, x, i) => s + (x === undefined ? 0 : x * Math.min(1, Math.max(0, (to - (+d + i * 36e5)) / 36e5))), 0) / (watt ? 1000 : 1); }
/** Mehrere Verbraucher werden zur Rangliste, alles andere zu gemeinsamen Kurven. */
export const ranked = (h: Hass, ids: string[], mode?: string) => (mode === "bars" ? true : mode === "lines" ? false : ids.length > 0 && ids.every((id) => ["power", "energy"].includes(H.attr(h, id).device_class)));

export class RondoValue extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, edit: { type: Boolean }, room: { attribute: false }, expanded: { attribute: false }, _open: { state: true } };
  declare hass: Hass; declare config: Obj; declare edit: boolean; declare room?: string; declare expanded?: boolean; declare _open?: boolean; private force = false; private tm: any; private gid = "v" + Math.random().toString(36).slice(2, 8);
  private sym = new Press((k) => this.act(this.own(expand("icon", this.config.icon)[k], `symg_${k}`)), () => this.edit); private body = new Press((k) => this.act(this.own(this.config[k], `tile_${k}`)), () => this.edit);
  private upd = () => { this.force = true; this.requestUpdate(); };
  connectedCallback() { super.connectedCallback(); for (const s of [settings, history, records]) s.addEventListener("change", this.upd); this.tm = setInterval(this.upd, 6e4); }
  disconnectedCallback() { super.disconnectedCallback(); for (const s of [settings, history, records]) s.removeEventListener("change", this.upd); clearInterval(this.tm); }
  private get ids(): string[] { const c = this.config; return c.kind === "values" ? ((list(c.items) ?? []) as any[]).map((x) => (typeof x === "string" ? x : x.entity)).filter((id) => id && this.hass.states[id]) : [c.entity]; }
  shouldUpdate(ch: Map<string, any>) { const h = this.hass, o = ch.get("hass"); if (this.force) { this.force = false; return true; } if (!h || !this.config || !o || ch.size !== 1 || h.demo) return true; return o.locale !== h.locale || o.themes !== h.themes || o.entities !== h.entities || this.ids.some((id) => o.states[id] !== h.states[id]); }
  willUpdate() { if (!this.hass) return; setLang(this.hass); applyLook(this, this.hass); }
  private own(v: any, k: string) { return !v || v === "global" ? settings.all[k] : v; }
  private get big() { const c = this.config; return !!(this.expanded ?? this._open ?? (c.size === "large" || c.start === "open")); }
  private act(a: any) {
    const c = this.config; if (a === "none") return; if (a === "details" && c.entity) return fire(this, "hass-more-info", { entityId: c.entity });
    if (a === "grow" && c.size !== "square") { if (c.size !== "large") this._open = !this.big; return; }
    if (c.kind === "values") return openWindow(this, { kind: "trend", ids: this.ids, name: c.name ?? t("Werte") }, this.hass);
    if (canTrend(this.hass, { entity: c.entity })) return openWindow(this, { entity: c.entity, name: c.name, icon: c.icon }, this.hass); fire(this, "hass-more-info", { entityId: c.entity });
  }
  private get label() { const c = this.config, h = this.hass; return c.name ?? (this.room ? H.short(h, c.entity, this.room) : H.label(h, c.entity)); }
  private text(id: string) { const h = this.hass, s = h.states[id]; return H.dead(h, id) ? t("Nicht erreichbar") : h.formatEntityState?.(s) ?? `${s.state} ${unit(h, id)}`.trim(); }
  /** Kurve über die ganze Kachel, mit Farbverlauf darunter. */
  private wave(p: Pt[], c: string, top: number) {
    const x = extremes(p); if (!x || p.length < 2) return nothing; const a = p[0][0], w = p[p.length - 1][0] - a || 1, r = x.hi[1] - x.lo[1], flat = r < 1e-9, d = curve(p.map((q) => [((q[0] - a) / w) * 300, flat ? 60 : 94 - ((q[1] - x.lo[1]) / r) * (94 - top)] as Pt));
    return html`<svg class="wv" viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id=${this.gid} x2="0" y2="1"><stop offset="0" stop-color=${c} stop-opacity=".5"/><stop offset="1" stop-color=${c} stop-opacity="0"/></linearGradient></defs>${svg`<path d="${d}V100H0Z" fill="url(#${this.gid})"/><path d=${d} fill="none" stroke=${c} stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>`}</svg>`;
  }
  private edge(p: Pt[], u: string) { const x = extremes(p); if (!x || x.hi[1] === x.lo[1]) return nothing; const f = (v: number) => num(v, Math.abs(x.hi[1]) >= 100 ? 0 : 1, 0) + (u.startsWith("°") ? "°" : ""); return html`<span class="hl" aria-label="${t("Höchster")} ${f(x.hi[1])}, ${t("Tiefster")} ${f(x.lo[1])}"><span>▲ ${f(x.hi[1])}</span><span>▼ ${f(x.lo[1])}</span></span>`; }
  private line(id: string, so: Sort, p: Pt[]): string {
    const h = this.hass, s = h.states[id], a = H.attr(h, id), d = new Date(s?.state); if (H.dead(h, id)) return t("Nicht erreichbar");
    if (so === "time") return isNaN(+d) ? t("Unbekannt") : clock(h, d); if (so === "text") return `${this.text(id)}${s.last_changed ? `, ${ago(h, new Date(s.last_changed))}` : ""}`;
    const dc = a.device_class, more = dc === "power" ? today(p, unit(h, id) !== "kW") : undefined, g = so === "num" && ["temperature", "humidity", "carbon_dioxide", "pressure"].includes(dc) ? drift(p, Date.now(), dc === "temperature" ? 0.3 : dc === "carbon_dioxide" ? 60 : dc === "pressure" ? 0.7 : 3) : 0;
    return [this.text(id), more === undefined ? "" : `${t("heute")} ${num(more, more >= 10 ? 0 : 1)} kWh`, g ? t(g > 0 ? "steigt" : "fällt") : ""].filter(Boolean).join(", ");
  }
  private one() {
    const h = this.hass, c = this.config, id = c.entity, so = sortOf(h, id), dead = H.dead(h, id), v = val(h, id), ic = expand("icon", c.icon), dc = H.attr(h, id).device_class, p = so === "num" && !dead ? history.get(h, id, 24) ?? [] : [], col = dead ? "var(--mut)" : named(ic.color) ?? (so === "bat" ? charge(v) : COL[dc] ?? (so === "text" ? "var(--pu)" : "var(--te)")), icon = ic.icon ?? (so === "time" ? "mdi:clock-outline" : iconOf(h, id)), u = unit(h, id), n = this.label, L = this.line(id, so, p);
    if (c.size === "square") return html`<button class="q ${dead ? "gone" : ""}" style="--c:${col}" aria-label="${n}, ${L}" @pointerdown=${this.body.down} @click=${this.body.click} @contextmenu=${this.body.menu}>${this.wave(p, col, 8)}<span class="q1"><span class="sym"><ha-icon .icon=${icon}></ha-icon></span><small>${n}</small>${this.edge(p, u)}</span><span class="bv">${dead ? "–" : so === "num" || so === "bat" ? html`${num(v, Math.abs(v) >= 100 ? 0 : 1, 0)}<em>${u}</em>` : so === "time" ? ago(h, new Date(h.states[id].state)) : this.text(id)}</span></button>`;
    const open = this.big && !dead, more = so === "text" || canTrend(h, { entity: id }), d = new Date(h.states[id]?.state);
    return html`<div class="t ${open ? "open" : ""} ${dead ? "gone" : ""}" style="--c:${col}"><div class="r">${open ? nothing : so === "bat" && !dead ? html`<div class="f" style="width:${Math.min(100, Math.max(0, v))}%"></div>` : html`<div class="wb">${this.wave(p, col, 14)}</div>`}
      <button class="sym" aria-label="${n}: ${t("Öffnen")}" @pointerdown=${this.sym.down} @click=${this.sym.click} @contextmenu=${this.sym.menu}><ha-icon .icon=${icon}></ha-icon></button><button class="tx" aria-expanded=${more ? open : nothing} aria-label="${n}, ${L}" @pointerdown=${this.body.down} @click=${this.body.click} @contextmenu=${this.body.menu}><b>${n}</b><span>${L}</span></button>${open ? nothing : so === "time" && !dead && !isNaN(+d) ? html`<span class="va">${ago(h, d)}</span>` : this.edge(p, u)}</div>
      ${open ? html`<div class="mo">${so === "bat" ? html`<div class="bat" role="img" aria-label=${L}><i style="width:${Math.min(100, Math.max(0, v))}%"></i><b>${num(v, 0)} %</b></div>` : nothing}${so === "text" || so === "time" ? this.past(id) : html`<rondo-trends .hass=${h} .config=${{ entity: id }}></rondo-trends>`}</div>` : nothing}</div>`;
  }
  /** Letzte Änderungen eines Textes. */
  private past(id: string) {
    const h = this.hass, r = records.get(h, [id], 168)?.[id]; if (!r) return html`<p class="mut">${t("Verlauf wird geladen …")}</p>`; const l = r.filter((x, i) => !["unavailable", "unknown", ""].includes(x.s) && x.s !== r[i - 1]?.s).slice(-8).reverse(); if (!l.length) return html`<p class="mut">${t("Kein Verlauf vorhanden")}</p>`;
    return html`<div class="ps">${l.map((x) => html`<div><small>${clock(h, new Date(x.t))}</small><i></i><b>${h.formatEntityState?.(h.states[id], x.s) ?? x.s}</b></div>`)}</div>`;
  }
  /** Mehrere Werte: Verbraucher als Rangliste, sonst Kurven zum Vergleichen. */
  private multi() {
    const h = this.hass, c = this.config, ids = this.ids, live = ids.filter((id) => !H.dead(h, id) && !isNaN(val(h, id))), bars = ranked(h, ids, c.mode), ic = expand("icon", c.icon), n = c.name ?? t("Werte"), open = this.big; if (!ids.length) return html`<div class="t" style="--c:var(--mut)"><div class="r"><span class="sym"><ha-icon icon="mdi:format-list-numbered"></ha-icon></span><span class="tx"><b>${n}</b><span>${t("Noch keine Werte gewählt")}</span></span></div></div>`;
    const W = (id: string) => val(h, id) * (/^k/.test(unit(h, id)) ? 1000 : 1), u = unit(h, live[0] ?? ids[0]), L = [...live].sort((a, b) => W(b) - W(a)), sum = L.reduce((s, id) => s + W(id), 0), energy = /Wh/.test(u), big = sum >= 1000, all = bars ? `${num(big ? sum / 1000 : sum, big ? 2 : energy ? 1 : 0, 0)} ${big ? "k" : ""}${energy ? "Wh" : u.replace(/^k/, "")}, ${live.length} ${t(live.length === 1 ? "Gerät" : "Geräte")}` : live.length ? `${num(W(L[L.length - 1]), 1)} ${t("bis")} ${num(W(L[0]), 1)} ${u}` : t("Nicht erreichbar"), max = Math.max(1, W(L[0] ?? ids[0]) || 1), col = named(ic.color) ?? (COL[H.attr(h, ids[0]).device_class] ?? "var(--te)"), own = Object.fromEntries(((list(c.items) ?? []) as any[]).filter((x) => x?.entity && x.name).map((x) => [x.entity, x.name])), nm0 = (id: string) => (own[id] ?? c.names?.[id] ?? (this.room ? H.short(h, id, this.room) : H.label(h, id))).replace(/\s+(Leistung|Power|Verbrauch|Temperatur|Temperature)$/i, ""), same = new Set(ids.map(nm0)).size < ids.length, nm = (id: string) => (same && !own[id] && h.areas?.[H.areaOf(h, id)!]?.name) || nm0(id);
    return html`<div class="t ${open ? "open" : ""}" style="--c:${col}"><div class="r">${bars && !open && L.length ? html`<div class="pt">${L.map((id, i) => html`<i style="flex:${Math.max(0.01, W(id) / (sum || 1))};opacity:${Math.max(0.3, 1 - i * 0.2)}"></i>`)}</div>` : nothing}<button class="sym" aria-label="${n}: ${t("Öffnen")}" @pointerdown=${this.sym.down} @click=${this.sym.click} @contextmenu=${this.sym.menu}><ha-icon .icon=${ic.icon ?? iconOf(h, ids[0])}></ha-icon></button><button class="tx" aria-expanded=${open} aria-label="${n}, ${all}" @pointerdown=${this.body.down} @click=${this.body.click} @contextmenu=${this.body.menu}><b>${n}</b><span>${all}</span></button></div>
      ${open ? html`<div class="mo">${bars ? L.map((id) => html`<button class="br" @click=${() => !this.edit && openWindow(this, { entity: id }, h)}><i style="width:${(W(id) / max) * 100}%"></i><span>${nm(id)}</span><b>${this.text(id)}</b></button>`) : html`<rondo-trends .hass=${h} .config=${{ ids, names: Object.fromEntries(ids.map((id) => [id, nm(id)])) }}></rondo-trends>`}</div>` : nothing}</div>`;
  }
  render() { const h = this.hass, c = this.config; if (!h || !c) return nothing; return c.kind === "values" ? this.multi() : h.states[c.entity] ? this.one() : html`<div class="t gone"><div class="r"><span class="sym"><ha-icon icon="mdi:help"></ha-icon></span><span class="tx"><b>${c.name ?? c.entity}</b><span>${t("Nicht gefunden")}</span></span></div></div>`; }
  static styles = [colors, looks, css`:host{display:block;min-width:0;font-size:14px;--mdc-icon-size:20px;-webkit-user-select:none;user-select:none;container-type:inline-size}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}.mut{color:var(--mut);font-size:13px;text-align:center}
    .t,.q{position:relative;border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);overflow:hidden}.gone{opacity:.5}.r{position:relative;display:flex;align-items:center;gap:6px;height:50px;padding:0 6px}.r>:not(.wb,.f,.pt){position:relative}.sym{width:38px;height:38px;border-radius:min(19px,var(--r));display:grid;place-items:center;color:var(--c);background:color-mix(in srgb,var(--c) var(--sym),var(--btn));flex:none;--mdc-icon-size:22px}
    .tx{flex:1;min-width:0;text-align:left;padding-left:5px;line-height:1.28;align-self:stretch;display:grid;align-content:center}.tx b,.tx span{display:block;white-space:nowrap;overflow:hidden;mask:var(--fd);-webkit-mask:var(--fd)}.tx b{font-weight:600;font-size:13px}.tx span{font-size:12px;color:color-mix(in srgb,var(--ink) 90%,transparent)}
    .wb{position:absolute;inset:0;-webkit-mask:linear-gradient(90deg,rgba(0,0,0,.24) 10%,rgba(0,0,0,.32) 42%,#000 62%,#000 80%,rgba(0,0,0,.42) 90%);mask:linear-gradient(90deg,rgba(0,0,0,.24) 10%,rgba(0,0,0,.32) 42%,#000 62%,#000 80%,rgba(0,0,0,.42) 90%)}.wv{position:absolute;inset:0;width:100%;height:100%;display:block}.f{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,color-mix(in srgb,var(--c) var(--f0),transparent),color-mix(in srgb,var(--c) var(--f1),transparent));transition:width .6s}
    .hl{display:grid;font-size:11px;line-height:1.35;font-weight:600;text-align:right;padding-right:8px;font-variant-numeric:tabular-nums;flex:none;opacity:.88}.va{font-weight:640;font-size:14px;padding-right:10px;white-space:nowrap}.pt{position:absolute;left:0;right:0;bottom:0;height:3px;display:flex;gap:2px}.pt i{background:var(--c)}
    .mo{padding:4px 10px 11px;display:grid;gap:7px;grid-template-columns:minmax(0,1fr);animation:in .22s}@keyframes in{from{opacity:0;transform:translateY(-8px)}}.bat,.br{position:relative;height:42px;border-radius:min(21px,var(--r));background:var(--trk);overflow:hidden;display:flex;align-items:center}.bat{justify-content:center}.bat i,.br i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,color-mix(in srgb,var(--c) max(var(--f0),30%),transparent),color-mix(in srgb,var(--c) max(var(--f1),46%),transparent))}.bat b,.br b,.br span{position:relative}.br{width:100%;padding:0 15px;gap:10px;text-align:left}.br span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;mask:var(--fd2);-webkit-mask:var(--fd2);font-weight:560}.br b{font-variant-numeric:tabular-nums}
    .ps{display:grid;padding:0 6px}.ps>div{display:flex;align-items:center;gap:11px;min-height:34px}.ps small{color:var(--mut);min-width:104px;font-size:12.5px;font-variant-numeric:tabular-nums}.ps i{width:8px;height:8px;border-radius:50%;background:var(--c);flex:none}.ps b{font-weight:600;font-size:13px;min-width:0;overflow-wrap:anywhere}
    .q{display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;width:100%;height:132px;text-align:left}.q .wv{top:auto;bottom:0;height:54px}.q1{position:relative;display:flex;align-items:center;gap:8px;padding:8px 8px 0}.q1 .sym{width:32px;height:32px;--mdc-icon-size:19px}.q1 small{flex:1;min-width:0;font-size:12.5px;white-space:nowrap;overflow:hidden;mask:var(--fd2);-webkit-mask:var(--fd2)}.q1 .hl{padding-right:4px}.bv{position:relative;display:block;padding:3px 14px 0;font-size:25px;font-weight:660;line-height:1.2;white-space:nowrap;overflow:hidden;mask:var(--fd);-webkit-mask:var(--fd)}.bv em{font-style:normal;font-size:13px;font-weight:500;color:var(--mut);margin-left:4px}@container (max-width:300px){.r .hl{display:none}}`];
}
