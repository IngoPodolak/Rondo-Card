import { css } from "lit";
export const NAMES: Record<string, string> = { orange: "or", blue: "bl", teal: "te", sky: "cy", green: "gr", yellow: "ye", red: "re", violet: "pu" };
export const named = (c?: string) => (c && c !== "auto" ? (NAMES[c] ? `var(--${NAMES[c]})` : c) : undefined);
export const COLOR_OPTS = [["auto", "Automatisch"], ["orange", "Orange"], ["yellow", "Gelb"], ["green", "Grün"], ["teal", "Türkis"], ["sky", "Himmelblau"], ["blue", "Blau"], ["violet", "Violett"], ["red", "Rot"]];
/** Farbwelt: Standard dunkel und hell, OLED, dunkles und helles Glas. */
export const colors = css`
  :host{--or:#ff8c3c;--bl:#5ba4fc;--te:#35d0c0;--cy:#5ac8fa;--gr:#62d18c;--ye:#ffc447;--re:#f0665b;--pu:#b79cff;
    --card:#1d1e22;--edge:transparent;--btn:#303137;--trk:#2a2b30;--line:#34363c;--ink:#f2f3f5;--mut:#a2a5ad;--f0:22%;--f1:36%;--sym:22%;--r:28px;--fd:linear-gradient(90deg,#000 calc(100% - 24px),transparent);--fd2:linear-gradient(90deg,#000 calc(100% - 13px),transparent);--h:50px;--s:38px;--k36:36px;
    color:var(--ink);font-family:var(--ha-font-family-body,Inter,system-ui,sans-serif)}
  *{box-sizing:border-box}
  button{font:inherit;color:inherit;border:0;background:none;cursor:pointer;padding:0;text-align:inherit;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
  :focus-visible{outline:2.5px solid var(--bl);outline-offset:2px}
  .tx:focus-visible,.hit:focus-visible,.sym:focus-visible{outline-offset:-3px;border-radius:min(25px,var(--r))}
  @media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`;
