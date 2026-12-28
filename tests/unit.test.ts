import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync, readdirSync } from "node:fs";
import { tidy, writePart, move, insert, validate, readPart, list } from "../src/config.ts";
import { contents, short, kelvin, critical, fnsOf, toPct, fromPct, angle, discover, badges, isOn, toggle } from "../src/ha.ts";
import { SECTIONS, effective, palette, target } from "../src/auto.ts"; const settings = { all: { light_tile: "two", light_room: "one", cover: "closed", light_color: true } };
import { live, merged } from "../src/config.ts"; import { locked, lockEnd, raw, write, setLock, outletOn, STEPS } from "../src/ha.ts";
import { EN } from "../src/i18n.ts";

const base = { type: "custom:rondo-card", area: "kitchen", slider: "light.ceiling", buttons: ["temperature", "cover.window", "light"] };
const opt: any = { cover: "closed", angle: "deg", angle0: 90, angle100: 0, lightColor: true };
/** Erfundenes Haus. Jeder Raum ist anders ausgestattet. */
const house = (ents: Record<string, any>) => {
  const h: any = { states: {}, entities: {}, devices: {}, areas: { a: { area_id: "a", name: "Küche" } }, calls: [] as any[], callService: (...x: any[]) => h.calls.push(x) };
  for (const [id, e] of Object.entries(ents)) { h.states[id] = { state: e.s ?? "on", attributes: e.a ?? {} }; h.entities[id] = { entity_id: id, area_id: e.area === null ? null : "a", device_id: e.d, entity_category: e.cat }; }
  return h;
};
test("Kurzform bleibt, Standardwerte werden nicht gespeichert", () => {
  assert.deepEqual(tidy(base), base);
  const s = { part: "buttons", index: 1 } as const, a = writePart(base, s, "confirm", true);
  assert.deepEqual(a.buttons[1], { entity: "cover.window", confirm: true }); assert.deepEqual(writePart(a, s, "confirm", false), base);
});
test("Leere Liste heißt keine, fehlende Liste heißt automatisch", () => { assert.deepEqual(tidy({ area: "a", buttons: [], footer: [], badge: [] }), { area: "a", badge: [], buttons: [], footer: [] }); assert.deepEqual(tidy({ area: "a", name: "", values: [""] }), { area: "a" }); });
test("Unbekannte Angaben anderer Programme bleiben erhalten", () => assert.deepEqual(tidy({ ...base, visibility: [{ x: 1 }], grid_options: { columns: 6 } }).visibility, [{ x: 1 }]));
test("Automatik anfassen macht daraus eine feste Liste", () => assert.deepEqual(writePart({ area: "a" }, { part: "buttons", index: 0 }, "show", "both", ["cover", "light"]).buttons, [{ entity: "cover", show: "both" }, "light"]));
test("Einzelnes Badge ohne Liste wird verstanden", () => assert.deepEqual(readPart({ badge: "motion" }, { part: "badge", index: 0 }).entity, "motion"));
test("Verschieben und Einfügen", () => { assert.deepEqual(move(["a", "b", "c"], 0, 3), ["b", "c", "a"]); assert.deepEqual(move(["a", "b", "c"], 2, 0), ["c", "a", "b"]); assert.deepEqual(insert(["a"], 1, "b"), ["a", "b"]); assert.equal(list(undefined), undefined); });
test("Höchstens vier Knöpfe", () => assert.throws(() => validate({ buttons: [1, 2, 3, 4, 5] })));

test("Leerer Raum macht keine Fehler", () => { const r = discover(house({}), { area: "a" }); assert.deepEqual([r.lights, r.covers, r.climate, r.temp, r.motion], [[], [], undefined, undefined, []]); });
test("Lampe im Haushaltsgerät ist kein Raumlicht", () => {
  const h = house({ "light.ceiling": {}, "light.dishwasher": { d: "x" }, "sensor.x1": { d: "x" }, "sensor.x2": { d: "x" }, "switch.x3": { d: "x" } });
  assert.deepEqual(discover(h, { area: "a" }).lights, ["light.ceiling"]); assert.deepEqual(discover(h, { area: "a", lights: ["light.dishwasher"] }).lights, ["light.dishwasher"]);
});
test("Lichtgruppe zählt nicht doppelt", () => assert.deepEqual(discover(house({ "light.group": { a: { entity_id: ["light.x", "light.y"] } }, "light.x": {}, "light.y": {} }), { area: "a" }).lights, ["light.x", "light.y"]));
test("Garagentor gehört nicht zu den Rollläden", () => assert.deepEqual(discover(house({ "cover.gate": { a: { device_class: "garage" } }, "cover.w": { a: { device_class: "shutter" } } }), { area: "a" }).covers, ["cover.w"]));
test("Mehrere Temperaturfühler: nur ein eindeutiger wird genommen", () => {
  const T = (n: string) => ({ s: "21", a: { device_class: "temperature", friendly_name: n } });
  assert.equal(discover(house({ "sensor.o": T("Backofen"), "sensor.k": T("Küche Temperatur") }), { area: "a" }).temp, "sensor.k"); assert.equal(discover(house({ "sensor.o": T("Backofen"), "sensor.k": T("Kühlschrank") }), { area: "a" }).temp, undefined);
});
test("Uhr, Tablet und Backofen verfälschen den Raum nicht", () => {
  const T = (n: string) => ({ device_class: "temperature", friendly_name: n }), many = (d: string) => Object.fromEntries([1, 2, 3, 4].map((i) => [`sensor.${d}${i}`, { d }]));
  const h = house({ ...many("clock"), ...many("oven"), ...many("tablet"), "sensor.c": { d: "clock", a: T("Uhr Küche Temperatur") }, "sensor.k": { d: "k", a: T("Temperatur Küche") }, "binary_sensor.door": { d: "oven", a: { device_class: "door" } }, "binary_sensor.back": { d: "b", a: { device_class: "door" } }, "binary_sensor.tab": { d: "tablet", a: { device_class: "motion" } }, "binary_sensor.pir": { d: "p", a: { device_class: "motion" } } });
  const r = discover(h, { area: "a" }); assert.deepEqual([r.temp, r.windows, r.motion], ["sensor.k", ["binary_sensor.back"], ["binary_sensor.pir"]]);
});
test("Eingetragener Raumfühler ohne Wert wird übergangen", () => {
  const h = house({ "sensor.k": { s: "21", a: { device_class: "temperature" } }, "sensor.old": { s: "unknown", area: null } }); h.areas.a.temperature_entity_id = "sensor.old";
  assert.equal(discover(h, { area: "a" }).temp, "sensor.k");
});
test("Raumfenster zeigt je Gerät nur die Hauptsache", () => {
  const h = house({ "light.a": {}, "vacuum.v": { d: "v" }, "switch.v1": { d: "v" }, "switch.v2": { d: "v" }, "switch.plug": { d: "p" }, "sensor.plug_w": { d: "p", s: "12", a: { device_class: "power" } }, "sensor.p1": { d: "p" }, "sensor.p2": { d: "p" }, "sensor.p3": { d: "p" }, "media_player.tv": { s: "unavailable" }, "climate.ac": { d: "c" }, "lock.ac_child": { d: "c" }, "scene.film": {}, "switch.melder_sperre": { a: { friendly_name: "Melder Sperre" } }, "switch.ac_kindersicherung_sperre": { a: { friendly_name: "Kindersicherung Sperre" } }, "sensor.meter": { s: "300", a: { device_class: "power" } } });
  const k = contents(h, discover(h, { area: "a" }));
  assert.deepEqual(k.lights, ["light.a"]); assert.deepEqual(k.devices, ["vacuum.v", "switch.plug", "switch.ac_kindersicherung_sperre"]); assert.deepEqual(k.climates, ["climate.ac"]); assert.deepEqual(k.motions, ["switch.melder_sperre"]); assert.deepEqual(k.power, ["sensor.meter"]); assert.deepEqual(k.gone, ["media_player.tv"]); assert.deepEqual(k.scenes, ["scene.film"]);
});
test("Summensensor wird nicht doppelt gezählt, Sirenen erscheinen nicht", () => {
  const P = (s: string, x = {}) => ({ s, a: { device_class: "power", ...x } }), h = house({ "sensor.a": P("2"), "sensor.b": P("13"), "sensor.total": P("15", { entities: ["sensor.a", "sensor.b"] }), "siren.bell": {} }), k = contents(h, discover(h, { area: "a" }));
  assert.equal(k.sum, "sensor.total"); assert.deepEqual(k.power, ["sensor.a", "sensor.b"]); assert.deepEqual(k.devices, []);
});
test("Lokale Quelle geht vor Cloud, Ausgeblendetes verschwindet", () => {
  const h = house({ "lock.local": { d: "l" }, "lock.cloud": { d: "c" }, "lock.other": { d: "o" } }); h.entities["lock.cloud"].platform = "brand_cloud"; h.entities["lock.other"].platform = "brand_cloud";
  h.devices = { l: { identifiers: [], connections: [["mac", "aa:bb:cc:00:11:22"]] }, c: { identifiers: [["brand_cloud", "AABBCC001122"]] }, o: { identifiers: [["brand_cloud", "AABBCC001133"]] } };
  const d = (c: any) => contents(h, discover(h, { area: "a", ...c })).devices;
  assert.deepEqual(d({}), ["lock.local", "lock.other"]); assert.deepEqual(d({ hide: ["lock.other"] }), ["lock.local"]); assert.deepEqual(d({ extra: ["lock.cloud"] }), ["lock.local", "lock.cloud", "lock.other"]);
});
test("Zugeordnete Geräte ohne Raum zählen zum Raum", () => { const h = house({ "climate.ac": { area: null } }); assert.equal(discover(h, { area: "a" }).climate, undefined); assert.equal(discover(h, { area: "a", extra: ["climate.ac"] }).climate, "climate.ac"); });
test("Kurze Namen im Raum", () => { const n = (id: string, x: string) => short(house({ [id]: { a: { friendly_name: x } } }), id, "a"); assert.equal(n("light.a", "Licht Küche Decke"), "Decke"); assert.equal(n("light.a", "Küche Licht"), "Licht"); assert.equal(n("light.a", "Küche"), "Küche"); assert.equal(n("light.a", "Couch"), "Couch"); assert.equal(n("light.a", "Küchenzeile"), "Küchenzeile"); });
test("Leeres Raumfenster bleibt leer, fehlende Angabe heißt automatisch", () => { const h = house({}); assert.deepEqual(effective(h, { area: "a", popup: [] }, settings.all).popup, []); assert.equal(effective(h, { area: "a" }, settings.all).popup.length, Object.keys(SECTIONS).length); });
test("Badges nur bei vorhandenen Meldern, die etwas melden", () => {
  const n = { window: "w", motion: "m" }, h = house({ "binary_sensor.w": { a: { device_class: "window" } }, "binary_sensor.m": { s: "off", a: { device_class: "motion" } } }), c = { area: "a" };
  assert.deepEqual(badges(h, c, discover(h, c), n).map((b) => b.n), ["w"]); assert.deepEqual(badges(h, { ...c, badge: [] }, discover(h, c), n), []); const e = house({}); assert.deepEqual(badges(e, c, discover(e, c), n), []);
});
test("Schloss, Tor und Alarm sind nie über einen Regler erreichbar", () => {
  const h = house({ "lock.x": {}, "cover.g": { a: { device_class: "garage", supported_features: 15 } }, "alarm_control_panel.a": {} });
  for (const id of Object.keys(h.states)) { assert.ok(critical(h, id)); assert.deepEqual(fnsOf(h, [id], opt), []); }
});
test("Rollladen zeigt nie einen Winkel, auch wenn er Lamellenbefehle meldet", () => {
  const f = (k: string) => fnsOf(house({ "cover.x": { a: { device_class: k, supported_features: 255 } } }), ["cover.x"], opt).map((x) => x.id);
  assert.deepEqual(f("shutter"), ["pos"]); assert.deepEqual(f("blind"), ["pos", "tilt"]);
});
test("Nur was die Lampe kann", () => { const f = (m: string[]) => fnsOf(house({ "light.x": { a: { supported_color_modes: m } } }), ["light.x"], opt).map((x) => x.id); assert.deepEqual(f(["onoff"]), []); assert.deepEqual(f(["brightness"]), ["bri"]); assert.deepEqual(f(["color_temp", "hs"]), ["bri", "white", "hue"]); });
test("Prozent zu und Prozent offen", () => { const h = house({ "cover.x": {} }), f: any = { id: "pos", ids: ["cover.x"] }; assert.equal(toPct(h, f, 60, opt), 40); assert.equal(toPct(h, f, 60, { ...opt, cover: "open" }), 60); assert.equal(fromPct(h, f, 40, opt), 60); assert.equal(angle(0, opt), 90); assert.equal(angle(100, opt), 0); });
test("Solltemperatur hält die Schrittweite ein", () => { const h = house({ "climate.x": { a: { min_temp: 16, max_temp: 26, target_temp_step: 0.5 } } }), f: any = { id: "temp", ids: ["climate.x"] }; assert.equal(fromPct(h, f, 53, opt), 21.5); });
test("Schalten je Geräteart", () => { const h = house({ "light.x": { s: "off" }, "scene.s": {}, "sensor.t": {}, "lock.l": { s: "locked" } }); assert.ok(toggle(h, ["light.x"])); assert.ok(toggle(h, ["scene.s"])); assert.equal(toggle(h, ["sensor.t"]), false); assert.ok(toggle(h, ["lock.l"])); assert.deepEqual(h.calls.map((c: any) => c[0] + "." + c[1]), ["light.turn_on", "scene.turn_on", "lock.unlock"]); assert.equal(isOn(h, "lock.l"), false); });

