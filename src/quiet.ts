// Ruheansicht: alles, was sich ohne Oberfläche rechnen lässt.
import type { Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import type { Price } from "./prices.ts";
import { DAY, cals, day0 } from "./cal.ts";
const HOUR = 36e5;
/** Bausteine der Ansicht in ihrer Reihenfolge je Spalte. */
export const BLOCKS: Record<string, string> = { events: "Termine", todo: "Zu tun", hours: "Nächste Stunden", days: "Vorhersage", power: "Strom", price: "Strompreis", house: "Haus", music: "Musik" };
export interface Deal { v: number; lo: number; hi: number; /** günstigste Stunde */ best?: number; cheap: boolean; /** bis wann oder ab wann es günstig ist */ at?: number }
/** Preis jetzt und wann es günstig wird. Günstig heißt: im unteren Drittel der noch bekannten Stunden. */
export function deal(p: Price[], now: number): Deal | undefined {
  const i = p.findLastIndex((x) => x[0] <= now); if (i < 0) return undefined; const l = p.slice(i), v = l[0][1], s = l.map((x) => x[1]), lo = Math.min(...s), hi = Math.max(...s), flat = hi - lo < 1, ok = (x: number) => !flat && x <= lo + (hi - lo) / 3;
  if (l.length < 2 || now - l[0][0] > 6 * HOUR) return now - l[0][0] > 6 * HOUR ? undefined : { v, lo, hi, cheap: false };
  const cheap = ok(v), turn = l.find((x, n) => n > 0 && ok(x[1]) !== cheap), low = l.find((x) => x[1] === lo); return { v, lo, hi, best: flat ? undefined : low?.[0], cheap, at: flat ? undefined : turn?.[0] };
}
/** Ist es zu dieser Zeit dunkel? Die Zeiten der nächsten Tage gleichen denen von heute fast. */
export function dark(sun: any, t: number): boolean {
  const a = sun?.attributes, r = Date.parse(a?.next_rising), s = Date.parse(a?.next_setting); if (isNaN(r) || isNaN(s)) { const h = new Date(t).getHours(); return h < 7 || h > 19; }
  const m = (x: number) => { const d = new Date(x); return d.getHours() * 60 + d.getMinutes(); }; const q = m(t), up = m(r), down = m(s); return up < down ? q < up || q >= down : q >= down && q < up;
}
/** „heute 22:00“, „morgen 08:30“, „Dienstag“, „Mi 10:15“, „9. Jan.“ */
export function whenText(d: Date, all: boolean, now: Date, lang: string, time: (d: Date) => string, words: [string, string, string]): string {
  const n = Math.round((+day0(d) - +day0(now)) / DAY), f = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(lang, o); if (!all && n <= 0 && +d <= +now) return words[2];
  if (n <= 0) return all ? words[0] : `${words[0]} ${time(d)}`; if (n === 1) return all ? words[1] : `${words[1]} ${time(d)}`; if (n < 7) return all ? f({ weekday: "long" }) : `${f({ weekday: "short" }).replace(/\.$/, "")} ${time(d)}`; return f({ day: "numeric", month: "short" });
}
/** Mittlere Temperatur im Haus: zuerst die in den Räumen hinterlegten Fühler, sonst die Raumregler. */
export function indoor(h: Hass): number | undefined {
  const n = (id?: string) => { const v = parseFloat(h.states[id!]?.state); return isNaN(v) ? undefined : v; }, a = Object.values<any>(h.areas ?? {}).map((x) => n(x.temperature_entity_id)).filter((x): x is number => x !== undefined), twins = H.cloudTwins(h, H.ofDom(h, "climate"));
  const l = a.length ? a : H.ofDom(h, "climate").filter((id) => !H.dead(h, id) && !twins.has(h.entities?.[id]?.device_id)).map((id) => +H.attr(h, id).current_temperature).filter((x) => x > 0); return l.length ? l.reduce((s, x) => s + x, 0) / l.length : undefined;
}
const seen = (h: Hass, id: string) => !!h.states[id] && !h.entities?.[id]?.hidden;
export interface Source { weather?: string; calendars: string[]; todos: string[]; energy: Obj; cars: Obj[]; lock?: string; alerts: Obj }
/** Was nicht eingestellt ist, kommt aus den Karten des Dashboards und aus dem Haus selbst. */
export function sources(h: Hass, c: Obj, found: { energy?: Obj; cars?: Obj[]; alerts?: Obj; weather?: string }): Source {
  const own = Object.fromEntries(["power", "price", "energy", "cost"].filter((k) => c[k]).map((k) => [k, c[k]])), carDev = new Set((found.cars ?? []).flatMap((x) => [x.device, ...(x.devices ?? [])]));
  const wx = c.weather ?? found.weather; return { weather: wx && h.states[wx] ? wx : H.ofDom(h, "weather").find((id) => seen(h, id)), calendars: (cals(c).length ? cals(c) : H.ofDom(h, "calendar")).filter((id: string) => seen(h, id)), todos: H.ofDom(h, "todo").filter((id) => seen(h, id)), energy: { ...found.energy, ...own }, cars: found.cars ?? [], lock: c.lock ?? H.ofDom(h, "lock").find((id) => seen(h, id) && !H.dead(h, id) && !carDev.has(h.entities?.[id]?.device_id)), alerts: found.alerts ?? {} };
}
export interface Todo { uid?: string; summary: string; status?: string; due?: string; list?: string }
/** Offene Aufgaben, fällige zuerst. */
export function open(l: Todo[]): Todo[] { const d = (x: Todo) => (x.due ? +new Date(x.due.length === 10 ? `${x.due}T00:00` : x.due) : Infinity); return l.filter((x) => x.status !== "completed" && x.summary).sort((a, b) => (d(a) === d(b) ? 0 : d(a) - d(b))); }
/** Darf die Ruheansicht jetzt erscheinen? */
export const mayRest = (x: { edit: boolean; hidden: boolean; free: boolean; width: number; min: number }): boolean => !x.edit && !x.hidden && !x.free && x.width >= x.min;
/** Wandert jede Minute ein wenig, damit sich auf OLED nichts einbrennt. */
export const drift = (min: number): [number, number] => { const a = ((min % 12) / 12) * 2 * Math.PI, b = ((min % 7) / 7) * 2 * Math.PI; return [Math.round(Math.cos(a) * 7), Math.round(Math.sin(b) * 5)]; };
