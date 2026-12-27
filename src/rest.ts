// Ruheansicht: als Smart Mirror dauerhaft oder am Wandpanel nach einer Zeit ohne Berührung.
import { LitElement, html, svg, css, nothing, type TemplateResult } from "lit";
import { type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import * as C from "./cal.ts";
import { settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors } from "./style.ts";
import { curve } from "./chart.ts";
import { history as past } from "./history.ts";
import { prices, type Price } from "./prices.ts";
import { power, tone, watt } from "./power.ts";
import { alerts, cents, floorOf } from "./house.ts";
import { forecast, wxIcon } from "./weather.ts";
import { hour, rainText, wet, type Hour } from "./wx.ts";
import { playing } from "./twins.ts";
import { car, cars } from "./vehicle.ts";
import { board } from "./extra.ts";
import { freeOpen, openWindow, shut } from "./window.ts";
import * as Q from "./quiet.ts";
// ---------- Aufgaben: ein Abonnement je Liste ----------
class Todos extends EventTarget {
  private m = new Map<string, { n: number; l?: Q.Todo[]; off: any }>();
  use(h: Hass, id: string) { const x = this.m.get(id); if (x) { x.n++; return; } const e = { n: 1, off: undefined as any, l: undefined as any }; this.m.set(id, e); e.off = h.connection.subscribeMessage((r: any) => { e.l = r.items ?? []; this.dispatchEvent(new Event("change")); }, { type: "todo/item/subscribe", entity_id: id }).catch(() => undefined); }
  free(id: string) { const x = this.m.get(id); if (!x || --x.n > 0) return; this.m.delete(id); Promise.resolve(x.off).then((off: any) => off?.()).catch(() => {}); }
  get(h: Hass, ids: string[]): Q.Todo[] { return ids.flatMap((id) => ((h.demo ? h.todos?.[id] : this.m.get(id)?.l) ?? []).map((x: Q.Todo) => ({ ...x, list: id }))); }
}
const todos: Todos = ((globalThis as any).__rondoTodos ??= new Todos());
const TINT = (c?: string, night = false) => (/rain|pour|hail|lightning/.test(c ?? "") ? "#6db3ff" : /snow/.test(c ?? "") ? "#dcecff" : night ? "#b9c4e6" : /sunny|clear/.test(c ?? "") ? "#ffc447" : /partly/.test(c ?? "") ? "#ffd36b" : "#b4b8c0");
const fade = (i: number, n: number) => (n < 4 ? 1 : Math.max(0.2, 1 - Math.max(0, i - (n - 5)) * 0.19));
let uid = 0;

export class RondoRest extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, full: { type: Boolean, reflect: true }, live: { type: Boolean }, _n: { state: true } };
  declare hass: Hass; declare config: Obj; declare full: boolean; declare live: boolean; declare _n: number;
  private id0 = ++uid; private wx?: string; private td: string[] = []; private tm: any; private late: any; private at = 0; private S!: Q.Source; private force = false;
  private upd = () => { this.force = true; this.requestUpdate(); };
  connectedCallback() { super.connectedCallback(); for (const s of [settings, forecast, prices, past, C.events, todos]) s.addEventListener("change", this.upd); this.tick(); this.upd(); }
  disconnectedCallback() { super.disconnectedCallback(); for (const s of [settings, forecast, prices, past, C.events, todos]) s.removeEventListener("change", this.upd); clearTimeout(this.tm); clearTimeout(this.late); if (this.wx) forecast.free(this.wx); this.wx = undefined; this.td.forEach((id) => todos.free(id)); this.td = []; }
  /** Sekunden werden direkt geschrieben, alles andere zeichnet sich nur zur vollen Minute neu. */
  private tick() { clearTimeout(this.tm); const s = new Date().getSeconds(); this.sec(); if (s === 0) this.upd(); this.tm = setTimeout(() => this.tick(), 1003 - (Date.now() % 1000)); }
  private sec() { const e = this.renderRoot?.querySelector?.(".sec"); if (e) e.textContent = String(new Date().getSeconds()).padStart(2, "0"); return e; }
  updated() { this.sec(); }
  /** Im Haus ändert sich ständig etwas. Fünf Sekunden Abstand reichen hier. */
  shouldUpdate(ch: Map<string, any>) { if (this.force) { this.force = false; return true; } if (ch.size !== 1 || !ch.has("hass") || !this.hasUpdated) return true; const w = 5000 - (Date.now() - this.at); if (w <= 0) return true; clearTimeout(this.late); this.late = setTimeout(this.upd, w); return false; }
  willUpdate() {
    const h = this.hass; if (!h || !this.config) return; setLang(h); this.at = Date.now(); this.S = Q.sources(h, this.config, h.demo ? { energy: { power: "sensor.demo_tv_p", price: "sensor.demo_price" }, cars: [{ device: "car1" }] } : { energy: board.energy, cars: board.cars.length ? board.cars : cars(h).map((device) => ({ device })), alerts: board.alerts, weather: board.weather });
    if (h.demo || !this.isConnected) return; const w = this.S.weather; if (w !== this.wx) { if (this.wx) forecast.free(this.wx); this.wx = w; if (w) forecast.use(h, w); }
    const l = this.S.todos; if (l.join() !== this.td.join()) { l.filter((x) => !this.td.includes(x)).forEach((x) => todos.use(h, x)); this.td.filter((x) => !l.includes(x)).forEach((x) => todos.free(x)); this.td = l; }
  }
  private get lc() { return this.hass.locale?.language ?? "de"; }
  private time = (d: Date | number) => { const f = this.hass.locale?.time_format; return new Date(d).toLocaleTimeString(this.lc, { hour: "2-digit", minute: "2-digit", hour12: f === "12" ? true : f === "24" ? false : undefined }); };
  private clock = (d: number) => t("{0} Uhr").replace("{0}", String(new Date(d).getHours()));
  private shows(k: string) { return !(this.config.off ?? []).includes(k); }
  private go(c: Obj | undefined) { if (this.live && c) openWindow(this, c, this.hass); }
  private head(n: string, x = "", c?: Obj) { return html`<h4 class=${c && this.live ? "go" : ""} @click=${() => this.go(c)}>${n}<span>${x}</span></h4>`; }
  private row(a: unknown, b: unknown, o = 1, icon?: string, cls = "") { return html`<p class=${cls} style=${o < 1 ? `opacity:${o.toFixed(2)}` : ""}><b>${icon ? html`<ha-icon .icon=${icon}></ha-icon>` : nothing}<span>${a}</span></b><em>${b}</em></p>`; }

  // ---------- Erste Spalte ----------
  private now() {
    const d = new Date(), sky = (this.hass.sky ?? this.hass.states)["sun.sun"]?.attributes, up = sky?.next_rising, dn = sky?.next_setting;
    return html`<div class="hh">${this.time(d)}${settings.anim === "full" ? html`<sup class="sec"></sup>` : nothing}</div><div class="dt">${d.toLocaleDateString(this.lc, { weekday: "long", day: "numeric", month: "long" })}</div><div class="d2">${t("KW")} ${C.week(d)}${up && dn ? `, ${t("Sonne")} ${this.time(new Date(up))} ${t("bis")} ${this.time(new Date(dn))}` : ""}</div>`;
  }
  private events() {
    const ids = this.S.calendars; if (!ids.length || !this.shows("events")) return nothing; const now = new Date(), T = C.day0(now), R = ids.map((id) => C.events.get(this.hass, id, T, C.plus(T, 14))), l = C.sorted(R.flatMap((r) => r.l ?? [])).filter((x) => +x.e > +now), week = l.filter((x) => +x.s < +C.plus(T, 7)).length, s = l.slice(0, 7);
    return html`${this.head(t("Termine"), week ? `${week} ${t("in 7 Tagen")}` : "", { entity: ids[0], calendars: ids })}${s.length ? s.map((x, i) => this.row(x.sum, Q.whenText(+x.s < +T ? T : x.s, x.all, now, this.lc, this.time, [t("heute"), t("morgen"), t("jetzt")]), fade(i, s.length))) : html`<p class="no">${t(R.some((r) => !r.l && !r.bad) ? "Lädt" : "Keine Termine")}</p>`}`;
  }
  private todo() {
    if (!this.shows("todo")) return nothing; const l = Q.open(todos.get(this.hass, this.S.todos)); if (!l.length) return nothing; const now = new Date(), s = l.slice(0, 5);
    return html`${this.head(t("Zu tun"), l.length > 5 ? `${l.length}` : "")}${s.map((x, i) => { const all = x.due?.length === 10, d = x.due ? new Date(all ? `${x.due}T00:00` : x.due) : undefined, late = d && +d < (all ? +C.day0(now) : +now); return this.row(x.summary, d ? (late ? t("überfällig") : Q.whenText(d, !!all, now, this.lc, this.time, [t("heute"), t("morgen"), t("jetzt")])) : "", fade(i, s.length), "mdi:checkbox-blank-circle-outline", late ? "late" : ""); })}`;
  }

  // ---------- Zweite Spalte ----------
  private fc(k: "hourly" | "daily"): Hour[] { const l: Hour[] = (this.hass.demo ? this.hass.forecast?.[k] : forecast.get(this.S.weather!, k)) ?? []; return k === "hourly" ? l.filter((x) => +new Date(x.datetime) > Date.now() - 36e5) : l; }
  private weather() {
    const h = this.hass, id = this.S.weather; if (!id) return nothing; const s = h.states[id], a = H.attr(h, id), H1 = this.fc("hourly"), D = this.fc("daily"), sun = (h.sky ?? h.states)["sun.sun"], night = Q.dark(sun, Date.now()), day = D[0], span = day?.temperature !== undefined && day?.templow !== undefined ? t("{0} bis {1}°").replace("{0}", num(day.templow, 0)).replace("{1}", num(day.temperature, 0)) : "", hrs = H1.slice(0, 8), mm = Math.max(1.5, ...hrs.map((x) => x.precipitation ?? 0)), rain = hrs.some((x) => (x.precipitation ?? 0) >= 0.1), today = new Date().toDateString(), days = D.filter((x) => new Date(x.datetime).toDateString() !== today).slice(0, 6);
    return html`<div class="wt ${this.live ? "go" : ""}" @click=${() => this.go({ entity: id })}><ha-icon style="color:${TINT(s.state, night)}" .icon=${wxIcon(s.state, night)}></ha-icon><div class="hh">${num(+a.temperature, 1)}°</div></div><div class="dt">${[h.formatEntityState?.(s) ?? s.state, span].filter(Boolean).join(", ")}</div><div class="d2">${rainText(H1)}</div>
      ${this.shows("hours") && hrs.length > 2 ? html`${this.head(t("Nächste Stunden"), rain ? a.precipitation_unit ?? "mm" : "")}<div class="hs ${rain ? "" : "dry"}">${hrs.map((x, i) => { const n = Q.dark(sun, +new Date(x.datetime)); return html`<div style="opacity:${(1 - i * 0.09).toFixed(2)}"><small>${hour(x.datetime)}</small><ha-icon style="color:${TINT(x.condition, n)}" .icon=${wxIcon(x.condition === "sunny" && n ? "clear-night" : x.condition, n)}></ha-icon><b>${num(x.temperature!, 0)}°</b>${wet(x) && x.precipitation ? html`<i style="height:${Math.max(6, (x.precipitation / mm) * 100)}%" title=${num(x.precipitation)}></i>` : nothing}</div>`; })}</div>` : nothing}
      ${this.shows("days") && days.length ? html`${this.head(t("Vorhersage"))}${days.map((x, i) => this.row(new Date(x.datetime).toLocaleDateString(this.lc, { weekday: "long" }), html`<ha-icon style="color:${TINT(x.condition)}" .icon=${wxIcon(x.condition)}></ha-icon><u>${num(x.temperature!, 0)}°</u><u class="lo">${x.templow == null ? "" : `${num(x.templow, 0)}°`}</u>`, fade(i, days.length), undefined, "fc"))}` : nothing}`;
  }

  // ---------- Dritte Spalte ----------
  private line(p: [number, number][], c: string, k: string, hgt = 58) {
    const W = 330, x0 = p[0][0], x1 = p.at(-1)![0], v = p.map((q) => q[1]), lo = Math.min(...v), hi = Math.max(...v), P = p.map((q): [number, number] => [((q[0] - x0) / (x1 - x0 || 1)) * W, hgt - 3 - ((q[1] - lo) / (hi - lo || 1)) * (hgt - 8)]), g = `r${this.id0}${k}`;
    return html`<svg class="cu" viewBox="0 0 ${W} ${hgt}" preserveAspectRatio="none" aria-hidden="true">${svg`<defs><linearGradient id=${g}><stop stop-color=${c} stop-opacity=".12"/><stop offset=".3" stop-color=${c}/></linearGradient><linearGradient id=${g + "f"} x2="0" y2="1"><stop stop-color=${c} stop-opacity=".28"/><stop offset="1" stop-color=${c} stop-opacity="0"/></linearGradient></defs><path d="${curve(P)}V${hgt}H0Z" fill="url(#${g}f)"/><path d=${curve(P)} fill="none" stroke="url(#${g})" stroke-width="2.4" vector-effect="non-scaling-stroke"/>`}</svg>`;
  }
  private energy() {
    const h = this.hass, e = this.S.energy, now = Date.now(), w = watt(h, e.power), pr: Price[] = e.price || !h.demo ? prices.all(h, e) : [], d = Q.deal(pr, now), v = d?.v ?? cents(h, e.price); if (w === undefined && v === undefined) return nothing;
    const big = w !== undefined && Math.abs(w) >= 1000, raw = e.power && this.shows("power") ? (past.get(h, e.power, 24) ?? []) : [], step = Math.max(1, Math.ceil(raw.length / 60)), P: [number, number][] = []; for (let i = 0; i < raw.length; i += step) { const q = raw.slice(i, i + step); P.push([q[0][0], q.reduce((s, x) => s + x[1], 0) / q.length]); }
    const F = pr.filter((x) => x[0] > now - 36e5 && x[0] < now + 30 * 36e5), k = parseFloat(h.states[e.energy]?.state), m = parseFloat(h.states[e.cost]?.state), txt = v === undefined ? "" : `${num(v, 0)} ct${d?.at === undefined ? "" : `, ${t(d.cheap ? "günstig bis" : "günstig ab")} ${this.clock(d.at)}`}`, sub = [isNaN(k) ? "" : `${t("heute")} ${num(k, 1)} kWh`, isNaN(m) ? "" : `${num(m, 2)} €`].filter(Boolean).join(", ");
    return html`<div class="pw ${this.live && board.energy ? "go" : ""}" @click=${() => this.go(board.energy)}>${w === undefined ? nothing : html`<div class="hh sm">${big ? num(w / 1000, 2, 1) : num(w, 0)}<sup>${big ? "kW" : "W"}</sup></div>`}<div><div class="dt">${txt}</div><div class="d2">${sub}</div></div></div>${P.length > 3 ? this.line(P, "#ffc447", "p") : nothing}
      ${this.shows("price") && F.length > 4 && d ? html`${this.head(t("Strompreis"), new Date(F.at(-1)![0]).getDate() === new Date(now).getDate() ? t("heute") : t("heute und morgen"))}${this.line(F, tone(d.v, d.lo, d.hi).replace("var(--gr)", "#5fd38a").replace("var(--ye)", "#ffd36b").replace("var(--re)", "#ff6b5e"), "c", 50)}<div class="tk"><span>${t("jetzt")}</span><span>${d.best !== undefined && d.best > now ? `${this.clock(d.best)}, ${num(d.lo, 0)} ct` : ""}</span><span>${this.clock(F.at(-1)![0])}</span></div>` : nothing}`;
  }
  private house() {
    if (!this.shows("house")) return nothing; const h = this.hass, l: TemplateResult[] = [], add = (i: string, a: string, b: string, cls = "") => l.push(this.row(a, b, 1, i, cls)), bad = h.demo ? [] : alerts(h, this.S.alerts);
    for (const x of bad.slice(0, 3)) add(x.i, x.n, x.s, "late");
    const all = floorOf(h, "all"), fl = Object.values<any>(h.floors ?? {}).sort((a, b) => (a.level ?? 0) - (b.level ?? 0)).map((f) => [f.name, floorOf(h, f.floor_id).on.length] as const).filter((x) => x[1]);
    if (all.lamps.length) add("mdi:lightbulb", all.on.length ? `${all.on.length} ${t(all.on.length === 1 ? "Lampe an" : "Lampen an")}` : t("Alle Lampen aus"), fl.map((x) => `${x[0]} ${x[1]}`).join(", "));
    if (all.open.length) add("mdi:window-open-variant", `${all.open.length} ${t(all.open.length === 1 ? "Fenster offen" : "Fenster offen")}`, [...new Set(all.open.map((id) => h.areas?.[H.areaOf(h, id)]?.name ?? H.label(h, id)))].slice(0, 2).join(", "));
    const ti = Q.indoor(h), to = this.S.weather ? H.attr(h, this.S.weather).temperature : undefined; if (ti !== undefined) add("mdi:thermometer", `${num(ti, 1)}° ${t("im Haus")}`, to === undefined ? "" : `${t("außen")} ${num(+to, 1)}°`);
    const k = this.S.lock, s = k && h.states[k]; if (s && ["locked", "unlocked"].includes(s.state)) { const d = new Date(s.last_changed), same = d.toDateString() === new Date().toDateString(); add(s.state === "locked" ? "mdi:lock" : "mdi:lock-open-variant", `${this.config.lock_name ?? h.areas?.[H.areaOf(h, k)]?.name ?? H.label(h, k)} ${t(s.state === "locked" ? "verriegelt" : "entriegelt")}`, same ? `${t("seit")} ${this.time(d)}` : "", s.state === "locked" ? "" : "warn"); }
    for (const c of this.S.cars.slice(0, 2)) { const v = car(h, c), n = c.name ?? h.devices?.[c.device]?.name_by_user ?? h.devices?.[c.device]?.name ?? t("Auto"), o = v.opens.some((x) => x.open); if (v.soc === undefined && v.fuel === undefined && v.litres === undefined) continue; add(v.drive === "ice" ? "mdi:car" : "mdi:car-electric", `${n} ${v.soc !== undefined ? `${num(v.soc, 0)} %` : v.litres !== undefined ? `${num(v.litres, 0)} l` : `${num(v.fuel, 0)} %`}`, o ? t("offen") : v.charging ? (v.end ? `${t("voll um")} ${this.time(v.end)}` : t("Lädt")) : v.range !== undefined ? `${num(v.range, 0)} km` : "", o ? "warn" : ""); }
    return l.length ? html`${this.head(t("Haus"))}${l}` : nothing;
  }
  private music() { if (!this.shows("music")) return nothing; const l = playing(this.hass).filter((p) => p.playing && p.title).slice(0, 2); return l.length ? html`${this.head(t("Musik"))}${l.map((p) => this.row([p.title, p.by].filter(Boolean).join(", "), p.room ?? p.name, 1, p.film ? "mdi:filmstrip" : "mdi:music-note"))}` : nothing; }
  render() {
    const h = this.hass; if (!h || !this.config) return nothing; const [x, y] = this.full ? Q.drift(Math.floor(Date.now() / 6e4)) : [0, 0], bg = this.config.bg === "image", own = this.config.image, view = bg && !own ? HV() : undefined;
    return html`<div class="m ${bg ? "ph" : ""}" style=${bg ? `--im:${own ? `url("${encodeURI(own)}")` : view ?? "none"}` : ""}><div class="g" style="transform:translate(${x}px,${y}px)"><section>${this.now()}${this.events()}${this.todo()}</section><section>${this.weather()}</section><section>${this.energy()}${this.house()}${this.music()}</section></div></div>`;
  }
  static styles = [colors, css`:host{display:block;container-type:size;height:100%;min-height:0;font-family:Roboto,var(--ha-font-family-body,sans-serif);-webkit-user-select:none;user-select:none}ha-icon{display:grid;place-items:center;flex:none;width:var(--mdc-icon-size);height:var(--mdc-icon-size)}
    .m{position:relative;height:100%;background:#000;color:#f6f7f9;overflow:hidden;font-weight:300;font-size:clamp(10.5px,min(1.29cqw,2.06cqh),30px);line-height:1.3}.ph{background:linear-gradient(#0a0814b8,#0a0814c7),var(--im) center/cover no-repeat #0c0a14}
    .g{position:absolute;inset:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3em;padding:2.1em 2.75em}section{min-width:0;min-height:0;overflow:hidden;mask:linear-gradient(#000 calc(100% - 3.4em),transparent);-webkit-mask:linear-gradient(#000 calc(100% - 3.4em),transparent)}
    .hh{font-size:6.5em;font-weight:200;line-height:1;letter-spacing:-.038em;width:max-content;font-variant-numeric:tabular-nums;color:#e9ebef}@supports (background-clip:text){.hh{background:linear-gradient(#fff 40%,#8e939c);-webkit-background-clip:text;background-clip:text;color:transparent}}sup{font-size:.27em;letter-spacing:0;vertical-align:2.05em;margin-left:.3em;line-height:0;color:#8e939c}.sm{font-size:4.6em}.sm sup{font-size:.3em;vertical-align:1.6em}
    .dt{font-size:1.37em;margin-top:.18em;white-space:nowrap;overflow:hidden;mask:linear-gradient(90deg,#000 92%,transparent);-webkit-mask:linear-gradient(90deg,#000 92%,transparent)}.d2{font-size:.97em;color:#9a9ea7;margin-top:.15em;min-height:1.3em}.wt{display:flex;gap:1.1em;align-items:center}.wt ha-icon{--mdc-icon-size:5.75em}.pw{display:flex;align-items:center;gap:1.1em;height:6.5em}.pw>div:last-child{min-width:0;flex:1}.pw .dt{font-size:1.03em}
    .cu{display:block;width:100%;height:3.6em;margin-top:1.6em}h4+.cu{margin-top:0;height:3.1em}.tk{display:flex;justify-content:space-between;color:#8e939c;font-size:.81em;min-height:1.3em}
    h4{font-size:.81em;font-weight:600;color:#c5c8cf;margin:1.9em 0 .54em;padding-bottom:.46em;display:flex;justify-content:space-between;border-bottom:1px solid;border-image:linear-gradient(90deg,#8e939c,transparent) 1}h4 span{color:#8e939c;font-weight:400}
    p{display:flex;justify-content:space-between;align-items:center;font-size:1.19em;height:1.95em;gap:.65em;margin:0}p>b{font-weight:400;display:flex;gap:.58em;align-items:center;white-space:nowrap;overflow:hidden;flex:1;min-width:0;mask:linear-gradient(90deg,#000 88%,transparent);-webkit-mask:linear-gradient(90deg,#000 88%,transparent)}p b ha-icon{--mdc-icon-size:1.16em}p em{font-style:normal;color:#b4b8c0;font-size:.84em;white-space:nowrap}.no{color:#8e939c;font-size:1em}.late b{color:#ff8478}.late em{color:#ff8478}.warn b{color:#ffc98a}
    .fc em{display:flex;align-items:center;gap:.75em;font-size:.95em}.fc em ha-icon{--mdc-icon-size:1.38em}u{text-decoration:none;width:2em;text-align:right;color:#f6f7f9}.lo{color:#8e939c}.hs{display:grid;grid-template-columns:repeat(8,1fr);text-align:center;height:6.9em}.hs.dry{height:4.6em}.hs>div{display:grid;justify-items:center;align-content:start;gap:.2em;grid-template-rows:auto auto auto 1fr;height:100%}.hs small{font-size:.8em;color:#9a9ea7}.hs ha-icon{--mdc-icon-size:1.75em}.hs b{font-weight:400}.hs i{align-self:end;width:1em;border-radius:.25em .25em 0 0;background:linear-gradient(#6db3ff,#6db3ff33)}.go{cursor:pointer}
    @container (max-width:899px){.m{font-size:clamp(10.5px,min(1.95cqw,2.3cqh),26px)}.g{grid-template-columns:repeat(2,minmax(0,1fr))}section:nth-child(3){display:none}}
    @container (max-width:899px) and (min-height:1000px){.m{font-size:min(1.8cqw,1.12cqh)}.g{grid-template-rows:max-content minmax(0,1fr);gap:1.4em 3em}section:nth-child(3){display:block;grid-column:1/-1}}
    @container (max-width:559px){.m{font-size:clamp(11px,3.5cqw,17px)}.g{position:relative;grid-template-columns:minmax(0,1fr);grid-template-rows:none;grid-auto-rows:max-content;gap:2em;padding:1.5em}.hh{font-size:4.9em}.wt ha-icon{--mdc-icon-size:4em}section{overflow:visible;mask:none;-webkit-mask:none}section:nth-child(3){display:block}.m{height:auto;min-height:100%}}
    @container (max-width:559px) and (max-height:620px){section:nth-child(2) :is(h4,.hs,p){display:none}.m{height:100%}.g{grid-template-columns:1.25fr 1fr;gap:1em 1.2em;padding:1.2em}.hh{font-size:3.7em}.wt{gap:.5em}.wt ha-icon{--mdc-icon-size:2.7em}.dt{font-size:1.05em}.d2{font-size:.85em}section:nth-child(1){display:contents}section:nth-child(1)>*{grid-column:1/-1}section:nth-child(1)>:is(.hh,.dt,.d2){grid-column:1;margin:0}section:nth-child(2){grid-column:2;grid-row:1/4}section:nth-child(3){display:none}.g{align-content:start;row-gap:0;height:100%;box-sizing:border-box;mask:linear-gradient(#000 calc(100% - 4em),transparent);-webkit-mask:linear-gradient(#000 calc(100% - 4em),transparent)}.g h4{margin-top:1.2em}}`];
}
/** Hintergrund der offenen Ansicht. */
function HV(): string | undefined { let r: any = document; for (const s of ["home-assistant", "home-assistant-main", "ha-panel-lovelace", "hui-root"]) r = r?.querySelector(s)?.shadowRoot; for (const e of [r?.querySelector("hui-view-background"), r?.querySelector("hui-view-container"), r?.querySelector("hui-view"), document.documentElement]) { if (!e) continue; const c = getComputedStyle(e), v = c.backgroundImage !== "none" ? c.backgroundImage : c.getPropertyValue("--view-background") || c.getPropertyValue("--lovelace-background"), u = /url\([^)]*\)|(?:linear|radial)-gradient\(.*\)/.exec(v ?? "")?.[0]; if (u) return u; } return undefined; }