test("Jeder Text ist übersetzt", () => {
  const miss = new Set<string>();
  for (const f of readdirSync("src")) { const s = readFileSync("src/" + f, "utf8"); for (const m of s.matchAll(/\bt\("([^"]+)"\)/g)) if (!(m[1] in EN)) miss.add(m[1]); for (const m of s.matchAll(/(?<![\w.])t\(([^()]*\?[^()]*)\)/g)) for (const q of m[1].split("?").slice(1).join("?").matchAll(/"([^"]+)"/g)) if (!(q[1] in EN) && !/^[a-z_]{1,8}$/.test(q[1])) miss.add(q[1]); for (const m of s.matchAll(/\b(?:l|ph|n): "([^"]+)"/g)) if (!(m[1] in EN)) miss.add(m[1]); }
  for (const [n] of Object.values(SECTIONS)) if (!(n in EN)) miss.add(n);
  assert.deepEqual([...miss], []);
});
test("Text erreicht auf jeder Farbfüllung 4,5:1", () => {
  const hex = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)), L = (c: number[]) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a: number[], b: number[]) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }, mix = (a: number[], b: number[], p: number) => a.map((v, i) => v * p + b[i] * (1 - p));
  const dark = ["#ff8c3c", "#5ba4fc", "#35d0c0", "#5ac8fa", "#62d18c", "#ffc447", "#f0665b", "#b79cff"].map(hex), white = [2200, 2700, 3200, 4000, 5000, 6500].map(kelvin);
  const bad: string[] = [], look = (n: string, card: string, ink: string, f1: number, cols: number[][]) => { for (const c of cols) { const bg = mix(c, hex(card), f1); for (const [k, i] of [["Name", hex(ink)], ["Zeile", mix(hex(ink), bg, 0.9)]] as const) { const r = ratio(i, bg); if (r < 4.5) bad.push(`${n} ${k} ${c} ${r.toFixed(2)}`); } } };
  look("Standard", "#1d1e22", "#f2f3f5", 0.36, [...dark, ...white]); look("OLED", "#0c0d0f", "#f6f7f9", 0.4, [...["#ff7a1f", "#3f97ff", "#1fe0c8", "#3fc8ff", "#ffc01f"].map(hex), ...white]); look("Hell", "#ffffff", "#12151b", 0.55, [...["#f47a1c", "#4a9bff", "#14b8a6", "#2bb3ea", "#ffb400"].map(hex), ...white]);
  assert.deepEqual(bad, []);
});

test("Sperre erkennt Schalter, Automation und umgekehrten Helfer", () => {
  const h = house({ "switch.m_sperre": { s: "on" }, "automation.licht": { s: "off" }, "input_boolean.aktiv": { s: "off" } });
  assert.equal(locked(h, "switch.m_sperre"), true); assert.equal(locked(h, "automation.licht"), true); assert.equal(locked(h, "input_boolean.aktiv"), false); assert.equal(locked(h, "input_boolean.aktiv", true), true);
  assert.deepEqual(discover(h, { area: "a", guard: "none" }).guards, []); assert.deepEqual(discover(h, { area: "a", guard: "automation.licht" }).guards, ["automation.licht"]);
});
test("Sperrdauer: Regler, Ende und Dauerhaft", () => {
  const h = house({ "switch.m_sperre": { s: "on" } }), f: any = { id: "lock", ids: ["switch.m_sperre"] }; live.server = true;
  assert.equal(lockEnd(h, f.ids), undefined); assert.equal(raw(h, f), STEPS.length - 1);
  live.locks = { "switch.m_sperre": { until: new Date(Date.now() + 119 * 60000).toISOString() } }; assert.equal(STEPS[raw(h, f)], 120);
  write(h, f, 4); assert.deepEqual(h.calls.pop(), ["rondo", "lock", { entity_id: f.ids, duration: 7200 }]); write(h, f, 0); assert.equal(h.calls.pop()[1], "unlock"); write(h, f, STEPS.length - 1); assert.deepEqual(h.calls.pop()[2], { entity_id: f.ids });
  live.server = false; live.locks = {}; setLock(h, ["automation.x"], false, {}); assert.equal(h.calls.pop()[1], "turn_off"); setLock(h, ["switch.x"], false, {}); assert.equal(h.calls.pop()[1], "turn_on"); setLock(h, ["switch.x"], true, {}); assert.equal(h.calls.pop()[1], "turn_off");
});
test("Steckdose fragt nur, wenn sie an ist, ein Lichtschalter nie", () => { const h = house({ "switch.steckdose_theke": { s: "on" }, "switch.pumpe": { s: "on" }, "switch.outlet_b": { s: "off" }, "switch.m_sperre": { s: "on", a: { device_class: "outlet" } } }); assert.equal(outletOn(h, ["switch.steckdose_theke"]), true); assert.equal(outletOn(h, ["switch.pumpe"]), false); assert.equal(outletOn(h, ["switch.outlet_b"]), false); assert.equal(outletOn(h, ["switch.m_sperre"]), false); });
test("Thermometer nur mit Regler, nicht bei bloßem Fühler", () => { const s = settings.all, a = house({ "sensor.t": { s: "21", a: { device_class: "temperature" } } }), b = house({ "climate.x": { s: "heat", a: { supported_features: 1 } } }); assert.deepEqual(effective(a, { area: "a" }, s).buttons, []); assert.deepEqual(effective(b, { area: "a" }, s).buttons, ["temperature"]); });
test("Gemeinsamer Raum, Abweichung der Kachel gewinnt", () => { live.rooms = { a: { icon: "mdi:stove", buttons: ["light"], size: "mini" } }; assert.deepEqual(merged({ area: "a", icon: "mdi:x" }), { icon: "mdi:x", buttons: ["light"], area: "a" }); assert.deepEqual(merged({ area: "b" }), { area: "b" }); live.rooms = {}; });

