import type { Obj, Sel } from "./config.ts";
import { dom, critical, isWindow, isMotion, type Hass } from "./ha.ts";
import { SECTIONS, usable, WORDS } from "./auto.ts";
import { settings } from "./settings.ts";
import { t } from "./i18n.ts";
import { board } from "./extra.ts";
import { COLOR_OPTS } from "./style.ts";
export interface Field { k: string; l: string; t: "select" | "seg" | "toggle" | "text" | "icon" | "entity" | "area" | "color" | "lamps" | "action" | "extra" | "hide" | "cards" | "view" | "ident" | "kinds" | "cals"; o?: string[][]; d?: (h: Hass, id: string) => boolean; adv?: boolean; words?: string[][]; ph?: string; lock?: boolean }
export const ACTIONS = [["toggle", "Schalten"], ["mode", "Funktion wechseln"], ["grow", "Vergrößern"], ["popup", "Pop-up"], ["history", "Verlauf"], ["more-info", "HA-Details"], ["none", "Nichts"]];
export const PARTS: { p: Sel["part"]; n: string; i: string }[] = [
  { p: "icon", n: "Symbol", i: "mdi:shape-outline" }, { p: "badge", n: "Badges", i: "mdi:bell-badge" }, { p: "name", n: "Name und Werte", i: "mdi:format-title" },
  { p: "slider", n: "Regler", i: "mdi:tune-variant" }, { p: "buttons", n: "Knöpfe", i: "mdi:gesture-tap" }, { p: "footer", n: "Unterzeile", i: "mdi:dock-bottom" }, { p: "popup", n: "Raumfenster", i: "mdi:window-maximize" }, { p: "items", n: "Einträge", i: "mdi:dots-horizontal-circle-outline" }];
