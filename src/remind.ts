// Erinnerungen: sie schieben sich unten herein, die Einstellungen dazu stehen in einem Fenster. Was fällig ist, rechnet die Integration aus.
import { LitElement, html, css, nothing } from "lit";
import { live, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks, named } from "./style.ts";
import { since } from "./trade.ts";
import { board } from "./extra.ts";
import { restEl } from "./rest.ts";

export interface Item { id: string; key: string; icon: string; color: string; title: string[]; text: string[]; ok: "done" | "will" | "seen"; later: number; evening?: boolean; mute?: boolean; at?: string | null; ago?: string; panel: boolean; phone: boolean }
export const SUG: Record<string, [string, string, string]> = { trash: ["Müll rausstellen", "mdi:trash-can", "green"], rain: ["Fenster offen und Regen", "mdi:window-open-variant", "red"], done: ["Gerät ist fertig", "mdi:dishwasher", "blue"], event: ["Termin beginnt", "mdi:calendar", "red"], open: ["Fenster lange offen", "mdi:window-open-variant", "blue"], battery: ["Batterie fast leer", "mdi:battery-20", "yellow"] };
const OK = { done: "Erledigt", will: "Mache ich", seen: "Gesehen" }, DAYS = [0, 1, 2, 3, 4, 5, 6];
export const isPhone = (ua = navigator.userAgent): boolean => /iPhone|Android.+Mobile/i.test(ua);
/** Welche Erinnerungen dieses Gerät zeigt. */
export const mine = (l: Item[], phone: boolean): Item[] => l.filter((x) => (phone ? x.phone : x.panel));
/** „Um 20 Uhr“ gibt es nur, solange es mehr als eine Stunde hin ist. */
export function evening(now: Date): number | undefined { const m = 20 * 60 - (now.getHours() * 60 + now.getMinutes()); return m > 60 ? m : undefined; }
const clock = (h: Hass, d: string | Date) => { const f = h.locale?.time_format; return new Date(d).toLocaleTimeString(h.locale?.language ?? "de", { hour: "2-digit", minute: "2-digit", hour12: f === "12" ? true : f === "24" ? false : undefined }); };
const lang = (h: Hass) => ((h.locale?.language ?? h.language ?? "de").startsWith("de") ? 0 : 1);
export const textOf = (h: Hass, x: Item): string => { const s = (x.text[lang(h)] ?? "").replace("{at}", x.at ? clock(h, x.at) : "").replace("{ago}", x.ago ? since(x.ago) : ""); return s && s[0].toUpperCase() + s.slice(1); };
const ha = (): Hass | undefined => (document.querySelector("home-assistant") as any)?.hass;

