// Zeitpläne: Rechnen mit Punkten, Tagen und Sonne. Ohne Oberfläche, damit es sich prüfen lässt.
import { live, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { num, t } from "./i18n.ts";
export type Kind = "heat" | "cover" | "light";
export type Val = number | "off";
export interface Point { t?: number; sun?: "rise" | "set"; o?: number; v: Val; tilt?: number; fan?: string }
export interface Program { days: number[]; points: Point[] }
export interface Plan { id: string; kind: Kind; area?: string; entities: string[]; enabled: boolean; programs: Program[]; conditions?: Obj[]; windows?: string[]; state?: { now: Val | null; next: { at: string; v: Val } | null; pause?: string | null; blocked: string | null } }
export interface Seg { a: number; e: number; v: Val; i: number }
export type Sun = { rise?: number; set?: number };
export const DAY = 1440, DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"], LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
export const KIND: Record<Kind, { n: string; i: string; c: string; plan: string }> = { heat: { n: "Heizung", i: "mdi:radiator", c: "var(--or)", plan: "Heizplan" }, cover: { n: "Beschattung", i: "mdi:window-shutter", c: "var(--bl)", plan: "Zeitplan Beschattung" }, light: { n: "Licht", i: "mdi:lightbulb", c: "var(--ye)", plan: "Zeitplan Licht" } };

export const plansOf = (h: Hass): Record<string, Plan> => (h.demo ? h.plans : live.plans) ?? {};
export const houseOf = (h: Hass): Obj => (h.demo ? h.house : live.house) ?? { offset: 0, mode: "home", temps: {} };
export const sunOf = (h: Hass): Sun => (h.demo ? h.sun : live.sun) ?? {};
export const canPlan = (h: Hass) => !!(h.demo || live.server);
export const canEdit = (h: Hass) => canPlan(h) && (h.demo || !!h.user?.is_admin);
const F = (h: Hass) => h.config?.unit_system?.temperature === "°F";
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export const minute = (p: Point, s: Sun) => (p.sun ? clamp((s[p.sun] ?? (p.sun === "rise" ? 420 : 1140)) + (p.o ?? 0), 0, DAY - 1) : p.t ?? 0);
export const order = (l: Point[], s: Sun) => [...l].sort((a, b) => minute(a, s) - minute(b, s));
export const dayPoints = (p: Plan, day: number): Point[] => p.programs.find((x) => x.days.includes(day))?.points ?? [];
/** Was vor dem ersten Punkt eines Tages gilt: der letzte Wert der Tage davor. */
export function before(p: Plan, day: number, s: Sun): { v: Val; i: number } | undefined { for (let k = 1; k <= 7; k++) { const l = order(dayPoints(p, (day + 7 - k) % 7), s); if (l.length) return { v: l.at(-1)!.v, i: -1 }; } return undefined; }
export function segs(p: Plan, day: number, s: Sun): Seg[] {
  const l = order(dayPoints(p, day), s), first = before(p, day, s), out: Seg[] = [];
  if (first && (!l.length || minute(l[0], s) > 0)) out.push({ a: 0, e: l.length ? minute(l[0], s) : DAY, v: first.v, i: -1 });
  l.forEach((x, i) => out.push({ a: minute(x, s), e: l[i + 1] ? minute(l[i + 1], s) : DAY, v: x.v, i }));
  return out;
}
export const valueAt = (p: Plan, day: number, m: number, s: Sun): Val | undefined => segs(p, day, s).find((x) => m >= x.a && m < x.e)?.v;
/** Punkte für Tage festlegen. Gleiche Tage teilen sich ein Programm, leere fallen weg. */
export function setDays(p: Plan, days: number[], points: Point[]): Plan {
  const rest = p.programs.map((x) => ({ ...x, days: x.days.filter((d) => !days.includes(d)) })).filter((x) => x.days.length), k = JSON.stringify(points), same = rest.find((x) => JSON.stringify(x.points) === k);
  if (same) same.days = [...same.days, ...days].sort(); else rest.push({ days: [...days].sort(), points });
  return { ...p, programs: rest.sort((a, b) => a.days[0] - b.days[0]) };
}
/** Zeit eines Punkts ändern. Hängt er an der Sonne, ändert sich der Abstand zu ihr. */
export const moveTo = (p: Point, m: number, s: Sun): Point => (p.sun ? { ...p, o: clamp(Math.round((p.o ?? 0) + m - minute(p, s)), -360, 360) } : { ...p, t: clamp(Math.round(m), 0, DAY - 1) });
export const shift = (l: Point[], dm: number, dv: number, kind: Kind, s: Sun) => l.map((p) => { const q = dm ? moveTo(p, minute(p, s) + dm, s) : p; return dv && q.v !== "off" ? { ...q, v: limit(kind, (q.v as number) + dv) } : q; });
export const limit = (k: Kind, v: number) => (k === "heat" ? clamp(Math.round(v * 2) / 2, 5, 90) : clamp(Math.round(v), 0, 100));
export const stepOf = (h: Hass, k: Kind) => (k === "heat" ? (F(h) ? 1 : 0.5) : 5);
export const span = (days: number[]) => { const d = [...days].sort(); return d.length === 7 ? t("Jeden Tag") : d.length > 2 && d.every((x, i) => !i || x === d[i - 1] + 1) ? `${t(DAYS[d[0]])} ${t("bis")} ${t(DAYS[d.at(-1)!])}` : d.map((x) => t(DAYS[x])).join(", "); };
export const clock = (h: Hass, m: number) => { const d = new Date(2026, 0, 5, Math.floor(m / 60), Math.round(m % 60)), l = h.locale?.language, f = h.locale?.time_format; return d.toLocaleTimeString(l, { hour: "2-digit", minute: "2-digit", ...(f === "24" ? { hour12: false } : f === "12" ? { hour12: true } : {}) }); };
export const today = () => (new Date().getDay() + 6) % 7;
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

export function valueText(h: Hass, k: Kind, v: Val | null | undefined, cover = "closed"): string {
  if (v === undefined || v === null) return "–"; if (v === "off") return t("Aus");
  if (k === "heat") return `${num(v, 1, 0)}°`; if (k === "light") return v < 1 ? t("Aus") : `${v} %`;
  return v >= 98 ? t("Offen") : v <= 2 ? t("Zu") : cover === "open" ? `${v} % ${t("offen")}` : `${100 - v} % ${t("zu")}`;
}
const mix = (a: number[], b: number[], f: number) => a.map((x, i) => Math.round(x + (b[i] - x) * f)), ramp = (s: [number, number[]][], v: number) => { const i = s.findIndex((x) => v <= x[0]); return i < 1 ? s[i < 0 ? s.length - 1 : 0][1] : mix(s[i - 1][1], s[i][1], (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0])); };
/** Farbe eines Werts: kalt blau und warm orange, zu dunkelblau und offen himmelblau, dunkel grau und hell gelb. */
export function rgb(h: Hass, k: Kind, v: Val | undefined): number[] {
  if (v === "off" || v === undefined) return [74, 77, 85];
  if (k === "heat") { const c = F(h) ? (v - 32) / 1.8 : v; return ramp([[16, [81, 104, 168]], [18.5, [111, 143, 201]], [20, [242, 166, 90]], [22, [255, 140, 60]], [25, [240, 102, 70]]], c); }
  return k === "cover" ? ramp([[0, [44, 72, 128]], [50, [84, 134, 200]], [100, [140, 204, 246]]], v) : ramp([[0, [58, 59, 66]], [1, [120, 98, 48]], [100, [255, 206, 92]]], v);
}
export const css = (c: number[]) => `rgb(${c.join(" ")})`;
export const inkOn = (c: number[]) => (0.2126 * (c[0] / 255) ** 2.2 + 0.7152 * (c[1] / 255) ** 2.2 + 0.0722 * (c[2] / 255) ** 2.2 > 0.183 ? "#000" : "#fff");

