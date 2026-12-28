// Geplantes Laden an einer Wallbox: was gerade gilt, was es kostet und was sich tun lässt. Gerechnet und gestartet wird in Home Assistant, Rondo zeigt es und drückt die Tasten.
import type { Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import type { Car } from "./vehicle.ts";
import { grid, hourly, prices, type Price } from "./prices.ts";
import { num, t } from "./i18n.ts";

/** Einstellungen der Kachel, die mit „charge_“ beginnen. Ohne Wallbox gibt es das Ganze nicht. */
export const KEYS = ["plug", "go", "stop", "plan", "until", "by", "auto", "skip", "time", "own", "power", "energy", "price", "last", "log", "max"] as const;
export const chargeOf = (c: Obj): Obj | undefined => (c.charge_plug ? Object.fromEntries(Object.entries(c).filter(([k]) => k.startsWith("charge_")).map(([k, v]) => [k.slice(7), v])) : undefined);
export const idsOf = (C: Obj): string[] => KEYS.map((k) => C[k]).filter(Boolean);
const dead = (s?: string) => s === undefined || ["", "unknown", "unavailable", "none"].includes(s.toLowerCase());
const st = (h: Hass, id?: string): string | undefined => { const s = id ? h.states[id]?.state : undefined; return dead(s) ? undefined : s; };
const val = (h: Hass, id?: string) => { const v = parseFloat(st(h, id) ?? ""); return isNaN(v) ? undefined : v; };
const on = (h: Hass, id?: string) => st(h, id) === "on";
const when = (h: Hass, id?: string) => { const v = Date.parse((st(h, id) ?? "").replace(" ", "T")); return isNaN(v) ? undefined : v; };
/** Steckt ein Auto? Zahlen folgen der Norm: 1 heißt frei, ab 2 ist angesteckt. */
export const plugged = (s?: string): boolean | undefined => { if (dead(s)) return undefined; const v = String(s).toLowerCase().trim(), n = Number(v); if (!isNaN(n)) return n >= 2; return /^(on|true|yes|b|b[12]|c|c[12]|d|connected|plugged([ _]?in)?|charging|occupied|preparing|finishing|suspended.*|ready|ready_to_charge|awaiting.*|complete[d]?|eingesteckt|angesteckt|verbunden)$/.test(v); };
export const watts = (h: Hass, id?: string) => { const v = val(h, id); return v === undefined ? undefined : /^kw$/i.test(String(H.attr(h, id!).unit_of_measurement)) ? v * 1000 : v; };
/** Dauer des Vorgangs in Sekunden, 0 heißt: es läuft keiner. */
export const lasts = (h: Hass, C: Obj, car?: Car): number | undefined => { const v = val(h, C.time); if (v !== undefined) return v * (({ min: 60, h: 3600, ms: 0.001 } as Obj)[String(H.attr(h, C.time).unit_of_measurement)] ?? 1); if (C.time) return undefined; const w = watts(h, C.power); return (w !== undefined ? w > 100 : !!car?.charging) ? 1 : 0; };
export const deadline = (h: Hass, C: Obj, now: number): number | undefined => { const m = /^(\d{1,2}):(\d{2})/.exec(st(h, C.by) ?? ""); if (!m) return when(h, C.by); const d = new Date(now); d.setHours(+m[1], +m[2], 0, 0); if (+d <= now) d.setDate(d.getDate() + 1); return +d; };
/** Mittlerer Preis eines Zeitraums, aber nur wenn er ganz bekannt ist. */
export const mean = (p: Price[], from: number, to: number): number | undefined => { const l = p.at(-1); return !l || to <= from || p[0][0] > from || l[0] + grid(p) < to - 1 ? undefined : hourly(p, from, 1, l[0] + grid(p), to - from)[0]; };
export interface Quote { from: number; to: number; ct?: number; cost?: number; nowCt?: number; nowCost?: number }
export function quote(h: Hass, C: Obj, now: number): Quote | undefined {
  const from = when(h, C.plan), to = when(h, C.until); if (!from || from < now - 6e5) return undefined; if (!to || to <= from) return { from, to: from };
  const p = prices.get(h, { price: C.price }), ct = mean(p, from, to), nowCt = mean(p, now, now + to - from), kw = parseFloat(String(C.kw ?? "").replace(",", ".")), k = kw > 0 ? (kw * (to - from)) / 36e7 : undefined;
  return { from, to, ct, nowCt, ...(k !== undefined && ct !== undefined ? { cost: ct * k } : {}), ...(k !== undefined && nowCt !== undefined ? { nowCost: nowCt * k } : {}) };
}
export const euro = (h: Hass, v: number) => `${num(v, 2)} ${({ USD: "$", GBP: "£" } as Obj)[h.config?.currency] ?? (h.config?.currency && h.config.currency !== "EUR" ? h.config.currency : "€")}`;
export interface Entry { at: string; kwh?: number; cost?: number }
/** Letzte Ladungen: Liste in den Angaben eines Sensors oder kurz in einem Textfeld, „2026-12-27|10.2|1.81;…“. */
export function log(h: Hass, C: Obj): Entry[] {
  const a = C.log ? H.attr(h, C.log).charges : undefined, f = (v: any) => { const n = parseFloat(v); return isNaN(n) ? undefined : n; };
  return (Array.isArray(a) ? a.map((x: any) => ({ at: String(x.date ?? x.at ?? ""), kwh: f(x.kwh ?? x.energy), cost: f(x.cost) })) : (st(h, C.log) ?? "").split(";").filter(Boolean).map((x) => { const [d, k, c] = x.split("|"); return { at: d, kwh: f(k), cost: f(c) }; })).filter((x) => !isNaN(Date.parse(x.at)));
}
export const press = (h: Hass, id: string, off = false): [string, string, Obj] => { const d = H.dom(id); return [d, ["button", "input_button"].includes(d) ? "press" : off && ["switch", "input_boolean"].includes(d) ? "turn_off" : "turn_on", { entity_id: id }]; };

export type Mode = "run" | "plan" | "skip" | "off" | "price" | "soon" | "full" | "done" | "other";
export interface Charge { m: Mode; other: boolean; own: boolean; soc?: number; kw?: number; dur?: number; end?: number; q?: Quote; left?: number; kwh?: number; cost?: number; at?: number; text: string; go: boolean; stop: boolean; since?: number }
/** Stand an der Wallbox. Nichts zurück heißt: kein Auto angesteckt oder Wallbox nicht erreichbar. */
export function charge(h: Hass, C: Obj, car: Car | undefined, now: number, say: (at: number) => string, clock: (at: number) => string): Charge | undefined {
  const dur = lasts(h, C, car), run = (dur ?? 0) > 0; if (!run && !plugged(st(h, C.plug))) return undefined;
  const since = Date.parse(h.states[C.plug]?.last_changed ?? "") || now;
  // Das Auto meldet sich oft erst nach Minuten. Erst dann steht fest, dass ein anderes an der Wallbox hängt.
  const other = !!car?.plugId && !car.plugged && now - since > 6e5, soc = other ? undefined : car?.soc, own = !C.own || on(h, C.own), w = watts(h, C.power), kw = w !== undefined ? w / 1000 : other ? undefined : car?.kw, o: Charge = { m: "plan", other, own, soc, kw, dur, since, text: "", go: false, stop: false };
  if (run) {
    const fee = parseFloat(C.fee), from = now - dur! * 1000, p = prices.get(h, { price: C.price }), til = when(h, C.until); o.m = "run"; o.kwh = val(h, C.energy); o.end = !other && car?.charging && car.end && car.end < now + 864e5 ? car.end : own && til && til > now ? til : undefined;
    if (fee > 0 && C.time) o.left = fee * 60 - dur!; const seen = p.length ? hourly(p, Math.max(from, p[0][0]), 1, now, Math.max(1, now - Math.max(from, p[0][0])))[0] : undefined; if (o.kwh !== undefined && seen !== undefined) o.cost = (o.kwh * seen) / 100;
    o.stop = !!C.stop && own; const m = Math.max(1, Math.round((o.left ?? 0) / 60)), hm = m < 60 ? `${m} ${t("Min.")}` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} ${t("Std.")}`;
    o.text = !own && o.left !== undefined ? (o.left > 0 ? `${t("Von Hand gestartet, Gebühr in")} ${hm}` : t("Von Hand gestartet, Blockiergebühr läuft")) : [kw && kw >= 0.1 ? `${t("Lädt mit")} ${num(kw)} kW` : t("Lädt"), o.end ? `${t("fertig")} ${say(o.end)}` : ""].filter(Boolean).join(", ");
    return o;
  }
  if (C.time && dur === undefined) return undefined;
  const done = st(h, C.last), skip = on(h, C.skip), from = when(h, C.plan), can = !!C.go;
  if (skip && done) { o.m = "done"; o.at = Date.parse(h.states[C.last].last_changed) || now; o.text = `${soc !== undefined && soc >= 97 ? t("Voll geladen") : t("Laden beendet")}, ${done}`; return o; }
  if (other) { o.m = "other"; o.text = t("Anderes Auto angesteckt"); o.go = can; return o; }
  if (soc !== undefined && soc >= 95) { o.m = "full"; o.at = since; o.text = t("Angesteckt, Akku voll"); return o; }
  o.go = can; o.q = quote(h, C, now);
  if (skip) { o.m = "skip"; o.text = t("Angesteckt, heute kein Laden geplant"); }
  else if (C.auto && !on(h, C.auto)) { o.m = "off"; o.text = t("Angesteckt, Automatik ist aus"); }
  else if (o.q && o.q.from > now) o.text = `${t("Angesteckt, lädt ab")} ${clock(o.q.from)}`;
  else if (o.q) { o.m = "soon"; o.text = t("Angesteckt, startet gleich"); }
  else { o.m = "price"; o.text = t(from !== undefined && from < now - 2592e6 ? "Angesteckt, wartet auf die Preise von morgen" : "Angesteckt, Laden wird geplant"); }
  return o;
}
