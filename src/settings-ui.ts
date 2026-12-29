import { LitElement, html, css, nothing } from "lit";
import { settings, type Scope } from "./settings.ts";
import { dead, label, type Hass } from "./ha.ts";
import { everyFamily, player } from "./twins.ts";
import { live } from "./config.ts";
import { ACTIONS } from "./fields.ts";
import { t, setLang } from "./i18n.ts";
import { colors } from "./style.ts";
import { modal, ui } from "./ui.ts";
import { SLOTS, slotsOf } from "./auto.ts";
import { HA_DESIGN } from "./design.js";
import { openWindow } from "./window.ts";
import { root } from "./extra.ts";
export class RondoSettings extends LitElement {
  static properties = { hass: { attribute: false }, scope: { state: true }, every: { state: true } };
  declare hass: Hass; declare scope: Scope; declare every: boolean;
  constructor() { super(); this.scope = "user"; this.every = false; }
  private on = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); settings.addEventListener("change", this.on); window.addEventListener("ha-design", this.on); }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.on); window.removeEventListener("ha-design", this.on); }
  private get v() { const d = settings.data; return this.scope === "user" ? settings.all : { ...Object.fromEntries(Object.keys(settings.all).map((k) => [k, settings.under("system", k)])), ...d.system }; }
  private set = (k: string, v: any) => settings.set(this.hass, this.scope, k, v);
  private sel(k: string, o: [any, string][], l = "") { const v = this.v[k]; return html`<select id=${k} aria-label=${l || nothing} @change=${(e: any) => this.set(k, o[e.target.selectedIndex][0])}>${o.map((x) => html`<option ?selected=${x[0] === v}>${x[1]}</option>`)}${o.some((x) => x[0] === v) ? nothing : html`<option selected disabled>${typeof v === "object" ? t("Eigene Aktion") : v}</option>`}</select>`; }
  private seg(k: string, o: [any, string][]) { return html`<div class="seg" role="group">${o.map((x) => html`<button aria-pressed=${this.v[k] === x[0]} @click=${() => this.set(k, x[0])}>${t(x[1])}</button>`)}</div>`; }
  /** Knöpfe der Raumvorlage: an oder aus und in welcher Reihenfolge. */
  private slots() {
    const on = slotsOf(this.v), N: any = { temperature: ["Temperatur", "mdi:thermometer"], cover: ["Beschattung", "mdi:window-shutter"], motion: ["Lichtsperre", "mdi:motion-sensor"], light: ["Licht", "mdi:lightbulb"] }, all = [...on, ...SLOTS.filter((x) => !on.includes(x))];
    const put = (l: string[]) => this.set("room_buttons", l), swap = (i: number) => { const l = [...on]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; put(l); };
    return html`<div class="sl">${all.map((w, i) => { const a = on.includes(w), n = t(N[w][0]); return html`<div><ha-icon .icon=${N[w][1]}></ha-icon><span>${n}</span><button class="ib" ?disabled=${!a || !i} aria-label="${n}: ${t("Nach vorne")}" @click=${() => swap(i)}><ha-icon icon="mdi:arrow-up"></ha-icon></button><button class="tog" role="switch" aria-label=${n} aria-checked=${a} @click=${() => put(a ? on.filter((x) => x !== w) : [...on, w])}></button></div>`; })}</div>`;
  }
  /** Zentrale Design-Wahl: gilt für Rondo, alle eigenen Karten und den Stil-Umschalter. */
  private designs() {
    const h = this.hass, sys = this.scope === "system", d = HA_DESIGN.now(), raw = HA_DESIGN.stored(), N = HA_DESIGN.NAMES[h.language?.startsWith("de") ? "de" : "en"], own = { transparency: raw?.transparency ?? Math.round(100 - d.alpha * 100), blur: d.blur }, v = this.v;
    const cur = sys ? (({ auto: "none", standard: "dark", glass: "frosted" } as any)[v.style] ?? v.style) : d.style, val = sys ? { transparency: v.transparency ?? 55, blur: v.blur ?? 18 } : own;
    const put = (x: any) => sys ? settings.save(h, "system", { ...settings.data.system, style: cur, ...val, ...x }) : HA_DESIGN.save(h, { style: cur, ...val, ...x }, this.every);
    const rng = (k: "transparency" | "blur", max: number, u: string) => html`<input id=${k} type="range" min="0" max=${max} .value=${String(val[k])} @change=${(e: any) => put({ [k]: +e.target.value })}><b>${val[k]} ${u}</b>`, L = (l: string, c: any, f = "") => html`<div class="f"><label for=${f || nothing}>${t(l)}</label>${c}</div>`;
    return html`<h3>${t("Design")}</h3><p class="mut">${t(sys ? "Vorgabe für alle Benutzer, die noch nichts gewählt haben." : "Gilt für Rondo und alle eigenen Karten, sofort und auf allen deinen Geräten.")}</p>
      ${sys ? nothing : L("Umschalten auf", html`<div class="seg" role="group">${([[false, "Dieses Dashboard"], [true, "Alle Dashboards"]] as [boolean, string][]).map((x) => html`<button aria-pressed=${this.every === x[0]} @click=${() => (this.every = x[0])}>${t(x[1])}</button>`)}</div>`)}
      <div class="dg" role="group" aria-label=${t("Design")}>${HA_DESIGN.LIST.map((k: string) => html`<button data-st=${k} aria-pressed=${cur === k} @click=${() => put({ style: k })}><i class=${k}></i>${N[k]}</button>`)}</div>
      ${HA_DESIGN.glass(cur) ? html`${L("Durchsichtigkeit", rng("transparency", 95, "%"), "transparency")}${L("Unschärfe", rng("blur", 40, "px"), "blur")}` : nothing}`;
  }
  /** Welche Einträge zum selben Gerät gehören. Rondo erkennt es selbst, hier lässt es sich ändern. */
  private players() {
    const h = this.hass, F = everyFamily(h); if (!F.length) return nothing; const links: Record<string, string> = this.v.media_links ?? {}, put = (id: string, v?: string) => { const l = { ...links }; if (v) l[id] = v; else delete l[id]; this.set("media_links", l); };
    const from = (id: string) => h.entities?.[id]?.platform ?? "", gone = (l: string[]) => l.every((x) => dead(h, x)), nm = (l: string[]) => player(h, l[0]).name, row = (id: string, b: any) => html`<div class="mp"><span>${label(h, id)}<small>${from(id)}${dead(h, id) ? `, ${t("nicht erreichbar")}` : ""}</small></span>${b}</div>`, sorted = [...F].sort((a, b) => +gone(a) - +gone(b) || nm(a).localeCompare(nm(b))), off = Object.keys(links).filter((id) => h.states[id]);
    return html`<h3>${t("Mediaplayer")}</h3><p class="mut">${t("Fernseher und Lautsprecher kommen oft über mehrere Integrationen. Rondo zeigt sie als ein Gerät.")}</p>
      ${sorted.filter((l) => l.length > 1).map((l) => html`<details><summary>${nm(l)}<small>${l.length} ${t("Einträge")}${gone(l) ? `, ${t("nicht erreichbar")}` : ""}</small></summary>${l.map((id) => row(id, html`<button class="chip" @click=${() => put(id, "apart")}>${t("Trennen")}</button>`))}</details>`)}
      ${off.length ? html`<details><summary>${t("Von Hand geändert")}<small>${off.length}</small></summary>${off.map((id) => row(id, html`<button class="chip" @click=${() => put(id)}>${t("Automatisch")}</button>`))}</details>` : nothing}
      ${F.length > 1 ? html`<details><summary>${t("Zwei Geräte verbinden")}</summary><div class="mp"><select id="ma" aria-label=${t("Gerät")}>${sorted.map((l) => html`<option value=${l[0]}>${nm(l)}</option>`)}</select><select id="mb" aria-label=${t("gehört zu")}>${sorted.map((l) => html`<option value=${l[0]}>${nm(l)}</option>`)}</select><button class="chip" @click=${() => { const a = this.renderRoot.querySelector<HTMLSelectElement>("#ma")!.value, b = this.renderRoot.querySelector<HTMLSelectElement>("#mb")!.value; if (a !== b) put(a, b); }}>${t("Verbinden")}</button></div></details>` : nothing}
      ${sorted.some(gone) ? html`<details><summary>${t("Zurzeit nicht erreichbar")}<small>${sorted.filter(gone).length}</small></summary><p class="mut">${t("Was du nicht mehr besitzt, kannst du in Home Assistant bei der genannten Integration löschen.")}</p>${sorted.filter(gone).flat().map((id) => row(id, nothing))}</details>` : nothing}`;
  }
  render() {
    const h = this.hass; if (!h) return nothing; setLang(h); settings.connect(h);
    const act = ACTIONS.map((a) => [a[0], t(a[1])] as [string, string]), L = (l: string, c: any, f = "") => html`<div class="f"><label for=${f || nothing}>${t(l)}</label>${c}</div>`;
    const S = (n: number): [number, string] => [n, n ? `${t("nach")} ${n} ${t("Sekunden")}` : t("nie")], two: [string, string][] = [["two", "Getrennt"], ["one", "Ein Knopf"]];
    return html`<div class="w"><header><h2>${t("Rondo-Einstellungen")}</h2><button class="ib" aria-label=${t("Schließen")} @click=${() => this.dispatchEvent(new Event("done"))}><ha-icon icon="mdi:close"></ha-icon></button></header><div class="b">
      ${L("Gilt für", html`<div class="seg" role="group">${([["user", "Nur mich"], ["system", "Alle"]] as [Scope, string][]).map((x) => html`<button aria-pressed=${this.scope === x[0]} ?disabled=${x[0] === "system" && !h.user?.is_admin} @click=${() => (this.scope = x[0])}>${t(x[1])}</button>`)}</div>`)}
      <p class="mut">${t(h.user?.is_admin ? "Eigene Werte haben Vorrang vor denen für alle." : "Nur Administratoren können für alle ändern.")}</p>
      ${this.designs()}
      <h3>${t("Bedienung")}</h3><div class="tab"><span></span><b>${t("Kurz drücken")}</b><b>${t("Lang drücken")}</b>
      ${[["symg", "Symbol bei Geräten"], ["symr", "Symbol bei Räumen"], ["btn", "Knöpfe auf der Kachel"], ["tile", "Kachel, Name und freie Fläche"]].map(([k, n]) => html`<span>${t(n)}</span>${this.sel(k + "_tap", act, `${t(n)}: ${t("Kurz drücken")}`)}${this.sel(k + "_hold", act, `${t(n)}: ${t("Lang drücken")}`)}`)}</div>
      ${L("Lang bedeutet", this.sel("press", [300, 400, 500, 700, 1000].map((n) => [n, `${(n / 1000).toLocaleString(h.locale?.language)} ${t("Sekunden")}`])), "press")}
      ${L("Zurück zur Standardfunktion", this.sel("reset", [S(5), S(10), S(30), S(0)]), "reset")}
      ${L("Lichtknöpfe der Lichtkachel", this.seg("light_tile", two))}
      ${L("Kachel in Lichtfarbe", html`<button class="tog" role="switch" aria-label=${t("Kachel in Lichtfarbe")} aria-checked=${this.v.light_color} @click=${() => this.set("light_color", !this.v.light_color)}></button>`)}
      ${L("Rollladen", this.seg("cover", [["closed", "in Prozent zu"], ["open", "in Prozent offen"]]))}
      ${L("Lamellenwinkel", this.seg("angle", [["deg", "Grad"], ["pct", "Prozent"]]))}
      ${this.v.angle === "deg" ? html`${L("Winkel geschlossen", this.sel("angle0", [-90, -75, 0, 75, 90, 180].map((n) => [n, n + "°"])), "angle0")}${L("Winkel offen", this.sel("angle100", [-90, -75, 0, 75, 90, 180].map((n) => [n, n + "°"])), "angle100")}` : nothing}
      ${L("Steckdosen, Heizung und Klima vor dem Ausschalten nachfragen", html`<button class="tog" role="switch" aria-label=${t("Steckdosen, Heizung und Klima vor dem Ausschalten nachfragen")} aria-checked=${this.v.ask_outlet} @click=${() => this.set("ask_outlet", !this.v.ask_outlet)}></button>`)}
      ${live.server ? L("Bewegungsmelder sperren für", this.sel("lock", [30, 60, 120, 240, 480, 0].map((n) => [n, n ? (n < 60 ? `${n} ${t("Min.")}` : `${n / 60} ${t("Std.")}`) : t("Dauerhaft")])), "lock") : nothing}
      ${L("Gemeinsame Räume und Sperrdauer", html`<span class="mut">${t(live.server ? "Rondo-Integration aktiv" : "braucht die Rondo-Integration")}</span>`)}
      ${customElements.get("home-connect-card") ? L("Home Connect Card für Klima und Geräte nutzen", html`<button class="tog" role="switch" aria-label=${t("Home Connect Card für Klima und Geräte nutzen")} aria-checked=${this.v.hc_card} @click=${() => this.set("hc_card", !this.v.hc_card)}></button>`) : nothing}
      ${live.reminders ? html`<h3>${t("Erinnerungen")}</h3>${L("Müll, Regen, Geräte, Termine, Fenster und Batterien", html`<button class="chip" @click=${() => { this.dispatchEvent(new Event("done")); openReminders(h); }}><ha-icon icon="mdi:bell-ring"></ha-icon>${t("Einrichten")}</button>`)}` : nothing}
      <h3>${t("Vorlage für Räume")}</h3><p class="mut">${t("Gilt für jede Raumkachel, egal welche Geräte im Raum sind. Im Editor eines Raums kannst du davon abweichen.")}</p>
      ${this.slots()}
      ${L("Knöpfe in der Raumkachel", this.seg("room_gap", [["keep", "Feste Plätze"], ["close", "Aufrücken"]]))}
      ${L("Zweite Zeile", this.seg("room_line", [["climate", "Temperatur"], ["state", "Licht"]]))}
      ${L("Farbe bekommt die Kachel", this.seg("room_fill", [["light", "Nur vom Licht"], ["all", "Von jedem Gerät"]]))}
      ${L("Lichtknöpfe der Raumkachel", this.seg("light_room", two))}
      ${this.players()}
      <h3>${t("Aussehen")}</h3>
      ${L("Ecken", this.seg("corners", [["round", "Rund"], ["soft", "Weich"], ["square", "Kantig"]]))}
      ${L("Kopfzeile von Home Assistant", this.seg("header", [["show", "Zeigen"], ["phone", "Am Handy aus"], ["hide", "Immer aus"]]))}
      ${this.v.header === "show" ? nothing : html`<p class="mut">${t("Auf Dashboards mit Rondo. Der kleine Griff ganz oben holt Menü, Ansichten und Bearbeiten zurück.")}</p>`}
      ${L("Animationen auf diesem Gerät", html`<div class="seg" role="group">${[["full", "Voll"], ["low", "Sparsam"], ["off", "Aus"]].map((x) => html`<button aria-pressed=${settings.anim === x[0]} @click=${() => settings.setAnim(x[0])}>${t(x[1])}</button>`)}</div>`)}
      <button class="chip" @click=${() => settings.save(h, this.scope, {})}><ha-icon icon="mdi:restore"></ha-icon>${t("Alles zurücksetzen")}</button></div></div>`;
  }
  static styles = [colors, ui, css`details{border-radius:18px;background:var(--btn);margin:7px 0;padding:0 14px}summary{min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;font-weight:560}summary small,.mp small{color:var(--mut);font-size:12.5px;font-weight:450}.mp{display:flex;align-items:center;gap:10px;min-height:48px;border-top:1px solid #ffffff14}.mp>span{flex:1;min-width:0;overflow-wrap:anywhere}.mp small{display:block}.mp select{flex:1;min-width:0}.sl{display:grid;gap:4px;margin:8px 0}.sl>div{display:flex;align-items:center;gap:12px;min-height:44px}.sl span{flex:1}.sl .ib:disabled{opacity:.25}.dg{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 0}.dg button{display:flex;flex-direction:column;align-items:center;gap:7px;padding:12px 4px 10px;border-radius:18px;font-size:12px;font-weight:560;background:var(--btn);text-align:center}.dg button[aria-pressed=true]{box-shadow:inset 0 0 0 2px var(--or)}
    .dg i{width:44px;height:26px;border-radius:13px;background:#6b6e76}.dg .dark{background:linear-gradient(160deg,#3a3b42,#1d1e22)}.dg .light{background:#fff;box-shadow:0 0 0 1px #0002}.dg .oled{background:linear-gradient(90deg,#ff7a1f 30%,#000 0)}.dg .mirror{background:#000;box-shadow:inset 0 0 0 1.5px #f6f7f9}.dg :is(.frosted,.frosted_light,.liquid,.glow){background:linear-gradient(120deg,#5b7fa6,#a26f8f)}.dg .frosted{box-shadow:inset 0 0 0 20px rgba(22,24,28,.45)}.dg .frosted_light{box-shadow:inset 0 0 0 20px rgba(255,255,255,.6)}.dg .liquid{box-shadow:inset 0 2px 3px #fffb,inset 0 -1px 2px #fff6}.dg .glow{background:radial-gradient(circle at 20% 20%,#ffc447,#3b3440 75%)}
    :host{height:100%}.w{height:100%;display:flex;flex-direction:column}header{display:flex;justify-content:space-between;align-items:center;padding:14px 16px 14px 22px;border-bottom:1px solid #292b30}.b{overflow:auto;padding:8px 22px 24px;flex:1}h3{margin:24px 0 8px;font-size:15px}.b>.chip{margin-top:18px}.f>label{flex:1 1 150px}.f>select{flex-basis:170px;width:170px}
    .tab{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px 10px;align-items:center;padding-bottom:10px;border-bottom:1px solid #292b30}.tab select{width:100%;min-width:0}.tab b{font-size:13px;font-weight:560;color:var(--mut)}
    @container (max-width:480px){.b{padding:8px 16px 24px}.tab{grid-template-columns:1fr 1fr}.tab span{grid-column:1/-1;margin-top:6px}.tab>span:first-child{display:none}.seg button{padding:0 9px}}`];
}
export function openReminders(h: Hass) { const at = root(); openWindow(at?.host ?? document.body, { kind: "remind" }, h, undefined, at); }
export function openSettings(host: HTMLElement, hass: Hass) { const e = document.createElement("rondo-settings") as RondoSettings; e.hass = hass; return modal(host, e, t("Rondo-Einstellungen"), 640, 860); }
/** Kleiner runder Knopf fürs Dashboard, öffnet die zentralen Einstellungen. */
export class RondoSettingsCard extends HTMLElement {
  private h?: Hass;
  setConfig() { /* keine Optionen */ }
  set hass(h: Hass) {
    const first = !this.h; this.h = h; setLang(h); settings.connect(h); if (!first) return;
    const r = this.attachShadow({ mode: "open" });
    r.innerHTML = `<style>:host{display:block}button{width:42px;height:42px;border-radius:50%;border:0;cursor:pointer;color:#f2f3f5;background:#1d1e22;display:grid;place-items:center;--mdc-icon-size:21px}button:focus-visible{outline:2.5px solid #5ba4fc}</style><button aria-label="${t("Rondo-Einstellungen")}"><ha-icon icon="mdi:tune-variant"></ha-icon></button>`;
    r.querySelector("button")!.onclick = () => openSettings(this, this.h);
  }
  getCardSize() { return 1; }
  getGridOptions() { return { columns: 2, rows: 1, min_columns: 1 }; }
}
