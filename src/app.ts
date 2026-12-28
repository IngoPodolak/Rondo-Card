// Welche App gerade spielt, damit sie auch ohne Titelbild erkennbar ist. Zeichen kommen aus dem Symbolsatz von Home Assistant, sonst steht das Kürzel der App.
import { attr, type Hass } from "./ha.ts";
export interface App { n: string; /** Farbe des Kreises */ c: string; i?: string; s?: string; /** Rondo kennt die App und kann ihr echtes Symbol holen */ k?: boolean }
const A: [RegExp, string, string, string, string?][] = [
  [/youtube.?(tv)?music/, "YouTube Music", "#e3262e", "mdi:play-circle-outline"], [/youtube/, "YouTube", "#e3262e", "mdi:youtube"], [/netflix/, "Netflix", "#c11119", "mdi:netflix"], [/spotify/, "Spotify", "#1a9c4a", "mdi:spotify"], [/plex/, "Plex", "#b87d06", "mdi:plex"], [/twitch/, "Twitch", "#7a42e0", "mdi:twitch"],
  [/kodi|xbmc/, "Kodi", "#1583ad", "mdi:kodi"], [/videolan|(^|\W)vlc/, "VLC", "#d9700b", "mdi:vlc"], [/hulu/, "Hulu", "#13934f", "mdi:hulu"], [/emby/, "Emby", "#3f8f38", "mdi:emby"], [/soundcloud/, "SoundCloud", "#d9560b", "mdi:soundcloud"], [/vimeo/, "Vimeo", "#1583b5", "mdi:vimeo"], [/pandora/, "Pandora", "#2a5fc4", "mdi:pandora"],
  [/steamlink|(^|\W)steam(\W|$)/, "Steam", "#2a475e", "mdi:steam"], [/apple.?tv|appletv/, "Apple TV", "#4a4c53", "mdi:apple"], [/apple.?music/, "Apple Music", "#d63a52", "mdi:apple"], [/disney/, "Disney+", "#1c3f94", "", "D+"], [/primevideo|prime.?video|amazonvideo|amazon\.avod/, "Prime Video", "#1577a8", "", "prime"], [/amazon.?music/, "Amazon Music", "#1577a8", "", "AM"],
  [/jellyfin/, "Jellyfin", "#6b52c4", "", "JF"], [/dazn/, "DAZN", "#4a4c53", "", "DAZN"], [/waipu/, "waipu.tv", "#2a5fc4", "", "waipu"], [/magenta.?tv/, "MagentaTV", "#cf1173", "", "MTV"], [/joyn|seventv/, "Joyn", "#7a42e0", "", "Joyn"], [/rtlplus|rtl\+|tvnow/, "RTL+", "#c4531a", "", "RTL+"], [/wowtv|(^|\W)wow(\W|$)/, "WOW", "#7a42e0", "", "WOW"], [/(^|\W)sky(\W|$)/, "Sky", "#2a5fc4", "", "Sky"],
  [/ardmediathek|ard.?mediathek|swr\.avp\.ard|(^|\W)ard(\W|$)/, "ARD Mediathek", "#1c3f94", "", "ARD"], [/zdf/, "ZDF", "#c4531a", "", "ZDF"], [/tv\.arte|(^|\W)arte(\W|$)/, "arte", "#c4531a", "", "arte"], [/crunchyroll/, "Crunchyroll", "#d9700b", "", "CR"], [/paramount/, "Paramount+", "#2a5fc4", "", "P+"], [/hbo|(^|\W)max(\W|$)/, "HBO Max", "#5a3fc4", "", "HBO"], [/deezer/, "Deezer", "#8a3fd1", "", "DZ"], [/tidal/, "TIDAL", "#4a4c53", "", "TI"], [/audible/, "Audible", "#d9700b", "", "AU"], [/tunein/, "TuneIn", "#1583ad", "", "TI"],
];
export const known = (s: unknown): App | undefined => { const w = String(s ?? "").toLowerCase(), f = w && A.find(([r]) => r.test(w)); return f ? { n: f[1], c: f[2], i: f[3] || undefined, s: f[4], k: !f[3] } : undefined; };
/** Namen, die nichts über den Inhalt sagen, und technische Kennungen wie „com.example.app“. */
const dull = (s: string) => !s || /^[a-z0-9_]+(\.[a-z0-9_]+)+$/i.test(s) || /music.?assistant|default media receiver|backdrop|launcher|airplay|bluetooth|hdmi|dlna/i.test(s);
const short = (n: string) => { const w = n.split(/[\s\-_.]+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : n.slice(0, 2)).toUpperCase(); };
/** Zuerst zählt der Eintrag, der gerade spielt, danach die übrigen Einträge desselben Geräts, solange sie an sind. */
export function appOf(h: Hass, ids: string[], now?: string): App | undefined {
  const one = (id?: string) => { const a = attr(h, id); return known(a.app_name) ?? known(a.app_id) ?? known(a.source); }, own = String(attr(h, now).app_name ?? "").trim();
  const hit = one(now); if (hit) return hit; if (!dull(own)) return { n: own, c: "#4a4c53", s: short(own) };
  for (const id of ids) if (id !== now && ["playing", "buffering", "paused", "on"].includes(h.states[id]?.state)) { const x = one(id); if (x) return x; }
  return undefined;
}