import * as P from "../src/plan.ts";
const sun = { rise: 501, set: 989 }, day = [{ t: 360, v: 22.5 }, { t: 510, v: 20 }, { t: 990, v: 22 }, { t: 1350, v: 17 }], plan = (points: any[], days = [0, 1, 2, 3, 4, 5, 6]): any => ({ id: "heat:a", kind: "heat", area: "a", entities: ["climate.x"], enabled: true, programs: [{ days, points }] });
test("Tagesplan: vor dem ersten Punkt gilt der letzte vom Vortag", () => {
  const l = P.segs(plan(day), 0, sun); assert.deepEqual(l.map((x) => [x.a, x.e, x.v]), [[0, 360, 17], [360, 510, 22.5], [510, 990, 20], [990, 1350, 22], [1350, 1440, 17]]); assert.equal(l[0].i, -1);
  assert.equal(P.valueAt(plan(day), 0, 700, sun), 20); assert.deepEqual(P.segs(plan([{ t: 0, v: 20 }]), 3, sun).map((x) => [x.a, x.e]), [[0, 1440]]);
  const week = { ...plan(day, [0, 1, 2, 3, 4]), programs: [{ days: [0, 1, 2, 3, 4], points: day }] }; assert.deepEqual(P.segs(week, 6, sun).map((x) => [x.a, x.e, x.v]), [[0, 1440, 17]]);
});
test("Sonnenzeiten wandern mit und lassen sich verschieben", () => { const p = { sun: "set" as const, o: 30, v: 0 }; assert.equal(P.minute(p, sun), 1019); assert.deepEqual(P.moveTo(p, 1034, sun), { sun: "set", o: 45, v: 0 }); assert.equal(P.minute(P.moveTo({ t: 60, v: 1 }, 2000, sun), sun), 1439); });
test("Tage teilen sich ein Programm, wenn sie gleich sind", () => {
  const a = P.setDays(plan(day), [5, 6], [{ t: 480, v: 22 }]); assert.deepEqual(a.programs.map((x) => x.days), [[0, 1, 2, 3, 4], [5, 6]]); assert.equal(P.setDays(a, [5, 6], day).programs.length, 1);
  assert.equal(P.span([0, 1, 2, 3, 4]), "Mo bis Fr"); assert.equal(P.span([5, 6]), "Sa, So"); assert.equal(P.span([6, 0, 1, 2, 3, 4, 5]), "Jeden Tag");
});
test("Gemeinsam verschieben hält Grenzen ein", () => { assert.deepEqual(P.shift(day, 15, 0.5, "heat", sun)[0], { t: 375, v: 23 }); assert.equal(P.shift([{ t: 0, v: 99 }], 0, 5, "cover", sun)[0].v, 100); assert.equal(P.shift([{ t: 10, v: "off" }], 0, 5, "heat", sun)[0].v, "off"); });
test("Raumthermostat ersetzt seine Geräte im Raum", () => {
  const h = house({ "climate.room": { s: "heat", a: { members: ["climate.a", "climate.b"], supported_features: 1 } }, "climate.a": { s: "heat", a: { supported_features: 1 } }, "climate.b": { s: "off", a: { supported_features: 1 } } }); live.thermostats = { a: { entity_id: "climate.room", heat: ["climate.a"], assist: ["climate.b"], cool: [] } };
  const r = discover(h, { area: "a" }); assert.equal(r.climate, "climate.room"); assert.ok(!r.all.includes("climate.a")); assert.deepEqual(P.roomTarget(h, "heat", { area: "a" })!.entities, ["climate.room"]); assert.deepEqual(P.targets(h, "heat").map((x) => x.id), ["heat:a"]); live.thermostats = {};
});
test("Ohne Integration gibt es keine Zeitpläne, für Schloss und Tor nie", () => {
  const h = house({ "cover.tor": { a: { device_class: "garage", supported_features: 15 } }, "cover.r": { a: { supported_features: 15 } } }), s = settings.all; h.user = { is_admin: true };
  assert.ok(!effective(h, { area: "a" }, s).footer.includes("plan")); live.server = true; assert.ok(effective(h, { area: "a" }, s).footer.includes("plan")); assert.ok(!effective(h, { entity: "cover.tor" }, s).footer.includes("plan")); assert.deepEqual(P.targets(h, "cover").flatMap((x) => x.entities), ["cover.r"]); live.server = false;
});
test("Schrift auf Farbflächen bleibt lesbar", () => { const h = house({}), L = (c: number[]) => { const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }; for (const [k, l] of [["heat", [15, 17, 18, 19, 20, 21, 22, 24, "off"]], ["cover", [0, 25, 50, 75, 100]], ["light", [0, 5, 40, 100]]] as any) for (const v of l) { const c = P.rgb(h, k, v), ink = P.inkOn(c) === "#fff" ? 1 : 0, a = L(c); assert.ok((Math.max(a, ink) + 0.05) / (Math.min(a, ink) + 0.05) >= 4.4, `${k} ${v}`); } });
test("Strompreis: aktueller Sensor zuerst, Grenze in Cent, Rest der Bedingungen bleibt", () => {
  const S = (s: string, u: string, sc?: string) => ({ s, a: { unit_of_measurement: u, state_class: sc } }), h = house({ "sensor.highest_price": S("40", "ct/kWh", "measurement"), "sensor.price": S("0.35", "EUR/kWh", "measurement"), "sensor.co2": S("351", "gCO2eq/kWh"), "sensor.next_price": S("36", "ct/kWh") });
  assert.equal(P.prices(h)[0], "sensor.price"); assert.ok(!P.prices(h).includes("sensor.co2")); assert.deepEqual(P.coin(h, "sensor.price"), { f: 100, u: "ct" }); assert.equal(P.priceStart(h, "sensor.price"), 0.5);
  const other = { entity: "sensor.out", below: 20 }, p = P.withPrice(h, { ...plan(day), conditions: [other] }, { entity: "sensor.price", below: 0.6 }); assert.equal(P.priceOf(h, p)!.below, 0.6); assert.equal(p.conditions!.length, 2); assert.ok(P.met(h, p)); h.states["sensor.price"].state = "0.6"; assert.ok(!P.met(h, p)); assert.ok(P.tooDear(h, p)); h.states["sensor.price"].state = "unavailable"; assert.ok(P.met(h, p));
  assert.deepEqual(P.withPrice(h, p).conditions, [other]); assert.equal(P.withPrice(h, P.withPrice(h, plan(day), { entity: "sensor.price", below: 1 })).conditions, undefined);
});
test("Abgewählte Geräte fehlen in Gewerken und bei „Alle Räume“", () => {
  const h = house({ "cover.a": { a: { supported_features: 15 } }, "cover.far": { area: null, a: { supported_features: 15 } } } as any); const all = () => P.targets(h, "cover").flatMap((x) => x.entities);
  assert.ok(all().includes("cover.a")); assert.ok(!P.targets(h, "cover", ["cover.a"]).flatMap((x) => x.entities).includes("cover.a")); live.hide = ["cover.a"]; assert.ok(!all().includes("cover.a")); live.hide = [];
});
import { settings as real } from "../src/settings.ts";
import { LAMPS, lampAuto, lampIcon } from "../src/lamp.ts";
test("Art der Leuchte steht im Namen", () => {
  const k = (n: string, a: any = {}) => lampAuto(house({ "light.x": { a: { friendly_name: n, ...a } } }), "light.x");
  for (const [n, w] of [["Licht Küche Decke  ", "ceiling"], ["Deckenspots Flur", "spot"], ["Wohnzimmer Wand", "wall"], ["Indirekte Beleuchtung", "indirect"], ["Voute Bad", "cove"], ["LED Stripe TV", "strip"], ["Deckenfluter", "floor"], ["Esstisch", "pendant"], ["Nachttischlampe", "table"], ["Bedroom Ceiling", "ceiling"], ["Deckenventilator", "fan"], ["Couch", "bulb"], ["Alle Lichter", "group"], ["Haustür", "outdoor"], ["Schreibtischlampe", "table"]]) assert.equal(k(n), w, n);
  assert.equal(k("Wohnzimmer", { entity_id: ["light.a", "light.b"] }), "group");
});
test("Symbol: eigene Wahl vor Home Assistant vor Name, mehrere Lampen zusammen", () => {
  const h = house({ "light.d": { a: { friendly_name: "Decke" } }, "light.i": { a: { friendly_name: "Decke", icon: "mdi:track-light" } }, "light.g": { a: { friendly_name: "Decke", icon: "mdi:lightbulb" } } });
  assert.equal(lampIcon(h, ["light.d"]), "mdi:ceiling-light"); assert.equal(lampIcon(h, ["light.d"], false), "mdi:ceiling-light-outline"); assert.equal(lampIcon(h, ["light.i"]), "mdi:track-light"); assert.equal(lampIcon(h, ["light.g"]), "mdi:ceiling-light"); assert.equal(lampIcon(h, ["light.d", "light.i"]), LAMPS.group[1]);
  real.data.system = { lamps: { "light.i": "spot" } }; assert.equal(lampIcon(h, ["light.i"]), "mdi:light-recessed"); real.data.system = {};
});
test("Räume mit Sperre haben sie von selbst als Knopf", () => {
  const L = { "light.d": { a: { supported_color_modes: ["brightness"] } } }, b = (x: any) => effective(house({ ...L, ...x }), { area: "a" }, settings.all).buttons;
  assert.deepEqual(b({}), ["light"]); assert.deepEqual(b({ "switch.licht_sperre": { s: "off", a: { friendly_name: "Licht Sperre" } } }), ["motion", "light"]); assert.deepEqual(b({ "switch.licht_sperre": { s: "unavailable", a: { friendly_name: "Licht Sperre" } } }), ["light"]);
});
import { facts, rainText, windDir } from "../src/wx.ts";
test("Wetter: Regen in Worten und nur gelieferte Messwerte", () => {
  const n = new Date(); n.setMinutes(0, 0, 0); const F = (p: number[]) => p.map((x, i) => ({ datetime: new Date(+n + i * 36e5).toISOString(), precipitation: x, condition: x ? "rainy" : "cloudy" })), at = (i: number) => new Date(+n + i * 36e5).getHours();
  assert.equal(rainText(F([0, 0, 0.4, 1])), `Regen ab ${at(2)} Uhr`); assert.equal(rainText(F([0.4, 1, 0])), `Regen bis ${at(2)} Uhr`); assert.equal(rainText(F([0, 0])), "24 Stunden trocken"); assert.equal(rainText([]), "");
  assert.equal(windDir(233), "Südwest"); assert.deepEqual(facts(house({ "weather.x": { s: "cloudy", a: { humidity: 92, wind_speed: 11.5, wind_speed_unit: "km/h" } } }), "weather.x").map((x) => x[0]), ["Feuchte", "Wind"]);
});
test("Mediaplayer zeigt nur, was er kann", () => {
  const e = (s: string, a: any) => { const x = effective(house({ "media_player.x": { s, a } }), { entity: "media_player.x" }, settings.all); return [x.buttons, x.footer]; };
  assert.deepEqual(e("playing", { supported_features: 1 + 4 + 16 + 32 + 256, media_title: "A" }), [["prev", "play", "next"], ["now", "volume", "power"]]); assert.deepEqual(e("off", { supported_features: 1 + 128 + 4 }), [["power"], []]);
  assert.deepEqual(e("on", { supported_features: 16384 + 1024 + 256 + 2048, source_list: ["a", "b"] }), [["play", "power"], ["volume", "source"]]); assert.deepEqual(e("unavailable", { supported_features: 0 }), [["power"], []]);
});
test("Ohne Raumregler gibt es keinen Temperaturknopf", () => { const h = house({ "sensor.t": { s: "21", a: { device_class: "temperature" } }, "light.d": { a: {} } }), c = { area: "a" }; assert.ok(!palette(h, c, effective(h, c, settings.all)).word.includes("temperature")); });
test("Die Sperre als einzelner Knopf ist dieselbe wie im Raum", () => { const h = house({ "light.d": { a: {} }, "switch.licht_sperre": { s: "on", a: { friendly_name: "Licht Sperre" } } }), c = { area: "a" }, x = effective(h, c, settings.all); assert.equal(target(h, c, x.r, x.o, "switch.licht_sperre").word, "motion"); });
import { changed, ofDev, ofDom } from "../src/ha.ts";
test("Vergleich zweier Stände nennt nur Geändertes, auch neue und entfernte Geräte", () => {
  const a = house({ "light.a": { s: "on", d: "x" }, "light.b": { s: "on" }, "sensor.c": { s: "1", d: "x" } }), b = { ...a, states: { ...a.states, "light.a": { state: "off", attributes: {} }, "lock.d": { state: "locked", attributes: {} } } } as any; delete b.states["light.b"];
  assert.deepEqual(changed(a, b).sort(), ["light.a", "light.b", "lock.d"]); assert.deepEqual(changed(a, a), []);
  assert.deepEqual(ofDom(b, "light"), ["light.a"]); assert.deepEqual(ofDev(a, "x").map((e: any) => e.entity_id), ["light.a", "sensor.c"]); assert.deepEqual(ofDev(a, undefined), []);
});
test("Zugeordneter Fühler ohne Wert: der schlichteste Fühler des Raums springt ein", () => {
  const h = house({ "sensor.tot": { s: "unknown", area: null, a: { device_class: "humidity" } }, "sensor.befeuchter": { s: "60", a: { device_class: "humidity", friendly_name: "Luftfeuchtigkeit Küche Luftbefeuchter" } }, "sensor.uhr": { s: "34", a: { device_class: "humidity", friendly_name: "Uhr" } }, "sensor.wand": { s: "51", a: { device_class: "humidity", friendly_name: "Luftfeuchte Küche" } } });
  h.areas.a.humidity_entity_id = "sensor.tot"; assert.equal(discover(h, { area: "a" }).hum, "sensor.wand");
});
import { curve, scale, valueAt } from "../src/chart.ts"; import { axis, points, thin } from "../src/history.ts";
test("Diagramm: runde Achsen, Ablesen zwischen Punkten, Verdichten", () => {
  assert.deepEqual(scale(18.4, 23.6), [18, 24, 2]); const z = scale(5, 5); assert.ok(z[0] < 5 && z[1] > 5); assert.equal(valueAt([[0, 10], [1, 20]], 0.25), 12.5); assert.equal(valueAt([[0, 10], [1, 20]], 0.25, true), 10); assert.equal(valueAt([], 0.5), undefined); assert.ok(!/NaN/.test(curve([[0, 1], [0, 2], [3, 1]])));
  const p = points("climate.a", [{ s: "heat", a: { current_temperature: 20 }, lu: 100 }, { s: "unavailable", a: {}, lu: 150 }, { s: "heat", a: { current_temperature: 21 }, lu: 200 }], 120e3, 300e3); assert.deepEqual(p, [[120e3, 20], [200e3, 21], [300e3, 21]]);
  assert.ok(thin(Array.from({ length: 900 }, (_, i) => [i, i] as [number, number]), 100).length <= 100); const A = axis(24, "de", +new Date(2026, 0, 2, 15)); assert.deepEqual(A.xs.map((x) => x[1]), ["18", "0", "6", "12"]);
});
import * as K from "../src/cal.ts";
test("Kalender: Kalenderwochen, Tage und nächster Termin", () => {
  for (const [y, m, d, w] of [[2026, 12, 26, 52], [2026, 12, 28, 53], [2027, 1, 3, 53], [2027, 1, 4, 1], [2024, 12, 30, 1], [2021, 1, 1, 53]]) assert.equal(K.week(new Date(y, m - 1, d)), w, `${y}-${m}-${d}`);
  assert.equal(K.dkey(K.weekStart(new Date(2026, 11, 26), 1)), "2026-12-21"); assert.equal(K.dkey(K.weekStart(new Date(2026, 11, 27), 0)), "2026-12-27");
  const l = K.read([{ summary: "Ganz", start: { date: "2026-12-26" }, end: { date: "2026-12-27" } }, { summary: "Abend", start: { dateTime: new Date(2026, 11, 26, 19, 30).toISOString() }, end: { dateTime: new Date(2026, 11, 27, 0, 0).toISOString() }, description: "Zeile 1<br>Zeile <b>2</b>" }, { summary: "Früh", start: { dateTime: new Date(2026, 11, 28, 8).toISOString() }, end: { dateTime: new Date(2026, 11, 28, 9).toISOString() } }], "calendar.a"), D = (n: number) => new Date(2026, 11, n);
  assert.deepEqual(l.map((x) => x.all), [true, false, false]); assert.equal(l[1].desc, "Zeile 1\nZeile 2"); assert.deepEqual([26, 27, 28].map((d) => l.filter((x) => K.onDay(x, D(d))).map((x) => x.sum)), [["Ganz", "Abend"], [], ["Früh"]]);
  const n = K.nextOf(l, new Date(2026, 11, 26, 17)); assert.equal(n.today?.sum, "Abend"); assert.equal(n.left, 2); assert.equal(n.later?.sum, "Früh"); assert.equal(K.nextOf(l, new Date(2026, 11, 27, 9)).today, undefined);
});
test("Neuer Termin: Tag und Uhrzeit aus dem Titel", () => {
  const now = new Date(2026, 11, 26, 17), q = (s: string) => { const x = K.quick(s, now); return [x.sum, x.day && K.dkey(x.day), x.time]; };
  assert.deepEqual(q("Morgen 18 Uhr Kino mit Kim"), ["Kino mit Kim", "2026-12-27", "18:00"]); assert.deepEqual(q("Zahnarzt Mittwoch um 10:15"), ["Zahnarzt", "2026-12-30", "10:15"]); assert.deepEqual(q("Feier am 2.1. 20 Uhr"), ["Feier", "2027-01-02", "20:00"]);
  assert.deepEqual(q("Guten Morgen Yoga"), ["Guten Morgen Yoga", undefined, undefined]); assert.deepEqual(q("Raum 12 streichen"), ["Raum 12 streichen", undefined, undefined]); assert.deepEqual(q("Tomorrow 9:30 dentist"), ["dentist", "2026-12-27", "09:30"]);
});
import { settings as SET } from "../src/settings.ts"; import { HA_DESIGN as HD } from "../src/design.js";
test("Designs: die gemeinsame Wahl gilt, die Vorgabe für alle nur ohne eigene Wahl", () => {
  const dash = ((globalThis as any).location?.pathname ?? "").split("/")[1] || "lovelace", got = (s: string) => { HD.set(dash, { style: s, alpha: 0.4, blur: 20 }); return SET.look.style; };
  assert.deepEqual(["none", "dark", "light", "oled", "mirror", "frosted", "frosted_light", "liquid", "glow", "quatsch"].map(got), ["theme", "standard", "light", "oled", "mirror", "glass", "glass", "liquid", "glow", "theme"]);
  SET.data.system = { style: "mirror" }; SET.ping(); assert.equal(got("light"), "light"); HD.set(dash, null); assert.equal(SET.look.style, "mirror"); SET.data.system = {}; SET.ping(); assert.equal(SET.look.style, "theme");
  for (const s of HD.LIST.slice(1)) { const v = HD.vars({ style: s }); assert.ok(v["--primary-text-color"] && v["--bubble-main-background-color"], s); } assert.deepEqual(HD.vars({ style: "none" }), {});
});
import { hourly, parse, toCent } from "../src/prices.ts"; import { peaks, range } from "../src/power.ts";
test("Preise verschiedener Anbieter ergeben dieselbe Reihe", () => {
  const d = (h: number) => new Date(2026, 0, 5, h).toISOString(), a = parse([{ start_time: d(1), price: 0.3 }, { start_time: d(0), price: 0.2 }]), b = parse([{ startsAt: d(0), total: 0.2 }, { startsAt: d(1), total: 0.3 }]);
  assert.deepEqual(a, b); assert.deepEqual(toCent(a).map((x) => Math.round(x[1])), [20, 30]); assert.deepEqual(toCent([[0, 28]]), [[0, 28]]); assert.deepEqual(parse([null, "x", { price: 1 }]), []);
});
test("Viertelstunden werden zu Stundenmitteln, Lücken bleiben Lücken", () => { const q = 9e5, H = 36e5; assert.deepEqual(hourly([[0, 10], [q, 20], [2 * q, 30], [3 * q, 40]], 0, 2), [25, undefined]); assert.deepEqual(hourly([[0, 10], [H, 20]], 0, 3), [10, 20, undefined]); });
test("Zeitraum des Strombilds: Tage haben auch bei Zeitumstellung alle Stunden", () => { const now = +new Date(2026, 5, 10, 15, 30); assert.equal(range("today", now, now)[1], 24); assert.equal(range("tomorrow", now, now)[0], +new Date(2026, 5, 11)); assert.equal(range("now", now, now)[1], 24); assert.deepEqual(range("now", now, now + 30 * 36e5), [+new Date(2026, 5, 10), 48]); });
test("Preisbild: höchster und tiefster Preis je Tag", () => { const H = 36e5, f = +new Date(2026, 5, 10), v = Array.from({ length: 48 }, (_, i) => (i === 5 ? 1 : i === 18 ? 40 : i === 30 ? 2 : i === 40 ? 50 : 20)); assert.deepEqual(peaks(v, f, H), [[18, 5], [40, 30]]); assert.deepEqual(peaks(v.map((x, i) => (i > 23 ? undefined : x)), f, H), [[18, 5]]); });
test("Raumvorlage bestimmt Auswahl und Reihenfolge der Knöpfe in jedem Raum", () => {
  const h = house({ "light.a": { a: { supported_color_modes: ["onoff"] } }, "cover.a": { s: "open", a: { current_position: 100, supported_features: 15 } } }), S = (x: any) => ({ ...settings.all, ...x });
  assert.deepEqual(effective(h, { area: "a" }, S({})).buttons, ["cover", "light"]); assert.deepEqual(effective(h, { area: "a" }, S({ room_buttons: ["light", "cover"] })).buttons, ["light", "cover"]); assert.deepEqual(effective(h, { area: "a" }, S({ room_buttons: ["light"] })).buttons, ["light"]);
});
import { split } from "../src/power.ts";
test("Balken: Herkunft und Verwendung gehen auf", () => { assert.deepEqual(split(1000, 700, 500, -200), { home: 1000, sum: 1200 }); assert.deepEqual(split(undefined, -300, 1500, -200), { home: 1000, sum: 1500 }); assert.deepEqual(split(0, 0, 0, 0), { home: 0, sum: 0 }); });
import { classify, fromLogbook, infer, initials, join } from "../src/cause.ts"; import { spans, union } from "../src/trends.ts";
const people = () => { const h: any = house({ "light.a": {}, "binary_sensor.move": { a: { device_class: "motion" } }, "binary_sensor.door": { a: { device_class: "door" } } }); h.states["person.x"] = { state: "home", attributes: { friendly_name: "Anna Beispiel", user_id: "u1" } }; return h; };
test("Kürzel aus dem Namen", () => { assert.equal(initials("Anna Beispiel"), "AB"); assert.equal(initials("Max"), "MA"); assert.equal(initials(" "), "?"); });
test("Auslöser werden richtig erkannt", () => {
  const h = people(), k = (x: any) => classify(h, x).k; assert.deepEqual(classify(h, { user: "u1" }), { k: "user", n: "Anna Beispiel", i: "AB" }); assert.equal(classify(h, { user: "fremd" }).i, undefined);
  assert.equal(k({ domain: "automation", source: "state of binary_sensor.move" }), "motion"); assert.equal(k({ domain: "automation", source: "state of binary_sensor.door" }), "window"); assert.equal(k({ domain: "automation", source: "time" }), "time"); assert.equal(k({ domain: "automation", source: "sunset" }), "sun"); assert.equal(k({ domain: "automation", source: "webhook" }), "auto"); assert.equal(k({ domain: "scheduler", entity: "switch.schedule_1" }), "plan"); assert.equal(k({}), "device");
});
test("Kurze Aussetzer sind keine Schaltung", () => { const e = (when: number, state: string, x = {}) => ({ entity_id: "light.a", when, state, ...x }); assert.deepEqual(fromLogbook(people(), [e(1, "on"), e(2, "unavailable"), e(3, "on"), e(9, "off", { context_user_id: "u1", context_event_type: "call_service", context_domain: "light" })]).map((c) => [c.t, c.s, c.i]), [[9000, "off", "AB"]]); });
test("Befehl und Rückmeldung zählen einmal, der Mensch gewinnt", () => { const c = (t: number, k: any, id = "light.a", s = "on") => ({ t, id, s, k, n: k }) as any; assert.deepEqual(join([c(0, "device"), c(1000, "user"), c(2000, "device", "light.b")]).map((x) => x.k), ["user"]); assert.equal(join([c(0, "user"), c(3000, "user", "light.a", "off")]).length, 2); });
test("Melder kurz vor dem Licht gilt als vermuteter Auslöser", () => { const c = (s: string, t = 1e5) => [{ t, id: "light.a", s, k: "device", n: "" } as any], m: [number, number][] = [[98000, 150000]]; assert.equal(infer(c("on"), m)[0].k, "motion"); assert.equal(infer(c("on"), m)[0].guess, true); assert.equal(infer(c("on", 13e4), m)[0].k, "device"); assert.equal(infer(c("off"), m)[0].k, "device"); assert.equal(infer(c("off", 27e4), m)[0].k, "motion"); assert.equal(infer(c("off", 9e5), m)[0].k, "device"); });
test("Bei gesperrtem Licht war es nie der Melder", () => { const c = [{ t: 1e5, id: "light.a", s: "on", k: "device", n: "" } as any], m: [number, number][] = [[98000, 150000]]; assert.equal(infer(c, m)[0].k, "motion"); assert.equal(infer(c, m, [[0, 3e5]])[0].k, "device"); });
test("Was der KNX-Bus weiß, wird nicht mehr geraten", () => {
  const h = people(), k = (domain: string, at = "1.1.8") => classify(h, { domain, at }); assert.deepEqual([k("detector").k, k("button").k, k("button").n], ["motion", "button", "Taster, KNX 1.1.8"]);
  const c = [{ t: 1e5, id: "light.a", s: "on", ...k("itself", "") } as any]; assert.equal(infer(c, [[98000, 150000]])[0].k, "device");
  const l = (id: string, t: number, at: string) => ({ t, id, s: "off", ...k("button", at) }) as any; assert.equal(join([l("light.a", 0, "1.1.8"), l("light.b", 6000, "1.1.8")]).length, 1); assert.equal(join([l("light.a", 0, "1.1.8"), l("light.b", 6000, "1.1.9")]).length, 2);
});
test("Kurzes Flackern des Melders fällt weg", () => { const c = (t: number, s: string) => ({ t, id: "light.a", s, k: "device", n: "" }) as any; assert.deepEqual(join([c(0, "on"), c(5e5, "off"), c(5e5 + 300, "on"), c(9e5, "off")]).map((x) => x.t), [0, 9e5]); });
test("Zeiten für Spuren", () => { const r = (t: number, s: string) => ({ t, s, a: {} }); assert.deepEqual(spans([r(0, "off"), r(5, "on"), r(9, "off"), r(12, "on")], (x) => x.s === "on", 20), [[5, 9], [12, 20]]); assert.deepEqual(union([[[0, 5], [8, 9]], [[4, 6]]]), [[0, 6], [8, 9]]); });