/** Alle Räume und einzelnen Geräte, für die es einen Plan geben kann. */
export interface Target { id: string; kind: Kind; area?: string; entities: string[]; name: string; icon: string }
const DOM: Record<Kind, string> = { heat: "climate", cover: "cover", light: "light" };
export function roomTarget(h: Hass, kind: Kind, c: Obj): Target | undefined {
  const r = H.discover(h, c), e = kind === "heat" ? (r.climate && H.dom(r.climate) === "climate" ? [r.climate] : []) : kind === "cover" ? r.covers : r.lights, a = h.areas?.[c.area];
  return e.length && a ? { id: `${kind}:${c.area}`, kind, area: c.area, entities: e, name: a.name, icon: a.icon ?? "mdi:home" } : undefined;
}
export function targets(h: Hass, kind: Kind, hide: string[] = []): Target[] {
  // Was in einer Gewerke-Kachel abgewählt ist, fehlt überall dort, wo mehrere Räume auf einmal gemeint sind
  const no = h.demo ? hide : [...hide, ...live.hide]; if (no.length) return targetsAll(h, kind).map((x) => ({ ...x, entities: x.entities.filter((id) => !no.includes(id)) })).filter((x) => x.entities.length);
  return targetsAll(h, kind);
}
function targetsAll(h: Hass, kind: Kind): Target[] {
  const rooms = Object.values<any>(h.areas ?? {}).sort((a, b) => (h.floors?.[a.floor_id]?.level ?? 0) - (h.floors?.[b.floor_id]?.level ?? 0) || a.name.localeCompare(b.name)).map((a) => roomTarget(h, kind, { ...(h.demo ? {} : live.rooms[a.area_id]), area: a.area_id })).filter((x): x is Target => !!x), seen = new Set([...rooms.flatMap((x) => x.entities), ...Object.values(H.thermostats(h)).flatMap((x) => x.members ?? [])]);
  // Geräte ohne Raum, zum Beispiel eine Klima für die ganze Etage. Doppelt eingebundene erscheinen nur einmal.
  const twin = H.cloudTwins(h, Object.keys(h.states).filter((id) => H.dom(id) === DOM[kind])), free = Object.keys(h.states).filter((id) => H.dom(id) === DOM[kind] && !seen.has(id) && !H.areaOf(h, id) && !h.entities?.[id]?.hidden && !h.entities?.[id]?.entity_category && !H.critical(h, id) && !twin.has(h.entities?.[id]?.device_id) && !Array.isArray(H.attr(h, id).entity_id) && (kind !== "light" || !H.gadget(h, id)) && (kind !== "cover" || H.attr(h, id).device_class !== "window"));
  const own = Object.values(plansOf(h)).filter((p) => p.kind === kind && !p.area && !free.includes(p.entities[0])).map((p) => p.entities[0]).filter((id) => h.states[id]);
  return [...rooms, ...[...free, ...own].map((id) => ({ id: `${kind}:${id}`, kind, entities: [id], name: H.label(h, id), icon: H.attr(h, id).icon ?? ((H.attr(h, id).hvac_modes ?? []).includes("cool") ? "mdi:air-conditioner" : KIND[kind].i) }))];
}
/** Plan zu einer Kachel: der eigene des Geräts, sonst der des Raums. */
export function planFor(h: Hass, kind: Kind, area: string | undefined, ids: string[]): Plan | undefined {
  const P = plansOf(h); return (ids.length === 1 ? P[`${kind}:${ids[0]}`] : undefined) ?? (area ? P[`${kind}:${area}`] : undefined) ?? (ids.length ? Object.values(P).find((p) => p.kind === kind && ids.every((id) => p.entities.includes(id))) : undefined);
}
export function starter(h: Hass, x: Target): Plan {
  const f = F(h), T = (c: number) => (f ? Math.round(c * 1.8 + 32) : c), points: Point[] = x.kind === "heat" ? [{ t: 360, v: T(21.5) }, { t: 510, v: T(20) }, { t: 990, v: T(21.5) }, { t: 1350, v: T(17) }] : x.kind === "cover" ? [{ sun: "rise", o: 0, v: 100 }, { sun: "set", o: 30, v: 0 }] : [{ sun: "set", o: 0, v: 60 }, { t: 1380, v: 0 }];
  const win = x.area && x.kind === "cover" ? H.discover(h, { area: x.area }).windows : [];
  return { id: x.id, kind: x.kind, ...(x.area ? { area: x.area } : {}), entities: x.entities, enabled: true, programs: [{ days: [0, 1, 2, 3, 4, 5, 6], points }], ...(win.length ? { windows: win } : {}) };
}
/** Was als Nächstes passiert, in wenigen Worten. */
export function nextText(h: Hass, p: Plan | undefined, cover?: string): string {
  if (!p) return ""; const s = p.state; if (!p.enabled || s?.blocked === "off") return t("aus");
  if (s?.blocked === "pause") return t("pausiert"); if (s?.blocked === "manual") return t("von Hand aus, morgens wieder an"); if (s?.blocked === "window") return t("wartet auf das Fenster"); if (s?.blocked === "condition") return t(tooDear(h, p) ? "Strom zu teuer" : "Bedingung nicht erfüllt");
  const m = houseOf(h).mode; if (p.kind === "heat" && m && m !== "home") return `${t(MODES[m][0])}, ${valueText(h, "heat", houseOf(h).temps?.[m])}`;
  if (!s?.next) return ""; const d = new Date(s.next.at), far = d.toDateString() !== new Date().toDateString() && +d - Date.now() > 72e6;
  return `${far ? d.toLocaleDateString(h.locale?.language, { weekday: "short" }) + " " : ""}${clock(h, d.getHours() * 60 + d.getMinutes())}, ${valueText(h, p.kind, s.next.v, cover)}`;
}
export const MODES: Record<string, [string, string]> = { home: ["Zuhause", "mdi:home"], away: ["Unterwegs", "mdi:exit-run"], night: ["Nacht", "mdi:weather-night"], holiday: ["Urlaub", "mdi:beach"] };
/** Zustand eines Plans aus der Uhrzeit berechnen, so wie es die Integration tut. Das Demohaus braucht das. */
// ---------- Strompreis ----------
/** Einheit eines Strompreises: Anzeige in der kleinen Münze, damit niemand 0,0x tippen muss. */
const COIN: Record<string, string> = { "€": "ct", eur: "ct", chf: "Rp.", $: "¢", usd: "¢", "£": "p", gbp: "p" }, SMALL = ["ct", "cent", "cents", "rp", "rp.", "¢", "p", "öre", "øre", "kr", "sek", "nok", "dkk", "zł", "pln", "kč", "czk", "ft", "huf"];
export function coin(h: Hass, id: string): { f: number; u: string } | undefined { const m = /^(.+?)\s*\/\s*kwh$/i.exec(String(H.attr(h, id).unit_of_measurement ?? "")), k = m?.[1].toLowerCase(); return !k ? undefined : COIN[k] ? { f: 100, u: COIN[k] } : SMALL.includes(k) ? { f: 1, u: m![1] } : undefined; }
/** Strompreise, der aktuelle zuerst. Tiefst-, Höchst- und spätere Preise stehen hinten. */
export function prices(h: Hass): string[] {
  const used = Object.values(plansOf(h)).map((p) => priceOf(h, p)?.entity), R = (id: string) => { const n = `${id} ${H.label(h, id)}`.toLowerCase(); return (used.includes(id) ? 100 : 0) + (/aktuell|current|now|jetzt/.test(n) ? 3 : 0) + (H.attr(h, id).state_class === "measurement" ? 2 : 0) + (/strompreis|electricity.price|energy.price/.test(n) ? 1 : 0) - (/min|max|tiefst|h(ö|o|oe)chst|low|high|average|avg|durchs|median|n(ä|a|ae)chst|next|today|heute|morgen|tomorrow|market/.test(n) ? 20 : 0); };
  return Object.keys(h.states).filter((id) => ["sensor", "input_number", "number"].includes(H.dom(id)) && coin(h, id) && !h.entities?.[id]?.hidden).map((id) => [id, R(id)] as const).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((x) => x[0]);
}
export const priceOf = (h: Hass, p?: Plan): Obj | undefined => p?.conditions?.find((c) => c.below !== undefined && !c.attribute && coin(h, c.entity));
/** Vorschlag: deutlich über dem jetzigen Preis, auf 5 gerundet. */
export const priceStart = (h: Hass, id: string) => { const { f } = coin(h, id)!, v = +h.states[id].state * f; return (isNaN(v) || v <= 0 ? 40 : Math.ceil((v * 1.4) / 5) * 5) / f; };
export function withPrice(h: Hass, p: Plan, c?: Obj): Plan { const old = priceOf(h, p), l = [...(p.conditions ?? []).filter((x) => x !== old), ...(c ? [c] : [])]; return { ...p, conditions: l.length ? l : undefined }; }
/** Dieselbe Prüfung wie in Home Assistant. Ein fehlender Messwert hält nie an. */
const ok = (h: Hass, c: Obj) => { const s = h.states[c.entity]; if (!s || ["unavailable", "unknown"].includes(s.state)) return true; const v = c.attribute ? s.attributes[c.attribute] : s.state; if (c.state !== undefined && String(v) !== c.state) return false; const n = parseFloat(v); return isNaN(n) || !((c.above !== undefined && n <= c.above) || (c.below !== undefined && n >= c.below)); };
export const met = (h: Hass, p: Plan) => (p.conditions ?? []).every((c) => ok(h, c));
export const tooDear = (h: Hass, p: Plan) => { const c = priceOf(h, p); return !!c && !ok(h, c); };

