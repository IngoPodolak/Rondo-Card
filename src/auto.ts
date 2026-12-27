// Automatik: schlägt für jeden Raum und jedes Gerät genau das vor, was vorhanden ist.
import { MAX_BUTTONS, expand, list, live, type Obj } from "./config.ts";
import { player, isGuard, isOn, areaOf, attr, canStop, critical, dead, discover, dom, fnsOf, gauge, guarded, label, type Fn, type Hass, type Opt, powerOf, type Room } from "./ha.ts";
import { family } from "./twins.ts";
import { t } from "./i18n.ts";
import { lampIcon } from "./lamp.ts";
import { canPlan, planFor } from "./plan.ts";

export const optOf = (c: Obj, s: Obj): Opt => ({ ...(s as any), cover: c.cover && c.cover !== "global" ? c.cover : s.cover, shade: c.shade, lightColor: s.light_color });
export const WORDS = ["light", "cover", "temperature", "color", "power", "up", "stop", "down", "minus", "plus", "brightness", "white", "presets", "tilt", "lamps", "climate", "hvac", "fanmode", "motion", "plan", "prev", "play", "next", "now", "seek", "volume", "source", "sound"];
/** Bereiche des Raumfensters. */
export const SECTIONS: Record<string, [string, string]> = { scenes: ["Szenen", "mdi:palette-outline"], lights: ["Licht", "mdi:lightbulb"], covers: ["Beschattung", "mdi:window-shutter"], climates: ["Klima", "mdi:thermometer"], motions: ["Bewegung", "mdi:motion-sensor"], media: ["Medien", "mdi:speaker"], devices: ["Geräte", "mdi:devices"], power: ["Strom", "mdi:flash"] };
export interface Target { word: string; ids: string[]; fns: Fn[]; icon: string; name: string }
const ICON: Obj = { calendar: "mdi:calendar", light: "mdi:lightbulb", cover: "mdi:window-shutter", climate: "mdi:thermostat", fan: "mdi:fan", switch: "mdi:power-socket-eu", lock: "mdi:lock", media_player: "mdi:speaker", scene: "mdi:palette-outline", script: "mdi:script-text-outline", button: "mdi:gesture-tap-button", input_button: "mdi:gesture-tap-button", humidifier: "mdi:air-humidifier", water_heater: "mdi:water-boiler", vacuum: "mdi:robot-vacuum", lawn_mower: "mdi:robot-mower", input_boolean: "mdi:toggle-switch-outline", automation: "mdi:robot", number: "mdi:tune-variant", input_number: "mdi:tune-variant", select: "mdi:format-list-bulleted", input_select: "mdi:format-list-bulleted", zone: "mdi:home-account", person: "mdi:account", weather: "mdi:weather-partly-cloudy", event: "mdi:bell-ring-outline", sensor: "mdi:eye", binary_sensor: "mdi:checkbox-blank-circle-outline", alarm_control_panel: "mdi:shield-home" };
const SENSOR: Obj = { temperature: "mdi:thermometer", humidity: "mdi:water-percent", power: "mdi:flash", energy: "mdi:lightning-bolt", battery: "mdi:battery", illuminance: "mdi:brightness-5", carbon_dioxide: "mdi:molecule-co2" };
const BIN: Obj = { motion: "mdi:motion-sensor", occupancy: "mdi:motion-sensor", presence: "mdi:motion-sensor", window: "mdi:window-closed-variant", door: "mdi:door", moisture: "mdi:water-alert", smoke: "mdi:smoke-detector" };
/** Eine Sperre zeigt am Symbol, ob sie greift, nicht nur an der Farbe. */
export const LOCK = ["mdi:motion-sensor", "mdi:motion-sensor-off"];
const guardIcon = (h: Hass, id: string) => (["switch", "input_boolean"].includes(dom(id)) && (h.states[id]?.attributes.demo_guard || isGuard(h, id)) ? LOCK[+isOn(h, id)] : undefined);
export const iconOf = (h: Hass, id: string): string => dom(id) === "light" ? lampIcon(h, [id]) : guardIcon(h, id) ?? attr(h, id).icon ?? h.entities?.[id]?.icon ?? (dom(id) === "cover" ? ({ blind: "mdi:blinds-horizontal", curtain: "mdi:curtains", garage: "mdi:garage", awning: "mdi:awning-outline", gate: "mdi:gate" } as Obj)[attr(h, id).device_class] ?? ICON.cover : dom(id) === "sensor" ? SENSOR[attr(h, id).device_class] ?? ICON.sensor : dom(id) === "binary_sensor" ? BIN[attr(h, id).device_class] ?? ICON.binary_sensor : ICON[dom(id)] ?? "mdi:shape");

