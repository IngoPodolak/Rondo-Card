// Strompreise mit Vorschau: aus den Angaben des Preissensors oder vom Tibber-Dienst, für alle Kacheln gemeinsam.
import type { Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { history } from "./history.ts";
export type Price = [number, number];
const HOUR = 36e5, LISTS = ["prices", "prices_today", "today", "raw_today", "data", "forecast", "raw_tomorrow", "prices_tomorrow", "tomorrow"];
/** Bezeichnung und Aufbau unterscheiden sich je Anbieter, gemeint ist immer Beginn und Preis. */
export function parse(l: any[]): Price[] {
  const m = new Map<number, number>();
  for (const p of l) { if (!p || typeof p !== "object") continue; const d = p.start_time ?? p.from ?? p.start ?? p.startsAt ?? p.start_date ?? p.time ?? p.datetime ?? p.date, v = parseFloat(p.total ?? p.price ?? p.value ?? p.price_per_kwh ?? p.electricity_price ?? NaN), t = +new Date(d); if (!isNaN(t) && !isNaN(v)) m.set(t, v); }
  return [...m].sort((a, b) => a[0] - b[0]);
}
/** Preise unter 3 sind Euro, darüber Cent. Entschieden wird einmal für die ganze Reihe. */
export const toCent = (p: Price[]): Price[] => { const s = p.map((x) => Math.abs(x[1])).sort((a, b) => a - b), mid = s[s.length >> 1] ?? 0; return mid < 3 ? p.map(([t, v]) => [t, v * 100]) : p; };
/** Raster des Tarifs: Viertelstunden, sobald der Anbieter irgendwo feiner als stündlich abrechnet, sonst Stunden. */
export const grid = (p: Price[]): number => (p.some((q, i) => { const g = i ? q[0] - p[i - 1][0] : 0; return g > 6e4 && g <= 18e5; }) ? 9e5 : HOUR);
/** Mittel je Stunde oder je Abschnitt von `D`. Ein längerer Abschnitt füllt alle, die in ihm liegen. */
export function hourly(p: Price[], from: number, n: number, till?: number, D = HOUR): (number | undefined)[] {
  const gaps = p.slice(1).map((q, i) => q[0] - p[i][0]).filter((g) => g > 6e4).sort((a, b) => a - b), step = gaps[gaps.length >> 1] ?? HOUR, sum = new Array(n).fill(0), w = new Array(n).fill(0);
  p.forEach(([t, v], i) => { const e = Math.min(p[i + 1]?.[0] ?? t + step, till ?? Infinity, t + Math.max(step, 6 * HOUR)); for (let k = Math.max(0, Math.floor((t - from) / D)); k < n; k++) { const a = Math.max(t, from + k * D), b = Math.min(e, from + (k + 1) * D); if (a >= e) break; if (b > a) { sum[k] += v * (b - a); w[k] += b - a; } } });
  return sum.map((s, i) => (w[i] ? s / w[i] : undefined));
}
class Prices extends EventTarget {
  private at = 0; private l: Price[] = []; private busy = false;
  /** Bekannte Preise in Cent, so weit der Anbieter sie schon veröffentlicht hat. */
  get(h: Hass, c: Obj): Price[] {
    if (h.demo) return demo(h, c);
    const a = H.attr(h, c.price), own = parse(LISTS.flatMap((k) => (Array.isArray(a[k]) ? a[k] : []))); if (own.length > 3) return toCent(own);
    if (c.forecast === false || !h.services?.tibber?.get_prices) return [];
    if (!this.busy && Date.now() - this.at > 9e5) { this.busy = true; this.load(h); }
    return this.l;
  }
  private async load(h: Hass) {
    let ok = false;
    try {
      const from = new Date(); from.setHours(0, 0, 0, 0); const r = await h.callWS({ type: "call_service", domain: "tibber", service: "get_prices", return_response: true, service_data: { start: from.toISOString(), end: new Date(+from + 48 * HOUR).toISOString() } });
      const l = parse((Object.values(r?.response?.prices ?? {})[0] as any[]) ?? []); ok = l.length > 0; if (ok) this.l = toCent(l);
    } catch { /* Tibber gerade nicht erreichbar, beim nächsten Mal wieder */ }
    // Nach einem Abbruch, zum Beispiel beim Neustart, bald noch einmal fragen
    this.at = Date.now() - (ok ? 0 : 9e5 - 2e4); this.busy = false; if (!ok) setTimeout(() => this.dispatchEvent(new Event("change")), 21e3); this.dispatchEvent(new Event("change"));
  }
  /** Vergangenes aus der Aufzeichnung, Kommendes vom Anbieter. */
  all(h: Hass, c: Obj): Price[] { const f = this.get(h, c), p = c.price ? toCent((history.get(h, c.price, 48) ?? []) as Price[]) : [], t0 = f[0]?.[0] ?? Infinity; return [...p.filter((q) => q[0] < t0), ...f]; }
}
const demo = (h: Hass, c: Obj): Price[] => { const d = new Date(); d.setHours(0, 0, 0, 0); return Array.from({ length: 192 }, (_, k) => { const i = k / 4, x = i % 24; return [+d + i * HOUR, +(24 + 6 * Math.sin(((x - 3) / 24) * 4 * Math.PI) - (x < 5 ? 3 : 0) + (i >= 24 ? -2 : 0) + [0.9, -0.4, -0.8, 0.3][k % 4]).toFixed(1)]; }); };
export const prices: Prices = ((globalThis as any).__rondoPrices ??= new Prices());
