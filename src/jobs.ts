// „Alles, was gerade arbeitet“: eine Zeile je Gerät mit Fortschritt, ausgeklappt mit Ring und Einzelheiten. Ruht alles, verschwindet die Kachel.
import { LitElement, html, svg, css, nothing } from "lit";
import { list, live, type Obj } from "./config.ts";
import * as H from "./ha.ts";
import type { Hass } from "./ha.ts";
import * as J from "./job.ts";
import { applyLook, settings } from "./settings.ts";
import { num, setLang, t } from "./i18n.ts";
import { colors, looks } from "./style.ts";
import { board } from "./extra.ts";

const ACT: Record<J.Act["k"], [string, string]> = { pause: ["mdi:pause", "Anhalten"], resume: ["mdi:play", "Fortsetzen"], stop: ["mdi:stop", "Abbrechen"], home: ["mdi:home", "Zur Station"] };
/** Alles, was die Kachel zeigen kann, auch für die Auswahl im Editor. */
export const jobSources = (h: Hass): J.Source[] => [...J.sources(h), ...J.carSources(h, h.demo ? [{ device: "car1" }] : board.cars)];
const own = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem("rondo-jobs") ?? "{}"); } catch { return {}; } };
export class RondoJobs extends LitElement {
  static properties = { hass: { attribute: false }, config: { attribute: false }, edit: { type: Boolean }, preview: { type: Boolean }, _open: { state: true }, _ask: { state: true }, _n: { state: true } };
  declare hass: Hass; declare config: Obj; declare edit: boolean; declare preview: boolean; declare _open: string; declare _ask: string; declare _n: number;
  private force = false; private tm: any; private at: any; private list: J.Job[] = []; private ids = new Set<string>(); private end = new Map<string, { k: string; at?: number }>(); private gone: Record<string, string> = {};
  constructor() { super(); this._open = this._ask = ""; this._n = 0; }
  private upd = () => { this.force = true; this.requestUpdate(); };
  connectedCallback() { super.connectedCallback(); settings.addEventListener("change", this.upd); this.tm = setInterval(() => { if (!document.hidden && this.list.some(J.working)) this.upd(); }, 3e4); this.upd(); }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.upd); clearInterval(this.tm); clearTimeout(this.at); }
  shouldUpdate(ch: Map<string, any>) { if (this.force) { this.force = false; return true; } const o = ch.get("hass"), h = this.hass; if (!o || !h || ch.size > 1) return true; return o.locale !== h.locale || o.themes !== h.themes || o.entities !== h.entities || o.devices !== h.devices || H.changed(o, h).some((id) => this.ids.has(id)); }
  willUpdate() {
    const h = this.hass, c = this.config; if (!h || !c) return; setLang(h); applyLook(this, h); const off: string[] = list(c.hide) ?? [], S = jobSources(h).filter((s) => !off.includes(s.key)), now = Date.now(); this.ids = new Set(S.flatMap((s) => s.ids)); if (!h.demo && !this.edit) for (const s of S) this.look(s);
    const seen = (k: string) => { const l = [live.jobs?.[k], own()[k], this.gone[k]].map((x) => Date.parse(x ?? "")).filter((x) => !isNaN(x)); return l.length ? Math.max(...l) : undefined; };
    this.list = J.sorted(S.map((s) => J.job(h, s, now, this.end.get(s.key)?.at, seen(s.key)))).filter((j) => c.idle || J.working(j));
  }
  /** Manche Geräte melden „fertig“ nur für Sekunden. Wann es war, weiß der Verlauf von Home Assistant. */
  private look(s: J.Source) {
    const h = this.hass; if (s.car || !s.mains.length || ["vac", "mow", "print"].includes(s.kind) || !s.mains.every((id) => ["idle", "gone"].includes(J.phaseOf(h.states[id]?.state)))) { this.end.delete(s.key); return; }
    const w = [...s.mains, ...s.doors], k = w.map((id) => h.states[id]?.last_changed).join(), old = this.end.get(s.key); if (old?.k === k) return; const now = Date.now(); this.end.set(s.key, { k, at: old?.at });
    h.callWS({ type: "history/history_during_period", start_time: new Date(now - 432e5).toISOString(), entity_ids: w, minimal_response: true, no_attributes: true, significant_changes_only: false }).then((r: any) => {
      const e = this.end.get(s.key); if (e?.k !== k) return; const rows = (id: string): J.Row[] => (r?.[id] ?? []).map((x: any) => ({ s: x.s, t: (x.lc ?? x.lu) * 1000 })); e.at = J.ended(s.mains.flatMap(rows), s.doors.map(rows), now); this.upd();
    }).catch(() => {});
  }
  updated() { const off = !this.edit && !this.preview && !this.list.length, host = (this.getRootNode() as ShadowRoot).host as HTMLElement; if (host && host.hidden !== off) { host.hidden = off; host.dispatchEvent(new CustomEvent("card-visibility-changed", { detail: { value: !off }, bubbles: true, composed: true })); } }
  /** Abgehakt gilt auf allen Geräten, ohne Integration nur in diesem Browser. */
  private done(j: J.Job) { if (this.edit) return; const at = new Date().toISOString(); this.gone = { ...this.gone, [j.key]: at }; this.upd(); if (this.hass.demo) return; const local = () => { try { localStorage.setItem("rondo-jobs", JSON.stringify({ ...own(), [j.key]: at })); } catch { /* gesperrt */ } }; live.server ? this.hass.callWS({ type: "rondo/job_done", key: j.key }).catch(local) : local(); }
  private act(j: J.Job, a: J.Act, sure = false) { if (this.edit) return; if (a.ask && !sure) { this._ask = j.key; clearTimeout(this.at); this.at = setTimeout(() => (this._ask = ""), 8000); return; } this._ask = ""; navigator.vibrate?.(15); this.hass.callService(...a.run); }
  private ring(j: J.Job) { const p = j.pct ?? 0, L = 2 * Math.PI * 50; return html`<div class="ring" role="img" aria-label="${num(p, 0)} %"><svg viewBox="0 0 120 120" aria-hidden="true">${svg`<circle cx="60" cy="60" r="50"/><circle class="v" cx="60" cy="60" r="50" stroke-dasharray="${(L * p) / 100} ${L}" transform="rotate(-90 60 60)" style=${p ? "" : "opacity:0"}/>`}</svg><b>${num(p, 0)} %</b></div>`; }
  private more(j: J.Job) {
    const A = j.acts, stop = A.find((a) => a.ask), s = jobSources(this.hass).find((x) => x.key === j.key), win = s && !this.hass.demo ? J.windowOf(this.hass, s, board.frees) : undefined;
    return html`<div class="mo">${j.pct !== undefined || j.rows.length ? html`<div class="pr">${j.pct === undefined ? nothing : this.ring(j)}<div class="kv">${j.rows.map(([a, b]) => html`<div><small>${t(a)}</small><b>${b}</b></div>`)}</div></div>` : nothing}
      ${this._ask === j.key && stop ? html`<div class="q" role="alertdialog" aria-label=${t("Wirklich abbrechen?")}><b>${t("Wirklich abbrechen?")}</b><div class="two"><button @click=${() => (this._ask = "")}>${t("Weiterlaufen lassen")}</button><button class="yes" @click=${() => this.act(j, stop, true)}>${t("Ja, abbrechen")}</button></div></div>` : A.length ? html`<div class="two">${A.map((a) => html`<button @click=${() => this.act(j, a)}><ha-icon .icon=${ACT[a.k][0]}></ha-icon>${t(ACT[a.k][1])}</button>`)}</div>` : nothing}
      ${win ? html`<div class="two"><button @click=${() => !this.edit && board.open(win)}><ha-icon icon="mdi:open-in-app"></ha-icon>${t("Alle Einstellungen")}</button></div>` : nothing}</div>`;
  }
  private row(j: J.Job) {
    const open = this._open === j.key, main = j.acts.find((a) => (j.kind === "vac" || j.kind === "mow" ? ["resume", "home"] : ["pause", "resume"]).includes(a.k)), can = !!j.rows.length || !!j.acts.length || j.pct !== undefined, grow = () => { if (!this.edit && can) { this._ask = ""; this._open = open ? "" : j.key; } }, fill = j.ph === "done" ? 100 : ["run", "pause"].includes(j.ph) ? j.pct : undefined;
    return html`<div class="t ${open ? "open" : ""} ${j.ph}" style="--c:${j.c}"><div class="r">${fill === undefined || open ? nothing : html`<i class="f" style="width:${fill}%"></i>`}<span class="sym ${J.working(j) ? "" : "idle"}"><ha-icon .icon=${j.icon}></ha-icon></span><button class="tx" aria-expanded=${can ? open : nothing} @click=${grow}><b>${j.name}</b><small>${j.text}</small></button>
      ${j.ph === "done" ? html`<button class="rb on" style="--k:var(--te)" aria-label="${j.name}: ${t("Erledigt")}" @click=${() => this.done(j)}><ha-icon icon="mdi:check"></ha-icon></button>` : main && !open ? html`<button class="rb" aria-label="${j.name}: ${t(ACT[main.k][1])}" @click=${() => this.act(j, main)}><ha-icon .icon=${ACT[main.k][0]}></ha-icon></button>` : j.pct !== undefined && !open ? html`<span class="p"><b>${num(j.pct, 0)}</b> %</span>` : nothing}${open ? html`<button class="rb" aria-label=${t("Zuklappen")} @click=${grow}><ha-icon icon="mdi:chevron-up"></ha-icon></button>` : nothing}</div>${open ? this.more(j) : nothing}</div>`;
  }
  render() {
    if (!this.hass || !this.config) return nothing; if (this.list.length) return html`<div class="l">${this.list.map((j) => this.row(j))}</div>`;
    return this.edit || this.preview ? html`<div class="t"><div class="r"><span class="sym idle"><ha-icon icon="mdi:progress-clock"></ha-icon></span><span class="tx"><b>${t("Was gerade arbeitet")}</b><small>${t(jobSources(this.hass).length ? "Gerade läuft nichts, dann ist die Kachel unsichtbar" : "Keine passenden Geräte gefunden")}</small></span></div></div>` : nothing;
  }
  static styles = [colors, looks, css`:host{display:block;font-size:14px;--mdc-icon-size:20px;-webkit-user-select:none;user-select:none;container-type:inline-size}ha-icon{display:grid;place-items:center;width:var(--mdc-icon-size);height:var(--mdc-icon-size);flex:none;pointer-events:none}.l{display:grid;gap:8px;grid-template-columns:minmax(0,1fr)}
    .t{border-radius:var(--r);background:var(--card);box-shadow:inset 0 0 0 1px var(--edge);overflow:hidden}.r{position:relative;display:flex;align-items:center;gap:6px;height:var(--h);padding:0 6px}.r>*{position:relative}.f{position:absolute!important;inset:0 auto 0 0;background:color-mix(in srgb,var(--c) 42%,transparent);transition:width .6s}.pause .f{opacity:.55}.done .f{background:color-mix(in srgb,var(--c) 26%,transparent)}
    .sym{width:var(--s);height:var(--s);border-radius:min(19px,var(--r));display:grid;place-items:center;flex:none;color:var(--c);background:color-mix(in srgb,var(--c) var(--sym),var(--btn));--mdc-icon-size:22px}.sym.idle{color:var(--mut);background:var(--btn)}.tx{flex:1;min-width:0;padding-left:5px;line-height:1.28;align-self:stretch;display:grid;align-content:center}.tx b,.tx small{display:block;white-space:nowrap;overflow:hidden;mask:var(--fd);-webkit-mask:var(--fd)}.tx b{font-weight:600;font-size:13px}.tx small{font-size:12px;color:color-mix(in srgb,var(--ink) 90%,transparent)}
    .rb{width:var(--k36);height:var(--k36);border-radius:min(18px,var(--r));background:var(--btn);display:grid;place-items:center;flex:none}.rb.on{background:var(--k);color:#0a0b0d}.p{flex:none;padding:0 10px 0 4px;font-size:12px;color:var(--mut);font-variant-numeric:tabular-nums}.p b{font-size:17px;font-weight:640;color:var(--ink)}
    .mo{padding:4px 12px 12px;display:grid;gap:12px;animation:in .22s}@keyframes in{from{opacity:0;transform:translateY(-5px)}}.pr{display:flex;align-items:center;gap:20px}.ring{position:relative;width:112px;flex:none;display:grid;place-items:center}.ring svg{width:100%;display:block}.ring circle{fill:none;stroke:var(--trk);stroke-width:11}.ring .v{stroke:var(--c);stroke-linecap:round;transition:stroke-dasharray .6s}.ring b{position:absolute;font-size:23px;font-weight:680;font-variant-numeric:tabular-nums}
    .kv{flex:1;min-width:0;display:grid;gap:3px}.kv>div{display:flex;justify-content:space-between;align-items:baseline;gap:12px;min-height:24px}.kv small{color:var(--mut);font-size:13px;flex:none}.kv b{font-weight:640;font-size:14px;text-align:right;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
    .two{display:flex;gap:8px}.two button{flex:1;min-width:0;height:42px;border-radius:min(21px,var(--r));background:var(--btn);font-weight:620;font-size:13.5px;display:flex;align-items:center;justify-content:center;gap:8px}.q{display:grid;gap:10px;text-align:center}.two .yes{background:var(--re);color:#0a0b0d}:host([look~=mirror]) .two button{background:none;box-shadow:inset 0 0 0 1px var(--ring)}:host([look~=mirror]) .f{background:color-mix(in srgb,var(--c) 26%,transparent)}
    @container (max-width:330px){.ring{width:88px}.ring b{font-size:18px}.pr{gap:13px}}`];
}