import { goalColor } from "../src/auto.ts";
test("Klima: rot beim Heizen, blau beim Kühlen, grün am Ziel", () => { const h: any = house({}), c = (state: string, ist: number, soll: number, a = {}) => { h.states["climate.a"] = { state, attributes: { current_temperature: ist, temperature: soll, ...a } }; return goalColor(h, "climate.a"); }; assert.deepEqual([c("heat", 20, 22), c("cool", 25, 22), c("heat", 22.5, 22), c("cool", 21, 22), c("heat_cool", 25, 22, { hvac_action: "cooling" })], ["var(--re)", "var(--bl)", "var(--gr)", "var(--gr)", "var(--bl)"]); });

// ---------- Mediaplayer ----------
import { families, player as unit, playing, single } from "../src/twins.ts";
const media = () => {
  const P = (platform: string, device_id: string, state: string, attributes: any = {}, area_id = "a") => ({ platform, device_id, state, attributes, area_id }), D = (id: string, ids: string[], x: any = {}) => ({ id, identifiers: ids.map((v) => ["x", v]), connections: (x.mac ? [["mac", x.mac]] : []), model: x.model });
  const L: Record<string, ReturnType<typeof P>> = {
    "media_player.tv": P("webostv", "d1", "on", { friendly_name: "[LG] TV OLED55X9", device_class: "tv", supported_features: 4 + 256 + 2048, volume_level: 0.2, source: "TV", source_list: ["TV", "HDMI"] }), "media_player.tv_cast": P("cast", "d2", "off", { friendly_name: "TV OLED55X9", supported_features: 128 + 256 }), "media_player.tv_mass": P("music_assistant", "d3", "idle", { friendly_name: "TV OLED55X9", mass_player_type: "player", supported_features: 16384 + 4, volume_level: 0.3 }),
    "media_player.box": P("androidtv_remote", "e1", "on", { friendly_name: "Box", device_class: "tv", supported_features: 128 + 256 }), "media_player.box_cast": P("cast", "e2", "playing", { friendly_name: "Box Wohnen", media_title: "Film", media_content_type: "movie", media_duration: 6000, media_position: 600, supported_features: 1 + 2 }), "media_player.box_mass": P("music_assistant", "e3", "idle", { friendly_name: "Box", supported_features: 16384 }), "media_player.box_view": P("music_assistant", "e4", "idle", { friendly_name: "Box" }),
    "media_player.other": P("cast", "f1", "unavailable", { friendly_name: "Box" }, "b"),
    "media_player.dot": P("music_assistant", "g1", "playing", { friendly_name: "Dot a1b2c3", media_title: "Lied", group_members: ["media_player.dot", "media_player.radio"], supported_features: 1 }), "media_player.dot_app": P("esphome", "g2", "playing", { friendly_name: "Dot" }), "media_player.radio": P("music_assistant", "h1", "playing", { friendly_name: "Radio", media_title: "Lied", group_members: ["media_player.dot", "media_player.radio"] }, "b"),
  };
  const uuid = "aaaa111122223333444455556666bbbb", now = new Date().toISOString();
  const h: any = { states: {}, entities: {}, areas: { a: { name: "Wohnen" }, b: { name: "Büro" } }, devices: Object.fromEntries([D("d1", ["serial-1"], { model: "OLED55X9" }), D("d2", ["1234abcd1234abcd1234abcd1234abcd"], { model: "OLED55X9" }), D("d3", ["up1234abcd1234abcd1234abcd1234abcd"]), D("e1", ["aa"], { mac: "02:00:00:11:22:33" }), D("e2", [uuid]), D("e3", ["up020000112234"]), D("e4", ["dashboard:chromecast_" + uuid.slice(0, 24)], { model: "Dashboard display" }), D("f1", ["0011223344556677889900aabbccddee"]), D("g1", ["speaker-0001"]), D("g2", ["bb"], { mac: "10:20:30:a1:b2:c3" }), D("h1", ["speaker-0002"])].map((d) => [d.id, d])) };
  for (const [id, e] of Object.entries(L)) { h.states[id] = { state: e.state, attributes: e.attributes, last_changed: now }; h.entities[id] = { entity_id: id, platform: e.platform, device_id: e.device_id, area_id: e.area_id }; }
  h.states["media_player.box_view"].attributes.friendly_name = "Box Wohnen"; return h;
};
test("Ein Gerät mit vielen Einträgen wird eines, zwei gleiche Geräte bleiben zwei", () => {
  const F = families(media()), f = (id: string) => F.find((l) => l.includes(id))!.map((x) => x.slice(13)).sort();
  assert.deepEqual(f("media_player.tv"), ["tv", "tv_cast", "tv_mass"]); assert.deepEqual(f("media_player.box"), ["box", "box_mass"].concat(f("media_player.box").filter((x) => x === "box_cast" || x === "box_view")).sort());
  assert.ok(f("media_player.box_cast").includes("box_view")); assert.deepEqual(f("media_player.other"), ["other"]); assert.deepEqual(f("media_player.dot"), ["dot", "dot_app"]); assert.equal(F[0][0], "media_player.tv");
});
test("Einträge lassen sich trennen und verbinden", () => { const h = media(); assert.ok(families(h, { "media_player.tv_cast": "apart" }).some((l) => l.length === 1 && l[0] === "media_player.tv_cast")); assert.ok(families(h, { "media_player.other": "media_player.radio" }).some((l) => l.length === 2 && l.includes("media_player.radio"))); });
test("Jede Aufgabe geht an den Eintrag, der sie kann", () => {
  const h = media(), p = unit(h, "media_player.tv_cast"); assert.equal(p.id, "media_player.tv"); assert.equal(p.power, "media_player.tv"); assert.equal(p.source, "media_player.tv"); assert.equal(p.vol, "media_player.tv"); assert.equal(p.mass, "media_player.tv_mass"); assert.equal(p.name, "TV OLED55X9");
  h.states["media_player.tv"].state = "off"; const q = unit(h, "media_player.tv"); assert.equal(q.on, false); assert.equal(q.power, "media_player.tv_cast"); assert.equal(q.vol, undefined);
});
test("Eine Gruppe steht nur einmal in der Leiste", () => { const h = media(), l = playing(h); assert.deepEqual(l.map((p) => p.title).sort(), ["Film", "Lied"]); assert.equal(l.find((p) => p.title === "Lied")!.group.length, 2); assert.equal(single(h, ["media_player.tv", "media_player.tv_mass"]).length, 1); });
test("Im Raum steht jedes Gerät einmal", () => { const h = media(), k = contents(h, discover(h, { area: "a" })); assert.equal(k.media.filter((x) => x.startsWith("media_player.tv")).length, 1); assert.ok(!k.gone.some((x) => x.startsWith("media_player.tv"))); });
test("Fernseher aus, Film nur angehalten: gilt als aus", () => { const h = media(); h.states["media_player.box_cast"].state = "paused"; h.states["media_player.tv_cast"] = { ...h.states["media_player.tv_cast"], state: "paused", attributes: { ...h.states["media_player.tv_cast"].attributes, media_title: "Serie" } }; assert.equal(unit(h, "media_player.tv").title, "Serie"); h.states["media_player.tv"].state = "off"; assert.equal(unit(h, "media_player.tv").on, false); assert.equal(unit(h, "media_player.tv").title, undefined); });

