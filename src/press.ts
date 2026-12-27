// Kurz und lang drücken für Kacheln, die kein eigenes Wischen haben. Was passiert, steht in den zentralen Einstellungen.
import { settings } from "./settings.ts";
export class Press {
  private late = false; private tm: any; private acts: (k: "tap" | "hold") => void; private off: () => boolean;
  constructor(acts: (k: "tap" | "hold") => void, off: () => boolean) { this.acts = acts; this.off = off; }
  down = (e: PointerEvent) => {
    if (this.off() || e.button) return; this.late = false; const x = e.clientX, y = e.clientY, el = e.currentTarget as HTMLElement, end = () => { clearTimeout(this.tm); el.removeEventListener("pointermove", mv); }, mv = (m: PointerEvent) => { if (Math.hypot(m.clientX - x, m.clientY - y) > 10) end(); };
    clearTimeout(this.tm); this.tm = setTimeout(() => { this.late = true; navigator.vibrate?.(16); this.acts("hold"); }, settings.all.press); el.addEventListener("pointermove", mv); for (const n of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(n, end, { once: true });
  };
  click = () => { if (this.off()) return; if (this.late) { this.late = false; return; } this.acts("tap"); };
  menu = (e: Event) => e.preventDefault();
}
