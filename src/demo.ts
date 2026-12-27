// Demohaus: erfundene Räume und Geräte, die nur in diesem Browser leben. Home Assistant erfährt davon nichts.
import type { Obj } from "./config.ts";
import type { Hass } from "./ha.ts";
import { settings } from "./settings.ts";
import { dkey } from "./cal.ts";
import { t } from "./i18n.ts";
import { live } from "./config.ts";
import { dayPoints, met, minute, nowMin, order, stateOf, today, valueAt, type Plan } from "./plan.ts";

/** Erfundene Musik mit gemalten Hüllen. */
const TINT = [["#2b4a8b", "#e58c5a"], ["#0f6b63", "#b9e08a"], ["#6b2d73", "#f2a3b3"], ["#8a4b16", "#f6d27a"], ["#23304f", "#7fb6e8"], ["#0d2233", "#e8b45a"]];
const art = (i: number, tall = false) => { const [a, b] = TINT[i % TINT.length], H = tall ? 300 : 200; return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 ${H}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="200" height="${H}" fill="url(#g)"/><circle cx="${60 + ((i * 37) % 90)}" cy="${H * 0.36}" r="${34 + ((i * 11) % 24)}" fill="${b}" opacity=".85"/><path d="M0 ${H * 0.72}Q50 ${H * 0.55} 100 ${H * 0.7}T200 ${H * 0.64}V${H}H0Z" fill="${a}" opacity=".8"/></svg>`); };
const MASS = { mass_player_type: "player", shuffle: false, repeat: "off", media_content_type: "music", supported_features: 1 + 2 + 4 + 8 + 16 + 32 + 128 + 256 + 512 + 1024 + 8192 + 16384 + 32768 + 262144 + 524288, group_members: [] as string[] };
const SONGS: [string, string, number, number][] = [["Abendmusik", "Das Demohaus", 254, 0], ["Morgenlied", "Das Demohaus", 221, 0], ["Regen am Fenster", "Lina Falk", 198, 1], ["Küstenstraße", "Nordlicht Trio", 243, 2], ["Laternen", "Lina Falk", 187, 1], ["Kaffee um sieben", "Otto und Band", 205, 3]];
const tune = (i: number) => { const [n, by, d, c] = SONGS[i % SONGS.length]; return { media_title: t(n), media_artist: t(by), media_album_name: t("Leise Stunden"), media_duration: d, media_position: 0, media_position_updated_at: new Date().toISOString(), entity_picture: art(c), media_content_type: "music" }; };
const LIB: Record<string, [string, string?][]> = { playlist: [["Abend zu Hause"], ["Kochen"], ["Aufwachen"], ["Sonntag"], ["Fest"], ["Ruhe"]], album: [["Leise Stunden", "Das Demohaus"], ["Fensterplatz", "Lina Falk"], ["Nordwind", "Nordlicht Trio"], ["Erste Runde", "Otto und Band"]], artist: [["Das Demohaus"], ["Lina Falk"], ["Nordlicht Trio"], ["Otto und Band"]], radio: [["Radio Demo"], ["Welle Eins"], ["Klassik am Abend"]], track: SONGS.map((s) => [s[0], s[1]]) };
const shelf = (k: string) => (LIB[k] ?? []).map(([n, by], i) => ({ uri: `demo://${k}/${i}`, name: t(n), media_type: k, image: art(i + (k === "playlist" ? 1 : 0)), artists: by ? [{ name: t(by) }] : [] }));
const E = (area: string, s: string, a: Obj = {}, device?: string) => ({ area, s, a, device });
const build = (): Record<string, ReturnType<typeof E>> => {
  const lamp = (n: string, on: boolean, k: number, b: number, color = false) => ({ friendly_name: n, supported_color_modes: color ? ["color_temp", "hs"] : ["color_temp"], color_mode: on ? "color_temp" : undefined, brightness: on ? b : undefined, color_temp_kelvin: on ? k : undefined, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500 });
  const sens = (n: string, dc: string, u: string) => ({ friendly_name: n, device_class: dc, unit_of_measurement: u }), bin = (n: string, dc: string) => ({ friendly_name: n, device_class: dc });
  return {
    "light.demo_sofa": E("demo_living", "on", lamp(t("Sofa"), true, 2700, 160, true)), "light.demo_table": E("demo_living", "off", lamp(t("Esstisch"), false, 3000, 200)),
    "cover.demo_blind": E("demo_living", "open", { friendly_name: t("Jalousie"), device_class: "blind", supported_features: 255, current_position: 60, current_tilt_position: 50 }),
"climate.demo_heating": E("demo_living", "heat", { friendly_name: t("Thermostat"), hvac_modes: ["off", "heat", "cool", "heat_cool"], hvac_action: "heating", current_temperature: 21.4, temperature: 22, min_temp: 7, max_temp: 30, target_temp_step: 0.5, supported_features: 385, members: ["climate.demo_floor", "climate.demo_radiator", "climate.demo_split"], area_id: "demo_living", helping: false }),
    "climate.demo_floor": E("demo_living", "heat", { friendly_name: t("Fußbodenheizung"), icon: "mdi:heating-coil", hvac_modes: ["off", "heat"], hvac_action: "heating", current_temperature: 21.4, temperature: 22, min_temp: 7, max_temp: 30, supported_features: 1 }),
    "climate.demo_radiator": E("demo_living", "off", { friendly_name: t("Heizkörper"), hvac_modes: ["off", "heat"], hvac_action: "off", current_temperature: 21.4, temperature: 22, min_temp: 7, max_temp: 30, supported_features: 1 }),
    "climate.demo_split": E("demo_living", "off", { friendly_name: t("Klima"), hvac_modes: ["off", "heat", "cool"], hvac_action: "off", current_temperature: 21.4, temperature: 22, min_temp: 16, max_temp: 30, supported_features: 1 }),
    "climate.demo_kitchen_h": E("demo_kitchen", "heat", { friendly_name: t("Heizkörper"), hvac_modes: ["off", "heat"], hvac_action: "idle", current_temperature: 22.1, temperature: 21, min_temp: 7, max_temp: 30, target_temp_step: 0.5, supported_features: 385 }),
    "climate.demo_bath_h": E("demo_bath", "heat", { friendly_name: t("Heizkörper"), hvac_modes: ["off", "heat"], hvac_action: "heating", current_temperature: 23.4, temperature: 24, min_temp: 7, max_temp: 30, target_temp_step: 0.5, supported_features: 385 }),
    "sensor.demo_living_t": E("demo_living", "21.4", sens(t("Temperatur"), "temperature", "°C")), "sensor.demo_living_h": E("demo_living", "45", sens(t("Luftfeuchte"), "humidity", "%")),
    "binary_sensor.demo_living_m": E("demo_living", "on", bin(t("Bewegungsmelder"), "motion"), "m1"), "number.demo_hold": E("demo_living", "120", { friendly_name: t("Nachlauf"), min: 10, max: 600, step: 10, unit_of_measurement: "s" }, "m1"),
    "switch.demo_living_guard": E("demo_living", "off", { friendly_name: t("Melder Sperre"), demo_guard: true }), "media_player.demo_speaker": E("demo_living", "playing", { friendly_name: t("Lautsprecher"), volume_level: 0.35, is_volume_muted: false, media_title: t("Abendmusik"), media_artist: t("Das Demohaus"), media_album_name: t("Leise Stunden"), media_duration: 254, media_position: 61, media_position_updated_at: new Date().toISOString(), ...MASS, entity_picture: art(0) }, "a1"), "button.demo_favorite": E("demo_living", "", { friendly_name: t("Zu den Favoriten") }, "a1"),
    "media_player.demo_kitchen": E("demo_kitchen", "idle", { friendly_name: t("Küchenradio"), volume_level: 0.25, is_volume_muted: false, ...MASS, group_members: [] }, "a2"), "media_player.demo_bath": E("demo_bath", "idle", { friendly_name: t("Badlautsprecher"), volume_level: 0.4, is_volume_muted: false, ...MASS, group_members: [] }, "a3"),
    "media_player.demo_tv": E("demo_living", "on", { friendly_name: t("Fernseher"), device_class: "tv", volume_level: 0.18, is_volume_muted: false, source: "Streaming", source_list: ["TV", "Streaming", "HDMI 1", t("Konsole")], sound_mode: "Film", sound_mode_list: ["Standard", "Film", t("Musik")], supported_features: 4 + 8 + 128 + 256 + 1024 + 2048 + 65536 }, "a4"),
    "media_player.demo_stick": E("demo_living", "playing", { friendly_name: t("Fernseher"), device_class: "tv", app_name: "Streaming", media_content_type: "movie", media_title: t("Der Leuchtturm am Ende"), media_duration: 6840, media_position: 2460, media_position_updated_at: new Date().toISOString(), entity_picture: art(5, true), supported_features: 1 + 2 + 128 + 256 + 16384 }, "a5"), "remote.demo_stick": E("demo_living", "on", { friendly_name: t("Fernbedienung") }, "a5"),
    "todo.demo": E(null as any, "2", { friendly_name: t("Aufgaben") }), "calendar.demo_family": E(null as any, "off", { friendly_name: t("Familie"), supported_features: 7 }), "calendar.demo_work": E(null as any, "off", { friendly_name: t("Arbeit"), supported_features: 1 }), "calendar.demo_days": E(null as any, "on", { friendly_name: t("Feiertage") }), "calendar.demo_waste": E(null as any, "off", { friendly_name: t("Abfall") }),
    "weather.demo": E(null as any, "rainy", { friendly_name: t("Wetter"), temperature: 7.4, apparent_temperature: 5.1, humidity: 84, cloud_coverage: 92, wind_speed: 22, wind_bearing: 230, pressure: 1008, dew_point: 5, uv_index: 1, temperature_unit: "°C", wind_speed_unit: "km/h", pressure_unit: "hPa", precipitation_unit: "mm", supported_features: 3 }),
    "fan.demo_fan": E("demo_living", "off", { friendly_name: t("Ventilator"), percentage: 0, percentage_step: 16.7, supported_features: 49 }), "scene.demo_evening": E("demo_living", "", { friendly_name: t("Abend"), icon: "mdi:weather-night" }), "scene.demo_reading": E("demo_living", "", { friendly_name: t("Lesen"), icon: "mdi:book-open-variant" }),
    "light.demo_kitchen": E("demo_kitchen", "on", lamp(t("Decke"), true, 3200, 115)), "cover.demo_shutter": E("demo_kitchen", "open", { friendly_name: t("Rollladen"), device_class: "shutter", supported_features: 15, current_position: 100 }),
    "sensor.demo_tv_p": E(null as any, "118", { ...sens(t("Fernseher"), "power", "W"), state_class: "measurement" }), "sensor.demo_fridge_p": E(null as any, "64", { ...sens(t("Kühlschrank"), "power", "W"), state_class: "measurement" }), "sensor.demo_washer_p": E(null as any, "182", { ...sens(t("Waschmaschine"), "power", "W"), state_class: "measurement" }), "sensor.demo_phone": E(null as any, "82", { ...sens(t("Handy"), "battery", "%"), state_class: "measurement" }), "sensor.demo_backup": E(null as any, new Date(Date.now() - 41e5).toISOString(), { friendly_name: t("Letzte Sicherung"), device_class: "timestamp" }), "sensor.demo_key": E(null as any, t("Finger 1"), { friendly_name: t("Zuletzt geöffnet"), icon: "mdi:fingerprint" }),
    "sensor.demo_car_battery_level": E(null as any, "71", { ...sens(t("Akku"), "battery", "%"), state_class: "measurement" }, "car1"), "sensor.demo_car_fuel_level": E(null as any, "41", { friendly_name: "Tank", unit_of_measurement: "%", state_class: "measurement" }, "car1"), "sensor.demo_car_range_electric": E(null as any, "45", sens("Range electric", "distance", "km"), "car1"), "sensor.demo_car_range_fuel": E(null as any, "200", sens("Range fuel", "distance", "km"), "car1"), "sensor.demo_car_odometer": E(null as any, "62740", { ...sens("Odometer", "distance", "km"), state_class: "total_increasing" }, "car1"),
    "binary_sensor.demo_car_charging": E(null as any, "on", bin("Charging", "battery_charging"), "car1"), "binary_sensor.demo_car_plug": E(null as any, "on", bin("Plug", "plug"), "car1"), "sensor.demo_car_charging_power": E(null as any, "3.4", sens("Charging power", "power", "kW"), "car1"), "sensor.demo_car_charging_time_left": E(null as any, "164", sens("Charging time left", "duration", "min"), "car1"), "lock.demo_car_doors": E(null as any, "locked", { friendly_name: t("Auto") }, "car1"), "device_tracker.demo_car": E(null as any, "home", { friendly_name: t("Auto") }, "car1"), "sensor.demo_car_outside_temperature": E(null as any, "9", sens("Outside", "temperature", "°C"), "car1"), "sensor.demo_car_oil_level": E(null as any, "37", { friendly_name: "Oil level", unit_of_measurement: "%", state_class: "measurement" }, "car1"),
    ...Object.fromEntries(["front_left", "front_right", "rear_left", "rear_right"].flatMap((p) => [[`binary_sensor.demo_car_door_${p}`, E(null as any, "off", bin(`Door ${p}`, "door"), "car1")], [`binary_sensor.demo_car_window_${p}`, E(null as any, "off", bin(`Window ${p}`, "window"), "car1")]])), "binary_sensor.demo_car_trunk": E(null as any, "off", bin("Trunk", "door"), "car1"), "sensor.demo_car_oil_service_due": E(null as any, new Date(Date.now() - 20 * 864e5).toISOString(), sens("Oil service due", "timestamp", ""), "car1"), "sensor.demo_car_inspection_due": E(null as any, new Date(Date.now() + 253 * 864e5).toISOString(), sens("Inspection due", "timestamp", ""), "car1"),
    "sensor.demo_van_fuel": E(null as any, "37", sens("Fuel", "volume_storage", "L"), "car2"), "sensor.demo_van_range": E(null as any, "367", sens("Range", "distance", "km"), "car2"), "sensor.demo_van_odometer": E(null as any, "80090", sens("Odometer", "distance", "km"), "car2"), "sensor.demo_van_doors_locked": E(null as any, "secured", { friendly_name: "Doors lock" }, "car2"), "device_tracker.demo_van": E(null as any, "not_home", { friendly_name: t("Zweites Auto") }, "car2"), "binary_sensor.demo_van_roof": E(null as any, "off", bin("Convertible roof", "opening"), "car2"), "binary_sensor.demo_van_trunk": E(null as any, "off", bin("Trunk", "door"), "car2"), "binary_sensor.demo_van_door_front_left": E(null as any, "off", bin("Door front left", "door"), "car2"), "binary_sensor.demo_van_door_front_right": E(null as any, "off", bin("Door front right", "door"), "car2"),
    "sensor.demo_price": E(null as any, "34.2", { friendly_name: t("Strompreis"), unit_of_measurement: "ct/kWh", state_class: "measurement", icon: "mdi:cash" }), "sensor.demo_kitchen_t": E("demo_kitchen", "22.1", sens(t("Temperatur"), "temperature", "°C")), "sensor.demo_kitchen_h": E("demo_kitchen", "51", sens(t("Luftfeuchte"), "humidity", "%")), "binary_sensor.demo_kitchen_w": E("demo_kitchen", "on", bin(t("Fenster"), "window")),
    "switch.demo_kettle": E("demo_kitchen", "on", { friendly_name: t("Steckdose Theke"), device_class: "outlet" }, "p1"), "sensor.demo_kettle_p": E("demo_kitchen", "240", sens(t("Steckdose Theke"), "power", "W"), "p1"),
    "light.demo_bath": E("demo_bath", "off", { friendly_name: t("Decke"), supported_color_modes: ["onoff"] }), "sensor.demo_bath_t": E("demo_bath", "23.4", sens(t("Temperatur"), "temperature", "°C")), "sensor.demo_bath_h": E("demo_bath", "62", sens(t("Luftfeuchte"), "humidity", "%")),
    "light.demo_hall": E("demo_hall", "off", lamp(t("Decke"), false, 2700, 120)), "lock.demo_door": E("demo_hall", "locked", { friendly_name: t("Haustür") }), "binary_sensor.demo_hall_m": E("demo_hall", "off", bin(t("Bewegungsmelder"), "motion")), "switch.demo_hall_guard": E("demo_hall", "off", { friendly_name: t("Melder Sperre"), demo_guard: true }),
    "cover.demo_garage": E("demo_garage", "closed", { friendly_name: t("Garagentor"), device_class: "garage", supported_features: 15, current_position: 0 }),
    "climate.demo_ac": E("", "cool", { friendly_name: t("Klimaanlage"), hvac_modes: ["off", "cool", "heat", "dry", "fan_only", "auto"], hvac_action: "cooling", current_temperature: 24.5, temperature: 22, min_temp: 16, max_temp: 30, target_temp_step: 0.5, fan_mode: "auto", fan_modes: ["auto", "low", "medium", "high"], swing_mode: "off", swing_modes: ["off", "on"], preset_mode: "none", preset_modes: ["none", "eco"], supported_features: 441 }),
  };
};
export const DEMO_AREAS: Record<string, [string, string]> = { demo_living: ["Wohnzimmer", "mdi:sofa"], demo_kitchen: ["Küche", "mdi:stove"], demo_bath: ["Bad", "mdi:bathtub"], demo_hall: ["Flur", "mdi:door"], demo_garage: ["Garage", "mdi:garage"] };

class Demo {
  private real: any; private h: any; private states: Obj = {}; private entities: Obj = {}; private areas: Obj = {}; private devices: Obj = {}; private locks: Obj = {};
  private move = new Map<string, any>(); private timers = new Map<string, any>(); private lang = "";
  private plans: Record<string, Plan> = {}; private paused: Obj = {}; private house: Obj = { offset: 0, mode: "home", temps: { away: 18, night: 17, holiday: 16 } }; private therm: Obj = { demo_living: { entity_id: "climate.demo_heating", heat: ["climate.demo_floor"], assist: ["climate.demo_radiator", "climate.demo_split"], cool: ["climate.demo_split"], boost: 1.5, pause: true, windows: [] } }; private clock?: any; private last = -1;
  /** Erfundene Vorhersage: abends Regen, morgens noch einmal, danach freundlicher. */
  private get fore() {
    const h0 = new Date(); h0.setMinutes(0, 0, 0); const R = [0.2, 0.6, 1.1, 0.8, 0.3, 0, 0, 0, 0, 0.2, 0.7, 1.4, 1.8, 0.9, 0.4], C = ["rainy", "partlycloudy", "sunny", "sunny", "snowy", "rainy", "cloudy"];
    return { hourly: Array.from({ length: 48 }, (_, i) => ({ datetime: new Date(+h0 + i * 36e5).toISOString(), condition: R[i] ? "rainy" : "cloudy", temperature: +(6 + 3 * Math.sin((i + h0.getHours() - 9) / 3.82)).toFixed(1), precipitation: R[i] ?? 0, wind_speed: Math.round(16 + 8 * Math.sin(i / 5)), wind_bearing: (200 + i * 7) % 360, humidity: Math.round(78 + 14 * Math.cos(i / 4)) })), daily: C.map((c, i) => ({ datetime: new Date(+h0 + i * 864e5).toISOString(), condition: c, temperature: [9, 8, 6, 4, 3, 5, 7][i], templow: [3, 2, -1, -3, -2, 1, 2][i], precipitation: [3.2, 1, 0, 0, 2, 4.1, 0.8][i], wind_speed: [9, 17, 19, 32, 41, 21, 12][i], wind_bearing: 200 + i * 23, humidity: [93, 96, 71, 82, 79, 90, 74][i], uv_index: [0, 1, 1, 2, 1, 0, 1][i], precipitation_probability: [80, 45, 5, 5, 60, 90, 30][i] })) };
  }
  private mine: Obj[] = []; private queue = [0, 2, 3, 4, 5];
  /** Erfundene Termine rund um heute. */
  private get cal(): Record<string, Obj[]> {
    const T = new Date(), D = (n: number) => new Date(T.getFullYear(), T.getMonth(), T.getDate() + n), k = (n: number) => dkey(D(n)), at = (n: number, h: number, m = 0) => { const x = D(n); x.setHours(h, m); return x.toISOString(); }, E1 = (n: number, a: number, b: number, s: string, l?: string) => ({ start: { dateTime: at(n, a, a % 1 * 60) }, end: { dateTime: at(n, b) }, summary: t(s), location: l && t(l) }), A = (n: number, s: string, d = 1) => ({ start: { date: k(n) }, end: { date: k(n + d) }, summary: t(s) });
    const own = (id: string) => this.mine.filter((x) => x.cal === id), h = Math.min(21, T.getHours() + 2);
    return { "calendar.demo_family": [E1(0, h, h + 2, "Kochen mit Freunden und Spieleabend", "Zuhause"), E1(1, 15, 17, "Kaffee bei Oma"), E1(5, 18, 23, "Feier bei Freunden"), E1(9, 10, 12, "Schwimmen"), A(16, "Kurzurlaub", 4), E1(-6, 14, 16, "Schwimmen"), ...own("calendar.demo_family")], "calendar.demo_work": [E1(2, 8.5, 16, "Frühdienst"), E1(3, 8.5, 16, "Frühdienst"), E1(4, 10, 11, "Zahnarzt"), E1(7, 14, 21, "Spätdienst"), E1(-3, 8.5, 16, "Frühdienst"), E1(23, 9, 12, "Schulung"), ...own("calendar.demo_work")], "calendar.demo_days": [A(0, "Feiertag"), A(6, "Feiertag")], "calendar.demo_waste": [A(3, "Gelbe Tonne"), A(5, "Biotonne"), A(12, "Restmüll"), A(-4, "Biotonne"), A(19, "Biotonne")] };
  }
  private seed() {
    const all = [0, 1, 2, 3, 4, 5, 6], P = (id: string, kind: Plan["kind"], area: string, entities: string[], programs: Plan["programs"]) => (this.plans[id] = { id, kind, area, entities, enabled: true, programs });
    P("heat:demo_living", "heat", "demo_living", ["climate.demo_heating"], [{ days: [0, 1, 2, 3, 4], points: [{ t: 360, v: 22.5 }, { t: 510, v: 20 }, { t: 990, v: 22 }, { t: 1350, v: 17 }] }, { days: [5, 6], points: [{ t: 480, v: 22 }, { t: 1380, v: 17 }] }]);
    P("heat:demo_kitchen", "heat", "demo_kitchen", ["climate.demo_kitchen_h"], [{ days: all, points: [{ t: 360, v: 21 }, { t: 510, v: 19.5 }, { t: 1020, v: 21 }, { t: 1320, v: 17 }] }]);
    P("cover:demo_living", "cover", "demo_living", ["cover.demo_blind"], [{ days: all, points: [{ sun: "rise", o: 0, v: 100 }, { t: 690, v: 55, tilt: 50 }, { t: 900, v: 100 }, { sun: "set", o: 30, v: 0 }] }]);
    P("cover:demo_kitchen", "cover", "demo_kitchen", ["cover.demo_shutter"], [{ days: all, points: [{ sun: "rise", o: 0, v: 100 }, { sun: "set", o: 30, v: 0 }] }]);
    this.clock = setInterval(() => this.tick(), 20000);
  }
  private get sun() { return live.sun ?? { rise: 500, set: 990 }; }
  /** Das Demohaus schaltet seine Pläne selbst, solange die Seite offen ist. */
  private tick() { const m = nowMin(); if (m === this.last) return; this.last = m; for (const p of Object.values(this.plans)) if (stateOf(p, this.sun, this.paused[p.id], { states: this.states } as any)!.blocked === null && order(dayPoints(p, today()), this.sun).some((x) => minute(x, this.sun) === m)) this.run(p); this.h = undefined; this.done(); }
  private run(p: Plan) { const v = met({ states: this.states } as any, p) ? valueAt(p, today(), nowMin(), this.sun) : "off"; if (v === undefined) return; for (const id of p.entities) { if (p.kind === "heat") { if (v === "off") this.call("climate", "set_hvac_mode", { entity_id: id, hvac_mode: "off" }); else { if (this.states[id]?.state === "off") this.put(id, "heat"); this.call("climate", "set_temperature", { entity_id: id, temperature: this.house.mode === "home" ? v + this.house.offset : this.house.temps[this.house.mode] }); } } else if (p.kind === "cover") this.call("cover", "set_cover_position", { entity_id: id, position: v === "off" ? 0 : v }); else this.call("light", v ? "turn_on" : "turn_off", { entity_id: id, brightness_pct: v }); } }
  /** Dieselben Befehle wie an die Integration, nur im Browser. */
  private async ws(m: Obj): Promise<any> {
    if (m.type === "call_service" && m.domain === "music_assistant") {
      const d = m.service_data, q = this.queue, id = m.target?.entity_id, r = (x: any) => ({ response: x });
      if (m.service === "get_queue") { const l = q.map((i) => ({ queue_item_id: String(i), name: t(SONGS[i][0]), duration: SONGS[i][2], media_item: shelf("track")[i] })); return r({ [id]: { items: this.states[id].attributes.media_title ? l.length : 0, current_index: 0, queue_items: l.slice(d.offset ?? 0, (d.offset ?? 0) + (d.limit ?? 1)) } }); }
      if (m.service === "get_library") return r({ items: (d.order_by === "last_played_desc" ? shelf("album").reverse() : shelf(d.media_type)).slice(d.offset ?? 0, (d.offset ?? 0) + d.limit) });
      if (m.service === "search") { const w = d.name.toLowerCase(), f = (k: string) => (d.media_type && !d.media_type.includes(k) ? [] : shelf(k).filter((x) => `${x.name} ${x.artists.map((a) => a.name)}`.toLowerCase().includes(w)).slice(0, d.limit)); return r({ artists: f("artist"), albums: f("album"), tracks: f("track"), playlists: f("playlist"), radio: f("radio") }); }
    }
    if (m.type === "rondo/plans") { const P = { ...this.plans }; for (const id of m.remove ?? []) delete P[id]; for (const p of m.save ?? []) P[p.id] = structuredClone(p); this.plans = P; for (const p of m.save ?? []) if (p.kind === "heat" && p.enabled) this.run(p); }
    else if (m.type === "rondo/plan_state") { if (m.enabled !== undefined) { this.plans = { ...this.plans, [m.plan_id]: { ...this.plans[m.plan_id], enabled: m.enabled } }; delete this.paused[m.plan_id]; if (m.enabled && this.plans[m.plan_id].kind === "heat") this.run(this.plans[m.plan_id]); } if ("pause" in m) this.paused[m.plan_id] = m.pause; }
    else if (m.type === "rondo/house") { const { type, ...x } = m; this.house = { ...this.house, ...x, temps: { ...this.house.temps, ...x.temps } }; for (const p of Object.values(this.plans)) if (p.kind === "heat" && p.enabled) this.run(p); }
    else if (m.type === "rondo/thermostat") { const T = { ...this.therm }; if (m.config) T[m.area_id] = { ...m.config, entity_id: "climate.demo_heating" }; else delete T[m.area_id]; this.therm = T; this.put("climate.demo_heating", undefined, { members: m.config ? [...new Set([...m.config.heat, ...m.config.assist, ...m.config.cool])] : [] }); this.room(); }
    else if (m.type === "calendar/event/create") this.mine.push({ cal: m.entity_id, summary: m.event.summary, start: m.event.dtstart.includes("T") ? { dateTime: m.event.dtstart } : { date: m.event.dtstart }, end: m.event.dtend.includes("T") ? { dateTime: m.event.dtend } : { date: m.event.dtend } });
    else throw new Error("demo"); this.h = undefined; this.done();
  }
  /** Raumthermostat des Demohauses verteilt die Arbeit. */
  private room() {
    const s = this.states["climate.demo_heating"], c = this.therm.demo_living; if (!s || !c) return; const a = s.attributes, d = a.temperature - a.current_temperature, m = s.state, cool = m === "cool" || (m === "heat_cool" && d < -2), warm = m !== "off" && !cool, help = warm && d > c.boost;
    for (const id of a.members) { const on = cool ? c.cool.includes(id) : warm && (c.heat.includes(id) || (help && c.assist.includes(id))); this.put(id, on ? (cool ? "cool" : "heat") : "off", { temperature: a.temperature, hvac_action: !on ? "off" : cool ? (d < 0 ? "cooling" : "idle") : d > 0 ? "heating" : "idle" }); }
    this.put("climate.demo_heating", undefined, { helping: help, hvac_action: m === "off" ? "off" : cool ? (d < 0 ? "cooling" : "idle") : d > 0 ? "heating" : "idle" });
  }
  /** Sprache, Design und Formatierung kommen vom echten Home Assistant, Geräte und Aktionen nicht. */
  hass(real: Hass): Hass {
    const l = real?.locale?.language ?? "de"; if (!this.clock) this.seed();
    if (l !== this.lang) {
      this.lang = l;
      for (const [id, e] of Object.entries(build())) {
        const now = new Date().toISOString(), old = this.states[id];
        this.states[id] = { entity_id: id, state: old?.state ?? e.s, attributes: { ...e.a, ...(old?.attributes ?? {}), friendly_name: e.a.friendly_name }, last_changed: now, last_updated: now, context: { id: "demo" } };
        this.entities[id] = { entity_id: id, area_id: e.area || undefined, device_id: e.device, platform: "demo" }; if (e.device) this.devices[e.device] = { id: e.device, name: e.device === "car1" ? t("Auto") : e.device === "car2" ? t("Zweites Auto") : e.a.friendly_name, primary_config_entry: "demo", identifiers: [], connections: [] };
      }
      for (const [id, [n, icon]] of Object.entries(DEMO_AREAS)) this.areas[id] = { area_id: id, name: t(n), icon, floor_id: id === "demo_bath" ? "demo_1" : "demo_0" };
      this.h = undefined;
    }
    if (!this.h || this.real !== real) { this.real = real; this.h = { demo: true, sky: real.states, states: this.states, entities: this.entities, devices: this.devices, areas: this.areas, floors: { demo_0: { floor_id: "demo_0", name: t("Erdgeschoss"), level: 0 }, demo_1: { floor_id: "demo_1", name: t("Obergeschoss"), level: 1 } }, locks: this.locks, thermostats: this.therm, house: this.house, forecast: this.fore, events: this.cal, todos: { "todo.demo": [{ uid: "1", summary: t("Biotonne rausstellen"), status: "needs_action", due: dkey(new Date(Date.now() + 864e5)) }, { uid: "2", summary: t("Blumen gießen"), status: "needs_action" }] }, sun: this.sun, plans: Object.fromEntries(Object.entries(this.plans).map(([id, p]) => [id, { ...p, state: stateOf(p, this.sun, this.paused[id], { states: this.states } as any) }])), locale: real.locale, language: real.language, config: real.config, themes: real.themes, user: real.user, localize: real.localize, formatEntityState: real.formatEntityState, formatEntityAttributeValue: real.formatEntityAttributeValue, callService: (d: string, s: string, x: Obj) => this.call(d, s, x), callWS: (m: Obj) => this.ws(m) }; }
    return this.h;
  }
  private put(id: string, state?: string, a: Obj = {}) { const s = this.states[id]; if (!s) return; this.states = { ...this.states, [id]: { ...s, state: state ?? s.state, attributes: { ...s.attributes, ...a }, last_changed: new Date().toISOString() } }; this.h = undefined; }
  private done() { settings.ping(); }
  private drive(id: string, to: number) {
    clearInterval(this.move.get(id)); const tick = () => {
      const p = this.states[id].attributes.current_position, n = Math.abs(to - p) <= 4 ? to : p + Math.sign(to - p) * 4;
      this.put(id, n === to ? (to ? "open" : "closed") : to > p ? "opening" : "closing", { current_position: n }); if (n === to) { clearInterval(this.move.get(id)); this.move.delete(id); } this.done();
    };
    this.move.set(id, setInterval(tick, 180)); tick();
  }
  /** Gruppierte Lautsprecher spielen dasselbe. */
  private tuneAll(id: string, state: string, a: Obj) { const g: string[] = this.states[id].attributes.group_members ?? []; for (const m of g.length ? g : [id]) this.put(m, state, a); }
  private quiet(id: string, group: string[] = []) { this.put(id, "idle", { media_title: undefined, media_artist: undefined, media_album_name: undefined, media_duration: undefined, entity_picture: undefined, group_members: group }); }
  private heat(id: string) { const a = this.states[id].attributes, m = this.states[id].state, d = a.temperature - a.current_temperature; this.put(id, undefined, { hvac_action: m === "off" ? "off" : m === "dry" ? "drying" : m === "fan_only" ? "fan" : d > 0 && m !== "cool" ? "heating" : d < 0 && m !== "heat" ? "cooling" : "idle" }); }
  private async call(d: string, s: string, x: Obj = {}) {
    const ids = ([] as string[]).concat(x.entity_id ?? []);
    for (const id of ids) {
      const st = this.states[id], a = st?.attributes; if (!st) continue; const k = id.split(".")[0], on = st.state === "on";
      if (d === "rondo") {
        const lock = s === "lock"; clearTimeout(this.timers.get(id)); this.timers.delete(id); const L = { ...this.locks }; delete L[id];
        if (lock && (x.duration || x.until)) { const e = new Date(); if (x.duration) e.setSeconds(e.getSeconds() + x.duration); else { if (e.getHours() >= 6) e.setDate(e.getDate() + 1); e.setHours(6, 0, 0, 0); } L[id] = { until: e.toISOString() }; this.timers.set(id, setTimeout(() => this.call("rondo", "unlock", { entity_id: id }), +e - Date.now())); }
        this.locks = L; this.put(id, lock ? "on" : "off");
      } else if (k === "light") {
        const n = s === "turn_on" || (s === "toggle" && !on); if (!n) { this.put(id, "off", { brightness: undefined, color_mode: undefined, color_temp_kelvin: undefined, hs_color: undefined, rgb_color: undefined }); continue; }
        const hs = x.hs_color, rgb = hs && [0, 8, 4].map((q) => { const z = (q + hs[0] / 30) % 12, sa = hs[1] / 100; return Math.round(255 * (1 - sa / 2 - (sa / 2) * Math.max(-1, Math.min(z - 3, 9 - z, 1)))); });
        this.put(id, "on", { brightness: x.brightness_pct ? Math.round(x.brightness_pct * 2.55) : a.brightness ?? 180, ...(hs ? { color_mode: "hs", hs_color: hs, rgb_color: rgb, color_temp_kelvin: undefined } : x.color_temp_kelvin || !on ? { color_mode: a.supported_color_modes.includes("color_temp") ? "color_temp" : "onoff", color_temp_kelvin: a.supported_color_modes.includes("color_temp") ? x.color_temp_kelvin ?? 2700 : undefined, hs_color: undefined, rgb_color: undefined } : {}) });
      } else if (k === "cover") {
        if (s === "open_cover") this.drive(id, 100); else if (s === "close_cover") this.drive(id, 0); else if (s === "set_cover_position") this.drive(id, x.position);
        else if (s === "stop_cover") { clearInterval(this.move.get(id)); this.move.delete(id); this.put(id, a.current_position ? "open" : "closed"); }
        else if (/tilt/.test(s)) this.put(id, undefined, { current_tilt_position: s === "open_cover_tilt" ? 100 : s === "close_cover_tilt" ? 0 : x.tilt_position ?? a.current_tilt_position });
      } else if (k === "climate") {
        if (s === "set_temperature") this.put(id, undefined, { temperature: x.temperature }); else if (s === "set_hvac_mode") this.put(id, x.hvac_mode); else if (s === "turn_off") this.put(id, "off"); else if (s === "turn_on") this.put(id, a.hvac_modes[1]); else this.put(id, undefined, Object.fromEntries(Object.entries(x).filter(([q]) => q !== "entity_id")));
        if (id === "climate.demo_heating") this.room(); else this.heat(id);
      } else if (k === "lock") this.put(id, s === "lock" ? "locked" : "unlocked");
      else if (d === "music_assistant") {
        if (s === "transfer_queue") { const o = this.states[x.source_player]; this.put(id, o.state, { ...o.attributes, friendly_name: a.friendly_name, volume_level: a.volume_level, group_members: [] }); this.quiet(x.source_player); }
        else { const [, kind, n] = /demo:\/\/(\w+)\/(\d+)/.exec(x.media_id) ?? [], i = kind === "track" ? +n : (+n * 2 + 1) % SONGS.length; if (x.enqueue === "add") this.queue = [...this.queue, i]; else if (x.enqueue === "next") this.queue = [this.queue[0], i, ...this.queue.slice(1)]; else { this.queue = [i, ...SONGS.map((_, j) => j).filter((j) => j !== i)]; this.tuneAll(id, "playing", tune(i)); } }
      }
      else if (k === "media_player" && ["join", "unjoin", "clear_playlist", "shuffle_set", "repeat_set", "select_sound_mode"].includes(s)) {
        if (s === "join") { const g = [...new Set([id, ...(a.group_members ?? []), ...x.group_members])]; for (const m of g) { const z = this.states[m].attributes; this.put(m, st.state, { ...a, friendly_name: z.friendly_name, volume_level: z.volume_level, group_members: g }); } }
        else if (s === "unjoin") { const g = a.group_members.filter((m: string) => m !== id); this.quiet(id); for (const m of g) this.put(m, undefined, { group_members: g.length > 1 ? g : [] }); }
        else if (s === "clear_playlist") { this.queue = []; for (const m of a.group_members.length ? a.group_members : [id]) this.quiet(m, a.group_members); }
        else this.put(id, undefined, s === "shuffle_set" ? { shuffle: x.shuffle } : s === "repeat_set" ? { repeat: x.repeat } : { sound_mode: x.sound_mode });
      }
      else if (k === "media_player") {
        const at = { media_position_updated_at: new Date().toISOString(), media_position: st.state === "playing" ? Math.min(st.attributes.media_duration, st.attributes.media_position + (Date.now() - +new Date(st.attributes.media_position_updated_at)) / 1000) : st.attributes.media_position };
        if (s === "volume_set") this.put(id, undefined, { volume_level: x.volume_level }); else if (s === "volume_mute") this.put(id, undefined, { is_volume_muted: x.is_volume_muted }); else if (s === "select_source") this.put(id, undefined, { source: x.source }); else if (s === "media_seek") this.put(id, undefined, { ...at, media_position: x.seek_position }); else if (/track$/.test(s)) { this.queue = s === "media_next_track" ? [...this.queue.slice(1), ...this.queue.slice(0, 1)] : [...this.queue.slice(-1), ...this.queue.slice(0, -1)]; this.tuneAll(id, "playing", tune(this.queue[0] ?? 0)); }
        else if (id === "media_player.demo_tv") { this.put(id, s === "turn_off" ? "off" : "on"); if (s === "turn_off") this.put("media_player.demo_stick", "paused", at); }
        else this.tuneAll(id, s === "turn_off" ? "off" : s === "turn_on" ? "idle" : st.state === "playing" ? "paused" : "playing", st.attributes.media_title ? at : tune(0));
      }
      else if (k === "fan") { const p = s === "set_percentage" ? x.percentage : s === "turn_off" || (s === "toggle" && on) ? 0 : 50; this.put(id, p ? "on" : "off", { percentage: p }); }
      else if (k === "number") this.put(id, String(x.value));
      else if (k === "scene") { const e = id.endsWith("evening"); await this.call("light", "turn_on", { entity_id: "light.demo_sofa", brightness_pct: e ? 30 : 85, color_temp_kelvin: e ? 2200 : 3500 }); await this.call("light", e ? "turn_off" : "turn_on", { entity_id: "light.demo_table" }); }
      else if (k === "switch") { this.put(id, s === "turn_on" || (s === "toggle" && !on) ? "on" : "off"); if (id === "switch.demo_kettle") this.put("sensor.demo_kettle_p", this.states[id].state === "on" ? "240" : "0"); }
    }
    this.done();
  }
}
export const demo = new Demo();