// ---------- Werte und Verläufe ----------
import { base as rest, drift, extremes, mean, runs } from "../src/runs.ts"; import { sortOf, ranked, today } from "../src/value.ts";
const MIN = 6e4; const wash = (): [number, number][] => [[0, 2], [60 * MIN, 400], [70 * MIN, 3], [75 * MIN, 600], [120 * MIN, 2], [600 * MIN, 300], [660 * MIN, 2], [900 * MIN, 2]];
test("Läufe: kurze Pausen gehören zum selben Waschgang", () => { const r = runs(wash(), 1000 * MIN); assert.equal(r.length, 2); assert.equal(r[0].b - r[0].a, 60 * MIN); assert.ok(Math.abs(r[1].e - 0.3) < 0.001); assert.equal(r[1].live, false); });
test("Gleichmäßiger Verbrauch hat keine Läufe", () => assert.deepEqual(runs([[0, 40], [60 * MIN, 41], [120 * MIN, 39], [180 * MIN, 40], [240 * MIN, 41]], 300 * MIN), []));
test("Mittel zählt die Zeit, Grundlast den Ruhewert", () => { assert.equal(mean([[0, 10], [90, 20], [100, 20]]), 11); assert.equal(rest(wash()), 2); assert.equal(extremes(wash())!.hi[1], 600); assert.equal(mean([]), undefined); });
test("Steigt oder fällt", () => { const H1 = 36e5; assert.equal(drift([[0, 20], [H1, 20.1], [2 * H1, 21]], 2 * H1, 0.3), 1); assert.equal(drift([[0, 20], [2 * H1, 20.1]], 2 * H1, 0.3), 0); });
test("Art des Werts", () => { const h = house({ "sensor.t": { s: "20.1", a: { device_class: "temperature", unit_of_measurement: "°C" } }, "sensor.b": { s: "80", a: { device_class: "battery" } }, "sensor.z": { s: "2026-01-01T00:00:00Z", a: { device_class: "timestamp" } }, "sensor.w": { s: "Flur" }, "sensor.p": { s: "5", a: { device_class: "power", unit_of_measurement: "W" } } }); assert.deepEqual(["t", "b", "z", "w"].map((x) => sortOf(h, "sensor." + x)), ["num", "bat", "time", "text"]); assert.equal(ranked(h, ["sensor.p"]), true); assert.equal(ranked(h, ["sensor.p", "sensor.t"]), false); assert.equal(ranked(h, ["sensor.t"], "bars"), true); });
test("Verbrauch heute aus der Leistung", () => { const d = new Date(); d.setHours(12, 0, 0, 0); const m = new Date(d); m.setHours(0, 0, 0, 0); assert.ok(Math.abs(today([[+m, 100], [+d, 100]], true, +d)! - 1.2) < 0.02); });

// ---------- Auto ----------
import { car, cars } from "../src/vehicle.ts";
const garage = () => {
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString(), S: [string, string, any, string][] = [["sensor.x_soc_battery", "100", { unit_of_measurement: "%", device_class: "battery" }, "c1"], ["sensor.x_tank_primary", "41", { unit_of_measurement: "%" }, "c1"], ["sensor.x_range_electric", "45", { unit_of_measurement: "km", device_class: "distance" }, "c1"], ["sensor.x_range_gazoline", "200", { unit_of_measurement: "km", device_class: "distance" }, "c1"], ["sensor.x_total_range", "245", { unit_of_measurement: "km", device_class: "distance" }, "c1"], ["sensor.x_odometer", "62000", { unit_of_measurement: "km", device_class: "distance" }, "c1"], ["sensor.x_charging_state", "off", {}, "c1"], ["sensor.x_charging_connector_state", "connected", {}, "c1"], ["binary_sensor.lock_state_x", "off", { device_class: "lock" }, "c1"], ["binary_sensor.lock_state_front_left_x", "on", { device_class: "lock" }, "c1"], ["binary_sensor.door_open_state_front_left_x", "off", { device_class: "door" }, "c1"], ["binary_sensor.door_open_state_tailgate_x", "on", { device_class: "door" }, "c1"], ["binary_sensor.window_open_state_rear_right_x", "off", { device_class: "window" }, "c1"], ["sensor.x_oil_service_due_at", day(-30), { device_class: "timestamp" }, "c1"], ["sensor.x_oil_service_due_after", "-500", { unit_of_measurement: "km", device_class: "distance" }, "c1"], ["sensor.x_inspection_due_at", day(200), { device_class: "timestamp" }, "c1"], ["sensor.x_oil_level_primary", "37.5", { unit_of_measurement: "%" }, "c1"], ["sensor.range_at_100_secondary_x", "46", { unit_of_measurement: "km", device_class: "distance" }, "c1"],
    ["sensor.y_tankinhalt", "26", { unit_of_measurement: "L", device_class: "volume_storage" }, "c2"], ["sensor.y_restreichweite", "367", { unit_of_measurement: "km", device_class: "distance" }, "c2"], ["sensor.y_kilometerstand", "80000", { unit_of_measurement: "km", device_class: "distance" }, "c2"], ["sensor.y_zustand_der_turen", "secured", {}, "c2"], ["binary_sensor.y_status_der_tur_vorn_links", "off", { device_class: "opening" }, "c2"], ["sensor.y_status_des_fensters_vorn_links", "closed", {}, "c2"], ["sensor.y_status_des_cabriodachs", "closedsecured", {}, "c2"], ["image.y", "2026", { entity_picture: "/api/image_proxy/image.y" }, "c2"], ["sensor.plug_power", "5", { unit_of_measurement: "W" }, "p"]];
  return { states: Object.fromEntries(S.map(([id, state, attributes]) => [id, { state, attributes, last_changed: day(0) }])), entities: Object.fromEntries(S.map(([id, , , device_id]) => [id, { entity_id: id, device_id }])), devices: { c1: { id: "c1" }, c2: { id: "c2" }, p: { id: "p" } } } as any;
};
test("Autos werden erkannt, Steckdosen nicht", () => assert.deepEqual(cars(garage()).sort(), ["c1", "c2"]));
test("Hybrid: Akku, Tank, Schloss, Heckklappe und Service", () => { const v = car(garage(), { device: "c1" }); assert.deepEqual([v.drive, v.soc, v.fuel, v.ev, v.gas, v.range], ["phev", 100, 41, 45, 200, 245]); assert.equal(v.charging, false); assert.equal(v.plugged, true); assert.equal(v.lock!.locked, true); assert.equal(v.lock!.ctl, false); assert.deepEqual(v.opens.filter((x) => x.open).map((x) => x.part), ["trunk"]); assert.equal(v.service[0].kind, "oil"); assert.equal(v.service[0].due, true); assert.equal(v.service.find((x) => x.kind === "insp")!.due, false); assert.equal(v.tiles.find((x) => x.k === "oil")!.v, 37.5); });
test("Verbrenner: Liter werden zu Prozent, Bild und Verdeck", () => { const v = car(garage(), { device: "c2", tank_size: 52 }); assert.deepEqual([v.drive, v.litres, v.fuel, v.range], ["ice", 26, 50, 367]); assert.equal(v.pic, "/api/image_proxy/image.y"); assert.equal(v.lock!.locked, true); assert.deepEqual(v.opens.map((x) => x.part).sort(), ["door", "roof", "window"]); });

