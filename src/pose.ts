// Übersetzt den Zustand eines Autos in die Stellung des 3D-Modells. Ohne Browser prüfbar.
import type { Car } from "./vehicle.ts";
/** Alles, was das Auto zeigen kann. Zahlen gehen von 0 bis 1. */
export interface Pose { doorL: number; doorR: number; doorRL: number; doorRR: number; winL: number; winR: number; winRL: number; winRR: number; hood: number; trunk: number; roof: number; lights: number; charge: number; plug: number; drive: number; climate: number; heat: number; blink: number }
export const REST: Pose = { doorL: 0, doorR: 0, doorRL: 0, doorRR: 0, winL: 0, winR: 0, winRL: 0, winRR: 0, hood: 0, trunk: 0, roof: 0, lights: 0, charge: 0, plug: 0, drive: 0, climate: 0, heat: 0, blink: 0 };
export type Body = "hatch" | "cabrio";
export const PAINTS: Record<string, [string, string]> = { black: ["Schwarz", "#050506"], anthracite: ["Anthrazit", "#474b52"], gray: ["Grau", "#7d838c"], silver: ["Silber", "#c3c8d0"], white: ["Weiß", "#eceef1"], blue: ["Blau", "#1c4f9c"], red: ["Rot", "#a3161f"], green: ["Grün", "#0f6b52"], orange: ["Orange", "#c96a1e"] };
export const paintOf = (c?: string): string => (c && PAINTS[c] ? c : "silver");
/** Ein Verdeck gibt es nur beim Cabrio, sonst gilt die Kompaktform. */
export const bodyOf = (v: Car, c?: string): Body => (c === "hatch" || c === "cabrio" ? c : v.opens.some((x) => x.part === "roof") ? "cabrio" : "hatch");
export interface Tag { spot: string; view: string; part?: string; pos?: string; good?: boolean }
const SIDE: Record<string, string> = { "vorn links": "L", "vorn rechts": "R", "hinten links": "RL", "hinten rechts": "RR" }, VIEW: Record<string, string> = { L: "left", R: "right", RL: "rearL", RR: "rearR" };
export function pose(v: Car, body: Body): { pose: Pose; tags: Tag[]; rest: string } {
  const p: Pose = { ...REST }, tags: Tag[] = [], two = body === "cabrio"; let glass = false;
  for (const o of v.opens) {
    if (!o.open) continue; const s = SIDE[o.pos ?? ""];
    if (o.part === "door") { const k = two && s?.length === 2 ? s[1] : s ?? "L"; p[`door${k}` as keyof Pose] = 1; tags.push({ spot: k.length === 2 ? `rear${k[1]}` : `door${k}`, view: VIEW[k], part: "door", pos: o.pos }); }
    else if (o.part === "window") { for (const k of s ? [s] : ["L", "R", "RL", "RR"]) p[`win${k}` as keyof Pose] = 1; if (!glass) tags.push({ spot: s?.endsWith("R") ? "winR" : "winL", view: s?.endsWith("R") ? "right" : "left", part: "window" }); glass = true; }
    else if (o.part === "roof") { if (two) { p.roof = 1; tags.push({ spot: "roof", view: "roof", part: "roof" }); } }
    else { p[o.part] = 1; tags.push({ spot: o.part, view: o.part, part: o.part }); }
  }
  if (v.plugged || v.charging) { p.plug = 1; p.charge = v.charging ? 1 : 0; if (!two) tags.push({ spot: "charge", view: "charge", good: true }); }
  if (v.moving) p.drive = 1; if (v.climateOn) p.climate = 1;
  return { pose: p, tags, rest: v.moving ? "drive" : "front" };
}
