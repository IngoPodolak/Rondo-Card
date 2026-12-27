// Kamera und Klingel: Kachel mit Vorschaubild, ausgeklappt live, dazu das Fenster, wenn es klingelt.
import { LitElement, html, css, nothing } from "lit";
import { expand, type Obj } from "./config.ts";
import { Foreign } from "./foreign.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { applyLook, settings } from "./settings.ts";
import { setLang, t } from "./i18n.ts";
import { colors, looks, named } from "./style.ts";
import { openWindow } from "./window.ts";
import { ago } from "./value.ts";

const RTC = "webrtc-camera", gone = (s?: string) => !s || s === "unavailable" || s === "unknown";
export const camsOf = (c: Obj): string[] => [...new Set<string>(c.cameras ?? (c.entity ? [c.entity] : []))];
/** Was die Kamera erkannt hat. Reine Bewegung zählt nur, wenn sie nichts Genaueres meldet. */
export const SEEN: [string, RegExp, string, string][] = [["ring", /visitor|besucher|doorbell_ring|geklingelt/i, "Geklingelt", "var(--or)"], ["parcel", /package|parcel|paket/i, "Paket", "var(--ye)"], ["person", /person|people|face|gesicht/i, "Person", "var(--te)"], ["pet", /\bpet|animal|haustier|tier_|_tier|dog|cat/i, "Tier", "var(--gr)"], ["car", /vehicle|fahrzeug|\bcar_/i, "Fahrzeug", "var(--bl)"], ["move", /motion|bewegung/i, "Bewegung", "var(--mut)"]];
export const seenKind = (id: string): string | undefined => SEEN.find((x) => x[1].test(id))?.[0];
export interface Seen { k: string; t: number }
/** Verlauf der Melder zu einer Liste: nur das Einschalten zählt, Gleiches innerhalb von zwei Minuten ist ein Ereignis. */
export function merge(raw: Seen[]): Seen[] {
  const l = raw.some((x) => x.k !== "move") ? raw.filter((x) => x.k !== "move" || !raw.some((y) => y.k !== "move" && Math.abs(y.t - x.t) < 12e4)) : raw, out: Seen[] = [], last = new Map<string, number>();
  for (const x of [...l].sort((a, b) => a.t - b.t)) { const p = last.get(x.k); last.set(x.k, x.t); if (p === undefined || x.t - p > 12e4) out.push(x); } return out.reverse();
}
/** Kurzer Name für die fertigen Ansagen einer Klingel. */
export function reply(x: string): string { return /right there|wait a moment|gleich da|moment/i.test(x) ? t("Komme gleich") : /package|parcel|paket/i.test(x) ? t("Bitte abstellen") : /wrong door|falsch/i.test(x) ? t("Falsche Tür") : /not (at )?home|nobody|niemand/i.test(x) ? t("Niemand da") : x; }
const siblings = (h: Hass, id: string): string[] => { const d = h.entities?.[id]?.device_id; return d ? Object.keys(h.entities).filter((e) => h.entities[e].device_id === d && h.states[e]) : []; };
export interface Bell { sensors: string[]; replies?: string; lock?: string }
/** Was zur Kamera gehört. Ein Schloss nimmt Rondo nur von selbst, wenn es im Raum genau eines gibt. */
export function around(h: Hass, id: string, c: Obj): Bell {
  const l = siblings(h, id), a = H.areaOf(h, id), locks = a ? Object.keys(h.states).filter((x) => H.dom(x) === "lock" && H.areaOf(h, x) === a && !h.entities?.[x]?.hidden) : [];
  return { sensors: l.filter((x) => H.dom(x) === "binary_sensor" && seenKind(x)), replies: c.replies === "none" ? undefined : c.replies ?? l.find((x) => H.dom(x) === "select" && /quick_?reply|schnellantwort/i.test(x) && !/auto/i.test(x)), lock: c.lock === "none" ? undefined : c.lock ?? (locks.length === 1 ? locks[0] : undefined) };
}
/** Tief in eine fremde Karte hinein nach dem Bild suchen. */
function find(r: any): HTMLVideoElement | undefined { if (!r) return; const v = r.querySelector?.("video"); if (v) return v; for (const e of r.querySelectorAll?.("*") ?? []) { const x = e.shadowRoot && find(e.shadowRoot); if (x) return x; } return undefined; }

