import { family } from "./twins.ts";
import { expand, list, live, type Obj } from "./config.ts";
export type Hass = any;
export const dom = (id = "") => id.split(".")[0];
export const attr = (h: Hass, id?: string): Obj => h.states[id!]?.attributes || {};
export const areaOf = (h: Hass, id: string) => h.entities?.[id]?.area_id ?? h.devices?.[h.entities?.[id]?.device_id]?.area_id;
export const label = (h: Hass, id: string) => attr(h, id).friendly_name ?? id;
/** Name ohne Raum und ohne Geräteart, wenn danach noch etwas übrig bleibt. */
export function short(h: Hass, id: string, area?: string) {
  const full = label(h, id).trim(), a = h.areas?.[area!]?.name; if (!a) return full;
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), cut = (x: string, w: string) => x.replace(new RegExp(`(^|[\\s,:-])${w}(?=$|[\\s,:-])`, "giu"), " ").replace(/\s+/g, " ").trim();
  const n = cut(full, esc(a)); if (n === full || !n) return full;
  const m = dom(id) === "light" ? cut(n, "(licht|lampe|light)") : n; return m || n;
}
const dc = (h: Hass, id: string) => attr(h, id).device_class;
export const feat = (h: Hass, id: string, bit: number) => ((attr(h, id).supported_features ?? 0) & bit) !== 0;
export const dead = (h: Hass, id?: string) => !h.states[id!] || h.states[id!].state === "unavailable";

export const isMotion = (h: Hass, id: string) => dom(id) === "binary_sensor" && ["motion", "occupancy", "presence"].includes(dc(h, id));
export const isWindow = (h: Hass, id: string) => dom(id) === "binary_sensor" && ["window", "door", "opening", "garage_door"].includes(dc(h, id));
const isTemp = (h: Hass, id: string) => dom(id) === "sensor" && dc(h, id) === "temperature";
/** Zugänge zum Haus: jede Auslösung fragt nach, Wischen löst sie nie aus. */
export const critical = (h: Hass, id: string) => ["lock", "alarm_control_panel"].includes(dom(id)) || (dom(id) === "cover" && ["garage", "gate", "door"].includes(dc(h, id)));

/** Einmal geordnet statt bei jeder Frage durch das ganze Haus: Entitäten je Gerät und je Art. */
const byDev = new WeakMap<object, Map<string, any[]>>(), byDom = new WeakMap<object, Map<string, string[]>>();
const group = <T>(l: T[], k: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of l) { const i = k(x), g = m.get(i); if (g) g.push(x); else m.set(i, [x]); } return m; };
export function ofDev(h: Hass, dev?: string | null): any[] { if (!dev || !h.entities) return []; let m = byDev.get(h.entities); if (!m) byDev.set(h.entities, (m = group(Object.values<any>(h.entities), (e) => e.device_id))); return m.get(dev) ?? []; }
/** Alle Entitäten. Solange keine dazukommt oder wegfällt, bleibt es dieselbe Liste, und alles daraus Abgeleitete gilt weiter. */
const listOf = new WeakMap<object, string[]>(); let lastIds: string[] = [];
export function idsOf(h: Hass): string[] {
  let l = listOf.get(h.states); if (l) return l; l = Object.keys(h.states); if (l.length === lastIds.length && l.every((x, i) => x === lastIds[i])) l = lastIds; else if (!h.demo) lastIds = l;
  listOf.set(h.states, l); return l;
}
export function ofDom(h: Hass, d: string): string[] { const l = idsOf(h); let m = byDom.get(l); if (!m) byDom.set(l, (m = group(l, dom))); return m.get(d) ?? []; }
/** Alle Entitäten eines Raums. */
let byArea: { l?: object; e?: object; d?: object; m: Map<string, string[]> } = { m: new Map() };
export function ofArea(h: Hass, area: string): string[] {
  const l = idsOf(h); if (byArea.l !== l || byArea.e !== h.entities || byArea.d !== h.devices) byArea = { l, e: h.entities, d: h.devices, m: group(l, (id) => areaOf(h, id) ?? "") };
  return byArea.m.get(area) ?? [];
}
/** Was sich zwischen zwei Ständen geändert hat. Alle Kacheln fragen dasselbe, gerechnet wird einmal. */
let pair: { a?: object; b?: object; l: string[] } = { l: [] };
export function changed(a: Hass, b: Hass): string[] { if (pair.a !== a.states || pair.b !== b.states) { const l: string[] = [], A = idsOf(a), B = idsOf(b), x = a.states, y = b.states; for (const id of B) if (x[id] !== y[id]) l.push(id); if (A !== B) for (const id of A) if (!(id in y)) l.push(id); pair = { a: a.states, b: b.states, l }; } return pair.l; }

