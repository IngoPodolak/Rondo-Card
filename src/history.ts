// Verläufe aus der Aufzeichnung von Home Assistant, für alle Kacheln gemeinsam und nur bei Bedarf geladen.
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import type { Pt } from "./chart.ts";
interface Hit { at: number; p?: Pt[]; from: number; to: number }
class History extends EventTarget {
  private m = new Map<string, Hit>(); private wait = new Map<string, { h: Hass; ids: Set<string>; hours: number }>(); private tm: any;
  /** Punkte mit Zeit und Wert. Beim ersten Mal leer, danach meldet sich der Speicher. */
  get(h: Hass, id: string, hours: number): Pt[] | undefined {
    if (h.demo) return this.fake(h, id, hours); const k = `${id}|${hours}`, x = this.m.get(k), now = Date.now(), ttl = hours > 48 ? 18e5 : 3e5;
    if (!x || now - x.at > ttl) { this.m.set(k, { ...(x ?? { from: now - hours * 36e5, to: now }), at: now }); const g = this.wait.get(String(hours)) ?? { h, ids: new Set<string>(), hours }; g.h = h; g.ids.add(id); this.wait.set(String(hours), g); clearTimeout(this.tm); this.tm = setTimeout(() => this.load(), 40); }
    return this.m.get(k)?.p;
  }
  private load() { for (const g of this.wait.values()) { const l = [...g.ids]; for (let i = 0; i < l.length; i += 6) this.ask(g.h, l.slice(i, i + 6), g.hours); } this.wait.clear(); }
  private async ask(h: Hass, ids: string[], hours: number) {
    const to = Date.now(), from = to - hours * 36e5, attrs = ids.some((id) => ["climate", "water_heater", "light", "cover"].includes(H.dom(id)));
    try {
      const r = await h.callWS({ type: "history/history_during_period", start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(), entity_ids: ids, minimal_response: !attrs, no_attributes: !attrs, significant_changes_only: false });
      for (const id of ids) this.m.set(`${id}|${hours}`, { at: Date.now(), from, to, p: thin(points(id, r?.[id] ?? [], from, to), hours > 48 ? 240 : 160) });
    } catch { for (const id of ids) this.m.set(`${id}|${hours}`, { at: Date.now() - (hours > 48 ? 18e5 : 3e5) + 2e4, from, to, p: this.m.get(`${id}|${hours}`)?.p ?? [] }); setTimeout(() => this.dispatchEvent(new Event("change")), 21e3); }
    this.dispatchEvent(new Event("change"));
  }
  private fake(h: Hass, id: string, hours: number): Pt[] {
    const cur = H.attr(h, id).current_temperature ?? parseFloat(h.states[id]?.state), to = Date.now(), n = 72; if (isNaN(cur)) return []; if (H.attr(h, id).device_class === "power") { const q = [...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 7; return Array.from({ length: 97 }, (_, i) => { const at = to - hours * 36e5 * (1 - i / 96), d = new Date(at), z = (d.getHours() * 4 + d.getMinutes() / 15 + q * 5) % 96; return [at, i === 96 ? cur : Math.round((z > 26 && z < 33 ? cur * 1.9 : z > 50 && z < 58 ? cur * 1.2 : z > 72 && z < 88 ? cur * 1.4 : cur * 0.08) * (1 + 0.1 * Math.sin(i)))] as Pt; }); } const s = [...id].reduce((a, c) => a + c.charCodeAt(0), 0);
    const f = (t: number) => { const x = new Date(t).getHours() + new Date(t).getMinutes() / 60; return Math.sin(((x - 9 + (s % 5)) / 24) * 2 * Math.PI) * 1.2 + Math.sin(t / 72e5 + s) * 0.35; }, d = cur - f(to); return Array.from({ length: n }, (_, i) => { const t = to - hours * 36e5 * (1 - i / (n - 1)); return [t, +(d + f(t)).toFixed(2)]; });
  }
}
/** Rohdaten in Punkte. Nicht erreichbare Zeiten fallen weg, der erste Wert gilt ab Beginn. */
export function points(id: string, l: any[], from: number, to: number): Pt[] {
  const d = H.dom(id), v = (x: any) => { const s = x.s ?? x.state, a = x.a ?? x.attributes ?? {}; return parseFloat(d === "climate" || d === "water_heater" ? a.current_temperature : d === "cover" ? a.current_position ?? (s === "open" ? 100 : 0) : d === "light" ? (s === "on" ? ((a.brightness ?? 255) / 255) * 100 : 0) : s); };
  const p: Pt[] = []; for (const x of l) { const t = (x.lc ?? x.lu ?? 0) * 1000 || +new Date(x.last_changed ?? x.last_updated), y = v(x); if (!isNaN(y)) p.push([Math.max(from, t), y]); } if (p.length) p.push([to, p[p.length - 1][1]]); return p;
}
/** Viele Messwerte auf eine zeichenbare Zahl verdichten: Mittel je Abschnitt. */
export function thin(p: Pt[], n: number): Pt[] {
  if (p.length <= n) return p; const a = p[0][0], b = p[p.length - 1][0], w = (b - a) / n, o: Pt[] = []; let i = 0; for (let k = 0; k < n; k++) { const e = a + (k + 1) * w, g: Pt[] = []; while (i < p.length && p[i][0] <= e) g.push(p[i++]); if (g.length) o.push([(e - w / 2), g.reduce((s, q) => s + q[1], 0) / g.length]); } return o;
}
export const history: History = ((globalThis as any).__rondoHistory ??= new History());
/** Zeitpunkte auf 0 bis 1 und die Beschriftung der Achse. */
export function axis(hours: number, lang?: string, now = Date.now()): { x: (t: number) => number; xs: [number, string][]; at: (x: number) => string } {
  const from = now - hours * 36e5, x = (t: number) => (t - from) / (hours * 36e5), xs: [number, string][] = [], d = new Date(from); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1);
  if (hours > 48) { d.setHours(0); d.setDate(d.getDate() + 1); for (; +d < now; d.setDate(d.getDate() + 1)) xs.push([x(+d + 432e5), d.toLocaleDateString(lang, { weekday: "short" }).replace(".", "")]); return { x, xs: xs.filter((q) => q[0] < 0.97), at: (q) => new Date(from + q * hours * 36e5).toLocaleString(lang, { weekday: "short", hour: "2-digit", minute: "2-digit" }) }; }
  for (; +d < now; d.setHours(d.getHours() + 1)) if (d.getHours() % 6 === 0) xs.push([x(+d), String(d.getHours())]); return { x, xs: xs.filter((q) => q[0] > 0.04 && q[0] < 0.96), at: (q) => new Date(from + q * hours * 36e5).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" }) };
}
