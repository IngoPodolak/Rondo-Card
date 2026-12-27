// Konfiguration: feste Teile, höchstens zwei Ebenen.
// Fehlt ein Teil, gilt die Automatik. Eine leere Liste heißt ausdrücklich „keine“.
export type Obj = Record<string, any>;
export type ListPart = "badge" | "buttons" | "footer" | "popup" | "items";
export type PartName = "tile" | "icon" | "name" | "slider" | ListPart;
export interface Sel { part: PartName; index?: number }
export const MAX_BUTTONS = 4;
export const LISTS: ListPart[] = ["badge", "buttons", "footer", "popup", "items"];
export const isList = (p: string): p is ListPart => LISTS.includes(p as ListPart);

/** Feld, das allein als Kurzform (nur Text) geschrieben wird. */
const SHORT: Record<string, string> = { icon: "icon", slider: "entity", buttons: "entity", badge: "entity", footer: "entity", popup: "entity", items: "entity" };
export const DEFAULTS: Record<string, Obj> = {
  tile: { size: "row", cover: "global", tap: "global", hold: "global", guard_on: "on", close: 60, min: 900, labels: "active", view: "detail", span: "days" },
  icon: { color: "auto", tap: "global", hold: "global" },
  badge: { state: "auto", color: "auto" },
  slider: { mode: "auto" },
  buttons: { tap: "global", hold: "global", show: "auto", state_color: true, confirm: false, visible: "always", color: "auto" },
  footer: { confirm: false, color: "auto" },
  popup: {},
  items: { show: "auto", color: "auto", visible: "always" },
};
/** Vorgaben einzelner Bausteine, sie stehen nicht in der Karte. */
export const KIND: Record<string, Obj> = { rest: { mode: "idle", after: "120", from: "700", bg: "black" }, car: { bar: "soft", stage: "photo", body: "auto", paint: "silver" }, cam: { close: "180", talk: true } };
/** Bausteine, die keine Kachel sind. */
export const KINDS = ["nav", "chips", "window", "beside", "trade", "alerts", "energy", "playing", "values", "car", "rest", "sun", "cam", "jobs"];
/** Was die Integration liefert: Räume für alle Dashboards und das Ende von Sperren. Ohne sie bleibt beides leer. */
export const live: { server: boolean; rooms: Record<string, Obj>; locks: Record<string, { until: string }>; plans: Record<string, any>; house?: Obj; sun?: Obj; thermostats: Record<string, Obj>; hide: string[]; /** wann fertige Geräte abgehakt wurden */ jobs?: Record<string, string>; reminders?: { all: Obj[]; active: any[] } } = { hide: [], server: false, rooms: {}, locks: {}, plans: {}, thermostats: {} };
export const ROOM_TILE = ["extra", "hide", "lights", "climate", "shade", "cover", "guard", "guard_on", "window"];
export const ROOM_KEYS = ["name", "icon", "badge", "values", "slider", "buttons", "footer", "popup", ...ROOM_TILE];
/** Felder, die ein Teil im gemeinsamen Raum belegt. */
export const roomKeys = (p: PartName): string[] => (p === "tile" ? ROOM_TILE : p === "name" ? ["name", "values"] : [p]);
/** Raum für alle Dashboards, darüber die Abweichungen dieser Kachel. */
export const merged = (c: Obj): Obj => (c.area && !c.kind && live.rooms[c.area] ? { ...Object.fromEntries(Object.entries(live.rooms[c.area]).filter(([k]) => ROOM_KEYS.includes(k))), ...c } : c);
const empty = (v: any) => v === undefined || v === null || v === "";
const same = (a: any, b: any) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function compact(kind: string, o: Obj): any {
  const out: Obj = {}, short = SHORT[kind];
  for (const [k, v] of Object.entries(o)) if (!empty(v) && !same(v, DEFAULTS[kind]?.[k])) out[k] = v;
  const keys = Object.keys(out);
  if (!keys.length) return undefined;
  return keys.length === 1 && keys[0] === short ? out[short] : out;
}
export const expand = (kind: string, v: any): Obj => ({ ...DEFAULTS[kind], ...(typeof v === "string" ? { [SHORT[kind]]: v } : v || {}) });
export const list = (v: any): any[] | undefined => (v === undefined || v === null ? undefined : Array.isArray(v) ? v : [v]);