/** Lampen an Haushaltsgeräten, Uhren oder Kameras sind keine Raumbeleuchtung. */
export function gadget(h: Hass, id: string) {
  const dev = h.entities?.[id]?.device_id;
  if (!dev) return false;
  let n = 0;
  for (const e of ofDev(h, dev)) {
    if (e.entity_id === id || e.entity_category || e.hidden) continue;
    const d = dom(e.entity_id);
    if (["camera", "climate", "vacuum", "media_player", "humidifier", "lawn_mower"].includes(d)) return true;
    if (["sensor", "binary_sensor", "switch", "number", "select", "text"].includes(d) && !["power", "energy", "voltage", "current", "battery"].includes(dc(h, e.entity_id))) n++;
  }
  return n > 2;
}
const devOf = (h: Hass, id: string) => h.entities?.[id]?.device_id;
export const sameDev = (h: Hass, a: string, b: string) => !!devOf(h, a) && devOf(h, a) === devOf(h, b);
/** Dasselbe Gerät lokal und über eine Cloud eingebunden: die Cloud-Geräte. Erkannt an gleicher Kennung oder MAC-Adresse. */
export function cloudTwins(h: Hass, ids: string[]): Set<string> {
  const keys = (d: string) => [...(h.devices?.[d]?.identifiers ?? []), ...(h.devices?.[d]?.connections ?? [])].map((x: any[]) => String(x[1]).toLowerCase().replace(/[^a-z0-9]/g, "")).filter((k) => /^[0-9a-f]{12}$/.test(k));
  const cloud = new Set<string>(), local = new Set<string>();
  for (const id of ids) { const d = devOf(h, id); if (d) (/cloud/.test(h.entities[id]?.platform ?? "") ? cloud : local).add(d); }
  if (!cloud.size) return cloud;
  const own = new Set([...local].flatMap(keys)); return new Set([...cloud].filter((d) => !local.has(d) && keys(d).some((k) => own.has(k))));
}
/** Schalter, der einen Bewegungsmelder sperrt. Erkannt am Namen, weil es dafür keine Geräteklasse gibt. */
export const isGuard = (h: Hass, id: string) => ["switch", "input_boolean"].includes(dom(id)) && /sperre\b|sperren\b|gesperrt|(motion|presence|occupancy|detector)[ _-]?(lock|inhibit|block)/i.test(label(h, id) + " " + id.replace(/_/g, " ")) && !/kinder|child|t[uü]r|door/i.test(label(h, id) + id) && !gadget(h, id);
/** Gesperrt heißt: Schalter an, Automation aus, oder umgekehrt eingestellt. */
export const locked = (h: Hass, id: string, inv = false) => h.states[id]?.state === (dom(id) === "automation" || inv ? "off" : "on");
export const guarded = (h: Hass, r: Room) => r.guards.some((id) => locked(h, id, r.inv));
/** Ende der Sperre. Ohne Angabe gilt sie, bis sie jemand aufhebt. */
export function lockEnd(h: Hass, ids: string[], inv = false): Date | undefined {
  const on = ids.filter((id) => locked(h, id, inv)), t = on.map((id) => (h.demo ? h.locks : live.locks)[id]?.until);
  return on.length && t.every(Boolean) ? new Date(Math.max(...t.map((x) => +new Date(x!)))) : undefined;
}
/** Stufen des Reglers in Minuten, die letzte heißt dauerhaft. */
export const STEPS = [0, 15, 30, 60, 120, 180, 240, 360, 480, 720, 1440, -1];
export function setLock(h: Hass, ids: string[], inv: boolean, end: { minutes?: number; until?: string } | false) {
  if (!ids.length) return;
  const e = { entity_id: ids, ...(inv ? { invert: true } : {}) };
  if (live.server || h.demo) return h.callService("rondo", end ? "lock" : "unlock", end ? { ...e, ...(end.until ? { until: end.until } : end.minutes && end.minutes > 0 ? { duration: end.minutes * 60 } : {}) } : e);
  // Ohne Integration gibt es nur gesperrt und frei
  for (const id of ids) h.callService("homeassistant", (dom(id) === "automation" || inv) === !!end ? "turn_off" : "turn_on", { entity_id: id });
}
/** Nachlauf und Schwellen am selben Gerät wie der Melder. */
export const tuning = (h: Hass, ids: string[]) => { const dev = new Set(ids.map((id) => h.entities?.[id]?.device_id).filter(Boolean)); return Object.keys(h.entities ?? {}).filter((id) => ["number", "select"].includes(dom(id)) && dev.has(h.entities[id].device_id) && !h.entities[id].hidden && !dead(h, id) && /nachlauf|timeout|hold|delay|cooldown|clear|lux|hell|illumin|bright|schwelle|threshold|sensi|empfind|dauer|duration/i.test(id + label(h, id))); };
/** Wie nah der Raum an der Solltemperatur ist. Voll heißt erreicht. Ohne Ziel, etwa bei Aus oder nur Lüften, gibt es keinen Balken. */
export function gauge(h: Hass, id: string, target?: number): { pct: number; reached: boolean; mode: "heat" | "cool"; /** Abstand in Grad */ gap: number } | undefined {
  const s = h.states[id], a = attr(h, id), now = parseFloat(a.current_temperature), to = target ?? parseFloat(a.temperature); if (!s || isNaN(now) || isNaN(to) || ["off", "dry", "fan_only", "unavailable", "unknown"].includes(s.state)) return undefined;
  const f = h.config?.unit_system?.temperature === "°F" ? 1.8 : 1, mode = s.state === "cool" || (s.state !== "heat" && (a.hvac_action === "cooling" || (a.hvac_action !== "heating" && now > to))) ? "cool" : "heat", d = (mode === "cool" ? now - to : to - now) / f, reached = d < 0.3;
  return { pct: reached ? 100 : Math.max(8, 100 - d * 20), reached, mode, gap: Math.max(0, d * f) };
}
/** Ausschalten, das vorher nachfragt: Steckdosen, Heizung und Klima. */
export const asksOff = (h: Hass, ids: string[]) => outletOn(h, ids) || ids.some((id) => ["climate", "water_heater"].includes(dom(id)) && isOn(h, id));
/** Eingeschaltete Steckdose: Ausschalten kann etwas unterbrechen, das gerade läuft. */
export const outletOn = (h: Hass, ids: string[]) => ids.some((id) => dom(id) === "switch" && h.states[id]?.state === "on" && !isGuard(h, id) && (dc(h, id) === "outlet" || /steckdose|outlet|socket|\bplug/i.test(label(h, id) + " " + id.replace(/_/g, " ")) || !!powerOf(h, id)));
/** Leistung am selben Gerät, etwa bei einer Messsteckdose. */
export const powerOf = (h: Hass, id: string): string | undefined => { const d = devOf(h, id), l = d ? ofDev(h, d).map((e) => e.entity_id).filter((e) => dom(e) === "sensor" && dc(h, e) === "power" && !h.entities[e].entity_category && !h.entities[e].hidden && !dead(h, e)) : []; return l.find((e) => h.entities[e].platform === h.entities[id]?.platform) ?? l[0]; };
const hasCamera = (h: Hass, id: string) => {
  const dev = h.entities?.[id]?.device_id;
  return !!dev && ofDev(h, dev).some((e) => dom(e.entity_id) === "camera");
};
export interface Room { all: string[]; lights: string[]; covers: string[]; climate?: string; temp?: string; temps: string[]; hum?: string; co2?: string; fans: string[]; guards: string[]; inv: boolean; motion: string[]; windows: string[] }
/** Raumthermostate: je Raum das Thermostat und die Geräte, die es führt. */
export const thermostats = (h: Hass): Record<string, Obj> => Object.fromEntries(Object.entries<any>((h.demo ? h.thermostats : live.thermostats) ?? {}).filter(([, x]) => x.entity_id && h.states[x.entity_id]).map(([a, x]) => [a, { ...x, members: [...new Set([...(x.heat ?? []), ...(x.assist ?? []), ...(x.cool ?? [])])] }]));
const cache = new WeakMap<object, Map<string, Room>>();
/** Was es in diesem Raum oder an diesem Gerät gibt. Nichts davon wird vorausgesetzt. */
export function discover(h: Hass, c: Obj): Room {
  const key = JSON.stringify([c.area, c.entity, c.lights, c.climate, c.extra, c.hide, c.guard, c.guard_on, !c.entity && JSON.stringify((h.demo ? h.thermostats : live.thermostats)?.[c.area]), idsOf(h).length]), at = h.entities ?? h.states;
  let m = cache.get(at); if (!m) cache.set(at, (m = new Map()));
  const hit = m.get(key); if (hit) return hit;
  let all: string[];
  if (c.entity) all = [c.entity];
  else all = c.area ? ofArea(h, c.area).filter((id) => !h.entities?.[id]?.hidden && !h.entities?.[id]?.entity_category) : [];
  // Zusätzlich zugeordnete Geräte, die in Home Assistant keinen oder einen anderen Raum haben
  const extra: string[] = c.entity ? [] : (c.extra ?? []).filter((id: string) => h.states[id]); all = [...all, ...extra.filter((id) => !all.includes(id))];
  if (!c.entity) { const twin = cloudTwins(h, all); all = all.filter((id) => !c.hide?.includes(id) && (extra.includes(id) || !twin.has(devOf(h, id)))); }
  // Geräte, die ein Raumthermostat führt, stellt niemand mehr einzeln
  const room = c.entity ? undefined : thermostats(h)[c.area]; if (room) all = [...all.filter((id) => !room.members.includes(id) && id !== room.entity_id), room.entity_id];
  const by = (d: string) => all.filter((id) => dom(id) === d);
  let lights: string[] = c.lights?.length ? c.lights : c.entity ? by("light") : by("light").filter((id) => extra.includes(id) || !gadget(h, id));
  if (!c.lights?.length && !c.entity) {
    // Eine Gruppe zählt nicht zusätzlich zu ihren Mitgliedern. Liegen diese woanders, bleibt die Gruppe.
    lights = lights.filter((id) => { const m = attr(h, id).entity_id; return !Array.isArray(m) || !m.every((x: string) => lights.includes(x)); });
  }
  const covers = c.entity ? by("cover") : by("cover").filter((id) => !critical(h, id) && dc(h, id) !== "window");
  const climate = room?.entity_id ?? c.climate ?? by("climate")[0] ?? (c.entity ? by("water_heater")[0] : undefined);
  const set = h.areas?.[c.area]?.temperature_entity_id, temps = by("sensor").filter((id) => isTemp(h, id));
  // Mehrere Fühler: nur einen nehmen, wenn genau einer nach dem Raum benannt ist. Sonst fragt der Editor.
  const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, ""), an = norm(h.areas?.[c.area]?.name ?? ""), own = temps.filter((id) => !gadget(h, id)), pool = own.length ? own : temps, /* bei mehreren zählt der schlichteste Name */ brief = (l: string[]) => [...l].sort((x, y) => label(h, x).length - label(h, y).length), mine = an ? brief(pool.filter((id) => norm(label(h, id)).includes(an) && !isNaN(parseFloat(h.states[id].state)))) : [];
  const temp = c.area && set && !isNaN(parseFloat(h.states[set]?.state)) ? set : pool.length === 1 ? pool[0] : mine.length ? mine[0] : climate && attr(h, climate).current_temperature !== undefined ? climate : undefined;
  // Tür von Backofen oder Spülmaschine ist kein Fenster. Tablets und Türklingeln melden nur Bewegung, wenn es keinen echten Melder gibt.
  const moves = by("binary_sensor").filter((id) => isMotion(h, id) && !hasCamera(h, id)), real = moves.filter((id) => !gadget(h, id));
  const val = (k: string) => { const s = by("sensor").filter((id) => dc(h, id) === k && !isNaN(parseFloat(h.states[id].state))), o = s.filter((id) => !gadget(h, id)), p = o.length ? o : s, n = brief(p.filter((id) => an && norm(label(h, id)).includes(an))); return p.length === 1 ? p[0] : n[0] ?? o[0]; };
  const r = { all, hum: h.areas?.[c.area]?.humidity_entity_id && !isNaN(parseFloat(h.states[h.areas[c.area].humidity_entity_id]?.state)) ? h.areas[c.area].humidity_entity_id : val("humidity"), co2: val("carbon_dioxide"), fans: c.entity ? by("fan") : by("fan").filter((id) => !by("climate").some((k) => sameDev(h, k, id))), guards: (c.guard ? list(c.guard)!.filter((id) => id !== "none" && h.states[id]) : all.filter((id) => isGuard(h, id))), inv: c.guard_on === "off", lights, covers, climate, temp, temps, motion: c.entity || !real.length ? moves : real, windows: by("binary_sensor").filter((id) => isWindow(h, id) && (c.entity || dc(h, id) === "window" || !gadget(h, id))) };
  // Zustände wie „nicht erreichbar“ können sich ändern, deshalb nur kurz merken
  m.set(key, r); setTimeout(() => m!.delete(key), 5000);
  return r;
}