export function stateOf(p: Plan, s: Sun, pause?: string | null, h?: Hass): Plan["state"] {
  const d = today(), m = nowMin(); let next = null as any; for (let k = 0; k < 8 && !next; k++) { const x = order(dayPoints(p, (d + k) % 7), s).find((q) => k || minute(q, s) > m); if (x) { const at = new Date(); at.setDate(at.getDate() + k); at.setHours(0, minute(x, s), 0, 0); next = { at: at.toISOString(), v: x.v }; } }
  return { now: valueAt(p, d, m, s) ?? null, next, pause, blocked: !p.enabled ? "off" : pause && +new Date(pause) > Date.now() ? "pause" : h && !met(h, p) ? "condition" : null };
}
export const savePlans = (h: Hass, save: Plan[], remove: string[] = []) => h.callWS({ type: "rondo/plans", save: save.map(({ state, ...p }) => p), remove });
export const planState = (h: Hass, id: string, x: { enabled?: boolean; pause?: string | null }) => h.callWS({ type: "rondo/plan_state", plan_id: id, ...x });
/** Wofür der Zeitplan einer Kachel gilt: vorhandener Plan, sonst der Raum, sonst das einzelne Gerät. */
export function targetFor(h: Hass, kind: Kind, c: Obj): Target | undefined {
  const all = () => targets(h, kind);
  if (!c.entity) return roomTarget(h, kind, c);
  const p = planFor(h, kind, undefined, [c.entity]), area = H.areaOf(h, c.entity), room = area ? roomTarget(h, kind, { ...(h.demo ? {} : live.rooms[area]), area }) : undefined;
  if (p) return all().find((x) => x.id === p.id) ?? { id: p.id, kind, area: p.area, entities: p.entities, name: p.area ? h.areas?.[p.area]?.name ?? H.label(h, c.entity) : H.label(h, c.entity), icon: KIND[kind].i };
  if (room && room.entities.length === 1 && room.entities[0] === c.entity) return room;
  return { id: `${kind}:${c.entity}`, kind, entities: [c.entity], name: H.label(h, c.entity), icon: KIND[kind].i };
}
export const kindOf = (id: string): Kind | undefined => ({ climate: "heat", cover: "cover", light: "light" } as Record<string, Kind>)[H.dom(id)];
