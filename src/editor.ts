import { jobSources } from "./jobs.ts";
import { KIND as JOB } from "./job.ts";
import { LitElement, html, css, nothing } from "lit";
import { dump, load } from "js-yaml";
import { KINDS, MAX_BUTTONS, ROOM_KEYS, expand, insert, isList, list, live, merged, move, roomKeys, readPart, tidy, validate, without, writePart, type ListPart, type Obj, type Sel } from "./config.ts";
import { areaOf, contents, discover, dom, fake, gadget, label, type Hass } from "./ha.ts";
import { effective, iconOf, palette, SECTIONS, target, tracked, usable, WORDS, type Eff } from "./auto.ts";
import { cars } from "./vehicle.ts";
import { board, itemMeta, itemsOf } from "./extra.ts";
import { DEMO_AREAS, demo } from "./demo.ts";
import { cardOf, cardsOf, loadHelpers } from "./foreign.ts";
import { root } from "./extra.ts";
import { openings, TRADES } from "./trade.ts";
import { cals, PAL } from "./cal.ts";
import { COLOR_OPTS, named } from "./style.ts";
import { targets } from "./plan.ts";
import { LAMPS, lampAuto, lampSet } from "./lamp.ts";
import { PARTS, fields, type Field } from "./fields.ts";
import { settings } from "./settings.ts";
import { openSettings } from "./settings-ui.ts";
import { camsOf } from "./cam.ts";
import { setLang, t } from "./i18n.ts";
import { colors } from "./style.ts";
import { cfgRef, modal, ui } from "./ui.ts";

/** Gemeinsamer Zustand, damit Dialog und großer Editor immer dasselbe zeigen. */
class Store extends EventTarget {
  cfg: Obj = {}; past: Obj[] = []; future: Obj[] = []; sel: Sel = { part: "tile" }; view = "simple"; test = "now"; exp = false; wide = false; hass: Hass;
  private last = { k: "", t: 0 };
  ping() { this.dispatchEvent(new Event("change")); }
  emit() { this.ping(); this.dispatchEvent(new Event("config")); }
  set(c: Obj, key = "") {
    c = tidy(c); if (JSON.stringify(c) === JSON.stringify(this.cfg)) return;
    const now = Date.now(); if (!key || key !== this.last.k || now - this.last.t > 900) this.past.push(this.cfg);
    this.last = { k: key, t: now }; this.future = []; this.cfg = c; this.emit();
  }
  step(from: Obj[], to: Obj[]) { if (!from.length) return; to.push(this.cfg); this.cfg = from.pop()!; this.last.k = ""; if (this.sel.index !== undefined) this.sel = { part: this.sel.part }; this.emit(); }
  select(s: Sel) { this.sel = s; if (s.part === "footer") this.exp = true; this.ping(); }
}
const same = (a: Sel, b: Sel) => a.part === b.part && a.index === b.index;
type Zone = ListPart;
interface Src { zone?: Zone; index?: number; item: any; n: string; i: string }
interface Over { zone: Zone | "trash"; index: number; m?: { x: number; y: number; w: number; h: number } }
// Was aus einem Baustein wird, wenn er zwischen Kachel und ausgeklapptem Bereich wechselt
const none = (l: string[]) => Object.fromEntries(l.map((w) => [w, ""]));
const TO: Record<string, Obj> = { buttons: { ...none(Object.keys(SECTIONS)), plan: "", climate: "temperature", brightness: "light", lamps: "light", white: "color", presets: "color", tilt: "cover" }, footer: { ...none(Object.keys(SECTIONS)), hvac: "climate", fanmode: "climate", light: "brightness", up: "cover", stop: "cover", down: "cover", minus: "temperature", plus: "temperature", power: "" }, badge: {}, popup: none(WORDS), items: {} };
const KIND: Record<string, string> = { section: "Abschnitt", nav: "Navigationsleiste", chips: "Knopfreihe", window: "Freies Fenster", beside: "Raum neben der Liste", trade: "Gewerk", alerts: "Wichtige Meldungen", energy: "Strom", playing: "Läuft gerade", values: "Mehrere Werte", car: "Auto" };

export class RondoEditor extends LitElement {
  static properties = { store: { attribute: false }, big: { type: Boolean, reflect: true }, _y: { state: true }, _err: { state: true }, _g: { state: true }, _msg: { state: true }, _q: { state: true } };
  declare store: Store; declare big: boolean; declare _y?: string; declare _err?: string; declare _msg?: string; declare _q: string;
  declare _g?: Src & { x: number; y: number; over?: Over };
  private skip = 0; private mt: any; private live = false; private e!: Eff;
  constructor() { super(); this._q = ""; }
  private on = () => this.requestUpdate();
  connectedCallback() {
    super.connectedCallback(); this.store?.addEventListener("change", this.on); settings.addEventListener("change", this.on); this.addEventListener("rondo-select", this.pick as any);
    // Während des Ziehens darf das Handy nicht scrollen
    this.addEventListener("touchmove", (e) => { if (this.live && e.cancelable) e.preventDefault(); }, { passive: false });
  }
  disconnectedCallback() { super.disconnectedCallback(); this.store?.removeEventListener("change", this.on); settings.removeEventListener("change", this.on); }
  private pick = (e: CustomEvent) => { if (Date.now() - this.skip > 300) this.store.select(e.detail); };
  /** Was die Kachel wirklich zeigt: gemeinsamer Raum mit den Abweichungen dieser Kachel. */
  private get c() { return merged(this.store.cfg); }
  private get room(): Obj { const c = this.store.cfg; return (c.area && !c.kind && live.rooms[c.area]) || {}; }
  private get h() { return this.store.cfg.demo ? demo.hass(this.store.hass) : this.store.hass; }
  private items(z: string): any[] { return z === "items" ? itemsOf(this.c) : (this.e as any)[z] ?? []; }
  private meta(z: Zone, raw: any) {
    const b = expand(z, raw);
    if (z === "items") return { ...itemMeta(this.h, b), open: false };
    if (z === "footer" && b.card) return { n: t("HA-Karte"), i: "mdi:card-plus-outline", open: false };
    if (z === "badge") { const w = b.entity === "window", m = b.entity === "motion"; return { n: w ? t("Offene Fenster des Raums") : m ? t("Bewegung im Raum") : label(this.h, b.entity), i: b.icon ?? (w ? "mdi:window-open-variant" : m ? "mdi:motion-sensor" : iconOf(this.h, b.entity)), open: false }; }
    if (z === "popup" && (b.card || SECTIONS[b.entity])) return b.card ? { n: `${t("HA-Karte")}: ${b.card.type ?? ""}`, i: "mdi:card-plus-outline", open: false } : { n: t(SECTIONS[b.entity][0]), i: SECTIONS[b.entity][1], open: false };
    const x = target(this.h, this.c, this.e.r, this.e.o, b.entity);
    return { n: b.name ?? x.name, i: b.icon ?? x.icon, open: b.entity === "temperature" && !this.e.r.temp && this.e.r.temps.length > 1 };
  }
  private partName(s: Sel) { return s.part === "tile" ? t("Kachel") : s.index !== undefined && isList(s.part) && this.items(s.part)[s.index] !== undefined ? this.meta(s.part, this.items(s.part)[s.index]).n : t(PARTS.find((p) => p.p === s.part)!.n); }
  private get tile() { const c = this.c; return c.name ?? (c.kind && !c.area ? t(KIND[c.kind] ?? "Kachel") : c.entity ? label(this.h, c.entity) : this.h.areas?.[c.area]?.name) ?? t(c.kind === "section" ? "Abschnitt" : "Kachel"); }
  private get parts() { const k = this.c.kind; return k === "nav" || k === "chips" || k === "alerts" || k === "values" ? PARTS.filter((p) => p.p === "items") : KINDS.includes(k) || (!k && ["weather", "calendar", "camera", "select", "input_select"].includes(dom(this.c.entity))) ? [] : this.c.kind === "section" ? PARTS.filter((p) => p.p === "icon" || p.p === "name") : PARTS.filter((p) => p.p !== "items" && !(this.c.entity && p.p === "popup")); }
  private say(m: string) { this._msg = t(m); clearTimeout(this.mt); this.mt = setTimeout(() => (this._msg = undefined), 4500); }

