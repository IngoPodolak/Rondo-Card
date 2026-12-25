// Wetterdaten in Worte und Messwerte übersetzen.
import { attr, type Hass } from "./ha.ts";
import { num, t } from "./i18n.ts";
export interface Hour { datetime: string; condition?: string; temperature?: number; templow?: number; precipitation?: number; precipitation_probability?: number; wind_speed?: number; wind_bearing?: number | string; humidity?: number; uv_index?: number }
// ---------- Rechnen ----------
export const wet = (x: Hour) => (x.precipitation ?? 0) >= 0.1 || (x.precipitation === undefined && (x.precipitation_probability ?? 0) >= 50);
export const hour = (d: string | Date) => new Date(d).getHours();
/** „Regen ab 15 Uhr“, „Regen bis 21 Uhr“ oder „24 Stunden trocken“. */
export function rainText(l: Hour[], now = Date.now()): string {
  const n = l.filter((x) => +new Date(x.datetime) > now - 36e5).slice(0, 24); if (!n.length) return "";
  const at = (x: Hour) => t("{0} Uhr").replace("{0}", String(hour(x.datetime))), snow = (x: Hour) => (/snow/.test(x.condition ?? "") ? t("Schnee") : t("Regen"));
  if (wet(n[0])) { const e = n.find((x) => !wet(x)); return e ? `${snow(n[0])} ${t("bis")} ${at(e)}` : `${snow(n[0])}, ${t("24 Stunden lang")}`; }
  const s = n.find(wet); return s ? `${snow(s)} ${t("ab")} ${at(s)}` : t("24 Stunden trocken");
}
const DIR = ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest"];
export const windDir = (b: any) => (typeof b === "number" ? t(DIR[Math.round(b / 45) % 8]) : typeof b === "string" ? b : "");
const DS = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];
export const windShort = (b: any) => (typeof b === "number" ? t(DS[Math.round(b / 45) % 8]) : typeof b === "string" ? b : "");
/** Messwerte der Quelle. Was sie nicht liefert, fehlt. */
export function facts(h: Hass, id: string): [string, string, string][] {
  const a = attr(h, id), has = (v: any) => v !== undefined && v !== null, u = a.temperature_unit ?? "°C", out: [string, string, string][] = [];
  if (has(a.apparent_temperature)) out.push(["Gefühlt", "mdi:thermometer-lines", `${num(a.apparent_temperature)} ${u}`]);
  if (has(a.humidity)) out.push(["Feuchte", "mdi:water-percent", `${Math.round(a.humidity)} %`]);
  if (has(a.cloud_coverage)) out.push(["Wolken", "mdi:weather-cloudy", `${Math.round(a.cloud_coverage)} %`]);
  if (has(a.wind_speed)) out.push(["Wind", "mdi:weather-windy", `${num(a.wind_speed, 0)} ${a.wind_speed_unit ?? ""}`]);
  if (has(a.wind_gust_speed)) out.push(["Böen", "mdi:weather-windy-variant", `${num(a.wind_gust_speed, 0)} ${a.wind_speed_unit ?? ""}`]);
  if (has(a.pressure)) out.push(["Druck", "mdi:gauge", `${num(a.pressure, 0)} ${a.pressure_unit ?? ""}`]);
  if (has(a.dew_point)) out.push(["Taupunkt", "mdi:thermometer-water", `${num(a.dew_point)} ${u}`]);
  if (has(a.uv_index)) out.push(["UV-Index", "mdi:weather-sunny-alert", num(a.uv_index, 0)]);
  if (has(a.visibility)) out.push(["Sicht", "mdi:eye-outline", `${num(a.visibility, 0)} ${a.visibility_unit ?? ""}`]);
  if (has(a.ozone)) out.push(["Ozon", "mdi:molecule", num(a.ozone, 0)]);
  return out;
}