/** Alles für das Raumfenster, nach Bereichen sortiert. Bei jedem Gerät zählt nur seine Hauptsache, nicht jeder Einzelschalter. */
export interface Content { scenes: string[]; lights: string[]; covers: string[]; climates: string[]; motions: string[]; media: string[]; devices: string[]; appliances: string[]; power: string[]; sum?: string; gone: string[] }
const MAIN = ["vacuum", "lawn_mower", "climate", "humidifier", "fan", "media_player", "lock", "valve", "water_heater", "alarm_control_panel"];
export const appliance = (h: Hass, id: string) => /^home_?connect/.test(h.entities?.[id]?.platform ?? "");
export function contents(h: Hass, r: Room, shown = true): Content {
  const o: Content = { scenes: [], lights: [], covers: [], climates: [], motions: [], media: [], devices: [], appliances: [], power: [], gone: [] }, groups = new Map<string, string[]>();
  for (const id of r.all) { const k = devOf(h, id) ?? id; groups.set(k, [...(groups.get(k) ?? []), id]); }
  const put = (k: Exclude<keyof Content, "sum">, id: string) => { const z = dead(h, id) ? "gone" : k; if (!o[z].includes(id)) o[z].push(id); };
  r.lights.forEach((id) => put("lights", id)); r.covers.forEach((id) => put("covers", id));
  [r.climate, ...r.all.filter((id) => dom(id) === "climate")].forEach((id) => id && put("climates", id));
  r.motion.forEach((id) => put("motions", id)); r.guards.forEach((id) => put("motions", id));
  o.scenes = r.all.filter((id) => dom(id) === "scene" && !dead(h, id));
  for (const [dev, ids] of groups) {
    if (ids.some((id) => appliance(h, id))) {
      // Zwei Integrationen für dasselbe Gerät erkennt man an der Seriennummer
      const sn = h.devices?.[dev]?.serial_number, twin = sn && o.appliances.some((x) => h.devices?.[devOf(h, x)]?.serial_number === sn), rx = [/power_?state|einschalter|_power$/, /operation|betriebszustand|_status$/];
      if (!twin) (ids.every((id) => dead(h, id)) ? o.gone : o.appliances).push(ids.find((id) => dom(id) === "switch" && rx[0].test(id)) ?? ids.find((id) => dom(id) === "sensor" && rx[1].test(id)) ?? ids[0]);
      continue;
    }
    const main = ids.filter((id) => MAIN.includes(dom(id)) || (dom(id) === "cover" && critical(h, id)));
    if (main.length) {
      const seen = new Set<string>(), ac = main.some((id) => dom(id) === "climate");
      for (const id of main) { const d = dom(id); if (seen.has(d) || (ac && d !== "climate")) continue; seen.add(d); put(d === "climate" || d === "humidifier" || d === "fan" || d === "water_heater" ? "climates" : d === "media_player" ? "media" : "devices", id); }
      continue;
    }
    const sw = ids.filter((id) => ["switch", "input_boolean"].includes(dom(id)) && !r.guards.includes(id));
    if (!sw.length || ids.some((id) => ["light", "camera"].includes(dom(id)))) continue;
    if (sw.length === 1 ? powerOf(h, sw[0]) || !gadget(h, sw[0]) : sw.length <= 4 && !gadget(h, sw[0])) sw.forEach((id) => put("devices", id));
  }
  // Verbrauch, der noch bei keinem gezeigten Gerät steht. Geräte mit vielen Leistungswerten sind Wechselrichter oder Zähler.
  const pw = r.all.filter((id) => dom(id) === "sensor" && dc(h, id) === "power" && !dead(h, id)), n = (id: string) => pw.filter((x) => sameDev(h, x, id)).length;
  // Eine Summe aus anderen Sensoren wird zum Gesamtwert und nicht noch einmal mitgezählt
  const parts = (id: string): string[] => { const a = attr(h, id), l = a.entities ?? a.entity_id; return Array.isArray(l) ? l : []; }, sums = pw.filter((id) => parts(id).some((x) => pw.includes(x))).sort((a, b) => parts(b).length - parts(a).length);
  o.sum = sums[0];
  o.power = pw.filter((id) => n(id) < 3 && !sums.includes(id) && ![...o.devices, ...o.media].some((d) => sameDev(h, d, id)) && !o.appliances.some((d) => sameDev(h, d, id)));
  // Ein Gerät, das über mehrere Integrationen kommt, steht nur einmal da
  const ply = (l: string[], used: string[] = []) => l.filter((id, i) => { if (dom(id) !== "media_player") return true; const f = family(h, id); return !f.some((x) => used.includes(x) || (l.includes(x) && l.indexOf(x) !== i && f.indexOf(x) < f.indexOf(id))); });
  o.media = ply(o.media); o.gone = ply(o.gone, o.media);
  if (!shown) o.gone = [];
  return o;
}