  // ---------- Ziehen: sortieren, hinzufügen, entfernen, verschieben ----------
  private origin = [0, 0];
  private grab(e: PointerEvent, src: Src) {
    if (e.button) return;
    const x0 = e.clientX, y0 = e.clientY, touch = e.pointerType === "touch", id = e.pointerId; let hold: any, roll: any;
    const start = (x: number, y: number) => { this.live = true; const r = this.renderRoot.querySelector(".ed")!.getBoundingClientRect(); this.origin = [r.left, r.top]; this._g = { ...src, x, y }; navigator.vibrate?.(12); };
    const mv = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      if (!this.live) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 7) return; if (touch) return end(); start(m.clientX, m.clientY); }
      this._g = { ...this._g!, x: m.clientX, y: m.clientY, over: this.over(m.clientX, m.clientY, src) };
    };
    const end = () => { clearTimeout(hold); clearInterval(roll); this.live = false; this._g = undefined; removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", end); removeEventListener("keydown", esc, true); };
    const up = () => { const o = this._g?.over, was = this.live; end(); if (was) { this.skip = Date.now(); if (o) this.drop(src, o); } };
    const esc = (k: KeyboardEvent) => { if (k.key === "Escape" && this.live) { k.preventDefault(); k.stopPropagation(); this.skip = Date.now(); end(); } };
    // Mit dem Finger erst kurz halten, damit Scrollen weiter möglich ist
    if (touch) hold = setTimeout(() => start(x0, y0), 230);
    addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", end); addEventListener("keydown", esc, true);
    // Am oberen und unteren Rand scrollt die Spalte unter dem Zeiger mit
    roll = setInterval(() => {
      const g = this._g; if (!this.live || !g) return;
      const el = [...this.renderRoot.querySelectorAll<HTMLElement>(".list,.pre,.set,.grid")].find((x) => { const b = x.getBoundingClientRect(); return x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(x).overflowY) && g.x >= b.left && g.x <= b.right; });
      if (!el) return; const b = el.getBoundingClientRect(), d = g.y < b.top + 40 ? -12 : g.y > b.bottom - 40 ? 12 : 0, was = el.scrollTop;
      if (d) { el.scrollTop += d; if (el.scrollTop !== was) this._g = { ...g, over: this.over(g.x, g.y, src) }; }
    }, 16);
  }
  private over(x: number, y: number, src: Src): Over | undefined {
    const inside = (r?: DOMRect, m = 0) => !!r && r.height > 6 && x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m, q = (s: string) => this.renderRoot.querySelector(s)?.getBoundingClientRect();
    const card = this.renderRoot.querySelector("rondo-card")?.shadowRoot, cq = (s: string) => card?.querySelector(s)?.getBoundingClientRect();
    if (src.zone && inside(q(".trash"), 6)) return { zone: "trash", index: 0 };
    const at = (zone: Zone, els: Element[], horiz: boolean, box: DOMRect): Over => {
      const rs = els.map((e) => e.getBoundingClientRect()); let i = rs.findIndex((r) => (horiz ? x < r.left + r.width / 2 : y < r.top + r.height / 2)); if (i < 0) i = rs.length;
      const a = rs[i], b = rs[i - 1];
      return { zone, index: i, m: horiz ? { x: (a ? a.left - 3 : b ? b.right + 1 : box.right - 10) - 1, y: box.top + 5, w: 4, h: box.height - 10 } : { x: box.left + 8, y: (a ? a.top - 6 : b ? b.bottom + 2 : box.top + 4) - 1, w: box.width - 16, h: 4 } };
    };
    for (const z of ["badge", "buttons", "footer", "popup", "items"] as Zone[]) { const el = this.renderRoot.querySelector(`.list [data-zone=${z}]`), r = el?.getBoundingClientRect(); if (inside(r)) return (z === "badge" && src.zone !== "badge") || (z === "items") !== ["nav", "chips", "alerts", "values"].includes(this.c.kind) ? undefined : at(z, [...el!.querySelectorAll("[data-i]")], false, r!); }
    if (src.zone === "badge") return undefined;
    if (this.c.kind) { const bar = this.renderRoot.querySelector("rondo-card")?.shadowRoot?.querySelector("rondo-extra")?.shadowRoot, box = bar?.querySelector("nav,.row")?.getBoundingClientRect(); return inside(box, 10) ? at("items", [...bar!.querySelectorAll("[data-i]")], true, box!) : undefined; }
    const row = cq(".r"), more = cq(".more");
    if (inside(row, 8)) return at("buttons", [...card!.querySelectorAll(".kn>[data-part=buttons]")], true, row!);
    if (inside(more, 4)) return at("footer", [...card!.querySelectorAll(".fi")], false, more!);
    if (inside(q(".pad"), 6)) return { zone: "footer", index: this.items("footer").length };
  }
  private conv(z: Zone, item: any): any {
    if (z === "items") return item;
    if (item?.card) return z === "footer" || z === "popup" ? item : undefined;
    const b = expand(z, item), m = TO[z][b.entity]; if (m === "") return undefined;
    const o: Obj = { entity: m ?? b.entity }; for (const k of ["name", "icon", "confirm", "color"]) if (b[k] !== undefined && b[k] !== false && b[k] !== "auto") o[k] = b[k];
    return Object.keys(o).length === 1 ? o.entity : o;
  }
  private drop(src: Src, o: Over) {
    const s = this.store, c: Obj = { ...s.cfg }, ent = (x: any) => (typeof x === "object" && !x.entity ? JSON.stringify(x.card ? Math.random() : x) : expand("buttons", x).entity);
    if (o.zone === "trash") { c[src.zone!] = without(this.items(src.zone!), src.index!); s.sel = { part: src.zone! }; return s.set(c); }
    if (src.zone === o.zone) { const to = o.index > src.index! ? o.index - 1 : o.index; if (to === src.index) return; c[o.zone] = move(this.items(o.zone), src.index!, o.index); s.sel = { part: o.zone, index: to }; return s.set(c); }
    const it = this.conv(o.zone, src.item), l = this.items(o.zone);
    if (it === undefined) return this.say("Das passt dort nicht hin.");
    if (l.some((x) => ent(x) === ent(it))) return this.say("Das gibt es dort schon.");
    if (o.zone === "buttons" && l.length >= MAX_BUTTONS) return this.say("Vier Knöpfe sind das Maximum. Zieh einen heraus oder leg das Element in den ausgeklappten Bereich.");
    if (src.zone) c[src.zone] = without(this.items(src.zone), src.index!);
    c[o.zone] = insert(l, o.index, it); s.sel = { part: o.zone, index: o.index }; if (o.zone === "footer") s.exp = true; s.set(c);
  }
  private fromCard = (e: PointerEvent) => {
    const el = (e.composedPath() as HTMLElement[]).find((x) => x.dataset?.i !== undefined && x.dataset.part); if (!el) return;
    const zone = el.dataset.part as Zone, index = +el.dataset.i!, item = this.items(zone)[index]; if (item === undefined) return;
    this.grab(e, { zone, index, item, ...this.meta(zone, item) });
  };
  /** Dasselbe ohne Ziehen: Alt und Pfeiltasten sortieren, Entfernen löscht. */
  private keyMove(e: KeyboardEvent, z: Zone, i: number) {
    const d = e.altKey ? (e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0) : 0, l = this.items(z), s = this.store;
    if (e.key === "Delete") { e.preventDefault(); s.sel = { part: z }; return s.set({ ...s.cfg, [z]: without(l, i) }); }
    const to = i + d; if (!d || to < 0 || to >= l.length) return;
    e.preventDefault(); s.sel = { part: z, index: to }; s.set({ ...s.cfg, [z]: move(l, i, d > 0 ? to + 1 : to) });
    this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(`.list [data-zone=${z}] [data-i="${to}"]`)?.focus());
  }
  private add(item: any) {
    const s = this.store, z: Zone = this.c.kind ? "items" : item.card && s.sel.part !== "popup" ? "footer" : s.sel.part === "badge" || s.sel.part === "popup" ? s.sel.part : s.sel.part === "footer" || TO.buttons[item] || this.items("buttons").length >= MAX_BUTTONS ? "footer" : "buttons";
    this.drop({ item, n: "", i: "" }, { zone: z, index: this.items(z).length });
  }

  // ---------- Bereiche ----------
  private short(p: string) {
    const c = this.c;
    if (Object.keys(this.room).length && roomKeys(p as any).some((k) => this.store.cfg[k] !== undefined && this.room[k] !== undefined)) return t("weicht ab");
    if (p === "icon") return expand("icon", c.icon).icon ? t("eigenes") : c.entity ? "" : t("vom Raum");
    if (p === "name") return c.values?.length ? String(c.values.length) : "";
    if (p === "slider") { const s = expand("slider", c.slider); return s.entity === "none" ? t("aus") : c.slider === undefined ? t("automatisch") : ""; }
    return list(c[p]) ? String(list(c[p])!.length) : t("automatisch");
  }
  private row(p: Sel, icon: string, name: string, info = "", raw?: any) {
    const s = this.store, on = same(s.sel, p), z = p.part as Zone, i = p.index;
    return html`<button class="li ${on ? "on" : ""} ${i !== undefined ? "sub" : ""}" aria-current=${on} data-i=${i ?? nothing} @click=${() => Date.now() - this.skip > 300 && s.select(p)}
      @pointerdown=${(e: PointerEvent) => i !== undefined && this.grab(e, { zone: z, index: i, item: raw, n: name, i: icon })} @keydown=${(e: KeyboardEvent) => i !== undefined && this.keyMove(e, z, i)}>
      <ha-icon .icon=${icon}></ha-icon><span>${name}</span><em>${info}</em>${i !== undefined ? html`<ha-icon class="grip" icon="mdi:drag"></ha-icon>` : nothing}</button>`;
  }
  private parts_() {
    const s = this.store, c = this.c;
    return html`<nav class="list" aria-label=${t("Teile dieser Kachel")}><h3>${t("Teile dieser Kachel")}</h3>${this.row({ part: "tile" }, "mdi:card-outline", t("Kachel"), t({ mini: "Mini", half: "Halb", large: "Groß" }[c.size as string] ?? "Zeile"))}
      ${this.parts.map((p) => html`${this.row({ part: p.p }, p.i, t(p.n), this.short(p.p))}${isList(p.p) ? html`<div data-zone=${p.p}>${this.items(p.p).map((b, i) => { const m = this.meta(p.p as Zone, b); return this.row({ part: p.p, index: i }, m.i, m.n, m.open ? t("auswählen") : "", b); })}</div>` : nothing}`)}
      </nav>`;
  }
  /** Schmale Ansicht: dieselbe Liste als Tasten. */
  private chips() {
    const s = this.store, z = s.sel.part, chip = (p: Sel, i: string, n: string) => html`<button class="chip" aria-pressed=${p.index === undefined ? s.sel.part === p.part : same(s.sel, p)} @click=${() => s.select(p)}><ha-icon .icon=${i}></ha-icon>${n}</button>`;
    return html`<nav class="chips" aria-label=${t("Teile dieser Kachel")}><div>${chip({ part: "tile" }, "mdi:card-outline", t("Kachel"))}${this.parts.map((p) => chip({ part: p.p }, p.i, t(p.n)))}</div>
      ${isList(z) && this.items(z).length ? html`<div>${this.items(z).map((b, i) => { const m = this.meta(z, b); return chip({ part: z, index: i }, m.i, m.open ? `${m.n}: ${t("auswählen")}` : m.n); })}</div>` : nothing}</nav>`;
  }
  private trash() { return html`<div class="trash ${this._g?.zone ? "show" : ""} ${this._g?.over?.zone === "trash" ? "hot" : ""}"><ha-icon icon="mdi:delete-outline"></ha-icon>${t("Hier ablegen zum Entfernen")}</div>`; }
  private preview() {
    const s = this.store, c = this.c, ids = tracked(this.h, c, this.e), sect = !!c.kind, exp = c.size === "large" || s.exp || !!this._g;
    const kind = KINDS.includes(c.kind); const T = [["now", "Jetzt", "mdi:play"], ["on", "Alles an", "mdi:power-on"], ["off", "Alles aus", "mdi:power-off"], ...(this.e.r.covers.length ? [["move", "Fährt", "mdi:window-shutter-cog"]] : []), ["gone", "Nicht erreichbar", "mdi:alert-circle-outline"]];
    return html`<section class="pre" aria-label=${t("Vorschau")}><div class="top"><div class="seg" role="group">${[[false, "Handy", "mdi:cellphone"], [true, "Breit", "mdi:tablet"]].map((x) => html`<button aria-pressed=${s.wide === x[0]} @click=${() => { s.wide = x[0] as boolean; s.ping(); }}>${t(x[1] as string)}</button>`)}</div>
        ${sect || kind || c.size === "large" || (c.size && c.size !== "row") ? nothing : html`<div class="seg" role="group">${[[false, "Zugeklappt"], [true, "Ausgeklappt"]].map((x) => html`<button aria-pressed=${s.exp === x[0]} @click=${() => { s.exp = x[0] as boolean; s.ping(); }}>${t(x[1] as string)}</button>`)}</div>`}</div>
      <div class="stage ${s.wide ? "wide" : ""}" @pointerdown=${this.fromCard}>${s.sel.part === "popup" ? html`<div class="winp" inert><rondo-window inline .hass=${fake(this.h, s.test, ids)} .stack=${[s.cfg]}></rondo-window></div>` : html`<rondo-card edit .hass=${fake(this.h, s.test, ids)} .sel=${s.sel} .expanded=${exp} ${cfgRef(s.cfg)}></rondo-card>`}
        ${this._g && this._g.zone !== "badge" && !this.items("footer").length ? html`<div class="pad">${t("Ausgeklappter Bereich")}</div>` : nothing}
        ${this.big ? nothing : this.trash()}</div>
      ${this._msg ? html`<p class="warn" role="status">${this._msg}</p>` : nothing}
      ${sect ? nothing : html`<p class="mut hint">${t("Antippen wählt ein Teil aus. Ziehen sortiert, auch zwischen Kachel und ausgeklapptem Bereich.")}</p>
      <div class="test"><h4>${t("Zustand testen")}</h4><div class="chipr">${T.map((x) => html`<button class="chip" aria-pressed=${s.test === x[0]} @click=${() => { s.test = x[0]; s.ping(); }}><ha-icon .icon=${x[2]}></ha-icon>${t(x[1])}</button>`)}</div></div>`}</section>`;
  }
  /** Vorrat für Navigationsleiste und Knopfreihe. */
  private shelfItems() {
    const h = this.h, q = this._q.trim().toLowerCase(), hit = (n: string) => !q || n.toLowerCase().includes(q), only = this.c.kind === "values", num = (id: string) => dom(id) === "sensor" && !!h.states[id].attributes.state_class && !this.items("items").some((x) => (x.entity ?? x) === id);
    const pill = (item: any) => { const m = itemMeta(h, expand("items", item)); return hit(m.n) ? html`<button class="chip pal" @pointerdown=${(e: PointerEvent) => this.grab(e, { item, n: m.n, i: m.i })} @click=${() => Date.now() - this.skip > 300 && (this.add(item), (this._q = ""))}><ha-icon .icon=${m.i}></ha-icon>${m.n}<ha-icon icon="mdi:plus"></ha-icon></button>` : nothing; };
    const devs = only ? Object.keys(h.states).filter((id) => num(id) && hit(label(h, id) + id) && (q || ["power", "temperature"].includes(h.states[id].attributes.device_class))).slice(0, 24) : q ? Object.keys(h.states).filter((id) => hit(label(h, id) + id)).slice(0, 24) : ["zone.home", ...Object.keys(h.states).filter((id) => ["person", "weather", "alarm_control_panel"].includes(dom(id)))].filter((id) => h.states[id]).slice(0, 8);
    const G = (n: string, l: any[]) => (l.length ? html`<h4>${t(n)}</h4><div class="chipr">${l.map(pill)}</div>` : nothing);
    return html`<div class="shelf"><h4>${t("Hinzufügen")}</h4><input type="search" aria-label=${t("Ansicht, Raum oder Gerät suchen")} placeholder=${t("Ansicht, Raum oder Gerät suchen")} .value=${this._q} @input=${(e: any) => (this._q = e.target.value)}>
      ${only ? nothing : html`${G("Ansichten", board.views.map((v) => ({ path: v.path })))}${G("Fenster", board.frees.map((f) => ({ window: f.id })))}${G("Räume", Object.keys(h.areas ?? {}).map((area) => ({ area })))}`}${G("Geräte", devs)}</div>`;
  }
  /** Vorrat zum Hineinziehen. */
  private shelf() {
    if (this.c.kind) return this.shelfItems();
    const h = this.h, p = palette(h, this.c, this.e), win = this.store.sel.part === "popup", used = new Set((win ? this.items("popup") : [...this.items("buttons"), ...this.items("footer")]).map((b) => expand("buttons", b).entity)), q = this._q.trim().toLowerCase(), badge = this.store.sel.part === "badge";
    const pill = (item: string, n: string, i: string) => html`<button class="chip pal" @pointerdown=${(e: PointerEvent) => !badge && this.grab(e, { item, n, i })} @click=${() => Date.now() - this.skip > 300 && (this.add(item), (this._q = ""))}><ha-icon .icon=${i}></ha-icon>${n}<ha-icon icon="mdi:plus"></ha-icon></button>`;
    let word = badge ? [["window", t("Offene Fenster des Raums"), "mdi:window-open-variant"], ["motion", t("Bewegung im Raum"), "mdi:motion-sensor"]].filter((w) => !this.items("badge").some((b) => expand("badge", b).entity === w[0])) : win ? Object.keys(SECTIONS).filter((w) => !used.has(w)).map((w) => [w, t(SECTIONS[w][0]), SECTIONS[w][1]]) : p.word.filter((w) => !used.has(w)).map((w) => { const x = target(h, this.c, this.e.r, this.e.o, w); return [w, x.name, x.icon]; });
    const fit = (id: string) => (badge ? ["binary_sensor", "lock", "switch", "update"].includes(dom(id)) : usable(h, id) && !used.has(id));
    let ids = (badge ? Object.keys(h.states).filter((id) => areaOf(h, id) && areaOf(h, id) === this.c.area) : p.devices).filter(fit);
    if (q) { word = word.filter((w) => w[1].toLowerCase().includes(q)); ids = Object.keys(h.states).filter((id) => fit(id) && (label(h, id) + id).toLowerCase().includes(q)).slice(0, 24); }
    return html`<div class="shelf"><h4>${t("Hinzufügen")}</h4><p class="mut">${badge ? "" : t("Auf die Kachel ziehen oder antippen")}</p><input type="search" aria-label=${t("Gerät suchen")} placeholder=${t("Gerät suchen")} .value=${this._q} @input=${(e: any) => (this._q = e.target.value)}>
      <div class="chipr">${word.map((w) => pill(w[0], w[1], w[2]))}${ids.map((id) => pill(id, label(h, id), iconOf(h, id)))}${badge || q ? nothing : pill({ card: { type: "vertical-stack", cards: [] } } as any, t("HA-Karte"), "mdi:card-plus-outline")}</div>${word.length + ids.length ? nothing : html`<p class="mut">${t("Nichts Passendes gefunden.")}</p>`}</div>`;
  }

  /** Wer einen gemeinsamen Wert ändert, beginnt mit ihm und nicht bei null. */
  private setv(k: string, v: any) { const s = this.store, p = s.sel.part, base: Obj = { ...s.cfg }; if (p !== "tile" && !isList(p)) for (const q of roomKeys(p)) if (base[q] === undefined && this.room[q] !== undefined) base[q] = this.room[q]; if (v === "" && ["close", "min"].includes(k)) v = undefined; if (["close", "min"].includes(k) && !isNaN(+v)) v = +v; s.set(writePart(base, s.sel, k, v, isList(s.sel.part) ? this.items(s.sel.part) : undefined), s.sel.part + s.sel.index + k); }
  private entity(f: Field, v: Obj) {
    const c = this.c, h = this.h, area = c.area ?? (c.entity && areaOf(h, c.entity)), all = Object.keys(h.states).filter((id) => !h.entities?.[id]?.hidden && f.d!(h, id)), here = all.filter((id) => area && areaOf(h, id) === area);
    const by = (a: string, b: string) => label(h, a).localeCompare(label(h, b)), cur = v[f.k] ?? "", opt = (id: string) => html`<option value=${id} ?selected=${cur === id}>${label(h, id)}</option>`, known = !cur || all.includes(cur) || f.words?.some((w) => w[0] === cur);
    return html`<select id=${f.k} @change=${(e: any) => this.setv(f.k, e.target.value)}><option value="" ?selected=${!cur}>${t(f.ph ?? "Keine Auswahl")}</option>
      ${known ? nothing : html`<option value=${cur} selected>${cur} (${t("nicht gefunden")})</option>`}${f.words?.map((w) => html`<option value=${w[0]} ?selected=${cur === w[0]}>${t(w[1])}</option>`)}
      ${here.length ? html`<optgroup label=${t("In diesem Raum")}>${here.sort(by).map(opt)}</optgroup>` : nothing}<optgroup label=${t("Andere Räume")}>${all.filter((i) => !here.includes(i)).sort(by).map(opt)}</optgroup></select>`;
  }
  private control(f: Field, v: Obj) {
    const cur = v[f.k], set = (x: any) => this.setv(f.k, x);
    switch (f.t) {
      case "entity": return this.entity(f, v);
      case "area": return html`<select id=${f.k} @change=${(e: any) => set(e.target.value)}><option value="">${t("Kein Raum")}</option>${Object.values<any>(this.h.areas || {}).sort((a, b) => a.name.localeCompare(b.name)).map((a) => html`<option value=${a.area_id} ?selected=${a.area_id === cur}>${a.name}</option>`)}</select>`;
      case "select": return html`<select id=${f.k} @change=${(e: any) => set(e.target.value)}>${f.o!.map((o) => html`<option value=${o[0]} ?selected=${o[0] === String(cur ?? "")}>${t(o[1])}</option>`)}</select>`;
      case "action": { const obj = cur && typeof cur === "object"; return html`<select id=${f.k} @change=${(e: any) => set(e.target.value === "custom" ? { action: "more-info" } : e.target.value)}>${f.o!.map((o) => html`<option value=${o[0]} ?selected=${o[0] === (obj ? "custom" : cur)}>${t(o[1])}</option>`)}</select>${obj ? html`<ha-selector class="full" .hass=${this.h} .selector=${{ ui_action: {} }} .value=${cur} @value-changed=${(e: CustomEvent) => { e.stopPropagation(); set(e.detail.value); }}></ha-selector>` : nothing}`; }
      case "seg": return html`<div class="seg" role="group" aria-label=${t(f.l)}>${f.o!.map((o) => html`<button aria-pressed=${o[0] === cur} @click=${() => set(o[0])}>${t(o[1])}</button>`)}</div>`;
      case "toggle": return html`<button class="tog" role="switch" aria-checked=${f.lock || !!cur} ?disabled=${f.lock} aria-label=${t(f.l)} @click=${() => set(!cur)}></button>`;
      case "color": return html`<div class="cols" role="group" aria-label=${t(f.l)}>${f.o!.map((o) => html`<button class="dot ${o[0]}" title=${t(o[1])} aria-label=${t(o[1])} aria-pressed=${o[0] === cur} @click=${() => set(o[0])}></button>`)}</div>`;
      case "lamps": { const all = Object.keys(this.h.states).filter((id) => dom(id) === "light" && areaOf(this.h, id) === this.c.area), on = new Set(this.e.r.lights); return html`<div class="chipr full">${all.map((id) => html`<button class="chip" aria-pressed=${on.has(id)} @click=${() => { on.has(id) ? on.delete(id) : on.add(id); set([...on]); }}>${label(this.h, id)}</button>`)}</div>`; }
      case "kinds": {
        // Gilt für die Lampe selbst, also auf jeder Kachel und allen Dashboards
        const h = this.h, ids = this.c.entity ? [this.c.entity as string] : [...new Set([...contents(h, discover(h, this.c)).lights, ...this.e.r.lights])], all = settings.all.lamps ?? {};
        return ids.length ? html`<div class="full kinds">${ids.map((id) => html`<label><ha-icon .icon=${iconOf(h, id)}></ha-icon><span>${label(h, id)}</span><select aria-label="${t("Art der Leuchte")}: ${label(h, id)}" @change=${(e: any) => { const n = { ...all }; if (e.target.value) n[id] = e.target.value; else delete n[id]; settings.set(this.store.hass, "system", "lamps", Object.keys(n).length ? n : undefined); }}><option value="" ?selected=${!lampSet(id)}>${t("Automatisch")}: ${h.entities?.[id]?.icon ? t("Symbol aus Home Assistant") : t(LAMPS[lampAuto(h, id)][0])}</option>${Object.entries(LAMPS).map(([k, x]) => html`<option value=${k} ?selected=${lampSet(id) === k}>${t(x[0])}</option>`)}</select></label>`)}<p class="mut">${t("Rondo erkennt die Art am Namen. Deine Auswahl gilt überall in Rondo.")}</p></div>` : html`<p class="mut">${t("Hier gibt es keine Lampen.")}</p>`;
      }
      case "picks": { const off: string[] = cur ?? []; return html`<div class="chipr">${(f.o ?? []).map(([k, l]) => html`<button class="chip" aria-pressed=${!off.includes(k)} @click=${() => { const n = off.includes(k) ? off.filter((x) => x !== k) : [...off, k]; set(n.length ? n : undefined); }}>${t(l)}</button>`)}</div>`; }
      case "cars": {
        // Ein Auto kann aus mehreren Integrationen kommen, das erste Gerät gibt den Namen
        const h = this.h, on: string[] = [this.c.device, ...(this.c.devices ?? [])].filter(Boolean), s2 = this.store, put = (l: string[]) => { const { device: _a, devices: _b, ...r } = s2.cfg; s2.set({ ...r, ...(l[0] ? { device: l[0] } : {}), ...(l.length > 1 ? { devices: l.slice(1) } : {}) } as Obj); };
        return html`<div class="chipr">${[...new Set([...on, ...cars(h)])].map((d) => html`<button class="chip" aria-pressed=${on.includes(d)} @click=${() => put(on.includes(d) ? on.filter((x) => x !== d) : [...on, d])}><ha-icon icon="mdi:car"></ha-icon>${h.devices?.[d]?.name_by_user ?? h.devices?.[d]?.name ?? d}${h.devices?.[d]?.manufacturer ? ` (${h.devices[d].manufacturer})` : ""}</button>`)}</div>`;
      }
      case "jobs": {
        const h = this.h, off: string[] = cur ?? [], S = jobSources(h, this.c); return S.length ? html`<div class="chipr full">${S.map((s) => html`<button class="chip" aria-pressed=${!off.includes(s.key)} @click=${() => { const n = off.includes(s.key) ? off.filter((x) => x !== s.key) : [...off, s.key]; set(n.length ? n : undefined); }}><ha-icon .icon=${JOB[s.kind].i}></ha-icon>${s.name}</button>`)}</div>` : html`<p class="mut">${t("Keine passenden Geräte gefunden")}</p>`;
      }
      case "cams": {
        const h = this.h, on = camsOf(this.c), all = [...new Set([...on, ...Object.keys(h.states).filter((id) => dom(id) === "camera" && !h.entities?.[id]?.hidden).sort((a, b) => label(h, a).localeCompare(label(h, b)))])], put = (l: string[]) => { const { entity: _e, ...r } = this.c; this.store.set({ ...r, cameras: l.length ? l : undefined } as Obj); };
        return html`<div class="chipr full">${all.map((id) => html`<button class="chip" aria-pressed=${on.includes(id)} @click=${() => put(on.includes(id) ? on.filter((x) => x !== id) : [...on, id])}><ha-icon icon="mdi:cctv"></ha-icon>${label(h, id)}</button>`)}</div>`;
      }
      case "cals": {
        const h = this.h, all = Object.keys(h.states).filter((id) => dom(id) === "calendar").sort((a, b) => label(h, a).localeCompare(label(h, b))), on = cals(this.c), put = (l: string[]) => { const c = { ...this.c, entity: l[0], calendars: l.length > 1 ? l : undefined }, k = Object.fromEntries(Object.entries(this.c.colors ?? {}).filter(([id]) => l.includes(id))); this.store.set({ ...c, colors: Object.keys(k).length ? k : undefined }); };
        return html`<div class="full kinds">${all.map((id) => { const i = on.indexOf(id), c = this.c.colors?.[id]; return html`<label><button class="tog" role="switch" aria-checked=${i >= 0} aria-label=${label(h, id)} ?disabled=${i >= 0 && on.length < 2 && this.c.kind !== "rest"} @click=${() => put(i < 0 ? [...on, id] : on.filter((x) => x !== id))}></button><span>${label(h, id)}</span>${i < 0 ? nothing : html`<select aria-label="${t("Farbe")}: ${label(h, id)}" style="box-shadow:inset 5px 0 0 ${named(c) ?? PAL[i % PAL.length]}" @change=${(e: any) => { const n = { ...this.c.colors }; if (e.target.value === "auto") delete n[id]; else n[id] = e.target.value; this.store.set({ ...this.c, colors: Object.keys(n).length ? n : undefined }); }}>${COLOR_OPTS.map((o) => html`<option value=${o[0]} ?selected=${o[0] === (c ?? "auto")}>${t(o[1])}</option>`)}</select>`}</label>`; })}</div>`;
      }
      case "hide": {
        const h = this.h, off: string[] = cur ?? [], k = contents(h, discover(h, { ...this.c, hide: undefined })), ids = [...new Set([...(this.c.kind === "trade" ? (this.c.trade === "open" ? openings(h).map((x) => x.id) : targets(h, this.c.trade).flatMap((x) => x.entities)) : []), ...k.lights, ...k.covers, ...k.climates, ...k.motions, ...k.media, ...k.appliances, ...k.devices, ...k.power, ...k.gone, ...off.filter((id) => h.states[id])])];
        return html`<div class="chipr full">${ids.map((id) => html`<button class="chip" aria-pressed=${!off.includes(id)} @click=${() => { const n = off.includes(id) ? off.filter((x) => x !== id) : [...off, id]; set(n.length ? n : undefined); }}><ha-icon .icon=${off.includes(id) ? "mdi:eye-off-outline" : iconOf(h, id)}></ha-icon>${label(h, id)}</button>`)}</div>`;
      }
      case "extra": {
        const h = this.h, mine: string[] = cur ?? [], dev = Object.keys(h.states).filter((id) => (dom(id) !== "sensor" || (!areaOf(h, id) && ["temperature", "humidity"].includes(h.states[id].attributes.device_class) && !gadget(h, id))) && usable(h, id) && !["scene", "script", "button", "input_button", "automation"].includes(dom(id)) && !h.entities?.[id]?.entity_category && !mine.includes(id) && areaOf(h, id) !== this.c.area && !(["switch", "light"].includes(dom(id)) && gadget(h, id))), by = (a: string, b: string) => label(h, a).localeCompare(label(h, b)), o = (id: string) => html`<option value=${id}>${label(h, id)}</option>`, lost = dev.filter((id) => !areaOf(h, id));
        return html`<div class="full"><div class="chipr">${mine.map((id) => html`<button class="chip" aria-label="${label(h, id)}: ${t("Entfernen")}" @click=${() => set(mine.length > 1 ? mine.filter((x) => x !== id) : undefined)}><ha-icon .icon=${iconOf(h, id)}></ha-icon>${label(h, id)}<ha-icon icon="mdi:close"></ha-icon></button>`)}</div>
          <select id=${f.k} class="wide" @change=${(e: any) => { const v = e.target.value; e.target.value = ""; if (v) set([...mine, v]); }}><option value="">${t("Gerät zuordnen")}</option>${lost.length ? html`<optgroup label=${t("Noch in keinem Raum")}>${lost.sort(by).map(o)}</optgroup>` : nothing}<optgroup label=${t("Andere Räume")}>${dev.filter((id) => areaOf(h, id)).sort(by).map(o)}</optgroup></select></div>`;
      }
      case "ident": return html`<div class="full"><input id=${f.k} class="wide" .value=${cur ?? ""} @change=${(e: any) => set(e.target.value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || undefined)}><p class="mut">${t("Öffnet sich über die Navigationsleiste, die Knopfreihe oder von jeder anderen Karte aus mit der Navigation nach")} #${cur ?? "name"}</p></div>`;
      case "view": return html`<select id="view" @change=${(e: any) => e.target.value && set(e.target.value)}><option value="">${t("Eigene Adresse")}</option>${board.views.map((x) => html`<option value=${x.path} ?selected=${x.path === cur}>${x.title ?? x.path}</option>`)}</select>${board.views.some((x) => x.path === cur) ? nothing : html`<input id=${f.k} class="wide" placeholder="/dashboard/view" .value=${cur ?? ""} @change=${(e: any) => set(e.target.value)}>`}`;
      case "cards": return html`<div class="full"><rondo-cards .hass=${this.store.hass} .cards=${f.k === "card" ? cardsOf(cur) : cur ?? []} @cards=${(e: CustomEvent) => { e.stopPropagation(); set(f.k === "card" ? cardOf(e.detail) : e.detail.length ? e.detail : undefined); }}></rondo-cards></div>`;
      case "icon": if (customElements.get("ha-icon-picker")) return html`<ha-icon-picker .hass=${this.h} .value=${cur ?? ""} .placeholder=${t(f.ph ?? "")} @value-changed=${(e: CustomEvent) => { e.stopPropagation(); set(e.detail.value); }}></ha-icon-picker>`;
    }
    return html`<input id=${f.k} .value=${cur ?? ""} placeholder=${t(f.ph ?? "")} @input=${(e: any) => set(e.target.value)}>`;
  }
  private clip(): { part: string; value: any } | undefined { try { return JSON.parse(localStorage.getItem("rondo-clip")!) ?? undefined; } catch { return undefined; } }
  /** Gemeinsamer Raum: ein Teil gilt für alle Dashboards oder weicht nur hier ab. */
  private share() {
    const s = this.store, c = s.cfg, h = s.hass, p = s.sel.part, area = c.area; if (!live.server || !area || c.kind || c.demo || p === "items") return nothing;
    const K = roomKeys(p), own = K.filter((k) => c[k] !== undefined), all = K.filter((k) => this.room[k] !== undefined), adm = h.user?.is_admin;
    const save = (r: Obj, next?: Obj) => h.callWS({ type: "rondo/room", area_id: area, config: Object.keys(r).length ? r : null }).then(() => { live.rooms = { ...live.rooms, [area]: r }; if (next) s.set(next); settings.ping(); }, () => this.say("Speichern hat nicht geklappt."));
    const but = (l: any[]) => Object.fromEntries(Object.entries(c).filter(([k]) => !l.includes(k)));
    if (!own.length && !all.length) return nothing;
    return html`<div class="share ${own.length ? "" : "same"}"><ha-icon .icon=${own.length ? "mdi:pencil-circle-outline" : "mdi:home-group"}></ha-icon><div><b>${t(own.length ? (all.length ? "Weicht hier vom Raum ab" : "Gilt nur für diese Kachel") : "Gilt für alle Dashboards")}</b>
      <div class="chipr">${own.length && adm ? html`<button class="chip" @click=${() => save({ ...this.room, ...Object.fromEntries(own.filter((k) => ROOM_KEYS.includes(k)).map((k) => [k, c[k]])) }, but(own))}>${t("Für alle Dashboards übernehmen")}</button>` : nothing}${own.length && all.length ? html`<button class="chip" @click=${() => s.set(but(own))}>${t("Wie im Raum")}</button>` : nothing}${!own.length && adm ? html`<button class="chip" @click=${() => save(Object.fromEntries(Object.entries(this.room).filter(([k]) => !K.includes(k))))}>${t("Im Raum zurücksetzen")}</button>` : nothing}</div></div></div>`;
  }
  private settings_() {
    const s = this.store, c = this.c, p = s.sel.part, i = s.sel.index, z = isList(p) ? (p as Zone) : undefined, l = z ? this.items(z) : [], v = readPart(c, s.sel, l), fs = fields(s.sel, v, c, this.h).filter((f) => s.view === "all" || !f.adv);
    const m = z && i !== undefined && l[i] !== undefined ? this.meta(z, l[i]) : undefined, ic = m?.i ?? PARTS.find((x) => x.p === p)?.i ?? "mdi:card-outline", temps = m?.open ? this.e.r.temps : [];
    const sub = m ? `${t(p === "buttons" ? "Knopf" : p === "badge" ? "Badges" : "Element")} ${i! + 1} ${t("von")} ${l.length} ${t("in der Kachel")} ${this.tile}` : p === "tile" ? t("Raum, Größe und Verhalten") : `${t("Kachel")} ${this.tile}`;
    const clip = this.clip(), can = clip && clip.part === p && p !== "tile";
    return html`<section class="set" aria-label=${t("Einstellungen")}><header><span class="bigi"><ha-icon .icon=${ic}></ha-icon></span><div><h2>${this.partName(s.sel)}</h2><p class="mut">${sub}</p></div></header>
      ${temps.length ? html`<div class="warn">${t("Im Raum gibt es mehrere passende Sensoren. Welcher soll es sein?")}<div class="chipr">${temps.map((id) => html`<button class="chip" @click=${() => this.setv("entity", id)}>${label(this.h, id)}</button>`)}</div></div>` : nothing}
      ${z && i === undefined ? html`<div class="narrowonly">${this.shelf()}</div>` : fs.map((f) => html`<div class="f"><label for=${f.k}>${t(f.l)}${f.lock ? html`<small>${t("Bei Schlössern und Toren immer an")}</small>` : nothing}</label>${this.control(f, v)}</div>`)}
      ${this.share()}
      <div class="acts">${m ? html`<button class="act del" @click=${() => { s.sel = { part: p }; s.set({ ...s.cfg, [p]: without(l, i!) }); }}><ha-icon icon="mdi:delete-outline"></ha-icon>${t("Entfernen")}</button>` : nothing}
      ${p !== "tile" && s.cfg[p] !== undefined && this.room[p] === undefined && p !== "name" ? html`<button class="act" @click=${() => { s.sel = { part: p }; s.set({ ...s.cfg, [p]: undefined }); }}><ha-icon icon="mdi:auto-fix"></ha-icon>${t("Wieder automatisch")}</button>` : nothing}
      ${p !== "tile" && p !== "name" && c[p] !== undefined ? html`<button class="act" @click=${() => { try { localStorage.setItem("rondo-clip", JSON.stringify({ part: p, value: c[p] })); this.say("Kopiert. Öffne eine andere Kachel und füge dort ein."); } catch { /* gesperrt */ } }}><ha-icon icon="mdi:content-copy"></ha-icon>${t("Einstellungen kopieren")}</button>` : nothing}
      ${can && JSON.stringify(clip.value) !== JSON.stringify(c[p]) ? html`<button class="act" @click=${() => { s.sel = { part: p }; s.set({ ...s.cfg, [p]: clip.value }); }}><ha-icon icon="mdi:content-paste"></ha-icon>${t("Einfügen")}</button>` : nothing}</div>${c.kind && !this.parts.some((x) => x.p === "items") ? nothing : html`<div class="wideonly">${this.shelf()}</div>`}</section>`;
  }
  private yaml() {
    const s = this.store, text = this._y ?? dump(s.cfg, { lineWidth: 100 });
    return html`<section class="set yaml"><h2>YAML</h2><p class="mut">${dump(s.cfg).trim().split("\n").length} ${t("Zeilen. Standardwerte stehen nicht darin.")}</p>
      <textarea spellcheck="false" aria-label="YAML" .value=${text} @input=${(e: any) => { this._y = e.target.value; try { const c: any = load(this._y!); validate(c); this._err = undefined; s.set(c, "yaml"); } catch (x: any) { this._err = x.reason ?? x.message; } }} @blur=${() => { if (!this._err) this._y = undefined; }}></textarea>
      ${this._err ? html`<p class="warn">${t("Noch nicht übernommen")}: ${this._err}</p>` : nothing}</section>`;
  }
  /** Neue Kachel: Raum oder Gerät wählen, den Rest schlägt Rondo vor. */
  private begin() {
    const s = this.store, h = this.h, q = this._q.trim().toLowerCase(), A = Object.values<any>(h.areas || {}).filter((a) => !q || a.name.toLowerCase().includes(q)), F = Object.values<any>(h.floors || {}).sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
    const go = (c: Obj) => { this._q = ""; s.sel = { part: "tile" }; s.set({ type: "custom:rondo-card", ...c }); }, count = (id: string) => Object.keys(h.states).filter((e) => areaOf(h, e) === id && usable(h, e) && !h.entities?.[e]?.entity_category).length;
    const item = (i: string, n: string, m: string, c: Obj) => html`<button class="pickb" @click=${() => go(c)}><span class="bigi"><ha-icon .icon=${i}></ha-icon></span><span><b>${n}</b><small>${m}</small></span></button>`;
    const area = (a: any) => item(a.icon ?? "mdi:home", a.name, `${count(a.area_id)} ${t(count(a.area_id) === 1 ? "Gerät" : "Geräte")}`, { area: a.area_id }), devs = q ? Object.keys(h.states).filter((id) => (usable(h, id) || ["binary_sensor", "person", "weather", "calendar", "camera", "select", "input_select"].includes(dom(id))) && (label(h, id) + id).toLowerCase().includes(q)).slice(0, 30) : [];
    return html`<section class="begin"><h2>${t("Was soll die Kachel zeigen?")}</h2><p class="mut">${t("Hier findet Rondo selbst, was es im Raum gibt. Du kannst alles danach ändern.")}</p><input type="search" aria-label=${t("Raum oder Gerät suchen")} placeholder=${t("Raum oder Gerät suchen")} .value=${this._q} @input=${(e: any) => (this._q = e.target.value)}>
      ${F.map((f) => { const x = A.filter((a) => a.floor_id === f.floor_id); return x.length ? html`<h4>${f.name}</h4><div class="grid2">${x.map(area)}</div>` : nothing; })}
      ${(() => { const x = A.filter((a) => !a.floor_id || !h.floors?.[a.floor_id]); return x.length ? html`<h4>${t(F.length ? "Weitere" : "Räume")}</h4><div class="grid2">${x.map(area)}</div>` : nothing; })()}
      ${devs.length ? html`<h4>${t("Geräte")}</h4><div class="grid2">${devs.map((id) => item(iconOf(h, id), label(h, id), h.areas?.[areaOf(h, id)]?.name ?? "", { entity: id }))}</div>` : nothing}
      <h4>${t("Bausteine")}</h4><div class="grid2">${item("mdi:format-header-1", t("Abschnitt mit Überschrift"), t("Trennt Bereiche, zählt Lichter"), { kind: "section", name: t("Abschnitt") })}${item("mdi:home-floor-0", t("Etage"), t("Lampen an, Fenster offen, Verbrauch"), { kind: "section", floor: F[0]?.floor_id ?? "all" })}${item("mdi:alert", t("Wichtige Meldungen"), t("Erscheint nur bei Störungen, in Rot"), { kind: "alerts" })}${item("mdi:lightning-bolt", t("Strom"), t("Verbrauch, Preis und Verlauf"), { kind: "energy" })}${item("mdi:music", t("Läuft gerade"), t("Schmale Leiste, nur wenn etwas spielt"), { kind: "playing" })}${item("mdi:format-list-numbered", t("Mehrere Werte"), t("Verbraucher als Rangliste oder Kurven vergleichen"), { kind: "values" })}${cars(h).map((d) => item("mdi:car", h.devices[d].name_by_user ?? h.devices[d].name ?? t("Auto"), t("Akku, Tank, Türen und Service"), { kind: "car", device: d }))}${item("mdi:progress-clock", t("Was gerade arbeitet"), t("Geschirrspüler, 3D-Drucker, Sauger und ladendes Auto mit Fortschritt"), { kind: "jobs" })}${Object.keys(h.states).some((id) => dom(id) === "camera") ? item("mdi:cctv", t("Kamera und Klingel"), t("Livebild, Sprechen und Türöffner, der nachfragt"), { kind: "cam" }) : nothing}${item("mdi:weather-sunset", t("Sonne und Mond"), t("Sonnenverlauf, Dämmerung, Tag und Nacht, Mondphase"), { kind: "sun" })}${item("mdi:sleep", t("Ruheansicht"), t("Uhr, Wetter, Termine und Strom, wenn niemand tippt"), { kind: "rest" })}${item("mdi:mirror-rectangle", t("Smart Mirror"), t("Dieselbe Ansicht dauerhaft, am besten als eigene Seite"), { kind: "rest", mode: "always" })}${item("mdi:dock-bottom", t("Navigationsleiste"), t("Unten fest, wechselt die Ansicht"), { kind: "nav" })}${item("mdi:dots-horizontal", t("Knopfreihe"), t("Werte und Schalter in einer Zeile"), { kind: "chips" })}${item("mdi:window-maximize", t("Freies Fenster"), t("Eigenes Pop-up, zum Beispiel für die Klingel"), { kind: "window", id: `fenster-${Date.now().toString(36).slice(-4)}`, name: t("Neues Fenster") })}${item("mdi:view-split-vertical", t("Raum neben der Liste"), t("Für Tablet und Desktop"), { kind: "beside" })}${(() => { const k = Object.keys(h.states).filter((id) => dom(id) === "calendar" && !h.entities?.[id]?.hidden); return k.length ? item("mdi:calendar", t("Kalender"), t("Termine, Woche und Uhr"), { entity: k[0], ...(k.length > 1 ? { calendars: k } : {}) }) : nothing; })()}</div>
      <h4>${t("Gewerke im ganzen Haus")}</h4><div class="grid2">${Object.entries(TRADES).map(([k, [n, i]]) => item(i, t(n), t(k === "open" ? "Was noch offen ist" : "Alle Räume und Zeitpläne"), { kind: "trade", trade: k }))}</div>
      <h4>${t("Demohaus zum Ausprobieren")}</h4><p class="mut">${t("Erfundene Geräte, die nur in diesem Browser reagieren.")}</p><div class="grid2">${Object.entries(DEMO_AREAS).map(([id, [n, i]]) => item(i, t(n), t("Demoraum"), { demo: true, area: id }))}${item("mdi:car", t("Auto"), t("Demogerät"), { demo: true, kind: "car", device: "car1" })}${item("mdi:progress-clock", t("Was gerade arbeitet"), t("Demogerät"), { demo: true, kind: "jobs" })}${item("mdi:air-conditioner", t("Klimaanlage"), t("Demogerät"), { demo: true, entity: "climate.demo_ac" })}${item("mdi:lock", t("Haustür"), t("Demogerät"), { demo: true, entity: "lock.demo_door" })}</div></section>`;
  }
  updated() { this.renderRoot.querySelectorAll<HTMLElement>(".chips>div").forEach((d) => { const c = d.querySelector<HTMLElement>("[aria-pressed=true]"); if (c && d.scrollWidth > d.clientWidth) d.scrollLeft = c.offsetLeft - d.offsetLeft - (d.clientWidth - c.offsetWidth) / 2; }); }
  render() {
    const s = this.store; if (!s?.hass) return nothing; setLang(s.hass); settings.connect(s.hass); board.connect(s.hass);
    const c = this.c, fresh = !c.area && !c.entity && !c.kind; this.e = effective(this.h, c, settings.all);
    if (s.sel.index !== undefined && isList(s.sel.part) && this.items(s.sel.part)[s.sel.index] === undefined) s.sel = { part: s.sel.part };
    const pt = PARTS.find((p) => p.p === s.sel.part), crumb: [string, Sel][] = s.sel.part === "tile" ? [] : s.sel.index !== undefined ? [[t(pt!.n), { part: s.sel.part }], [this.partName(s.sel), s.sel]] : [[t(pt!.n), s.sel]], g = this._g, [ox, oy] = this.origin;
    return html`<div class="ed ${g ? "drag" : ""}"><div class="bar"><nav class="crumb" aria-label=${t("Pfad")}><button @click=${() => s.select({ part: "tile" })} class=${crumb.length ? "" : "cur"}>${this.tile}</button>${crumb.map((x, i) => html`<ha-icon icon="mdi:chevron-right"></ha-icon><button class=${i === crumb.length - 1 ? "cur" : ""} @click=${() => s.select(x[1])}>${x[0]}</button>`)}</nav>
      <div class="tools"><button class="ib" aria-label=${t("Zentrale Einstellungen")} title=${t("Zentrale Einstellungen")} @click=${() => openSettings(this, this.h)}><ha-icon icon="mdi:cog-outline"></ha-icon></button><button class="ib" aria-label=${t("Rückgängig")} ?disabled=${!s.past.length} @click=${() => { this._y = undefined; s.step(s.past, s.future); }}><ha-icon icon="mdi:undo"></ha-icon></button><button class="ib" aria-label=${t("Wiederholen")} ?disabled=${!s.future.length} @click=${() => { this._y = undefined; s.step(s.future, s.past); }}><ha-icon icon="mdi:redo"></ha-icon></button>
      ${fresh ? nothing : html`<div class="seg" role="group" aria-label=${t("Ansicht")}>${[["simple", "Einfach"], ["all", "Alles"], ["yaml", "YAML"]].map((v) => html`<button aria-pressed=${s.view === v[0]} @click=${() => { s.view = v[0]; this._y = undefined; this._err = undefined; s.ping(); }}>${t(v[1])}</button>`)}</div>`}</div></div>
      ${fresh ? html`<div class="scroll">${this.begin()}</div>` : html`<div class="grid">${this.parts_()}${this.preview()}${this.chips()}${s.view === "yaml" ? this.yaml() : this.settings_()}</div>`}
      <footer>${this.big ? html`${this.trash()}<span class="mut">${t("Gespeichert wird danach im Fenster von Home Assistant.")}</span><button class="cta" @click=${() => this.dispatchEvent(new Event("done"))}>${t("Fertig")}</button>` : html`<button class="cta sec" @click=${() => this.dispatchEvent(new Event("grow"))}><ha-icon icon="mdi:arrow-expand"></ha-icon>${t("Großer Editor")}</button>`}</footer>
      ${g ? html`<div class="ghost" style="left:clamp(90px,${g.x - ox}px,calc(100% - 90px));top:${g.y - oy}px"><ha-icon .icon=${g.i}></ha-icon>${g.n}</div>${g.over?.m ? html`<div class="mark" style="left:${g.over.m.x - ox}px;top:${g.over.m.y - oy}px;width:${g.over.m.w}px;height:${g.over.m.h}px"></div>` : nothing}` : nothing}</div>`;
  }
  static styles = [colors, ui, css`
    :host([big]){height:100%}
    .ed{background:#17181b;border-radius:28px;display:flex;flex-direction:column;position:relative}:host([big]) .ed{height:100%;border-radius:0;overflow:hidden}.drag{-webkit-user-select:none;user-select:none;cursor:grabbing}
    .bar{display:flex;align-items:center;justify-content:space-between;gap:10px 16px;padding:12px 16px;border-bottom:1px solid #292b30;flex-wrap:wrap}
    .crumb{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:15px;color:var(--mut)}.crumb button{padding:6px 4px}.crumb .cur{color:var(--bl);font-weight:620}
    .tools{display:flex;gap:6px;align-items:center}
    .grid{display:flex;flex-direction:column}.list,.wideonly{display:none}:host([big]) .scroll,:host([big]) .grid{overflow:auto;flex:1;min-height:0}
    .pre{padding:14px;background:#0c0d0f;position:sticky;top:0;z-index:2}.hint{text-align:center;margin-top:8px}.stage{max-width:380px;margin:auto;width:100%;position:relative}.stage.wide{max-width:560px}.top{display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-bottom:14px}
    .stage rondo-card{cursor:grab}select.wide{width:100%!important;margin-top:8px}.winp{border-radius:28px}.drag .stage rondo-card{cursor:grabbing}
    .test{margin-top:12px}.test h4{margin-bottom:8px}.chips>div{display:flex;gap:7px;flex-wrap:wrap}.chips{padding:14px 14px 0;display:grid;gap:9px}.chips>div+div{padding-top:9px;border-top:1px solid #292b30}
    .pad,.trash{border:2px dashed var(--line);border-radius:22px;min-height:48px;margin-top:8px;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--mut);font-weight:560;font-size:13px}.trash{display:none}.trash.show{display:flex}footer{position:relative}footer .trash{position:absolute;inset:8px 16px;margin:0;z-index:5;background:#17181b}.trash.hot{border-color:var(--re);color:#ffb0a9;background:color-mix(in srgb,var(--re) 26%,#17181b)}
    .ghost{position:absolute;transform:translate(-50%,-130%);z-index:20;pointer-events:none;background:var(--bl);color:#0c0d0f;border-radius:21px;height:42px;padding:0 16px;display:flex;align-items:center;gap:8px;font-weight:620;white-space:nowrap;box-shadow:0 10px 28px rgba(0,0,0,.5)}.mark{position:absolute;z-index:19;pointer-events:none;background:var(--bl);border-radius:3px}
    .shelf{margin-top:20px}.shelf input{width:100%;margin:10px 0}.pal{touch-action:pan-y;cursor:grab;-webkit-user-select:none;user-select:none}.pal ha-icon:last-child{color:var(--bl)}
    .set{padding:16px 18px}.set header{display:flex;gap:12px;align-items:center;margin-bottom:8px}.bigi{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;background:color-mix(in srgb,var(--bl) 26%,#26272b);color:var(--bl);flex:none}
    .full{flex:1 1 100%;padding-bottom:6px}
    .kinds{display:grid;gap:8px}.kinds label{display:flex;align-items:center;gap:10px;--mdc-icon-size:22px}.kinds span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kinds select{width:52%;flex:none}
    .share{display:flex;gap:12px;margin-top:16px;padding:12px 14px;border-radius:18px;background:color-mix(in srgb,var(--or) 14%,transparent);--mdc-icon-size:22px}.share.same{background:#222328}.share .chipr{margin-top:8px}.share .chipr:empty{display:none}.f>input.wide,input.wide{width:100%;flex:1 1 100%}.shelf h4{margin-top:14px}.shelf h4+.chipr{margin-top:8px}
    .cols{display:flex;gap:7px;flex-wrap:wrap}.dot{width:32px;height:32px;border-radius:50%;background:var(--k);border:3px solid #17181b}.dot[aria-pressed=true]{box-shadow:0 0 0 2px var(--ink)}
    .auto{--k:conic-gradient(#ffc447,#ff8c3c,#b79cff,#5ba4fc,#62d18c,#ffc447)}.orange{--k:var(--or)}.yellow{--k:var(--ye)}.green{--k:var(--gr)}.teal{--k:var(--te)}.sky{--k:var(--cy)}.blue{--k:var(--bl)}.violet{--k:var(--pu)}.red{--k:var(--re)}
    .li{display:flex;align-items:center;gap:11px;width:100%;min-height:42px;border-radius:16px;padding:0 13px;font-weight:520;touch-action:pan-y}.li span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.li em{font-style:normal;font-weight:400;font-size:13px;color:var(--mut)}.li:hover{background:#222328}
    .li.sub{padding-left:36px;padding-right:8px;cursor:grab;-webkit-user-select:none;user-select:none}.grip{color:#6d707a}.li.on{background:color-mix(in srgb,var(--bl) 26%,transparent);box-shadow:inset 0 0 0 1.5px var(--bl)}
    .acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}.act{display:inline-flex;align-items:center;gap:8px;height:42px;padding:0 15px;border-radius:21px;background:var(--btn);font-weight:560}.del{color:#ff9d94}
    .begin{padding:20px 18px 26px;max-width:860px;margin:auto}.begin input{width:100%;margin:14px 0 4px;height:46px;border-radius:23px;padding:0 18px}.begin h4{margin:18px 0 8px}.grid2{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}.pickb{display:flex;align-items:center;gap:11px;min-height:56px;border-radius:28px;background:#1d1e22;padding:0 14px 0 7px;min-width:0}.pickb:hover{background:#26272c}.pickb>span:last-child{min-width:0}.pickb b,.pickb small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pickb b{font-weight:600}.pickb small{color:var(--mut)}
    textarea{width:100%;min-height:300px;height:auto;padding:14px;line-height:1.6;font-family:ui-monospace,"DejaVu Sans Mono",monospace;font-size:13px;margin-top:10px;background:#0c0d0f;field-sizing:content;resize:vertical}
    footer{padding:12px 16px;border-top:1px solid #292b30;display:flex;justify-content:flex-end;align-items:center;gap:16px}.cta.sec{width:100%}
    @container (max-width:959px){.winp{max-height:44vh;overflow:hidden}.pre .test h4,.hint{display:none}.pre .chip{min-height:34px;padding:0 10px;gap:5px;font-size:12.5px}.top .seg button{height:28px;font-size:12.5px;padding:0 10px}.top{margin-bottom:10px}}
    @container (max-width:430px){.set{padding:14px}.f>label{flex-basis:84px}.pre .test .chipr,.chips>div{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -14px;padding-left:14px;padding-right:14px}.chips .chip,.pre .test .chip{flex:none;white-space:nowrap}.f>select,.f>input:not([type=range]){flex-basis:196px;width:196px;padding:0 8px;font-size:13.5px}.tools .seg button{padding:0 9px}}
    @container (min-width:960px){.bar{padding:14px 26px}.grid{display:grid;grid-template-columns:290px minmax(0,1fr) 400px;overflow:hidden!important}.grid>*{overflow:auto}.list{display:block;padding:18px 14px;border-right:1px solid #292b30}.list h3{padding:0 13px 10px}.chips,.narrowonly{display:none}.wideonly{display:block}
      .pre{position:static;padding:22px 32px}.hint{margin:16px 0 22px}.set{border-left:1px solid #292b30;padding:22px 26px}}`];
}