import { bodyOf, paintOf, pose, PAINTS } from "../src/pose.ts";
const parts = (id: string, on: Record<string, string>) => { const g = garage(); for (const [k, v] of Object.entries(on)) if (g.states[k]) g.states[k].state = v; return car(g, { device: id, tank_size: 52 }); };
test("3D: Bauart aus dem Verdeck, sonst nach Einstellung", () => { assert.equal(bodyOf(parts("c1", {})), "hatch"); assert.equal(bodyOf(parts("c2", {})), "cabrio"); assert.equal(bodyOf(parts("c2", {}), "hatch"), "hatch"); assert.equal(paintOf("nix"), "silver"); assert.ok(PAINTS[paintOf("black")]); });
test("3D: offene Heckklappe und Stecker", () => { const x = pose(parts("c1", {}), "hatch"); assert.equal(x.pose.trunk, 1); assert.equal(x.pose.plug, 1); assert.equal(x.pose.charge, 0); assert.equal(x.pose.doorL, 0); assert.deepEqual(x.tags.map((q) => q.spot), ["trunk", "charge"]); });
test("3D: Türen, Fenster und Verdeck einzeln", () => {
  const v = parts("c2", { "binary_sensor.y_status_der_tur_vorn_links": "on", "sensor.y_status_des_fensters_vorn_links": "open", "sensor.y_status_des_cabriodachs": "open" }), x = pose(v, "cabrio"); assert.deepEqual([x.pose.doorL, x.pose.doorR, x.pose.winL, x.pose.winR, x.pose.roof], [1, 0, 1, 0, 1]); assert.equal(pose(v, "hatch").pose.roof, 0);
  const d = { ...v, opens: [{ part: "door", pos: "hinten rechts", open: true, id: "a" }] } as any; assert.equal(pose(d, "hatch").pose.doorRR, 1); assert.deepEqual(pose(d, "hatch").tags[0], { spot: "rearR", view: "rearR", part: "door", pos: "hinten rechts" }); assert.equal(pose({ ...v, opens: [], moving: true } as any, "cabrio").rest, "drive");
});
test("Zwei Integrationen für dasselbe Auto: jede Tür zählt einmal", () => {
  const g = garage(); for (const [id, state] of [["binary_sensor.z_status_der_tur_vorn_links", "on"], ["binary_sensor.z_status_der_tur_vorn_rechts", "off"]]) { g.states[id] = { state, attributes: { device_class: "opening" }, last_changed: "" }; g.entities[id] = { entity_id: id, device_id: "c3" }; }
  const d = car(g, { device: "c2", devices: ["c3"] }).opens.filter((x) => x.part === "door"); assert.deepEqual(d.map((x) => [x.pos, x.open]), [["vorn links", true], ["vorn rechts", false]]);
});

// ---------- Ruheansicht ----------
import * as Q from "../src/quiet.ts";
test("Ruheansicht: günstig bis und günstig ab", () => {
  const h = 36e5, p = [30, 12, 13, 28, 31, 12].map((v, i) => [i * h, v] as [number, number]), a = Q.deal(p, 1.5 * h)!; assert.deepEqual([a.v, a.cheap, a.at, a.best], [12, true, 3 * h, h]);
  const b = Q.deal(p, 3.2 * h)!; assert.deepEqual([b.v, b.cheap, b.at], [28, false, 5 * h]); assert.equal(Q.deal([[0, 20], [h, 20.2]], 10)!.at, undefined); assert.equal(Q.deal([], 0), undefined); assert.equal(Q.deal([[0, 20]], 9 * h), undefined);
});
test("Ruheansicht: Nacht aus Sonnenzeiten", () => { const d = (h: number, n = 0) => +new Date(2026, 0, 10 + n, h), sun = { attributes: { next_rising: new Date(d(8, 1)).toISOString(), next_setting: new Date(d(17)).toISOString() } }; assert.deepEqual([5, 9, 16, 18].map((h) => Q.dark(sun, d(h))), [true, false, false, true]); assert.equal(Q.dark(undefined, d(23)), true); });
test("Ruheansicht: Wann ist der Termin", () => { const now = new Date(2026, 0, 7, 21), T = (d: Date) => `${d.getHours()}:00`, w = (d: Date, all = false) => Q.whenText(d, all, now, "de", T, ["heute", "morgen", "jetzt"]); assert.deepEqual([w(new Date(2026, 0, 7, 22)), w(new Date(2026, 0, 7, 20)), w(new Date(2026, 0, 8, 9)), w(new Date(2026, 0, 9), true), w(new Date(2026, 0, 10, 10))], ["heute 22:00", "jetzt", "morgen 9:00", "Freitag", "Sa 10:00"]); });
test("Ruheansicht: Quellen aus Dashboard und Haus", () => {
  const h = { states: { "weather.a": { state: "sunny", attributes: {} }, "calendar.x": { state: "off", attributes: {} }, "calendar.y": { state: "off", attributes: {} }, "lock.car": { state: "locked", attributes: {} }, "lock.door": { state: "locked", attributes: {} } }, entities: { "lock.car": { device_id: "c1" }, "calendar.y": { hidden: true } } } as any;
  const s = Q.sources(h, { price: "sensor.p" }, { cars: [{ device: "c1" }], energy: { power: "sensor.w", price: "sensor.old" } }); assert.deepEqual([s.weather, s.calendars, s.lock, s.energy], ["weather.a", ["calendar.x"], "lock.door", { power: "sensor.w", price: "sensor.p" }]);
});
test("Ruheansicht: Aufgaben, Freigabe und Versatz", () => { assert.deepEqual(Q.open([{ summary: "b" }, { summary: "a", due: "2026-01-02" }, { summary: "c", status: "completed" }]).map((x) => x.summary), ["a", "b"]); const ok = { edit: false, hidden: false, free: false, width: 1280, min: 700 }; assert.equal(Q.mayRest(ok), true); assert.equal(Q.mayRest({ ...ok, width: 412 }), false); assert.equal(Q.mayRest({ ...ok, free: true }), false); for (let i = 0; i < 90; i++) { const [x, y] = Q.drift(i); assert.ok(Math.abs(x) <= 7 && Math.abs(y) <= 5); } });
test("Vorgaben eines Bausteins stehen nicht in der Karte", () => assert.deepEqual(tidy({ type: "custom:rondo-card", kind: "rest", mode: "idle", after: "300", bg: "black" }), { type: "custom:rondo-card", kind: "rest", after: "300" }));

// ---------- Autos: Wartungsliste, Seiten, Stand ----------
test("Auto: Wartungsliste an einem Sensor, Beifahrerseite und Alter der Daten", () => {
  const S = (state: string, a: any = {}) => ({ state, attributes: a, last_changed: "" }), st: any = { "sensor.c_mileage": S("100", { device_class: "distance", unit_of_measurement: "km", timestamp: "2026-01-02T10:00:00Z" }), "sensor.c_condition_based_service": S("3", { items: [{ title: "Brake fluid", date: "2020-08", status: "OVERDUE", unitOfLengthRemaining: "-" }, { title: "Vehicle check", date: "2090-02", status: "OK", unitOfLengthRemaining: "9000" }, { title: "Microfilter", date: "2090-03-04", status: "OK" }] }), "sensor.c_distanz_service": S("19000", { friendly_name: "Distanz Service" }), "binary_sensor.c_1": S("off", { device_class: "opening", friendly_name: "Status der Tür Beifahrerseite vorn" }), "binary_sensor.c_2": S("off", { device_class: "opening", friendly_name: "Status der Tür Fahrerseite vorn" }), "sensor.c_check_control": S("1", { items: [{ title: "Reifendruck" }] }) };
  const v = car({ states: st, entities: Object.fromEntries(Object.keys(st).map((id) => [id, { entity_id: id, device_id: "d" }])) } as any, { device: "d" });
  assert.deepEqual(v.service.map((x) => [x.kind, x.name, x.due, x.km]), [["brake", undefined, true, undefined], ["insp", undefined, false, 9000], ["other", "Microfilter", false, undefined]]); assert.deepEqual(v.opens.map((x) => x.pos).sort(), ["vorn links", "vorn rechts"]); assert.equal(v.asOf, Date.parse("2026-01-02T10:00:00Z")); assert.deepEqual([v.notes?.n, v.notes?.text], [1, "Reifendruck"]);
});
// ---------- Sonne und Mond ----------
import * as A from "../src/astro.ts";
test("Sonne: Zeiten für Berlin zur Sonnenwende", () => { const t0 = Date.UTC(2026, 5, 21, 11), lat = 52.52, lon = 13.405, at = (h: number, m: number) => A.sunAt(Date.UTC(2026, 5, 21, h, m), lat, lon); assert.ok(Math.abs(at(2, 43).alt + 0.833) < 0.35); assert.ok(Math.abs(at(19, 33).alt + 0.833) < 0.35); assert.ok(Math.abs(A.sunAt(t0 + 8 * 6e4, lat, lon).alt - 60.9) < 0.3); });
test("Mond: Voll- und Neumond 2026, Phasen und Umriss", () => { assert.ok(A.phase(Date.parse("2026-08-28T04:18Z")).lit > 0.995); assert.ok(A.phase(Date.parse("2026-08-12T17:37Z")).lit < 0.005); assert.ok(Math.abs(A.next(Date.parse("2026-08-20T00:00Z"), 0.5) - Date.parse("2026-08-28T04:18Z")) < 3 * 36e5); assert.deepEqual([0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 0.995].map(A.phaseName), ["Neumond", "Zunehmende Sichel", "Erstes Viertel", "Zunehmender Mond", "Vollmond", "Abnehmender Mond", "Letztes Viertel", "Abnehmende Sichel", "Neumond"]); assert.notEqual(A.litPath(0.4, 10), A.litPath(0.6, 10)); });

test("Auto: Balkenart ist als Vorgabe weich und steht nur bei Abweichung in der Karte", () => { const c = { type: "custom:rondo-card", kind: "car", device: "d" }; assert.deepEqual(tidy({ ...c, bar: "soft" }), c); assert.deepEqual(tidy({ ...c, bar: "dark" }), { ...c, bar: "dark" }); });

