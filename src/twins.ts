// Ein Gerät, viele Einträge: Fernseher, Lautsprecher und Streaming-Boxen erscheinen oft über mehrere Integrationen. Rondo macht daraus ein Gerät.
import { appOf, type App } from "./app.ts";
import { settings } from "./settings.ts";
import { areaOf, attr, dead, dom, feat, label, ofDev, ofDom, type Hass } from "./ha.ts";
const plain = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const plat = (h: Hass, id: string): string => h.entities?.[id]?.platform ?? "", devOf = (h: Hass, id: string) => h.devices?.[h.entities?.[id]?.device_id];
/** Je kleiner, desto eher führt dieser Eintrag das Gerät: erst das Gerät selbst, dann Zuspieler, zuletzt Apps. */
const RANK: Record<string, number> = { webostv: 0, samsungtv: 0, braviatv: 0, philips_js: 0, panasonic_viera: 0, vizio: 0, denonavr: 0, onkyo: 0, yamaha_musiccast: 0, apple_tv: 1, androidtv_remote: 1, roku: 1, sonos: 1, androidtv: 2, esphome: 3, heos: 4, cast: 5, music_assistant: 6, dlna_dmr: 7, plex: 9, jellyfin: 9, kodi: 3 };
/** Anzeigen für das Dashboard von Music Assistant spielen selbst nichts ab. */
const screen = (h: Hass, id: string) => plat(h, id) === "music_assistant" && /dashboard/i.test(devOf(h, id)?.model ?? "");
const rank = (h: Hass, id: string) => (screen(h, id) ? 20 : RANK[plat(h, id)] ?? 3);
interface Face { id: string; keys: string[]; name: string; full: string; model: string; area?: string; tail?: string; app?: string }
function face(h: Hass, id: string): Face {
  const d = devOf(h, id), n = label(h, id), keys = [...(d?.identifiers ?? []), ...(d?.connections ?? [])].map((x: any[]) => plain(x[1]).replace(/^(up|uuid|dashboardchromecast|dashboard)(?=[0-9a-f]{8})/, "")).filter((k) => k.length >= 8);
  const app = plat(h, id) === "plex" || plat(h, id) === "jellyfin" ? n.match(/ - ([^-()]+?)\)*\s*$/)?.[1] : undefined;
  return { id, keys, name: plain(n.replace(/^\[[^\]]*\]\s*/, "")), full: plain(n), model: plain(d?.model), area: areaOf(h, id) ?? undefined, tail: n.match(/\b([0-9a-f]{6})$/i)?.[1]?.toLowerCase(), app: app && plain(app) };
}
const mac = (k: string) => /^[0-9a-f]{12}$/.test(k);
/** Gleiche Kennung, abgeschnittene Kennung oder Netzwerkadressen, die am selben Gerät direkt aufeinander folgen. */
const kin = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 16 && (a.startsWith(b) || b.startsWith(a))) || (mac(a) && mac(b) && a.slice(0, 10) === b.slice(0, 10) && Math.abs(parseInt(a.slice(10), 16) - parseInt(b.slice(10), 16)) <= 2);
const strong = (a: Face, b: Face) => a.keys.some((x) => b.keys.some((y) => kin(x, y))) || (!!a.tail && b.keys.some((k) => mac(k) && k.endsWith(a.tail!))) || (!!b.tail && a.keys.some((k) => mac(k) && k.endsWith(b.tail!)));
const exact = (m: string) => m.length >= 5 && /\d/.test(m) && /[a-z]/.test(m);
const alike = (a: Face, b: Face) => (a.name === b.name || a.full === b.full) && ((!!a.area && a.area === b.area) || (exact(a.model) && exact(b.model) && (a.model.includes(b.model) || b.model.includes(a.model))));
export type Links = Record<string, string>;
/** Alle Mediaplayer nach Gerät geordnet. `links` sind die Angaben aus den Einstellungen: „apart“ trennt, eine Entität verbindet. */
export function families(h: Hass, links: Links = {}): string[][] {
  const F = ofDom(h, "media_player").filter((id) => !h.entities?.[id]?.hidden).map((id) => face(h, id)), up = new Map(F.map((f) => [f.id, f.id])), root = (x: string): string => { while (up.get(x) !== x) x = up.get(x)!; return x; }, tie = (a: string, b: string) => { if (up.has(a) && up.has(b)) up.set(root(a), root(b)); };
  const free = F.filter((f) => !links[f.id]);
  free.forEach((a, i) => free.slice(i + 1).forEach((b) => { if (!a.app && !b.app && (strong(a, b) || alike(a, b))) tie(a.id, b.id); }));
  // Eine Anzeige ohne passende Kennung und eine App gehören nur dann dazu, wenn der Name eindeutig ist
  for (const a of free) { const want = a.app ?? (screen(h, a.id) && !free.some((b) => b !== a && !screen(h, b.id) && strong(a, b)) ? a.name : undefined); if (!want) continue; const hit = new Set(free.filter((b) => b !== a && !b.app && !screen(h, b.id) && (b.name === want || b.full === want || (exact(b.model) && want.includes(b.model)))).map((b) => root(b.id))); if (hit.size === 1) tie(a.id, [...hit][0]); }
  for (const [a, b] of Object.entries(links)) if (b !== "apart") tie(a, b);
  const m = new Map<string, string[]>(); for (const f of F) { const r = root(f.id), l = m.get(r); if (l) l.push(f.id); else m.set(r, [f.id]); }
  return [...m.values()].map((l) => l.sort((a, b) => rank(h, a) - rank(h, b) || a.localeCompare(b)));
}
let memo: { e?: object; d?: object; l?: object; n: number; m: Map<string, string[]> } = { n: -1, m: new Map() };
function all(h: Hass): Map<string, string[]> {
  const links = settings.all.media_links ?? {}, n = ofDom(h, "media_player").length; if (memo.e === h.entities && memo.d === h.devices && memo.l === links && memo.n === n) return memo.m;
  return (memo = { e: h.entities, d: h.devices, l: links, n, m: new Map(families(h, links).flatMap((l) => l.map((id) => [id, l] as [string, string[]]))) }).m;
}
/** Alle Einträge desselben Geräts, der führende zuerst. */
export const family = (h: Hass, id: string): string[] => all(h).get(id) ?? [id];
/** Der Eintrag, unter dem das Gerät erscheint: der beste, der gerade erreichbar ist. */
export const lead = (h: Hass, id: string): string => { const l = family(h, id); return l.find((x) => !dead(h, x)) ?? l[0]; };
export const everyFamily = (h: Hass): string[][] => [...new Set(all(h).values())];
/** Aus vielen Einträgen je Gerät einer. */
export const single = (h: Hass, ids: string[]): string[] => [...new Set(ids.map((id) => lead(h, id)))];
export const isMass = (h: Hass, id: string) => (plat(h, id) === "music_assistant" || !!attr(h, id).mass_player_type) && !screen(h, id);

