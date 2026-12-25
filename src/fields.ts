import type { Obj, Sel } from "./config.ts";
import { dom, critical, isWindow, isMotion, type Hass } from "./ha.ts";
import { SECTIONS, usable, WORDS } from "./auto.ts";
import { settings } from "./settings.ts";
import { t } from "./i18n.ts";
import { COLOR_OPTS } from "./style.ts";
export interface Field { k: string; l: string; t: "select" | "seg" | "toggle" | "text" | "icon" | "entity" | "area" | "color" | "lamps" | "action" | "extra" | "hide"; o?: string[][]; d?: (h: Hass, id: string) => boolean; adv?: boolean; words?: string[][]; ph?: string; lock?: boolean }
export const ACTIONS = [["toggle", "Schalten"], ["mode", "Funktion wechseln"], ["grow", "Vergrößern"], ["popup", "Pop-up"], ["history", "Verlauf"], ["more-info", "HA-Details"], ["none", "Nichts"]];
export const PARTS: { p: Sel["part"]; n: string; i: string }[] = [
  { p: "icon", n: "Symbol", i: "mdi:shape-outline" }, { p: "badge", n: "Badges", i: "mdi:bell-badge" }, { p: "name", n: "Name und Werte", i: "mdi:format-title" },
  { p: "slider", n: "Regler", i: "mdi:tune-variant" }, { p: "buttons", n: "Knöpfe", i: "mdi:gesture-tap" }, { p: "footer", n: "Unterzeile", i: "mdi:dock-bottom" }, { p: "popup", n: "Raumfenster", i: "mdi:window-maximize" }];
const press = (z: string, adv = false): Field[] => (["tap", "hold"] as const).map((k) => ({ k, l: k === "tap" ? "Kurz drücken" : "Lang drücken", t: "action", adv, o: [["global", `${t("Global")}: ${t(ACTIONS.find((a) => a[0] === settings.all[`${z}_${k}`])?.[1] ?? "Eigene Aktion")}`], ...ACTIONS, ["custom", "Eigene Aktion"]] }));
const SLIDE = ["light", "cover", "climate", "fan", "media_player", "humidifier", "water_heater"];
export function fields(s: Sel, v: Obj, c: Obj, h: Hass): Field[] {
  const direct = ["up", "stop", "down", "minus", "plus", "hvac", "fanmode"].includes(v.entity);
  switch (s.part) {
    case "tile": return c.kind === "section" ? [{ k: "area", l: "Raum", t: "area" }] : [
      ...(c.entity ? [{ k: "entity", l: "Gerät", t: "entity", d: (h2, id) => usable(h2, id) || ["binary_sensor", "person", "weather", "vacuum", "alarm_control_panel"].includes(dom(id)) } as Field] : [{ k: "area", l: "Raum", t: "area" } as Field]),
      { k: "size", l: "Größe", t: "seg", o: [["mini", "Mini"], ["half", "Halb"], ["row", "Zeile"], ["large", "Groß"]] },
      ...(c.entity ? [] : [{ k: "extra", l: "Fehlt etwas in diesem Raum?", t: "extra" } as Field, { k: "hide", l: "Im Raum zeigen", t: "hide" } as Field, { k: "climate", l: "Raumregler", t: "entity", ph: "Automatisch", d: (_h, id) => dom(id) === "climate" } as Field, { k: "lights", l: "Lampen dieses Raums", t: "lamps", adv: true } as Field]),
      { k: "cover", l: "Rollladen in Prozent", t: "select", o: [["global", "wie global"], ["closed", "zu"], ["open", "offen"]] },
      { k: "shade", l: "Bauart", t: "select", adv: true, o: [["", "aus Geräteklasse"], ["shutter", "Rollladen"], ["blind", "Jalousie"]] }, ...press("tile", true)];
    case "icon": return [{ k: "icon", l: "Symbol", t: "icon", ph: c.entity ? "passend zum Gerät" : "Symbol des Raums" }, { k: "color", l: "Farbe", t: "color", o: COLOR_OPTS }, ...(c.kind === "section" ? [] : press(c.entity ? "symg" : "symr"))];
    case "badge": return s.index === undefined ? [] : [{ k: "entity", l: "Beobachtet", t: "entity", words: [["window", "Offene Fenster des Raums"], ["motion", "Bewegung im Raum"]], d: (_h, id) => ["binary_sensor", "switch", "input_boolean", "lock", "cover", "update", "person"].includes(dom(id)) },
      { k: "state", l: "Erscheint bei", t: "select", o: [["auto", "Meldung"], ["on", "an"], ["off", "aus"], ["unavailable", "nicht erreichbar"]] },
      { k: "icon", l: "Zeichen", t: "icon", ph: "passend zum Gerät" }, { k: "color", l: "Farbe", t: "color", o: COLOR_OPTS }];
    case "name": return [{ k: "name", l: "Name", t: "text", ph: c.entity ? "Name des Geräts" : "Name des Raums" }, ...["Erster Wert", "Zweiter Wert", "Dritter Wert"].map((l, i): Field => ({ k: "v" + i, l, t: "entity", d: (_h, id) => ["sensor", "binary_sensor", "person", "weather", "input_number", "number", "input_select", "select"].includes(dom(id)) }))];
    case "slider": return [{ k: "entity", l: "Steuert", t: "entity", ph: "Automatisch", words: [["none", "kein Regler"], ...(c.entity ? [] : [["light", "Licht des Raums"], ["cover", "Rollläden des Raums"], ["temperature", "Temperatur des Raums"]])], d: (h2, id) => SLIDE.includes(dom(id)) && !critical(h2, id) },
      { k: "mode", l: "Startet mit", t: "select", o: [["auto", "Automatisch"], ["bri", "Helligkeit"], ["white", "Weißton"], ["hue", "Farbe"], ["pos", "Rollladen"], ["tilt", "Winkel"]] }];
    case "popup": return s.index === undefined || SECTIONS[v.entity] || v.card ? [] : [{ k: "entity", l: "Gerät", t: "entity", d: usable }];
    case "buttons": case "footer": {
      if (s.index === undefined) return [];
      const word = WORDS.includes(v.entity), lock = !word && !!v.entity && critical(h, v.entity);
      const who: Field[] = word ? [] : [{ k: "entity", l: "Steuert", t: "entity", d: usable }], names: Field[] = [{ k: "name", l: "Eigener Name", t: "text", ph: "Name des Geräts" }, { k: "icon", l: "Eigenes Symbol", t: "icon", ph: "passend zum Gerät" }];
      if (s.part === "footer") return [...who, ...names, ...(word ? [] : [{ k: "confirm", l: "Vorher nachfragen", t: "toggle", lock } as Field, { k: "color", l: "Eigene Farbe", t: "color", o: COLOR_OPTS, adv: true } as Field])];
      return [...who, ...(direct ? [] : press("btn")), ...(direct ? [] : [{ k: "show", l: "Anzeige", t: "seg", o: [["auto", "Auto"], ["icon", "Symbol"], ["value", "Wert"], ["both", "Beides"]] } as Field, { k: "state_color", l: "Farbe folgt Zustand", t: "toggle" } as Field, { k: "confirm", l: "Vorher nachfragen", t: "toggle", lock } as Field, { k: "visible", l: "Sichtbar", t: "select", o: [["always", "Immer"], ["active", "Nur wenn aktiv"]] } as Field]),
        ...names.map((f) => ({ ...f, adv: true })), { k: "color", l: "Eigene Farbe", t: "color", o: COLOR_OPTS, adv: true }];
    }
  }
}
export { isWindow, isMotion };