let shown: RondoRestHost | undefined;
/** Ebene der gerade sichtbaren Ruheansicht. Erinnerungen legen sich hinein. */
export const restEl = (): HTMLElement | undefined => shown?.layer;
const onReminder = (e: Event) => e.composedPath().some((x: any) => x?.localName === "rondo-remind");
/** Die Karte im Dashboard: dauerhaft sichtbar oder unsichtbar wartend, bis niemand mehr tippt. */
export class RondoRestHost extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, edit: { type: Boolean }, preview: { type: Boolean } };
  declare hass: Hass; declare config: Obj; declare edit: boolean; declare preview: boolean; private tm: any; private el?: HTMLElement; get layer() { return this.el; } private view?: RondoRest; private eat = 0;
  private get always() { return this.config?.mode === "always"; }
  private get wait() { return Math.max(10, +(this.config?.after ?? 120)) * 1000; }
  private arm = () => { clearTimeout(this.tm); if (this.isConnected && !this.always && !this.edit && !this.preview) this.tm = setTimeout(() => this.rest(), this.wait); };
  /** Die erste Berührung weckt nur auf und löst darunter nichts aus. */
  private touch = (e: Event) => { if (this.el && onReminder(e)) return; if (this.el) { e.preventDefault(); e.stopImmediatePropagation(); if (e.type === "pointerdown" || e.type === "keydown") { this.eat = Date.now(); this.wake(); } return; } if (Date.now() - this.eat < 600 && e.type !== "keydown") { e.preventDefault(); e.stopImmediatePropagation(); return; } if (e.type !== "click") this.arm(); };
  /** Am PC zählt auch die Maus, am Wandpanel gibt es keine. */
  private moved = 0; private move = (e: PointerEvent) => { if (e.pointerType !== "mouse" || Math.abs(e.movementX) + Math.abs(e.movementY) < 3 || Date.now() - this.moved < 1000) return; this.moved = Date.now(); if (this.el && onReminder(e)) return; if (this.el) this.eat = this.moved; this.wake(); };
  private EV = ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup", "click", "wheel", "keydown"] as const;
  private over = () => { this.wake(true); };
  connectedCallback() { super.connectedCallback(); for (const e of this.EV) addEventListener(e, this.touch, { capture: true, passive: false }); addEventListener("pointermove", this.move, { passive: true }); addEventListener("rondo-window", this.over); addEventListener("location-changed", this.over); this.arm(); }
  disconnectedCallback() { super.disconnectedCallback(); for (const e of this.EV) removeEventListener(e, this.touch, { capture: true }); removeEventListener("pointermove", this.move); removeEventListener("rondo-window", this.over); removeEventListener("location-changed", this.over); clearTimeout(this.tm); this.wake(true); clearTimeout(this.tm); }
  rest(now = false) {
    if (this.el || shown) return; const ok = Q.mayRest({ edit: this.edit || /[?&]edit=1/.test(location.search), hidden: document.hidden, free: freeOpen(), width: innerWidth, min: +(this.config.from ?? 700) }); if (!ok && !now) return this.arm();
    shut(); shown = this; const d = (this.el = document.createElement("div")), v = (this.view = document.createElement("rondo-rest") as any as RondoRest); v.full = true; v.hass = this.hass; v.config = this.config; d.append(v); d.setAttribute("popover", "manual"); d.setAttribute("role", "img"); d.setAttribute("aria-label", t("Ruheansicht, zum Aufwecken tippen"));
    d.style.cssText = `position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;overflow:hidden;background:#000;z-index:99999;opacity:0;transition:opacity ${settings.anim === "off" ? 0 : 0.9}s`; document.body.append(d); try { (d as any).showPopover(); } catch { /* ältere Browser zeigen es über den Stapelwert */ } requestAnimationFrame(() => requestAnimationFrame(() => (d.style.opacity = "1"))); dispatchEvent(new Event("rondo-rest"));
  }
  private wake(fast = false) { const d = this.el; if (!d) { this.arm(); return; } this.el = undefined; this.view = undefined; shown = undefined; dispatchEvent(new Event("rondo-rest")); d.style.transition = `opacity ${fast || settings.anim === "off" ? 0 : 0.22}s`; d.style.pointerEvents = "none"; d.style.opacity = "0"; setTimeout(() => d.remove(), fast ? 0 : 260); this.arm(); }
  willUpdate(ch: Map<string, any>) { if (this.hass) setLang(this.hass); if (ch.has("config") || ch.has("edit") || ch.has("preview")) this.arm(); if (this.view) { this.view.hass = this.hass; if (ch.has("config")) this.view.config = this.config; } }
  updated() { const off = !this.edit && !this.preview && !this.always, host = (this.getRootNode() as ShadowRoot).host as HTMLElement; if (host && host.hidden !== off) { host.hidden = off; host.dispatchEvent(new CustomEvent("card-visibility-changed", { detail: { value: !off }, bubbles: true, composed: true })); } }
  render() {
    const h = this.hass, c = this.config; if (!h || !c || (!this.edit && !this.preview && !this.always)) return nothing; const real = this.always && !this.edit && !this.preview;
    return html`<div class=${real ? "all" : "pv"}><rondo-rest .hass=${h} .config=${c} ?live=${real}></rondo-rest></div>`;
  }
  static styles = css`:host{display:block}.pv{height:0;padding-bottom:62.5%;position:relative;border-radius:18px;overflow:hidden;pointer-events:none}.pv rondo-rest{position:absolute;inset:0}.all{height:max(480px,calc(100dvh - var(--header-height,56px) - var(--rondo-rest-gap,24px)));border-radius:18px;overflow:hidden}@media (max-width:599px){.all{height:auto}.all rondo-rest{container-type:inline-size;height:auto}}`;
}
