// Alles, was gerade arbeitet: Haushaltsgeräte, 3D-Drucker, Sauger und ladende Autos. Hier steht nur die Erkennung, gezeichnet wird in jobs.ts.
import type { Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { car } from "./vehicle.ts";
import { num, t } from "./i18n.ts";
import { charge, euro, idsOf, press as tap, type Charge } from "./charge.ts";

export type Kind = "dish" | "wash" | "dry" | "oven" | "print" | "vac" | "mow" | "car" | "other";
export type Phase = "run" | "pause" | "wait" | "done" | "error" | "idle" | "gone";
export const KIND: Record<Kind, { n: string; i: string; c: string; r?: RegExp }> = {
  dish: { n: "Geschirrspüler", i: "mdi:dishwasher", c: "var(--bl)", r: /dish.?wash|geschirr|sp(ü|ue?)lm/i }, dry: { n: "Trockner", i: "mdi:tumble-dryer", c: "var(--or)", r: /dryer|trockner/i }, wash: { n: "Waschmaschine", i: "mdi:washing-machine", c: "var(--bl)", r: /wash|wasch/i },
  oven: { n: "Backofen", i: "mdi:stove", c: "var(--or)", r: /oven|ofen/i }, print: { n: "3D-Drucker", i: "mdi:printer-3d-nozzle", c: "var(--gr)", r: /print|druck/i }, vac: { n: "Sauger", i: "mdi:robot-vacuum", c: "var(--te)" }, mow: { n: "Mäher", i: "mdi:robot-mower", c: "var(--gr)" }, car: { n: "Auto", i: "mdi:car-electric", c: "var(--te)" }, other: { n: "Gerät", i: "mdi:progress-clock", c: "var(--bl)" } };
/** Zustände in einer Schreibweise, egal wie die Integration sie nennt. */
export const word = (s: unknown) => String(s ?? "").split(".").pop()!.toLowerCase().replace(/[^a-z]/g, "");
const BUSY = /^(run|running|inuse|printing|washing|rinsing|spinning|drying|cooking|heating|cleaning|busy|active|prepare|preparing|init|slicing|preheating|aborting)$/, READY = /^(finished|finish|programfinished|completed?|done|end)$/, HOLD = /^(pause|paused)$/, WAIT = /^(delayedstart|delaystart|delayed|scheduled|waitingtostart|programmed)$/, BAD = /^(failed|error|fault|failure|actionrequired|attention)$/;
export const phaseOf = (s: unknown): Phase => { const w = word(s); return !w || w === "unavailable" || w === "unknown" ? "gone" : BUSY.test(w) ? "run" : HOLD.test(w) ? "pause" : WAIT.test(w) ? "wait" : READY.test(w) ? "done" : BAD.test(w) ? "error" : "idle"; };
/** Kochfeld und Kaffeemaschine sind ständig „fertig“, darauf wartet niemand. */
const IGNORE = /hob\b|_hob_|kochfeld|cooktop|coffee|kaffee|drawer|schublade|hood|abzug/i;
type Role = "pct" | "left" | "end" | "start" | "step" | "prog" | "layer" | "layers" | "title" | "nozzle" | "bed" | "room" | "area" | "time" | "task" | "sub" | "bat" | "pause" | "resume" | "stop" | "startin";
export interface Source { key: string; kind: Kind; name: string; mains: string[]; doors: string[]; roles: Partial<Record<Role, string[]>>; ids: string[]; car?: Obj; /** Wallbox mit geplantem Laden */ ch?: Obj }

const gone = (s?: string) => !s || s === "unavailable" || s === "unknown";
/** Welche Aufgabe ein Sensor des Geräts hat. Zählt der Übersetzungsschlüssel der Integration, sonst die Kennung. */
function role(h: Hass, e: any, kind: Kind): Role | undefined {
  const id: string = e.entity_id, d = H.dom(id), a = H.attr(h, id), u = String(a.unit_of_measurement ?? ""), dc = a.device_class ?? "", k = `${e.translation_key ?? ""} ${id.split(".")[1]}`.toLowerCase(), key = String(e.translation_key ?? "");
  if (d === "button") return /pause|anhalten|pausieren/.test(k) ? "pause" : /resume|continue|fortsetzen/.test(k) ? "resume" : /(^|_| )(stop|cancel|abort)|abbrechen|stopp/.test(k) ? "stop" : undefined;
  if (d !== "sensor") return undefined;
  if (kind === "vac" || kind === "mow") return u === "%" && /cleaning_progress|reinigungsfortschritt|mowing_progress|^progress/.test(k) ? "pct" : /(^| |_)(cleaned_area|current_statistics_area|cleaning_area|gereinigte_flache)/.test(k) && !/total/.test(k) ? "area" : /current_room|aktueller_raum/.test(k) ? "room" : key === "task_status" || / .*_task_status$/.test(k) ? "task" : key === "state" ? "sub" : /(^| |_)(cleaning_time|current_statistics_time|reinigungszeit)/.test(k) && !/total/.test(k) ? "time" : dc === "battery" || (u === "%" && /battery_level/.test(k)) ? "bat" : undefined;
  const aside = /dry(ing)?_|trockn|filament|ams_|filter|download|reinig.*in|check_in|child|usage|gesamt.*(zeit|nutzung)|humidity|feucht|wi_?fi|wlan|signal|water|wasser|energy|energie|fan|lufter|consum|verbrauch|forecast|schatzung/;
  if (u === "%" && /progress|fortschritt|percent_complete|completion/.test(k) && !aside.test(k)) return "pct";
  if (/start_?in|delay|zeitvorwahl/.test(k) && dc === "duration") return "startin";
  if ((dc === "duration" || /^(s|min|h)$/.test(u)) && /remain|verbleib|rest|time_?left/.test(k) && !aside.test(k)) return "left";
  if (dc === "timestamp") return /end|finish|fertig|complet/.test(k) ? "end" : /start/.test(k) && !/delay/.test(k) ? "start" : undefined;
  if (/current_layer|aktuelle_schicht/.test(k)) return "layer"; if (/total_layer|gesamtzahl_der_schicht|layer_count/.test(k)) return "layers";
  if (dc === "temperature" && !/target|ziel|soll/.test(k)) return kind !== "print" ? undefined : /nozzle|extruder|hotend|duse/.test(k) && !/left|right|link|recht/.test(k) ? "nozzle" : /bed|bett/.test(k) ? "bed" : undefined;
  if (/subtask_name|job_name|current_file|name_der_aufgabe|print_job$|filename/.test(k)) return "title";
  if (/active_program|aktives_programm|selected_program_active|current_course/.test(k)) return "prog"; if (dc === "enum" && /phase|(^| |_)stage|arbeitsschritt|job_state/.test(k)) return "step"; return undefined;
}
const kindOf = (s: string): Kind => (["dish", "dry", "wash", "oven", "print"] as Kind[]).find((k) => KIND[k].r!.test(s)) ?? "other";
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
let memo: { l?: object; e?: object; d?: object; s: Source[] } = { s: [] };
/** Alle Geräte im Haus, die einen Auftrag abarbeiten können. */
export function sources(h: Hass): Source[] {
  const l = H.idsOf(h); if (memo.l === l && memo.e === h.entities && memo.d === h.devices) return memo.s; const out: (Source & { pf: string; dev: string })[] = [];
  const sibs = (dev: string) => H.ofDev(h, dev).filter((e) => h.states[e.entity_id]), dn = (d: string) => clean(h.devices?.[d]?.name_by_user ?? h.devices?.[d]?.name ?? ""), seen = new Set<string>();
  const add = (id: string, kind: Kind) => {
    const e = h.entities?.[id], dev = e?.device_id ?? id, roles: Source["roles"] = {}, all = e?.device_id ? sibs(dev) : []; for (const x of all) { const r = role(h, x, kind); if (r) (roles[r] ??= []).push(x.entity_id); }
    const doors = all.map((x) => x.entity_id).filter((x) => (H.dom(x) === "binary_sensor" && H.attr(h, x).device_class === "door") || (H.dom(x) === "sensor" && H.attr(h, x).device_class === "enum" && /(^|_)(door|tur)$/.test(x.split(".")[1])));
    return { key: id, kind, name: dn(dev) || clean(H.label(h, id)), mains: [id], doors, roles, ids: [id, ...doors, ...Object.values(roles).flat()], pf: e?.platform ?? "", dev };
  };
  for (const id of l) {
    const d = H.dom(id); if (h.entities?.[id]?.hidden) continue;
    if (d === "vacuum" || d === "lawn_mower") { out.push(add(id, d === "vacuum" ? "vac" : "mow")); continue; }
    if (d !== "sensor") continue; const o: unknown[] | undefined = H.attr(h, id).options; if (!Array.isArray(o)) continue;
    const w = o.map(word), dev = h.entities?.[id]?.device_id; if (h.entities?.[id]?.platform === "mobile_app" || !w.some((x) => BUSY.test(x)) || !dev || seen.has(dev) || IGNORE.test(`${id} ${dn(dev)}`) || sibs(dev).some((x) => ["vacuum", "lawn_mower"].includes(H.dom(x.entity_id)))) continue;
    const s = add(id, kindOf(`${id} ${dn(dev)} ${h.entities[id].translation_key ?? ""} ${h.devices?.[dev]?.model ?? ""} ${h.entities[id].platform ?? ""}`)); if (!(w.some((x) => READY.test(x)) || s.roles.end || s.roles.left) || !(s.roles.pct || s.roles.left || s.roles.end)) continue;
    // Hat das Gerät noch einen Sensor, der auch „fertig“ kennt, ist der der Hauptzustand und nicht der einzelne Arbeitsschritt.
    if (!w.some((x) => READY.test(x)) && sibs(dev).some((x) => { const q = H.attr(h, x.entity_id).options; if (x.hidden || x.entity_id === id || H.dom(x.entity_id) !== "sensor" || !Array.isArray(q)) return false; const v = q.map(word); return v.some((y) => BUSY.test(y)) && v.some((y) => READY.test(y)); })) continue;
    seen.add(dev); out.push(s);
  }
  // Melden mehrere Integrationen dasselbe Gerät, wird daraus eines. Zwei Geräte derselben Integration bleiben zwei.
  const res: typeof out = []; for (const s of out) {
    const twin = s.kind === "vac" || s.kind === "mow" || s.kind === "other" ? undefined : res.find((x) => x.kind === s.kind && !x.pf.split("|").includes(s.pf)); if (!twin) { res.push(s); continue; }
    twin.mains.push(...s.mains); twin.doors.push(...s.doors); twin.ids.push(...s.ids); twin.pf += "|" + s.pf; for (const [k, v] of Object.entries(s.roles) as [Role, string[]][]) (twin.roles[k] ??= []).push(...v);
  }
  for (const s of res) { const own = h.devices?.[s.dev]?.name_by_user; if (!own && KIND[s.kind].r && res.filter((x) => x.kind === s.kind).length === 1) s.name = t(KIND[s.kind].n); }
  for (const s of res) s.key = [...s.mains].sort()[0]; memo = { l, e: h.entities, d: h.devices, s: res }; return res;
}
/** Das freie Fenster des Dashboards, in dem dieses Gerät steckt. */
export function windowOf(h: Hass, s: Source, frees: Obj[]): string | undefined {
  const devs = s.car ? [s.car.device, ...(s.car.devices ?? [])] : s.mains.map((id) => h.entities?.[id]?.device_id).filter(Boolean), want = new Set<string>([...s.mains, ...devs, ...devs.flatMap((d: string) => (h.devices?.[d]?.identifiers ?? []).map((x: any[]) => String(x[1])))]);
  const has = (x: any): boolean => (typeof x === "string" ? want.has(x) : !!x && typeof x === "object" && Object.values(x).some(has)); return frees.filter((f) => f.kind === "window" && has(f.cards)).sort((a, b) => a.cards.length - b.cards.length)[0]?.id;
}
/** Autos kommen aus den Auto-Kacheln des Dashboards, dort ist schon geklärt, welche Geräte zusammengehören. */
/** Mit Wallbox: sie gehört zum gewählten Auto, sonst zum ersten, das sich laden lässt. */
export function chargeSources(h: Hass, tiles: Obj[], C: Obj): Source[] {
  const l = carSources(h, C.car && !tiles.some((x) => x.device === C.car) ? [...tiles, { device: C.car }] : tiles), i = C.car ? l.findIndex((s) => s.car!.device === C.car) : l.findIndex((s) => car(h, s.car!).drive !== "ice"), ids = idsOf(C);
  if (i < 0) return [...l, { key: `charge:${C.plug}`, kind: "car", name: t("Wallbox"), mains: [], doors: [], roles: {}, ids, ch: C }]; return l.map((s, k) => (k === i ? { ...s, ids: [...s.ids, ...ids], ch: C } : s));
}
export const carSources = (h: Hass, tiles: Obj[]): Source[] => tiles.filter((c) => c.device && (h.devices?.[c.device] || h.demo)).map((c) => ({ key: `car:${c.device}`, kind: "car", name: clean(c.name ?? h.devices?.[c.device]?.name_by_user ?? h.devices?.[c.device]?.name ?? t("Auto")), mains: [], doors: [], roles: {}, ids: [c.device, ...(c.devices ?? [])].flatMap((d) => H.ofDev(h, d).map((e) => e.entity_id)), car: c }));

export interface Act { k: "pause" | "resume" | "stop" | "home" | "go" | "end"; run: [string, string, Obj]; ask?: boolean }
export interface Job { key: string; kind: Kind; name: string; icon: string; c: string; ph: Phase; pct?: number; left?: number; end?: number; /** fertig seit */ at?: number; /** Zeile unter dem Namen */ text: string; rows: [string, string][]; acts: Act[]; id: string; ch?: Charge }
const REST: Phase = "idle", MS: Record<string, number> = { s: 1e3, sec: 1e3, min: 6e4, m: 6e4, h: 36e5, d: 864e5 };
export const span = (ms: number) => { const m = Math.max(1, Math.round(ms / 6e4)); return m < 60 ? `${m} ${t("Min.")}` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} ${t("Std.")}`; };
export const clock = (h: Hass, at: number) => { const x = Math.round(at / 6e4) * 6e4, tf = h.locale?.time_format; return new Date(x).toLocaleTimeString(h.locale?.language, { hour: "2-digit", minute: "2-digit", hour12: tf === "12" ? true : tf === "24" ? false : undefined }); };
const SUB: Record<string, string> = { returning: "Fährt zur Station", returningtowash: "Fährt zur Station", washing: "Wäscht den Mopp", selfcleaning: "Wäscht den Mopp", cleanaddwater: "Füllt Wasser nach", autoemptying: "Leert den Staubbehälter", emptying: "Leert den Staubbehälter", charging: "Lädt zwischendurch" };
/** Stand eines Geräts. `ended` ist das letzte Ende aus dem Verlauf, `seen` wann es jemand abgehakt hat. */
export function job(h: Hass, s: Source, now = Date.now(), ended?: number, seen?: number): Job {
  const K = KIND[s.kind], val = (r: Role) => s.roles[r]?.map((id) => h.states[id]).find((x) => x && !gone(x.state)), n = (r: Role) => { const v = parseFloat(val(r)?.state); return isNaN(v) ? undefined : v; }, ts = (r: Role) => { const v = Date.parse(val(r)?.state); return isNaN(v) ? undefined : v; }, dur = (r: Role) => { const x = val(r), v = parseFloat(x?.state); return isNaN(v) ? undefined : v * (MS[x.attributes.unit_of_measurement ?? "min"] ?? 6e4); }, say = (r: Role) => { const x = val(r); return x ? String(h.formatEntityState?.(x) ?? x.state) : undefined; }, cap = (v?: number) => (v === undefined ? undefined : Math.min(100, Math.max(0, v)));
  const o: Job = { key: s.key, kind: s.kind, name: s.name, icon: K.i, c: K.c, ph: REST, text: "", rows: [], acts: [], id: s.mains[0] ?? s.ids[0] }, until = (x: number) => { const d = new Date(x), a = new Date(now); return d.toDateString() === a.toDateString() ? clock(h, x) : `${x - now < 1728e5 && new Date(now + 864e5).toDateString() === d.toDateString() ? t("morgen") : d.toLocaleDateString(h.locale?.language, { weekday: "short" })} ${clock(h, x)}`; };
  const by = (x: number) => { const u = until(x), i = u.lastIndexOf(clock(h, x)); return `${u.slice(0, i)}${t("um")} ${u.slice(i)}`; };
  const press = (r: Role, k: Act["k"], ask = false) => { const id = s.roles[r]?.find((x) => h.states[x] && h.states[x].state !== "unavailable"); if (id) o.acts.push({ k, run: ["button", "press", { entity_id: id }], ask }); };
  const E = s.ch && charge(h, s.ch, s.car ? car(h, s.car) : undefined, now, by, until);
  if (s.ch && E) {
    const C = s.ch; o.ch = E; o.id = s.car && !E.other ? car(h, s.car).socId ?? C.plug : C.plug; o.c = E.other || (E.m === "run" && !E.own) ? "var(--or)" : ["skip", "off"].includes(E.m) ? "var(--mut)" : "var(--gr)"; if (E.other) { o.name = t("Wallbox"); o.icon = "mdi:ev-station"; }
    o.text = E.text; o.ph = E.m === "run" ? "run" : ["done", "full"].includes(E.m) ? "done" : "wait"; o.at = E.at; o.end = E.end; o.left = E.end ? E.end - now : undefined; o.pct = cap(E.soc);
    if (o.ph === "done" && ((seen && seen >= o.at!) || now - o.at! > 432e5)) { o.ph = "idle"; o.at = undefined; }
    if (E.m === "run") { if (E.kw) o.rows.push(["Leistung", `${num(E.kw)} kW`]); if (E.kwh !== undefined) o.rows.push(["Geladen", `${num(E.kwh)} kWh`]); if (E.cost !== undefined) o.rows.push(["Kosten bisher", `${t("ca.")} ${euro(h, E.cost)}`]); if (E.end) o.rows.push(["Fertig", until(E.end)]); }
    else if (E.q && E.m !== "skip" && E.m !== "off") { o.rows.push(["Start", until(E.q.from)]); if (E.q.to > E.q.from) o.rows.push(["Fertig", `${t("ca.")} ${until(E.q.to)}`]); if (E.q.ct !== undefined) o.rows.push(["Preis", `Ø ${num(E.q.ct)} ct`]); if (E.q.cost !== undefined) o.rows.push(["Kosten", `${t("ca.")} ${euro(h, E.q.cost)}`]); }
    if (E.go) o.acts.push({ k: "go", run: tap(h, C.go), ask: true }); if (E.stop) o.acts.push({ k: "end", run: tap(h, C.stop, true), ask: true }); return o;
  }
  if (!s.car && s.ch) { o.text = t("Nichts angesteckt"); return o; }
  if (s.car) {
    const c = car(h, s.car); o.id = c.socId ?? c.chargeId ?? o.id; o.ph = c.charging ? "run" : "idle"; o.pct = cap(c.soc); o.end = c.end; if (c.end) o.left = c.end - now; const goal = c.target && c.target < 100 ? `${num(c.target, 0)} %` : t("voll");
    o.text = c.charging ? `${t("Lädt auf")}${c.end ? `, ${goal} ${by(c.end)}` : c.kw ? ` ${t("mit")} ${num(c.kw)} kW` : ""}` : t(c.plugged ? "Eingesteckt" : "Nicht eingesteckt"); if (c.soc !== undefined) o.rows.push(["Ladestand", `${num(c.soc, 0)} %`]); if (c.charging && c.kw) o.rows.push(["Leistung", `${num(c.kw)} kW`]); if (c.end) o.rows.push(["Fertig", until(c.end)]); if (c.target) o.rows.push(["Ladeziel", `${num(c.target, 0)} %`]); if (c.range) o.rows.push(["Reichweite", `${num(c.range, 0)} km`]); return o;
  }
  if (s.kind === "vac" || s.kind === "mow") {
    const id = s.mains[0], st = h.states[id]?.state ?? "unavailable", task = word(val("task")?.state), sub = word(val("sub")?.state), busy = !!task && !/^(completed|none|idle|unknown|unavailable|finished)$/.test(task), base = ["docked", "idle"].includes(st), v = s.kind === "vac", a = val("area"), m2 = n("area"), room = say("room");
    // Zwischen zwei Räumen wäscht der Sauger den Mopp und meldet dabei „in der Station“. Solange der Auftrag läuft, arbeitet er weiter.
    o.ph = gone(st) ? "gone" : st === "error" ? "error" : st === "paused" || /paused/.test(task) ? "pause" : ["cleaning", "returning", "mowing"].includes(st) || (busy && base) ? "run" : "idle"; o.pct = ["run", "pause"].includes(o.ph) && st !== "returning" ? cap(n("pct")) : undefined;
    const where = [room, m2 !== undefined ? `${num(m2, 0)} ${a.attributes.unit_of_measurement ?? "m²"}` : ""].filter(Boolean).join(", "), extra = st === "returning" ? SUB.returning : base ? SUB[sub] : undefined;
    o.text = o.ph === "gone" ? t("Nicht erreichbar") : o.ph === "error" ? t("Braucht Hilfe") : o.ph === "pause" ? `${t("Angehalten")}${where ? `, ${where}` : ""}` : o.ph === "run" ? (extra ? t(extra) : where || t(v ? "Reinigt" : "Mäht")) : sub === "drying" ? t("Trocknet den Mopp") : base ? t("In der Station") : t("Bereit");
    if (o.ph === "run" || o.ph === "pause") { if (room) o.rows.push(["Raum", room]); if (m2 !== undefined) o.rows.push(["Fläche", `${num(m2, 0)} ${a.attributes.unit_of_measurement ?? "m²"}`]); const d = dur("time"); if (d) o.rows.push(["Dauer", span(d)]); }
    const bat = n("bat") ?? parseFloat(H.attr(h, id).battery_level); if (!isNaN(bat)) o.rows.push(["Akku", `${num(bat, 0)} %`]); const D = v ? "vacuum" : "lawn_mower", f = (bit: number) => !v || H.feat(h, id, bit), call = (k: Act["k"], x: string) => o.acts.push({ k, run: [D, x, { entity_id: id }] });
    if (o.ph === "run" && st !== "returning" && !base && f(4)) call("pause", "pause"); if (o.ph === "pause" && f(8192)) call("resume", v ? "start" : "start_mowing"); if (["run", "pause"].includes(o.ph) && st !== "returning" && !base && f(16)) call("home", v ? "return_to_base" : "dock"); return o;
  }
  // Mehrere Integrationen: es gilt, wer gerade am meisten weiß
  const P: Phase[] = ["error", "run", "pause", "wait", "done", "idle", "gone"], all = s.mains.map((id) => ({ id, p: phaseOf(h.states[id]?.state) })).sort((a, b) => P.indexOf(a.p) - P.indexOf(b.p)), top = all[0]; o.id = top.id; o.ph = top.p; const w = word(h.states[top.id]?.state), on = ["run", "pause"].includes(o.ph);
  const end = ts("end"), left = dur("left"), start = ts("start"), step = say("step"), prog = say("prog"), title = val("title")?.state, a = n("layer"), z = n("layers");
  if (on) { o.end = o.ph === "run" ? (end && end > now ? end : left ? now + left : undefined) : undefined; o.left = o.end ? o.end - now : left; o.pct = cap(n("pct")) ?? (start && o.end && o.end > start ? cap(((now - start) / (o.end - start)) * 100) : undefined); }
  const rest = o.left ? `${t("noch")} ${span(o.left)}` : "", layers = a !== undefined && z ? `${num(a, 0)} ${t("von")} ${num(z, 0)}` : "", early = /^(prepare|preparing|init|slicing|preheating)$/.test(w), si = dur("startin"), begin = si ? steady(s.key, now + si) : 0;
  if (o.ph === "done") o.at = Date.parse(h.states[top.id].last_changed) || now; else if (o.ph === "idle" && s.kind !== "print" && ended) o.at = ended;
  if (o.at && ((seen && seen >= o.at) || now - o.at > 432e5)) o.at = undefined; if (o.at) o.ph = "done"; else if (o.ph === "done") o.ph = "idle"; if (o.ph === "done") o.c = "var(--gr)"; if (o.ph === "error") o.c = "var(--re)";
  o.text = o.ph === "run" ? (early ? [t("Bereitet vor"), rest] : s.kind === "print" ? [layers ? `${t("Schicht")} ${layers}` : "", rest] : [rest, o.end ? `${t("fertig")} ${by(o.end)}` : ""]).filter(Boolean).join(", ") || t("Läuft gerade") : o.ph === "pause" ? [t("Angehalten"), rest].filter(Boolean).join(", ") : o.ph === "wait" ? (si ? `${t("Startet")} ${by(begin)}` : t("Startet später")) : o.ph === "error" ? t(w === "actionrequired" ? "Braucht Hilfe" : "Störung") : o.ph === "gone" ? t("Nicht erreichbar") : o.ph === "done" ? `${t("Fertig seit")} ${span(now - o.at!)}` : t("Bereit");
  if (on || o.ph === "wait") { if (s.kind === "print" && title) o.rows.push(["Auftrag", title]); if (prog) o.rows.push(["Programm", prog]); if (step && !/^(none|unknown)$/.test(word(val("step")?.state))) o.rows.push([s.kind === "print" ? "Schritt" : "Phase", step]); if (layers) o.rows.push(["Schicht", layers]); if (o.end) o.rows.push(["Fertig", until(o.end)]); if (si && o.ph === "wait") o.rows.push(["Start", until(begin)]); for (const [r, l] of [["nozzle", "Düse"], ["bed", "Druckbett"]] as [Role, string][]) { const v = n(r); if (v !== undefined) o.rows.push([l, `${num(v, 0)} ${val(r)!.attributes.unit_of_measurement}`]); } }
  if (o.ph === "run") press("pause", "pause"); if (o.ph === "pause") press("resume", "resume"); if (on) press("stop", "stop", true); return o;
}
export interface Row { s: string; t: number }
/** Wann das Gerät zuletzt fertig wurde. Eine neue Runde oder die Tür danach heißt: schon ausgeräumt. */
export function ended(rows: Row[], doors: Row[][], now: number): number | undefined {
  const l = [...rows].sort((a, b) => a.t - b.t), i = l.findLastIndex((x) => READY.test(word(x.s))); if (i < 0) return undefined; const at = l[i].t; if (now - at > 432e5 || l.slice(i + 1).some((x) => ["run", "pause", "wait"].includes(phaseOf(x.s)))) return undefined;
  for (const d of doors) { let was: string | undefined; for (const x of [...d].sort((a, b) => a.t - b.t)) { if (gone(x.s)) continue; if (was !== undefined && x.s !== was && x.t > at) return undefined; was = x.s; } } return at;
}
const ORDER: Phase[] = ["error", "run", "pause", "done", "wait", "idle", "gone"];
/** Was zuerst fertig wird, steht oben. */
export const sorted = (l: Job[]): Job[] => [...l].sort((a, b) => ORDER.indexOf(a.ph) - ORDER.indexOf(b.ph) || Math.round((a.left ?? 9e12) / 6e4) - Math.round((b.left ?? 9e12) / 6e4) || a.name.localeCompare(b.name));
/** Gemeldet wird nur die Restzeit bis zum Start. Schwankt die Uhrzeit daraus um eine Minute, bleibt die erste stehen. */
const begins = new Map<string, number>();
export const steady = (key: string, at: number) => { const old = begins.get(key); if (old !== undefined && Math.abs(old - at) < 9e4) return old; begins.set(key, at); return at; };
export const working = (j: Job) => !["idle", "gone"].includes(j.ph);
