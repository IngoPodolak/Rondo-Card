// Bühne für das 3D-Auto. Lädt Zeichner und Modell erst, wenn sie sichtbar wird, und zeigt sonst das ruhende Bild.
import { LitElement, html, css, nothing } from "lit";
import type { Hass } from "./ha.ts";
import type { Car } from "./vehicle.ts";
import { settings } from "./settings.ts";
import { num, t } from "./i18n.ts";
import { colors } from "./style.ts";
import { PAINTS, pose, type Body, type Tag } from "./pose.ts";
const BASE = new URL("car/", import.meta.url).href, Q = new URL(import.meta.url).search;
/** Ruhendes Bild derselben Bauart und Farbe, für Kachel und Geräte ohne 3D. */
export const still = (b: Body, p: string) => `${BASE}${b}-${p}.webp${Q}`;
let lib: Promise<any> | undefined; const data = new Map<string, Promise<ArrayBuffer>>();
const scene = () => (lib ??= import(`${BASE}car3d.js${Q}`).catch((e) => { lib = undefined; throw e; }));
const model = (b: string) => { let m = data.get(b); if (!m) { m = fetch(/[/.]/.test(b) ? b : `${BASE}${b}.glb${Q}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }); data.set(b, m); m.catch(() => data.delete(b)); } return m; };
const calm = globalThis.matchMedia?.("(prefers-reduced-motion:reduce)");
export class RondoCarView extends LitElement {
  static properties = { hass: { attribute: false }, car: { attribute: false }, body: {}, paint: {}, pic: {}, model: {}, _on: { state: true }, _bad: { state: true } };
  declare hass: Hass; declare car: Car; declare body: Body; declare paint: string; declare pic?: string; declare model?: string; declare _on?: boolean; declare _bad?: boolean;
  private s?: any; private seen = false; private near = false; private keys = ""; private had: string[] = []; private locked?: boolean; private run = 0; private g?: [number, number, number]; private tm: any[] = []; private io?: IntersectionObserver; private ro?: ResizeObserver; private list: Tag[] = [];
  private anim = () => { this.mood(); this.keys = ""; this.requestUpdate(); };
  connectedCallback() {
    super.connectedCallback(); settings.addEventListener("change", this.anim); calm?.addEventListener("change", this.anim);
    this.io = new IntersectionObserver((e) => { this.near = e.at(-1)!.isIntersecting; if (this.near) void this.start(); this.mood(); }); this.io.observe(this); this.ro = new ResizeObserver(() => this.fit()); this.ro.observe(this);
    this.addEventListener("click", this.swallow, true);
  }
  disconnectedCallback() { super.disconnectedCallback(); settings.removeEventListener("change", this.anim); calm?.removeEventListener("change", this.anim); this.io?.disconnect(); this.ro?.disconnect(); this.removeEventListener("click", this.swallow, true); this.stop(); }
  private stop() { this.run++; this.tm.forEach(clearTimeout); this.tm = []; this.s?.dispose(); this.s = undefined; this.seen = false; this._on = false; this.keys = ""; this.had = []; this.locked = undefined; }
  /** Nach dem Drehen soll das Loslassen nichts öffnen. */
  private moved = false; private swallow = (e: Event) => { if (this.moved) { this.moved = false; e.stopPropagation(); e.preventDefault(); } };
  private get jump() { return settings.anim === "off" || !!calm?.matches; }
  /** Sparsam: Teile bewegen sich, aber nichts läuft dauernd. Außer Sicht steht alles still. */
  private mood() { if (!this.s) return; this.s.calm = settings.anim !== "full" || this.jump; this.s.rest(!this.near); }
  private fit() { const c = this.renderRoot?.querySelector("canvas"); if (c && this.s && c.clientWidth) this.s.size(c.clientWidth, c.clientHeight); }
  private async start() {
    if (this.seen || this._bad || !this.body) return; this.seen = true; const run = ++this.run, b = this.body, own = this.model;
    try {
      const [{ CarScene }, buf] = await Promise.all([scene(), model(own || b)]); await this.updateComplete; if (run !== this.run || !this.isConnected) return;
      const c = document.createElement("canvas"); c.addEventListener("webglcontextlost", () => { if (run === this.run) { this.stop(); this._bad = true; } }); this.renderRoot.querySelector(".cv")!.replaceChildren(c);
      const s = new CarScene(c, { paint: PAINTS[this.paint][1], dark: true, type: b }); this.s = s; await s.load(buf.slice(0), !!own); if (run !== this.run) return;
      s.onframe = () => this.place(); this.mood(); this.fit(); this.keys = ""; this.show(true); this._on = true;
    } catch (e) { if (run === this.run) { console.warn("Rondo 3D", e); this.stop(); this._bad = true; } }
  }
  willUpdate(ch: Map<string, any>) { if ((ch.has("body") && ch.get("body")) || (ch.has("model") && this.hasUpdated)) { this.stop(); this._bad = false; } this.list = this.car ? pose(this.car, this.body).tags : []; }
  updated(ch: Map<string, any>) { if ((ch.has("body") || ch.has("model")) && this.near) void this.start(); if (ch.has("paint")) this.s?.paint(PAINTS[this.paint][1]); this.show(); }
  private show(first = false) {
    const s = this.s; if (!s?.ready || !this.car) return; const x = pose(this.car, this.body), key = JSON.stringify([x.pose, x.tags]), L = this.car.lock?.locked;
    if (key !== this.keys) { this.keys = key; const names = x.tags.map((q) => q.spot), fresh = x.tags.find((q) => !this.had.includes(q.spot)); this.had = names; s.set(x.pose, (fresh ?? x.tags[0])?.view ?? x.rest, first || this.jump); }
    if (!first && L !== undefined && this.locked !== undefined && L !== this.locked && settings.anim === "full" && !this.jump) { s.set({ blink: 1, lights: 1 }); this.tm.push(setTimeout(() => this.s?.set({ blink: 0, lights: L ? 0 : 1 }), L ? 450 : 900), setTimeout(() => this.s?.set({ lights: 0 }), 3000)); }
    if (L !== undefined) this.locked = L;
  }
  /** Hinweise sitzen am Bauteil und weichen einander aus. */
  private place() {
    const W = this.clientWidth, H = this.clientHeight, used: number[][] = [];
    this.renderRoot.querySelectorAll<HTMLElement>(".tg").forEach((e) => { const p = this.s?.spot(e.dataset.s!); if (!p) return; const h = e.offsetWidth / 2 + 6, x = Math.min(W - h, Math.max(h, p.x * W)); let y = Math.max(40, p.y * H); for (let i = 0; i < 6; i++) { const u = used.find((q) => Math.abs(q[0] - x) < h + q[2] && Math.abs(q[1] - y) < 26); if (!u) break; y = u[1] >= 66 ? u[1] - 26 : u[1] + 26; } used.push([x, y, h]); e.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%) translateY(-12px)`; });
  }
  private down = (e: PointerEvent) => { if (!this.s) return; this.g = [e.clientX, e.clientY, 0]; this.moved = false; };
  private move = (e: PointerEvent) => { const g = this.g; if (!g || !this.s) return; const dx = e.clientX - g[0], dy = e.clientY - g[1]; g[2] += Math.abs(dx); if (g[2] > 6 && !this.moved) { this.moved = true; try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* schon losgelassen */ } } if (this.moved) this.s.turn(dx, e.pointerType === "mouse" ? dy : 0); g[0] = e.clientX; g[1] = e.clientY; };
  private up = () => { this.g = undefined; if (this.moved) this.tm.push(setTimeout(() => (this.moved = false), 60)); };
  private word(q: Tag) { if (q.good) return this.car.charging ? [t("Lädt"), this.car.kw ? `${num(this.car.kw, 1)} kW` : ""].filter(Boolean).join(", ") : t("Eingesteckt"); const a = q.part === "door" ? (q.pos ? t(q.pos) : t("Tür")) : t(({ window: "Fenster", trunk: "Kofferraum", hood: "Motorhaube", roof: "Verdeck" } as Record<string, string>)[q.part!]); return `${a[0].toUpperCase()}${a.slice(1)} ${t("offen")}`; }
  render() {
    if (!this.car || !this.body) return nothing; const p = (this._bad || this.model) && this.pic ? this.pic : still(this.body, this.paint);
    return html`<div class="s ${this._on ? "on" : ""}" @pointerdown=${this.down} @pointermove=${this.move} @pointerup=${this.up} @pointercancel=${this.up}><img alt="" src=${p} draggable="false"><div class="cv" aria-hidden="true"></div>${this._on ? this.list.map((q) => html`<span class="tg ${q.good ? "gn" : ""}" data-s=${q.spot}>${this.word(q)}</span>`) : nothing}</div>`;
  }
  static styles = [colors, css`:host{display:block;position:relative}.s{position:absolute;inset:0;touch-action:pan-y;cursor:grab;overflow:hidden}.s:active{cursor:grabbing}.cv,canvas,img{position:absolute;inset:0;width:100%;height:100%;display:block}img{object-fit:contain;transition:opacity .3s;pointer-events:none}.cv{opacity:0;transition:opacity .3s;mask:linear-gradient(90deg,#0000,#000 9%,#000 91%,#0000),linear-gradient(#000 80%,#0000);mask-composite:intersect;-webkit-mask:linear-gradient(90deg,#0000,#000 9%,#000 91%,#0000),linear-gradient(#000 80%,#0000);-webkit-mask-composite:source-in;mask-composite:intersect}.on .cv{opacity:1}.on img{opacity:0}
    .tg{position:absolute;left:0;top:0;background:var(--re);color:#170303;font-weight:660;font-size:12px;line-height:1.3;padding:4px 10px;border-radius:12px;white-space:nowrap;pointer-events:none;text-shadow:none}.tg.gn{background:var(--gr);color:#04140a}.tg::after{content:"";position:absolute;left:50%;top:100%;width:1.5px;height:12px;background:inherit}`];
}
