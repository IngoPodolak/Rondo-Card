// Preisbalken und Einstellungen zum geplanten Laden. Die Zeile selbst steht in jobs.ts.
import { LitElement, html, svg, css, nothing } from "lit";
import type { Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import * as C from "./charge.ts";
import { grid, prices } from "./prices.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks } from "./style.ts";
import { clock } from "./job.ts";

/** Preise von jetzt bis zur Abfahrt, das geplante Fenster ist farbig. */
export function bars(h: Hass, c: Obj, now: number, q?: C.Quote) {
  const p = prices.get(h, { price: c.price }), g = grid(p), end = C.deadline(h, c, now) ?? now + 432e5, l = p.filter(([a], i) => (p[i + 1]?.[0] ?? a + g) > now && a < end).slice(0, 240); if (l.length < 4) return nothing;
  const W = 336, B = 70, lo = Math.min(0, ...l.map((x) => x[1])), hi = Math.max(1, ...l.map((x) => x[1])), y = (v: number) => B - ((v - lo) / (hi - lo)) * B, w = W / l.length, far = end - now > 864e5, at = (x: number) => `${far ? `${new Date(x).toLocaleDateString(h.locale?.language, { weekday: "short" })} ` : ""}${clock(h, x)}`, tag = (i: number) => at(l[i][0]), mid = l.length >> 1;
  return html`<div class="ch" role="img" aria-label="${t("Strompreis")}: ${num(Math.min(...l.map((x) => x[1])))} ${t("bis")} ${num(hi)} ct"><svg viewBox="0 0 ${W} ${B}" preserveAspectRatio="none" aria-hidden="true">${l.map(([a, v], i) => svg`<rect x=${(i * w + 0.5).toFixed(1)} y=${Math.min(y(v), y(0)).toFixed(1)} width=${Math.max(0.6, w - 1).toFixed(1)} height=${Math.max(1, Math.abs(y(v) - y(0))).toFixed(1)} rx="1.4" class=${q && a >= q.from - 1 && a < q.to ? "on" : ""}/>`)}</svg><div><span>${tag(0)}</span><span>${tag(mid)}</span><span>${at(Math.min(end, l.at(-1)![0] + g))}</span></div></div>`;
}
/** Uhrzeit, an einem anderen Tag mit Wochentag davor. */
export const day = (h: Hass, x: number, now: number) => `${new Date(x).toDateString() === new Date(now).toDateString() ? "" : `${new Date(x).toLocaleDateString(h.locale?.language, { weekday: "short" })} `}${clock(h, x)}`;
const dated = (h: Hass, c: Obj) => H.dom(c.by) === "datetime" || !!H.attr(h, c.by).has_date;
/** Neue Abfahrt eintragen, mit Datum, wenn der Helfer eines kennt. */
function put(h: Hass, c: Obj, x: Date) {
  const z = (n: number) => String(n).padStart(2, "0"), time = `${z(x.getHours())}:${z(x.getMinutes())}:00`, day = `${x.getFullYear()}-${z(x.getMonth() + 1)}-${z(x.getDate())}`, d = H.dom(c.by);
  h.callService(d, d === "input_datetime" ? "set_datetime" : "set_value", { entity_id: c.by, ...(d === "datetime" ? { datetime: x.toISOString() } : d === "input_datetime" && dated(h, c) ? { datetime: `${day} ${time}` } : { time }) });
}
/** Uhrzeit in halben Stunden verstellen, der Tag bleibt. */
export function shift(h: Hass, c: Obj, now: number, by: number) { const d = C.deadline(h, c, now); if (!d) return; const a = new Date(d), x = new Date(d); x.setHours(0, (((Math.round((a.getHours() * 60 + a.getMinutes()) / 30) * 30 + by) % 1440) + 1440) % 1440, 0, 0); put(h, c, x); }
/** Wahl des Tages und der Uhrzeit, bis wann geladen sein soll. */
export function until(h: Hass, c: Obj, now: number, off = false) {
  const d = C.deadline(h, c, now); if (!d) return nothing; const x = new Date(d), day = (k: number) => { const y = new Date(now); y.setDate(y.getDate() + k); y.setHours(x.getHours(), x.getMinutes(), 0, 0); return y; };
  return html`${dated(h, c) ? html`<div class="days" role="group" aria-label=${t("Fertig bis")}>${[["Heute", 0], ["Morgen", 1], ["Übermorgen", 2]].map(([n, k]) => { const y = day(k as number), on = y.toDateString() === x.toDateString(); return html`<button aria-pressed=${on} ?disabled=${+y <= now && !on} @click=${() => !off && put(h, c, y)}>${t(n as string)}<small>${y.toLocaleDateString(h.locale?.language, { weekday: "short", day: "2-digit", month: "2-digit" })}</small></button>`; })}</div>` : nothing}${stepper(t("Fertig bis"), clock(h, d), (k) => !off && shift(h, c, now, k * 30))}`;
}
export const stepper = (l: string, v: string, run: (d: number) => void) => html`<div class="st"><span>${l}</span><button class="rb" aria-label="${l}: ${t("weniger")}" @click=${() => run(-1)}><ha-icon icon="mdi:minus"></ha-icon></button><b aria-live="polite">${v}</b><button class="rb" aria-label="${l}: ${t("mehr")}" @click=${() => run(1)}><ha-icon icon="mdi:plus"></ha-icon></button></div>`;
export const chargeCss = css`.days{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}.days button{min-height:46px;border-radius:min(18px,var(--r));background:var(--btn);text-align:center;font-weight:620;font-size:13px;line-height:1.25;padding:4px}.days small{display:block;font-weight:450;font-size:11.5px;color:var(--mut)}.days [aria-pressed=true]{background:color-mix(in srgb,var(--gr) 30%,var(--btn));box-shadow:inset 0 0 0 1.5px var(--gr)}.days [aria-pressed=true] small{color:var(--ink)}.days button:disabled{opacity:.4;cursor:default}
  .ch svg{display:block;width:100%;height:70px;overflow:visible}.ch rect{fill:color-mix(in srgb,var(--ink) 24%,transparent)}.ch .on{fill:var(--gr)}.ch>div{display:flex;justify-content:space-between;margin-top:5px;font-size:11.5px;color:var(--mut);font-variant-numeric:tabular-nums}
  .st{display:flex;align-items:center;gap:8px;min-height:40px}.st span{flex:1;min-width:0}.st b{min-width:58px;text-align:center;font-size:16px;font-weight:640;font-variant-numeric:tabular-nums}`;

export class RondoCharge extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false } };
  declare hass: Hass; declare config: Obj; private tm: any;
  private upd = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); prices.addEventListener("change", this.upd); settings.addEventListener("change", this.upd); this.tm = setInterval(this.upd, 6e4); }
  disconnectedCallback() { super.disconnectedCallback(); prices.removeEventListener("change", this.upd); settings.removeEventListener("change", this.upd); clearInterval(this.tm); }
  willUpdate() { if (this.hass) { setLang(this.hass); applyLook(this, this.hass); } }
  render() {
    const h = this.hass, c = this.config; if (!h || !c) return nothing; const now = Date.now(), q = C.quote(h, c, now), auto = c.auto && h.states[c.auto], m = c.max && h.states[c.max], mv = parseFloat(m?.state), L = C.log(h, c), on = auto?.state === "on";
    return html`<section>${auto ? html`<div class="st"><span>${t("Günstig laden (Automatik)")}</span><button class="tog" role="switch" aria-checked=${on} aria-label=${t("Günstig laden (Automatik)")} @click=${() => h.callService("homeassistant", on ? "turn_off" : "turn_on", { entity_id: c.auto })}></button></div>` : nothing}
      ${until(h, c, now)}
      ${isNaN(mv) ? nothing : stepper(t("Höchstdauer"), `${Math.floor(mv / 60)}:${String(Math.round(mv % 60)).padStart(2, "0")}`, (d) => h.callService(H.dom(c.max), "set_value", { entity_id: c.max, value: Math.min(m.attributes.max ?? 1440, Math.max(m.attributes.min ?? 0, mv + d * (m.attributes.step ?? 5))) }))}</section>
      <section>${bars(h, c, now, q)}${q && q.to > q.from ? html`<p class="mut">${t("Günstigstes Fenster")}: ${day(h, q.from, now)} ${t("bis")} ${clock(h, q.to)}${q.ct !== undefined ? `, Ø ${num(q.ct)} ct` : ""}</p>` : nothing}</section>
      ${L.length ? html`<section class="log"><h3>${t("Letzte Ladungen")}</h3>${L.slice(0, 8).map((x) => html`<div><span>${new Date(x.at).toLocaleDateString(h.locale?.language, { weekday: "short", day: "2-digit", month: "2-digit" })}</span><span>${x.kwh !== undefined ? `${num(x.kwh)} kWh` : ""}</span><b>${x.cost !== undefined ? C.euro(h, x.cost) : ""}</b></div>`)}</section>` : nothing}`;
  }
  static styles = [colors, looks, chargeCss, css`:host{display:block;font-size:14px;--mdc-icon-size:20px}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}section{display:grid;gap:10px;margin:0 4px 18px}section:empty{display:none}h3,p{margin:0}h3{font-size:15px;font-weight:620}.mut{color:var(--mut);font-size:13px}.rb{width:38px;height:38px;border-radius:min(19px,var(--r));background:var(--btn);display:grid;place-items:center;flex:none}
    .tog{width:46px;height:28px;border-radius:14px;background:color-mix(in srgb,var(--ink) 26%,transparent);position:relative;flex:none;transition:background .2s}.tog::after{content:"";position:absolute;left:3px;top:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .2s}.tog[aria-checked=true]{background:var(--gr)}.tog[aria-checked=true]::after{transform:translateX(18px)}
    .log{gap:7px}.log div{display:grid;grid-template-columns:1.3fr 1fr auto;font-variant-numeric:tabular-nums}.log b{font-weight:620}`];
}