export interface Player { ids: string[]; id: string; name: string; area?: string; room?: string; /** läuft gerade */ now?: string; playing: boolean; on: boolean; gone: boolean; tv: boolean; film: boolean; title?: string; by?: string; album?: string; pic?: string; len: number; play?: string; prev?: string; next?: string; seek?: string; vol?: string; level?: number; step?: string; mute?: string; muted: boolean; power?: string; source?: string; sound?: string; remote?: string; mass?: string; group: string[]; /** App, aus der es kommt */ app?: App }
/** Ein Gerät mit allem, was seine Einträge zusammen können. Jede Aufgabe geht an den Eintrag, der sie beherrscht. */
export function player(h: Hass, id: string): Player {
  const ids = family(h, id), up = ids.filter((x) => !dead(h, x) && !screen(h, x)), S = (x: string) => h.states[x].state as string, F = (x: string, b: number) => feat(h, x, b), main = lead(h, id), run = (x: string) => ["playing", "buffering"].includes(S(x));
  const awake = (x: string) => !["off", "standby", "unknown"].includes(S(x)), tv = ids.some((x) => ["tv", "receiver"].includes(attr(h, x).device_class) && !screen(h, x)), own = up.find((x) => !isMass(h, x));
  // Ist der Fernseher aus, zählt ein angehaltener Film auf der Box nicht mehr
  const now = up.find((x) => run(x) && attr(h, x).media_title) ?? (tv && own && !awake(own) ? undefined : up.find((x) => S(x) === "paused" && attr(h, x).media_title)) ?? up.find(run), a = attr(h, now), order = now ? [now, ...up.filter((x) => x !== now)] : up, can = (b: number, f: (x: string) => boolean = () => true) => order.find((x) => F(x, b) && f(x));
  const pw = (b: number) => up.find((x) => F(x, b) && !isMass(h, x)) ?? up.find((x) => F(x, b)), on = !!now || (own && tv ? awake(own) : up.some(awake)), power = pw(on ? 256 : 128), mass = up.find((x) => isMass(h, x)), g: string[] = (mass && attr(h, mass).group_members) ?? [];
  const hears = (x: string) => awake(x) && typeof attr(h, x).volume_level === "number", vol = on ? can(4, hears) : undefined, step = on ? can(1024, awake) ?? vol : undefined, ctl = (b: number) => (now ? (F(now, b) ? now : undefined) : undefined), play = now && (F(now, 1) || F(now, 16384)) ? now : up.find((x) => isMass(h, x) && F(x, 16384)), kind = a.media_content_type;
  const list = (k: string, b: number) => (on ? up.find((x) => F(x, b) && attr(h, x)[k]?.length > 1 && !isMass(h, x)) : undefined), area = ids.map((x) => areaOf(h, x)).find(Boolean) ?? undefined, dev = ids.map((x) => h.entities?.[x]?.device_id).filter(Boolean);
  const app = on ? appOf(h, up, now) : undefined;
  return {
    ids, id: main, app, name: label(h, main).replace(/^\[[^\]]*\]\s*/, "").replace(/\s+[0-9a-f]{6}$/i, "").trim(), area, room: h.areas?.[area!]?.name, now, playing: !!now && run(now), on, gone: !up.length, tv, film: ["movie", "tvshow", "video", "episode", "channel"].includes(kind) || (tv && !!now && kind !== "music"),
    title: a.media_title || (now && run(now) ? app?.n : undefined), by: a.media_artist ?? a.media_series_title ?? a.media_channel, album: a.media_album_name, pic: a.entity_picture, len: +a.media_duration || 0,
    play, prev: ctl(16), next: ctl(32), seek: now && F(now, 2) && a.media_duration > 0 ? now : undefined, vol, level: vol ? Math.round(attr(h, vol).volume_level * 100) : undefined, step, mute: on ? can(8, awake) : undefined, muted: order.some((x) => attr(h, x).is_volume_muted === true), power,
    source: list("source_list", 2048), sound: list("sound_mode_list", 65536), remote: dev.flatMap((d) => ofDev(h, d)).map((e) => e.entity_id).find((e) => dom(e) === "remote" && !dead(h, e)), mass, group: g.length > 1 ? g : mass ? [mass] : [],
  };
}
/** Stelle im Titel in Sekunden, läuft zwischen zwei Meldungen weiter. */
export const spot = (h: Hass, id?: string): number => { const a = attr(h, id), p = +a.media_position || 0; return Math.min(+a.media_duration || p, h.states[id!]?.state === "playing" && a.media_position_updated_at ? p + Math.max(0, (Date.now() - +new Date(a.media_position_updated_at)) / 1000) : p); };
/** Was gerade irgendwo läuft, jede Gruppe einmal. Angehaltenes bleibt noch zehn Minuten stehen. */
export function playing(h: Hass): Player[] {
  const seen = new Set<string>(); return everyFamily(h).map((l) => player(h, l[0])).filter((p) => p.now && p.title && (p.playing || Date.now() - +new Date(h.states[p.now].last_changed) < 6e5)).sort((a, b) => +b.playing - +a.playing || b.group.length - a.group.length).filter((p) => { const k = p.group.length > 1 ? p.group : p.ids; if (k.some((x) => seen.has(x))) return false; k.forEach((x) => seen.add(x)); return true; });
}