const press = (z: string, adv = false): Field[] => (["tap", "hold"] as const).map((k) => ({ k, l: k === "tap" ? "Kurz drücken" : "Lang drücken", t: "action", adv, o: [["global", `${t("Global")}: ${t(ACTIONS.find((a) => a[0] === settings.all[`${z}_${k}`])?.[1] ?? "Eigene Aktion")}`], ...ACTIONS, ["custom", "Eigene Aktion"]] }));
const SLIDE = ["light", "cover", "climate", "fan", "media_player", "humidifier", "water_heater"];
export function fields(s: Sel, v: Obj, c: Obj, h: Hass): Field[] {
  const direct = ["up", "stop", "down", "minus", "plus", "hvac", "fanmode"].includes(v.entity);
  switch (s.part) {
    case "tile": switch (c.kind) {
      case "nav": return [{ k: "labels", l: "Beschriftung", t: "seg", o: [["active", "Offene Ansicht"], ["always", "Immer"], ["never", "Nie"]] }];
      case "chips": return [];
      case "trade": return [{ k: "trade", l: "Gewerk", t: "select", o: [["heat", "Heizung"], ["cover", "Beschattung"], ["light", "Licht"], ["open", "Fenster und Türen"]] }, { k: "name", l: "Name", t: "text" }, { k: "icon", l: "Symbol", t: "icon" }, { k: "hide", l: "Diese Geräte zählen mit", t: "hide" }];
      case "beside": return [{ k: "area", l: "Raum am Anfang", t: "area" }, { k: "min", l: "Daneben ab Breite", t: "select", o: [["700", "700 Punkte"], ["900", "900 Punkte"], ["1100", "1100 Punkte"], ["1300", "1300 Punkte"]] }];
      case "window": return [{ k: "name", l: "Name", t: "text", ph: "Freies Fenster" }, { k: "icon", l: "Symbol", t: "icon" }, { k: "id", l: "Kurzname zum Öffnen", t: "ident" },
        { k: "trigger", l: "Öffnet sich von selbst bei", t: "entity", ph: "nie, nur von Hand", d: (_h, id) => ["binary_sensor", "event", "button", "input_button", "input_boolean", "switch", "person", "lock", "alarm_control_panel", "cover", "input_select", "media_player"].includes(dom(id)) },
        ...(c.trigger && !["event", "button", "input_button"].includes(dom(c.trigger)) ? [{ k: "state", l: "Wenn der Zustand ist", t: "text", ph: "on" } as Field] : []),
        ...(c.trigger ? [{ k: "close", l: "Schließt von selbst", t: "select", o: [["30", "nach 30 Sekunden"], ["60", "nach 1 Minute"], ["180", "nach 3 Minuten"], ["state", "wenn der Zustand endet"], ["0", "nie"]] } as Field] : []), { k: "cards", l: "Inhalt", t: "cards" }];
    }
    if (c.entity && dom(c.entity) === "weather") return [{ k: "entity", l: "Wetterdienst", t: "entity", d: (_h, id) => dom(id) === "weather" }, { k: "name", l: "Name", t: "text", ph: "Wetter" }, { k: "size", l: "Größe", t: "select", o: [["row", "Zeile, klappt auf"], ["large", "Immer ausgeklappt"], ["square", "Große Karte"], ["strip", "Nur Vorhersage"]] }, ...(["square", "strip"].includes(c.size) ? [{ k: "span", l: "Zeigt", t: "seg", o: [["days", "Tage"], ["hours", "Stunden"]] } as Field] : [{ k: "view", l: "Ausgeklappt", t: "seg", o: [["detail", "Mit Kurve"], ["calm", "Schlicht"]] } as Field]), ...(board.frees.length ? [{ k: "window", l: "Pop-up öffnet", t: "select", adv: true, o: [["", "eigenes Fenster"], ...board.frees.map((f) => [f.id, f.name ?? f.id])] } as Field] : []), { k: "cards", l: "Weitere Karten im Fenster, zum Beispiel ein Regenradar", t: "cards" }];
    if (c.entity && dom(c.entity) === "calendar") return [{ k: "calendars", l: "Kalender", t: "cals" }, { k: "name", l: "Name", t: "text", ph: "Kalender" }, { k: "size", l: "Größe", t: "seg", o: [["row", "Zeile, klappt auf"], ["large", "Immer ausgeklappt"]] }];
    return c.kind === "section" ? [{ k: "area", l: "Raum", t: "area" }] : [
      ...(c.entity ? [{ k: "entity", l: "Gerät", t: "entity", d: (h2, id) => usable(h2, id) || ["binary_sensor", "person", "weather", "vacuum", "alarm_control_panel"].includes(dom(id)) } as Field] : [{ k: "area", l: "Raum", t: "area" } as Field]),
      { k: "size", l: "Größe", t: "seg", o: [["mini", "Mini"], ["half", "Halb"], ["row", "Zeile"], ["large", "Groß"]] },
      ...(c.entity ? [] : [{ k: "extra", l: "Fehlt etwas in diesem Raum?", t: "extra" } as Field, { k: "hide", l: "Im Raum zeigen", t: "hide" } as Field, { k: "climate", l: "Raumregler", t: "entity", ph: "Automatisch", d: (_h, id) => dom(id) === "climate" } as Field, { k: "lights", l: "Lampen dieses Raums", t: "lamps", adv: true } as Field, { k: "kinds", l: "Art der Leuchten", t: "kinds" } as Field,
        { k: "guard", l: "Bewegungsmelder sperren über", t: "entity", ph: "Automatisch", words: [["none", "keine Sperre"]], d: (_h, id) => ["switch", "input_boolean", "automation"].includes(dom(id)) } as Field, ...(c.guard && c.guard !== "none" && dom(String(c.guard)) !== "automation" ? [{ k: "guard_on", l: "Gesperrt, wenn der Schalter", t: "seg", o: [["on", "an ist"], ["off", "aus ist"]] } as Field] : [])]),
      ...(c.entity && dom(c.entity) === "light" ? [{ k: "kinds", l: "Art der Leuchte", t: "kinds" } as Field] : []),
      { k: "cover", l: "Rollladen in Prozent", t: "select", o: [["global", "wie global"], ["closed", "zu"], ["open", "offen"]] },
      { k: "shade", l: "Bauart", t: "select", adv: true, o: [["", "aus Geräteklasse"], ["shutter", "Rollladen"], ["blind", "Jalousie"]] }, ...(board.frees.length ? [{ k: "window", l: "Pop-up öffnet", t: "select", adv: true, o: [["", "eigenes Fenster"], ...board.frees.map((f) => [f.id, f.name ?? f.id])] } as Field] : []), ...press("tile", true)];
    case "icon": return [{ k: "icon", l: "Symbol", t: "icon", ph: c.entity ? "passend zum Gerät" : "Symbol des Raums" }, { k: "color", l: "Farbe", t: "color", o: COLOR_OPTS }, ...(c.kind === "section" ? [] : press(c.entity ? "symg" : "symr"))];
    case "badge": return s.index === undefined ? [] : [{ k: "entity", l: "Beobachtet", t: "entity", words: [["window", "Offene Fenster des Raums"], ["motion", "Bewegung im Raum"]], d: (_h, id) => ["binary_sensor", "switch", "input_boolean", "lock", "cover", "update", "person"].includes(dom(id)) },
      { k: "state", l: "Erscheint bei", t: "select", o: [["auto", "Meldung"], ["on", "an"], ["off", "aus"], ["unavailable", "nicht erreichbar"]] },
      { k: "icon", l: "Zeichen", t: "icon", ph: "passend zum Gerät" }, { k: "color", l: "Farbe", t: "color", o: COLOR_OPTS }];
    case "name": return [{ k: "name", l: "Name", t: "text", ph: c.entity ? "Name des Geräts" : "Name des Raums" }, ...["Erster Wert", "Zweiter Wert", "Dritter Wert"].map((l, i): Field => ({ k: "v" + i, l, t: "entity", d: (_h, id) => ["sensor", "binary_sensor", "person", "weather", "input_number", "number", "input_select", "select"].includes(dom(id)) }))];
    case "slider": return [{ k: "entity", l: "Steuert", t: "entity", ph: "Automatisch", words: [["none", "kein Regler"], ...(c.entity ? [] : [["light", "Licht des Raums"], ["cover", "Rollläden des Raums"], ["temperature", "Temperatur des Raums"]])], d: (h2, id) => SLIDE.includes(dom(id)) && !critical(h2, id) },
      { k: "mode", l: "Startet mit", t: "select", o: [["auto", "Automatisch"], ["bri", "Helligkeit"], ["white", "Weißton"], ["hue", "Farbe"], ["pos", "Rollladen"], ["tilt", "Winkel"]] }];
    case "items": return s.index === undefined ? [] : [
      ...(v.path !== undefined ? [{ k: "path", l: "Ansicht oder Adresse", t: "view" } as Field] : v.area !== undefined ? [{ k: "area", l: "Raum", t: "area" } as Field] : v.window !== undefined ? [{ k: "window", l: "Fenster", t: "select", o: board.frees.map((f) => [f.id, f.name ?? f.id]) } as Field] : [{ k: "entity", l: "Gerät", t: "entity", d: () => true } as Field]),
      { k: "name", l: "Eigener Name", t: "text" }, { k: "icon", l: "Eigenes Symbol", t: "icon" }, { k: "show", l: "Anzeige", t: "seg", o: [["auto", "Auto"], ["icon", "Symbol"], ...(v.entity ? [["value", "Wert"]] : []), ["both", "Beides"]] }, { k: "color", l: "Farbe", t: "color", o: COLOR_OPTS }, { k: "visible", l: "Sichtbar", t: "select", o: [["always", "Immer"], ["active", "Nur wenn aktiv"]] }];
    case "popup": if (v.card) return [{ k: "card", l: "Inhalt", t: "cards" }]; return s.index === undefined || SECTIONS[v.entity] ? [] : [{ k: "entity", l: "Gerät", t: "entity", d: usable }];
    case "buttons": case "footer": {
      if (s.index === undefined) return [];
      if (v.card) return [{ k: "card", l: "Inhalt", t: "cards" }];
      const word = WORDS.includes(v.entity), lock = !word && !!v.entity && critical(h, v.entity);
      const who: Field[] = word ? [] : [{ k: "entity", l: "Steuert", t: "entity", d: usable }], names: Field[] = [{ k: "name", l: "Eigener Name", t: "text", ph: "Name des Geräts" }, { k: "icon", l: "Eigenes Symbol", t: "icon", ph: "passend zum Gerät" }];
      if (s.part === "footer") return [...who, ...names, ...(word ? [] : [{ k: "confirm", l: "Vorher nachfragen", t: "toggle", lock } as Field, { k: "color", l: "Eigene Farbe", t: "color", o: COLOR_OPTS, adv: true } as Field])];
      return [...who, ...(direct ? [] : press("btn")), ...(direct ? [] : [{ k: "show", l: "Anzeige", t: "seg", o: [["auto", "Auto"], ["icon", "Symbol"], ["value", "Wert"], ["both", "Beides"]] } as Field, { k: "state_color", l: "Farbe folgt Zustand", t: "toggle" } as Field, { k: "confirm", l: "Vorher nachfragen", t: "toggle", lock } as Field, { k: "visible", l: "Sichtbar", t: "select", o: [["always", "Immer"], ["active", "Nur wenn aktiv"]] } as Field]),
        ...names.map((f) => ({ ...f, adv: true })), { k: "color", l: "Eigene Farbe", t: "color", o: COLOR_OPTS, adv: true }];
    }
  }
}
export { isWindow, isMotion };