// ---------- Zeitstrahl: Zeichen über der Spur ----------
import { flags } from "../src/trend.ts";
test("Zeitstrahl: enge Zeichen weichen nach oben aus, erst danach wird gezählt", () => {
  const F = (l: [number, string][]) => flags(l.map(([x, who]) => ({ m: { who }, x }))).map((q) => [q.x, q.up, q.n, q.dots.length]);
  assert.deepEqual(F([[10, "a"], [60, "b"]]), [[10, false, 1, 1], [60, false, 1, 1]]); assert.deepEqual(F([[10, "a"], [18, "b"], [32, "a"]]), [[10, false, 1, 1], [18, true, 1, 1], [32, false, 1, 1]]);
  assert.deepEqual(F([[10, "a"], [15, "a"]]), [[10, false, 1, 2]]); assert.deepEqual(F([[10, "a"], [24, "a"]]), [[10, false, 1, 1], [24, true, 1, 1]]); assert.deepEqual(F([[10, "a"], [14, "b"], [19, "c"], [24, "b"]]), [[10, false, 1, 1], [14, true, 2, 3]]);
});
test("reminders: evening button, devices and texts", async () => {
  (globalThis as any).navigator ??= { userAgent: "" };
  const src = readFileSync("src/remind.ts", "utf8"), now = (h: number, m: number) => new Date(2026, 0, 5, h, m), F = new Function("now", "return " + /export function evening\(now: Date\)[^{]*(\{.*?\})\n/.exec(src)![1].replace(/^\{ const/, "(() => { const").replace(/\}$/, "})()"));
  assert.equal(F(now(18, 0)), 120); assert.equal(F(now(19, 0)), undefined); assert.equal(F(now(21, 0)), undefined);
  for (const m of src.matchAll(/^const NONE.*|^export const SUG.*/gm)) for (const q of m[0].matchAll(/"([A-ZÄÖÜ][^"]+)"/g)) assert.ok(q[1] in EN, q[1]);
});
test("camera: what was seen today", async () => {
  const src = readFileSync("src/cam.ts", "utf8"), body = /export function merge\(raw: Seen\[\]\): Seen\[\] \{([\s\S]*?)\n\}/.exec(src)![1].replace(": Seen[] = []", " = []").replace("<string, number>", ""), merge = new Function("raw", body), m = 6e4;
  assert.deepEqual(merge([{ k: "move", t: 0 }, { k: "person", t: 5e3 }, { k: "person", t: m }, { k: "move", t: 30 * m }, { k: "person", t: 60 * m }]).map((x: any) => [x.k, x.t / m]), [["person", 60], ["move", 30], ["person", 5e3 / m]]);
  assert.deepEqual(merge([{ k: "move", t: 0 }, { k: "move", t: m }]).length, 1);
});
// ---------- Was gerade arbeitet ----------
import { appOf, known } from "../src/app.ts";
import * as J from "../src/job.ts"; import { setLang } from "../src/i18n.ts";
const NOW = +new Date(2026, 0, 5, 18, 0), iso = (min: number) => new Date(NOW + min * 6e4).toISOString();
/** Erfundenes Haus: [Gerät, Integration, Übersetzungsschlüssel, Zustand, Attribute] je Entität. */
const plant = (ents: Record<string, [string, string, string | undefined, string, any?]>, names: Record<string, string> = {}): any => { setLang({ language: "de" }); const h: any = { locale: { language: "de" }, states: {}, entities: {}, devices: {}, areas: {} }; for (const [id, [d, pf, k, s, a]] of Object.entries(ents)) { h.states[id] = { entity_id: id, state: s, attributes: a ?? {}, last_changed: iso(-3) }; h.entities[id] = { entity_id: id, device_id: d, platform: pf, translation_key: k }; h.devices[d] = { id: d, name: names[d] ?? d }; } return h; };
const pc = { unit_of_measurement: "%" }, hrs = { device_class: "duration", unit_of_measurement: "h" }, en = (...options: string[]) => ({ device_class: "enum", options });
const DISH = en("run", "ready", "finished", "delayedstart", "pause", "actionrequired");
test("Arbeitet: Geschirrspüler aus zwei Integrationen ist ein Gerät", () => {
  const h = plant({ "sensor.dishwasher_state": ["d1", "one", "operation_state", "run", DISH], "sensor.dishwasher_progress": ["d1", "one", "program_progress", "62", pc], "sensor.dishwasher_left": ["d1", "one", "remaining_program_time", "0.8", hrs], "sensor.dishwasher_water": ["d1", "one", "water_forecast", "40", pc], "sensor.geschirr_state": ["d2", "two", undefined, "run", DISH], "sensor.geschirr_programm_endzeit": ["d2", "two", undefined, "unavailable", { device_class: "timestamp" }], "sensor.geschirr_tur": ["d2", "two", undefined, "closed", en("open", "closed")] }), S = J.sources(h);
  assert.equal(S.length, 1); assert.deepEqual([S[0].kind, S[0].name, S[0].mains.length, S[0].doors.length], ["dish", "Geschirrspüler", 2, 1]); const j = J.job(h, S[0], NOW); assert.deepEqual([j.ph, j.pct, j.text], ["run", 62, "noch 48 Min., fertig um 18:48"]);
  h.states["sensor.dishwasher_state"].state = h.states["sensor.geschirr_state"].state = "ready"; assert.equal(J.job(h, S[0], NOW).ph, "idle"); const f = J.job(h, S[0], NOW, NOW - 12 * 6e4); assert.deepEqual([f.ph, f.text, f.pct], ["done", "Fertig seit 12 Min.", undefined]); assert.equal(J.job(h, S[0], NOW, NOW - 12 * 6e4, NOW - 6e4).ph, "idle"); assert.equal(J.job(h, S[0], NOW, NOW - 13 * 36e5).ph, "idle");
  h.states["sensor.dishwasher_state"].state = "delayedstart"; h.states["sensor.dishwasher_start_in"] = undefined; assert.deepEqual([J.job(h, S[0], NOW).ph, J.job(h, S[0], NOW).text], ["wait", "Startet später"]);
});
test("Arbeitet: zwei Waschmaschinen derselben Integration bleiben zwei, Kochfeld und Kaffee zählen nicht", () => {
  const w = (d: string, n: string) => ({ [`sensor.${n}_state`]: [d, "one", "machine_state", "run", DISH], [`sensor.${n}_end`]: [d, "one", "completion_time", iso(30), { device_class: "timestamp" }] }), h = plant({ ...w("a", "washer_1"), ...w("b", "washer_2"), ...w("c", "cooktop"), ...w("e", "coffee_maker") } as any, { a: "Waschmaschine unten", b: "Waschmaschine oben" });
  assert.deepEqual(J.sources(h).map((s) => s.name).sort(), ["Waschmaschine oben", "Waschmaschine unten"]); assert.equal(J.job(h, J.sources(h)[0], NOW).pct, undefined);
});
test("Arbeitet: 3D-Drucker mit Schichten, Tasten nur wenn es sie gibt", () => {
  const E: any = { "sensor.p_status": ["p", "x", "print_status", "running", en("idle", "running", "finish", "pause", "prepare", "failed", "offline")], "sensor.p_progress": ["p", "x", "print_progress", "40", pc], "sensor.p_download": ["p", "x", "model_download_percentage", "100", pc], "sensor.p_remaining": ["p", "x", "remaining_time", "2.5833333", hrs], "sensor.p_layer": ["p", "x", "current_layer", "84"], "sensor.p_layers": ["p", "x", "total_layers", "210"], "sensor.p_nozzle": ["p", "x", "nozzle_temp", "220", { device_class: "temperature", unit_of_measurement: "°C" }], "sensor.p_nozzle_target": ["p", "x", "target_nozzle_temp", "225", { device_class: "temperature", unit_of_measurement: "°C" }], "sensor.p_task": ["p", "x", "subtask_name", "Halterung"] };
  let h = plant(E, { p: "Printer" }), j = J.job(h, J.sources(h)[0], NOW); assert.deepEqual([j.kind, j.pct, j.text, j.acts.length], ["print", 40, "Schicht 84 von 210, noch 2:35 Std.", 0]); assert.deepEqual(j.rows, [["Auftrag", "Halterung"], ["Schicht", "84 von 210"], ["Fertig", "20:35"], ["Düse", "220 °C"]]);
  h = plant({ ...E, "button.p_pause": ["p", "x", "pause", "unknown"], "button.p_stop": ["p", "x", "stop", "unknown"], "button.p_resume": ["p", "x", "resume", "unavailable"] }); j = J.job(h, J.sources(h)[0], NOW); assert.deepEqual(j.acts.map((a) => [a.k, !!a.ask]), [["pause", false], ["stop", true]]);
  h.states["sensor.p_status"].state = "finish"; j = J.job(h, J.sources(h)[0], NOW); assert.deepEqual([j.ph, j.at], ["done", NOW - 3 * 6e4]); h.states["sensor.p_status"].state = "offline"; assert.equal(J.job(h, J.sources(h)[0], NOW, NOW - 6e4).ph, "idle"); h.states["sensor.p_status"].state = "prepare"; assert.match(J.job(h, J.sources(h)[0], NOW).text, /^Bereitet vor/);
});
test("Arbeitet: Sauger wäscht zwischendurch den Mopp und arbeitet weiter", () => {
  const h = plant({ "vacuum.bot": ["v", "x", undefined, "cleaning", { supported_features: 4 + 8 + 16 + 8192 }], "sensor.bot_state": ["v", "x", "state", "sweeping", en("sweeping", "washing", "completed", "running")], "sensor.bot_task_status": ["v", "x", "task_status", "room_cleaning"], "sensor.bot_cleaning_progress": ["v", "x", "cleaning_progress", "43", pc], "sensor.bot_drying_progress": ["v", "x", "drying_progress", "5", pc], "sensor.bot_area": ["v", "x", "cleaned_area", "18", { unit_of_measurement: "m²" }], "sensor.bot_total_area": ["v", "x", "total_cleaned_area", "999", { unit_of_measurement: "m²" }], "sensor.bot_room": ["v", "x", "current_room", "Küche"] }, { v: "Sauger" }), S = J.sources(h), go = (a: string, b: string, c: string) => { h.states["vacuum.bot"].state = a; h.states["sensor.bot_state"].state = b; h.states["sensor.bot_task_status"].state = c; const j = J.job(h, S[0], NOW); return [j.ph, j.pct, j.text, j.acts.map((x) => x.k).join()]; };
  assert.equal(S.length, 1); assert.deepEqual(go("cleaning", "sweeping", "room_cleaning"), ["run", 43, "Küche, 18 m²", "pause,home"]); assert.deepEqual(go("docked", "washing", "room_cleaning"), ["run", 43, "Wäscht den Mopp", ""]); assert.deepEqual(go("returning", "returning", "completed"), ["run", undefined, "Fährt zur Station", ""]); assert.deepEqual(go("docked", "drying", "completed"), ["idle", undefined, "Trocknet den Mopp", ""]); assert.deepEqual(go("paused", "paused", "room_cleaning_paused"), ["pause", 43, "Angehalten, Küche, 18 m²", "resume,home"]); assert.equal(go("docked", "charging", "completed")[0], "idle");
});
test("Arbeitet: fertig bis die Tür aufgeht oder neu gestartet wird", () => {
  const r = (...l: [string, number][]) => l.map(([s, m]) => ({ s, t: NOW - m * 6e4 })), A = r(["run", 200], ["finished", 60], ["ready", 59.9]), at = NOW - 60 * 6e4;
  assert.equal(J.ended(A, [], NOW), at); assert.equal(J.ended(A, [r(["closed", 300], ["unavailable", 30], ["closed", 29])], NOW), at); assert.equal(J.ended(A, [r(["closed", 300], ["open", 10])], NOW), undefined); assert.equal(J.ended(A, [r(["open", 80])], NOW), at); assert.equal(J.ended([...A, ...r(["delayedstart", 5])], [], NOW), undefined); assert.equal(J.ended(r(["ready", 60]), [], NOW), undefined);
  const S = (ph: any, left?: number, name = "x") => ({ ph, left, name }) as any; assert.deepEqual(J.sorted([S("wait"), S("run", 9e6, "b"), S("done"), S("run", 6e5, "a"), S("error")]).map((x) => x.ph + (x.name === "x" ? "" : x.name)), ["error", "runa", "runb", "done", "wait"]);
});
test("Arbeitende Geräte: Hauptzustand vor Arbeitsschritt, Handys zählen nicht", () => {
  const h = plant({ "sensor.a_stage": ["p", "x", "stage", "printing", en("printing", "heating_bed", "idle")], "sensor.b_status": ["p", "x", "print_status", "running", en("idle", "running", "finish")], "sensor.c_progress": ["p", "x", "print_progress", "40", pc], "sensor.phone_activity": ["q", "mobile_app", undefined, "still", en("still", "running")], "sensor.phone_left": ["q", "mobile_app", "remaining_charge_time", "10", hrs] }, { p: "Printer", q: "Phone" }), S = J.sources(h);
  assert.deepEqual(S.map((s) => [s.kind, s.mains[0]]), [["print", "sensor.b_status"]]);
});
test("Medien: App erkennen, wenn kein Titelbild da ist", () => {
  assert.deepEqual(["com.google.android.youtube.tv", "YouTube Music", "com.netflix.ninja", "com.amazon.amazonvideo.livingroom", "com.disney.disneyplus", "de.swr.avp.ard.tv", "youtube.leanback.v4", "com.webos.app.hdmi2", "Guardian", "Max", "Wohnzimmer Standard"].map((x) => known(x)?.n), ["YouTube", "YouTube Music", "Netflix", "Prime Video", "Disney+", "ARD Mediathek", "YouTube", undefined, undefined, "HBO Max", undefined]);
  const h: any = { states: { "media_player.a": { state: "playing", attributes: { app_name: "Mein Kino" } }, "media_player.b": { state: "on", attributes: { app_id: "com.netflix.ninja" } }, "media_player.c": { state: "playing", attributes: { source: "Music Assistant Queue" } }, "media_player.d": { state: "off", attributes: { app_id: "netflix" } } } };
  assert.equal(appOf(h, ["media_player.a", "media_player.b"], "media_player.a")?.s, "MK"); assert.equal(appOf(h, ["media_player.b", "media_player.c"], "media_player.c")?.n, "Netflix"); assert.equal(appOf(h, ["media_player.c", "media_player.d"], "media_player.c"), undefined);
});
test("Arbeitende Geräte: Startzeit bleibt ruhig, Fenster wird gefunden", () => {
  assert.equal(J.steady("x", 1e6), 1e6); assert.equal(J.steady("x", 1e6 + 6e4), 1e6); assert.equal(J.steady("x", 1e6 + 6e5), 1e6 + 6e5);
  const h: any = { entities: { "sensor.dish": { device_id: "d" } }, devices: { d: { identifiers: [["brand", "0140"]] } } }, s: any = { mains: ["sensor.dish"] }, W = (id: string, cards: any[]) => ({ kind: "window", id, cards });
  assert.equal(J.windowOf(h, s, [W("other", [{ device: "99" }]), W("dish", [{ device: "0140" }])]), "dish"); assert.equal(J.windowOf(h, s, [W("other", [{ device: "99" }])]), undefined);
});
test("Medien: die Integration kennt jede App, deren Symbol die Karte anfragt", () => {
  const py = readFileSync("custom_components/rondo/logos.py", "utf8"), ts = readFileSync("src/app.ts", "utf8"); const want = [...ts.matchAll(/, "([^"]+)", "#[0-9a-f]{6}", "", "/g)].map((m) => m[1]); assert.ok(want.length > 15); for (const n of want) assert.ok(py.includes(`    "${n}": (`), n);
});
import { grid } from "../src/prices.ts";
test("Strombild folgt dem Raster des Tarifs", () => {
  const q = 9e5, H = 36e5; assert.equal(grid([[0, 1], [H, 2], [2 * H, 3]]), H); assert.equal(grid([[0, 1], [H, 2], [H + q, 3]]), q); assert.equal(grid([]), H);
  assert.deepEqual(hourly([[0, 10], [H, 20], [H + q, 30]], 0, 6, undefined, q), [10, 10, 10, 10, 20, 30]);
});
import * as CH from "../src/charge.ts";
/** Wallbox mit Plan ab 2:15 Uhr: nachts 18 Cent, sonst 27. */
const box = (x: Record<string, any> = {}, soc = "12", plug = "on") => {
  const at = (d: number, hh: number, m = 0) => new Date(2026, 0, 5 + d, hh, m).toISOString(), h = plant({ "sensor.ev_battery_level": ["ev", "x", undefined, soc, { ...pc, device_class: "battery" }], "binary_sensor.ev_plug": ["ev", "x", undefined, plug, { device_class: "plug" }], "sensor.ev_odometer": ["ev", "x", undefined, "100", { device_class: "distance", unit_of_measurement: "km" }] }, { ev: "Auto" });
  const S: Record<string, [string, any?]> = { "sensor.box": ["2"], "script.go": ["off"], "script.end": ["off"], "input_datetime.plan": ["2026-01-06 02:15:00"], "input_datetime.until": ["2026-01-06 05:30:00"], "input_datetime.by": ["2026-01-07 07:00:00", { has_date: true, has_time: true }], "input_boolean.auto": ["on"], "input_boolean.skip": ["off"], "sensor.time": ["0", { unit_of_measurement: "s" }], "binary_sensor.own": ["on"], "sensor.w": ["0", { unit_of_measurement: "W" }], "sensor.kwh": ["0"], "input_text.last": [""], "sensor.price": ["0.2", { unit_of_measurement: "€/kWh", data: Array.from({ length: 48 }, (_, i) => ({ start_time: at(0, i), price_per_kwh: i >= 24 && i < 31 ? 0.18 : 0.27 })) }] };
  for (const [id, [s, a]] of Object.entries(S)) h.states[id] = { entity_id: id, state: x[id] ?? s, attributes: a ?? {}, last_changed: iso(-20) };
  const C = CH.chargeOf({ kind: "jobs", charge_plug: "sensor.box", charge_go: "script.go", charge_stop: "script.end", charge_plan: "input_datetime.plan", charge_until: "input_datetime.until", charge_by: "input_datetime.by", charge_auto: "input_boolean.auto", charge_skip: "input_boolean.skip", charge_time: "sensor.time", charge_own: "binary_sensor.own", charge_power: "sensor.w", charge_energy: "sensor.kwh", charge_price: "sensor.price", charge_last: "input_text.last", charge_kw: "3,4", charge_fee: "210" })!;
  return { h, C, j: (seen?: number) => J.job(h, J.chargeSources(h, [{ device: "ev" }], C)[0], NOW, undefined, seen) };
};
test("Laden: geplant mit Preis, Kosten und Vergleich zu jetzt", () => {
  const b = box(), j = b.j(); assert.deepEqual([j.name, j.ph, j.text, j.pct], ["Auto", "wait", "Angesteckt, lädt ab morgen 02:15", 12]); assert.deepEqual(j.acts.map((a) => [a.k, a.run, a.ask]), [["go", ["script", "turn_on", { entity_id: "script.go" }], true]]);
  assert.deepEqual([Math.round(j.ch!.q!.ct!), Math.round(j.ch!.q!.nowCt!), j.ch!.q!.cost!.toFixed(2)], [18, 27, "1.99"]); assert.ok(j.rows.some(([k, v]) => k === "Preis" && v === "Ø 18,0 ct"));
  b.h.states["input_datetime.until"].state = "2026-01-07 05:30:00"; assert.equal(b.j().ch!.q!.ct, undefined, "unbekannte Preise werden nicht geraten");
});
test("Laden: ohne Auto unsichtbar, voll, ausgelassen, Automatik aus und wartet auf Preise", () => {
  assert.equal(J.working(box({ "sensor.box": "1" }).j()), false); assert.equal(J.working(box({ "sensor.box": "unavailable" }).j()), false);
  const f = box({}, "97").j(); assert.deepEqual([f.ph, f.text, f.acts.length], ["done", "Angesteckt, Akku voll", 0]); assert.equal(J.working(box({}, "97").j(NOW)), false);
  assert.equal(box({ "input_boolean.skip": "on" }).j().text, "Angesteckt, heute kein Laden geplant"); assert.equal(box({ "input_boolean.auto": "off" }).j().text, "Angesteckt, Automatik ist aus");
  assert.equal(box({ "input_datetime.plan": "1970-01-02 00:00:00" }).j().text, "Angesteckt, wartet auf die Preise von morgen"); assert.equal(box({ "input_datetime.plan": "2026-01-04 02:00:00" }).j().text, "Angesteckt, Laden wird geplant");
  const d = box({ "input_boolean.skip": "on", "input_text.last": "10,2 kWh für 1,81 €" }, "100").j(); assert.deepEqual([d.ph, d.text], ["done", "Voll geladen, 10,2 kWh für 1,81 €"]);
});
test("Laden: läuft, wird nur bei eigenem Start beendet und warnt vor der Gebühr", () => {
  const r = box({ "sensor.time": "4680", "sensor.w": "3400", "sensor.kwh": "3.8", "input_datetime.until": "2026-01-05 21:00:00" }).j(); assert.deepEqual([r.ph, r.text, r.acts.map((a) => a.k)], ["run", "Lädt mit 3,4 kW, fertig um 21:00", ["end"]]); assert.ok(r.rows.some(([k, v]) => k === "Kosten bisher" && v === "ca. 1,03 €"), JSON.stringify(r.rows));
  const m = box({ "sensor.time": "9300", "sensor.w": "3400", "binary_sensor.own": "off" }).j(); assert.deepEqual([m.text, m.acts.length, m.c], ["Von Hand gestartet, Gebühr in 55 Min.", 0, "var(--or)"]);
});
test("Laden: ein anderes Auto startet nie von selbst und zeigt keinen fremden Akku", () => { const j = box({}, "12", "off").j(); assert.deepEqual([j.name, j.text, j.pct], ["Wallbox", "Anderes Auto angesteckt", undefined]); });
test("Laden: Abfahrt mit Datum oder nur mit Uhrzeit, Liste der letzten Ladungen", () => {
  const { h, C } = box(); assert.equal(CH.deadline(h, C, NOW), +new Date(2026, 0, 7, 7)); h.states["input_datetime.by"].state = "07:00:00"; assert.equal(CH.deadline(h, C, NOW), +new Date(2026, 0, 6, 7));
  h.states["input_text.log"] = { state: "2026-01-04|10.2|1.81;2026-01-02|9.9|1.74", attributes: {} }; assert.deepEqual(CH.log(h, { log: "input_text.log" })[0], { at: "2026-01-04", kwh: 10.2, cost: 1.81 }); assert.deepEqual([CH.plugged("1"), CH.plugged("3"), CH.plugged("off"), CH.plugged("Connected"), CH.plugged("disconnected"), CH.plugged("unknown")], [false, true, false, true, false, undefined]);
});
import { route, shares } from "../src/power.ts";
test("Wege des Stroms gehen auf", () => {
  const f = (...a: [number, number, number, number]) => route(...a).map((x) => [x.from, x.to, x.w]);
  assert.deepEqual(f(1200, 1200, 0, 0), [["Netz", "Haus", 1200]]); assert.deepEqual(f(1100, -1500, 5200, -2600), [["Sonne", "Haus", 1100], ["Sonne", "Akku", 2600], ["Sonne", "Netz", 1500]]);
  assert.deepEqual(f(2300, 600, 0, 1700), [["Akku", "Haus", 1700], ["Netz", "Haus", 600]]); assert.deepEqual(f(500, 2500, 0, -2000), [["Netz", "Haus", 500], ["Netz", "Akku", 2000]]); assert.deepEqual(f(500, -1000, 0, 1500), [["Akku", "Haus", 500], ["Akku", "Netz", 1000]]);
  assert.deepEqual(f(300, 5, 0, 295), [["Akku", "Haus", 295]]); assert.ok(shares(route(2000, 20, 0, 1980)).every((x) => x.p >= 0.18)); assert.deepEqual(route(0, 0, 0, 0), []);
});
