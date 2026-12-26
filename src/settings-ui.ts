import { LitElement, html, css, nothing } from "lit";
import { settings, type Scope } from "./settings.ts";
import type { Hass } from "./ha.ts";
import { live } from "./config.ts";
import { ACTIONS } from "./fields.ts";
import { t, setLang } from "./i18n.ts";
import { colors } from "./style.ts";
import { modal, ui } from "./ui.ts";
export class RondoSettings extends LitElement {
  static properties = { hass: { attribute: false }, scope: { state: true } };
  declare hass: Hass; declare scope: Scope;
  constructor() { super(); this.scope = "user"; }
  private on = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); settings.addEventListener("change", this.on); }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.on); }
  private get v() { const d = settings.data; return this.scope === "user" ? settings.all : { ...Object.fromEntries(Object.keys(settings.all).map((k) => [k, settings.under("system", k)])), ...d.system }; }
  private set = (k: string, v: any) => settings.set(this.hass, this.scope, k, v);
  private sel(k: string, o: [any, string][], l = "") { const v = this.v[k]; return html`<select id=${k} aria-label=${l || nothing} @change=${(e: any) => this.set(k, o[e.target.selectedIndex][0])}>${o.map((x) => html`<option ?selected=${x[0] === v}>${x[1]}</option>`)}${o.some((x) => x[0] === v) ? nothing : html`<option selected disabled>${typeof v === "object" ? t("Eigene Aktion") : v}</option>`}</select>`; }
  private seg(k: string, o: [any, string][]) { return html`<div class="seg" role="group">${o.map((x) => html`<button aria-pressed=${this.v[k] === x[0]} @click=${() => this.set(k, x[0])}>${t(x[1])}</button>`)}</div>`; }
  private rng(k: string, max: number, u: string) { return html`<input id=${k} type="range" min="0" max=${max} .value=${String(this.v[k])} @change=${(e: any) => this.set(k, +e.target.value)}><b>${this.v[k]} ${u}</b>`; }
  render() {
    const h = this.hass; if (!h) return nothing; setLang(h); settings.connect(h);
    const act = ACTIONS.map((a) => [a[0], t(a[1])] as [string, string]), L = (l: string, c: any, f = "") => html`<div class="f"><label for=${f || nothing}>${t(l)}</label>${c}</div>`;
    const S = (n: number): [number, string] => [n, n ? `${t("nach")} ${n} ${t("Sekunden")}` : t("nie")], two: [string, string][] = [["two", "Getrennt"], ["one", "Ein Knopf"]];
    return html`<div class="w"><header><h2>${t("Rondo-Einstellungen")}</h2><button class="ib" aria-label=${t("Schließen")} @click=${() => this.dispatchEvent(new Event("done"))}><ha-icon icon="mdi:close"></ha-icon></button></header><div class="b">
      ${L("Gilt für", html`<div class="seg" role="group">${([["user", "Nur mich"], ["system", "Alle"]] as [Scope, string][]).map((x) => html`<button aria-pressed=${this.scope === x[0]} ?disabled=${x[0] === "system" && !h.user?.is_admin} @click=${() => (this.scope = x[0])}>${t(x[1])}</button>`)}</div>`)}
      <p class="mut">${t(h.user?.is_admin ? "Eigene Werte haben Vorrang vor denen für alle." : "Nur Administratoren können für alle ändern.")}</p>
      <h3>${t("Bedienung")}</h3><div class="tab"><span></span><b>${t("Kurz drücken")}</b><b>${t("Lang drücken")}</b>
      ${[["symg", "Symbol bei Geräten"], ["symr", "Symbol bei Räumen"], ["btn", "Knöpfe auf der Kachel"], ["tile", "Kachel, Name und freie Fläche"]].map(([k, n]) => html`<span>${t(n)}</span>${this.sel(k + "_tap", act, `${t(n)}: ${t("Kurz drücken")}`)}${this.sel(k + "_hold", act, `${t(n)}: ${t("Lang drücken")}`)}`)}</div>
      ${L("Lang bedeutet", this.sel("press", [300, 400, 500, 700, 1000].map((n) => [n, `${(n / 1000).toLocaleString(h.locale?.language)} ${t("Sekunden")}`])), "press")}
      ${L("Zurück zur Standardfunktion", this.sel("reset", [S(5), S(10), S(30), S(0)]), "reset")}
      ${L("Lichtknöpfe der Lichtkachel", this.seg("light_tile", two))}${L("Lichtknöpfe der Raumkachel", this.seg("light_room", two))}
      ${L("Kachel in Lichtfarbe", html`<button class="tog" role="switch" aria-label=${t("Kachel in Lichtfarbe")} aria-checked=${this.v.light_color} @click=${() => this.set("light_color", !this.v.light_color)}></button>`)}
      ${L("Rollladen", this.seg("cover", [["closed", "in Prozent zu"], ["open", "in Prozent offen"]]))}
      ${L("Lamellenwinkel", this.seg("angle", [["deg", "Grad"], ["pct", "Prozent"]]))}
      ${this.v.angle === "deg" ? html`${L("Winkel geschlossen", this.sel("angle0", [-90, -75, 0, 75, 90, 180].map((n) => [n, n + "°"])), "angle0")}${L("Winkel offen", this.sel("angle100", [-90, -75, 0, 75, 90, 180].map((n) => [n, n + "°"])), "angle100")}` : nothing}
      ${L("Text auf der Raumkachel", this.seg("room_line", [["climate", "Temperatur"], ["state", "Licht"]]))}
      ${L("Steckdosen, Heizung und Klima vor dem Ausschalten nachfragen", html`<button class="tog" role="switch" aria-label=${t("Steckdosen, Heizung und Klima vor dem Ausschalten nachfragen")} aria-checked=${this.v.ask_outlet} @click=${() => this.set("ask_outlet", !this.v.ask_outlet)}></button>`)}
      ${live.server ? L("Bewegungsmelder sperren für", this.sel("lock", [30, 60, 120, 240, 480, 0].map((n) => [n, n ? (n < 60 ? `${n} ${t("Min.")}` : `${n / 60} ${t("Std.")}`) : t("Dauerhaft")])), "lock") : nothing}
      ${L("Gemeinsame Räume und Sperrdauer", html`<span class="mut">${t(live.server ? "Rondo-Integration aktiv" : "braucht die Rondo-Integration")}</span>`)}
      ${customElements.get("home-connect-card") ? L("Home Connect Card für Klima und Geräte nutzen", html`<button class="tog" role="switch" aria-label=${t("Home Connect Card für Klima und Geräte nutzen")} aria-checked=${this.v.hc_card} @click=${() => this.set("hc_card", !this.v.hc_card)}></button>`) : nothing}
      <h3>${t("Aussehen")}</h3>
      ${L("Design", html`<select aria-label=${t("Design")} @change=${(e: any) => this.set("style", e.target.value)}>${[["auto", "Wie das Dashboard"], ["standard", "Rondo"], ["light", "Hell"], ["oled", "OLED"], ["mirror", "Smart Mirror"], ["glass", "Milchglas"], ["liquid", "Liquid Glass"], ["glow", "Window Glow"]].map(([k, n]) => html`<option value=${k} ?selected=${this.v.style === k}>${t(n)}</option>`)}</select>`)}
      ${this.v.style === "auto" ? html`<p class="mut">${t("Rondo folgt dem Stil-Umschalter des Dashboards, sonst dem Design von Home Assistant.")}</p>` : nothing}
      ${["glass", "liquid", "glow"].includes(this.v.style) ? html`${L("Glas", this.seg("glass", [["auto", "Auto"], ["dark", "Dunkel"], ["light", "Hell"]]))}${L("Durchsichtigkeit", this.rng("transparency", 90, "%"), "transparency")}${L("Unschärfe", this.rng("blur", 40, "px"), "blur")}` : nothing}
      ${L("Ecken", this.seg("corners", [["round", "Rund"], ["soft", "Weich"], ["square", "Kantig"]]))}
      ${L("Animationen auf diesem Gerät", html`<div class="seg" role="group">${[["full", "Voll"], ["low", "Sparsam"], ["off", "Aus"]].map((x) => html`<button aria-pressed=${settings.anim === x[0]} @click=${() => settings.setAnim(x[0])}>${t(x[1])}</button>`)}</div>`)}
      <button class="chip" @click=${() => settings.save(h, this.scope, {})}><ha-icon icon="mdi:restore"></ha-icon>${t("Alles zurücksetzen")}</button></div></div>`;
  }
  static styles = [colors, ui, css`:host{height:100%}.w{height:100%;display:flex;flex-direction:column}header{display:flex;justify-content:space-between;align-items:center;padding:14px 16px 14px 22px;border-bottom:1px solid #292b30}.b{overflow:auto;padding:8px 22px 24px;flex:1}h3{margin:24px 0 8px;font-size:15px}.b>.chip{margin-top:18px}.f>label{flex:1 1 150px}.f>select{flex-basis:170px;width:170px}
    .tab{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px 10px;align-items:center;padding-bottom:10px;border-bottom:1px solid #292b30}.tab select{width:100%;min-width:0}.tab b{font-size:13px;font-weight:560;color:var(--mut)}
    @container (max-width:480px){.b{padding:8px 16px 24px}.tab{grid-template-columns:1fr 1fr}.tab span{grid-column:1/-1;margin-top:6px}.tab>span:first-child{display:none}.seg button{padding:0 9px}}`];
}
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