export class RondoCam extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, big: { type: Boolean, reflect: true }, edit: { type: Boolean }, expanded: { attribute: false }, _open: { state: true }, _i: { state: true }, _sound: { state: true }, _talk: { state: true }, _ask: { state: true }, _msg: { state: true }, _tick: { state: true }, _ev: { state: true } };
  declare hass: Hass; declare config: Obj; declare big: boolean; declare edit: boolean; declare expanded?: boolean; declare _open?: boolean; declare _i: number; declare _sound: boolean; declare _talk: boolean; declare _ask: boolean; declare _msg: string; declare _tick: number; declare _ev?: Seen[];
  private fx = new Foreign(() => this.requestUpdate()); private tm: any; private at: any; private io?: IntersectionObserver; private seen = true; private evk = ""; private force = false; private watch: string[] = [];
  constructor() { super(); this._i = 0; this._sound = this._talk = this._ask = false; this._msg = ""; this._tick = Date.now(); }
  private upd = () => { this.force = true; this.requestUpdate(); };
  connectedCallback() {
    super.connectedCallback(); settings.addEventListener("change", this.upd); this.io = new IntersectionObserver((e) => { this.seen = e.at(-1)!.isIntersecting; }); this.io.observe(this);
    // Das Vorschaubild erneuert sich nur, solange die Kachel zu sehen ist
    this.tm = setInterval(() => { if (this.seen && !document.hidden) { this.force = true; this._tick = Date.now(); } }, 20000);
    if (this.big) queueMicrotask(() => { let n: any = this; while (n && n.localName !== "dialog") n = n.parentNode ?? n.host; if (n) n.busy = () => this._talk; });
  }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.upd); clearInterval(this.tm); clearTimeout(this.at); this.io?.disconnect(); this.fx.clear(); this._talk = this._sound = this._ask = false; }
  shouldUpdate(ch: Map<string, any>) { if (this.force) { this.force = false; return true; } const o = ch.get("hass"), h = this.hass; if (!o || ch.size > 1 || h.demo) return true; this.fx.update(h); return o.locale !== h.locale || o.themes !== h.themes || o.entities !== h.entities || this.watch.some((id) => o.states[id]?.state !== h.states[id]?.state); }
  willUpdate() { const h = this.hass; if (!h || !this.config) return; setLang(h); applyLook(this, h); this.load(); }
  private get cams() { return camsOf(this.config); }
  private get cam() { const l = this.cams; return l[Math.min(this._i, l.length - 1)]; }
  private get isOpen() { const c = this.config; return !!(this.expanded ?? this._open ?? (c.size === "large" || c.start === "open")); }
  private label(id: string) { const h = this.hass, own = this.config.names?.[id]; return own ?? (this.cams.length === 1 && this.config.name && this.config.kind !== "camwin" ? this.config.name : undefined) ?? h.devices?.[h.entities?.[id]?.device_id]?.name_by_user ?? h.devices?.[h.entities?.[id]?.device_id]?.name ?? H.label(h, id); }
  /** Ereignisse seit Mitternacht, neu gelesen nur wenn ein Melder umspringt. */
  private load() {
    const h = this.hass, id = this.cam; if (!id) return; const s = around(h, id, this.config).sensors; this.watch = [...this.cams, ...s, ...(this.config.bell ? [this.config.bell] : [])]; if (h.demo || this.edit) return;
    const k = id + s.map((x) => h.states[x]?.last_changed).join(); if (k === this.evk) return; const same = this.evk.startsWith(id); this.evk = k; if (!same) this._ev = undefined; if (!s.length) { this._ev = []; return; } const a = new Date(); a.setHours(0, 0, 0, 0);
    h.callWS({ type: "history/history_during_period", start_time: a.toISOString(), entity_ids: s, minimal_response: true, no_attributes: true, significant_changes_only: false }).then((r: any) => {
      if (this.evk !== k) return; const raw: Seen[] = []; for (const [e, l] of Object.entries<any[]>(r ?? {})) { let was = "on"; for (const x of l) { const at = (x.lc ?? x.lu) * 1000; if (x.s === "on" && was === "off" && at >= +a) raw.push({ k: seenKind(e)!, t: at }); if (!gone(x.s)) was = x.s; } } this._ev = merge(raw);
    }).catch(() => { if (this.evk === k) this._ev = []; });
  }
  private name(k: string) { return t(SEEN.find((x) => x[0] === k)![2]); }
  private line(): string {
    const h = this.hass, id = this.cam, s = h.states[id]?.state; if (gone(s)) return t("Nicht erreichbar"); const on = around(h, id, this.config).sensors.filter((x) => h.states[x].state === "on").map((x) => seenKind(x)!), k = SEEN.find((x) => on.includes(x[0]))?.[0]; if (k && k !== "move") return `${this.name(k)} ${t("jetzt")}`; if (this.isOpen) return "Live"; if (!around(h, id, this.config).sensors.length) return t("Livebild"); if (!this._ev) return ""; const e = this._ev[0]; return e ? `${this.name(e.k)} ${ago(h, new Date(e.t))}` : t("Heute nichts erkannt");
  }
  // ---------- Bild ----------
  private pic(id: string) { const p = this.hass.states[id]?.attributes.entity_picture; return p ? `${p}${p.includes("?") ? "&" : "?"}r=${Math.floor(this._tick / 20000)}` : undefined; }
  private get rtc() { return !!customElements.get(RTC); }
  private video(id: string) {
    const p = this.pic(id), el = this.edit || gone(this.hass.states[id]?.state) ? undefined : this.fx.get(this.rtc ? { type: "custom:" + RTC, entity: id, media: this._talk ? "video,audio,microphone" : "video,audio", muted: true, ui: false, background: false } : { type: "picture-entity", entity: id, camera_view: "live", show_name: false, show_state: false, tap_action: { action: "none" }, hold_action: { action: "none" } }, this.hass);
    return html`<div class="v">${p ? html`<img alt="" src=${p} @load=${(e: Event) => { const i = e.target as HTMLImageElement; if (i.naturalHeight) i.parentElement!.style.setProperty("--ar", String(Math.max(0.75, Math.min(2.4, i.naturalWidth / i.naturalHeight)))); }}>` : nothing}${el ? html`<div class="lv">${el}</div>` : nothing}${gone(this.hass.states[id]?.state) ? html`<span class="no">${t("Nicht erreichbar")}</span>` : html`<span class="li"><i></i>Live</span>`}</div>`;
  }
  /** Ton gilt für das gerade laufende Bild. Browser erlauben ihn nur nach einem Tippen. */
  private hear(tries = 20) { const v = find(this.renderRoot.querySelector(".lv")); if (v) { v.muted = !(this._sound || this._talk); if (!v.muted) v.play?.().catch(() => {}); } if (tries && (!v || this._talk) && this.isConnected) setTimeout(() => this.hear(tries - 1), 250); }
  updated(ch: Map<string, any>) { if (ch.has("_sound") || ch.has("_talk") || ch.has("_i")) this.hear(); }
  full() { const v = this.renderRoot.querySelector<any>(".v"), x: any = find(v); if (document.fullscreenElement) return void document.exitFullscreen(); if (v?.requestFullscreen) v.requestFullscreen().catch(() => {}); else x?.webkitEnterFullscreen?.(); }
  // ---------- Klingel ----------
  private say(x: string) { this._msg = x; clearTimeout(this.at); this.at = setTimeout(() => { this._msg = ""; }, 5000); }
  private async talk() {
    if (this._talk) { this._talk = false; this.close(false); return; }
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((x) => x.stop()); } catch { return this.say(t("Das Mikrofon ist hier nicht erlaubt.")); }
    this._talk = true;
  }
  /** Türen fragen immer nach, auch hier. */
  private ask() { this._ask = true; clearTimeout(this.at); this.at = setTimeout(() => (this._ask = false), 8000); }
  private async unlock(id: string) { this._ask = false; const can = (H.attr(this.hass, id).supported_features ?? 0) & 1; try { await this.hass.callService("lock", can ? "open" : "unlock", { entity_id: id }); navigator.vibrate?.(20); this.say(t(can ? "Tür wird geöffnet" : "Tür wird entriegelt")); } catch { this.say(t("Das hat nicht geklappt.")); } }
  /** Hängt das Fenster an einem Schalter, geht es mit ihm auf allen Geräten zu. */
  private close(shut = true) { const b = this.config.bell, sw = H.dom(b) === "input_boolean", on = this.hass.states[b]?.state === "on"; if (this.config.kind !== "camwin" || this.edit) return; if (shut && sw && on) this.hass.callService("input_boolean", "turn_off", { entity_id: b }); if (shut || (this.config.close === "state" && !on)) this.dispatchEvent(new CustomEvent("done", { bubbles: true, composed: true })); }
  private rd(i: string, l: string, run: () => void, cls = "", on?: boolean) { return html`<div><button class="rn ${cls}" aria-label=${l} aria-pressed=${on === undefined ? nothing : on} @click=${() => !this.edit && run()}><ha-icon .icon=${i}></ha-icon></button><small>${l}</small></div>`; }
  private chips() { const l = this.cams; return l.length < 2 ? nothing : html`<div class="cs">${l.map((id, i) => html`<button class="chip" aria-pressed=${id === this.cam} @click=${() => { this._talk = this._sound = false; this._i = i; }}>${this.label(id)}</button>`)}</div>`; }
  private sep(i: string, l: string) { return html`<div class="sep"><ha-icon .icon=${i}></ha-icon><h3>${l}</h3><i></i></div>`; }
  private window() {
    const h = this.hass, id = this.cam, c = this.config, a = around(h, id, c), ring = !!c.ring, o: string[] = a.replies ? H.attr(h, a.replies).options ?? [] : [], ev = (this._ev ?? []).slice(0, 6), mic = this.rtc && c.talk !== false && window.isSecureContext, ln = a.lock ? H.label(h, a.lock) : "", tf = h.locale?.time_format, tm = (x: number) => new Date(x).toLocaleTimeString(h.locale?.language, { hour: "2-digit", minute: "2-digit", hour12: tf === "12" ? true : tf === "24" ? false : undefined });
    return html`${this.video(id)}${this.chips()}
      ${this._ask && a.lock ? html`<div class="q" role="alertdialog" aria-label=${t("{0} wirklich öffnen?").replace("{0}", ln)}><b>${t("{0} wirklich öffnen?").replace("{0}", ln)}</b><div><button @click=${() => (this._ask = false)}>${t("Abbrechen")}</button><button class="yes" @click=${() => this.unlock(a.lock!)}><ha-icon icon="mdi:lock-open-variant"></ha-icon>${t("Ja, öffnen")}</button></div></div>`
        : html`<div class="ring">${mic ? this.rd(this._talk ? "mdi:phone-hangup" : "mdi:phone", t(this._talk ? "Auflegen" : "Sprechen"), () => this.talk(), this._talk ? "rd" : "gn", this._talk) : nothing}${this._talk ? nothing : this.rd(this._sound ? "mdi:volume-high" : "mdi:volume-off", t("Ton"), () => (this._sound = !this._sound), this._sound ? "on" : "", this._sound)}${a.lock ? this.rd("mdi:lock-open-variant", t("Tür, fragt nach"), () => this.ask()) : nothing}${ring && !this._talk ? this.rd("mdi:close", t("Ignorieren"), () => this.close(), "rd") : nothing}</div>`}
      ${this._msg ? html`<p class="msg" role="status">${this._msg}</p>` : nothing}
      ${o.length ? html`${this.sep("mdi:message-text", t("Schnelle Antwort"))}<div class="cs">${o.map((x) => html`<button class="chip" title=${x} @click=${() => { if (this.edit) return; h.callService(H.dom(a.replies!), "select_option", { entity_id: a.replies, option: x }).then(() => this.say(`${t("Ansage")}: ${reply(x)}`), () => this.say(t("Das hat nicht geklappt."))); }}>${reply(x)}</button>`)}</div>` : nothing}
      ${a.sensors.length ? html`${this.sep("mdi:history", t("Heute"))}${ev.length ? ev.map((e) => html`<div class="hl"><small>${tm(e.t)}</small><i style="background:${SEEN.find((x) => x[0] === e.k)![3]}"></i><b>${this.name(e.k)}</b></div>`) : html`<p class="mut">${t(this._ev ? "Heute nichts erkannt" : "Lädt")}</p>`}` : nothing}`;
  }
  render() {
    const h = this.hass, c = this.config; if (!h || !c) return nothing; const id = this.cam;
    if (!id) return html`<div class="t"><div class="r"><span class="sym idle"><ha-icon icon="mdi:cctv"></ha-icon></span><span class="tx"><b>${c.name ?? t("Kamera")}</b><small>${t("Wähle im Editor eine Kamera.")}</small></span></div></div>`;
    if (this.big) return this.window(); const open = this.isOpen, ic = expand("icon", c.icon), pop = () => { if (!this.edit) openWindow(this, { ...c, kind: "camwin", cameras: [id, ...this.cams.filter((x) => x !== id)], ring: false, name: this.label(id) }, h); }, grow = () => { if (!this.edit && c.size !== "large") this._open = !open; }, p = this.pic(id), n = this.label(id);
    return html`<div class="t ${open ? "open" : ""}" style="--c:${named(ic.color) ?? "var(--bl)"}"><div class="r"><button class="sym" aria-label="${n}: ${t("Öffnen")}" @click=${pop}><ha-icon .icon=${ic.icon ?? (c.bell ? "mdi:doorbell-video" : "mdi:cctv")}></ha-icon></button><button class="tx" aria-expanded=${open} @click=${grow}><b>${open ? n : c.name ?? n}</b><small>${this.line()}</small></button>${open ? html`<button class="rb" aria-label=${t("Vollbild")} @click=${() => this.full()}><ha-icon icon="mdi:fullscreen"></ha-icon></button>` : p ? html`<button class="th" aria-label="${n}: ${t("Öffnen")}" @click=${pop}><img alt="" src=${p} @error=${(e: Event) => ((e.target as HTMLElement).style.visibility = "hidden")} @load=${(e: Event) => ((e.target as HTMLElement).style.visibility = "")}></button>` : nothing}${c.size === "large" ? nothing : html`<button class="rb" aria-label=${t(open ? "Zuklappen" : "Ausklappen")} @click=${grow}><ha-icon icon=${open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon></button>`}</div>
      ${open ? html`<div class="mo">${this.video(id)}${this.chips()}</div>` : nothing}</div>`;
  }
  static styles = [colors, looks, css`:host{display:block;font-size:14px;--mdc-icon-size:20px;-webkit-user-select:none;user-select:none;container-type:inline-size}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}h3,p{margin:0}.mut{color:var(--mut);padding:0 4px}
    .t{border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);overflow:hidden}.r{display:flex;align-items:center;gap:6px;height:var(--h);padding:0 6px}.sym{width:var(--s);height:var(--s);border-radius:min(19px,var(--r));display:grid;place-items:center;flex:none;color:var(--c);background:color-mix(in srgb,var(--c) var(--sym),var(--btn));--mdc-icon-size:22px}.tx{flex:1;min-width:0;padding-left:5px;line-height:1.28}.tx b,.tx small{display:block;white-space:nowrap;overflow:hidden;mask:var(--fd);-webkit-mask:var(--fd)}.tx b{font-weight:600;font-size:13px}.tx small{font-size:12px;color:color-mix(in srgb,var(--ink) 90%,transparent);min-height:1.28em}
    .rb{width:var(--k36);height:var(--k36);border-radius:min(18px,var(--r));background:var(--btn);display:grid;place-items:center;flex:none}.th{width:62px;height:var(--k36);border-radius:min(12px,var(--r));overflow:hidden;flex:none;background:var(--trk)}.th img{width:100%;height:100%;object-fit:cover;display:block}.mo{padding:2px 10px 11px;display:grid;gap:10px;animation:in .22s}@keyframes in{from{opacity:0;transform:translateY(-5px)}}
    .v{position:relative;aspect-ratio:var(--ar,1.6);border-radius:min(22px,var(--r));overflow:hidden;background:#000}:host([big]) .v{max-height:52dvh;width:100%}.v>img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}.lv{position:absolute;inset:0;display:grid;--ha-card-background:none;--ha-card-border-width:0px;--ha-card-box-shadow:none;--ha-card-border-radius:0;--card-background-color:transparent}.lv>*{display:block;min-height:0;height:100%;width:100%}.v:fullscreen{border-radius:0;max-height:none;aspect-ratio:auto}
    .li,.no{position:absolute;left:10px;top:10px;height:26px;border-radius:13px;padding:0 11px;display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600;color:#fff;background:rgba(10,12,16,.62);pointer-events:none}.li i{width:8px;height:8px;border-radius:50%;background:#ff5a4f}
    .cs{display:flex;gap:7px;flex-wrap:wrap}.chip{min-height:40px;border-radius:min(20px,var(--r));padding:0 15px;box-shadow:inset 0 0 0 1.5px var(--line);font-weight:560;font-size:13px}.chip[aria-pressed=true]{box-shadow:inset 0 0 0 1.5px var(--te);background:color-mix(in srgb,var(--te) 24%,transparent)}.chip:active{background:var(--btn)}
    :host([big]){display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}.ring{display:flex;justify-content:space-evenly;padding:4px 0 2px}.ring>div{display:grid;justify-items:center;gap:6px;width:82px}.ring small{color:var(--mut);font-size:12px;text-align:center}.rn{width:58px;height:58px;border-radius:min(29px,calc(var(--r) + 1px));background:var(--btn);display:grid;place-items:center;--mdc-icon-size:27px;transition:transform .12s}.rn:active{transform:scale(.94)}.rn.gn{background:var(--gr);color:#0a0b0d}.rn.rd{background:var(--re);color:#0a0b0d}.rn.on{background:var(--bl);color:#0a0b0d}:host([look~=mirror]) .rn{background:none;box-shadow:inset 0 0 0 1px var(--ring)}:host([look~=mirror]) .rn.gn{color:var(--gr);box-shadow:inset 0 0 0 1.5px var(--gr)}:host([look~=mirror]) .rn.rd{color:var(--re);box-shadow:inset 0 0 0 1.5px var(--re)}:host([look~=mirror]) .rn.on{color:var(--bl);box-shadow:inset 0 0 0 1.5px var(--bl)}
    .q{border-radius:min(24px,var(--r));padding:13px;display:grid;gap:11px;box-shadow:inset 0 0 0 1.5px var(--or);background:color-mix(in srgb,var(--or) 12%,transparent);text-align:center;font-size:15px}.q>div{display:flex;gap:8px}.q button{flex:1;height:46px;border-radius:min(23px,var(--r));background:var(--btn);font-weight:620;font-size:14px;display:flex;align-items:center;justify-content:center;gap:8px}.q .yes{background:var(--or);color:#0a0b0d}.msg{text-align:center;color:var(--mut);font-size:13px}
    .sep{display:flex;align-items:center;gap:9px;padding:4px 4px 0;--mdc-icon-size:18px}.sep h3{font-size:14.5px;font-weight:620}.sep i{flex:1;height:1.5px;background:var(--line)}.hl{display:flex;align-items:center;gap:14px;padding:0 6px;min-height:28px}.hl small{color:var(--mut);width:44px;font-variant-numeric:tabular-nums}.hl i{width:8px;height:8px;border-radius:50%}.hl b{font-weight:600}`];
}
