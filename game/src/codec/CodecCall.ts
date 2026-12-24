// CodecCall — Dr. June Marlowe's radio/codec presentation (the owner's
// direction, 2026-12-23): Marlowe is no longer a 3D character. When she
// speaks, this panel pops up — her photo portrait under a phosphor
// grade, a frequency readout, the line typing out, and her recorded
// voice playing through game/voice.ts — like a call coming in over the
// field radio. Layout homage to the PS1 codec screen; every asset and
// style is our own.
//
// Framework-free (the slice HUD is plain DOM) and shared: the main
// game's React side renders the same structure via CodecPanel.tsx and
// codec.css. Voice playback stays with the caller (voice.play/stop),
// keyed to the same beat triggers as before.
import "./codec.css";
import portraitUrl from "../assets/marlowe-portrait.jpg?inline";

/** Her frequency. Fixed, used everywhere the panel appears. */
export const MARLOWE_FREQ = "140.85";
export const MARLOWE_NAMEPLATE = "MARLOWE";
export const MARLOWE_FULLNAME = "Dr. June Marlowe";

export interface CodecHandlers {
  onAdvance(): void;
}

const TYPE_CPS = 150; // typewriter characters per second

export class CodecCall {
  readonly el: HTMLDivElement;
  private lineEl: HTMLDivElement;
  private cursorEl: HTMLSpanElement;
  private learnedEl: HTMLDivElement;
  private subjectEl: HTMLDivElement;
  private raf = 0;
  private hideTimer = 0;
  private _visible = false;

  constructor(parent: HTMLElement, private h: CodecHandlers, rootCss = "") {
    this.el = document.createElement("div");
    this.el.className = "bg-codec";
    this.el.dataset.codec = "marlowe";
    this.el.style.cssText = `display:none;pointer-events:auto;cursor:pointer;${rootCss}`;
    this.el.innerHTML = `
      <div class="bg-codec-head">
        <div>
          <div class="bg-codec-name">${MARLOWE_NAMEPLATE}</div>
          <div class="bg-codec-subject"></div>
        </div>
        <div class="bg-codec-freq">
          <span class="bg-codec-freq-label">FREQ</span>
          <span class="bg-codec-freq-num">${MARLOWE_FREQ}</span><span class="bg-codec-bars"><i></i><i></i><i></i><i></i><i></i></span>
        </div>
      </div>
      <div class="bg-codec-body">
        <div class="bg-codec-portrait">
          <img alt="Dr. June Marlowe" src="${portraitUrl}">
          <div class="bg-codec-scan"></div>
        </div>
        <div class="bg-codec-main">
          <div class="bg-codec-line"></div>
          <div class="bg-codec-learned"></div>
          <div class="bg-codec-foot">
            <span class="bg-codec-wave">${"<i></i>".repeat(14)}</span>
            <span class="bg-codec-hint">Click or E — next</span>
          </div>
        </div>
      </div>`;
    parent.appendChild(this.el);
    this.subjectEl = this.el.querySelector(".bg-codec-subject") as HTMLDivElement;
    this.lineEl = this.el.querySelector(".bg-codec-line") as HTMLDivElement;
    this.learnedEl = this.el.querySelector(".bg-codec-learned") as HTMLDivElement;
    this.cursorEl = document.createElement("span");
    this.cursorEl.className = "bg-codec-cursor";
    this.el.addEventListener("click", (e) => { e.stopPropagation(); this.h.onAdvance(); });
  }

  get visible(): boolean { return this._visible; }

  /** Show the panel (first line of a call) or step it to the next line. */
  show(subject: string | null, line: string, learned: string | null): void {
    window.clearTimeout(this.hideTimer);
    const opening = !this._visible;
    this._visible = true;
    this.el.style.display = "block";
    this.subjectEl.textContent = subject ?? MARLOWE_FULLNAME;
    this.learnedEl.textContent = learned ?? "";
    this.learnedEl.style.display = learned ? "block" : "none";
    if (opening) {
      // signal lock: a quick bright flicker as the call connects
      this.el.animate(
        [
          { opacity: 0, translate: "0 10px", scale: "0.98", filter: "brightness(2.4)" },
          { opacity: 1, translate: "0 0", scale: "1", filter: "brightness(1.3)", offset: 0.55 },
          { opacity: 1, translate: "0 0", scale: "1", filter: "brightness(1)" },
        ],
        { duration: 240, easing: "ease-out" },
      );
    } else {
      // line change: a breath of static
      this.lineEl.animate(
        [{ opacity: 0.25, filter: "brightness(1.9)" }, { opacity: 1, filter: "brightness(1)" }],
        { duration: 150, easing: "ease-out" },
      );
    }
    this.typewrite(line);
  }

  private typewrite(line: string): void {
    cancelAnimationFrame(this.raf);
    this.el.classList.add("speaking");
    this.lineEl.textContent = "";
    this.lineEl.appendChild(this.cursorEl);
    const t0 = performance.now();
    const step = (t: number) => {
      const n = Math.min(line.length, Math.floor(((t - t0) / 1000) * TYPE_CPS));
      this.lineEl.textContent = line.slice(0, n);
      if (n < line.length) {
        this.lineEl.appendChild(this.cursorEl);
        this.raf = requestAnimationFrame(step);
      } else {
        // voice tail: keep the waveform alive a beat past the text
        window.setTimeout(() => this.el.classList.remove("speaking"), 650);
      }
    };
    this.raf = requestAnimationFrame(step);
  }

  hide(): void {
    if (!this._visible) return;
    this._visible = false;
    cancelAnimationFrame(this.raf);
    this.el.classList.remove("speaking");
    this.el.animate(
      [{ opacity: 1, filter: "brightness(1)" }, { opacity: 0, filter: "brightness(1.7)" }],
      { duration: 150, easing: "ease-in" },
    );
    this.hideTimer = window.setTimeout(() => { this.el.style.display = "none"; }, 145);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.hideTimer);
    this.el.remove();
  }
}