/** Der Karten-Editor von Home Assistant selbst: auswählen, einrichten, sortieren. */
export class RondoCards extends HTMLElement {
  private h: any; private l: Obj[] = []; private ed: any; private box?: HTMLElement;
  set hass(h: Hass) { this.h = h; if (this.ed) this.ed.hass = h; }
  set cards(l: Obj[]) { const n = JSON.stringify(l) !== JSON.stringify(this.l); this.l = l; if (n && this.ed) this.ed.setConfig({ type: "vertical-stack", cards: l }); }
  async connectedCallback() {
    if (this.box) return; this.box = document.createElement("div"); this.box.style.cssText = "background:var(--ha-card-background,var(--card-background-color));color:var(--primary-text-color);border-radius:18px;padding:12px;color-scheme:normal"; this.append(this.box);
    try {
      const x = await loadHelpers(); x.createCardElement({ type: "vertical-stack", cards: [] }); await customElements.whenDefined("hui-vertical-stack-card");
      const e = await (customElements.get("hui-vertical-stack-card") as any).getConfigElement(); e.hass = this.h; e.lovelace = root()?.host?.lovelace ?? { config: { views: [] }, editMode: true };
      e.setConfig({ type: "vertical-stack", cards: this.l }); this.ed = e; this.box.append(e);
      e.addEventListener("config-changed", (v: CustomEvent) => { v.stopPropagation(); const c = v.detail.config; if (!c?.cards) return; this.l = c.cards; e.setConfig(c); this.dispatchEvent(new CustomEvent("cards", { detail: c.cards })); });
      for (const n of ["edit-detail-element", "GUImode-changed", "edit-sub-element"]) e.addEventListener(n, (v: Event) => v.stopPropagation());
    } catch { this.box.textContent = t("Der Karten-Editor von Home Assistant ließ sich nicht laden. Trage die Karten in der YAML-Ansicht ein."); }
  }
}

export class RondoCardEditor extends HTMLElement {
  private store = new Store(); private ed?: RondoEditor; private dlg?: HTMLDialogElement;
  set hass(h: Hass) { this.store.hass = h; this.store.ping(); }
  setConfig(c: Obj) { if (JSON.stringify(tidy(c)) !== JSON.stringify(this.store.cfg)) { this.store.cfg = tidy(c); this.store.ping(); } }
  connectedCallback() {
    if (this.ed) return;
    this.style.display = "block";
    this.store.addEventListener("config", () => this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this.store.cfg }, bubbles: true, composed: true })));
    this.ed = document.createElement("rondo-editor") as RondoEditor; this.ed.store = this.store; this.ed.addEventListener("grow", () => this.open()); this.append(this.ed);
  }
  disconnectedCallback() { this.dlg?.close(); }
  private open() { const e = document.createElement("rondo-editor") as RondoEditor; e.big = true; e.store = this.store; this.dlg = modal(this, e, "Rondo Editor", 1440, 900); }
}
