// Mediaplayer: Kachel, Fenster mit Warteschlange, Bibliothek, Suche und Räumen, dazu die schmale Leiste für das ganze Haus.
import { LitElement, html, css, nothing } from "lit";
import { expand, live, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { iconOf } from "./auto.ts";
import { everyFamily, family, isMass, player, playing, spot, type Player } from "./twins.ts";
import { applyLook, settings } from "./settings.ts";
import { setLang, t } from "./i18n.ts";
import { colors, looks } from "./style.ts";
import { menuCss, openMenu } from "./menu.ts";
import { openWindow } from "./window.ts";

const fire = (el: EventTarget, type: string, detail: any) => el.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
const clamp = (v: number, a = 0, b = 100) => Math.min(b, Math.max(a, v));
export const time = (s: number) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), z = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${z}` : `${m}:${z}`; };
/** Einstellungen der Tasten und Icons je Art aus Music Assistant. */
const ICON: Record<string, string> = { playlist: "mdi:playlist-music", album: "mdi:album", artist: "mdi:account-music", track: "mdi:music-note", radio: "mdi:radio", podcast: "mdi:podcast", audiobook: "mdi:book-music" };
const KIND: [string, string, string][] = [["playlist", "Playlists", "playlists"], ["album", "Alben", "albums"], ["artist", "Interpreten", "artists"], ["track", "Titel", "tracks"], ["radio", "Radio", "radio"]];
/** Bilder aus dem Heimnetz lädt der Browser unterwegs nicht. Die Integration reicht sie weiter, die Adresse gilt nur kurz und nur für Bilder. */
class Covers extends EventTarget {
  private m = new Map<string, { u?: string; at: number }>(); private want = new Set<string>(); private tm: any;
  get(h: Hass, u?: string | null, px = 256): string | undefined {
    if (!u) return undefined; if (/\/imageproxy/.test(u)) u = u.replace(/([?&]size=)\d+/, `$1${px}`); if (!/^http:/.test(u) || (location.protocol === "http:" && !live.server)) return u; if (!live.server || h.demo) return undefined;
    const x = this.m.get(u); if (x && Date.now() - x.at < 3e6) return x.u; this.m.set(u, { u: x?.u, at: Date.now() }); this.want.add(u);
    this.tm ??= setTimeout(() => { const l = [...this.want]; this.want.clear(); this.tm = undefined; h.callWS({ type: "rondo/covers", urls: l }).then((r: Obj) => { for (const [k, v] of Object.entries(r)) this.m.set(k, { u: v, at: Date.now() }); if (this.m.size > 600) for (const k of [...this.m.keys()].slice(0, 200)) this.m.delete(k); this.dispatchEvent(new Event("change")); }, () => {}); }, 30);
    return x?.u;
  }
}
/** Echte App-Symbole holt die Integration einmalig aus dem App-Verzeichnis und behält sie. Bis dahin steht das Kürzel da. */
class Logos extends EventTarget {
  private m = new Map<string, { u?: string; at: number }>();
  get(h: Hass, n: string): string | undefined {
    if (!live.server || h.demo) return undefined; const x = this.m.get(n); if (x && (x.u || Date.now() - x.at < 36e5)) return x.u;
    this.m.set(n, { at: Date.now() }); h.callWS({ type: "rondo/logo", name: n }).then((r: Obj) => { if (!r?.icon) return; this.m.set(n, { u: r.icon, at: Date.now() }); this.dispatchEvent(new Event("change")); }, () => {}); return undefined;
  }
}
const logos: Logos = ((globalThis as any).__rondoLogos ??= new Logos());
const covers: Covers = ((globalThis as any).__rondoCovers ??= new Covers());
const bad = new Set<string>();
type Tab = "now" | "queue" | "lib" | "search";
interface Item { uri: string; name: string; media_type: string; image?: string | null; artists?: { name: string }[]; favorite?: boolean }
const artist = (x?: Obj) => (x?.artists ?? []).map((a: Obj) => a.name).join(", ");

export class RondoMedia extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, big: { type: Boolean, reflect: true }, edit: { type: Boolean }, preview: { type: Boolean }, expanded: { attribute: false }, _open: { state: true }, _tab: { state: true }, _rooms: { state: true }, _lib: { state: true }, _q: { state: true }, _kind: { state: true }, _hits: { state: true }, _que: { state: true }, _busy: { state: true }, _sure: { state: true }, _err: { state: true }, _fav: { state: true } };
  declare hass: Hass; declare config: Obj; declare big: boolean; declare edit: boolean; declare preview: boolean; declare expanded?: boolean; declare _open?: boolean; declare _tab: Tab; declare _rooms: boolean; declare _q: string; declare _kind: string; declare _busy: boolean; declare _sure: boolean; declare _err: string; declare _fav?: string;
  declare _lib: { kind: string; items: Item[]; more: boolean; last?: Item[] }; declare _hits?: Obj; declare _que?: { key: string; items: Obj[]; total: number };
  private tick: any; private tm: any; private hold: any; private late = false; private g?: { k: string; v: number; id: number; x: number; y: number; on: boolean }; private pend = new Map<string, { v: number; at: number }>(); private seq = 0;
  constructor() { super(); this._tab = "now"; this._rooms = this._busy = this._sure = false; this._q = this._err = ""; this._kind = ""; this._lib = { kind: "playlist", items: [], more: false }; }
  private upd = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); settings.addEventListener("change", this.upd); covers.addEventListener("change", this.upd); logos.addEventListener("change", this.upd); }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.upd); covers.removeEventListener("change", this.upd); logos.removeEventListener("change", this.upd); clearInterval(this.tick); this.tick = undefined; clearTimeout(this.tm); clearTimeout(this.hold); }
  private get bar() { return this.config?.kind === "playing"; }
  shouldUpdate(ch: Map<string, any>) {
    const h = this.hass, o = ch.get("hass"); if (!h || !this.config || !o || ch.size !== 1 || h.demo) return true; if ((["locale", "themes", "entities", "devices", "areas"] as const).some((k) => o[k] !== h[k])) return true;
    const l = H.changed(o, h); return this.bar || this.big ? l.some((id) => H.dom(id) === "media_player") : l.some((id) => family(h, this.config.entity).includes(id));
  }
  willUpdate(ch: Map<string, any>) { if (!this.hass) return; setLang(this.hass); applyLook(this, this.hass); if (ch.has("config") && ch.get("config")?.entity !== this.config?.entity) { this._que = undefined; this._tab = this.config.tab ?? "now"; this._rooms = !!this.config.rooms; } }
  updated() {
    const h = this.hass, c = this.config; if (!h || !c) return;
    if (this.bar) { const some = playing(h).length > 0 && this.isConnected; if (some && !this.tick) this.tick = setInterval(() => this.requestUpdate(), 30000); else if (!some) { clearInterval(this.tick); this.tick = undefined; } const off = !this.edit && !this.preview && !playing(h).length, host = (this.getRootNode() as ShadowRoot).host as HTMLElement; if (host && host.hidden !== off) { host.hidden = off; fire(host, "card-visibility-changed", { value: !off }); } return; }
    const p = player(h, c.entity), run = p.playing && p.len > 0 && this.isConnected; if (run && !this.tick) this.tick = setInterval(() => { if (!document.hidden) this.requestUpdate(); }, 1000); else if (!run && this.tick) { clearInterval(this.tick); this.tick = undefined; }
    if (!this.big || !p.mass) return; if (this._tab === "queue" && this._que?.key !== this.qkey(p)) this.queue(p); if (this._tab === "lib" && !this._lib.items.length && !this._busy && !this._err) this.library(p);
  }

  // ---------- Befehle ----------
  private call(s: string, id: string | undefined, d: Obj = {}) { if (this.edit || !id) return; navigator.vibrate?.(8); return this.hass.callService("media_player", s, { entity_id: id, ...d }); }
  private mass(s: string, id: string, d: Obj = {}) { if (this.edit) return; navigator.vibrate?.(8); return this.hass.callService("music_assistant", s, { entity_id: id, ...d }); }
  /** Aktionen von Music Assistant, die etwas zurückgeben. */
  private async ask(s: string, d: Obj, id?: string): Promise<any> { const r = await this.hass.callWS({ type: "call_service", domain: "music_assistant", service: s, service_data: d, ...(id ? { target: { entity_id: id } } : {}), return_response: true }); return r?.response; }
  private entry(p: Player) { const d = this.hass.devices?.[this.hass.entities?.[p.mass!]?.device_id]; return d?.primary_config_entry ?? d?.config_entries?.[0]; }
  private toggle(p: Player) { if (p.play) return this.call("media_play_pause", p.play); return this.call(p.on ? "turn_off" : "turn_on", p.power); }
  private qkey(p: Player) { return `${p.mass}|${p.title}|${H.attr(this.hass, p.mass).shuffle}`; }
  private async queue(p: Player) {
    const key = this.qkey(p), n = ++this.seq; this._que = { key, items: this._que?.items ?? [], total: this._que?.total ?? 0 };
    try { const a = (await this.ask("get_queue", {}, p.mass))?.[p.mass!] ?? {}, at = a.current_index == null ? 0 : a.current_index + 1, b = a.items > at ? (await this.ask("get_queue", { limit: 50, offset: at }, p.mass))?.[p.mass!] : undefined; if (n === this.seq) this._que = { key, items: b?.queue_items ?? [], total: Math.max(0, (a.items ?? 0) - at) }; }
    catch { if (n === this.seq) this._que = { key, items: [], total: 0 }; }
  }
  private async library(p: Player, more = false) {
    const L = this._lib, kind = L.kind, n = ++this.seq, id = this.entry(p); if (!id) return; this._busy = true; this._err = "";
    try {
      const get = (d: Obj) => this.ask("get_library", { config_entry_id: id, ...d }), r = await get({ media_type: kind, limit: 30, offset: more ? L.items.length : 0, order_by: "sort_name" }), last = more || L.last ? L.last : (await get({ media_type: "album", limit: 4, order_by: "last_played_desc" }).catch(() => undefined))?.items ?? [];
      if (n === this.seq) this._lib = { kind, items: [...(more ? L.items : []), ...(r?.items ?? [])], more: (r?.items ?? []).length === 30, last };
    } catch { if (n === this.seq) this._err = t("Music Assistant antwortet nicht."); }
    if (n === this.seq) this._busy = false;
  }
  private find(p: Player, q: string, kind = this._kind) {
    this._q = q; this._kind = kind; clearTimeout(this.tm); if (q.trim().length < 2) { this._hits = undefined; this._busy = false; return; } this._busy = true;
    this.tm = setTimeout(async () => { const n = ++this.seq; try { const r = await this.ask("search", { config_entry_id: this.entry(p), name: q.trim(), limit: kind ? 25 : 5, ...(kind ? { media_type: [kind] } : {}) }); if (n === this.seq) { this._hits = r; this._err = ""; } } catch { if (n === this.seq) this._err = t("Music Assistant antwortet nicht."); } if (n === this.seq) this._busy = false; }, 450);
  }
  private put(p: Player, x: Item, enqueue = "replace", radio = false) { this.mass("play_media", p.mass!, { media_id: x.uri, media_type: x.media_type, ...(radio ? { radio_mode: true } : { enqueue }) }); if (enqueue === "replace" || radio) { this._tab = "now"; } else this._que = undefined; }
  private choose(e: Event, p: Player, x: Item) {
    e.stopPropagation(); e.preventDefault(); if (this.edit) return; const live = x.media_type === "radio", c = "var(--te)";
    openMenu(this.renderRoot as ShadowRoot, e.currentTarget as HTMLElement, x.name, [{ v: "replace", n: t("Jetzt spielen"), i: "mdi:play", c }, ...(live ? [] : [{ v: "next", n: t("Als Nächstes"), i: "mdi:playlist-play", c }, { v: "add", n: t("Ans Ende der Liste"), i: "mdi:playlist-plus", c }, { v: "radio", n: t("Ähnliche Musik spielen"), i: "mdi:radio-tower", c }]), ...(x.media_type === "artist" ? [{ v: "find", n: t("Alles von hier zeigen"), i: "mdi:magnify", c }] : [])], "", (v) => (v === "find" ? ((this._tab = "search"), this.find(p, x.name, "")) : this.put(p, x, v, v === "radio")));
  }

  // ---------- Regler ----------
  private val(k: string, v: number) { if (this.g?.k === k && this.g.on) return this.g.v; const q = this.pend.get(k); if (q) { if (Date.now() - q.at < 2500 && Math.abs(q.v - v) > 1.5) return q.v; this.pend.delete(k); } return v; }
  private slide(k: string, v: number, set: (v: number) => void) {
    const at = (e: PointerEvent, el: HTMLElement) => { const r = el.getBoundingClientRect(); return clamp(((e.clientX - r.left) / r.width) * 100); }, done = (x: number) => { this.pend.set(k, { v: x, at: Date.now() }); set(x); setTimeout(this.upd, 2600); };
    return {
      down: (e: PointerEvent) => { if (this.edit || e.button) return; e.stopPropagation(); const el = e.currentTarget as HTMLElement; this.g = { k, v, id: e.pointerId, x: e.clientX, y: e.clientY, on: false }; el.setPointerCapture(e.pointerId); },
      move: (e: PointerEvent) => { const g = this.g; if (!g || g.k !== k || g.id !== e.pointerId) return; if (!g.on && Math.abs(e.clientX - g.x) < 6) return; g.on = true; g.v = at(e, e.currentTarget as HTMLElement); this.requestUpdate(); },
      up: (e: PointerEvent) => { const g = this.g; if (!g || g.k !== k) return; this.g = undefined; if (e.type === "pointercancel") return this.requestUpdate(); if (g.on || Math.abs(e.clientY - g.y) < 8) done(at(e, e.currentTarget as HTMLElement)); this.requestUpdate(); },
      key: (e: KeyboardEvent) => { const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key]; if (d) { e.preventDefault(); done(clamp(this.val(k, v) + d)); this.requestUpdate(); } },
    };
  }
  private loud(id: string, name: string, icon = "mdi:volume-high", cls = "") {
    const a = H.attr(this.hass, id), v = Math.round((a.volume_level ?? 0) * 100), k = `v${id}`, x = Math.round(this.val(k, v)), s = this.slide(k, v, (n) => this.call("volume_set", id, { volume_level: Math.round(n) / 100 }));
    return html`<div class="s ${cls}" role="slider" tabindex="0" aria-label="${name}: ${t("Lautstärke")}" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${x} @pointerdown=${s.down} @pointermove=${s.move} @pointerup=${s.up} @pointercancel=${s.up} @keydown=${s.key}><div class="f ${this.g?.k === k && this.g.on ? "live" : ""}" style="width:${x}%"></div><span><ha-icon .icon=${icon}></ha-icon>${name}</span><b>${x} %</b></div>`;
  }
  /** Lautstärke des Geräts. Meldet es keinen Wert, gibt es nur leiser und lauter. */
  private volume(p: Player, name = t("Lautstärke")) {
    const m = p.mute ? html`<button class="rb ${p.muted ? "re" : ""}" aria-label=${t(p.muted ? "Ton an" : "Stumm")} aria-pressed=${p.muted} @click=${() => this.call("volume_mute", p.mute, { is_volume_muted: !p.muted })}><ha-icon icon=${p.muted ? "mdi:volume-off" : "mdi:volume-high"}></ha-icon></button>` : nothing;
    if (p.vol) return html`<div class="ctl">${m}${this.loud(p.vol, name, "mdi:speaker")}</div>`;
    return p.step ? html`<div class="ctl">${m}<div class="s flat"><span>${name}</span></div>${this.rb("mdi:volume-minus", t("Leiser"), () => this.call("volume_down", p.step))}${this.rb("mdi:volume-plus", t("Lauter"), () => this.call("volume_up", p.step))}</div>` : nothing;
  }
  private seek(p: Player) {
    if (!p.len) return nothing; const now = spot(this.hass, p.now), v = this.val("seek", (now / p.len) * 100), s = this.slide("seek", v, (n) => this.call("media_seek", p.seek, { seek_position: Math.round((n / 100) * p.len) })), can = !!p.seek;
    return html`<div class="bar"><span>${time((v / 100) * p.len)}</span><div class="sk" role=${can ? "slider" : "progressbar"} tabindex=${can ? 0 : -1} aria-label=${t("Stelle")} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(v)} aria-valuetext=${time((v / 100) * p.len)} @pointerdown=${can ? s.down : nothing} @pointermove=${can ? s.move : nothing} @pointerup=${can ? s.up : nothing} @pointercancel=${can ? s.up : nothing} @keydown=${can ? s.key : nothing}><i style="width:${v}%"></i></div><span>${time(p.len)}</span></div>`;
  }

  // ---------- Teile ----------
  private rb(icon: string, l: string, run: (e: Event) => void, on = false, cls = "", off = false) { return html`<button class="rb ${on ? "on" : ""} ${cls}" aria-label=${l} title=${l} ?disabled=${off} @click=${(e: Event) => { e.stopPropagation(); run(e); }}><ha-icon .icon=${icon}></ha-icon></button>`; }
  private pic(u: string | null | undefined, icon: string, cls = "", back = false) { const s = covers.get(this.hass, u, cls === "cv" ? 512 : 256); return s && !bad.has(s) ? html`<img class=${cls} alt="" loading=${back ? "eager" : "lazy"} referrerpolicy="no-referrer" src=${s} @error=${() => { bad.add(s); this.requestUpdate(); }}>` : back ? nothing : html`<span class="art ${cls}"><ha-icon .icon=${icon}></ha-icon></span>`; }
  /** Titelbild, sonst das Zeichen der App, sonst ein Symbol. */
  private art(p: Player, icon: string, cls = "") { const s = covers.get(this.hass, p.pic, cls === "cv" ? 512 : 256), a = p.app; if ((s && !bad.has(s)) || !a) return this.pic(p.pic, icon, cls); const l = a.k ? logos.get(this.hass, a.n) : undefined;
    return l ? html`<img class="lg ${cls}" alt=${a.n} src=${l}>` : html`<span class="art app ${cls}" role="img" aria-label=${a.n} style="--a:${a.c}">${a.i ? html`<ha-icon .icon=${a.i}></ha-icon>` : html`<i class="n${Math.min(5, a.s!.length)}">${a.s}</i>`}</span>`; }
  private from(p: Player) { const s = covers.get(this.hass, p.pic); return p.app && p.app.n !== p.title && !(s && !bad.has(s)) ? p.app.n : ""; }
  private symbol(p: Player) { return expand("icon", this.config.icon).icon ?? (p.tv ? "mdi:television" : p.now && p.film ? "mdi:movie-open" : H.attr(this.hass, p.id).icon ?? iconOf(this.hass, p.id)); }
  private label(p: Player) { return this.config.name ?? p.name; }
  private state(p: Player): string {
    if (p.gone) return t("Nicht erreichbar"); if (!p.on) return t("Aus"); const src = p.source && H.attr(this.hass, p.source).source; return p.now ? [t(p.playing ? "Läuft" : "Angehalten"), p.app?.n ?? src].filter(Boolean).join(", ") : p.tv ? [t("An"), p.app?.n ?? src].filter(Boolean).join(", ") : t("Bereit");
  }
  private where(p: Player) { return p.group.length > 1 ? `${p.group.length} ${t("Räume")}` : p.room && !this.config.room ? p.room : ""; }
  private keys(p: Player, big = false) {
    const film = p.film && p.seek, go = (d: number) => this.call("media_seek", p.seek, { seek_position: clamp(Math.round(spot(this.hass, p.now) + d), 0, p.len) });
    if (!p.on && !p.now) return p.power ? this.rb("mdi:power", t("Einschalten"), () => this.call("turn_on", p.power)) : p.play ? this.rb("mdi:play", t("Abspielen"), () => this.call("media_play", p.play)) : nothing;
    if (!p.now) return html`${p.step && p.tv ? html`${this.rb("mdi:volume-minus", t("Leiser"), () => this.call("volume_down", p.step))}${this.rb("mdi:volume-plus", t("Lauter"), () => this.call("volume_up", p.step))}` : nothing}${p.tv && p.power ? this.rb("mdi:power", t("Ausschalten"), () => this.call("turn_off", p.power), true) : p.play ? this.rb("mdi:play", t("Abspielen"), () => this.call("media_play", p.play)) : nothing}`;
    const pl = p.play === p.now ? this.rb(p.playing ? "mdi:pause" : "mdi:play", t(p.playing ? "Pause" : "Abspielen"), () => this.call("media_play_pause", p.play), true, big ? "pl" : "") : nothing;
    return film ? html`${this.rb("mdi:rewind-10", t("10 Sekunden zurück"), () => go(-10))}${pl}${this.rb("mdi:fast-forward-30", t("30 Sekunden vor"), () => go(30))}` : html`${p.prev ? this.rb("mdi:skip-previous", t("Zurück"), () => this.call("media_previous_track", p.prev)) : nothing}${pl}${p.next ? this.rb("mdi:skip-next", t("Weiter"), () => this.call("media_next_track", p.next)) : nothing}`;
  }
  private sep(icon: string, n: string, info = "") { return html`<div class="sep"><ha-icon .icon=${icon}></ha-icon><h3>${n}</h3><i></i>${info ? html`<span>${info}</span>` : nothing}</div>`; }

  // ---------- Kachel ----------
  private open(c: Obj = {}) { if (!this.edit) openWindow(this, { entity: this.config.entity, name: this.config.name, icon: this.config.icon, ...c }, this.hass); }
  private act(a: any, p: Player) { if (a === "none") return; if (a === "toggle") return this.toggle(p); if (a === "grow") { if (this.config.size !== "large") this._open = !this.isOpen; return; } if (a === "details") return fire(this, "hass-more-info", { entityId: p.id }); this.open(); }
  private press(z: "symg" | "tile", p: Player) {
    const c = this.config, S = settings.all, own = (k: "tap" | "hold") => { const v = z === "tile" ? c[k] : expand("icon", c.icon)[k]; return !v || v === "global" ? S[`${z}_${k}`] : v; };
    return { down: (e: PointerEvent) => { if (this.edit || e.button) return; this.late = false; const x = e.clientX, y = e.clientY, el = e.currentTarget as HTMLElement, off = () => { clearTimeout(this.hold); el.removeEventListener("pointermove", mv); }, mv = (m: PointerEvent) => { if (Math.hypot(m.clientX - x, m.clientY - y) > 10) off(); }; clearTimeout(this.hold); this.hold = setTimeout(() => { this.late = true; navigator.vibrate?.(16); this.act(own("hold"), p); }, S.press); el.addEventListener("pointermove", mv); for (const n of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(n, off, { once: true }); }, click: () => { if (this.edit) return; if (this.late) { this.late = false; return; } this.act(own("tap"), p); }, menu: (e: Event) => e.preventDefault() };
  }
  private row(p: Player) {
    const own = expand("icon", this.config.icon).icon, face = !!p.title || (!!p.app && p.on && !own), pic = face ? this.art(p, this.symbol(p)) : nothing, s = this.press("symg", p), z = this.press("tile", p), pc = p.title && p.len ? (spot(this.hass, p.now) / p.len) * 100 : 0, left = p.film && p.len ? `${t("noch")} ${Math.max(1, Math.round((p.len - spot(this.hass, p.now)) / 60))} ${t("Min.")}` : "";
    const one = p.title ?? this.label(p), two = p.title ? [this.from(p), p.film ? left || p.by : p.by, this.where(p) || (this.config.room ? this.label(p) : "")].filter(Boolean).join(" · ") : this.state(p);
    return html`<div class="r">${pc && !this.isOpen ? html`<div class="f" style="width:${pc}%"></div>` : nothing}<button class="sym ${p.on || p.now ? "" : "idle"} ${face ? "img" : ""}" aria-label="${this.label(p)}: ${t(p.playing ? "Pause" : "Schalten")}" @pointerdown=${s.down} @click=${s.click} @contextmenu=${s.menu}>${face ? pic : html`<ha-icon .icon=${this.symbol(p)}></ha-icon>`}</button><button class="tx" aria-expanded=${this.isOpen} aria-label="${this.label(p)}, ${one}, ${two}" @pointerdown=${z.down} @click=${z.click} @contextmenu=${z.menu}><b>${one}</b><span>${two}</span></button><div class="kn">${this.keys(p)}</div></div>`;
  }
  private get isOpen() { return !!(this.expanded ?? this._open ?? (this.config.size === "large" || this.config.start === "open")); }
  private tile() {
    const p = player(this.hass, this.config.entity), o = this.isOpen && !p.gone;
    return html`<div class="t ${o ? "open" : ""} ${o && p.title ? "cov" : ""} ${p.gone ? "gone" : ""}">${o && p.title ? this.pic(p.pic, "", "bgi", true) : nothing}${this.row(p)}
      ${o ? html`<div class="mo">${p.title ? this.seek(p) : nothing}${this.volume(p)}<div class="two">${p.mass ? html`<button class="dd" @click=${() => this.open({ rooms: true })}><ha-icon icon="mdi:speaker-multiple"></ha-icon><span>${t("Räume")}</span><b>${p.group.length}</b></button><button class="dd" @click=${() => this.open({ tab: "lib" })}><ha-icon icon="mdi:playlist-music"></ha-icon><span>${t("Musik")}</span><ha-icon icon="mdi:chevron-right"></ha-icon></button>` : nothing}${p.source ? this.pick("source", p) : nothing}${p.sound ? this.pick("sound", p) : nothing}</div></div>` : nothing}</div>`;
  }
  private pick(k: "source" | "sound", p: Player) {
    const id = p[k]!, a = H.attr(this.hass, id), src = k === "source", o: string[] = src ? a.source_list : a.sound_mode_list, cur = src ? a.source : a.sound_mode;
    return html`<button class="dd" aria-haspopup="menu" @click=${(e: Event) => { if (!this.edit) openMenu(this.renderRoot as ShadowRoot, e.currentTarget as HTMLElement, t(src ? "Quelle" : "Klang"), o.map((v) => ({ v, n: v, c: "var(--te)" })), cur, (v) => this.call(src ? "select_source" : "select_sound_mode", id, { [src ? "source" : "sound_mode"]: v })); }}><ha-icon icon=${src ? "mdi:import" : "mdi:tune-vertical"}></ha-icon><span>${t(src ? "Quelle" : "Klang")}</span><b>${cur ?? ""}</b></button>`;
  }

  // ---------- Leiste für das ganze Haus ----------
  private strip() {
    const l = playing(this.hass); if (!l.length) return this.edit || this.preview ? html`<div class="t"><div class="r"><span class="sym idle"><ha-icon icon="mdi:music-note"></ha-icon></span><span class="tx"><b>${t("Läuft gerade")}</b><span>${t("Erscheint nur, wenn irgendwo etwas spielt")}</span></span></div></div>` : nothing;
    return html`<div class="st">${l.map((p) => { const rooms = p.group.length > 1 ? p.group.map((id) => player(this.hass, id)).map((x) => x.room ?? x.name).join(" + ") : p.room ?? p.name, go = (c: Obj = {}) => this.open({ entity: p.id, name: undefined, icon: undefined, ...c }); return html`<div class="t mini"><div class="r"><button class="hit" aria-label="${p.title}, ${rooms}: ${t("Öffnen")}" @click=${() => go()}><span class="sym img">${this.art(p, p.film ? "mdi:movie-open" : "mdi:music-note")}</span><span class="tx"><b>${p.title}</b><span>${[this.from(p), rooms].filter(Boolean).join(" · ")}</span></span></button><div class="kn">${p.play === p.now ? this.rb(p.playing ? "mdi:pause" : "mdi:play", t(p.playing ? "Pause" : "Abspielen"), () => this.call("media_play_pause", p.play), true) : nothing}${p.next ? this.rb("mdi:skip-next", t("Weiter"), () => this.call("media_next_track", p.next)) : nothing}${p.mass ? this.rb("mdi:speaker-multiple", t("Räume"), () => go({ rooms: true })) : nothing}</div></div></div>`; })}</div>`;
  }

  // ---------- Fenster ----------
  private stage(p: Player) {
    const a = H.attr(this.hass, p.mass ?? p.now), can = (b: number) => p.mass && H.feat(this.hass, p.mass, b), rep = a.repeat ?? "off";
    if (!p.title) return html`<div class="calm"><ha-icon .icon=${this.symbol(p)}></ha-icon><b>${this.state(p)}</b>${p.mass ? html`<button class="cta" @click=${() => (this._tab = "lib")}><ha-icon icon="mdi:music-box-multiple"></ha-icon>${t("Musik aussuchen")}</button>` : nothing}${!p.on && p.power ? html`<button class="cta" @click=${() => this.call("turn_on", p.power)}><ha-icon icon="mdi:power"></ha-icon>${t("Einschalten")}</button>` : nothing}</div>`;
    const fav = p.mass && H.ofDev(this.hass, this.hass.entities?.[p.mass]?.device_id).find((e: any) => H.dom(e.entity_id) === "button" && (e.translation_key === "favorite_now_playing" || /favou?rite/.test(e.entity_id)) && !H.dead(this.hass, e.entity_id))?.entity_id, film = p.film, sub = [this.from(p), p.by, p.album !== p.by ? p.album : ""].filter(Boolean).join(" · ");
    return html`<div class="now ${film ? "film" : ""}">${this.pic(p.pic, "", "bgi", true)}${this.art(p, film ? "mdi:movie-open" : "mdi:music-note", "cv")}<div class="nt"><h3>${p.title}</h3>${fav ? this.rb(this._fav === p.title ? "mdi:heart" : "mdi:heart-plus-outline", t("Zu den Favoriten"), () => { if (!this.edit) { this._fav = p.title; this.hass.callService("button", "press", { entity_id: fav }); } }, false, `fav ${this._fav === p.title ? "hot" : ""}`) : nothing}${sub ? html`<p>${sub}</p>` : nothing}${this.seek(p)}<div class="big">${!film && can(32768) ? this.rb("mdi:shuffle-variant", t("Mischen"), () => this.call("shuffle_set", p.mass, { shuffle: !a.shuffle }), false, a.shuffle ? "tl" : "") : nothing}${this.keys(p, true)}${!film && can(262144) ? this.rb(rep === "one" ? "mdi:repeat-once" : "mdi:repeat", t("Wiederholen"), () => this.call("repeat_set", p.mass, { repeat: rep === "off" ? "all" : rep === "all" ? "one" : "off" }), false, rep !== "off" ? "tl" : "") : nothing}</div></div></div>`;
  }
  /** Andere Lautsprecher von Music Assistant, jedes Gerät einmal. */
  private speakers(): Player[] { return everyFamily(this.hass).map((l) => player(this.hass, l[0])).filter((x) => x.mass); }
  private rooms(p: Player) {
    const h = this.hass, all = this.speakers(), G = p.group, head = G[0] ?? p.mass!, inn = (x: Player) => G.includes(x.mass!), on = all.filter(inn), rest = all.filter((x) => !inn(x)), nm = (x: Player) => (x.room && all.filter((y) => y.room === x.room).length === 1 ? x.room : x.name), names = on.map(nm).join(" + ") || this.label(p);
    if (!this._rooms) return html`<button class="tg" aria-expanded="false" @click=${() => (this._rooms = true)}><ha-icon icon="mdi:speaker-multiple"></ha-icon><span class="tx"><b>${names}</b><span>${on.length > 1 ? `${t("spielt auf")} ${on.length} ${t("Lautsprechern")}` : t("Räume und Gruppen")}</span></span><ha-icon icon="mdi:chevron-down"></ha-icon></button>${on.length > 1 ? on.filter((x) => H.attr(h, x.mass).volume_level !== undefined).map((x) => this.loud(x.mass!, nm(x), "mdi:speaker")) : this.volume(p)}`;
    const vols = on.map((x) => (H.attr(h, x.mass).volume_level ?? 0) * 100), mid = vols.length ? vols.reduce((a, b) => a + b, 0) / vols.length : 0, s = this.slide("all", mid, (n) => on.forEach((x, i) => this.call("volume_set", x.mass, { volume_level: clamp(Math.round(mid > 1 ? (vols[i] * n) / mid : n)) / 100 }))), m = Math.round(this.val("all", mid));
    const join = (l: Player[]) => this.call("join", head, { group_members: l.map((x) => x.mass!) }), floors = Object.values<any>(h.floors ?? {}).map((f) => ({ n: f.name, l: all.filter((x) => x.area && h.areas?.[x.area]?.floor_id === f.floor_id) })).filter((f) => f.l.length > 1);
    return html`<button class="tg" aria-expanded="true" @click=${() => (this._rooms = false)}><ha-icon icon="mdi:speaker-multiple"></ha-icon><span class="tx"><b>${names}</b><span>${t("Räume und Gruppen")}</span></span><ha-icon icon="mdi:chevron-up"></ha-icon></button>
      ${on.length > 1 ? html`<div class="s all" role="slider" tabindex="0" aria-label=${t("Alle zusammen")} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${m} @pointerdown=${s.down} @pointermove=${s.move} @pointerup=${s.up} @pointercancel=${s.up} @keydown=${s.key}><div class="f" style="width:${m}%"></div><span><ha-icon icon="mdi:volume-high"></ha-icon>${t("Alle zusammen")}</span><b>${m} %</b></div>` : nothing}
      ${on.map((x) => html`<div class="ctl"><button class="rb on" aria-pressed="true" aria-label="${nm(x)}: ${t("Trennen")}" ?disabled=${on.length < 2} @click=${() => this.call("unjoin", x.mass)}><ha-icon icon="mdi:check"></ha-icon></button>${this.loud(x.mass!, nm(x), "mdi:speaker")}</div>`)}
      ${rest.map((x) => html`<div class="ctl"><button class="rb" aria-pressed="false" aria-label="${nm(x)}: ${t("Dazunehmen")}" @click=${() => join([x])}><ha-icon icon="mdi:plus"></ha-icon></button><div class="s flat"><span><ha-icon icon="mdi:speaker"></ha-icon>${nm(x)}</span><small>${x.playing ? x.title ?? t("Läuft") : t("Bereit")}</small></div></div>`)}
      ${floors.length || rest.length > 1 ? html`<div class="chips">${floors.map((f) => html`<button class="chip" @click=${() => join(f.l.filter((x) => !inn(x)))}>${f.n}</button>`)}${rest.length ? html`<button class="chip" @click=${() => join(rest)}>${t("Ganzes Haus")}</button>` : nothing}</div>` : nothing}
      ${p.title && p.now === p.mass && rest.length ? html`${this.sep("mdi:swap-horizontal", t("Musik mitnehmen"))}<div class="chips">${rest.map((x) => html`<button class="chip" @click=${() => this.mass("transfer_queue", x.mass!, { source_player: p.mass, auto_play: true })}><ha-icon icon="mdi:arrow-right"></ha-icon>${nm(x)}</button>`)}</div>` : nothing}`;
  }
  private li(p: Player, x: Item, sub = "", info = "") { return html`<div class="l"><button class="lh" aria-haspopup="menu" @click=${(e: Event) => this.choose(e, p, x)} @contextmenu=${(e: Event) => this.choose(e, p, x)}>${this.pic(x.image, ICON[x.media_type] ?? "mdi:music-note", "th")}<span class="tx"><b>${x.name}</b>${sub ? html`<span>${sub}</span>` : nothing}</span></button>${info ? html`<small>${info}</small>` : html`${x.media_type === "radio" ? nothing : this.rb("mdi:playlist-plus", `${x.name}: ${t("Ans Ende der Liste")}`, () => this.put(p, x, "add"))}${this.rb("mdi:play", `${x.name}: ${t("Jetzt spielen")}`, () => this.put(p, x))}`}</div>`; }
  private list(p: Player) {
    const q = this._que, l = q?.items ?? [], sum = l.reduce((a, x) => a + (x.duration ?? 0), 0);
    return html`${p.title && p.now === p.mass ? html`${this.sep("mdi:play", t("Läuft gerade"))}<div class="l cur">${this.pic(p.pic, "mdi:music-note", "th")}<span class="tx"><b>${p.title}</b><span>${p.by ?? ""}</span></span>${p.playing ? html`<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>` : nothing}</div>` : nothing}
      ${this.sep("mdi:playlist-play", t("Als Nächstes"), q?.total ? `${q.total} ${t("Titel")}${q.total === l.length && sum ? `, ${Math.round(sum / 60)} ${t("Min.")}` : ""}` : "")}
      ${l.length ? l.map((x) => { const m = x.media_item ?? {}; return html`<div class="l">${this.pic(m.image, "mdi:music-note", "th")}<span class="tx"><b>${m.name ?? x.name}</b><span>${artist(m)}</span></span>${x.duration ? html`<small>${time(x.duration)}</small>` : nothing}</div>`; }) : html`<p class="mut">${t("Danach kommt nichts mehr. In der Bibliothek kannst du etwas anhängen.")}</p>`}
      ${q && q.total > l.length ? html`<p class="mut">${t("und")} ${q.total - l.length} ${t("weitere")}</p>` : nothing}
      ${q?.total || p.title ? html`<div class="chips"><button class="chip" aria-pressed=${!!H.attr(this.hass, p.mass).shuffle} @click=${() => this.call("shuffle_set", p.mass, { shuffle: !H.attr(this.hass, p.mass).shuffle })}><ha-icon icon="mdi:shuffle-variant"></ha-icon>${t("Mischen")}</button><button class="chip" @click=${() => { this._tab = "now"; this._rooms = true; }}><ha-icon icon="mdi:speaker-play"></ha-icon>${t("Umziehen")}</button><button class="chip ${this._sure ? "re" : ""}" @click=${() => { if (this._sure) { this._sure = false; this.call("clear_playlist", p.mass); this._que = undefined; } else { this._sure = true; setTimeout(() => (this._sure = false), 4000); } }}><ha-icon icon="mdi:playlist-remove"></ha-icon>${t(this._sure ? "Wirklich leeren?" : "Leeren")}</button></div>` : nothing}`;
  }
  private books(p: Player) {
    const L = this._lib, set = (k: string) => { this._lib = { ...L, kind: k, items: [], more: false }; this._err = ""; this.library(p); };
    return html`<div class="chips" role="group">${KIND.filter((k) => k[0] !== "track").map(([k, n]) => html`<button class="chip" aria-pressed=${L.kind === k} @click=${() => set(k)}>${t(n)}</button>`)}</div>
      ${L.items.length ? html`<div class="gr">${L.items.map((x) => html`<button class=${x.media_type === "artist" ? "ro" : ""} aria-haspopup="menu" @click=${(e: Event) => this.choose(e, p, x)}>${this.pic(x.image, ICON[x.media_type] ?? "mdi:music-note")}<b>${x.name}</b>${artist(x) ? html`<small>${artist(x)}</small>` : nothing}</button>`)}</div>` : this._busy ? html`<p class="mut">${t("Lädt …")}</p>` : html`<p class="mut">${this._err || t("Hier ist noch nichts.")}</p>`}
      ${L.more ? html`<button class="chip mid" ?disabled=${this._busy} @click=${() => this.library(p, true)}>${t(this._busy ? "Lädt …" : "Mehr laden")}</button>` : nothing}
      ${L.last?.length ? html`${this.sep("mdi:history", t("Zuletzt gehört"))}${L.last.map((x) => this.li(p, x, [t("Album"), artist(x)].filter(Boolean).join(" · ")))}` : nothing}`;
  }
  private hunt(p: Player) {
    const r = this._hits, any = r && KIND.some((k) => r[k[2]]?.length);
    return html`<label class="q"><ha-icon icon="mdi:magnify"></ha-icon><input type="search" enterkeyhint="search" autocomplete="off" aria-label=${t("Musik suchen")} placeholder=${t("Titel, Album, Interpret …")} .value=${this._q} @input=${(e: any) => this.find(p, e.target.value)} @keydown=${(e: KeyboardEvent) => e.stopPropagation()}></label>
      <div class="chips" role="group">${[["", "Alles"], ...KIND].map(([k, n]) => html`<button class="chip" aria-pressed=${this._kind === k} @click=${() => this.find(p, this._q, k)}>${t(n)}</button>`)}</div>
      ${any ? KIND.slice().sort((a, b) => ["artist", "track", "album", "playlist", "radio"].indexOf(a[0]) - ["artist", "track", "album", "playlist", "radio"].indexOf(b[0])).map(([k, n, f]) => (r[f]?.length ? html`${this.sep(ICON[k], t(n))}${r[f].map((x: Item) => this.li(p, x, artist(x)))}` : nothing)) : html`<p class="mut">${this._err || t(this._busy ? "Sucht …" : r ? "Nichts gefunden." : "Durchsucht alles, was in Music Assistant eingerichtet ist.")}</p>`}`;
  }
  private tvs(p: Player) {
    const h = this.hass, S = p.source && H.attr(h, p.source), K = p.sound && H.attr(h, p.sound), key = (c: string) => () => { if (!this.edit) { navigator.vibrate?.(8); h.callService("remote", "send_command", { entity_id: p.remote, command: c }); } }, b = (c: string, i: string, l: string) => html`<button aria-label=${l} @click=${key(c)}><ha-icon .icon=${i}></ha-icon></button>`;
    const pad = p.remote && /^(androidtv|demo)/.test(h.entities?.[p.remote]?.platform ?? "");
    return html`${S ? html`${this.sep("mdi:import", t("Quelle"))}<div class="g3">${S.source_list.map((x: string) => html`<button aria-pressed=${S.source === x} @click=${() => this.call("select_source", p.source, { source: x })}>${x}</button>`)}</div>` : nothing}
      ${K ? html`${this.sep("mdi:speaker", t("Klang"))}<div class="chips">${K.sound_mode_list.map((x: string) => html`<button class="chip" aria-pressed=${K.sound_mode === x} @click=${() => this.call("select_sound_mode", p.sound, { sound_mode: x })}>${x}</button>`)}</div>` : nothing}
      ${pad && p.on ? html`${this.sep("mdi:remote-tv", t("Fernbedienung"))}<div class="dp">${this.rb("mdi:arrow-left", t("Zurück"), key("BACK"))}<div class="pad">${b("DPAD_UP", "mdi:chevron-up", t("Hoch"))}${b("DPAD_LEFT", "mdi:chevron-left", t("Links"))}<button class="ok" @click=${key("DPAD_CENTER")}>OK</button>${b("DPAD_RIGHT", "mdi:chevron-right", t("Rechts"))}${b("DPAD_DOWN", "mdi:chevron-down", t("Runter"))}</div>${this.rb("mdi:home", t("Startseite"), key("HOME"))}</div>` : nothing}`;
  }
  private window() {
    const p = player(this.hass, this.config.entity), T: [Tab, string, string][] = [["now", "Läuft", "mdi:disc-player"], ["queue", "Liste", "mdi:playlist-music"], ["lib", "Bibliothek", "mdi:music-box-multiple"], ["search", "Suche", "mdi:magnify"]], tab = p.mass ? this._tab : "now";
    if (p.gone) return html`<div class="calm"><ha-icon icon="mdi:lan-disconnect"></ha-icon><b>${t("Nicht erreichbar")}</b><p class="mut">${t("Das Gerät ist aus oder nicht im Netz.")}</p></div>`;
    return html`${p.mass ? html`<div class="tabs" role="tablist">${T.map(([k, n, i]) => html`<button role="tab" aria-selected=${tab === k} @click=${() => { this._tab = k; this._err = ""; }}><ha-icon .icon=${i}></ha-icon><span>${t(n)}</span></button>`)}</div>` : nothing}
      ${tab === "queue" ? this.list(p) : tab === "lib" ? this.books(p) : tab === "search" ? this.hunt(p) : html`${this.stage(p)}${p.mass && !p.film ? this.rooms(p) : this.volume(p)}${this.tvs(p)}`}`;
  }
  render() { const h = this.hass, c = this.config; if (!h || !c) return nothing; return this.bar ? this.strip() : this.big ? html`<div class="w">${this.window()}</div>` : this.tile(); }
  static styles = [colors, looks, menuCss, css`:host{display:block;font-size:14px;--mdc-icon-size:20px;-webkit-user-select:none;user-select:none;container-type:inline-size;--c:var(--te)}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}h3,p{margin:0}.mut{color:var(--mut);font-size:13px;text-align:center;padding:14px}
    .t{position:relative;isolation:isolate;border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);overflow:hidden}.t.gone{opacity:.5}.r{position:relative;display:flex;align-items:center;gap:6px;height:50px;padding:0 6px}.r>*{position:relative}.r>.f{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,color-mix(in srgb,var(--te) var(--f0),transparent),color-mix(in srgb,var(--te) var(--f1),transparent));transition:width 1s linear}:host([look~=mirror]) .f{background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--te) 24%,transparent))!important}
    .sym{width:38px;height:38px;border-radius:min(19px,var(--r));display:grid;place-items:center;color:var(--te);background:color-mix(in srgb,var(--te) var(--sym),var(--btn));flex:none;--mdc-icon-size:22px;overflow:hidden}.sym.idle{color:var(--mut);background:var(--btn)}:host([look=oled]) .sym.idle,:host([look=oled]) .r .rb:not(.on){background:none}.sym img,.sym .art{width:100%;height:100%;object-fit:cover;border-radius:0}.sym .art{--mdc-icon-size:22px}
    .tx{flex:1;min-width:0;text-align:left;padding-left:5px;line-height:1.28;align-self:stretch;display:grid;align-content:center}.tx b,.tx span{display:block;white-space:nowrap;overflow:hidden;mask:var(--fd);-webkit-mask:var(--fd)}.tx b{font-weight:600;font-size:13px}.tx span{font-size:12px;color:color-mix(in srgb,var(--ink) 90%,transparent)}.kn{display:flex;gap:6px;flex:none}.hit{display:flex;align-items:center;gap:6px;flex:1;min-width:0;height:100%}
    .rb{width:36px;height:36px;border-radius:min(18px,var(--r));background:var(--btn);display:grid;place-items:center;flex:none;transition:transform .12s}.rb:active,.chip:active,.dd:active{transform:scale(.94)}.rb.on{background:var(--te);color:#06110f;text-shadow:none}.rb.tl{color:var(--te)}.rb.re,.chip.re{background:var(--re);color:#0a0b0d}.rb:disabled{cursor:default;opacity:.7}:host([look~=mirror]) .rb.on{background:none;color:var(--te);box-shadow:inset 0 0 0 1.5px var(--te)}
    .st{display:grid;gap:7px}.art.app{background:var(--a);color:#fff;text-shadow:none}.app i{font-style:normal;font-weight:750;font-size:13px;letter-spacing:-.02em;line-height:1}.app .n4{font-size:11px}.app .n5{font-size:10px}.cv.app i{font-size:44px}.film .cv.lg,.cv.lg{aspect-ratio:1}
    .bgi{position:absolute;z-index:-1;inset:-40px;width:calc(100% + 80px);height:calc(100% + 80px);object-fit:cover;filter:blur(34px) brightness(.5)}.cov:has(.bgi),.now:has(.bgi){color:#fff;--ink:#fff;--mut:rgba(255,255,255,.8)}.cov .rb:not(.on):not(.re),.cov .s,.cov .dd,.now .rb:not(.on){background:rgba(0,0,0,.32)}
    .mo{display:grid;gap:8px;padding:4px 8px 10px;animation:in .22s}@keyframes in{from{opacity:0;transform:translateY(-8px)}}.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px}.two:empty{display:none}
    .dd{display:flex;align-items:center;gap:9px;height:42px;border-radius:min(21px,var(--r));padding:0 14px;background:var(--trk);min-width:0;transition:transform .12s}.dd span{flex:1;text-align:left}.dd b{font-weight:640;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    .ctl{display:flex;gap:8px;align-items:center}.ctl .rb{width:42px;height:42px;border-radius:min(21px,var(--r))}.s{position:relative;isolation:isolate;display:flex;align-items:center;justify-content:space-between;height:42px;border-radius:min(21px,var(--r));background:var(--trk);overflow:hidden;padding:0 15px;flex:1;min-width:0;touch-action:pan-y;cursor:ew-resize}.s.flat{cursor:default}.s.all{height:50px;flex:none}.s>.f{position:absolute;z-index:-1;left:0;top:0;bottom:0;background:linear-gradient(90deg,color-mix(in srgb,var(--te) max(var(--f0),34%),transparent),color-mix(in srgb,var(--te) max(var(--f1),46%),transparent))}.s>.f.live{border-right:2px solid var(--te)}.s span{display:flex;align-items:center;gap:9px;font-weight:560;min-width:0;white-space:nowrap}.s b{font-weight:640;font-variant-numeric:tabular-nums}small{color:var(--mut);font-size:12.5px;flex:none;font-variant-numeric:tabular-nums}
    .bar{display:flex;align-items:center;gap:10px;font-size:12.5px;width:100%;font-variant-numeric:tabular-nums}.sk{flex:1;height:26px;display:grid;align-items:center;touch-action:pan-y;cursor:pointer;background:linear-gradient(color-mix(in srgb,var(--ink) 26%,transparent) 0 0) center/100% 6px no-repeat;clip-path:inset(0 round 13px)}.sk i{display:block;height:6px;border-radius:3px;background:var(--te)}.sk[role=progressbar]{cursor:default}
    .w{display:grid;gap:9px;grid-template-columns:minmax(0,1fr)}.tabs{display:flex;gap:3px;background:var(--trk);border-radius:min(23px,var(--r));padding:4px;position:sticky;top:0;z-index:2}.tabs button{flex:1 1 auto;height:38px;border-radius:min(19px,var(--r));display:flex;align-items:center;justify-content:center;gap:6px;font-size:13px;font-weight:580;color:var(--mut);--mdc-icon-size:18px}.tabs [aria-selected=true]{background:var(--te);color:#06110f;text-shadow:none}@container (max-width:360px){.tabs ha-icon{display:none}}:host([look^=glass]) .tabs,:host([look~=liquid]) .tabs{-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px)}
    .now{position:relative;isolation:isolate;overflow:hidden;border-radius:min(28px,var(--r));background:var(--trk);display:grid;justify-items:center;padding:20px 14px 16px}.cv{width:min(60%,230px);aspect-ratio:1;object-fit:cover;border-radius:min(20px,var(--r));box-shadow:0 12px 34px rgba(0,0,0,.42)}.art{display:grid;place-items:center;background:color-mix(in srgb,var(--te) 34%,var(--btn));color:var(--ink);--mdc-icon-size:46px}.nt{width:100%;display:grid;gap:3px;text-align:center;margin-top:14px;min-width:0}.nt h3{font-size:20px;font-weight:660;line-height:1.25;overflow-wrap:anywhere}.fav{position:absolute;right:12px;top:12px}.fav.hot{color:var(--re)}.nt p{color:var(--mut);font-size:13.5px}.big{display:flex;gap:12px;align-items:center;justify-content:center;margin-top:8px}.big .rb{width:46px;height:46px;border-radius:min(23px,var(--r));--mdc-icon-size:25px}.big .rb.pl{width:66px;height:66px;border-radius:min(33px,var(--r));--mdc-icon-size:36px}
    .film{grid-template-columns:auto minmax(0,1fr);gap:15px;align-items:center;padding:14px}.film .cv{width:98px;aspect-ratio:2/3;border-radius:min(14px,var(--r))}.film .nt{text-align:left;margin:0}.film .nt h3{font-size:17px}.film .big{justify-content:flex-start}.film .big .rb,.film .big .rb.pl{width:44px;height:44px;--mdc-icon-size:22px}
    .calm{display:grid;justify-items:center;gap:12px;padding:30px 16px;border-radius:min(28px,var(--r));background:var(--trk);--mdc-icon-size:46px}.calm>ha-icon{color:var(--te)}.calm .mut{padding:0}.cta{height:44px;border-radius:min(22px,var(--r));background:var(--te);color:#06110f;font-weight:660;padding:0 20px;display:flex;align-items:center;gap:9px;--mdc-icon-size:20px;text-shadow:none}
    .tg{display:flex;align-items:center;gap:10px;height:54px;border-radius:min(27px,var(--r));padding:0 17px;background:color-mix(in srgb,var(--te) 18%,var(--trk));width:100%}.tg>ha-icon:first-child{color:var(--te)}
    .sep{display:flex;align-items:center;gap:9px;margin:9px 5px 1px;--mdc-icon-size:19px}.sep h3{font-size:14.5px;font-weight:620}.sep i{flex:1;height:1px;background:var(--line)}.sep span{color:var(--mut);font-size:12.5px}
    .chips{display:flex;gap:7px;flex-wrap:wrap}.chip{height:38px;border-radius:min(19px,var(--r));padding:0 14px;box-shadow:inset 0 0 0 1.5px var(--line);font-size:13px;font-weight:570;display:inline-flex;align-items:center;gap:7px;--mdc-icon-size:18px;transition:transform .12s}.chip[aria-pressed=true]{background:color-mix(in srgb,var(--te) 28%,transparent);box-shadow:inset 0 0 0 1.5px var(--te)}.mid{justify-self:center}
    .l{display:flex;align-items:center;gap:6px;min-height:56px;padding:0 8px 0 6px;border-radius:min(18px,var(--r))}.lh{display:flex;align-items:center;gap:6px;flex:1;min-width:0}.l.cur{background:color-mix(in srgb,var(--te) 17%,transparent)}.th{width:44px;height:44px;border-radius:min(10px,var(--r));object-fit:cover;flex:none;--mdc-icon-size:22px}:host([look=oled]) .l .rb{background:none}
    .eq{display:flex;gap:3px;align-items:flex-end;height:18px}.eq i{width:4px;height:100%;border-radius:2px;background:var(--te);transform:scaleY(.5);transform-origin:bottom}:host([anim=full]) .eq i{animation:eq .9s ease-in-out infinite alternate}.eq i:nth-child(2){animation-delay:-.5s!important;transform:scaleY(1)}.eq i:nth-child(3){animation-delay:-.25s!important;transform:scaleY(.35)}@keyframes eq{from{transform:scaleY(.25)}to{transform:scaleY(1)}}@media(prefers-reduced-motion:reduce){.eq i{animation:none!important}}
    .gr{display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));gap:13px 11px;margin:4px 2px}.gr button{min-width:0;text-align:left}.gr img,.gr .art{width:100%;aspect-ratio:1;object-fit:cover;border-radius:min(18px,var(--r));display:block}.gr .art{display:grid;--mdc-icon-size:34px}.gr .ro img,.gr .ro .art{border-radius:50%}.gr b,.gr small{display:block;white-space:nowrap;overflow:hidden;mask:var(--fd2);-webkit-mask:var(--fd2)}.gr b{font-size:13px;font-weight:600;margin-top:6px}.gr small{font-size:12px}
    .q{display:flex;align-items:center;gap:10px;height:46px;border-radius:min(23px,var(--r));background:var(--trk);padding:0 16px}.q input{flex:1;min-width:0;font:inherit;font-size:16px;background:none;border:0;outline:0;color:var(--ink);-webkit-user-select:text;user-select:text}.q:focus-within{box-shadow:inset 0 0 0 1.5px var(--te)}
    .g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.g3 button{text-align:center;min-height:42px;border-radius:min(21px,var(--r));background:var(--trk);font-weight:570;font-size:13px;padding:4px 8px;overflow-wrap:anywhere}.g3 [aria-pressed=true]{background:color-mix(in srgb,var(--te) 28%,transparent);box-shadow:inset 0 0 0 1.5px var(--te)}
    .dp{display:flex;justify-content:center;align-items:center;gap:24px;padding:6px 0}.dp>.rb{width:46px;height:46px;border-radius:min(23px,var(--r));background:var(--trk)}.pad{width:158px;height:158px;border-radius:min(79px,calc(var(--r)*3));background:var(--trk);display:grid;grid-template:repeat(3,1fr)/repeat(3,1fr);--mdc-icon-size:28px}.pad button{display:grid;place-items:center}.pad button:nth-child(1){grid-area:1/2}.pad button:nth-child(2){grid-area:2/1}.pad .ok{grid-area:2/2;border-radius:min(50%,var(--r));background:var(--te);color:#06110f;font-weight:720;text-shadow:none}.pad button:nth-child(4){grid-area:2/3}.pad button:nth-child(5){grid-area:3/2}`];
}
