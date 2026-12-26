// Strom ausgeklappt: Energiefluss, Verbrauch je Stunde als Balken, Preis als Kurve mit Vorschau und Schieber.
import { LitElement, html, svg, css, nothing } from "lit";
import { list, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks } from "./style.ts";
import { curve } from "./chart.ts";
import { history } from "./history.ts";
import { hourly, prices } from "./prices.ts";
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
    const ring = `conic-gradient(var(--or) 0 ${P[0]}%,var(--gr) ${P[0]}% ${P[1]}%,var(--bl) ${P[1]}% 100%)`, out = (grid ?? 0) < -min, charge = c.battery_invert ? (bat ?? 0) > min : (bat ?? 0) < -min;
    const node = (cls: string, id: string | undefined, i: string, k: string, v: string, n: string, live: boolean) => html`<button class="nd ${cls} ${live ? "on" : ""}" style="--k:${k}" aria-label="${n}: ${v}" @click=${() => this.go(id)}><span class="ci"><ha-icon .icon=${i}></ha-icon></span><b>${v}</b><small>${n}</small></button>`;
    const wire = (cls: string, live: boolean, back: boolean, k: string) => html`<i class="wi ${cls} ${live ? "on" : ""} ${back ? "bk" : ""}" style="--k:${k}"><u></u><u></u></i>`;
    return html`<div class="fw ${c.solar ? "" : "low"}">
      ${c.solar ? html`${wire("v", on(pv), false, "var(--or)")}${node("s", c.solar, "mdi:solar-power-variant", "var(--or)", power(pv), t("Sonne"), on(pv))}` : nothing}
      ${c.grid ? html`${wire("l", on(grid), out, "var(--bl)")}${node("g", c.grid, "mdi:transmission-tower", "var(--bl)", power(grid === undefined ? grid : Math.abs(grid)), t(out ? "Einspeisung" : "Netz"), on(grid))}` : nothing}
      <button class="nd h on" aria-label="${t("Haus")}: ${power(home)}" @click=${() => this.go(c.power)}><span class="ci" style="--ring:${ring}"><ha-icon icon="mdi:home"></ha-icon></span><b>${power(home)}</b><small>${t("Haus")}</small></button>
      ${c.battery || c.soc ? html`${wire("r", on(bat), !charge, "var(--gr)")}${node("a", c.soc ?? c.battery, isNaN(soc) ? "mdi:battery" : soc < 10 ? "mdi:battery-outline" : soc > 95 ? "mdi:battery" : `mdi:battery-${Math.round(soc / 10) * 10 || 10}`, "var(--gr)", isNaN(soc) ? power(bat) : `${num(soc, 0)} %`, on(bat) ? `${t(charge ? "lädt" : "liefert")} ${power(Math.abs(bat!))}` : t("Akku"), on(bat))}` : nothing}</div>`;
  }

  // ---------- Balken, Kurve, Schieber ----------
  private chart() {
    const h = this.hass, c = this.config, W = this._w, now = Date.now(), P = prices.all(h, c), last = P.length ? P[P.length - 1][0] + HOUR : now, k = H.attr(h, c.power).unit_of_measurement === "kW" ? 1 : 0.001, raw = c.power ? history.get(h, c.power, 48) : [];
    const day = new Date(now); day.setHours(24, 0, 0, 0); const morrow = last > +day + 6 * HOUR; const span: Span = this._s === "tomorrow" && !morrow ? "now" : this._s;
    const [from, n] = range(span, now, last), ct = hourly(P, from, n, Math.max(last, now)), kw = hourly((raw ?? []).map((q) => [q[0], Math.max(0, q[1] * k)]), from, n, now), cur = Math.floor((now - from) / HOUR), kwh = kw.map((v, i) => (v === undefined || i > cur ? undefined : i === cur ? v * ((now - from) / HOUR - cur) : v));
    const L = h.locale?.language, i = this._i !== undefined && this._i < n ? this._i : cur >= 0 && cur < n ? cur : 0, at = new Date(from + i * HOUR), live = i === cur, seen = ct.filter((v): v is number => v !== undefined), lo = Math.min(...seen), hi = Math.max(...seen);
    const tabs = ([["now", "Verlauf und Vorschau"], ["today", "Heute"], ...(morrow ? [["tomorrow", "Morgen"]] : [])] as [Span, string][]);
    const val = (v: number | undefined, u: string, d: number) => (v === undefined ? "–" : `${num(v, d)} ${u}`), eur = ct[i] !== undefined && kwh[i] !== undefined ? (ct[i]! * kwh[i]!) / 100 : undefined;
    const move = (x: number) => { const v = Math.max(0, Math.min(n - 1, x)); this._i = v === cur ? undefined : v; }, drag = (e: PointerEvent) => { const el = e.currentTarget as HTMLElement; if (e.type === "pointerdown") el.setPointerCapture(e.pointerId); else if (!el.hasPointerCapture(e.pointerId)) return; const r = el.getBoundingClientRect(); move(Math.floor(((e.clientX - r.left - ML) / (r.width - ML - MR)) * n)); };
    const ML = 26, MR = 30, HT = 178, T = 22, B = 20, iw = Math.max(40, W - ML - MR), ih = HT - T - B, bw = iw / n, X = (q: number) => ML + q * bw;
    const step = [1, 2, 5, 10, 20].find((s) => (hi - lo) / s <= 4) ?? 50, y0 = seen.length ? Math.floor((lo - step * 0.4) / step) * step : 0, y1 = seen.length ? Math.ceil((hi + step * 0.2) / step) * step : 1, Y = (v: number) => T + ((y1 - v) / (y1 - y0 || 1)) * ih, top = Math.max(0.5, ...kwh.map((v) => v ?? 0)), k1 = [0.5, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30].find((s) => s >= top) ?? Math.ceil(top), K = (v: number) => (v / k1) * ih * 0.86;
    const parts: [number, number][][] = []; ct.forEach((v, j) => { if (v === undefined) return; const q: [number, number] = [X(j + 0.5), Y(v)]; if (j && ct[j - 1] !== undefined) parts[parts.length - 1].push(q); else parts.push([q]); });
    const every = n <= 13 ? 3 : n <= 26 ? 4 : 6, marks = seen.length > 4 ? [[ct.indexOf(hi), "var(--re)", "▲", -1], [ct.lastIndexOf(lo), "var(--gr)", "▼", 1]] as [number, string, string, number][] : [], id = "p" + this.uid;
    return html`<div class="hdr"><div class="seg" role="group">${tabs.map(([s, l]) => html`<button aria-pressed=${span === s} @click=${() => { if (this.edit) return; this._s = s; this._i = undefined; }}>${t(l)}</button>`)}</div></div>
      <div class="now"><b>${live ? t("Jetzt") : at.toLocaleString(L, { weekday: "short", hour: "2-digit", minute: "2-digit" })}</b><span style="--k:${ct[i] === undefined ? "var(--mut)" : tone(ct[i]!, lo, hi)}"><i></i>${val(ct[i], "ct", 1)}</span><span style="--k:var(--bl)"><i class="sq"></i>${i > cur ? t("noch offen") : val(kwh[i], "kWh", 2)}</span>${eur === undefined ? nothing : html`<em>${num(eur, 2)} €</em>`}${this._i === undefined ? nothing : html`<button class="bk0" @click=${() => (this._i = undefined)}>${t("Jetzt")}</button>`}</div>
      ${!W ? html`<div style="height:${HT}px"></div>` : html`<svg class="ch" width=${W} height=${HT} role="img" aria-label="${t("Strompreis")} ${seen.length ? `${num(lo, 0)} ${t("bis")} ${num(hi, 0)} ct` : ""}" @pointerdown=${drag} @pointermove=${drag}>
        <defs><linearGradient id=${id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1=${seen.length ? Y(hi) : 0} y2=${seen.length ? Y(lo) + 0.01 : 1}><stop offset="0" stop-color="var(--re)"/><stop offset=".5" stop-color="var(--ye)"/><stop offset="1" stop-color="var(--gr)"/></linearGradient></defs>
        ${seen.length ? Array.from({ length: Math.round((y1 - y0) / step) + 1 }, (_, j) => y0 + j * step).map((v) => svg`<path class="gr" d="M${ML} ${Y(v)}H${W - MR}"/><text x=${ML - 5} y=${Y(v) + 3.5} text-anchor="end">${num(v, 0)}</text>`) : nothing}
        ${[0.5, 1].map((q) => svg`<text class="kw" x=${W - MR + 5} y=${T + ih - K(k1 * q) + 3.5}>${num(k1 * q, 2, 0)}</text>`)}<text x=${ML - 5} y="10" text-anchor="end">ct</text><text class="kw" x=${W - MR + 5} y="10">kWh</text>
        <rect class="sel" x=${X(i)} y=${T} width=${bw} height=${ih} rx=${Math.min(5, bw * 0.3)}/>
        ${kwh.map((v, j) => (v ? svg`<rect class="bar ${j === i ? "on" : ""}" x=${X(j) + bw * 0.16} y=${T + ih - Math.max(2, K(v))} width=${bw * 0.68} height=${Math.max(2, K(v))} rx=${Math.min(4, bw * 0.22)}/>` : nothing))}
        ${parts.map((p) => svg`<path class="ar" d="${curve(p)}V${T + ih}H${p[0][0]}Z" fill="url(#${id})"/><path d=${curve(p)} fill="none" stroke="url(#${id})" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`)}
        ${Array.from({ length: n }, (_, j) => new Date(from + j * HOUR)).map((d, j) => svg`${d.getHours() === 0 && j > 0 ? svg`<path class="mid" d="M${X(j)} ${T - 6}V${T + ih}"/><text class="dy" x=${X(j) + 4} y=${T - 9}>${d.toLocaleDateString(L, { weekday: "short" })}</text>` : nothing}${d.getHours() % every === 0 ? svg`<text x=${X(j + 0.5)} y=${HT - 5} text-anchor="middle">${d.getHours()}</text>` : nothing}`)}
        ${marks.map(([j, col, g, s]) => { const v = ct[j]!, l = `${g} ${num(v, 1)}`, w = l.length * 3.1 + 6, x = Math.max(ML + w, Math.min(W - MR - w, X(j + 0.5))), y = s < 0 ? Math.max(1, Y(v) - 23) : Math.min(T + ih - 17, Y(v) + 8); return svg`<circle cx=${X(j + 0.5)} cy=${Y(v)} r="3.6" fill=${col}/><rect x=${x - w} y=${y} width=${w * 2} height="16" rx="8" fill=${col}/><text class="mk" x=${x} y=${y + 11.7} text-anchor="middle">${l}</text>`; })}
        ${cur >= 0 && cur < n ? svg`<path class="nl" d="M${ML + ((now - from) / HOUR) * bw} ${T}V${T + ih}"/>` : nothing}
        ${ct[i] === undefined ? nothing : svg`<circle cx=${X(i + 0.5)} cy=${Y(ct[i]!)} r="5" fill=${tone(ct[i]!, lo, hi)} stroke="#fff" stroke-width="1.8"/>`}</svg>
      <div class="sl" role="slider" tabindex="0" aria-label=${t("Uhrzeit wählen")} aria-valuemin="0" aria-valuemax=${n - 1} aria-valuenow=${i} aria-valuetext="${at.toLocaleString(L, { weekday: "long", hour: "2-digit", minute: "2-digit" })}, ${val(ct[i], "ct", 1)}" style="--l:${ML}px;--rr:${MR}px;--p:${((i + 0.5) / n) * 100}%;--q:${(i + 0.5) / n}" @pointerdown=${drag} @pointermove=${drag} @keydown=${(e: KeyboardEvent) => { const d = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 } as Obj)[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); move(i + d); } else if (e.key === "Home") move(0); else if (e.key === "End") move(n - 1); }}><i></i><b></b></div>`}
      ${raw === undefined && !P.length ? html`<p class="mut">${t("Verlauf wird geladen …")}</p>` : nothing}`;
  }
  private static n = 0; private uid = ++RondoPower.n;

  private rest() {
    const h = this.hass, F: Obj[] = (list(this.config.floors) ?? []).map((x) => (typeof x === "string" ? { entity: x } : x));
    return F.length ? html`<div class="fs">${F.map((x) => html`<button @click=${() => this.go(x.entity)}><small>${x.name ?? H.label(h, x.entity)}</small><b>${power(watt(h, x.entity))}</b></button>`)}</div>` : nothing;
  }
  // Der Pfeil steht hinter Mast oder Akku, wenn Strom herauskommt, und davor, wenn er hineinfließt.
  // ---------- Alternative zum Energiefluss: ein Balken, gefärbt nach Herkunft, Klammern zeigen die Verwendung ----------
  private bars() {
    const h = this.hass, c = this.config, look = c.bar ?? "use", grid = watt(h, c.grid) ?? 0, pv = Math.max(0, watt(h, c.solar) ?? 0), b0 = watt(h, c.battery) ?? 0, bat = c.battery_invert ? -b0 : b0, soc = parseFloat(h.states[c.soc]?.state), S = split(watt(h, c.power), grid, pv, bat);
    if (!c.grid && !c.solar && !c.battery) return nothing;
    type Part = [string, number, string, string, string | undefined, string?]; const lvl = isNaN(soc) ? "mdi:battery" : soc < 10 ? "mdi:battery-outline" : soc > 95 ? "mdi:battery" : `mdi:battery-${Math.round(soc / 10) * 10 || 10}`;
    const from = ([[t("Sonne"), pv, "var(--or)", "mdi:solar-power-variant", c.solar], [t("Aus dem Akku"), bat, "var(--gr)", lvl, c.battery, "out"], [t("Aus dem Netz"), grid, "var(--bl)", "mdi:transmission-tower", c.grid, "out"]] as Part[]).filter((x) => x[1] >= 10);
    const to = ([[t("Haus"), S.home, "var(--ink)", "mdi:home", c.power], [t("Akku lädt"), -bat, "var(--gr)", lvl, c.battery, "in"], [t("Ins Netz"), -grid, "var(--pu)", "mdi:transmission-tower", c.grid, "in"]] as Part[]).filter((x) => x[1] >= 10);
    // Schmale Abschnitte bekommen nur ein Zeichen oder gar nichts, der Wert steht dann in der Beschriftung
    const W = Math.max(80, this._w - 12 - (isNaN(soc) ? 0 : 66)), row = (l: Part[], cls: string, val: boolean) => { const sum = l.reduce((n, x) => n + x[1], 0) || 1; return html`<div class=${cls}>${l.map((x) => { const p = Math.max(x[1] / sum, 0.03), w = p * W; return html`<button style="flex:${p} 1 0;--k:${x[2]}" aria-label="${x[0]}: ${power(x[1])}" title="${x[0]}: ${power(x[1])}" @click=${() => this.go(x[4])}>${w > 20 ? html`<span class="dir ${x[5] ?? ""}"><ha-icon .icon=${x[3]}></ha-icon>${x[5] && w > 32 ? html`<ha-icon class="aw" icon="mdi:arrow-right-thick"></ha-icon>` : nothing}</span>` : nothing}${val && w > (x[5] ? 88 : 74) ? html`<b>${power(x[1])}</b>` : nothing}</button>`; })}</div>`; };
    return html`<div class="one"><div class="ob">${look === "both" ? row(from, "br top", false) : nothing}${from.length ? row(from, `tr ${look === "both" ? "plain" : ""}`, true) : html`<div class="tr"></div>`}${look === "plain" ? nothing : row(to, "br", true)}</div>
      ${isNaN(soc) ? nothing : html`<button class="so" aria-label="${t("Akku-Ladestand")}: ${num(soc, 0)} %" @click=${() => this.go(c.soc)}><ha-icon .icon=${lvl}></ha-icon>${num(soc, 0)} %</button>`}</div>`;
  }
  render() { return this.hass && this.config ? html`${this.config.flow === "none" ? nothing : this.config.flow === "bars" ? this.bars() : this.flow()}${this.chart()}${this.rest()}` : nothing; }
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
    .one{display:flex;gap:8px;padding:4px 6px 10px;--mdc-icon-size:17px}.ob{flex:1;min-width:0}.tr{display:flex;gap:2px;height:34px;border-radius:min(17px,var(--r));overflow:hidden;background:var(--trk)}.one button{display:flex;align-items:center;justify-content:center;gap:5px;min-width:0;overflow:hidden;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:13px}.one b{font-weight:680}.dir{display:flex;align-items:center;gap:1px}.dir.in{flex-direction:row-reverse}.dir .aw{--mdc-icon-size:15px}.tr button{background:var(--k);color:#0a0b0d;transition:flex .4s}.tr.plain ha-icon{display:none}
    .br{display:flex;gap:4px;height:25px;margin-top:3px;padding:0 1px}.br button{color:var(--ink);font-size:12px;padding-top:2px;border:1.5px solid color-mix(in srgb,var(--k) 62%,transparent);border-top:0;border-radius:0 0 11px 11px}.br ha-icon{color:var(--k)}.br b{font-weight:600}.br.top{margin:0 0 3px}.br.top button{border-top:1.5px solid color-mix(in srgb,var(--k) 62%,transparent);border-bottom:0;border-radius:11px 11px 0 0;padding:0 0 2px}
    .one .so{flex:none;height:34px;font-weight:640;color:var(--ink)}.so ha-icon{color:var(--gr)}.mut{color:var(--mut);text-align:center}`];
}