const TILE = ["area", "entity", "size", "cover", "shade", "climate", "lights", "extra", "hide", "guard", "guard_on", "window", "id", "trigger", "state", "close", "view", "span", "start", "calendars", "colors", "min", "labels", "cards", "trade", "floor", "power", "price", "energy", "cost", "grid", "solar", "battery", "soc", "floors", "flow", "gap", "mode", "device", "devices", "picture", "tank_size", "tap", "hold"];
const ORDER = ["type", "kind", "trade", "floor", "id", "area", "entity", "size", "name", "icon", "items", "badge", "values", "slider", "buttons", "footer", "popup", "extra", "hide", "lights", "climate", "shade", "cover", "tap", "hold"];
/** Leere und unbenutzte Felder fallen weg, die Reihenfolge ist immer gleich, Unbekanntes bleibt erhalten. */
export function tidy(cfg: Obj): Obj {
  const out: Obj = {};
  for (const k of [...ORDER, ...Object.keys(cfg).filter((k) => !ORDER.includes(k))]) {
    let v = cfg[k];
    if (k in DEFAULTS.tile && same(v, DEFAULTS.tile[k])) v = undefined; if (KIND[cfg.kind] && k in KIND[cfg.kind] && same(v, KIND[cfg.kind][k])) v = undefined;
    if ((k === "icon" || k === "slider") && v !== undefined) v = compact(k, expand(k, v));
    if (isList(k) && v !== undefined && v !== null) v = list(v)!.map((b) => compact(k, expand(k, b))).filter((b) => b !== undefined);
    if ((k === "values" || k === "lights") && Array.isArray(v)) { v = v.filter((x) => !empty(x)); if (!v.length) v = undefined; }
    if (!empty(v)) out[k] = v;
  }
  return out;
}
export function readPart(cfg: Obj, s: Sel, eff?: any[]): Obj {
  if (s.part === "tile" && KINDS.includes(cfg.kind)) return { ...DEFAULTS.tile, ...KIND[cfg.kind], ...cfg, icon: expand("icon", cfg.icon).icon };
  if (s.part === "tile") return { ...DEFAULTS.tile, ...Object.fromEntries(TILE.filter((k) => cfg[k] !== undefined).map((k) => [k, cfg[k]])) };
  if (s.part === "name") return { name: cfg.name, v0: cfg.values?.[0], v1: cfg.values?.[1], v2: cfg.values?.[2] };
  if (isList(s.part)) return s.index === undefined ? {} : expand(s.part, (list(cfg[s.part]) ?? eff ?? [])[s.index]);
  return expand(s.part, cfg[s.part]);
}
/** eff: die gerade sichtbare Liste. Wird die Automatik angefasst, entsteht daraus eine feste Liste. */
export function writePart(cfg: Obj, s: Sel, key: string, value: any, eff: any[] = []): Obj {
  const c = structuredClone(cfg);
  if (s.part === "tile") c[key] = value;
  else if (s.part === "name") {
    if (key === "name") c.name = value;
    else { const v = [...(c.values || [])]; v[+key[1]] = value; c.values = v; }
  } else if (isList(s.part)) {
    const b = [...(list(c[s.part]) ?? eff)];
    b[s.index!] = compact(s.part, { ...expand(s.part, b[s.index!]), [key]: value });
    c[s.part] = b;
  } else c[s.part] = compact(s.part, { ...expand(s.part, c[s.part]), [key]: value });
  return tidy(c);
}
export const without = (l: any[], i: number) => l.filter((_, j) => j !== i);
export const insert = (l: any[], i: number, x: any) => [...l.slice(0, i), x, ...l.slice(i)];
/** Einfügestelle „vor Element to“ in der Liste, wie man sie beim Ziehen sieht. */
export const move = (l: any[], from: number, to: number) => insert(without(l, from), to > from ? to - 1 : to, l[from]);

export function validate(cfg: Obj) {
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) throw new Error("Rondo: configuration is empty");
  for (const k of ["values", "lights"]) if (cfg[k] !== undefined && !Array.isArray(cfg[k])) throw new Error(`Rondo: ${k} must be a list`);
  if (Array.isArray(cfg.buttons) && cfg.buttons.length > MAX_BUTTONS) throw new Error(`Rondo: at most ${MAX_BUTTONS} buttons`);
}