export const looks = css`
  :host([look~=oled]){--card:transparent;--edge:transparent;--btn:#1c1d21;--trk:#1a1b1f;--mut:#9a9da6;--ink:#f6f7f9;--or:#ff7a1f;--bl:#3f97ff;--te:#1fe0c8;--cy:#3fc8ff;--gr:#3ddc7f;--re:#ff5a5a;--pu:#a782ff;--ye:#ffc01f;--f0:55%;--f1:55%}
  :host([look~=light]){color-scheme:light;--card:#fff;--edge:#e2e5ea;--btn:#e9ecf0;--trk:#e6e9ee;--line:#cfd4db;--ink:#12151b;--mut:#4c525e;--or:#f47a1c;--bl:#4a9bff;--te:#14b8a6;--cy:#2bb3ea;--gr:#3cc274;--re:#f0665b;--ye:#ffb400;--f0:30%;--f1:55%}
  :host([look~=glass]){--card:rgba(16,18,25,var(--a));--edge:rgba(255,255,255,.12);--btn:rgba(255,255,255,.15);--trk:rgba(255,255,255,.12);--line:rgba(255,255,255,.26);--mut:#dcdee5;--ink:#fff;--f0:24%;--f1:36%}
  :host([look~=glass-light]){color-scheme:light;--card:rgba(255,255,255,var(--a));--edge:rgba(255,255,255,.8);--btn:rgba(255,255,255,.8);--trk:rgba(20,30,50,.1);--line:rgba(20,30,50,.3);--ink:#12151b;--mut:#363c47;--or:#f47a1c;--bl:#4a9bff;--te:#14b8a6;--cy:#2bb3ea;--gr:#3cc274;--re:#f0665b;--ye:#ffb400;--f0:40%;--f1:70%}
  :host([look^=glass]) .t,:host([look^=glass]) .mini{-webkit-backdrop-filter:blur(var(--blur)) saturate(1.3);backdrop-filter:blur(var(--blur)) saturate(1.3)}
  /* Frosted: gleichmäßig matt, ohne Rand und Verlauf */
  :host([look=glass]){--card:rgba(22,24,28,var(--a));--edge:transparent;--btn:rgba(15,15,15,.2);--trk:rgba(15,15,15,.24);--f0:62%;--f1:62%}:host([look=glass-light]){--edge:transparent;--f0:62%;--f1:62%}
  :host([look=glass]) .t,:host([look=glass-light]) .t,:host([look=glass]) .mini,:host([look=glass-light]) .mini{-webkit-backdrop-filter:var(--ha-frost-f,blur(var(--blur)));backdrop-filter:var(--ha-frost-f,blur(var(--blur)))}
  :host([look~=light]) .sym,:host([look~=glass-light]) .sym{color:color-mix(in srgb,var(--c) 58%,#000)}
  :host([look~=theme]){--card:var(--bubble-button-main-background-color,var(--bubble-main-background-color,var(--background-color-2,var(--secondary-background-color,var(--card-background-color,#282828)))));--ink:var(--primary-text-color,#f2f3f5);--mut:var(--secondary-text-color,#a2a5ad);--edge:transparent;
    --btn:var(--bubble-sub-button-background-color,var(--bubble-icon-background-color,var(--bubble-secondary-background-color,var(--card-background-color,var(--ha-card-background,#1c1c1c)))));--sym:10%;--f0:55%;--f1:55%;--trk:color-mix(in srgb,var(--ink) 9%,transparent);--line:color-mix(in srgb,var(--ink) 22%,transparent)}
  :host([look~=theme][corners=round]){--r:var(--bubble-button-border-radius,var(--bubble-border-radius,28px))}
  :host([look~=theme]) .t,:host([look~=theme]) .mini{-webkit-backdrop-filter:var(--ha-card-backdrop-filter,none);backdrop-filter:var(--ha-card-backdrop-filter,none)}
  /* OLED: rahmenlos, nur Eingeschaltetes bekommt eine Fläche */
  :host([look=oled]) :is(.b,.rb,.nn):not(.on):not(.re):not(.pl):not([aria-pressed=true]),:host([look=oled]) .sym.idle{background:none}
  :host(:is([look=oled],[look=glass],[look=glass-light]):not([drag])) .bgs:not(.lit):not(.goal) .fill:not(.live){opacity:0}
  /* Standard: flach wie Bubble Card. Licht füllt die Kachel, Klima zeigt darin den Abstand zur Solltemperatur, andere Geräte zeigen ihre Farbe im Symbol und in den Knöpfen. */
  :host([look~=theme]:not([drag])) .bgs:not(.lit):not(.goal) .fill:not(.live){opacity:0}
  /* Milchglas: feine Lichtkante und ein Schimmer in der Farbe des Geräts. Nur Verläufe, damit auch schwache Tablets flüssig bleiben. */
  :host([frost]){--gl:rgba(255,255,255,.15);--gh:color-mix(in srgb,var(--ink) 8%,transparent);--gm:color-mix(in srgb,var(--ink) 1.5%,transparent);--rim:inset 0 1px 0 var(--gl),inset 0 0 0 1px color-mix(in srgb,var(--ink) 7%,transparent);--sheen:linear-gradient(160deg,var(--gh),var(--gm) 55%,color-mix(in srgb,var(--ink) 4%,transparent))}
  :host([frost][look~=light]),:host([frost][look~=glass-light]){--gl:rgba(255,255,255,.95);--gh:rgba(255,255,255,.6);--gm:transparent;--rim:inset 0 1px 0 var(--gl),inset 0 0 0 1px rgba(20,30,50,.05),0 1px 5px rgba(30,40,60,.07)}
  :host([frost]) .t,:host([frost]) .mini{background:radial-gradient(150px 90px at 24px 24px,color-mix(in srgb,var(--c,transparent) 26%,transparent),transparent),radial-gradient(60% 70% at 100% 100%,color-mix(in srgb,var(--c,transparent) 14%,transparent),transparent),var(--sheen),var(--card);box-shadow:var(--rim)}
  /* Flüssiges Glas wie auf dem iPhone (Werte aus design.js) und Fensterschein */
  :host([look~=liquid]){--btn:rgba(0,0,0,.3);--trk:rgba(0,0,0,.26)}
  :host([look~=liquid]) .t,:host([look~=liquid]) .mini{background:var(--lq-face);box-shadow:var(--lq-rim);text-shadow:var(--lq-ink);-webkit-backdrop-filter:var(--lq-blur);backdrop-filter:var(--ha-lens,var(--lq-blur))}
  :host([look~=glow]) .t{background:radial-gradient(600px 220px at 0 0,color-mix(in srgb,var(--c,#fff) 34%,transparent),transparent 65%),linear-gradient(135deg,color-mix(in srgb,var(--c,#fff) 16%,transparent),color-mix(in srgb,var(--c,#fff) 8%,transparent)),var(--card);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c,#fff) 30%,transparent),0 0 16px color-mix(in srgb,var(--c,#fff) 16%,transparent)}
  /* Spiegel: für OLED und schwarze Designs. Nur Schrift, Linien und Farbe, keine Flächen. */
  :host([look~=mirror]){--card:#000;--edge:#1d1e22;--btn:#101114;--trk:#0d0e10;--ring:color-mix(in srgb,var(--ink) 21%,transparent)}
  :host([look~=mirror]) .sym,:host([look~=mirror]) .xs{background:none}:host([look~=mirror]) .tx b{font-weight:480}
  :host([look~=mirror]) :is(.b,.rb,.nn):not(.on):not(.re):not(.pl[style]):not([aria-pressed=true]){background:none;box-shadow:inset 0 0 0 1px var(--ring)}
  :host([look~=mirror]) :is(.b,.rb).on,:host([look~=mirror]) .rb.pl{background:none;color:var(--k);box-shadow:inset 0 0 0 1.5px var(--k)}:host([look~=mirror]) .nn.re{background:none;color:var(--re);box-shadow:inset 0 0 0 1.5px var(--re)}
  :host([look~=mirror]) :is(.rm,.wdo,.lp,.s,.pn,.bx,.big3 button,.md button,.tile,.iseg,.seg){box-shadow:inset 0 0 0 1px var(--edge)}
  :host([grid]) .t,:host([grid]) .mini{margin:3px 0}
  :host([corners=soft]){--r:18px}:host([corners=square]){--r:8px}
  :host([anim=off]) *,:host([anim=off]) *::before{transition:none!important;animation:none!important}`;