export const hvacIcon = (m?: string) => ({ off: "mdi:power", cool: "mdi:snowflake", heat: "mdi:fire", dry: "mdi:water-percent", fan_only: "mdi:fan", heat_cool: "mdi:autorenew", auto: "mdi:thermostat-auto" } as Obj)[m ?? ""] ?? "mdi:thermostat";
/** Heizen ist rot, Kühlen blau. Grün heißt überall: Solltemperatur erreicht. */
export const hvacColor = (m?: string) => ({ cool: "var(--bl)", heat: "var(--re)", dry: "var(--te)", fan_only: "#a0b4c8", heat_cool: "var(--pu)", auto: "var(--pu)" } as Obj)[m ?? ""] ?? "var(--or)";

/** Farbe nach dem Abstand zur Solltemperatur, ohne Ziel nach der Betriebsart. */
export const goalColor = (h: Hass, id: string, target?: number) => { const g = gauge(h, id, target); return g?.reached ? "var(--gr)" : hvacColor(g ? g.mode : h.states[id]?.state); };
/** Hauptgerät der Kachel: das Gerät selbst oder das, was der Raum zuerst hergibt. */
export const primary = (c: Obj, r: Room): string[] => (c.entity ? [c.entity] : r.lights.length ? r.lights : r.covers.length ? r.covers : r.climate ? [r.climate] : []);

