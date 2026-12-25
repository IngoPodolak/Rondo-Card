// Kachel und Fenster je Gewerk: Heizung, Beschattung, Licht sowie Fenster und Türen im ganzen Haus.
import { LitElement, html, css, nothing } from "lit";
import { expand, live, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import * as P from "./plan.ts";
import type { Kind, Target } from "./plan.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks, named } from "./style.ts";
import { openWindow } from "./window.ts";
import { cfgRef } from "./ui.ts";
export const TRADES: Record<string, [string, string, string]> = { heat: ["Heizung", "mdi:radiator", "var(--or)"], cover: ["Beschattung", "mdi:window-shutter", "var(--bl)"], light: ["Licht", "mdi:lightbulb", "var(--ye)"], open: ["Fenster und Türen", "mdi:shield-home", "var(--gr)"] };
interface Open { id: string; n: string; i: string; bad: boolean; s: string }
/** Fenster, Türen und Schlösser aller Räume. Haushaltsgeräte zählen nicht. */
export function openings(h: Hass, hide: string[] = []): Open[] {
  const no = h.demo ? hide : [...hide, ...live.hide];
  const ids = ["binary_sensor", "lock", "cover"].flatMap((d) => H.ofDom(h, d)).filter((id) => ((H.isWindow(h, id) && (H.attr(h, id).device_class === "window" || !H.gadget(h, id))) || H.dom(id) === "lock" || (H.dom(id) === "cover" && H.critical(h, id))) && !h.entities?.[id]?.hidden && !h.entities?.[id]?.entity_category && !no.includes(id) && !H.dead(h, id)), tw = H.cloudTwins(h, ids);
  return ids.filter((id) => !tw.has(h.entities?.[id]?.device_id) && (H.dom(id) === "lock" || H.areaOf(h, id) || H.dom(id) === "cover")).map((id) => { const l = H.dom(id) === "lock", bad = l ? h.states[id].state !== "locked" : H.dom(id) === "cover" ? h.states[id].state !== "closed" : h.states[id].state === "on"; return { id, bad, n: H.label(h, id), i: l ? (bad ? "mdi:lock-open-variant" : "mdi:lock") : H.dom(id) === "cover" ? (bad ? "mdi:garage-open" : "mdi:garage") : bad ? "mdi:window-open-variant" : "mdi:window-closed-variant", s: h.formatEntityState?.(h.states[id]) ?? h.states[id].state }; });
}
export class RondoTrade extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, edit: { type: Boolean }, big: { type: Boolean }, _open: { state: true }, _n: { state: true }, _ask: { state: true } };
  declare hass: Hass; declare config: Obj; declare edit: boolean; declare big: boolean; declare _open: boolean; declare _n: number; declare _ask: boolean; private tm: any;
  constructor() { super(); this._open = this._ask = false; this._n = 0; }
  private upd = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); settings.addEventListener("change", this.upd); }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.upd); }
  private at = 0;
  /** Die Kachel zeichnet nur neu, wenn sich ein Gerät ihres Gewerks ändert, sonst höchstens einmal je Minute. */
  shouldUpdate(ch: Map<string, any>) {
    const h = this.hass, o = ch.get("hass"); if (!h || !o || ch.size !== 1 || h.demo || this.big) return true;
    if ((["locale", "themes", "entities", "devices", "areas", "floors"] as const).some((k) => (o as any)[k] !== (h as any)[k]) || Date.now() - this.at > 6e4) return true;
    const k = this.config?.trade as string, d = k === "open" ? ["lock", "cover"] : [P.DOM[this.k] ?? "climate"], l = H.changed(o, h);
    return l.some((id) => d.includes(H.dom(id)) || (k === "open" && H.isWindow(h, id)) || this.seen.has(id));
  }
  private seen = new Set<string>();
  willUpdate() { this.at = Date.now(); if (!this.hass) return; setLang(this.hass); applyLook(this, this.hass); }
  private get k(): Kind { return this.config.trade; }
  private list(): Target[] { return P.targets(this.hass, this.k, this.config.hide); }
  private win(c: Obj) { if (!this.edit) openWindow(this, c, this.hass); }
  private all(l: Target[]) { return l.flatMap((x) => x.entities).filter((id) => !H.dead(this.hass, id)); }
  /** Alle Räume wärmer oder kälter, bis der nächste Wechsel im Zeitplan kommt. Mehrere Tipps werden zusammengefasst. */
  private bump(d: number) { const st = P.stepOf(this.hass, "heat"); this._n += d * st; clearTimeout(this.tm); this.tm = setTimeout(() => { const h = this.hass; for (const id of this.all(this.list())) { const a = H.attr(h, id); if (h.states[id].state !== "off" && a.temperature !== undefined && a.temperature !== null) h.callService("climate", "set_temperature", { entity_id: id, temperature: Math.min(a.max_temp ?? 30, Math.max(a.min_temp ?? 7, a.temperature + this._n)) }); } this._n = 0; }, 700); }
  private rb(i: string, l: string, run: () => void, on = "") { return html`<button class="rb ${on ? "on" : ""}" style="--k:${on}" aria-label=${l} title=${l} @click=${(e: Event) => { if (this.edit) return; e.stopPropagation(); navigator.vibrate?.(6); run(); }}><ha-icon .icon=${i}></ha-icon></button>`; }
  private sum(l: Target[]): string {
    const h = this.hass, cov = settings.all.cover; if (this._n) return `${t("Alle Räume")} ${this._n > 0 ? "+" : "−"} ${num(Math.abs(this._n))}°`;
    if ((this.config.trade as string) === "open") { const o = openings(h, this.config.hide), b = o.filter((x) => x.bad); return b.length ? b.slice(0, 2).map((x) => `${x.n} ${x.s.toLowerCase()}`).join(", ") + (b.length > 2 ? ` +${b.length - 2}` : "") : t(o.length ? "Alles zu" : "Keine Fenster oder Türen gefunden"); }
    if (this.k === "heat") { const m = P.houseOf(h).mode, on = l.filter((x) => H.isOn(h, x.entities[0])), ok = on.filter((x) => H.gauge(h, x.entities[0])?.reached).length, v = l.map((x) => +H.attr(h, x.entities[0]).current_temperature).filter((x) => !isNaN(x)), avg = v.length ? `Ø ${num(v.reduce((a, b) => a + b, 0) / v.length)}°` : ""; return [m && m !== "home" && P.canPlan(h) ? t(P.MODES[m][0]) : "", on.length ? `${ok} ${t("von")} ${on.length} ${t("am Ziel")}` : t("alles aus"), avg].filter(Boolean).join(", "); }
    if (this.k === "cover") { const p = l.map((x) => this.pos(x)).filter((x): x is number => x !== undefined), z = p.filter((x) => x <= 2).length, o = p.filter((x) => x >= 98).length, mid = p.length - z - o; return [z ? `${z} ${t("zu")}` : "", mid ? `${mid} ${t("teilweise")}` : "", o ? `${o} ${t("offen")}` : ""].filter(Boolean).join(", ") || t(cov ? "nicht erreichbar" : ""); }
    const n = this.all(l).filter((id) => H.isOn(h, id)).length; return n ? `${n} ${t(n === 1 ? "Licht an" : "Lichter an")}` : t("alles aus");
  }
  private pos(x: Target) { const l = x.entities.filter((id) => !H.dead(this.hass, id)); return l.length ? Math.round(l.reduce((s, id) => s + H.coverPos(this.hass, id), 0) / l.length) : undefined; }
  private keys(l: Target[]) {
    const h = this.hass, ids = this.all(l), go = (s: string) => () => h.callService("cover", s, { entity_id: ids }); if (!ids.length) return nothing;
    if (this.k === "heat") return html`${this.rb("mdi:minus", t("Alle kälter"), () => this.bump(-1))}${this.rb("mdi:plus", t("Alle wärmer"), () => this.bump(1))}`;
    if (this.k === "cover") return html`${this.rb("mdi:arrow-up", t("Alle auf"), go("open_cover"))}${H.canStop(h, ids) ? this.rb("mdi:stop", t("Alle stoppen"), go("stop_cover")) : nothing}${this.rb("mdi:arrow-down", t("Alle zu"), go("close_cover"))}`;
    const on = ids.filter((id) => H.isOn(h, id)); return this.k === "light" ? this.rb("mdi:power", t("Alle Lichter aus"), () => on.length && h.callService("light", "turn_off", { entity_id: on }), on.length ? "var(--ye)" : "") : nothing;
  }
  private pill(x: Target) {
    const h = this.hass, id = x.entities[0]; let c = "", v = "";
    if (this.k === "heat") { const g = H.gauge(h, id), a = H.attr(h, id); c = H.dead(h, id) || !H.isOn(h, id) ? "" : g?.reached ? "var(--gr)" : g?.mode === "cool" ? "#4fb7ff" : g ? "var(--or)" : ""; v = a.current_temperature === undefined ? "–" : `${num(a.current_temperature)}°`; }
    else if (this.k === "cover") { const p = this.pos(x); c = p === undefined || p >= 98 ? "" : "var(--bl)"; v = p === undefined ? "–" : P.valueText(h, "cover", p, settings.all.cover).toLowerCase().replace(/ (zu|offen|closed|open)$/, ""); }
    else { const on = x.entities.filter((e) => H.isOn(h, e)); c = on.length ? H.lightColor(h, on) : ""; v = on.length ? (x.entities.length > 1 ? `${on.length} ${t("an")}` : t("an")) : t("aus"); }
    return html`<button class="pl" title=${x.name} aria-label="${x.name}: ${v}" style="--c:${c || "var(--mut)"}" @click=${(e: Event) => { e.stopPropagation(); this.win(x.area ? { area: x.area } : { entity: id }); }}><span class=${c ? "on" : ""}><ha-icon .icon=${x.icon}></ha-icon></span><b>${x.name}</b><small>${v}</small></button>`;
  }
  /** Zeitpläne des Gewerks mit dem nächsten Wechsel. Nur wo es Pläne gibt oder geben kann. */
  private plans() {
    const h = this.hass; if ((this.config.trade as string) === "open" || !P.canPlan(h)) return nothing; const l = Object.values(P.plansOf(h)).filter((p) => p.kind === this.k), on = l.filter((p) => p.enabled), next = on.filter((p) => p.state?.next && !p.state.blocked).sort((a, b) => +new Date(a.state!.next!.at) - +new Date(b.state!.next!.at))[0]; if (!l.length && !P.canEdit(h)) return nothing;
    return html`<button class="pn ${on.length ? "on" : ""}" @click=${(e: Event) => { e.stopPropagation(); this.win({ kind: "plan", plan: this.k }); }}><ha-icon icon=${l.length ? "mdi:clock-outline" : "mdi:clock-plus-outline"}></ha-icon><span>${t("Zeitpläne, alle Räume")}</span><b>${l.length ? (next ? P.nextText(h, next, settings.all.cover) : t("alle aus")) : t("anlegen")}</b></button>`;
  }
  private house() {
    const h = this.hass; if (this.k !== "heat" || !P.canPlan(h) || !Object.values(P.plansOf(h)).some((p) => p.kind === "heat")) return nothing;
    const H_ = P.houseOf(h), m = H_.mode ?? "home", st = P.stepOf(h, "heat"), set = (x: Obj) => !this.edit && h.callWS({ type: "rondo/house", ...x }), v = m === "home" ? H_.offset ?? 0 : H_.temps?.[m];
    return html`<div class="md">${Object.entries(P.MODES).map(([k, [n, i]]) => html`<button aria-pressed=${m === k} style="--k:${k === "home" ? "var(--gr)" : "var(--bl)"}" @click=${(e: Event) => { e.stopPropagation(); set({ mode: k }); }}><ha-icon .icon=${i}></ha-icon>${t(n)}</button>`)}</div>
      <div class="ct">${this.rb("mdi:minus", t("Weniger"), () => set(m === "home" ? { offset: v - st } : { temps: { [m]: v - st } }))}<div class="bx"><span>${m === "home" ? t("Alle Pläne wärmer oder kälter") : `${t(P.MODES[m][0])}: ${t("alle Räume auf")}`}</span><b>${m === "home" ? `${v > 0 ? "+ " : v < 0 ? "− " : ""}${num(Math.abs(v))}°` : `${num(v)}°`}</b></div>${this.rb("mdi:plus", t("Mehr"), () => set(m === "home" ? { offset: v + st } : { temps: { [m]: v + st } }))}</div>`;
  }
  private bars(l: Target[]) {
    const h = this.hass, S = P.sunOf(h), d = P.today(), w = l.map((x) => [x, P.plansOf(h)[x.id]] as const).filter((x) => x[1]); if (!w.length) return nothing;
    return html`<h3>${t("Heute")}</h3>${w.map(([x, p]) => html`<button class="br ${p.enabled ? "" : "off"}" @click=${() => this.win({ kind: "plan", plan: this.k, target: x })}><b>${x.name}</b><span>${P.segs(p, d, S).map((s) => html`<i style="left:${(s.a / P.DAY) * 100}%;width:${((s.e - s.a) / P.DAY) * 100}%;background:${P.css(P.rgb(h, this.k, s.v))}"></i>`)}<em style="left:${(P.nowMin() / P.DAY) * 100}%"></em></span></button>`)}`;
  }
  render() {
    const h = this.hass, c = this.config; if (!h || !c) return nothing; const T = TRADES[c.trade] ?? TRADES.heat, open = (c.trade as string) === "open", l = open ? [] : this.list(), o = open ? openings(h, c.hide) : [], bad = o.some((x) => x.bad), ic = expand("icon", c.icon), col = named(ic.color) ?? (open ? (bad ? "var(--re)" : "var(--gr)") : T[2]);
    this.seen = new Set(l.flatMap((x) => x.entities));
    const active = open ? bad : this.k === "heat" ? l.some((x) => H.isOn(h, x.entities[0])) : this.k === "cover" ? l.some((x) => (this.pos(x) ?? 100) < 98) : this.all(l).some((id) => H.isOn(h, id));
    if (this.big) return html`${open ? html`${o.sort((a, b) => +b.bad - +a.bad).map((x) => html`<rondo-card .hass=${h} ${cfgRef({ entity: x.id })}></rondo-card>`)}` : html`<div class="kb">${this.keys(l)}<span>${this.sum(l)}</span></div>${this.house()}${this.plans()}${this.bars(l)}<h3>${t("Räume")}</h3><div class="gr">${l.flatMap((x): Obj[] => (this.k === "light" && x.area ? [{ area: x.area }] : x.entities.map((id) => ({ entity: id, ...(x.area && x.entities.length === 1 ? { name: x.name } : {}) })))).map((q) => html`<rondo-card .hass=${h} ${cfgRef(q)}></rondo-card>`)}</div>`}`;
    return html`<div class="t" style="--c:${active ? col : "var(--mut)"}"><div class="hd"><button class="sym" aria-label="${c.name ?? t(T[0])}: ${t("Öffnen")}" @click=${() => this.win({ kind: "tradewin", trade: c.trade, hide: c.hide })}><ha-icon .icon=${ic.icon ?? T[1]}></ha-icon></button><button class="tx" aria-expanded=${open ? nothing : this._open} @click=${() => { if (this.edit) return; if (open) this.win({ kind: "tradewin", trade: "open", hide: c.hide }); else this._open = !this._open; }}><b>${c.name ?? t(T[0])}</b><span>${this.sum(l)}</span></button>${this.keys(l)}</div>
      ${open ? (o.length ? html`<div class="ps">${o.map((x) => html`<button class="pl" title=${x.n} aria-label="${x.n}: ${x.s}" style="--c:${x.bad ? "var(--re)" : "var(--mut)"}" @click=${() => this.win({ kind: "tradewin", trade: "open", hide: c.hide })}><span class=${x.bad ? "on" : ""}><ha-icon .icon=${x.i}></ha-icon></span><b>${x.n}</b></button>`)}</div>` : nothing) : l.length ? html`<div class="ps">${l.map((x) => this.pill(x))}</div>` : html`<p class="mut">${t("Hier gibt es noch keine passenden Geräte.")}</p>`}
      ${this._open && !open ? html`<div class="mo">${this.house()}${this.plans()}</div>` : nothing}</div>`;
  }
  static styles = [colors, looks, css`:host{display:block;font-size:14px;--mdc-icon-size:20px;-webkit-user-select:none;user-select:none;container-type:inline-size}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}h3{margin:16px 4px 8px;font-size:15px;font-weight:620}.mut{color:var(--mut);margin:0;padding:4px 14px 12px}
    .t{border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);overflow:hidden}.hd{display:flex;align-items:center;gap:6px;height:50px;padding:0 6px}.sym{width:38px;height:38px;border-radius:min(19px,var(--r));display:grid;place-items:center;color:var(--c);background:color-mix(in srgb,var(--c) var(--sym),var(--btn));flex:none;--mdc-icon-size:22px}.tx{flex:1;min-width:0;text-align:left;padding-left:5px;line-height:1.28;align-self:stretch}.tx b,.tx span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tx b{font-weight:600;font-size:13px}.tx span{font-size:12px;color:color-mix(in srgb,var(--ink) 90%,transparent)}
    .rb{width:36px;height:36px;border-radius:min(18px,var(--r));background:var(--btn);display:grid;place-items:center;flex:none;transition:transform .12s,background .2s}.rb.on{background:var(--k);color:#0a0b0d}.rb:active{transform:scale(.93)}
    .ps{display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:7px;padding:3px 10px 11px}.pl{display:grid;justify-items:center;gap:1px;min-width:0;text-align:center}.pl span{width:100%;height:36px;border-radius:min(18px,var(--r));display:grid;place-items:center;background:var(--trk);color:var(--c);margin-bottom:3px;transition:background .3s,color .3s}.pl .on{background:color-mix(in srgb,var(--c) 36%,var(--trk))}.pl b{font-size:11.5px;font-weight:560;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pl small{font-size:11.5px;color:var(--mut)}:host([look~=light]) .pl span,:host([look~=glass-light]) .pl span,:host([look~=light]) .sym,:host([look~=glass-light]) .sym{color:color-mix(in srgb,var(--c) 58%,#000)}
    .mo{display:grid;grid-template-columns:minmax(0,1fr);gap:9px;padding:0 10px 12px;animation:in .22s}@keyframes in{from{opacity:0;transform:translateY(-8px)}}.md{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}.md button{min-height:62px;border-radius:min(22px,var(--r));background:var(--trk);display:grid;place-content:center;justify-items:center;gap:4px;font-size:12.5px;font-weight:580}.md [aria-pressed=true]{background:color-mix(in srgb,var(--k) 30%,var(--trk));box-shadow:inset 0 0 0 1.5px var(--k)}
    .ct{display:flex;gap:6px}.bx,.pn{flex:1;min-width:0;height:42px;border-radius:min(21px,var(--r));background:var(--trk);display:flex;align-items:center;gap:9px;padding:0 15px;font-size:13.5px}.bx span,.pn span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:560}.bx b,.pn b{font-weight:660;white-space:nowrap}.pn{width:100%}.pn.on{background:color-mix(in srgb,var(--bl) 26%,var(--trk))}
    .kb{display:flex;align-items:center;gap:7px;margin-bottom:12px}.kb span{color:var(--mut);padding-left:6px}:host>.md,:host>.ct{margin-bottom:9px}.gr{display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))}:host>rondo-card{display:block;margin-top:8px}
    .br{display:flex;align-items:center;gap:10px;width:100%;height:34px}.br.off{opacity:.45}.br b{width:104px;font-weight:560;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.br span{position:relative;flex:1;height:26px;border-radius:min(13px,var(--r));overflow:hidden;background:var(--trk)}.br i{position:absolute;top:0;bottom:0;box-shadow:inset -1.5px 0 rgba(0,0,0,.35)}.br em{position:absolute;top:0;bottom:0;width:2.5px;background:#fff;box-shadow:0 0 6px rgba(0,0,0,.7)}`];
}
