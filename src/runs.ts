// Kennwerte und Ereignisse aus einem Verlauf.
import type { Pt } from "./chart.ts";
/** Mittelwert über die Zeit, nicht über die Zahl der Meldungen. */
export function mean(p: Pt[]): number | undefined { if (!p.length) return undefined; let s = 0, w = 0; for (let i = 1; i < p.length; i++) { const d = p[i][0] - p[i - 1][0]; s += p[i - 1][1] * d; w += d; } return w ? s / w : p[0][1]; }
export const extremes = (p: Pt[]): { hi: Pt; lo: Pt } | undefined => (p.length ? { hi: p.reduce((a, b) => (b[1] > a[1] ? b : a)), lo: p.reduce((a, b) => (b[1] <= a[1] ? b : a)) } : undefined);
/** Was das Gerät immer braucht, auch wenn es ruht. */
export const base = (p: Pt[]): number | undefined => { if (p.length < 4) return undefined; const v = p.slice(0, -1).map((q, i) => [q[1], p[i + 1][0] - q[0]]).sort((a, b) => a[0] - b[0]), all = v.reduce((s, q) => s + q[1], 0); let w = 0; for (const q of v) { w += q[1]; if (w >= all * 0.1) return q[0]; } return v[0][0]; };
export interface Run { a: number; b: number; /** kWh */ e: number; live: boolean }
/** Läufe eines Verbrauchers. Kurze Pausen gehören dazu, sonst zerfiele ein Waschgang in viele Stücke. Werte in Watt. */
export function runs(p: Pt[], to: number): Run[] {
  const x = extremes(p), lo = base(p); if (!x || lo === undefined) return []; const span = x.hi[1] - lo; if (span < 15 || span < lo * 0.5) return [];
  const at = lo + Math.max(5, span * 0.12), o: Run[] = []; let r: Run | undefined;
  for (let i = 0; i < p.length; i++) { const end = p[i + 1]?.[0] ?? to; if (p[i][1] < at) continue; if (r && p[i][0] - r.b <= 9e5) r.b = end; else o.push((r = { a: p[i][0], b: end, e: 0, live: false })); }
  for (const q of o) { q.live = q.b >= to - 6e4; for (let i = 0; i < p.length; i++) { const a = Math.max(q.a, p[i][0]), b = Math.min(q.b, p[i + 1]?.[0] ?? to); if (b > a) q.e += (p[i][1] * (b - a)) / 3.6e9; } }
  return o.filter((q) => q.b - q.a >= 18e4);
}
/** Steigt oder fällt der Wert seit einer Stunde? */
export function drift(p: Pt[], to: number, min: number): -1 | 0 | 1 { if (p.length < 2) return 0; const old = [...p].reverse().find((q) => q[0] <= to - 36e5) ?? p[0], d = p[p.length - 1][1] - old[1]; return Math.abs(d) < min ? 0 : d > 0 ? 1 : -1; }