export function target(h: Hass, c: Obj, r: Room, o: Opt, entity: string): Target {
  const L = r.lights, C = r.covers, P = primary(c, r), only = (ids: string[], ...f: string[]) => fnsOf(h, ids, o).filter((x) => f.includes(x.id));
  const w = (ids: string[], fns: Fn[], icon: string, name: string): Target => ({ word: entity, ids, fns, icon, name: t(name) });
  // Die Sperre des Raums verhält sich überall gleich, auch als einzeln eingebauter Knopf
  if (!c.entity && r.guards.includes(entity)) return { ...target(h, c, r, o, "motion"), name: label(h, entity) };
  const M = c.entity && dom(c.entity) === "media_player" ? [c.entity] : [];
  switch (entity) {
    case "prev": return w(M, [], "mdi:skip-previous", "Zurück");
    case "next": return w(M, [], "mdi:skip-next", "Weiter");
    case "play": return w(M, [], M[0] && player(h, M[0]).playing ? "mdi:pause" : "mdi:play", "Wiedergabe");
    case "now": return w(M, [], "mdi:music-note", "Was gerade läuft");
    case "seek": return w(M, M[0] && player(h, M[0]).seek ? [{ id: "seek", ids: M }] : [], "mdi:progress-clock", "Stelle im Titel");
    case "volume": return w(M, fnsOf(h, M, o), "mdi:volume-high", "Lautstärke");
    case "source": return w(M, [], "mdi:import", "Quelle");
    case "sound": return w(M, [], "mdi:surround-sound", "Klangmodus");
    case "light": return w(L, fnsOf(h, L, o), lampIcon(h, L), "Licht");
    case "cover": return w(C, fnsOf(h, C, o), C[0] ? iconOf(h, C[0]) : ICON.cover, C[0] && attr(h, C[0]).device_class === "blind" ? "Jalousie" : "Rollladen");
    case "temperature": return w(r.climate ? [r.climate] : [], r.climate ? fnsOf(h, [r.climate], o) : [], "mdi:thermometer", "Temperatur");
    case "climate": return w(r.climate ? [r.climate] : [], r.climate ? fnsOf(h, [r.climate], o) : [], "mdi:air-conditioner", "Klima mit allen Einstellungen");
    case "hvac": return w(r.climate ? [r.climate] : [], [], hvacIcon(r.climate && h.states[r.climate]?.state), "Betriebsart");
    case "fanmode": return w(r.climate ? [r.climate] : [], [], "mdi:fan", "Lüfterstufe");
    case "color": return w(L, only(L, "white", "hue"), "mdi:palette", "Lichtfarbe");
    case "brightness": return w(L, only(L, "bri"), "mdi:brightness-6", "Helligkeit");
    case "white": return w(L, only(L, "white"), "mdi:thermometer-lines", "Weißton");
    case "presets": return w(L, only(L, "white"), "mdi:palette-swatch", "Fertige Weißtöne");
    case "lamps": return w(L, [], "mdi:lightbulb-group", "Alle Lampen einzeln");
    case "tilt": return w(C, only(C, "tilt"), "mdi:angle-acute", "Winkel");
    case "motion": { const G = r.guards; return w(G.length ? G : r.motion, G.length && (live.server || h.demo) ? [{ id: "lock", ids: G, inv: r.inv }] : [], G.length && guarded(h, r) ? "mdi:motion-sensor-off" : "mdi:motion-sensor", "Bewegungsmelder"); }
    case "plan": return w([...(r.climate ? [r.climate] : []), ...C, ...L], [], "mdi:clock-outline", "Zeitplan");
    case "power": return w(P, fnsOf(h, P, o), ["scene", "script", "button", "input_button"].includes(dom(P[0])) ? "mdi:play" : dom(P[0]) === "lock" ? "mdi:lock-open-variant" : "mdi:power", "Schalten");
    case "up": return w(C, [], "mdi:arrow-up", "Auf");
    case "stop": return w(C, [], "mdi:stop", "Stopp");
    case "down": return w(C, [], "mdi:arrow-down", "Ab");
    case "minus": return w(P, fnsOf(h, P, o), "mdi:minus", "Weniger");
    case "plus": return w(P, fnsOf(h, P, o), "mdi:plus", "Mehr");
  }
  return { word: "", ids: h.states[entity] ? [entity] : [], fns: fnsOf(h, [entity], o), icon: iconOf(h, entity), name: label(h, entity) };
}
export function sliderFn(h: Hass, c: Obj, r: Room, o: Opt): Fn | undefined {
  const s = expand("slider", c.slider);
  if (s.entity === "none" || c.kind) return undefined;
  const ids = s.entity ? target(h, c, r, o, s.entity).ids : primary(c, r);
  let f = fnsOf(h, ids, o);
  if (!f.length && !s.entity && !c.entity) f = [...fnsOf(h, r.covers, o), ...(r.climate ? fnsOf(h, [r.climate], o) : [])];
  return f.find((x) => x.id === s.mode) ?? f[0];
}
/** Knöpfe der Raumvorlage, immer in derselben Reihenfolge. */
export const SLOTS = ["temperature", "cover", "motion", "light"];
export const slotsOf = (s: Obj): string[] => (Array.isArray(s.room_buttons) ? s.room_buttons.filter((x: string) => SLOTS.includes(x)) : SLOTS);
export function autoButtons(h: Hass, c: Obj, r: Room, s: Obj, o: Opt): string[] {
  if (c.kind) return [];
  const color = fnsOf(h, r.lights, o).some((f) => f.id !== "bri");
  if (c.entity) {
    const d = dom(c.entity), f = fnsOf(h, [c.entity], o);
    if (d === "light") return color && s.light_tile === "two" ? ["color", "power"] : ["power"];
    if (d === "cover") return ["up", ...(canStop(h, [c.entity]) ? ["stop"] : []), "down"];
    if (d === "media_player") { const p = player(h, c.entity); return p.play ? [...(p.prev && p.title ? ["prev"] : []), "play", ...(p.next && p.title ? ["next"] : []), ...(!p.title && p.power ? ["power"] : [])] : p.power || dead(h, c.entity) ? ["power"] : []; }
    if (d === "climate" && f.length) return [...(attr(h, c.entity).hvac_modes?.length > 1 ? ["hvac"] : []), "minus", "plus"];
    if (["climate", "water_heater", "humidifier", "number", "input_number"].includes(d) && f.length) return ["minus", "plus"];
    return ["sensor", "binary_sensor", "weather", "person", "sun", "calendar", "camera", "alarm_control_panel", "vacuum", "update", "device_tracker", "select", "input_select", "number", "input_number", "event", "zone"].includes(d) ? [] : ["power"];
  }
  const two = color && s.light_room === "two", out: string[] = [];
  // Ohne Thermostat oder Klima gibt es nichts zu stellen, die Temperatur steht dann nur im Text
  const has: Obj = { temperature: !!r.climate && !two, cover: r.covers.length > 0, motion: r.guards.some((id) => !dead(h, id)), light: r.lights.length > 0 };
  // Reihenfolge und Auswahl gibt die gemeinsame Vorlage für alle Räume vor
  for (const w of slotsOf(s)) if (has[w]) out.push(...(two && w === "light" ? ["color"] : []), w);
  return out.slice(0, MAX_BUTTONS);
}
export function autoFooter(h: Hass, c: Obj, r: Room, o: Opt): string[] {
  if (c.kind) return [];
  if (c.entity && dom(c.entity) === "media_player") { const p = player(h, c.entity), out = [p.title ? "now" : "", p.seek ? "seek" : "", p.vol || p.step ? "volume" : "", p.source ? "source" : "", p.sound ? "sound" : "", p.play && p.title && p.power ? "power" : ""].filter(Boolean); return out; }
  const has = (w: string) => target(h, c, r, o, w).fns.length > 0, out: string[] = [];
  if (r.lights.length) { if (has("brightness")) out.push("brightness"); if (has("white")) out.push("white", ...(c.entity ? ["presets"] : [])); if (target(h, c, r, o, "color").fns.some((f) => f.id === "hue")) out.push("color"); }
  if (r.covers.length) { out.push("cover"); if (o.shade !== "shutter" && r.covers.some((id) => attr(h, id).supported_features & 240 && (o.shade === "blind" || attr(h, id).device_class === "blind"))) out.push("tilt"); }
  if (r.climate) out.push(c.entity && dom(c.entity) === "climate" ? "climate" : "temperature");
  if (!c.entity) out.push(...r.fans.filter((id) => h.states[id].state !== "unavailable"), ...(r.guards.length ? ["motion"] : []));
  if (canPlan(h) && !(c.entity && critical(h, c.entity)) && (r.climate || r.covers.length || (r.lights.length && (c.entity || planFor(h, "light", c.area, r.lights))))) out.push("plan");
  if (r.lights.length > 1) out.push("lamps");
  return out;
}
export interface Eff { r: Room; o: Opt; buttons: any[]; footer: any[]; badge: any[]; popup: any[]; fn?: Fn }
export function effective(h: Hass, c: Obj, s: Obj): Eff {
  const r = discover(h, c), o = optOf(c, s);
  return { r, o, popup: list(c.popup) ?? (c.entity || c.kind ? [] : Object.keys(SECTIONS)), fn: sliderFn(h, c, r, o), buttons: list(c.buttons) ?? autoButtons(h, c, r, s, o), footer: list(c.footer) ?? autoFooter(h, c, r, o), badge: list(c.badge) ?? (c.kind || c.entity ? [] : [...(r.windows.length ? ["window"] : []), ...(r.motion.length + r.guards.length ? ["motion"] : [])]) };
}
/** Alle Entitäten, von denen die Anzeige abhängt. Nur wenn sich davon etwas ändert, wird neu gezeichnet. */
export function tracked(h: Hass, c: Obj, e: Eff): string[] {
  const x = new Set<string>([...e.r.lights, ...e.r.covers, ...e.r.motion, ...e.r.windows, ...e.r.fans, ...e.r.guards, ...(c.values || [])]);
  for (const id of [e.r.hum, ...(c.entity ? [] : e.r.all.filter((q) => critical(h, q))), e.r.climate, e.r.temp, c.entity, c.entity && powerOf(h, c.entity), expand("slider", c.slider).entity]) if (id) x.add(id);
  if (dom(c.entity) === "media_player") family(h, c.entity).forEach((id) => x.add(id));
  for (const [k, l] of [["buttons", e.buttons], ["footer", e.footer], ["badge", e.badge]] as const) for (const b of l) { const id = expand(k, b).entity; if (id?.includes(".")) x.add(id); }
  return [...x];
}
/** Bausteine, die der Editor zum Ziehen anbietet. */
export function palette(h: Hass, c: Obj, e: Eff): { word: string[]; devices: string[] } {
  const { r, o } = e, ok = (w: string) => { const x = target(h, c, r, o, w); return w === "fanmode" ? !!attr(h, r.climate).fan_modes?.length : ["lamps", "up", "stop", "down", "power", "climate", "hvac", "motion", "plan"].includes(w) ? x.ids.length > 0 : w === "temperature" ? !!r.climate : ["prev", "play", "next", "now", "seek", "volume", "source", "sound"].includes(w) ? x.ids.length > 0 : w === "light" || w === "cover" ? x.ids.length > 0 : x.fns.length > 0; };
  const words = c.entity ? ["power", "color", "up", "stop", "down", "minus", "plus", "brightness", "white", "presets", "cover", "tilt", "temperature", "climate", "hvac", "fanmode", "plan", "prev", "play", "next", "now", "seek", "volume", "source", "sound"] : ["temperature", "cover", "light", "color", "brightness", "white", "presets", "tilt", "lamps", "climate", "hvac", "fanmode", "motion", "plan"];
  const area = c.area ?? (c.entity && areaOf(h, c.entity));
  const near = Object.keys(h.states).filter((id) => area && areaOf(h, id) === area && usable(h, id) && !h.entities?.[id]?.entity_category);
  return { word: words.filter((w) => ok(w) && !(["up", "stop", "down"].includes(w) && !r.covers.length)), devices: near };
}
export const usable = (h: Hass, id: string) => !h.entities?.[id]?.hidden && ["light", "cover", "climate", "fan", "switch", "lock", "media_player", "scene", "script", "button", "input_button", "input_boolean", "humidifier", "water_heater", "sensor", "automation", "valve", "vacuum", "lawn_mower", "number", "input_number", "select", "input_select"].includes(dom(id));
export { critical };
