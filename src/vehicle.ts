// Erkennt aus den Geräten einer oder mehrerer Integrationen ein Auto. Dieselben Regeln wie in der Home Connect Card.
import type { Obj } from "./config.ts";
import type { Hass } from "./ha.ts";
interface E { id: string; d: string; k: string; s: any; ok: boolean; dc: string; u: string }
const norm = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "_");
const entry = (h: Hass, x: any): E => { const s = h.states[x.entity_id], a = s?.attributes ?? {}; return { id: x.entity_id, d: x.entity_id.split(".")[0], k: norm(`${x.entity_id.split(".")[1]} ${x.translation_key ?? ""} ${a.friendly_name ?? ""}`), s, ok: !!s && !["unavailable", "unknown", ""].includes(s.state), dc: a.device_class ?? "", u: String(a.unit_of_measurement ?? "").trim() }; };
const of = (h: Hass, devices: string[]): E[] => Object.values<any>(h.entities ?? {}).filter((x) => devices.includes(x.device_id) && h.states[x.entity_id] && !x.hidden).map((x) => entry(h, x));
/** Geräte, die nach einem Auto aussehen. */
export function cars(h: Hass): string[] {
  const m = new Map<string, E[]>(); for (const x of Object.values<any>(h.entities ?? {})) if (x.device_id && h.states[x.entity_id]) { const l = m.get(x.device_id); const e = entry(h, x); if (l) l.push(e); else m.set(x.device_id, [e]); }
  return [...m].filter(([, l]) => { if (l.some((e) => ["vacuum", "lawn_mower"].includes(e.d))) return false; const n = (r: RegExp) => l.filter((e) => r.test(e.k)).length; return n(/odometer|mileage|kilometerstand|reichweite|_range|range_|fuel|kraftstoff|tankinhalt|tank_(level|primary)/) >= 1 && n(/odometer|mileage|kilometerstand|reichweite|range|fuel|kraftstoff|tankinhalt|tank_(level|primary)|state_of_charge|charging_connector|ladestatus|door|tur_|window|fenster|tire|reifen/) >= 3; }).map(([d]) => d);
}
const POS: [string, RegExp][] = [["vorn links", /front_?left|left_?front|vorne?_?links|links_?vorn|fahrerseite_vorn/], ["vorn rechts", /front_?right|right_?front|vorne?_?rechts|rechts_?vorn|beifahrerseite_vorn/], ["hinten links", /rear_?left|left_?(back|rear)|hinten_?links|links_?hinten|(?<!bei)fahrerseite_hinten/], ["hinten rechts", /rear_?right|right_?(back|rear)|hinten_?rechts|rechts_?hinten|beifahrerseite_hinten/]];
const pos = (k: string) => POS.find(([, r]) => r.test(k))?.[0];
export type Part = "door" | "window" | "trunk" | "hood" | "roof";
const part = (k: string): Part => (/trunk|tailgate|boot|kofferraum|heckklappe|liftgate|hatch/.test(k) ? "trunk" : /hood|bonnet|motorhaube|frunk/.test(k) ? "hood" : /roof|dach|cabrio|convertible/.test(k) ? "roof" : /window|fenster/.test(k) ? "window" : "door");
export interface Service { kind: "oil" | "check" | "insp" | "gen"; days?: number; date?: number; km?: number; due: boolean; soon: boolean; id: string }
export interface Tile { n: string; v: string; id: string; i: string; c: string }
export interface Car {
  soc?: number; socId?: string; fuel?: number; fuelId?: string; litres?: number; ev?: number; gas?: number; range?: number; drive: "ev" | "phev" | "ice"; odo?: number; odoId?: string;
  charging: boolean; plugged: boolean; kw?: number; end?: number; target?: number; chargeId?: string; sw?: { id: string; on: boolean };
  lock?: { id: string; ctl: boolean; locked?: boolean; since?: string }; opens: { part: Part; pos?: string; open: boolean; id: string }[]; climate?: { id: string; on: boolean }; climateOn: boolean; moving: boolean;
  at?: { id: string; s: string; since?: string }; pic?: string; outside?: Tile; tiles: { k: string; v: number; u: string; id: string }[]; service: Service[]; ids: string[];
}
const cap = (v: number) => Math.min(100, Math.max(0, v));
export function car(h: Hass, c: Obj): Car {
  const L = of(h, [c.device, ...(c.devices ?? [])].filter(Boolean)), used = new Set<string>(), now = Date.now();
  const pick = (f: (e: E) => boolean): E | undefined => { for (const p of [true, false]) { const e = L.find((x) => !used.has(x.id) && (!p || x.ok) && f(x)); if (e) { used.add(e.id); return e; } } return undefined; }, all = (f: (e: E) => boolean) => { const r = L.filter((x) => !used.has(x.id) && f(x)); r.forEach((x) => used.add(x.id)); return r; };
  const S = (e: E) => e.d === "sensor", B = (e: E) => e.d === "binary_sensor", pct = (e: E) => e.u === "%", far = (e: E) => e.dc === "distance" || /^(km|mi|m)$/i.test(e.u), val = (e?: E) => { const v = parseFloat(e?.s?.state); return e?.ok && !isNaN(v) ? v : undefined; }, km = (e?: E) => { const v = val(e), u = e?.u.toLowerCase(); return v === undefined ? undefined : u === "m" ? v / 1000 : u === "mi" ? v * 1.609344 : v; }, ts = (e?: E) => { const v = e?.ok ? Date.parse(e.s.state) : NaN; return isNaN(v) ? undefined : v; };
  const AUX = /12_?v|starter|boardnet|bordnetz|aux|phone|handy|key|schlussel|tracker|voltage|spannung|health|gesundheit|range|reichweite|soll|target|ziel|limit|minimum|nachladung/, NOT = /at_?100|max|full|voll|adblue|prognose|forecast|wahrend|during|threshold|schwell/;
  const soc = pick((e) => S(e) && pct(e) && (e.dc === "battery" || /soc|state_of_charge|ladezustand|ladestand|akku|battery_level|batteriestand|charge_level|hv_?batt/.test(e.k)) && !AUX.test(e.k)), fuel = pick((e) => S(e) && pct(e) && /fuel|kraftstoff|tank|benzin|diesel|petrol|gasoline/.test(e.k) && !/range|reichweite|adblue|water|wasser|consum|verbrauch/.test(e.k)), lit = fuel ? undefined : pick((e) => S(e) && (e.dc === "volume_storage" || /^l$/i.test(e.u)) && /fuel|kraftstoff|tank/.test(e.k));
  const R = (r: RegExp, no?: RegExp) => pick((e) => S(e) && far(e) && /range|reichweite/.test(e.k) && r.test(e.k) && !NOT.test(e.k) && !no?.test(e.k)), rE = R(/electric|elektr|_ev|ev_|battery|batter|akku|secondary|hv_/), rF = R(/fuel|gas|gazoline|petrol|benzin|diesel|combust|verbrenn|primary|tank|engine/, /secondary|electric|elektr/), rT = R(/./);
  const o: Car = { soc: val(soc), socId: soc?.id, fuel: val(fuel), fuelId: (fuel ?? lit)?.id, litres: val(lit), ev: km(rE), gas: km(rF), drive: "ice", charging: false, plugged: false, opens: [], climateOn: false, moving: false, tiles: [], service: [], ids: L.map((e) => e.id) };
  if (o.fuel === undefined && o.litres !== undefined && +c.tank_size > 0) o.fuel = cap((o.litres / +c.tank_size) * 100);
  const E1 = o.soc !== undefined || o.ev !== undefined, F1 = !!fuel || !!lit || o.gas !== undefined; o.drive = E1 && F1 ? "phev" : E1 ? "ev" : "ice"; const t0 = km(rT); if (o.drive === "ev") o.ev ??= t0; if (o.drive === "ice") o.gas ??= t0; o.range = o.drive === "phev" ? t0 ?? (o.ev !== undefined && o.gas !== undefined ? o.ev + o.gas : o.ev ?? o.gas) : o.ev ?? o.gas ?? t0;
  const od = pick((e) => S(e) && /odometer|mileage|kilometerstand|km_?stand|odo_|total_?distance|gesamtkilometer/.test(e.k)); o.odo = km(od); o.odoId = od?.id;
  // Laden
  const cb = pick((e) => B(e) && (e.dc === "battery_charging" || (/charging|ladestatus|ladevorgang/.test(e.k) && !/cable|kabel|plug|stecker|connector|flap|klappe/.test(e.k)))), cs = pick((e) => S(e) && /charging_?(state|status)|charge_?state|ladestatus|ladevorgang/.test(e.k) && !/type|art|mode|modus|connector/.test(e.k) && !e.dc.includes("timestamp") && !e.u);
  o.charging = cb?.ok ? cb.s.state === "on" : cs?.ok ? /^(charging|laden|ladt|in_?progress|active|on|true|charge|fast_?charging|ac|dc)$/i.test(cs.s.state) : false; o.chargeId = (cb ?? cs)?.id;
  const pb = pick((e) => B(e) && (e.dc === "plug" || /plug|stecker|cable_?connected|kabel/.test(e.k))), ps = pick((e) => S(e) && /connector_?state|plug_?state|steckerstatus/.test(e.k)); o.plugged = pb?.ok ? pb.s.state === "on" : ps?.ok ? /connected|plugged|verbunden|station|locked/i.test(ps.s.state) && !/disconn|unplug|getrennt|^not/i.test(ps.s.state) : o.charging;
  const w = pick((e) => S(e) && (e.dc === "power" || /^k?w$/i.test(e.u)) && /charg|lade/.test(e.k)), wv = val(w); if (wv !== undefined) o.kw = w!.u.toLowerCase() === "w" ? wv / 1000 : wv;
  const le = pick((e) => S(e) && e.dc === "duration" && /charg|lade/.test(e.k) && /left|remain|rest|verbleib|time|dauer|zeit/.test(e.k)), lv = val(le), ee = pick((e) => S(e) && e.dc === "timestamp" && /charg|lade/.test(e.k) && /estimat|complet|end|finish|reached|fertig|ende/.test(e.k)), et = ts(ee); if (o.charging) o.end = et && et > now ? et : lv ? now + lv * ({ s: 1e3, min: 6e4, h: 36e5 } as Obj)[le!.u] : undefined;
  o.target = val(pick((e) => ["sensor", "number"].includes(e.d) && pct(e) && /target|soll|ziel|limit|max_?soc/.test(e.k) && /charg|lade|soc|batter|akku|zustand/.test(e.k)));
  const sw = pick((e) => e.d === "switch" && e.ok && /charg|lade/.test(e.k) && !/limit|port|flap|klappe|plug|stecker|socket/.test(e.k)); if (sw) o.sw = { id: sw.id, on: sw.s.state === "on" };
  // Schloss: ein echtes Schloss lässt sich bedienen, sonst zeigt Rondo nur den Zustand
  const lk = pick((e) => e.d === "lock" && !/charg|port|flap|klappe|cable|kabel/.test(e.k)), one = all((e) => B(e) && e.dc === "lock"), main = one.find((e) => !pos(e.k) && part(e.k) === "door" && !/charg|flap|klappe|tank|fuel/.test(e.k)), ls = pick((e) => S(e) && /lock|verriegel|zustand_der_turen|status_der_turen|doors_?locked/.test(e.k) && !pos(e.k));
  if (lk) o.lock = { id: lk.id, ctl: lk.ok, locked: lk.ok ? lk.s.state === "locked" : undefined, since: lk.s.last_changed }; else if (main) o.lock = { id: main.id, ctl: false, locked: main.ok ? main.s.state === "off" : undefined, since: main.s.last_changed }; else if (ls) { const v = norm(ls.s.state); o.lock = { id: ls.id, ctl: false, since: ls.s.last_changed, locked: /^(secured|locked|lock|verriegelt|closed_?locked|double_?locked|true)$/.test(v) ? true : /unlock|entriegelt|open|selective|false/.test(v) ? false : undefined }; }
  // Türen, Fenster, Klappen, Dach
  const add = (e: E, p: Part, open: boolean) => { if (e.ok) o.opens.push({ part: p, pos: pos(e.k), open, id: e.id }); };
  all((e) => B(e) && ["door", "opening", "window", "garage_door"].includes(e.dc) && !/charg|lade|flap|tank|port/.test(e.k)).forEach((e) => add(e, e.dc === "window" ? "window" : part(e.k), e.s.state === "on"));
  all((e) => S(e) && /window|fenster|roof|dach/.test(e.k) && !e.u && /^(open|closed|intermediate|tilt|ajar|geoffnet|geschlossen)/i.test(norm(e.s.state))).forEach((e) => add(e, part(e.k), /^(open|intermediate|tilt|ajar|geoffnet)/.test(norm(e.s.state))));
  const cl = pick((e) => e.d === "climate" && e.ok), hs = cl ? undefined : pick((e) => e.d === "switch" && e.ok && /climat|klima|preheat|standheiz|vorklima|precondition|aircon|hvac/.test(e.k)), st = pick((e) => S(e) && /climati[sz]ation_?(state|status)|klimatisierung|climate_?state/.test(e.k)); o.climateOn = cl ? cl.s.state !== "off" : hs ? hs.s.state === "on" : st?.ok ? !/^(off|aus|inactive|idle|false|none)$/i.test(st.s.state) : false; if (cl ?? hs) o.climate = { id: (cl ?? hs)!.id, on: o.climateOn };
  const tr = pick((e) => e.d === "device_tracker" && e.ok); if (tr) o.at = { id: tr.id, s: tr.s.state, since: tr.s.last_changed };
  const mv = pick((e) => B(e) && e.ok && (e.dc === "moving" || /driving|in_?motion|is_?moving|trip_?active|fahrt_?aktiv|fahrend/.test(e.k)) && !/mode|modus|assist/.test(e.k)); o.moving = mv?.s.state === "on";
  o.pic = c.picture ?? pick((e) => e.d === "image" && e.ok && !!e.s.attributes.entity_picture && !/qr|map|karte/.test(e.k))?.s.attributes.entity_picture;
  const T = (k: string, e?: E) => { const v = val(e); if (v !== undefined) o.tiles.push({ k, v, u: e!.u, id: e!.id }); };
  T("outside", pick((e) => S(e) && e.dc === "temperature" && /outside|aussen|ambient|exterior|outdoor/.test(e.k))); if (o.drive !== "ev") T("fuel", pick((e) => S(e) && /l\/100/i.test(e.u))); if (o.drive !== "ice") T("power", pick((e) => S(e) && /kwh\/100/i.test(e.u)));
  T("oil", pick((e) => S(e) && pct(e) && /oil|olstand|ol_?level|motorol/.test(e.k) && !/service|inspection|wechsel/.test(e.k))); const ty = all((e) => S(e) && (e.dc === "pressure" || /bar|psi|kpa/i.test(e.u)) && /tire|tyre|reifen|wheel|rad/.test(e.k)).filter((e) => val(e) !== undefined); if (ty.length) T("tire", ty.reduce((a, b) => (val(b)! < val(a)! ? b : a)));
  // Service
  const M = new Map<string, Service>();
  for (const e of all((x) => S(x) && x.ok && /inspection|inspektion|service|wartung|olwechsel|oil_|cbs|_hu_|tuv|abgas|vehicle_?check/.test(x.k) && !/threshold|schwellwert|anzahl|count|meldungen|condition_based|teleservice|verfugbarkeit|level|stand_/.test(x.k))) {
    const kind = /oil|olwechsel/.test(e.k) ? "oil" : /_hu_|tuv|abgas|vehicle_?check/.test(e.k) ? "check" : /inspection|inspektion/.test(e.k) ? "insp" : "gen", x = M.get(kind) ?? { kind, due: false, soon: false, id: e.id } as Service; M.set(kind, x);
    if (["timestamp", "date"].includes(e.dc)) { x.date = ts(e); x.id = e.id; } else if (e.dc === "duration" || e.u === "d") { const v = val(e); if (v !== undefined) x.date = now + v * ({ d: 864e5, h: 36e5, w: 6048e5, months: 2592e6 } as Obj)[e.u || "d"]; } else if (far(e) || /distanz|distance|km/.test(e.k)) x.km = val(e);
  }
  for (const x of M.values()) { if (x.date === undefined && x.km === undefined) continue; if (x.date !== undefined) x.days = Math.round((x.date - now) / 864e5); x.due = (x.days !== undefined && x.days <= 0) || (x.km !== undefined && x.km < 0); x.soon = !x.due && ((x.days ?? 99) <= 30 || (x.km ?? 9e9) <= 1000); o.service.push(x); }
  o.service.sort((a, b) => +b.due - +a.due || (a.days ?? 9e9) - (b.days ?? 9e9)); return o;
}
