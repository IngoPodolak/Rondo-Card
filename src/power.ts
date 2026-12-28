// Strom ausgeklappt: Energiefluss, Verbrauch je Viertelstunde oder Stunde (wie der Tarif) als Balken, Preis als Kurve mit Vorschau und Schieber.
import { LitElement, html, svg, css, nothing } from "lit";
import { list, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks } from "./style.ts";
import { curve } from "./chart.ts";
import { history } from "./history.ts";
import { grid, hourly, prices } from "./prices.ts";
const HOUR = 36e5;
export type Span = "now" | "today" | "tomorrow";
export const watt = (h: Hass, id?: string) => { const v = parseFloat(h.states[id!]?.state); return isNaN(v) ? undefined : H.attr(h, id).unit_of_measurement === "kW" ? v * 1000 : v; };
export const power = (v?: number) => (v === undefined ? "–" : Math.abs(v) >= 1000 ? `${num(v / 1000, 2, 1)} kW` : `${num(v, 0)} W`);
/** Farbe eines Preises zwischen dem günstigsten und dem teuersten der gezeigten Stunden. */
export const tone = (v: number, lo: number, hi: number) => { const p = hi - lo < 0.5 ? 0.5 : (v - lo) / (hi - lo); return p < 0.34 ? "var(--gr)" : p < 0.67 ? "var(--ye)" : "var(--re)"; };
/** Zeitraum der Ansicht: „Jetzt“ zeigt die letzten zwölf Stunden und alles, was schon bekannt ist. */
export function range(s: Span, now: number, last: number): [number, number] {
  const d = new Date(now); d.setHours(0, 0, 0, 0); const day = +d, next = new Date(d); next.setDate(next.getDate() + 1); const over = new Date(next); over.setDate(over.getDate() + 1);
  if (s === "today") return [day, Math.round((+next - day) / HOUR)]; if (s === "tomorrow") return [+next, Math.round((+over - +next) / HOUR)];
  const h = new Date(now); h.setMinutes(0, 0, 0); const from = +h - 12 * HOUR, to = Math.min(+h + 24 * HOUR, Math.max(+h + HOUR, last)); return [from, Math.max(13, Math.round((to - from) / HOUR))];
}
/** Fehlt der Hausverbrauch, ergibt er sich aus den übrigen Werten. */
export function split(home: number | undefined, grid: number, pv: number, bat: number) { const from = Math.max(0, pv) + Math.max(0, bat) + Math.max(0, grid), out = Math.max(0, -bat) + Math.max(0, -grid), use = Math.max(0, home ?? from - out); return { home: use, sum: Math.max(from, out + use) }; }
export interface Way { from: string; to: string; w: number; c: string; i: string; id: string }
/** Wege des Stroms: Die Sonne versorgt zuerst das Haus, dann den Akku, dann das Netz. Was dem Haus noch fehlt, kommt aus Akku und Netz. */
export function route(home: number, grid: number, pv: number, bat: number): Way[] {
  let need = home, sun = Math.max(0, pv), acc = Math.max(0, bat), net = Math.max(0, grid), load = Math.max(0, -bat), sell = Math.max(0, -grid); const L: Way[] = [];
  const go = (from: string, to: string, w: number, c: string, i: string, id: string) => { if (w >= 10) L.push({ from, to, w, c, i, id }); return w; };
  let x = go("Sonne", "Haus", Math.min(sun, need), "var(--ye)", "mdi:home", "solar"); sun -= x; need -= x;
  x = go("Akku", "Haus", Math.min(acc, need), "var(--gr)", "mdi:battery-arrow-down", "battery"); acc -= x; need -= x;
  x = go("Netz", "Haus", Math.min(net, need), "var(--or)", "mdi:transmission-tower-import", "grid"); net -= x;
  x = go("Sonne", "Akku", Math.min(sun, load), "var(--gr)", "mdi:battery-charging", "battery"); sun -= x; load -= x;
  go("Netz", "Akku", Math.min(net, load), "var(--te)", "mdi:battery-charging", "battery");
  x = go("Sonne", "Netz", Math.min(sun, sell), "var(--bl)", "mdi:transmission-tower-export", "grid"); sell -= x;
  go("Akku", "Netz", Math.min(acc, sell), "var(--cy)", "mdi:transmission-tower-export", "grid"); return L;
}
export function ways(h: Hass, c: Obj): Way[] {
  if (!c.grid && !c.solar && !c.battery) return [];
  const grid = watt(h, c.grid), pv = Math.max(0, watt(h, c.solar) ?? 0), b = watt(h, c.battery) ?? 0, bat = c.battery_invert ? -b : b, use = watt(h, c.power), home = split(use, grid ?? 0, pv, bat).home;
  // Ohne Netzsensor ergibt sich das Netz aus dem, was übrig bleibt
  return route(home, grid ?? home - pv - bat, pv, bat);
}
/** Anteile am Balken. Sehr schmale Abschnitte bekommen so viel Platz, dass Zeichen und Wert hineinpassen. */
export function shares(l: Way[]): (Way & { p: number })[] { const sum = l.reduce((n, x) => n + x.w, 0) || 1, min = Math.min(0.18, 1 / (l.length || 1)); return l.map((x) => ({ ...x, p: Math.max(min, x.w / sum) })); }
/** Schmaler Streifen statt ganzer Fläche: auf Wunsch und immer im Smart-Mirror-Design. */
export const strip = (c: Obj) => c.bar === "strip" || settings.look?.style === "mirror";
const level = (soc: number) => (soc < 10 ? "mdi:battery-outline" : soc > 95 ? "mdi:battery" : `mdi:battery-${Math.round(soc / 10) * 10}`);
export class RondoPower extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, edit: { type: Boolean }, _s: { state: true }, _i: { state: true }, _w: { state: true } };
  declare hass: Hass; declare config: Obj; declare edit: boolean; declare _s: Span; declare _i?: number; declare _w: number; private ro?: ResizeObserver;
  constructor() { super(); this._s = "now"; this._w = 0; }
  private upd = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); for (const s of [settings, history, prices]) s.addEventListener("change", this.upd); this.ro = new ResizeObserver(() => { const w = Math.round(this.clientWidth); if (w && w !== this._w) this._w = w; }); this.ro.observe(this); }
  disconnectedCallback() { super.disconnectedCallback(); for (const s of [settings, history, prices]) s.removeEventListener("change", this.upd); this.ro?.disconnect(); }
  willUpdate() { if (!this.hass) return; setLang(this.hass); applyLook(this, this.hass); }
  private go(id?: string) { if (id && !this.edit) this.dispatchEvent(new CustomEvent("rondo-open", { detail: id, bubbles: true, composed: true })); }

  // ---------- Energiefluss ----------
  private flow() {
    const h = this.hass, c = this.config, home = watt(h, c.power), grid = watt(h, c.grid), pv = watt(h, c.solar), bat = watt(h, c.battery), soc = parseFloat(h.states[c.soc]?.state);
    if (!c.grid && !c.solar && !c.battery && !c.soc) return nothing;
    const min = 15, on = (v?: number) => v !== undefined && Math.abs(v) > min, use = Math.max(1, home ?? 1), sun = Math.min(use, Math.max(0, pv ?? 0)), acc = Math.min(use - sun, Math.max(0, bat !== undefined && c.battery_invert ? -bat : bat ?? 0)), P = [(sun / use) * 100, ((sun + acc) / use) * 100];
    const ring = `conic-gradient(var(--ye) 0 ${P[0]}%,var(--gr) ${P[0]}% ${P[1]}%,var(--or) ${P[1]}% 100%)`, out = (grid ?? 0) < -min, net = out ? "var(--bl)" : "var(--or)", charge = c.battery_invert ? (bat ?? 0) > min : (bat ?? 0) < -min;
    const node = (cls: string, id: string | undefined, i: string, k: string, v: string, n: string, live: boolean) => html`<button class="nd ${cls} ${live ? "on" : ""}" style="--k:${k}" aria-label="${n}: ${v}" @click=${() => this.go(id)}><span class="ci"><ha-icon .icon=${i}></ha-icon></span><b>${v}</b><small>${n}</small></button>`;
    const wire = (cls: string, live: boolean, back: boolean, k: string) => html`<i class="wi ${cls} ${live ? "on" : ""} ${back ? "bk" : ""}" style="--k:${k}"><u></u><u></u></i>`;
    return html`<div class="fw ${c.solar ? "" : "low"}">
      ${c.solar ? html`${wire("v", on(pv), false, "var(--ye)")}${node("s", c.solar, "mdi:solar-power-variant", "var(--ye)", power(pv), t("Sonne"), on(pv))}` : nothing}
      ${c.grid ? html`${wire("l", on(grid), out, net)}${node("g", c.grid, "mdi:transmission-tower", net, power(grid === undefined ? grid : Math.abs(grid)), t(out ? "Einspeisung" : "Netz"), on(grid))}` : nothing}
      <button class="nd h on" aria-label="${t("Haus")}: ${power(home)}" @click=${() => this.go(c.power)}><span class="ci" style="--ring:${ring}"><ha-icon icon="mdi:home"></ha-icon></span><b>${power(home)}</b><small>${t("Haus")}</small></button>
      ${c.battery || c.soc ? html`${wire("r", on(bat), !charge, "var(--gr)")}${node("a", c.soc ?? c.battery, isNaN(soc) ? "mdi:battery" : soc < 10 ? "mdi:battery-outline" : soc > 95 ? "mdi:battery" : `mdi:battery-${Math.round(soc / 10) * 10 || 10}`, "var(--gr)", isNaN(soc) ? power(bat) : `${num(soc, 0)} %`, on(bat) ? `${t(charge ? "lädt" : "liefert")} ${power(Math.abs(bat!))}` : t("Akku"), on(bat))}` : nothing}</div>`;
  }

  // ---------- Balken, Kurve, Schieber ----------
  private chart() {
    const h = this.hass, c = this.config, W = this._w, now = Date.now(), P = prices.all(h, c), last = P.length ? P[P.length - 1][0] + HOUR : now, k = H.attr(h, c.power).unit_of_measurement === "kW" ? 1 : 0.001, raw = c.power ? history.get(h, c.power, 48) : [], kg = H.attr(h, c.grid).unit_of_measurement === "kW" ? 1 : 0.001, rawg = c.grid ? history.get(h, c.grid, 48) : undefined;
    const day = new Date(now); day.setHours(24, 0, 0, 0); const morrow = last > +day + 6 * HOUR; const span: Span = this._s === "tomorrow" && !morrow ? "now" : this._s;
    const [from, hrs] = range(span, now, last), D = grid(prices.get(h, c)), per = HOUR / D, n = hrs * per, ct = hourly(P, from, n, Math.max(last, now), D), kw = hourly((raw ?? []).map((q) => [q[0], Math.max(0, q[1] * k)]), from, n, now, D), cur = Math.floor((now - from) / D), part = (v: number | undefined, i: number) => (v === undefined || i > cur ? undefined : (i === cur ? v * ((now - from) / D - cur) : v) / per), kwh = kw.map(part), net = rawg?.length ? hourly(rawg.map((q) => [q[0], Math.max(0, q[1] * kg)]), from, n, now, D).map(part) : undefined;
    const L = h.locale?.language, i = this._i !== undefined && this._i < n ? this._i : cur >= 0 && cur < n ? cur : 0, at = new Date(from + i * D), live = i === cur, seen = ct.filter((v): v is number => v !== undefined), lo = Math.min(...seen), hi = Math.max(...seen);
    const tabs = ([["now", "Verlauf und Vorschau"], ["today", "Heute"], ...(morrow ? [["tomorrow", "Morgen"]] : [])] as [Span, string][]);
    const val = (v: number | undefined, u: string, d: number) => (v === undefined ? "–" : `${num(v, d)} ${u}`), paid = net ? net[i] : kwh[i], eur = ct[i] !== undefined && paid !== undefined ? (ct[i]! * paid) / 100 : undefined;
    const move = (x: number) => { const v = Math.max(0, Math.min(n - 1, x)); this._i = v === cur ? undefined : v; }, drag = (e: PointerEvent) => { const el = e.currentTarget as HTMLElement; if (e.type === "pointerdown") el.setPointerCapture(e.pointerId); else if (!el.hasPointerCapture(e.pointerId)) return; const r = el.getBoundingClientRect(); move(Math.floor(((e.clientX - r.left - ML) / (r.width - ML - MR)) * n)); };
    const ML = 26, MR = 30, HT = 178, T = 22, B = 20, iw = Math.max(40, W - ML - MR), ih = HT - T - B, bw = iw / n, X = (q: number) => ML + q * bw;
    const step = [1, 2, 5, 10, 20].find((s) => (hi - lo) / s <= 4) ?? 50, y0 = seen.length ? Math.floor((lo - step * 0.4) / step) * step : 0, y1 = seen.length ? Math.ceil((hi + step * 0.2) / step) * step : 1, Y = (v: number) => T + ((y1 - v) / (y1 - y0 || 1)) * ih, top = Math.max(per > 1 ? 0.1 : 0.5, ...kwh.map((v) => v ?? 0)), k1 = [0.1, 0.2, 0.3, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30].find((s) => s >= top) ?? Math.ceil(top), K = (v: number) => (v / k1) * ih * 0.86;
    const parts: [number, number][][] = []; ct.forEach((v, j) => { if (v === undefined) return; const q: [number, number] = [X(j + 0.5), Y(v)]; if (j && ct[j - 1] !== undefined) parts[parts.length - 1].push(q); else parts.push([q]); });
    const every = hrs <= 13 ? 3 : hrs <= 26 ? 4 : 6, marks = seen.length > 4 ? [[ct.indexOf(hi), "var(--re)", "▲", -1], [ct.lastIndexOf(lo), "var(--gr)", "▼", 1]] as [number, string, string, number][] : [], id = "p" + this.uid;
    return html`<div class="hdr"><div class="seg" role="group">${tabs.map(([s, l]) => html`<button aria-pressed=${span === s} @click=${() => { if (this.edit) return; this._s = s; this._i = undefined; }}>${t(l)}</button>`)}</div></div>
      <div class="now"><b>${live ? t("Jetzt") : at.toLocaleString(L, { weekday: "short", hour: "2-digit", minute: "2-digit" })}</b><span style="--k:${ct[i] === undefined ? "var(--mut)" : tone(ct[i]!, lo, hi)}"><i></i>${val(ct[i], "ct", 1)}</span>${i > cur || !net ? html`<span style="--k:var(--bl)"><i class="sq"></i>${i > cur ? t("noch offen") : val(kwh[i], "kWh", 2)}</span>` : html`<span style="--k:var(--ye)" title=${t("Eigener Strom")}><i class="sq"></i>${num(Math.max(0, (kwh[i] ?? 0) - (net[i] ?? 0)), 2)}</span><span style="--k:var(--or)" title=${t("Aus dem Netz")}><i class="sq"></i>${val(net[i], "kWh", 2)}</span>`}${eur === undefined ? nothing : html`<em>${num(eur, 2)} €</em>`}${this._i === undefined ? nothing : html`<button class="bk0" @click=${() => (this._i = undefined)}>${t("Jetzt")}</button>`}</div>
      ${!W ? html`<div style="height:${HT}px"></div>` : html`<svg class="ch" width=${W} height=${HT} role="img" aria-label="${t("Strompreis")} ${seen.length ? `${num(lo, 0)} ${t("bis")} ${num(hi, 0)} ct` : ""}" @pointerdown=${drag} @pointermove=${drag}>
        <defs><linearGradient id=${id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1=${seen.length ? Y(hi) : 0} y2=${seen.length ? Y(lo) + 0.01 : 1}><stop offset="0" stop-color="var(--re)"/><stop offset=".5" stop-color="var(--ye)"/><stop offset="1" stop-color="var(--gr)"/></linearGradient></defs>
        ${seen.length ? Array.from({ length: Math.round((y1 - y0) / step) + 1 }, (_, j) => y0 + j * step).map((v) => svg`<path class="gr" d="M${ML} ${Y(v)}H${W - MR}"/><text x=${ML - 5} y=${Y(v) + 3.5} text-anchor="end">${num(v, 0)}</text>`) : nothing}
        ${[0.5, 1].map((q) => svg`<text class="kw" x=${W - MR + 5} y=${T + ih - K(k1 * q) + 3.5}>${num(k1 * q, 2, 0)}</text>`)}<text x=${ML - 5} y="10" text-anchor="end">ct</text><text class="kw" x=${W - MR + 5} y="10">kWh</text>
        <rect class="sel" x=${X(i) - Math.max(0, 5 - bw) / 2} y=${T} width=${Math.max(5, bw)} height=${ih} rx=${Math.min(5, bw * 0.3)}/>
        ${kwh.map((v, j) => { if (!v) return nothing; const g = net ? Math.min(v, net[j] ?? 0) : 0, bar = (q: number, y: number, k: string) => (q > 0.004 ? svg`<rect class="bar ${j === i ? "on" : ""}" style="fill:${k}" x=${X(j) + bw * 0.16} y=${T + ih - K(y) - Math.max(1.5, K(q))} width=${bw * 0.68} height=${Math.max(1.5, K(q))} rx=${Math.min(3, bw * 0.2)}/>` : nothing); return net ? svg`${bar(v - g, 0, "var(--ye)")}${bar(g, v - g, "var(--or)")}` : bar(v, 0, "var(--bl)"); })}
        ${parts.map((p) => svg`<path class="ar" d="${curve(p)}V${T + ih}H${p[0][0]}Z" fill="url(#${id})"/><path d=${curve(p)} fill="none" stroke="url(#${id})" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`)}
        ${Array.from({ length: hrs }, (_, j) => new Date(from + j * HOUR)).map((d, m) => { const j = m * per; return svg`${d.getHours() === 0 && j > 0 ? svg`<path class="mid" d="M${X(j)} ${T - 6}V${T + ih}"/>${X(j) + 24 > W - MR ? nothing : svg`<text class="dy" x=${X(j) + 4} y=${T - 9}>${d.toLocaleDateString(L, { weekday: "short" })}</text>`}` : nothing}${d.getHours() % every === 0 ? svg`<text x=${X(j + (per > 1 ? 0 : 0.5))} y=${HT - 5} text-anchor="middle">${d.getHours()}</text>` : nothing}`; })}
        ${marks.map(([j, col, g, s]) => { const v = ct[j]!, l = `${g} ${num(v, 1)}`, w = l.length * 3.1 + 6, x = Math.max(ML + w, Math.min(W - MR - w, X(j + 0.5))), y = s < 0 ? Math.max(1, Y(v) - 23) : Math.min(T + ih - 17, Y(v) + 8); return svg`<circle cx=${X(j + 0.5)} cy=${Y(v)} r="3.6" fill=${col}/><rect x=${x - w} y=${y} width=${w * 2} height="16" rx="8" fill=${col}/><text class="mk" x=${x} y=${y + 11.7} text-anchor="middle">${l}</text>`; })}
        ${cur >= 0 && cur < n ? svg`<path class="nl" d="M${ML + ((now - from) / D) * bw} ${T}V${T + ih}"/>` : nothing}
        ${ct[i] === undefined ? nothing : svg`<circle cx=${X(i + 0.5)} cy=${Y(ct[i]!)} r="5" fill=${tone(ct[i]!, lo, hi)} stroke="#fff" stroke-width="1.8"/>`}</svg>
      <div class="sl" role="slider" tabindex="0" aria-label=${t("Uhrzeit wählen")} aria-valuemin="0" aria-valuemax=${n - 1} aria-valuenow=${i} aria-valuetext="${at.toLocaleString(L, { weekday: "long", hour: "2-digit", minute: "2-digit" })}, ${val(ct[i], "ct", 1)}" style="--l:${ML}px;--rr:${MR}px;--p:${((i + 0.5) / n) * 100}%;--q:${(i + 0.5) / n}" @pointerdown=${drag} @pointermove=${drag} @keydown=${(e: KeyboardEvent) => { const d = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 } as Obj)[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); move(i + d); } else if (e.key === "Home") move(0); else if (e.key === "End") move(n - 1); }}><i></i><b></b></div>`}
      ${raw === undefined && !P.length ? html`<p class="mut">${t("Verlauf wird geladen …")}</p>` : nothing}`;
  }
  private static n = 0; private uid = ++RondoPower.n;

  private rest() {
    const h = this.hass, F: Obj[] = (list(this.config.floors) ?? []).map((x) => (typeof x === "string" ? { entity: x } : x));
    return F.length ? html`<div class="fs">${F.map((x) => html`<button @click=${() => this.go(x.entity)}><small>${x.name ?? H.label(h, x.entity)}</small><b>${power(watt(h, x.entity))}</b></button>`)}</div>` : nothing;
  }
  // ---------- Alternative zum Energiefluss: die Kachel selbst ist der Balken, hier steht nur die Beschriftung darunter ----------
  private bars(strip: boolean) {
    const h = this.hass, c = this.config, L = shares(ways(h, c)), soc = parseFloat(h.states[c.soc]?.state); if (!L.length && isNaN(soc)) return nothing;
    return html`${L.length ? html`<div class="wy ${strip ? "flat" : ""}">${L.map((w) => html`<button style="flex:${w.p} 1 0;--k:${w.c}" aria-label="${t(w.from)} → ${t(w.to)}: ${power(w.w)}" @click=${() => this.go(c[w.id])}><span><ha-icon .icon=${w.i}></ha-icon><b>${power(w.w)}</b></span><small>${t(w.from)} → ${t(w.to)}</small></button>`)}</div>` : nothing}
      ${isNaN(soc) ? nothing : html`<button class="so" aria-label="${t("Akku-Ladestand")}: ${num(soc, 0)} %" @click=${() => this.go(c.soc)}><ha-icon .icon=${level(soc)}></ha-icon><b>${num(soc, 0)} %</b> ${t("Akku")}</button>`}`;
  }
  render() { return this.hass && this.config ? html`${this.config.flow === "none" ? nothing : this.config.flow === "bars" ? this.bars(strip(this.config)) : this.flow()}${this.chart()}${this.rest()}` : nothing; }
  static styles = [colors, looks, css`:host{display:block;min-width:0;font-size:13px;--mdc-icon-size:21px;-webkit-user-select:none;user-select:none}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}
    .fw{position:relative;height:196px;margin:2px 0 8px}.fw.low{height:98px}.nd{position:absolute;width:33.33%;display:grid;justify-items:center;gap:1px;text-align:center;line-height:1.2}.nd b{font-size:13.5px;font-weight:680;font-variant-numeric:tabular-nums;margin-top:4px}.nd small{font-size:11.5px;color:var(--mut)}.ci{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;color:var(--mut);box-shadow:inset 0 0 0 2px var(--line);transition:box-shadow .3s,color .3s}.nd.on .ci{color:var(--k);box-shadow:inset 0 0 0 2px var(--k),0 0 14px color-mix(in srgb,var(--k) 34%,transparent)}
    .nd.s{left:33.33%;top:0}.nd.g{left:0;bottom:0}.nd.h{left:33.33%;bottom:0}.nd.a{left:66.66%;bottom:0}.nd.h .ci{position:relative;color:var(--ink);box-shadow:none}.nd.h .ci::before{content:"";position:absolute;inset:0;border-radius:50%;background:var(--ring);-webkit-mask:radial-gradient(circle,transparent 22px,#000 23px);mask:radial-gradient(circle,transparent 22px,#000 23px)}
    .wi{position:absolute;overflow:hidden;background:var(--line);border-radius:2px}.wi.l,.wi.r{height:2.5px;bottom:65px;width:calc(33.33% - 60px)}.wi.l{left:calc(16.66% + 30px)}.wi.r{left:calc(50% + 30px)}.wi.v{width:2.5px;left:calc(50% - 1px);top:88px;height:12px}.wi.on{background:color-mix(in srgb,var(--k) 42%,transparent)}.wi u{display:none;position:absolute;inset:0;background:linear-gradient(90deg,transparent 62%,var(--k) 92%,#fff)}.wi.v u{background:linear-gradient(transparent 40%,var(--k))}.wi.on u:first-child{display:block}
    :host([anim=full]) .wi.on u{display:block;animation:fx 1.8s linear infinite}:host([anim=full]) .wi.on u+u{animation-delay:-.9s}:host([anim=full]) .wi.v.on u{animation-name:fy}:host([anim=full]) .wi.bk u{animation-direction:reverse;transform-origin:center}@keyframes fx{from{transform:translateX(-100%)}to{transform:translateX(100%)}}@keyframes fy{from{transform:translateY(-100%)}to{transform:translateY(100%)}}
    .hdr{display:flex;justify-content:center;padding:4px 0 8px}.seg{display:inline-flex;border-radius:min(18px,var(--r));padding:3px;background:var(--trk);max-width:100%}.seg button{height:30px;padding:0 12px;border-radius:min(15px,var(--r));font-size:12.5px;font-weight:580;color:var(--mut);white-space:nowrap}.seg [aria-pressed=true]{background:var(--btn);color:var(--ink);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ink) 14%,transparent)}
    .now{display:flex;align-items:center;gap:4px 14px;min-height:30px;padding:0 4px;font-size:13.5px;font-variant-numeric:tabular-nums;flex-wrap:wrap}.now>b{font-weight:680;min-width:62px}.now span{display:flex;align-items:center;gap:6px;font-weight:640}.now span i{width:10px;height:10px;border-radius:50%;background:var(--k)}.now .sq{border-radius:3px}.now em{font-style:normal;color:var(--mut)}.bk0{margin-left:auto;height:28px;padding:0 12px;border-radius:14px;background:var(--btn);font-size:12px;font-weight:620}
    .ch{display:block;touch-action:pan-y;cursor:pointer}text{font:500 10.5px var(--ha-font-family-body,Inter,system-ui,sans-serif);fill:var(--mut)}.kw{fill:color-mix(in srgb,var(--bl) 70%,var(--ink))}.dy{font-weight:650;fill:var(--ink)}.mk{font-weight:700;fill:#0a0b0d}.gr{stroke:var(--ink);stroke-opacity:.09}.mid{stroke:var(--ink);stroke-opacity:.32;stroke-dasharray:3 4}.nl{stroke:var(--ink);stroke-width:1.5;stroke-opacity:.75}.bar{fill:var(--bl);opacity:.5}.bar.on{opacity:1}.sel{fill:var(--ink);opacity:.08}.ar{opacity:.13}
    .sl{position:relative;height:34px;cursor:pointer;touch-action:none;outline-offset:-2px}.sl i{position:absolute;left:var(--l);right:var(--rr);top:15px;height:4px;border-radius:2px;background:linear-gradient(90deg,var(--bl) var(--p),var(--trk) var(--p))}.sl b{position:absolute;top:5px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.45);left:calc(var(--l) + (100% - var(--l) - var(--rr)) * var(--q,0) - 12px)}
    .fs{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:7px;margin-top:6px}.fs button{display:grid;justify-items:center;padding:7px 4px;border-radius:min(16px,var(--r));background:var(--trk)}.fs small{font-size:11.5px;color:var(--mut)}.fs b{font-size:13.5px;font-weight:660;font-variant-numeric:tabular-nums}:host([look=oled]) .fs button{background:none}
    .wy{display:flex;gap:4px;margin:0 -2px;--mdc-icon-size:16px}.wy button{min-width:0;padding:4px 0 6px;text-align:center;white-space:nowrap;border:1.5px solid color-mix(in srgb,var(--k) 65%,transparent);border-top:0;border-radius:0 0 min(13px,var(--r)) min(13px,var(--r));display:grid;justify-items:center;line-height:1.3}.wy span{display:flex;align-items:center;gap:3px;font-size:12.5px;font-variant-numeric:tabular-nums}.wy b{font-weight:660}.wy ha-icon{color:var(--k)}.wy small{font-size:11px;color:var(--mut)}@container (max-width:350px){.wy small{font-size:10px;letter-spacing:-.02em}.wy span{font-size:11.5px}.wy ha-icon{--mdc-icon-size:14px}}.wy.flat button{border-color:transparent}
    .so{display:flex;align-items:center;gap:5px;margin:7px auto 3px;font-size:12px;color:var(--mut);--mdc-icon-size:16px}.so b{color:var(--ink);font-weight:660}.so ha-icon{color:var(--gr)}.mut{color:var(--mut);text-align:center}`];
}