// ---------- Funktionen, die ein Regler steuern kann ----------
export type FnId = "bri" | "white" | "hue" | "pos" | "tilt" | "temp" | "hum" | "fan" | "vol" | "lock" | "num" | "seek";
export interface Fn { id: FnId; ids: string[]; inv?: boolean }
export interface Opt { cover: "closed" | "open"; angle: "deg" | "pct"; angle0: number; angle100: number; shade?: string; lightColor: boolean }
const RGB = ["hs", "rgb", "rgbw", "rgbww", "xy"];
const modes = (h: Hass, id: string): string[] => attr(h, id).supported_color_modes || [];
export const isBlind = (h: Hass, id: string, o?: Opt) => (o?.shade ? o.shade === "blind" : dc(h, id) === "blind");
export function fnsOf(h: Hass, ids: string[], o?: Opt): Fn[] {
  ids = ids.filter((id) => h.states[id]);
  if (!ids.length || ids.some((id) => critical(h, id))) return [];
  const pick = (id: FnId, f: (e: string) => boolean): Fn[] => { const x = ids.filter(f); return x.length ? [{ id, ids: x }] : []; };
  switch (dom(ids[0])) {
    case "light": return [...pick("bri", (e) => modes(h, e).some((m) => m !== "onoff")), ...pick("white", (e) => modes(h, e).includes("color_temp")), ...pick("hue", (e) => modes(h, e).some((m) => RGB.includes(m)))];
    case "cover": return [...pick("pos", (e) => feat(h, e, 4)), ...pick("tilt", (e) => isBlind(h, e, o) && feat(h, e, 128))];
    case "climate": return pick("temp", (e) => feat(h, e, 1));
    case "water_heater": return pick("temp", (e) => feat(h, e, 1));
    case "humidifier": return pick("hum", () => true);
    case "fan": return pick("fan", (e) => feat(h, e, 1));
    case "media_player": return pick("vol", (e) => feat(h, e, 4));
    case "number": case "input_number": return pick("num", () => true);
  }
  return [];
}
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const clamp = (v: number, a = 0, b = 100) => Math.min(b, Math.max(a, v));
/** Weißton in eine Anzeigefarbe umrechnen: Kerze, Neutral, Kalt. */
export function kelvin(k: number) {
  const S = [[255, 146, 52], [255, 223, 174], [188, 217, 255]], p = clamp((k - 2200) / 2150, 0, 2), i = p < 1 ? 0 : 1, f = p - i;
  return S[i].map((v, j) => Math.round(v + (S[i + 1][j] - v) * f));
}
export function lightColor(h: Hass, ids: string[]): string {
  const cs: number[][] = [];
  for (const id of ids) {
    const s = h.states[id], a = attr(h, id);
    if (s?.state !== "on") continue;
    if (RGB.includes(a.color_mode) && a.rgb_color) cs.push(a.rgb_color); else if (a.color_temp_kelvin) cs.push(kelvin(a.color_temp_kelvin));
  }
  return cs.length ? `rgb(${[0, 1, 2].map((i) => Math.round(mean(cs.map((c) => c[i])))).join(" ")})` : "var(--ye)";
}
export const isOn = (h: Hass, id: string) => {
  const s = h.states[id]?.state;
  return dom(id) === "cover" ? s !== "closed" && !dead(h, id) : dom(id) === "lock" ? s === "unlocked" || s === "open" : !["off", "unavailable", "unknown", "idle", "standby", undefined].includes(s);
};
export const anyOn = (h: Hass, ids: string[]) => ids.some((id) => isOn(h, id));
export const moving = (h: Hass, ids: string[]) => ids.map((id) => h.states[id]?.state).find((s) => s === "opening" || s === "closing");
export const coverPos = (h: Hass, id: string) => attr(h, id).current_position ?? (h.states[id]?.state === "closed" ? 0 : 100);
export const range = (h: Hass, f: Fn): [number, number, number] => {
  const a = attr(h, f.ids[0]);
  if (f.id === "white") return [Math.min(...f.ids.map((i) => attr(h, i).min_color_temp_kelvin ?? 2200)), Math.max(...f.ids.map((i) => attr(h, i).max_color_temp_kelvin ?? 6500)), 50];
  if (f.id === "temp") return [a.min_temp ?? 7, a.max_temp ?? 35, a.target_temp_step ?? (h.config?.unit_system?.temperature === "°F" ? 1 : 0.5)];
  if (f.id === "hum") return [a.min_humidity ?? 0, a.max_humidity ?? 100, a.target_humidity_step ?? 1];
  if (f.id === "seek") return [0, a.media_duration || 1, 1];
  if (f.id === "lock") return [0, STEPS.length - 1, 1];
  if (f.id === "num") return [a.min ?? 0, a.max ?? 100, a.step ?? 1];
  if (f.id === "fan") return [0, 100, a.percentage_step ?? 1];
  return [0, f.id === "hue" ? 360 : 100, 1];
};
/** Echter Wert der Funktion, NaN wenn das Gerät gerade keinen meldet. */
export function raw(h: Hass, f: Fn): number {
  const on = f.ids.filter((id) => h.states[id]?.state === "on"), A = (k: string, ids = f.ids) => mean(ids.map((id) => attr(h, id)[k]).filter((v) => typeof v === "number"));
  switch (f.id) {
    case "bri": return on.length ? Math.max(1, Math.round((A("brightness", on) || 255) / 2.55)) : 0;
    case "white": return A("color_temp_kelvin", on);
    case "hue": return attr(h, on[0]).hs_color?.[0] ?? NaN;
    case "pos": return Math.round(mean(f.ids.filter((i) => !dead(h, i)).map((id) => coverPos(h, id))));
    case "tilt": return Math.round(A("current_tilt_position"));
    case "temp": return A("temperature");
    case "hum": return A("humidity");
    case "fan": return on.length ? A("percentage", on) : 0;
    case "vol": return Math.round(A("volume_level") * 100);
    case "num": return parseFloat(h.states[f.ids[0]]?.state);
    case "seek": { const a = attr(h, f.ids[0]), p = +a.media_position || 0; return Math.min(a.media_duration || p, h.states[f.ids[0]]?.state === "playing" && a.media_position_updated_at ? p + Math.max(0, (Date.now() - +new Date(a.media_position_updated_at)) / 1000) : p); }
    case "lock": {
      if (!f.ids.some((id) => locked(h, id, f.inv))) return 0;
      const end = lockEnd(h, f.ids, f.inv); if (!end) return STEPS.length - 1;
      const m = (+end - Date.now()) / 60000, i = STEPS.findIndex((x) => x >= m - 0.5); return i < 1 ? (i < 0 ? STEPS.length - 2 : 1) : i;
    }
  }
}
export const toPct = (h: Hass, f: Fn, v: number, o: Opt) => {
  if (isNaN(v)) return 0;
  const [lo, hi] = range(h, f), p = clamp(((v - lo) / (hi - lo)) * 100);
  return f.id === "pos" && o.cover === "closed" ? 100 - p : f.id === "tilt" ? 100 - p : p;
};
export const fromPct = (h: Hass, f: Fn, p: number, o: Opt) => {
  const [lo, hi, st] = range(h, f), q = (f.id === "pos" && o.cover === "closed") || f.id === "tilt" ? 100 - p : p, v = Math.round((lo + (q / 100) * (hi - lo)) / st) * st;
  return +clamp(v, lo, hi).toFixed(2);
};
/** 0 % Lamellenposition heißt in Home Assistant geschlossen. */
export const angle = (v: number, o: Opt) => Math.round(o.angle0 + (v / 100) * (o.angle100 - o.angle0));
export function write(h: Hass, f: Fn, v: number) {
  const e = { entity_id: f.ids }, a = attr(h, f.ids[0]);
  switch (f.id) {
    case "lock": return setLock(h, f.ids, !!f.inv, v < 1 ? false : { minutes: STEPS[Math.round(v)] });
    case "num": return h.callService(dom(f.ids[0]), "set_value", { ...e, value: v });
    case "bri": {
      // Ist schon etwas an, ändert der Sammelregler nur die eingeschalteten Lampen
      const on = f.ids.filter((id) => h.states[id]?.state === "on");
      return v < 1 ? h.callService("light", "turn_off", e) : h.callService("light", "turn_on", { entity_id: on.length ? on : f.ids, brightness_pct: v });
    }
    case "white": case "hue": {
      const on = f.ids.filter((id) => h.states[id]?.state === "on"), t = { entity_id: on.length ? on : f.ids };
      return h.callService("light", "turn_on", f.id === "white" ? { ...t, color_temp_kelvin: Math.round(v) } : { ...t, hs_color: [v, a.hs_color?.[1] > 20 ? a.hs_color[1] : 90] });
    }
    case "pos": return h.callService("cover", "set_cover_position", { ...e, position: v });
    case "tilt": return h.callService("cover", "set_cover_tilt_position", { ...e, tilt_position: v });
    case "temp": return h.callService(dom(f.ids[0]), "set_temperature", { ...e, temperature: v });
    case "hum": return h.callService("humidifier", "set_humidity", { ...e, humidity: v });
    case "fan": return h.callService("fan", "set_percentage", { ...e, percentage: Math.round(v) });
    case "seek": return h.callService("media_player", "media_seek", { ...e, seek_position: Math.round(v) });
    case "vol": return h.callService("media_player", "volume_set", { ...e, volume_level: v / 100 });
  }
}
/** Schalten für jede Geräteart. Gibt false zurück, wenn es nichts zu schalten gibt. */
export function toggle(h: Hass, ids: string[]): boolean {
  ids = ids.filter((id) => h.states[id]); if (!ids.length) return false;
  const d = dom(ids[0]), e = { entity_id: ids }, go = (a: string, b: string) => { h.callService(a, b, e); return true; };
  if (d === "light") return go("light", anyOn(h, ids) ? "turn_off" : "turn_on");
  if (d === "cover") return moving(h, ids) && feat(h, ids[0], 8) ? go("cover", "stop_cover") : go("cover", mean(ids.map((id) => coverPos(h, id))) >= 50 ? "close_cover" : "open_cover");
  if (d === "climate") return feat(h, ids[0], 128) || feat(h, ids[0], 256) ? go("climate", isOn(h, ids[0]) ? "turn_off" : "turn_on") : false;
  if (d === "lock") return go("lock", h.states[ids[0]].state === "locked" ? "unlock" : "lock");
  if (d === "scene") return go("scene", "turn_on");
  if (d === "button" || d === "input_button") return go(d, "press");
  if (d === "media_player") return go(d, feat(h, ids[0], 1) || feat(h, ids[0], 16384) ? "media_play_pause" : "toggle");
  if (["switch", "fan", "input_boolean", "humidifier", "script", "automation", "siren", "valve", "water_heater", "remote", "group"].includes(d)) return go("homeassistant", "toggle");
  return false;
}
/** Was ein Mediaplayer kann, nach den Merkmalen von Home Assistant. */
export function player(h: Hass, id: string) {
  const a = attr(h, id), s = h.states[id]?.state, F = (b: number) => feat(h, id, b), on = !dead(h, id) && !["off", "standby"].includes(s), run = F(1) || F(16384) || F(4096);
  return { on, playing: s === "playing" || s === "buffering", title: a.media_title as string | undefined, by: (a.media_artist ?? a.media_series_title ?? a.media_album_name ?? a.media_channel) as string | undefined, play: on && run, prev: on && F(16), next: on && F(32), power: F(128) || F(256), seek: on && F(2) && a.media_duration > 0, vol: on && F(4), step: on && (F(1024) || F(4)), mute: on && F(8), source: on && F(2048) && a.source_list?.length > 1, sound: on && F(65536) && a.sound_mode_list?.length > 1 };
}
export const canStop = (h: Hass, ids: string[]) => ids.some((id) => feat(h, id, 8));

