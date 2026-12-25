// Art der Leuchte: aus dem Namen erkannt, für jede Lampe umstellbar. Mehrere Leuchten zusammen haben ein eigenes Symbol.
import { attr, dom, label, type Hass } from "./ha.ts";
import { settings } from "./settings.ts";
/** Kürzel → Name, Symbol an, Symbol aus, Wörter im Namen. Die Reihenfolge entscheidet: „Deckenspot“ ist ein Spot. */
export const LAMPS: Record<string, [string, string, string, RegExp?]> = {
  group: ["Mehrere Leuchten", "mdi:lightbulb-group", "mdi:lightbulb-group-outline", /\b(alle|gesamt|zentral|gruppe|all|group)\b|(licht|lampen|leuchten)gruppe/],
  fan: ["Ventilatorlicht", "mdi:ceiling-fan-light", "mdi:ceiling-fan-light", /ventilator|ceiling ?fan/],
  cove: ["Voute", "mdi:wall-sconce-flat-variant", "mdi:wall-sconce-flat-variant-outline", /voute|lichtvoute|\bcove\b|\bcoving\b/],
  strip: ["LED-Band", "mdi:led-strip-variant", "mdi:led-strip-variant", /stripe?s?\b|led.?(band|leiste)|lichtband|lichtleiste|sockel|unterbau|schrank|regal|vitrine|plinth|cabinet|shelf/],
  indirect: ["Indirekt", "mdi:light-flood-up", "mdi:light-flood-up", /indirekt|indirect|ambient|hintergrund|backlight|uplight/],
  spot: ["Spots", "mdi:light-recessed", "mdi:light-recessed", /spots?\b|einbau|strahler|downlight|recessed/],
  track: ["Schienensystem", "mdi:track-light", "mdi:track-light", /schiene|\btrack\b/],
  chandelier: ["Kronleuchter", "mdi:chandelier", "mdi:chandelier", /kronleuchter|lüster|chandelier/],
  pendant: ["Pendelleuchte", "mdi:globe-light", "mdi:globe-light-outline", /pendel|hänge(lampe|leuchte)|esstisch|pendant|hanging|dining table/],
  floor: ["Stehleuchte", "mdi:floor-lamp", "mdi:floor-lamp-outline", /steh(lampe|leuchte)|deckenfluter|bogenlampe|floor ?lamp|standing lamp/],
  table: ["Tischleuchte", "mdi:lamp", "mdi:lamp-outline", /(tisch|nacht|schreibtisch|lese)(lampe|leuchte|licht)|(table|desk|bedside|reading) ?(lamp|light)/],
  mirror: ["Spiegelleuchte", "mdi:vanity-light", "mdi:vanity-light", /spiegel|mirror|vanity/],
  wall: ["Wandleuchte", "mdi:wall-sconce-round", "mdi:wall-sconce-round-outline", /\bwand|\bwall\b|sconce/],
  ceiling: ["Deckenleuchte", "mdi:ceiling-light", "mdi:ceiling-light-outline", /\bdecke\b|decken(licht|lampe|leuchte)|ceiling/],
  outdoor: ["Außenleuchte", "mdi:coach-lamp", "mdi:coach-lamp", /außen|aussen|haustür|terrasse|balkon|einfahrt|garten|outdoor|porch|patio|garden|driveway/],
  bulb: ["Einfache Lampe", "mdi:lightbulb", "mdi:lightbulb-outline"],
};
/** Symbole, die nichts über die Leuchte sagen. */
const PLAIN = /^mdi:(lightbulb|lightbulb-outline|lightbulb-on|lightbulb-on-outline|lightbulb-variant|lightbulb-variant-outline|light-switch)$/;
export const lampSet = (id: string): string | undefined => { const k = settings.all.lamps?.[id]; return LAMPS[k] ? k : undefined; };
const many = (h: Hass, id: string) => (Array.isArray(attr(h, id).entity_id) && attr(h, id).entity_id.length > 1) || !!attr(h, id).is_hue_group;
/** Was Rondo von selbst erkennt. */
export function lampAuto(h: Hass, id: string): string { if (many(h, id)) return "group"; const n = label(h, id).toLowerCase().normalize("NFC"); return Object.entries(LAMPS).find(([, x]) => x[3]?.test(n))?.[0] ?? "bulb"; }
/** Eigene Wahl zuerst, dann ein in Home Assistant gesetztes Symbol, dann der Name. */
export function lampIcon(h: Hass, ids: string[], on = true): string {
  const l = ids.filter((id) => dom(id) === "light"), i = on ? 1 : 2; if (l.length !== 1) return LAMPS[l.length ? "group" : "bulb"][i];
  const own = lampSet(l[0]), ha = h.entities?.[l[0]]?.icon ?? attr(h, l[0]).icon; if (own) return LAMPS[own][i]; if (ha && !PLAIN.test(ha) && !/^mdi:lightbulb-(group|multiple)/.test(ha)) return ha;
  return LAMPS[ha && /^mdi:lightbulb-(group|multiple)/.test(ha) ? "group" : lampAuto(h, l[0])][i];
}
