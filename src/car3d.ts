// Das Auto in 3D. Eigene Datei, die erst geladen wird, wenn ein Auto groß zu sehen ist.
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { REST, type Body, type Pose } from "./pose.ts";
export interface Look { paint: string; dark: boolean; type?: Body }
/** Maße der Bauart: Achsen, Räder, Leuchten, Ladeanschluss. */
interface Spec { wf: number; wr: number; wx: number; r: number; lamp: V3; tail: V3; port?: V3 }
type V3 = [number, number, number];
const SPEC: Record<Body, Spec> = { hatch: { wf: 1.3405, wr: -1.3405, wx: 0.75, r: 0.325, lamp: [0.66, 0.65, 2.0], tail: [0.68, 0.85, -2.06], port: [0.872, 0.74, 1.0] }, cabrio: { wf: 1.345, wr: -1.345, wx: 0.745, r: 0.325, lamp: [0.65, 0.65, 2.0], tail: [0.67, 0.85, -2.14] } };
type View = [number, number, number];
/** Blickwinkel: Drehung, Höhe, Abstand. Das Auto dreht sich dorthin, wo etwas passiert. */
export const VIEWS: Record<string, View> = { front: [0.62, 0.2, 1], charge: [1.02, 0.2, 1.02], trunk: [2.62, 0.3, 1], hood: [0.42, 0.34, 1], left: [1.08, 0.26, 1.04], right: [-1.08, 0.26, 1.04], rearL: [2.05, 0.26, 1.04], rearR: [-2.05, 0.26, 1.04], roof: [1.0, 0.3, 1.04], drive: [0.86, 0.13, 1], top: [0.7, 0.62, 1.12] };
export class CarScene {
  private r: T.WebGLRenderer; private s = new T.Scene(); private cam = new T.PerspectiveCamera(22, 1, 0.1, 60); private car = new T.Group(); private n: Record<string, T.Object3D> = {}; private m: Record<string, T.MeshPhysicalMaterial> = {};
  private now: Pose = { ...REST }; private to: Pose = { ...REST }; private v: View = [...VIEWS.front]; private vt: View = [...VIEWS.front]; private raf = 0; private last = 0; private t = 0; private floor!: T.Mesh; private glow!: T.Mesh; private cable!: T.Mesh; private flow!: T.ShaderMaterial; private speed!: T.ShaderMaterial; private beams: [T.Sprite, number][] = []; private spots: Record<string, [string | null, T.Vector3]> = {}; onframe?: () => void; private get spec() { return SPEC[this.look.type ?? "hatch"]; } private inside = new T.PointLight("#9fd4ff", 0, 3); ready = false; still = false; calm = false;
  constructor(readonly canvas: HTMLCanvasElement, private look: Look) {
    this.r = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power", preserveDrawingBuffer: false }); this.r.toneMapping = T.ACESFilmicToneMapping; this.r.toneMappingExposure = 0.98; this.studio(); this.s.add(this.car); this.ground();
  }
  /** Studio aus großen Lichtflächen, ihre Spiegelung macht den Lack. */
  private studio() {
    const e = new T.Scene(), box = (w: number, h: number, x: number, y: number, z: number, i: number, c = "#ffffff") => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0.4, 0); e.add(m); };
    e.background = new T.Color("#0c0e11"); box(2.2, 8, 0, 7, 0, 7.5); box(8, 0.5, -7, 3.2, 0, 1.3); box(8, 0.5, 7, 3.2, 0, 1.3); box(7, 0.5, 0, 3, 9, 1.6); box(7, 0.5, 0, 3, -9, 1.6); box(3, 1.4, 6, 1.4, 7, 2.4, "#cfe3ff"); box(3, 1.4, -6, 1.4, -7, 2.4, "#ffe6cf"); box(30, 30, 0, -3.5, 0, 0.05);
    // heller Horizont, damit dunkler Lack an den Seiten Form zeigt
    const c = document.createElement("canvas"); c.width = 4; c.height = 128; const x = c.getContext("2d")!, q = x.createLinearGradient(0, 0, 0, 128); q.addColorStop(0, "#000"); q.addColorStop(0.3, "#08090a"); q.addColorStop(0.46, "#98a2b0"); q.addColorStop(0.56, "#7f8894"); q.addColorStop(0.72, "#15171a"); q.addColorStop(1, "#000"); x.fillStyle = q; x.fillRect(0, 0, 4, 128); const ring = new T.Mesh(new T.CylinderGeometry(10, 10, 7, 48, 1, true), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), side: T.BackSide })); ring.position.y = 1.1; (ring.material as any).color.multiplyScalar(1.15); e.add(ring);
    const p = new T.PMREMGenerator(this.r); this.s.environmentIntensity = 1.12; this.s.environment = p.fromScene(e, 0.02).texture; p.dispose();
    const k = new T.DirectionalLight("#ffffff", 1.1); k.position.set(3, 6, 4); this.s.add(k);
  }
  private ground() {
    const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d")!; x.shadowColor = "#000"; x.shadowBlur = 34; x.shadowOffsetX = 400; x.fillStyle = "#000"; x.beginPath(); x.roundRect(66 - 400, 38, 124, 180, 46); x.fill(); const t = new T.CanvasTexture(c);
    this.floor = new T.Mesh(new T.PlaneGeometry(4.0, 6.5), new T.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.85, depthWrite: false })); this.floor.rotation.x = -Math.PI / 2; this.floor.position.y = 0.002; this.s.add(this.floor);
    const g = document.createElement("canvas"); g.width = g.height = 256; const y = g.getContext("2d")!, q = y.createRadialGradient(128, 128, 10, 128, 128, 128); q.addColorStop(0, "rgba(255,255,255,.9)"); q.addColorStop(0.45, "rgba(255,255,255,.32)"); q.addColorStop(1, "rgba(255,255,255,0)"); y.fillStyle = q; y.fillRect(0, 0, 256, 256);
    this.glow = new T.Mesh(new T.PlaneGeometry(6.4, 8.4), new T.MeshBasicMaterial({ map: new T.CanvasTexture(g), color: "#3ddc7f", transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending })); this.glow.rotation.x = -Math.PI / 2; this.glow.position.y = 0.001; this.s.add(this.glow);
    const pool = new T.Mesh(new T.PlaneGeometry(9, 9), new T.MeshBasicMaterial({ map: (this.glow.material as any).map, color: "#8fa3bd", transparent: true, opacity: 0.13, depthWrite: false, blending: T.AdditiveBlending })); pool.rotation.x = -Math.PI / 2; this.s.add(pool);
    this.speed = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, a: { value: 0 } }, vertexShader: "varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "varying vec2 u;uniform float t,a;float h(float x){return fract(sin(x*91.7)*437.5);}void main(){float l=floor(u.x*26.),s=.5+h(l)*.9,p=fract(u.y*1.3+t*s+h(l+7.)),k=smoothstep(.62,.98,p)*(1.-smoothstep(.98,1.,p)),w=1.-smoothstep(.02,.11,abs(fract(u.x*26.)-.5));float e=smoothstep(0.,.3,u.y)*smoothstep(1.,.7,u.y)*smoothstep(0.,.18,u.x)*smoothstep(1.,.82,u.x);gl_FragColor=vec4(vec3(.8,.9,1.),k*w*e*a*.5*step(.45,h(l+3.)));}" });
    const f = new T.Mesh(new T.PlaneGeometry(5.6, 9), this.speed); f.rotation.x = -Math.PI / 2; f.position.y = 0.004; this.s.add(f);
  }
  private mats() {
    const P = (o: T.MeshPhysicalMaterialParameters) => new T.MeshPhysicalMaterial(o), m = this.m;
    m.paint = P({ color: this.look.paint, metalness: 0.62, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, side: T.DoubleSide }); m.trim = P({ color: "#0c0d10", metalness: 0.4, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, side: T.DoubleSide }); m.black = P({ color: "#101114", metalness: 0.1, roughness: 0.72, side: T.DoubleSide });
    m.glass = P({ color: "#0a0f14", metalness: 0, roughness: 0.03, transparent: true, opacity: 0.5, clearcoat: 1, envMapIntensity: 1.4, side: T.DoubleSide, depthWrite: false }); m.mirror = P({ color: "#dfe6ee", metalness: 1, roughness: 0.04 });
    m.head = P({ color: "#dfe8f2", roughness: 0.2, emissive: "#e8f4ff", emissiveIntensity: 0.12 }); m.tail = P({ color: "#5a0a0c", roughness: 0.25, emissive: "#ff2418", emissiveIntensity: 0.15, clearcoat: 1 }); m.signal = P({ color: "#3a1c08", roughness: 0.3, emissive: "#ff8a1f", emissiveIntensity: 0 });
    m.in1 = P({ color: "#1b1d21", roughness: 0.85, side: T.DoubleSide }); m.in2 = P({ color: "#24272c", roughness: 0.8, side: T.DoubleSide }); m.seat = P({ color: "#34373d", roughness: 0.55, side: T.DoubleSide }); m.lens = P({ color: "#cfd8e2", roughness: 0.03, transparent: true, opacity: 0.22, clearcoat: 1, side: T.DoubleSide, depthWrite: false }); m.smoke = P({ color: "#3a0508", roughness: 0.05, transparent: true, opacity: 0.55, clearcoat: 1, side: T.DoubleSide, depthWrite: false }); m.tail2 = P({ color: "#3d0507", roughness: 0.25, emissive: "#ff1a10", emissiveIntensity: 0.05 }); m.fabric = P({ color: "#0e0f11", roughness: 0.96, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new T.Color("#5b606a"), side: T.DoubleSide }); m.dash = P({ color: "#0b0f14", roughness: 0.2, emissive: "#58a6ff", emissiveIntensity: 0.06 });
    m.rim = P({ color: "#b9bec6", metalness: 1, roughness: 0.24 }); m.rim2 = P({ color: "#7a8089", metalness: 1, roughness: 0.3 }); m.tire = P({ color: "#0d0e10", roughness: 0.9 }); m.disc = P({ color: "#8f949c", metalness: 1, roughness: 0.4 }); m.brake = P({ color: this.look.type === "cabrio" ? "#2a2d32" : "#c43b2e", roughness: 0.45 });
  }
  /** Eigenes Modell: Farben bleiben, Größe und Lage passt Rondo an. Teile mit bekannten Namen bewegen sich, der Rest steht. */
  private own(g: T.Group) {
    const b = new T.Box3().setFromObject(g), s = b.getSize(new T.Vector3()); if (s.x > s.z * 1.2) { g.rotation.y = -Math.PI / 2; g.updateMatrixWorld(true); b.setFromObject(g); b.getSize(s); }
    g.scale.multiplyScalar(4.4 / (s.z || 1)); g.updateMatrixWorld(true); b.setFromObject(g); const c = b.getCenter(new T.Vector3()); g.position.x -= c.x; g.position.z -= c.z; g.position.y -= b.min.y; b.getSize(s); const V = (x: number, y: number, z: number) => new T.Vector3(x * s.x, y * s.y, z * s.z);
    for (const k of ["wheelFL", "wheelFR", "wheelRL", "wheelRR"]) { const o = g.getObjectByName(k); if (o) { this.n["w" + k.slice(5)] = o; o.userData.s = 1; } }
    this.spots = { doorL: [null, V(0.5, 0.6, 0.08)], doorR: [null, V(-0.5, 0.6, 0.08)], rearL: [null, V(0.5, 0.6, -0.14)], rearR: [null, V(-0.5, 0.6, -0.14)], winL: [null, V(0.42, 0.85, 0)], winR: [null, V(-0.42, 0.85, 0)], hood: [null, V(0, 0.7, 0.36)], trunk: [null, V(0, 0.8, -0.44)], charge: [null, V(0.5, 0.65, -0.3)], roof: [null, V(0, 1, -0.05)] };
  }
  async load(data: ArrayBuffer, own = false) {
    this.mats(); const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder as any).parseAsync(data, "");
    if (!own) g.scene.traverse((o: any) => { if (o.isMesh) { const k = String(o.material?.name).replace(/^m_/, ""); o.material = this.m[k] ?? this.m.black; if (k === "glass" || k === "lens" || k === "smoke") o.renderOrder = 2; } }); this.car.add(g.scene);
    for (const k of ["doorFL", "doorFR", "doorRL", "doorRR", "winFL", "winFR", "winRL", "winRR", "hood", "hatch", "cover", "top1", "top2", "wheel"]) { const o = g.scene.getObjectByName(k); if (o) { this.n[k] = o; o.userData.p = o.position.clone(); } }
    // Scheiben gehören zu ihrer Tür, das vordere Verdeckteil zum hinteren
    const into = (a: string, b: string) => { if (this.n[a] && this.n[b]) { this.n[b].attach(this.n[a]); this.n[a].userData.p = this.n[a].position.clone(); } }; for (const k of ["FL", "FR", "RL", "RR"]) into("win" + k, "door" + k); into("top1", "top2");
    if (own) { this.own(g.scene); this.ready = true; this.kick(); return; }
    const q = this.spec, w = this.n.wheel; for (const [k, x, z] of [["wFL", q.wx, q.wf], ["wFR", -q.wx, q.wf], ["wRL", q.wx, q.wr], ["wRR", -q.wx, q.wr]] as [string, number, number][]) { const h = new T.Group(), i = w.clone(); i.position.set(0, 0, 0); h.add(i); h.position.set(x, q.r, z); if (x < 0) h.rotation.y = Math.PI; h.userData.s = x < 0 ? -1 : 1; this.car.add(h); this.n[k] = i; i.userData.s = h.userData.s; } w.removeFromParent();
    this.car.position.y = 0.005; this.inside.position.set(0, 0.8, 0); this.car.add(this.inside); this.wire(); this.lamps(); this.ready = true; this.kick();
  }
  /** Lichtschein um Scheinwerfer und Rückleuchten, dazu die Punkte für Hinweise am Auto. */
  private lamps() {
    const map = (this.glow.material as any).map, add = (x: number, y: number, z: number, w: number, h: number, c: string, k: number) => { const s = new T.Sprite(new T.SpriteMaterial({ map, color: c, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending })); s.position.set(x, y, z); s.scale.set(w, h, 1); this.car.add(s); this.beams.push([s, k]); };
    const { lamp: l, tail: r, port: c } = this.spec; for (const x of [-1, 1]) { add(x * l[0], l[1], l[2] + 0.06, 0.9, 0.42, "#dcecff", 0); add(x * r[0], r[1], r[2] - 0.06, 0.8, 0.36, "#ff2a1c", 1); }
    const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z); this.spots = { doorL: ["doorFL", V(0.1, 0.32, -0.9)], doorR: ["doorFR", V(-0.1, 0.32, -0.9)], rearL: ["doorRL", V(0.05, 0.32, -0.75)], rearR: ["doorRR", V(-0.05, 0.32, -0.75)], hood: ["hood", V(0, 0.02, 1)], trunk: ["hatch", V(0, 0, -0.6)], winL: [null, V(0.74, 1.1, 0.1)], winR: [null, V(-0.74, 1.1, 0.1)], charge: [null, c ? V(c[0], c[1] + 0.12, c[2]) : V(0, 1, 0)], roof: [null, V(0, 1.38, -0.4)] };
  }
  /** Stelle eines Teils auf der Zeichenfläche, von 0 bis 1. */
  spot(k: string): { x: number; y: number } | undefined { const q = this.spots[k]; if (!q || !this.ready) return undefined; const v = q[1].clone(); (q[0] ? this.n[q[0]] : this.car).localToWorld(v); v.project(this.cam); return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 }; }
  /** Ladekabel am Ladeanschluss mit fließendem Licht. */
  private wire() {
    const o = this.spec.port; if (!o) return; const [x, y, z] = o;
    const p = new T.CatmullRomCurve3([[x + 0.02, y, z], [x + 0.24, y + 0.02, z], [x + 0.52, y - 0.24, z - 0.06], [x + 0.72, 0.1, z - 0.2], [x + 1.15, 0.03, z - 0.45], [x + 2.2, 0.03, z - 0.8]].map((q) => new T.Vector3(...(q as View))));
    this.flow = new T.ShaderMaterial({ transparent: true, uniforms: { t: { value: 0 }, a: { value: 0 }, c: { value: 0 } }, vertexShader: "varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "varying vec2 u;uniform float t,a,c;void main(){if(u.x>a)discard;float k=pow(.5+.5*sin((u.x*5.+t*1.6)*6.283),6.);vec3 b=mix(vec3(.13,.14,.16),vec3(.05,.42,.2),c);gl_FragColor=vec4(b+vec3(.3,1.,.55)*k*c*1.5,smoothstep(1.,.72,u.x));}" });
    this.cable = new T.Mesh(new T.TubeGeometry(p, 60, 0.021, 10), this.flow); this.car.add(this.cable); const k = new T.Mesh(new T.CapsuleGeometry(0.052, 0.13, 6, 14), this.m.black); k.name = "k"; k.rotation.z = Math.PI / 2; k.position.set(x + 0.07, y, z); this.car.add(k); this.n.knob = k;
    const ring = new T.Mesh(new T.TorusGeometry(0.075, 0.011, 10, 36), new T.MeshBasicMaterial({ color: "#3ddc7f", transparent: true, opacity: 0 })); ring.rotation.y = Math.PI / 2; ring.position.set(x + 0.012, y, z); this.car.add(ring); this.n.ring = ring;
  }
  set(p: Partial<Pose>, view?: string, jump = false) { Object.assign(this.to, p); if (view && VIEWS[view]) { const w = VIEWS[view]; const d = w[0] - this.vt[0], k = Math.round(d / 6.2832) * 6.2832; this.vt = [w[0] - k, w[1], w[2]]; } if (jump) { this.now = { ...this.to }; this.v = [...this.vt]; } this.kick(); }
  paint(c: string) { this.look.paint = c; this.m.paint?.color.set(c); this.kick(); }
  turn(dx: number, dy: number) { this.vt = [this.vt[0] - dx * 0.008, Math.min(0.9, Math.max(0.06, this.vt[1] + dy * 0.004)), this.vt[2]]; this.kick(); }
  size(w: number, h: number, dpr = Math.min(2, devicePixelRatio)) { this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.kick(); }
  /** Gezeichnet wird nur, solange sich etwas bewegt. */
  private kick() { if (!this.raf && this.ready && !this.still) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); } }
  private frame = (ms: number) => { this.raf = 0; const d = Math.min(0.05, Math.max(0, (ms - this.last) / 1000)); this.last = ms; if (this.step(d) && !this.still) this.raf = requestAnimationFrame(this.frame); };
  step(d: number): boolean {
    let go = false; const f = 1 - Math.exp(-d * 4.2); for (const k of Object.keys(this.to) as (keyof Pose)[]) { const e = this.to[k] - this.now[k]; if (Math.abs(e) > 0.002) { this.now[k] += e * f; go = true; } else this.now[k] = this.to[k]; }
    for (let i = 0; i < 3; i++) { const e = this.vt[i] - this.v[i]; if (Math.abs(e) > 0.0008) { this.v[i] += e * (1 - Math.exp(-d * 3)); go = true; } } this.t += d; const n = this.now; if (!this.calm && (n.charge > 0.01 || n.drive > 0.01 || n.climate > 0.01 || n.blink > 0.01)) go = true; this.apply(d); this.draw(); return go && !this.still;
  }
  private apply(d: number) {
    const p = this.now, n = this.n, m = this.m, ease = (x: number) => x * x * (3 - 2 * x), pos = (k: string) => n[k].userData.p as T.Vector3;
    const seg = (x: number, a: number, b: number) => ease(Math.min(1, Math.max(0, (x - a) / (b - a))));
    for (const [k, d, e, u, w] of [["doorL", "doorFL", -1, "winL", "winFL"], ["doorR", "doorFR", 1, "winR", "winFR"], ["doorRL", "doorRL", -1, "winRL", "winRL"], ["doorRR", "doorRR", 1, "winRR", "winRR"]] as [keyof Pose, string, number, keyof Pose, string][]) {
      if (n[d]) n[d].rotation.y = e * ease(p[k]) * 1.05; if (n[w]) { const v = Math.max(p[u], n[d] ? 0 : p.roof); n[w].position.copy(pos(w)); n[w].position.y -= ease(v) * 0.38; n[w].visible = v < 0.97; }
    }
    if (n.hood) n.hood.rotation.x = -ease(p.hood) * 0.85; if (n.hatch) n.hatch.rotation.x = ease(p.trunk) * (n.cover ? 0.95 : 1.25);
    // Verdeck: Deckel auf, Stoff faltet sich nach hinten, Deckel zu
    if (n.top2 && n.top1 && n.cover) { const r = p.roof, a = seg(r, 0.14, 0.8); n.cover.rotation.x = -(seg(r, 0, 0.2) - seg(r, 0.8, 1)) * 0.95; n.top1.rotation.x = -seg(r, 0.1, 0.55) * 2.95; n.top2.rotation.x = -a * 1.25; n.top2.position.copy(pos("top2")); n.top2.position.y -= seg(r, 0.3, 0.8) * 0.36; n.top2.position.z -= a * 0.1; n.top2.scale.set(1 - 0.12 * a, 1 - 0.45 * a, 1 - 0.45 * a); n.top2.visible = r < 0.84; }
    for (const k of ["wFL", "wFR", "wRL", "wRR"]) if (n[k]) n[k].rotation.x += p.drive * d * 9 * n[k].userData.s; this.car.position.y = 0.005 + p.drive * Math.sin(this.t * 13) * 0.0016; this.speed.uniforms.t.value = this.t * 1.5; this.speed.uniforms.a.value = p.drive;
    const bl = p.blink * (Math.sin(this.t * 9) > 0 ? 1 : 0), on = Math.max(p.lights, p.drive); m.head.emissiveIntensity = 0.12 + on * 5 + bl * 3; m.tail.emissiveIntensity = 0.15 + on * 3 + bl * 2; m.tail2.emissiveIntensity = 0.05 + on * 0.8; m.signal.emissiveIntensity = bl * 4;
    const [a] = this.v; for (const [q, k] of this.beams) (q.material as any).opacity = Math.max(0, k ? -Math.cos(a) : Math.cos(a)) * (k ? 0.5 : 0.62) * Math.min(1, on + bl * 0.8);
    const pulse = 0.72 + 0.28 * Math.sin(this.t * 2.2), pl = ease(p.plug); if (n.knob) { this.flow.uniforms.t.value = this.t; this.flow.uniforms.a.value = pl * 1.01; this.flow.uniforms.c.value = p.charge; this.cable.visible = pl > 0.01; n.knob.visible = pl > 0.3; (n.ring as any).material.opacity = pl * (0.35 + 0.65 * p.charge * pulse); } (this.glow.material as any).opacity = p.charge * 0.26 * pulse;
    this.inside.intensity = p.climate * 5 + Math.max(p.doorL, p.doorR, p.doorRL, p.doorRR, p.trunk) * 0.9; this.inside.color.set(p.climate > 0.1 ? (p.heat > 0.5 ? "#ff9a5a" : "#6fbcff") : "#fff1dc");
  }
  draw() {
    const [a, h, z] = this.v, w = this.cam.aspect, R = 8.0 * z * Math.max(1, 1.62 / w), y = 0.62; this.cam.position.set(Math.sin(a) * Math.cos(h) * R, y + Math.sin(h) * R, Math.cos(a) * Math.cos(h) * R); this.cam.lookAt(0, y, 0); this.r.render(this.s, this.cam); this.onframe?.();
  }
  /** Außer Sicht wird nichts gezeichnet. */
  rest(v: boolean) { this.still = v; if (!v) this.kick(); }
  dispose() { cancelAnimationFrame(this.raf); this.raf = 0; this.still = true; this.ready = false; this.r.dispose(); this.r.forceContextLoss(); }
}

