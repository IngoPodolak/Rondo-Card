import { RondoCard } from "./card.ts";
import { RondoCardEditor, RondoCards, RondoEditor } from "./editor.ts";
import { RondoSettings, RondoSettingsCard } from "./settings-ui.ts";
import { RondoWindow } from "./window.ts";
import { RondoExtra } from "./extra.ts";
import { RondoPlan } from "./plan-view.ts";
import { RondoCar } from "./car.ts";
import { RondoRest, RondoRestHost } from "./rest.ts";
import { RondoCarView } from "./car-view.ts";
import { RondoValue } from "./value.ts";
import { RondoMedia } from "./media.ts";
import { RondoTherm, RondoThermSetup } from "./therm.ts";
import { RondoTrend } from "./trend.ts";
import { RondoTrends } from "./trends.ts";
import { RondoPower } from "./power.ts";
import { RondoHouse } from "./house.ts";
import { RondoTrade } from "./trade.ts";
import { RondoWeather } from "./weather.ts";
import { RondoChart } from "./chart.ts";
import { RondoCalendar } from "./calendar.ts";
import { t, setLang } from "./i18n.ts";
import pkg from "../package.json";
const def = (n: string, c: CustomElementConstructor) => { if (!customElements.get(n)) customElements.define(n, c); };
def("rondo-card", RondoCard); def("rondo-chart", RondoChart); def("rondo-window", RondoWindow); def("rondo-extra", RondoExtra); def("rondo-plan", RondoPlan); def("rondo-therm", RondoTherm); def("rondo-therm-setup", RondoThermSetup); def("rondo-trade", RondoTrade); def("rondo-house", RondoHouse); def("rondo-power", RondoPower); def("rondo-trend", RondoTrend); def("rondo-trends", RondoTrends); def("rondo-media", RondoMedia); def("rondo-value", RondoValue); def("rondo-car", RondoCar); def("rondo-car-view", RondoCarView); def("rondo-rest", RondoRest); def("rondo-rest-card", RondoRestHost); def("rondo-weather", RondoWeather); def("rondo-calendar", RondoCalendar); def("rondo-editor", RondoEditor as any); def("rondo-card-editor", RondoCardEditor); def("rondo-cards", RondoCards); def("rondo-settings", RondoSettings); def("rondo-settings-card", RondoSettingsCard);
setLang({ language: document.documentElement.lang || navigator.language });
((window as any).customCards ??= []).push(
  { type: "rondo-card", name: "Rondo", description: t("Raum oder Gerät wählen"), preview: false, documentationURL: "https://github.com/IngoPodolak/Rondo-Card" },
  { type: "rondo-settings-card", name: t("Rondo-Einstellungen"), description: t("Zentrale Einstellungen"), preview: false });
console.info(`%c RONDO %c ${pkg.version} `, "background:#5ba4fc;color:#0c0d0f;font-weight:700;border-radius:6px 0 0 6px", "background:#1d1e22;color:#f2f3f5;border-radius:0 6px 6px 0");
