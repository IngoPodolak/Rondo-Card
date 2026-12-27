// Baut aus der Aufzeichnung von Home Assistant die Verläufe für Räume, Geräte und ganze Gewerke.
import { LitElement, html, css, nothing } from "lit";
import { live, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { iconOf } from "./auto.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks } from "./style.ts";
import { thin } from "./history.ts";
import { hourly, prices } from "./prices.ts";
import { causes, infer, LOOK, what, type Cause } from "./cause.ts";
import type { Pt } from "./chart.ts";
import { type Lane, type Line, type Mark, type Trend } from "./trend.ts";
const HOUR = 36e5, WARM = ["var(--bl)", "var(--gr)", "var(--ye)", "var(--or)"], PAL = ["var(--or)", "var(--pu)", "var(--te)", "var(--bl)", "var(--gr)", "var(--ye)", "var(--re)", "var(--cy)"], GONE = ["unavailable", "unknown"];
export interface Row { t: number; s: string; a: Obj }
type Rows = Record<string, Row[]>;
/** Zustände mit Angaben, bei Sensoren über lange Zeit die Langzeitstatistik. */
class Records extends EventTarget {
  private m = new Map<string, { at: number; r?: Rows }>();
  get(h: Hass, ids: string[], hours: number): Rows | undefined {
    if (h.demo) return Object.fromEntries(ids.map((id) => [id, fake(h, id, hours)])); const k = `${ids.join()}|${hours}`, x = this.m.get(k);
    if (!x || Date.now() - x.at > (hours > 24 ? 9e5 : 12e4)) { this.m.set(k, { at: Date.now(), r: x?.r }); this.load(h, ids, hours, k); } return x?.r;
  }
  private async load(h: Hass, ids: string[], hours: number, k: string) {
    const now = Date.now(), from = now - hours * HOUR, start_time = new Date(from).toISOString(), r: Rows = {};
    try {
      if (hours > 240) { const s = await h.callWS({ type: "recorder/statistics_during_period", start_time, end_time: new Date(now).toISOString(), statistic_ids: ids, period: "hour", types: ["mean"] }); for (const id of ids) r[id] = (s[id] ?? []).filter((x: any) => x.mean != null).map((x: any) => ({ t: +new Date(x.start), s: String(x.mean), a: {} })); }
      else { const s = await h.callWS({ type: "history/history_during_period", start_time, end_time: new Date(now).toISOString(), entity_ids: ids, minimal_response: false, no_attributes: false, significant_changes_only: false }); for (const id of ids) r[id] = rows(s[id] ?? [], from); }
      this.m.set(k, { at: now, r });
    } catch { this.m.set(k, { at: now - (hours > 24 ? 9e5 : 12e4) + 2e4, r: this.m.get(k)?.r ?? {} }); setTimeout(() => this.dispatchEvent(new Event("change")), 21e3); }
    if (this.m.size > 40) this.m.delete(this.m.keys().next().value!); this.dispatchEvent(new Event("change"));
  }
}
export const rows = (l: any[], from: number): Row[] => { let a: Obj = {}; return l.map((x) => { a = x.a ?? x.attributes ?? a; return { t: Math.max(from, (x.lu ?? x.lc ?? 0) * 1000 || +new Date(x.last_updated ?? x.last_changed)), s: x.s ?? x.state, a }; }); };
export const records: Records = ((globalThis as any).__rondoRecords ??= new Records());
/** Zeiten, in denen etwas zutrifft. */
export function spans(l: Row[], ok: (r: Row) => boolean, to: number): [number, number][] { const o: [number, number][] = []; let a: number | undefined; for (const r of l) { const y = ok(r); if (y && a === undefined) a = r.t; else if (!y && a !== undefined) { if (r.t > a) o.push([a, r.t]); a = undefined; } } if (a !== undefined) o.push([a, to]); return o; }
/** Überlappende Zeiten mehrerer Geräte zu einer Spur zusammenlegen. */
export function union(l: [number, number][][]): [number, number][] { const o: [number, number][] = []; for (const [a, b] of l.flat().sort((x, y) => x[0] - y[0])) { const p = o[o.length - 1]; if (p && a <= p[1]) p[1] = Math.max(p[1], b); else o.push([a, b]); } return o; }
const series = (l: Row[], f: (r: Row) => number, to: number, n = 96): Pt[] => { const p: Pt[] = l.filter((r) => !GONE.includes(r.s)).map((r) => [r.t, f(r)] as Pt).filter((q) => !isNaN(q[1])); if (!p.length) return p; const first = p[0], end: Pt = [to, p[p.length - 1][1]], q = thin([...p, end], n); if (q[0][0] > first[0]) q.unshift(first); if (q[q.length - 1][0] < to) q.push(end); return q; };
/** Stufen behalten jeden Wechsel, gleiche Werte hintereinander fallen weg. */
const steps = (l: Row[], f: (r: Row) => number, to: number): Pt[] => { const p: Pt[] = []; for (const r of l) { if (GONE.includes(r.s)) continue; const v = f(r); if (!isNaN(v) && (!p.length || p[p.length - 1][1] !== v)) p.push([r.t, v]); } if (p.length) p.push([to, p[p.length - 1][1]]); return p; };
const heats = (r: Row) => { const a = r.a, act = a.hvac_action; return act ? ["heating", "preheating"].includes(act) : ["heat", "auto", "heat_cool"].includes(r.s) && a.temperature > a.current_temperature; }, cools = (r: Row) => (r.a.hvac_action ? r.a.hvac_action === "cooling" : r.s === "cool" && a0(r) < r.a.current_temperature), a0 = (r: Row) => r.a.temperature ?? Infinity;
const on = (r: Row) => r.s === "on", mark = (h: Hass, c: Cause, x: Partial<Mark>, name = ""): Mark => ({ t: c.t, c: LOOK[c.k][1], icon: LOOK[c.k][0], i: c.i, what: what(h, c, name), who: c.n, guess: c.guess, ...x });
const unit = (h: Hass, id: string) => String(H.attr(h, id).unit_of_measurement ?? ""), stat = (h: Hass, id?: string) => !!id && H.dom(id) === "sensor" && !!H.attr(h, id).state_class;
const degree = (h: Hass) => h.config?.unit_system?.temperature ?? "°C";
/** Melder eines Raums: Präsenz, eigenes Lichtobjekt und Sperre gehören zusammen. */
const detectors = (r: H.Room) => ({ ids: [...r.motion, ...r.relays, ...r.guards], solve: (C: Cause[], R: Rows, to: number) => { const S = (l: string[], ok = on) => l.flatMap((id) => spans(R[id] ?? [], ok, to)); return infer(C, S(r.motion), S(r.relays), S(r.guards, (x) => x.s === (r.inv ? "off" : "on"))); } });
/** Was für einen Raum, ein Gerät oder mehrere gezeigt wird. `long`: auch 30 Tage sind möglich. */
export interface Plan { ids: string[]; long: boolean; make(r: Rows, from: number, to: number, C: Cause[]): Trend }
export function planOf(h: Hass, c: Obj): Plan | undefined {
  if (c.ids) return many(h, c.ids, c.area, c.names);
  if (c.area && !c.entity) {
    const r = H.discover(h, { ...(h.demo ? {} : live.rooms[c.area]), ...c }), D = detectors(r), temp = r.temp ?? r.climate, ids = [...new Set([temp, r.hum, r.climate, ...r.lights, ...r.windows, ...D.ids].filter((x): x is string => !!x))]; if (!ids.length) return undefined;
    return { ids, long: stat(h, temp) || stat(h, r.hum), make: (R, from, to, C) => {
      const L: Line[] = [], N: Lane[] = [], M: Mark[] = [], days = to - from > 240 * HOUR;
      if (temp) L.push({ n: t("Temperatur"), c: "var(--or)", grad: WARM, u: degree(h), marks: true, p: series(R[temp] ?? [], (x) => parseFloat(H.dom(temp) === "climate" ? x.a.current_temperature : x.s), to) });
      if (r.hum) L.push({ n: t("Feuchte"), c: "var(--te)", u: "%", d: 0, dash: true, right: L.length > 0, p: series(R[r.hum] ?? [], (x) => parseFloat(x.s), to) });
      if (!days) {
        const lane = (n: string, col: string, icon: string, s: [number, number][], l?: string[]) => { if (l) M.push(...D.solve(C, R, to).filter((q) => l.includes(q.id)).map((q) => mark(h, q, { lane: N.length }, H.dom(q.id) === "light" && l.length > 1 ? H.short(h, q.id, c.area) : ""))); N.push({ n: t(n), c: col, icon, s }); };
        if (r.climate) { const q = R[r.climate] ?? []; lane("Heizt", "var(--or)", "mdi:fire", spans(q, heats, to), [r.climate]); const k = spans(q, cools, to); if (k.length) lane("Kühlt", "var(--cy)", "mdi:snowflake", k); }
        if (r.windows.length) lane("Fenster offen", "var(--re)", "mdi:window-open-variant", union(r.windows.map((id) => spans(R[id] ?? [], on, to))));
        if (r.lights.length) lane("Licht", "var(--ye)", "mdi:lightbulb", union(r.lights.map((id) => spans(R[id] ?? [], on, to))), r.lights);
        if (r.motion.length) lane("Bewegung", "var(--gr)", "mdi:motion-sensor", union(r.motion.map((id) => spans(R[id] ?? [], on, to))));
      } return { from, to, lines: L.filter((l) => l.p.length), lanes: N, marks: M };
    } };
  }
  const id = c.entity; if (!id || !h.states[id]) return undefined; const d = H.dom(id), a = H.attr(h, id), one = (make: Plan["make"], more: string[] = [], long = false): Plan => ({ ids: [id, ...more], long, make }), M = (C: Cause[], x: Partial<Mark> = { line: 0 }) => C.filter((q) => q.id === id).map((q) => mark(h, q, x));
  if (d === "climate" || d === "water_heater") return one((R, from, to, C) => { const q = R[id] ?? [], k = spans(q, cools, to), l: Line[] = [{ n: t("Raum"), c: "var(--or)", grad: WARM, u: degree(h), marks: true, p: series(q, (x) => parseFloat(x.a.current_temperature), to) }, { n: t("Soll"), c: "var(--ink)", u: degree(h), step: true, dash: true, p: steps(q, (x) => (x.s === "off" ? NaN : parseFloat(x.a.temperature)), to) }].filter((x) => x.p.length); return { from, to, h: 160, lines: l, marks: M(C, { line: l.length - 1 }), lanes: [{ n: t("Heizt"), c: "var(--or)", icon: "mdi:fire", s: spans(q, heats, to) }, ...(k.length ? [{ n: t("Kühlt"), c: "var(--cy)", icon: "mdi:snowflake", s: k }] : [])] }; });
  if (d === "cover") { const open = settings.all.cover === "open"; return one((R, from, to, C) => ({ from, to, h: 112, lo: 0, hi: 100, marks: M(C), lines: [{ n: t(open ? "Offen" : "Geschlossen"), c: "var(--bl)", u: "%", d: 0, step: true, p: steps(R[id] ?? [], (x) => { const p = x.a.current_position ?? (x.s === "closed" ? 0 : 100); return open ? p : 100 - p; }, to) }] })); }
  // Home Assistant zeichnet Helligkeit und Farbe nicht auf, nur an und aus. Wer sie geändert hat, zeigt die Marke.
  if (d === "light") { const area = H.areaOf(h, id), D = area ? detectors(H.discover(h, { ...(h.demo ? {} : live.rooms[area]), area })) : undefined; return one((R, from, to, C) => { const s = spans(R[id] ?? [], on, to); return { from, to, marks: M(D ? D.solve(C, R, to) : C, { lane: 0 }), lanes: [{ n: t("Licht"), c: "var(--ye)", icon: "mdi:lightbulb", s }] }; }, D?.ids ?? []); }
  const pw = d === "sensor" ? (a.device_class === "power" ? id : undefined) : H.powerOf(h, id);
  if (pw) return { ids: [...new Set([id, pw])], long: stat(h, pw), make: (R, from, to, C) => {
    const f = unit(h, pw) === "kW" ? 1 : 0.001, p = (R[pw] ?? []).filter((x) => !isNaN(parseFloat(x.s))).map((x) => [x.t, Math.max(0, parseFloat(x.s) * f)] as Pt), n = Math.round((to - from) / HOUR), v = hourly(p, from, n, to), big = n > 48, day = new Date(to); day.setHours(0, 0, 0, 0);
    const per = big ? 24 : 1, bars = Array.from({ length: Math.round(n / per) }, (_, i) => { const q = v.slice(i * per, i * per + per).filter((x): x is number => x !== undefined); return q.length ? q.reduce((s, x) => s + x, 0) : undefined; });
    const T = hourly(p, +day, 24, to).map((x, i) => (x === undefined ? 0 : x * Math.min(1, Math.max(0, (to - (+day + i * HOUR)) / HOUR)))), ct = hourly(prices.get(h, {}), +day, 24), kwh = T.reduce((s, x) => s + x, 0), eur = ct.some((x) => x !== undefined) ? T.reduce((s, x, i) => s + (x * (ct[i] ?? 0)) / 100, 0) : undefined;
    return { from, to, h: 132, bars: { n: t("Verbrauch"), c: "var(--bl)", u: "kWh", d: 2, v: bars }, sum: `${t("heute")} ${num(kwh, 2, 0)} kWh${eur === undefined ? "" : `, ${num(eur, 2)} €`}`, marks: d === "sensor" ? [] : M(C, { line: 0 }) };
  } };
  if (d === "sensor" && !isNaN(parseFloat(h.states[id].state))) { const k = a.device_class, air = ["carbon_dioxide", "volatile_organic_compounds", "pm25", "pm10", "aqi"].includes(k), g = k === "temperature" ? WARM : air ? ["var(--gr)", "var(--ye)", "var(--re)"] : undefined, wins = air && H.areaOf(h, id) ? H.discover(h, { area: H.areaOf(h, id) }).windows : []; return one((R, from, to) => ({ from, to, h: 142, lines: [{ n: H.label(h, id), c: g ? (air ? "var(--ye)" : "var(--or)") : "var(--te)", grad: g, u: unit(h, id), d: air || Math.abs(parseFloat(h.states[id].state)) >= 100 ? 0 : 1, marks: true, p: series(R[id] ?? [], (x) => parseFloat(x.s), to) }], lanes: wins.length && to - from <= 240 * HOUR ? [{ n: t("Fenster offen"), c: "var(--re)", icon: "mdi:window-open-variant", s: union(wins.map((w) => spans(R[w] ?? [], on, to))) }] : [] }), wins, stat(h, id)); }
  if (["binary_sensor", "switch", "fan", "input_boolean", "lock", "humidifier", "media_player", "vacuum", "lawn_mower", "automation"].includes(d)) return many(h, [id]);
  return undefined;
}
const active = (h: Hass, id: string, r: Row) => ({ lock: ["unlocked", "open", "opening", "unlocking"], media_player: ["playing", "on", "paused", "buffering"], vacuum: ["cleaning", "returning"], lawn_mower: ["mowing"], cover: ["open", "opening", "closing"], climate: ["heat", "cool", "auto", "heat_cool", "dry", "fan_only"] } as Obj)[H.dom(id)]?.includes(r.s) ?? r.s === "on";
const tint = (h: Hass, id: string) => (H.isMotion(h, id) ? "var(--gr)" : H.isWindow(h, id) || H.dom(id) === "lock" ? "var(--re)" : H.dom(id) === "light" ? "var(--ye)" : H.dom(id) === "media_player" ? "var(--te)" : "var(--bl)");
/** Mehrere Geräte: je Gerät eine benannte Spur, Temperaturen als gemeinsame Kurven. */
function many(h: Hass, ids: string[], area?: string, names?: Obj): Plan {
  const v = ids.filter((id) => h.states[id]), nums = v.filter((id) => (H.dom(id) === "climate" && H.attr(h, id).current_temperature !== undefined) || (H.dom(id) === "sensor" && !isNaN(parseFloat(h.states[id].state)))), n = (id: string) => names?.[id] ?? (area ? H.short(h, id, area) : H.label(h, id));
  if (nums.length && nums.length === v.length && (v.length > 1 || H.dom(v[0]) === "sensor")) return { ids: v, long: nums.every((id) => stat(h, id)), make: (R, from, to) => ({ from, to, h: 170, lines: v.map((id, i) => ({ n: n(id), c: PAL[i % PAL.length], u: H.dom(id) === "climate" ? "°" : unit(h, id).replace("°C", "°"), area: false, p: series(R[id] ?? [], (x) => parseFloat(H.dom(id) === "climate" ? x.a.current_temperature : x.s), to, 72) })).filter((l) => l.p.length) }) };
  return { ids: v, long: false, make: (R, from, to, C) => ({ from, to, marks: C.map((c) => mark(h, c, { lane: v.indexOf(c.id) })).filter((m) => m.lane! >= 0), lanes: v.map((id) => ({ n: n(id), c: tint(h, id), icon: v.length > 1 ? "mdi:circle" : iconOf(h, id), s: spans(R[id] ?? [], (r) => active(h, id, r), to) })) }) };
}
export class RondoTrends extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, _r: { state: true } };
  declare hass: Hass; declare config: Obj; declare _r: string; private tm: any; private key?: string; private force = false;
  constructor() { super(); this._r = "24"; }
  private upd = () => { this.force = true; this.requestUpdate(); };
  connectedCallback() { super.connectedCallback(); for (const s of [records, causes, prices, settings]) s.addEventListener("change", this.upd); this.tm = setInterval(this.upd, 6e4); }
  disconnectedCallback() { super.disconnectedCallback(); for (const s of [records, causes, prices, settings]) s.removeEventListener("change", this.upd); clearInterval(this.tm); }
  /** Home Assistant meldet jede Änderung im Haus. Der Verlauf wird höchstens einmal je Minute neu gezeichnet. */
  shouldUpdate(ch: Map<string, any>) { const k = JSON.stringify(this.config), same = k === this.key && ch.size > 0 && [...ch.keys()].every((x) => x === "hass" || x === "config") && !!ch.get("hass" as any); this.key = k; const go = this.force || !same || !ch.has("hass"); this.force = false; return go; }
  willUpdate() { if (!this.hass) return; setLang(this.hass); applyLook(this, this.hass); }
  render() {
    const h = this.hass, p = h && this.config && planOf(h, this.config); if (!p) return nothing; const hrs = +this._r, long = p.long, R = records.get(h, hrs > 240 ? p.ids.filter((id: string) => stat(h, id)) : p.ids, hrs), to = Date.now(), from = to - hrs * HOUR, d = R && p.make(R, from, to, hrs > 240 ? [] : causes.get(h, p.ids, hrs));
    const empty = d && !d.lines?.length && !d.lanes?.length && !d.bars?.v.some((x: any) => x !== undefined);
    return !d || empty ? html`<p class="mut">${t(d ? "Kein Verlauf vorhanden" : "Verlauf wird geladen …")}</p>` : html`<rondo-trend .hass=${h} .d=${d} .range=${this._r} .ranges=${[["24", "24 Std."], ["168", "7 Tage"], ...(long ? [["720", "30 Tage"]] : [])]} @range=${(e: CustomEvent) => (this._r = e.detail)}></rondo-trend>`;
  }
  static styles = [colors, looks, css`:host{display:block;min-width:0}.mut{color:var(--mut);font-size:13px;text-align:center;margin:18px 0}`];
}
/** Beispielwerte für das Demohaus. */
function fake(h: Hass, id: string, hours: number): Row[] {
  const to = Date.now(), s = h.states[id], a = s?.attributes ?? {}, n = Math.min(480, hours * 4), seed = [...id].reduce((x, c) => x + c.charCodeAt(0), 0) % 7, cur = parseFloat(H.dom(id) === "climate" ? a.current_temperature : s?.state);
  return Array.from({ length: n + 1 }, (_, i) => { const at = to - hours * HOUR * (1 - i / n), d = new Date(at), x = d.getHours() + d.getMinutes() / 60, w = Math.sin(((x - 9 - seed / 3) / 24) * 6.28), ev = (x > 6.5 && x < 8.2) || (x > 17 + seed / 4 && x < 22.5), st = i === n ? s?.state : ["light", "switch", "fan"].includes(H.dom(id)) ? (ev ? "on" : "off") : H.dom(id) === "binary_sensor" ? (Math.abs(x - 7.3 - seed / 5) < 0.4 || Math.abs(x - 18.5) < 0.3 ? "on" : "off") : isNaN(cur) || H.dom(id) === "climate" ? s?.state : String(+(cur + w * Math.max(0.4, Math.abs(cur) * 0.04)).toFixed(2)); return { t: at, s: st, a: { ...a, ...(H.dom(id) === "climate" ? { current_temperature: +(cur + w * 0.9).toFixed(2), hvac_action: i === n ? a.hvac_action : ev ? "heating" : "idle", temperature: ev ? a.temperature : a.temperature - 2 } : {}), ...(H.dom(id) === "cover" ? { current_position: i === n ? a.current_position : x > 7 && x < 17.5 ? 100 : 0 } : {}) } }; });
}
export const canTrend = (h: Hass, c: Obj) => !!planOf(h, c);