export interface Badge { icon: string; c: string; n: string }
/** Bewegung und offene Fenster erscheinen nur, wenn es solche Melder gibt und sie gerade etwas melden. */
export function badges(h: Hass, c: Obj, r: Room, names: Record<string, string>): Badge[] {
  const items = list(c.badge) ?? (c.kind || c.entity ? [] : ["window", "motion"]), out: Badge[] = [];
  for (const raw of items) {
    const b = expand("badge", raw), word = b.entity === "window" || b.entity === "motion";
    if (b.entity === "motion" && guarded(h, r)) { out.push({ icon: "mdi:motion-sensor-off", c: "red", n: names.locked ?? "" }); continue; }
    const ids: string[] = b.entity === "window" ? r.windows : b.entity === "motion" ? r.motion : [b.entity];
    const hit = ids.filter((id) => (b.state === "auto" ? isOn(h, id) && !dead(h, id) : h.states[id]?.state === b.state));
    if (!hit.length) continue;
    const w = b.entity === "window" || (!word && isWindow(h, hit[0]));
    out.push({ icon: b.icon ?? (w ? "mdi:window-open-variant" : word || isMotion(h, hit[0]) ? "mdi:motion-sensor" : attr(h, hit[0]).icon ?? "mdi:alert-circle"), c: b.color !== "auto" ? b.color : w ? "red" : "green", n: word ? names[b.entity] : label(h, hit[0]) });
  }
  return out;
}
/** „Zustand testen“: nur die Anzeige bekommt andere Werte, kein Gerät wird geschaltet. */
export function fake(h: Hass, mode: string, ids: string[]): Hass {
  if (mode === "now") return h;
  const states = { ...h.states };
  for (const id of ids) {
    const s = states[id]; if (!s) continue;
    const d = dom(id), A = (state: string, a: Obj = {}) => (states[id] = { ...s, state, attributes: { ...s.attributes, ...a } });
    if (mode === "gone") A("unavailable");
    else if (d === "cover") A(mode === "move" ? "closing" : "open", { current_position: mode === "move" ? 55 : mode === "on" ? 40 : 100 });
    else if (mode === "off" && ["light", "switch", "binary_sensor", "fan", "climate", "humidifier"].includes(d)) A("off");
    else if (mode === "on" && d === "light") A("on", { brightness: 158, color_mode: modes(h, id).includes("color_temp") ? "color_temp" : s.attributes.color_mode, color_temp_kelvin: modes(h, id).includes("color_temp") ? 3200 : undefined });
    else if (mode === "on" && ["switch", "binary_sensor", "fan"].includes(d)) A("on");
  }
  return { ...h, states, callService: () => Promise.resolve() };
}