export class RondoRemind extends LitElement {
  static properties = { _all: { state: true }, _gone: { state: true }, demo: { attribute: false } };
  declare _all: boolean; declare _gone: Set<string>; declare demo?: Item[]; private tm: any; private told = new Set<string>();
  constructor() { super(); this._all = false; this._gone = new Set(); }
  private on = () => { this.place(); this.requestUpdate(); };
  connectedCallback() { super.connectedCallback(); settings.addEventListener("change", this.on); addEventListener("resize", this.on); addEventListener("rondo-rest", this.on); this.tm = setInterval(this.on, 30000); }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.on); removeEventListener("resize", this.on); removeEventListener("rondo-rest", this.on); clearInterval(this.tm); }
  /** Über der Ruheansicht liegt sie in deren Ebene, sonst auf der Seite. Offene Fenster decken sie zu, dort soll nichts stören. */
  private place() {
    if (this.demo) return; const to = restEl() ?? document.body; if (this.parentNode !== to) queueMicrotask(() => { if (this.isConnected && this.parentNode !== to) to.append(this); });
    const v = ["home-assistant-main", "ha-panel-lovelace", "hui-root", "hui-view"].reduce((e: any, x) => e?.shadowRoot?.querySelector(x), document.querySelector("home-assistant")), r = (v?.firstElementChild ?? v)?.getBoundingClientRect(), rest = to !== document.body;
    this.style.setProperty("--x", `${rest || !r?.width ? innerWidth / 2 : r.left + r.width / 2}px`); this.toggleAttribute("nav", !rest && board.nav);
  }
  private get list(): Item[] { if (this.demo) return this.demo; if (!restEl() && !board.has) return []; return mine(live.reminders?.active ?? [], isPhone()).filter((x) => !this._gone.has(x.key)); }
  private async act(x: Item, act: string, minutes?: number) {
    if (this.demo) return; navigator.vibrate?.(8); const el = this.renderRoot.querySelector<HTMLElement>(`[data-k="${CSS.escape(x.key)}"]`);
    if (settings.anim !== "off" && el?.animate) await el.animate([{}, { transform: "translateY(24px)", opacity: 0 }], { duration: 170, easing: "ease-in", fill: "forwards" }).finished.catch(() => {});
    this._gone = new Set(this._gone).add(x.key); const back = () => { const g = new Set(this._gone); g.delete(x.key); this._gone = g; };
    // Kommt dieselbe Erinnerung später wieder, darf sie nicht ausgeblendet bleiben
    try { await ha()!.callWS({ type: "rondo/remind_answer", key: x.key, act, ...(minutes ? { minutes } : {}) }); setTimeout(back, 4000); } catch { back(); }
  }
  willUpdate() { const h = ha(); if (!h) return; setLang(h); applyLook(this, h); }
  /** Erst wenn sie wirklich zu sehen war, läuft die Zeit für „Wenn niemand reagiert“. */
  updated() { if (this.demo || document.hidden) return; for (const x of this.list.slice(0, this._all ? 99 : 2)) if (!this.told.has(x.key)) { this.told.add(x.key); ha()?.callWS({ type: "rondo/remind_answer", key: x.key, act: "seen" }).catch(() => {}); } const k = new Set((live.reminders?.active ?? []).map((x: Item) => x.key)); for (const y of this.told) if (!k.has(y)) this.told.delete(y); }
  private btn(i: string, l: string, run: () => void, pri = false) { return html`<button class=${pri ? "pri" : ""} @click=${run}><ha-icon .icon=${i}></ha-icon><span>${l}</span></button>`; }
  private one(x: Item) {
    const h = ha()!, eve = x.evening ? evening(new Date()) : undefined;
    return html`<article class="r t" data-k=${x.key} style="--c:${named(x.color)}"><span class="ic"><ha-icon .icon=${x.icon}></ha-icon></span><div class="tx"><b>${x.title[lang(h)]}</b><small>${textOf(h, x)}</small></div>
      <div class="bs">${this.btn("mdi:check", t(OK[x.ok]), () => this.act(x, "done"), true)}${x.later ? this.btn("mdi:clock-outline", x.later === 60 ? t("In 1 Std.") : t("In {0} Min.").replace("{0}", String(x.later)), () => this.act(x, "later", x.later)) : nothing}${eve ? this.btn("mdi:clock-outline", t("Um {0}").replace("{0}", clock(h, new Date(new Date().setHours(20, 0, 0, 0))).replace(/^20:00$/, t("20 Uhr"))), () => this.act(x, "later", eve)) : nothing}${x.mute ? this.btn("mdi:bell-off", t("Heute nicht mehr"), () => this.act(x, "mute")) : nothing}</div></article>`;
  }
  render() {
    const l = this.list; if (!l.length || !ha()) return nothing; const n = this._all ? l.length : 2, more = l.length - n;
    return html`<div class="w" role="region" aria-live="polite" aria-label=${t("Erinnerungen")}>${l.slice(0, n).map((x) => this.one(x))}${more > 0 || (this._all && l.length > 2) ? html`<button class="mr" @click=${() => (this._all = !this._all)}>${this._all ? t("Weniger zeigen") : more === 1 ? t("Noch 1 Erinnerung") : t("Noch {0} Erinnerungen").replace("{0}", String(more))}</button>` : nothing}</div>`;
  }
  static styles = [colors, looks, css`:host{display:block;position:fixed;z-index:7;left:var(--x,50vw);bottom:calc(12px + env(safe-area-inset-bottom));width:min(480px,calc(100vw - 16px));transform:translateX(-50%);pointer-events:none;font-size:14px;--mdc-icon-size:20px;-webkit-user-select:none;user-select:none}:host([nav]){bottom:calc(80px + env(safe-area-inset-bottom))}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}
    .w{display:grid;gap:8px;max-height:calc(100dvh - 120px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;padding:2px;pointer-events:auto}.w::-webkit-scrollbar{display:none}
    .r{display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px 12px;align-items:center;padding:10px;border-radius:min(30px,calc(var(--r) + 2px));background:var(--solid,#16171a);box-shadow:inset 0 0 0 1.2px color-mix(in srgb,var(--c) 60%,transparent),0 12px 34px rgba(0,0,0,.5);animation:up .38s cubic-bezier(.2,.9,.25,1)}@keyframes up{from{transform:translateY(60px);opacity:0}}
    .ic{width:42px;height:42px;border-radius:min(21px,var(--r));display:grid;place-items:center;background:var(--c);color:#0a0b0d;--mdc-icon-size:23px}.tx{line-height:1.3;min-width:0}.tx b{display:block;font-weight:620;font-size:15px;overflow-wrap:anywhere}.tx small{display:block;color:var(--mut);font-size:12.5px;overflow-wrap:anywhere}
    .bs{grid-column:1/-1;display:flex;gap:7px}.bs button{flex:1 1 0;min-width:0;height:42px;border-radius:min(21px,var(--r));background:color-mix(in srgb,var(--ink) 9%,transparent);display:flex;align-items:center;justify-content:center;gap:7px;font-weight:600;font-size:13px;padding:0 9px;transition:transform .12s;--mdc-icon-size:18px}.bs span{white-space:nowrap;overflow:hidden}.bs button:active{transform:scale(.96)}.bs .pri{background:var(--c);color:#0a0b0d;flex-grow:1.15}
    .mr{justify-self:center;height:36px;padding:0 16px;border-radius:18px;background:var(--solid,#16171a);color:var(--mut);font-size:13px;box-shadow:0 6px 18px rgba(0,0,0,.35)}
    :host([look~=oled]){--solid:#0a0a0b}:host([look~=mirror]){--solid:#000}:host([look~=light]),:host([look~=glass-light]){--solid:#fff}:host([look~=theme]){--solid:var(--ha-card-background,var(--card-background-color,#1c1c1c))}
    :host([look=glass]) .r,:host([look=glass]) .mr{background:rgba(22,24,28,max(.5,var(--a)));-webkit-backdrop-filter:blur(max(16px,var(--blur)));backdrop-filter:blur(max(16px,var(--blur)))}:host([look=glass-light]) .r,:host([look=glass-light]) .mr{background:rgba(255,255,255,max(.7,var(--a)));-webkit-backdrop-filter:blur(max(16px,var(--blur)));backdrop-filter:blur(max(16px,var(--blur)))}
    :host([look~=liquid]) .r{background:linear-gradient(135deg,rgba(255,255,255,.1),transparent 45%),rgba(16,18,24,.55);-webkit-backdrop-filter:blur(18px) saturate(1.5);backdrop-filter:blur(18px) saturate(1.5)}:host([look~=glow]) .r{background:linear-gradient(135deg,color-mix(in srgb,var(--c) 26%,transparent),transparent 60%),rgba(16,18,24,.8)}
    :host([look~=mirror]) .ic{background:none;color:var(--c);box-shadow:inset 0 0 0 1.5px var(--c)}:host([look~=mirror]) .bs button{background:none;box-shadow:inset 0 0 0 1px var(--ring)}:host([look~=mirror]) .bs .pri{color:var(--c);box-shadow:inset 0 0 0 1.5px var(--c)}:host([look~=mirror]) .tx b{font-weight:480}
    @media (max-width:399px){.bs button:not(.pri) ha-icon{display:none}}`];
}
let el: RondoRemind | undefined;
/** Einmal je Seite. Angelegt wird sie erst, wenn wirklich etwas fällig ist. */
export function watchReminders() { if (el?.isConnected || !(live.reminders?.active ?? []).length) return; el = document.createElement("rondo-remind") as RondoRemind; document.body.append(el); }
settings.addEventListener("change", watchReminders);

