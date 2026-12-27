// Wer oder was hat geschaltet? Aus dem Logbuch von Home Assistant und aus dessen Datenbank, die die Rondo-Integration liest.
import { live } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { t } from "./i18n.ts";
import { settings } from "./settings.ts";
export type Kind = "user" | "motion" | "time" | "sun" | "plan" | "auto" | "script" | "voice" | "therm" | "window" | "button" | "device";
export interface Cause { t: number; id: string; s: string; v?: number; k: Kind; n: string; /** Kürzel eines Menschen */ i?: string; guess?: boolean; /** Helligkeit oder Farbe geändert */ c?: boolean; /** Der Bus weiß es genau, nicht mehr raten */ sure?: boolean }
export const LOOK: Record<Kind, [string, string, string]> = { user: ["mdi:account", "var(--ink)", "Jemand"], motion: ["mdi:motion-sensor", "var(--gr)", "Bewegung"], time: ["mdi:clock-outline", "var(--bl)", "Uhrzeit"], sun: ["mdi:weather-sunset", "var(--ye)", "Sonnenstand"], plan: ["mdi:calendar-clock", "var(--bl)", "Zeitplan"], auto: ["mdi:robot", "var(--pu)", "Automatisierung"], script: ["mdi:script-text", "var(--pu)", "Skript"], voice: ["mdi:microphone", "var(--te)", "Sprachbefehl"], therm: ["mdi:thermostat", "var(--or)", "Raumthermostat"], window: ["mdi:window-open-variant", "var(--re)", "Fenster oder Tür"], button: ["mdi:gesture-tap-button", "#d5d8df", "Taster"], device: ["mdi:help-circle-outline", "#a9adb6", "Taster oder Gerät selbst"] };
/** „Anna Beispiel“ wird AB, „Max“ wird MA. */
export const initials = (n: string) => { const w = n.trim().split(/[\s._-]+/).filter(Boolean); return ((w.length > 1 ? w[0][0] + w[w.length - 1][0] : (w[0] ?? "?").slice(0, 2)) || "?").toUpperCase(); };
const who = (h: Hass, id: string) => { const p = H.ofDom(h, "person").find((x) => H.attr(h, x).user_id === id); return p ? H.label(h, p) : h.user?.id === id ? h.user.name : undefined; };
/** Auslöser aus dem, was Home Assistant dazu gespeichert hat. */
export function classify(h: Hass, x: { user?: string; domain?: string; entity?: string; name?: string; source?: string; at?: string }): Pick<Cause, "k" | "n" | "i" | "sure"> {
  const src = (x.source ?? "").toLowerCase(), named = (k: Kind) => ({ k, n: x.name ? `${t(LOOK[k][2])} (${x.name})` : t(LOOK[k][2]) });
  if (x.user) { const n = who(h, x.user); return n ? { k: "user", n, i: initials(n) } : { k: "user", n: t("Anderer Benutzer") }; }
  // Vom KNX-Bus: Das Telegramm nennt seinen Absender
  const at = x.at ? `, KNX ${x.at}` : "";
  if (x.domain === "detector") return { k: "motion", n: t("Präsenzmelder") + at, sure: true }; if (x.domain === "button") return { k: "button", n: t("Taster") + at, sure: true };
  if (x.domain === "bus") return { k: "device", n: `${x.name || t("Gerät")}${at}`, sure: true }; if (x.domain === "home") return { k: "device", n: "Home Assistant", sure: true }; if (x.domain === "itself") return { k: "device", n: t("Gerät selbst"), sure: true };
  if (x.domain === "plan" || x.domain === "scheduler" || /^switch\.schedule_/.test(x.entity ?? "")) return { k: "plan", n: t(LOOK.plan[2]) };
  if (x.domain === "thermostat") return { k: "therm", n: t(LOOK.therm[2]) };
  if (["conversation", "assist_pipeline", "assist_satellite", "alexa", "google_assistant"].includes(x.domain ?? "")) return { k: "voice", n: t(LOOK.voice[2]) };
  if (x.domain === "script") return named("script");
  if (x.domain === "automation") { const id = src.match(/\b(binary_sensor|event|sensor|device_tracker|person)\.[a-z0-9_]+/)?.[0]; if (id && (H.isMotion(h, id) || (!h.states[id] && /motion|bewegung|occupancy|praesenz|presence/.test(id)))) return named("motion"); if (id && H.isWindow(h, id)) return named("window"); if (/\bsun|sunset|sunrise/.test(src)) return named("sun"); if (/^time|time pattern|calendar/.test(src)) return named("time"); return named("auto"); }
  return { k: "device", n: t(LOOK.device[2]) };
}
/** Eintrag des Logbuchs, nur wenn sich wirklich etwas geändert hat. */
export function fromLogbook(h: Hass, l: any[]): Cause[] {
  const last = new Map<string, string>(), out: Cause[] = [];
  for (const e of l) {
    const id = e.entity_id, s = e.state; if (!id || !s || ["unavailable", "unknown"].includes(s)) continue; const was = last.get(id); last.set(id, s); if (was === undefined || was === s) { if (!e.context_user_id && !e.context_domain) continue; }
    const direct = e.context_event_type === "call_service" ? undefined : e.context_domain ?? (e.context_entity_id && ["automation", "script"].includes(H.dom(e.context_entity_id)) ? H.dom(e.context_entity_id) : undefined);
    out.push({ t: e.when * 1000, id, s, ...classify(h, { user: e.context_user_id, domain: direct, entity: e.context_entity_id, name: e.context_name, source: e.context_source ?? e.context_message }) });
  }
  return out;
}
export const fromOwn = (h: Hass, id: string, l: any[]): Cause[] => l.map((c) => ({ t: c.t * 1000, id, s: c.s, v: c.v, c: c.c, ...classify(h, { user: c.u, domain: c.k === "user" ? undefined : c.k, entity: c.e, name: c.n, source: c.by, at: c.a }) }));
/** Mehrere Meldungen derselben Schaltung zählen einmal. Eine Gruppe und ihre Lampen melden sich fast gleichzeitig. */
export function join(l: Cause[]): Cause[] {
  const out: Cause[] = []; for (const c of [...l].sort((a, b) => a.t - b.t)) {
    const p = out.findLast((x) => c.t - x.t < 9e4 && (H.dom(c.id) === "cover" ? x.id === c.id : x.s === c.s) && (x.id === c.id || c.t - x.t < 4000 || (c.t - x.t < 15e3 && c.k !== "device" && c.k === x.k && c.n === x.n))); if (!p) { out.push({ ...c }); continue; }
    // Wer den Anstoß gab, zählt mehr als die Rückmeldung des Geräts
    if (p.k === "device" && c.k !== "device") Object.assign(p, { k: c.k, n: c.n, i: c.i, sure: c.sure }); else if (c.k !== "device" && (c.k !== p.k || c.n !== p.n)) { out.push({ ...c }); continue; } if (c.id === p.id) { p.s = c.s; if (c.v !== undefined) p.v = c.v; }
  }
  // Kurzes Aus und wieder An in derselben Sekunde ist nur der neu gestartete Melder
  return out.filter((c, i) => !(c.k === "device" && [out[i + 1], out[i - 1]].some((q) => q && q.id === c.id && q.k === "device" && q.s !== c.s && Math.abs(q.t - c.t) < 2500 && H.dom(c.id) === "light")));
}
type Span = [number, number];
/** Ohne Auskunft vom Bus: Leuchten schalten oft direkt über einen Melder, ohne dass Home Assistant davon weiß. Ging kurz davor ein Melder
 *  im Raum an, war es vermutlich er. Solange das Licht gesperrt ist, war es nie der Melder. */
