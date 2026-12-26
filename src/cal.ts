// Termine: Abruf über Home Assistant und alles, was sich ohne Oberfläche rechnen lässt.
import type { Obj } from "./config.ts";
import type { Hass } from "./ha.ts";
export interface Ev { id: string; cal: string; sum: string; s: Date; e: Date; all: boolean; loc?: string; desc?: string }
export const DAY = 864e5;
export const day0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Kalendertage addieren. Über Zeitumstellungen hinweg bleibt es Mitternacht. */
export const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const dkey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Kalenderwoche nach ISO 8601: Die Woche gehört zu dem Jahr, in dem ihr Donnerstag liegt. */
export function week(d: Date): number { const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); x.setUTCDate(x.getUTCDate() + 4 - (x.getUTCDay() || 7)); return Math.ceil(((+x - Date.UTC(x.getUTCFullYear(), 0, 1)) / DAY + 1) / 7); }
/** Erster Wochentag, 0 = Sonntag. */
export function first(h: Hass): number {
  const f = h.locale?.first_weekday, D = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"], i = D.indexOf(f); if (i >= 0) return i;
  try { const l: any = new Intl.Locale(h.locale?.language ?? "de"), w = l.getWeekInfo?.() ?? l.weekInfo; if (w) return w.firstDay % 7; } catch { /* alter Browser */ } return 1;
}
export const weekStart = (d: Date, f: number) => plus(d, -((d.getDay() - f + 7) % 7));
const when = (x: any): Date => { const v = typeof x === "string" ? x : x?.dateTime ?? x?.date; if (/^\d{4}-\d\d-\d\d$/.test(v)) { const [y, m, d] = v.split("-").map(Number); return new Date(y, m - 1, d); } return new Date(v); };
const plain = (x?: string) => x?.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim() || undefined;
export function read(raw: any[], cal: string): Ev[] {
  return (raw ?? []).map((r, i) => { const s = when(r.start), v = r.start?.date ?? r.start, all = !r.start?.dateTime && /^\d{4}-\d\d-\d\d$/.test(v); let e = when(r.end ?? r.start); if (all && +e <= +s) e = plus(s, 1); return { id: `${cal}|${r.uid ?? i}|${r.recurrence_id ?? +s}`, cal, sum: r.summary || "–", s, e, all, loc: r.location?.trim() || undefined, desc: plain(r.description) }; }).filter((x) => !isNaN(+x.s) && !isNaN(+x.e));
}
export const sorted = (l: Ev[]) => [...l].sort((a, b) => +day0(a.s) - +day0(b.s) || +b.all - +a.all || +a.s - +b.s || a.sum.localeCompare(b.sum));
/** Liegt der Termin an diesem Tag? Ein Ende um Mitternacht zählt nicht zum nächsten Tag. */
export const onDay = (x: Ev, d: Date) => +x.s < +plus(d, 1) && (+x.e > +d || (+x.e === +x.s && +x.s >= +d));
/** Der Termin, der kompakt in der Kachel steht: laufend oder als Nächstes, sonst der ganztägige. */
export function nextOf(l: Ev[], now: Date): { today?: Ev; later?: Ev; left: number } {
  const d = day0(now), T = l.filter((x) => onDay(x, d) && (x.all || +x.e > +now)), timed = T.filter((x) => !x.all).sort((a, b) => +a.s - +b.s);
  return { today: timed[0] ?? T[0], later: sorted(l).find((x) => +x.s >= +plus(d, 1)), left: T.length };
}
const WD = [["sonntag", "sunday"], ["montag", "monday"], ["dienstag", "tuesday"], ["mittwoch", "wednesday"], ["donnerstag", "thursday"], ["freitag", "friday"], ["samstag", "saturday"]];
/** „Morgen 18 Uhr Kino“ in Titel, Tag und Uhrzeit zerlegen. Was Rondo nicht versteht, bleibt im Titel. */
export function quick(text: string, now: Date): { sum: string; day?: Date; time?: string } {
  let s = ` ${text.trim()} `, day: Date | undefined, time: string | undefined; const T = day0(now), cut = (r: RegExp, f: (m: RegExpExecArray) => boolean | void) => { const m = r.exec(s); if (m && f(m) !== false) s = s.replace(m[0], " "); };
  cut(/\s(?:um |at )?([01]?\d|2[0-3])(?:[:.]([0-5]\d))?\s?(?:uhr|o'clock)(?=\s)/i, (m) => { time = `${m[1].padStart(2, "0")}:${m[2] ?? "00"}`; });
  if (!time) cut(/\s(?:um |at )?([01]?\d|2[0-3]):([0-5]\d)(?=\s)/i, (m) => { time = `${m[1].padStart(2, "0")}:${m[2]}`; });
  cut(/\s(?:am |on )?(\d{1,2})\.\s?(\d{1,2})\.(\d{4})?(?=\s)/, (m) => { const y = m[3] ? +m[3] : now.getFullYear(), d = new Date(y, +m[2] - 1, +m[1]); if (d.getMonth() !== +m[2] - 1) return false; day = !m[3] && +d < +T ? new Date(y + 1, +m[2] - 1, +m[1]) : d; });
  if (!day) cut(/\s(übermorgen|heute|today|tomorrow)(?=\s)/i, (m) => { day = plus(T, { heute: 0, today: 0, tomorrow: 1 }[m[1].toLowerCase()] ?? 2); });
  if (!day) cut(/^\s(morgen)(?=\s)|\s(morgen)\s(?=$)/i, () => { day = plus(T, 1); });
  if (!day) for (const [i, w] of WD.entries()) cut(new RegExp(`\\s(?:am |on )?(?:${w.join("|")})(?=\\s)`, "i"), () => { if (day) return false; day = plus(T, (i - T.getDay() + 7) % 7 || 7); });
  return { sum: s.replace(/\s+/g, " ").trim(), day, time };
}
/** Farbe je Kalender: eigene Wahl, sonst der Reihe nach. */
export const PAL = ["#5b9dff", "#ff6b81", "#62d18c", "#b79cff", "#ffc447", "#35d0c0", "#ff8c3c", "#d9a066"];
export const cals = (c: Obj): string[] => (Array.isArray(c.calendars) && c.calendars.length ? c.calendars : c.entity ? [c.entity] : []);
export const canAdd = (h: Hass, id: string) => ((h.states[id]?.attributes?.supported_features ?? 0) & 1) === 1;

// ---------- Abruf: ein Speicher für alle Karten, höchstens alle fünf Minuten je Zeitraum ----------
class Store extends EventTarget {
  private m = new Map<string, { t: number; st: any; busy?: boolean; bad?: boolean; l?: Ev[] }>();
  get(h: Hass, id: string, from: Date, to: Date): { l?: Ev[]; bad?: boolean } {
    if (h.demo) return { l: read(h.events?.[id] ?? [], id).filter((x) => +x.e > +from && +x.s < +to) };
    const s = h.states[id]; if (!s) return { bad: true }; const k = `${id}|${+from}|${+to}`, x = this.m.get(k), sig = `${s.state}|${s.attributes.message}|${s.attributes.start_time}`;
    if (!x?.busy && (!x || Date.now() - x.t > (x.bad ? 2e4 : 3e5) || x.st !== sig)) {
      const y = { t: Date.now(), st: sig, busy: true, l: x?.l, bad: x?.bad } as any; this.m.set(k, y); if (this.m.size > 60) this.m.delete(this.m.keys().next().value!);
      h.callApi("GET", `calendars/${id}?start=${encodeURIComponent(from.toISOString())}&end=${encodeURIComponent(to.toISOString())}`).then((r: any) => { y.l = read(r, id); y.bad = false; }, () => { y.bad = true; setTimeout(() => this.dispatchEvent(new Event("change")), 21e3); }).finally(() => { y.busy = false; this.dispatchEvent(new Event("change")); });
      return y;
    }
    return x!;
  }
  /** Nach einem neuen Termin alles noch einmal holen, die alten Einträge bleiben bis dahin stehen. */
  stale(id: string) { for (const [k, x] of this.m) if (k.startsWith(id + "|")) x.t = 0; this.dispatchEvent(new Event("change")); }
  async add(h: Hass, id: string, e: { sum: string; day: string; all: boolean; from: string; to: string; loc?: string }) {
    const [y, m, d] = e.day.split("-").map(Number), at = (x: string, n = 0) => { const [a, b] = x.split(":").map(Number); return new Date(y, m - 1, d + n, a, b); };
    const ev = { summary: e.sum, ...(e.loc ? { location: e.loc } : {}), ...(e.all ? { dtstart: e.day, dtend: dkey(new Date(y, m - 1, d + 1)) } : { dtstart: at(e.from).toISOString(), dtend: at(e.to, e.to <= e.from ? 1 : 0).toISOString() }) };
    await h.callWS({ type: "calendar/event/create", entity_id: id, event: ev }); this.stale(id);
  }
}
export const events: Store = ((globalThis as any).__rondoEvents ??= new Store());