// ---------- Einstellungen ----------
const NUM = (l: number[], u: (n: number) => string): [string, string][] => l.map((n) => [String(n), u(n)]);
export class RondoReminders extends LitElement {
  static properties = { hass: { attribute: false }, _id: { state: true }, _src: { state: true }, _new: { state: true }, _bad: { state: true }, _del: { state: true } };
  declare hass: Hass; declare _id?: string; declare _src?: Record<string, Record<string, string>>; declare _new?: Obj; declare _bad: boolean; declare _del: boolean;
  constructor() { super(); this._bad = this._del = false; }
  private upd = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); settings.addEventListener("change", this.upd); if (this.admin) this.hass.callWS({ type: "rondo/remind_sources" }).then((x: any) => (this._src = x)).catch(() => (this._src = {})); }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.upd); }
  willUpdate() { if (this.hass) { setLang(this.hass); applyLook(this, this.hass); } }
  private get admin() { return !!this.hass?.user?.is_admin; }
  private get all(): Obj[] { return live.reminders?.all ?? []; }
  /** Zurück aus einer einzelnen Erinnerung, bevor sich das Fenster schließt. */
  back(): boolean { if (!this._id) return false; this._id = undefined; this._new = undefined; this._bad = this._del = false; this.tell(); return true; }
  /** Schalter in der Kopfzeile des Fensters. */
  get state(): boolean | undefined { return this._id && !this._new && this.admin ? !!this.cur.enabled : undefined; }
  flip() { this.set({ enabled: !this.cur.enabled }); this.tell(); }
  private open(id: string, c?: Obj) { this._id = id; this._new = c; this._bad = this._del = false; this.tell(); this.parentElement?.scrollTo(0, 0); }
  private tell() { this.dispatchEvent(new CustomEvent("title", { detail: this._id ? { ...this.meta(this.cur), on: this.state } : undefined })); }
  private get cur(): Obj { return this._new ?? this.all.find((x) => x.id === this._id) ?? {}; }
  private meta(c: Obj): { n: string; i: string; c: string } { const s = SUG[c.id]; return s ? { n: t(s[0]), i: s[1], c: named(s[2])! } : { n: c.title || t("Neue Erinnerung"), i: "mdi:bell-ring", c: "var(--or)" }; }
  private set = (x: Obj) => {
    if (this._new) { this._new = { ...this._new, ...x }; this._bad = false; return; } const c = this.cur, i = this.all.indexOf(c);
    if (i >= 0) { this.all[i] = { ...c, ...x }; this.requestUpdate(); } this.send({ id: c.id, ...x });
  };
  private send(x: Obj) { return this.hass.callWS({ type: "rondo/reminder", save: x }).catch(() => { this._bad = true; }); }
  private tog(on: boolean, l: string, run: () => void) { return html`<button class="tog" role="switch" aria-checked=${on} aria-label=${l} ?disabled=${!this.admin} @click=${(e: Event) => { e.stopPropagation(); run(); }}></button>`; }
  private time(x?: string) { return x ? clock(this.hass, `2026-01-01T${x}`) : ""; }
  /** Kurzer Satz in der Liste: wann sie sich meldet. */
  private line(c: Obj): string {
    const n = this._src && Object.keys(this._src[c.id] ?? {}).length === 0 && SUG[c.id]; if (n) return t(NONE[c.id]);
    switch (c.id) { case "trash": return `${t(c.when === "eve" ? "am Abend vorher" : "am Morgen")}, ${this.time(c.time)}`; case "rain": case "event": return this.lead(c.lead); case "done": return t("bis jemand ausräumt"); case "open": return t("nach {0} Min. unter {1} °C").replace("{0}", String(c.minutes)).replace("{1}", num(c.below, 0)); case "battery": return `${t("einmal am Tag")}, ${this.time(c.time)}`; }
    return c.mode === "state" ? H.label(this.hass, c.entity) : `${this.days(c.days)}, ${this.time(c.time)}`;
  }
  private lead = (n: number) => (!n ? t("sobald es so weit ist") : n < 60 ? t("{0} Min. vorher").replace("{0}", String(n)) : t("{0} Std. vorher").replace("{0}", num(n / 60)));
  private dn(d: number) { return new Date(2026, 0, 5 + d).toLocaleDateString(this.hass.locale?.language ?? "de", { weekday: "short" }).replace(".", ""); }
  private days(l?: number[]) { const s = [...(l ?? [])].sort(); return !s.length || s.length === 7 ? t("jeden Tag") : s.join() === "0,1,2,3,4" ? t("Montag bis Freitag") : s.map((d) => this.dn(d)).join(", "); }
  private sep(i: string, l: string) { return html`<div class="sep"><ha-icon .icon=${i}></ha-icon><h3>${t(l)}</h3><i></i></div>`; }
  private ln(i: string, l: string, c: unknown) { return html`<div class="ln"><ha-icon .icon=${i}></ha-icon><span>${t(l)}</span>${c}</div>`; }
  private chips(k: string, o: [any, string][], cur = this.cur[k]) { return html`<div class="cs" role="group">${o.map(([v, l]) => html`<button class="chip" aria-pressed=${String(cur) === String(v)} ?disabled=${!this.admin} @click=${() => this.set({ [k]: v })}>${t(l)}</button>`)}</div>`; }
  private sel(k: string, l: string, o: [string, string][]) { const v = String(this.cur[k]), a = o.some((x) => x[0] === v) ? o : [...o, [v, v] as [string, string]]; return html`<select aria-label=${t(l)} ?disabled=${!this.admin} @change=${(e: any) => this.set({ [k]: +e.target.value })}>${a.map((x) => html`<option value=${x[0]} ?selected=${x[0] === v}>${x[1]}</option>`)}</select>`; }
  private at(l: string, v: string, put: (v: string) => void) { return html`<input type="time" aria-label=${t(l)} .value=${v} ?disabled=${!this.admin} @change=${(e: any) => e.target.value && put(e.target.value)}>`; }
  /** Beobachtete Geräte. Mehrere Kontakte eines Raums oder Autos sind ein Eintrag. */
  private sources(c: Obj) {
    const s = this._src?.[c.id]; if (!SUG[c.id]) return nothing; if (!s) return nothing; const g = new Map<string, string[]>(); for (const [id, n] of Object.entries(s)) g.set(n, [...(g.get(n) ?? []), id]); const hide: string[] = c.hide ?? [];
    return html`${this.sep("mdi:eye-outline", "Beobachtet")}${g.size ? html`<div class="cs">${[...g].sort((a, b) => a[0].localeCompare(b[0])).map(([n, ids]) => { const on = !ids.every((x) => hide.includes(x)); return html`<button class="chip" aria-pressed=${on} ?disabled=${!this.admin} @click=${() => this.set({ hide: on ? [...new Set([...hide, ...ids])] : hide.filter((x) => !ids.includes(x)) })}>${n}</button>`; })}</div>` : html`<p class="mut">${t(NONE[c.id])}</p>`}`;
  }
  private when(c: Obj) {
    const time = () => this.ln("mdi:clock-outline", "Uhrzeit", this.at("Uhrzeit", c.time ?? "", (time) => this.set({ time }))), min = (n: number) => (n < 60 ? `${n} ${t("Min.")}` : `${num(n / 60)} ${t("Std.")}`);
    switch (c.id) {
      case "trash": return html`<div class="cs" role="group">${([["eve", "Am Abend vorher", "18:00"], ["morning", "Am Morgen", "06:30"]] as const).map(([v, l, d]) => html`<button class="chip" aria-pressed=${c.when === v} ?disabled=${!this.admin} @click=${() => c.when !== v && this.set({ when: v, time: d })}>${t(l)}</button>`)}</div>${time()}`;
      case "rain": return this.ln("mdi:weather-pouring", "Vor dem Regen", this.sel("lead", "Vor dem Regen", NUM([0, 15, 30, 60, 120], (n) => (n ? min(n) : t("erst wenn es regnet")))));
      case "event": return this.ln("mdi:clock-outline", "Vor dem Termin", this.sel("lead", "Vor dem Termin", NUM([0, 5, 10, 15, 30, 60, 120], (n) => (n ? min(n) : t("zum Beginn")))));
      case "open": return html`${this.ln("mdi:clock-outline", "Offen seit", this.sel("minutes", "Offen seit", NUM([5, 10, 15, 20, 30, 60], min)))}${this.ln("mdi:thermometer", "Draußen kälter als", this.sel("below", "Draußen kälter als", NUM([0, 5, 10, 15, 100], (n) => (n > 50 ? t("immer") : `${n} °C`))))}`;
      case "battery": return html`${time()}${this.ln("mdi:battery-20", "Fast leer heißt", this.sel("below", "Fast leer heißt", NUM([5, 10, 15, 20, 30], (n) => `${n} %`)))}`;
      case "done": return html`<p class="mut">${t("Sobald ein Programm zu Ende ist. Wird danach die Tür bewegt oder ein neues Programm gestartet, verschwindet sie von selbst.")}</p>`;
    }
    const ids = Object.keys(this.hass.states), pick = (v: string) => { const id = ids.includes(v) ? v : ids.find((x) => H.label(this.hass, x) === v); if (id) this.set({ entity: id, state: this.hass.states[id].state }); };
    return html`<div class="cs" role="group">${([["time", "Zu einer Uhrzeit"], ["state", "Wenn ein Gerät sich meldet"]] as const).map(([v, l]) => html`<button class="chip" aria-pressed=${(c.mode ?? "time") === v} ?disabled=${!this.admin} @click=${() => this.set({ mode: v, ...(v === "time" && !c.time ? { time: "18:00" } : {}) })}>${t(l)}</button>`)}</div>
      ${c.mode === "state" ? html`<div class="ln col"><label for="dev">${t("Gerät")}</label><input id="dev" list="devs" placeholder=${t("Namen eintippen")} .value=${c.entity ? H.label(this.hass, c.entity) : ""} @change=${(e: any) => pick(e.target.value)}><datalist id="devs">${this._new || this._id ? ids.map((x) => html`<option value=${x}>${H.label(this.hass, x)}</option>`) : nothing}</datalist></div>
        ${c.entity ? html`${this.ln("mdi:toggle-switch-outline", "Ist im Zustand", html`<select aria-label=${t("Ist im Zustand")} @change=${(e: any) => this.set({ state: e.target.value })}>${this.states(c).map((x) => html`<option value=${x} ?selected=${x === c.state}>${this.said(c.entity, x)}</option>`)}</select>`)}${this.ln("mdi:clock-outline", "Mindestens", this.sel("minutes", "Mindestens", NUM([0, 1, 5, 10, 30, 60, 120], (n) => (n ? min(n) : t("sofort")))))}` : nothing}`
        : html`${time()}<div class="cs" role="group" aria-label=${t("Wochentage")}>${DAYS.map((d) => { const l: number[] = c.days?.length ? c.days : DAYS, on = l.includes(d); return html`<button class="chip dy" aria-pressed=${on} ?disabled=${!this.admin} @click=${() => { const n = on ? l.filter((x) => x !== d) : [...l, d]; if (n.length) this.set({ days: n.sort() }); }}>${this.dn(d)}</button>`; })}</div>`}`;
  }
  private states(c: Obj): string[] { const s = this.hass.states[c.entity], d = H.dom(c.entity), o: string[] = s?.attributes.options ?? (d === "lock" ? ["locked", "unlocked"] : d === "cover" ? ["open", "closed"] : d === "climate" ? s?.attributes.hvac_modes ?? [] : ["binary_sensor", "switch", "light", "input_boolean", "fan"].includes(d) ? ["on", "off"] : []); return [...new Set([...o, s?.state, c.state].filter((x) => x && !["unavailable", "unknown"].includes(x)))]; }
  private said(id: string, x: string) { const s = this.hass.states[id]; return s ? this.hass.formatEntityState?.(s, x) ?? x : x; }
  private push(c: Obj) {
    const l = Object.keys((this.hass.services as any)?.notify ?? {}).filter((x) => x.startsWith("mobile_app_")), on: string[] = c.push ?? []; if (!l.length) return nothing;
    const nm = (x: string) => { const w = x.slice(11).replace(/_/g, " "); return Object.values<any>(this.hass.devices ?? {}).map((d) => d.name_by_user ?? d.name ?? "").find((n) => n.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === w) ?? w; };
    return html`<div class="ln wrap"><ha-icon icon="mdi:bell-outline"></ha-icon><span>${t("Zusätzlich als Handy-Nachricht")}</span><div class="cs">${l.map((x) => html`<button class="chip" aria-pressed=${on.includes(x)} ?disabled=${!this.admin} @click=${() => this.set({ push: on.includes(x) ? on.filter((y) => y !== x) : [...on, x] })}>${nm(x)}</button>`)}</div></div>`;
  }
  private async create() { const c = this._new!; if (!c.title?.trim() || (c.mode === "state" ? !c.entity : !c.time)) { this._bad = true; return; } this._bad = false; await this.send(c); if (!this._bad) this.back(); }
  private one(c: Obj) {
    const q: [string, string] | null = c.quiet, own = !SUG[c.id];
    return html`${own ? html`<div class="ln col"><label for="ti">${t("Text der Erinnerung")}</label><input id="ti" maxlength="120" placeholder=${t("Zum Beispiel: Blumen gießen")} .value=${c.title ?? ""} ?disabled=${!this.admin} @change=${(e: any) => e.target.value.trim() && this.set({ title: e.target.value.trim() })}></div>` : nothing}
      ${this.sep("mdi:clock-outline", "Wann")}${this.when(c)}${this.sources(c)}
      ${this.sep("mdi:tablet-dashboard", "Wo")}${this.ln("mdi:tablet-dashboard", "Wandpanel und Computer", this.tog(c.panel, t("Wandpanel und Computer"), () => this.set({ panel: !c.panel })))}${this.ln("mdi:cellphone", "Handy, solange Rondo offen ist", this.tog(c.phone, t("Handy, solange Rondo offen ist"), () => this.set({ phone: !c.phone })))}${this.push(c)}
      ${this.sep("mdi:repeat", "Wenn niemand reagiert")}${this.chips("again", [["stay", "Stehen lassen"], ["hour", "Nach 1 Std. wieder"], ["once", "Einmal reicht"]])}
      <div class="ln wrap"><ha-icon icon="mdi:weather-night"></ha-icon><span>${t("Ruhe")}</span>${q ? html`<span class="qt">${this.at("Ruhe von", q[0], (v) => this.set({ quiet: [v, q[1]] }))}${t("bis")}${this.at("Ruhe bis", q[1], (v) => this.set({ quiet: [q[0], v] }))}</span>` : nothing}${this.tog(!!q, t("Ruhe"), () => this.set({ quiet: q ? null : ["22:00", "07:00"] }))}</div>
      ${this._bad ? html`<p class="bad" role="alert">${t(this._new ? "Es fehlt noch der Text oder die Uhrzeit oder das Gerät." : "Das ließ sich nicht speichern.")}</p>` : nothing}
      ${this._new ? html`<button class="cta" @click=${() => this.create()}>${t("Erinnerung anlegen")}</button>` : own && this.admin ? html`<button class="del ${this._del ? "sure" : ""}" @click=${() => { if (!this._del) { this._del = true; return; } this.hass.callWS({ type: "rondo/reminder", remove: c.id }).catch(() => {}); this.back(); }}>${t(this._del ? "Wirklich löschen?" : "Erinnerung löschen")}</button>` : nothing}`;
  }
  render() {
    const h = this.hass; if (!h) return nothing; if (!live.server || !live.reminders) return html`<p class="mut">${t("Erinnerungen brauchen die Rondo-Integration.")}</p>`;
    if (this._id) return this.one(this.cur);
    return html`${this.all.map((c) => { const m = this.meta(c); return html`<div class="it t" style="--c:${m.c}"><button class="go" @click=${() => this.open(c.id)} aria-label="${m.n}: ${t("Öffnen")}"><span class="ic ${c.enabled ? "" : "off"}"><ha-icon .icon=${m.i}></ha-icon></span><span class="tx"><b>${m.n}</b><small>${this.line(c)}</small></span></button>${this.tog(c.enabled, m.n, () => { const i = this.all.indexOf(c); this.all[i] = { ...c, enabled: !c.enabled }; this.requestUpdate(); this.send({ id: c.id, enabled: !c.enabled }); })}</div>`; })}
      ${this.admin ? html`<button class="add" @click=${() => this.open("own", { id: `own_${Date.now().toString(36)}`, enabled: true, mode: "time", time: "18:00", days: DAYS, panel: true, phone: true, push: [], again: "stay", quiet: ["22:00", "07:00"] })}><ha-icon icon="mdi:plus"></ha-icon>${t("Eigene Erinnerung")}</button>` : html`<p class="mut">${t("Nur Administratoren können Erinnerungen ändern.")}</p>`}`;
  }
  static styles = [colors, looks, css`:host{display:grid;gap:8px;grid-template-columns:minmax(0,1fr);font-size:14px;--mdc-icon-size:20px}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}p{margin:0;padding:2px 6px}.mut,small{color:var(--mut)}.mut{font-size:13px;line-height:1.45}.bad{color:var(--re)}
    .it{display:flex;align-items:center;gap:8px;min-height:54px;padding:0 12px 0 6px;border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge)}.go{flex:1;min-width:0;display:flex;align-items:center;gap:11px;min-height:54px}.ic{width:42px;height:42px;border-radius:min(21px,var(--r));display:grid;place-items:center;flex:none;color:var(--c);background:color-mix(in srgb,var(--c) var(--sym),var(--btn));--mdc-icon-size:22px}.ic.off{color:var(--mut);background:var(--btn)}.tx{min-width:0;line-height:1.3}.tx b,.tx small{display:block}.tx b{font-weight:600}.tx small{font-size:12.5px}
    .tog{width:46px;height:28px;border-radius:14px;background:color-mix(in srgb,var(--ink) 26%,transparent);position:relative;flex:none;transition:background .2s}.tog::after{content:"";position:absolute;left:3px;top:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .2s}.tog[aria-checked=true]{background:var(--te)}.tog[aria-checked=true]::after{transform:translateX(18px)}.tog:disabled{opacity:.5;cursor:default}
    .sep{display:flex;align-items:center;gap:9px;padding:10px 4px 0;--mdc-icon-size:18px}.sep h3{font-size:14.5px;font-weight:620;margin:0}.sep i{flex:1;height:1.5px;background:var(--line)}
    .ln{display:flex;align-items:center;gap:12px;min-height:50px;padding:4px 12px 4px 16px;border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge)}.ln>span:not(.qt){flex:1;min-width:0}.wrap{flex-wrap:wrap}.wrap>.cs{flex:1 1 100%;padding-bottom:8px}.qt{display:flex;align-items:center;gap:7px;color:var(--mut)}.col{display:grid;gap:4px;padding:10px 14px 12px}.col label{color:var(--mut);font-size:12.5px;padding-left:2px}
    .cs{display:flex;gap:7px;flex-wrap:wrap}.chip{min-height:40px;border-radius:min(20px,var(--r));padding:0 15px;box-shadow:inset 0 0 0 1.5px var(--line);font-weight:560;font-size:13px}.chip[aria-pressed=true]{box-shadow:inset 0 0 0 1.5px var(--te);background:color-mix(in srgb,var(--te) 24%,transparent)}.chip:disabled{cursor:default}.dy{flex:1;padding:0;text-align:center;min-width:42px}
    select,input{font:inherit;color:var(--ink);background:var(--btn);border:0;border-radius:min(14px,var(--r));height:40px;padding:0 11px;min-width:0;color-scheme:dark}:host([look~=light]) :is(select,input),:host([look~=glass-light]) :is(select,input){color-scheme:light}option{background:#2a2b30;color:#f2f3f5}.col input{width:100%}:host([look~=mirror]) :is(select,input,.it,.ln){box-shadow:inset 0 0 0 1px var(--ring)}
    .add,.del,.cta{height:46px;border-radius:min(23px,var(--r));display:flex;align-items:center;justify-content:center;gap:8px;font-weight:600}.add{box-shadow:inset 0 0 0 1.5px var(--line);color:var(--mut)}.cta{background:var(--te);color:#0a0b0d;margin-top:6px}.del{color:var(--re);margin-top:6px}.del.sure{background:var(--re);color:#0a0b0d}`];
}
const NONE: Record<string, string> = { trash: "Keine Abfalltermine gefunden", rain: "Keine Fensterkontakte gefunden", done: "Kein passendes Gerät gefunden", event: "Kein Kalender gefunden", open: "Keine Fensterkontakte im Haus gefunden", battery: "Keine Batterien gefunden" };
