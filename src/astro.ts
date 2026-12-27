// Sonne und Mond für einen Ort. Gängige Näherungsformeln, auf etwa eine Minute (Sonne) und wenige Minuten (Mond) genau.
const R = Math.PI / 180, DAY = 864e5, J2000 = Date.UTC(2000, 0, 1, 12), sin = Math.sin, cos = Math.cos, E = 23.4397 * R;
const days = (t: number) => (t - J2000) / DAY;
interface Eq { ra: number; de: number; dist: number }
const eq = (l: number, b: number, dist: number): Eq => ({ ra: Math.atan2(sin(l) * cos(E) - Math.tan(b) * sin(E), cos(l)), de: Math.asin(sin(b) * cos(E) + cos(b) * sin(E) * sin(l)), dist });
function sunEq(d: number): Eq { const M = (357.5291 + 0.98560028 * d) * R, C = (1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M)) * R; return eq(M + C + (102.9372 + 180) * R, 0, 149598000); }
function moonEq(d: number): Eq {
  const r = (a: number, b: number) => (a + b * d) * R, L = r(218.316, 13.176396), M = r(134.963, 13.064993), F = r(93.272, 13.22935), D = r(297.85, 12.190749), S = r(357.529, 0.98560028);
  return eq(L + (6.289 * sin(M) + 1.274 * sin(2 * D - M) + 0.658 * sin(2 * D) + 0.214 * sin(2 * M) - 0.186 * sin(S) - 0.114 * sin(2 * F)) * R, (5.128 * sin(F) + 0.281 * sin(M + F) - 0.278 * sin(F - M) + 0.173 * sin(2 * D - F)) * R, 385001 - 20905 * cos(M) - 3699 * cos(2 * D - M) - 2956 * cos(2 * D));
}
function place(q: Eq, t: number, lat: number, lon: number) { const d = days(t), H = (280.16 + 360.9856235 * d + lon) * R - q.ra, f = lat * R; return { alt: Math.asin(sin(f) * sin(q.de) + cos(f) * cos(q.de) * cos(H)) / R, az: (Math.atan2(sin(H), cos(H) * sin(f) - Math.tan(q.de) * cos(f)) / R + 540) % 360 }; }
/** Höhe über dem Horizont und Himmelsrichtung (0 Nord, 180 Süd) in Grad. */
export const sunAt = (t: number, lat: number, lon: number) => place(sunEq(days(t)), t, lat, lon);
export const moonAt = (t: number, lat: number, lon: number) => place(moonEq(days(t)), t, lat, lon);
/** Beleuchteter Anteil und Alter: 0 Neumond, 0,25 erstes Viertel, 0,5 Vollmond, 0,75 letztes Viertel. */
export function phase(t: number): { lit: number; age: number } {
  const d = days(t), s = sunEq(d), m = moonEq(d), p = Math.acos(sin(s.de) * sin(m.de) + cos(s.de) * cos(m.de) * cos(s.ra - m.ra)), i = Math.atan2(s.dist * sin(p), m.dist - s.dist * cos(p)), a = Math.atan2(cos(s.de) * sin(s.ra - m.ra), sin(s.de) * cos(m.de) - cos(s.de) * sin(m.de) * cos(s.ra - m.ra));
  return { lit: (1 + cos(i)) / 2, age: 0.5 + (0.5 * i * (a < 0 ? -1 : 1)) / Math.PI };
}
/** Neumond, Viertel und Vollmond gelten einen Tag lang, dazwischen liegt eine Phase. */
export const phaseName = (age: number): string => { const n = ["Neumond", "Zunehmende Sichel", "Erstes Viertel", "Zunehmender Mond", "Vollmond", "Abnehmender Mond", "Letztes Viertel", "Abnehmende Sichel"], e = 0.02, q = Math.round(age * 4); return Math.abs(age - q / 4) < e ? n[(q % 4) * 2] : n[Math.floor(age * 4) * 2 + 1]; };
/** Wann eine Kurve in einem Zeitraum die Höhe `at` kreuzt. */
function cross(f: (t: number) => number, a: number, b: number, at: number, step = 6e5): { up?: number; down?: number } {
  const o: { up?: number; down?: number } = {}; let y = f(a) - at; for (let t = a + step; t <= b; t += step) { const z = f(t) - at; if (y < 0 !== z < 0) { let l = t - step, h = t; for (let i = 0; i < 16; i++) { const m = (l + h) / 2; if (f(m) - at < 0 === y < 0) l = m; else h = m; } if (y < 0) o.up ??= h; else o.down ??= h; } y = z; } return o;
}
export interface Day { rise?: number; set?: number; dawn?: number; dusk?: number; noon: number; len: number }
const from = (t: number, n = 0) => { const d = new Date(t); return +new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); };
export function sunDay(t: number, lat: number, lon: number): Day {
  const a = from(t), b = from(t, 1), f = (x: number) => sunAt(x, lat, lon).alt, r = cross(f, a, b, -0.833), c = cross(f, a, b, -6); let noon = a, hi = -99; for (let x = a; x < b; x += 6e5) { const v = f(x); if (v > hi) { hi = v; noon = x; } } if (r.up && r.down && r.down > r.up) noon = (r.up + r.down) / 2;
  return { rise: r.up, set: r.down, dawn: c.up, dusk: c.down, noon, len: r.up && r.down ? (r.down - r.up + (r.down < r.up ? DAY : 0)) : hi > -0.833 ? DAY : 0 };
}
export const moonDay = (t: number, lat: number, lon: number): { rise?: number; set?: number } => { const r = cross((x) => moonAt(x, lat, lon).alt, from(t), from(t, 1), 0.125); return { rise: r.up, set: r.down }; };
/** Nächster Vollmond (0,5) oder Neumond (1). */
export function next(t: number, want: 0.5 | 1): number { const g = (x: number) => (phase(x).age - want + 2.5) % 1 - 0.5; for (let x = t; x < t + 31 * DAY; x += 36e5) { if (g(x) < 0 && g(x + 36e5) >= 0) return x + 18e5; } return t; }
/** Umriss der hellen Fläche in einem Kreis mit Radius r. Zunehmend ist auf der Nordhalbkugel rechts hell. */
export function litPath(age: number, r: number, south = false): string { const k = cos(2 * Math.PI * age), wax = (age < 0.5) !== south, a = wax ? 1 : 0, x = Math.abs(k) * r, b = k > 0 === wax ? 0 : 1; return `M0 ${-r}A${r} ${r} 0 0 ${a} 0 ${r}A${x.toFixed(2)} ${r} 0 0 ${b} 0 ${-r}Z`; }