export const infer = (l: Cause[], moves: Span[], locked: Span[] = []): Cause[] => l.map((c) => {
  if (c.k !== "device" || c.sure || locked.some(([a, b]) => a <= c.t && c.t < b)) return c; const as = (n: string): Cause => ({ ...c, k: "motion", n: t(n), guess: true });
  if (c.s === "on") return moves.some(([a]) => c.t - a > -1500 && c.t - a < 5000) ? as("vermutlich Bewegung") : c;
  // Nachlaufzeit: Der Melder ist seit kurzem still, dann geht das Licht aus
  return c.s === "off" && !moves.some(([a, b]) => a <= c.t && b > c.t) && moves.some(([, b]) => c.t - b >= 2e4 && c.t - b <= 3e5) ? as("vermutlich Melder, keine Bewegung mehr") : c;
});
/** Erfundene Auslöser für das Demohaus, passend zu dessen Verläufen. */
function sample(h: Hass, id: string, hours: number): Cause[] {
  const d = H.dom(id), seed = [...id].reduce((x, c) => x + c.charCodeAt(0), 0) % 7, out: Cause[] = [], P = (k: Kind, n = t(LOOK[k][2])) => ({ k, n, ...(k === "user" ? { i: initials(n) } : {}) }), max = P("user", "Max Muster"), anna = P("user", "Anna Beispiel");
  for (let day = Math.ceil(hours / 24); day >= 0; day--) { const at = (x: number) => { const q = new Date(); q.setHours(0, 0, 0, 0); return +q - day * 864e5 + x * 36e5; }, E: [number, string, number | undefined, any][] = d === "cover" ? [[7, "open", 100, P("plan")], [17.5, "closed", 0, P("sun")]] : d === "climate" ? [[6.5, "heat", 22, P("plan")], [8.2, "heat", 20, P("time")], [17 + seed / 4, "heat", 22, anna], [22.5, "heat", 20, P("plan")]] : [[6.5, "on", undefined, P("motion")], [8.2, "off", undefined, max], [17 + seed / 4, "on", undefined, seed % 2 ? anna : P("sun")], [22.5, "off", undefined, P("button")]]; for (const [x, s, v, w] of E) if (at(x) < Date.now() && at(x) > Date.now() - hours * 36e5) out.push({ t: at(x), id, s, v, ...w }); }
  return out;
}
class Causes extends EventTarget {
  private m = new Map<string, { at: number; l?: Cause[] }>();
  get(h: Hass, ids: string[], hours: number): Cause[] {
    const own = ids.filter((id) => ["light", "cover", "climate", "switch", "fan", "humidifier", "water_heater", "lock", "input_boolean"].includes(H.dom(id))); if (h.demo) return join(own.filter((id) => ["light", "cover", "climate", "switch"].includes(H.dom(id)) && !H.critical(h, id)).flatMap((id) => sample(h, id, hours))); if (!own.length) return [];
    const k = `${own.join()}|${hours}`, x = this.m.get(k); if (!x || Date.now() - x.at > 6e4) { this.m.set(k, { at: Date.now(), l: x?.l }); this.load(h, own, hours, k); } return x?.l ?? [];
  }
  private async load(h: Hass, ids: string[], hours: number, k: string) {
    // Das Logbuch kennt nur Wechsel des Zustands, die Datenbank auch neue Werte. Ohne Integration bleibt das Logbuch.
    const from = Date.now() - hours * 36e5, own = live.server ? await h.callWS({ type: "rondo/causes", entity_ids: ids, start: from / 1000 }).catch(() => undefined) : undefined;
    const l = own ? Object.entries<any[]>(own.changes).flatMap(([id, x]) => fromOwn(h, id, x)) : fromLogbook(h, (await h.callWS({ type: "logbook/get_events", start_time: new Date(from).toISOString(), entity_ids: ids }).catch(() => [])) ?? []);
    this.m.set(k, { at: Date.now(), l: join(l) }); if (this.m.size > 40) this.m.delete(this.m.keys().next().value!); this.dispatchEvent(new Event("change"));
  }
}
export const causes: Causes = ((globalThis as any).__rondoCauses ??= new Causes());
/** Was geändert wurde, in Worten. */
export function what(h: Hass, c: Cause, name = ""): string {
  const d = H.dom(c.id), w = d === "cover" ? (c.v !== undefined ? (settings.all.cover === "open" ? `${Math.round(c.v)} % ${t("offen")}` : `${Math.round(100 - c.v)} % ${t("zu")}`) : ["closed", "closing"].includes(c.s) ? t("Zu") : t("Auf")) : d === "climate" ? (c.s === "off" ? t("Aus") : c.v !== undefined ? `${t("Soll")} ${String(c.v).replace(".", ",")}°` : h.formatEntityState?.(h.states[c.id], c.s) ?? c.s) : d === "light" ? t(c.s === "off" ? "Aus" : c.c ? "Helligkeit oder Farbe" : "An") : c.s === "on" ? t("An") : c.s === "off" ? t("Aus") : h.formatEntityState?.(h.states[c.id], c.s) ?? c.s;
  return name ? `${name} ${w}` : w;
}
