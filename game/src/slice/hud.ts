// Slice HUD: plain DOM overlay in fixed, non-overlapping zones.
// Status chip top-left, buttons top-right, Marlowe's codec panel
// reserved above the tool bar, tool bar bottom-centre, context prompt
// above it. Panels (journal / help) are full-screen overlays that pause
// the dig. ALL dialogue is Marlowe speaking, so the old dialogue strip
// is the codec call now (src/codec/CodecCall.ts) — showDialogue /
// hideDialogue keep their signatures and drive it.
import type { JacketStage } from "./jacket";
import { STAGE_LABEL } from "./jacket";
import { CodecCall } from "../codec/CodecCall";

export interface ToolDef { id: string; name: string; key: string }
export const TOOLS: ToolDef[] = [
  { id: "shovel", name: "Shovel", key: "1" },
  { id: "pick", name: "Pick", key: "2" },
  { id: "trowel", name: "Trowel", key: "3" },
  { id: "brush", name: "Brush", key: "4" },
  { id: "consolidant", name: "Consolidant", key: "5" },
  { id: "plaster", name: "Plaster & burlap", key: "6" },
];

export interface BoneRow {
  id: string; name: string; stage: JacketStage; exposure: number;
  integrity: number; extracted: boolean; selected: boolean;
  crackFound: boolean; crackSkipped: boolean; consol: number;
  trench: number; undercut: number; jacket: number; shed: boolean;
  /** whole-journey completion 0..1 (exposure, jacketing, flip, prep, display) */
  completion: number;
  /** next unfinished step in plain words ("what have I missed") */
  missed: string;
  prepped: boolean; mounted: boolean;
  fieldCondition: number | null; postPrepCondition: number | null;
  /** fraction of matrix cleaned in the prep lab, 0..1 (null before extraction) */
  prepClean: number | null;
}
export interface JournalState {
  bones: BoneRow[];
  notebook: string[];
  notes: { title: string; body: string }[];
  reputation: number;
  publications: string[];
  floatFound: number; floatTotal: number; mapped: boolean;
  funding: number; fundingAwarded: boolean;
  catalog: { heading: string; fields: [string, string][]; description: string } | null;
  /** honest completeness line: the specimen stands where it stands */
  skeleton: string;
}

export interface HudHandlers {
  onTool(id: string): void;
  onAdvance(): void;
  onJournal(open: boolean): void;
  onHelp(open: boolean): void;
  onExport(): void;
  onImportFile(f: File): void;
  onSelectBone(id: string): void;
  onSkipCrack(): void;
  onFlip(): void;
  onMap(): void;
  onTravel(place: "field" | "lab" | "museum"): void;
  onWorkToggle(): void;
  onMissed(id: string): void;
  onHighlight(): void;
}

export interface RibbonStep { label: string; state: "done" | "current" | "future" }

const PANEL = "background:rgba(16,14,11,.82);border:1px solid rgba(232,201,160,.25);border-radius:10px;color:#f0e6d6;backdrop-filter:blur(6px);";

export class SliceHud {
  private root: HTMLDivElement;
  private loadingEl: HTMLDivElement;
  private loadingText: HTMLDivElement;
  private codec: CodecCall;
  private promptEl: HTMLDivElement;
  private promptGlyph: HTMLSpanElement;
  private workingEl: HTMLDivElement;
  private objectiveEl: HTMLDivElement;
  private objectivePlace: HTMLDivElement;
  private ribbonEl: HTMLDivElement;
  private plaqueEl: HTMLDivElement;
  private crossEl: HTMLDivElement;
  private workBtn: HTMLButtonElement;
  private travelBtns = new Map<string, HTMLButtonElement>();
  private toolBar: HTMLDivElement;
  private toolBtns = new Map<string, HTMLButtonElement>();
  private journalEl: HTMLDivElement;
  private journalBody: HTMLDivElement;
  private helpEl: HTMLDivElement;
  private fileInput: HTMLInputElement;
  journalOpen = false;
  helpOpen = false;

  constructor(parent: HTMLElement, private h: HudHandlers) {
    this.root = document.createElement("div");
    this.root.style.cssText = "position:absolute;inset:0;pointer-events:none;font-family:Georgia,serif;z-index:5;";
    parent.appendChild(this.root);
    // Touch sizing floors (UI research): tools >=56px and Work >=72px on
    // coarse pointers, generous spacing so a miss lands on empty space.
    const style = document.createElement("style");
    style.textContent = `
      .bg-toolbtn { min-height:48px; }
      @media (pointer: coarse) {
        .bg-toolbtn { min-height:56px; padding:12px 14px !important; font-size:14px !important; }
        .bg-travelbtn { min-height:48px; padding:10px 14px !important; }
        #bg-workbtn { width:84px !important; height:84px !important; font-size:16px !important; }
      }`;
    this.root.appendChild(style);
    const el = (tag: string, css: string, parentEl: HTMLElement = this.root) => {
      const e = document.createElement(tag) as HTMLDivElement;
      e.style.cssText = css;
      parentEl.appendChild(e);
      return e;
    };

    // loading
    this.loadingEl = el("div", "position:absolute;inset:0;background:#14100c;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;pointer-events:auto;");
    const t = el("div", "font-size:30px;letter-spacing:.14em;color:#e8c9a0;", this.loadingEl);
    t.textContent = "BREAKING GROUND";
    const s = el("div", "font-size:15px;color:#b8a888;font-style:italic;", this.loadingEl);
    s.textContent = "Hell Creek — the vertical slice";
    this.loadingText = el("div", "font-size:13px;color:#8a7c64;", this.loadingEl);
    this.loadingText.textContent = "Waking the quarry…";

    // top-left: the ONE persistent guidance element — the next action, in
    // a verb, in plain words (UI research principle 1). Detail (counts,
    // layers, standings) lives in the journal, on demand.
    const objWrap = el("div", `position:absolute;top:calc(10px + env(safe-area-inset-top));left:12px;padding:9px 13px;max-width:min(430px,72vw);${PANEL}`);
    this.objectivePlace = el("div", "font-size:11.5px;letter-spacing:.12em;color:#b8a888;margin-bottom:2px;", objWrap);
    this.objectiveEl = el("div", "font-size:16.5px;line-height:1.35;color:#f0e6d6;", objWrap);
    this.objectiveEl.textContent = "Next: look around the quarry.";

    // top-centre: travel between the three places. Always visible so no
    // transition is ever a puzzle; the current place is highlighted.
    const travelBar = el("div", "position:absolute;top:calc(10px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);display:flex;gap:6px;pointer-events:auto;");
    const mkTravel = (place: "field" | "lab" | "museum", label: string) => {
      const b = document.createElement("button");
      b.className = "bg-travelbtn";
      b.textContent = label;
      b.style.cssText = `padding:8px 12px;font-size:13px;font-family:Georgia,serif;cursor:pointer;${PANEL}`;
      b.addEventListener("click", (e) => { e.stopPropagation(); this.h.onTravel(place); });
      travelBar.appendChild(b);
      this.travelBtns.set(place, b);
    };
    mkTravel("field", "Quarry");
    mkTravel("lab", "Prep lab");
    mkTravel("museum", "Museum");
    // top-right buttons
    const btnBar = el("div", "position:absolute;top:calc(10px + env(safe-area-inset-top));right:12px;display:flex;gap:8px;pointer-events:auto;");
    const mkBtn = (label: string, fn: () => void) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.style.cssText = `padding:8px 12px;font-size:13px;font-family:Georgia,serif;cursor:pointer;${PANEL}`;
      b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
      btnBar.appendChild(b);
      return b;
    };
    mkBtn("Journal (J)", () => this.h.onJournal(!this.journalOpen));
    mkBtn("Export save", () => this.h.onExport());
    mkBtn("Import", () => this.fileInput.click());
    mkBtn("Help", () => this.h.onHelp(!this.helpOpen));
    mkBtn("Show remaining (H)", () => this.h.onHighlight());
    this.fileInput = document.createElement("input");
    this.fileInput.id = "bg-import-input";
    this.fileInput.type = "file";
    this.fileInput.accept = ".txt,.json";
    this.fileInput.style.display = "none";
    this.fileInput.addEventListener("change", () => {
      const f = this.fileInput.files?.[0];
      if (f) this.h.onImportFile(f);
      this.fileInput.value = "";
    });
    this.root.appendChild(this.fileInput);

    // crosshair: a plain dot normally; a ring when it sits on something
    // interactive (shape change, never colour alone — XAG 103).
    this.crossEl = el("div", "position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:rgba(240,230,214,.85);box-shadow:0 0 4px rgba(0,0,0,.7);");
    this.crossEl.id = "slice-crosshair";

    // centre interact prompt: just below the crosshair, where the eyes
    // already are. Shape glyph + text label, e.g. "[E] Flip and lift".
    this.promptEl = el("div", `position:absolute;left:50%;top:54%;transform:translateX(-50%);padding:8px 15px;font-size:15.5px;display:none;align-items:center;gap:9px;white-space:nowrap;${PANEL}`);
    this.promptGlyph = document.createElement("span");
    this.promptGlyph.style.cssText = "display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:26px;padding:0 5px;border:1px solid rgba(232,201,160,.8);border-radius:6px;font-size:13px;color:#e8c9a0;";
    this.promptEl.appendChild(this.promptGlyph);
    const promptText = document.createElement("span");
    promptText.id = "bg-prompt-text";
    this.promptEl.appendChild(promptText);

    // working indicator: names the current action while it runs
    // ("Brushing…") — the register/working channel, at the eyes.
    this.workingEl = el("div", "position:absolute;left:50%;top:calc(54% + 52px);transform:translateX(-50%);font-size:13.5px;color:#e8c9a0;text-shadow:0 1px 3px rgba(0,0,0,.8);display:none;");

    // museum plaque: catalog copy for the pedestal in front of the player
    this.plaqueEl = el("div", `position:absolute;left:50%;transform:translateX(-50%);bottom:calc(120px + env(safe-area-inset-bottom));width:min(560px,92vw);padding:12px 16px;font-size:14.5px;line-height:1.5;display:none;${PANEL}`);

    // step ribbon: the current process at a glance (done / current /
    // future). Future steps show as unlabelled dots — progressive
    // disclosure, never an 11-item checklist.
    this.ribbonEl = el("div", "position:absolute;left:50%;transform:translateX(-50%);bottom:calc(70px + env(safe-area-inset-bottom));display:none;align-items:flex-end;gap:7px;");

    // Work toggle (bottom-right): the no-hold alternative. Hold-to-work
    // still works everywhere; this button toggles work on/off so move,
    // look and work never need three simultaneous inputs (XAG 107).
    this.workBtn = document.createElement("button");
    this.workBtn.id = "bg-workbtn";
    this.workBtn.textContent = "Work";
    this.workBtn.style.cssText = `position:absolute;right:calc(14px + env(safe-area-inset-right));bottom:calc(86px + env(safe-area-inset-bottom));width:72px;height:72px;border-radius:50%;font-family:Georgia,serif;font-size:14px;cursor:pointer;pointer-events:auto;${PANEL}`;
    this.workBtn.addEventListener("click", (e) => { e.stopPropagation(); this.h.onWorkToggle(); });
    this.root.appendChild(this.workBtn);

    // Marlowe's codec panel (reserved zone above the tool bar). Every
    // line she speaks — mentor beats, story beats, cutscene lines —
    // arrives as a radio call: portrait, frequency, typewriter text.
    this.codec = new CodecCall(this.root, { onAdvance: () => this.h.onAdvance() },
      "position:absolute;left:50%;transform:translateX(-50%);bottom:calc(66px + env(safe-area-inset-bottom));width:min(680px,92vw);z-index:6;");

    // tool bar bottom-centre
    this.toolBar = el("div", "position:absolute;left:50%;transform:translateX(-50%);bottom:calc(10px + env(safe-area-inset-bottom));display:flex;gap:6px;pointer-events:auto;");
    for (const t of TOOLS) {
      const b = document.createElement("button");
      b.className = "bg-toolbtn";
      b.innerHTML = `<span style="opacity:.55;font-size:11px">${t.key}</span> ${t.name}`;
      b.style.cssText = `padding:9px 11px;font-size:13px;font-family:Georgia,serif;cursor:pointer;${PANEL}`;
      b.addEventListener("click", (e) => { e.stopPropagation(); this.h.onTool(t.id); });
      this.toolBar.appendChild(b);
      this.toolBtns.set(t.id, b);
    }

    // journal overlay
    this.journalEl = el("div", "position:absolute;inset:0;background:rgba(10,8,6,.72);display:none;pointer-events:auto;padding:4vh 4vw;");
    this.journalBody = el("div", `max-width:860px;margin:0 auto;max-height:92vh;overflow:auto;padding:20px 24px;${PANEL}`);
    // help overlay
    this.helpEl = el("div", "position:absolute;inset:0;background:rgba(10,8,6,.72);display:none;pointer-events:auto;padding:4vh 4vw;");
    const helpBody = el("div", `max-width:680px;margin:0 auto;padding:20px 24px;line-height:1.55;font-size:14.5px;${PANEL}`, this.helpEl);
    helpBody.innerHTML = `
      <div style="font-size:19px;color:#e8c9a0;margin-bottom:8px">Field guide — Hell Creek</div>
      <p><b>The line at top-left always says what to do next.</b> Follow it and you cannot get lost. Everything else is in the Journal (J).</p>
      <p><b>Move</b> WASD or left thumb · <b>Look</b> mouse, or drag the right half of the screen · <b>Work a tool</b> hold left mouse / hold the right side of the screen — or tap the round <b>Work</b> button once to work hands-free, tap again to stop · <b>Interact / advance talk</b> E · <b>Tools</b> 1–6 or tap · <b>Map the grid</b> M · <b>Journal</b> J · <b>Travel</b> the buttons at top-centre (Quarry · Prep lab · Museum).</p>
      <p><b>The work, in order:</b> walk the slope and read the <i>float</i> — bone fragments weathered out and scattered downhill. Follow them up to the bone bed. Lay the grid and map what shows. Excavate down to bone; near a bone, slow down and let the brush do the talking. Then jacket it: find the crack, paint consolidant, trench around, undercut the pedestal, plaster the jacket, flip and lift. At the <b>prep lab</b>, open the jacket and air-scribe the matrix off the bone. At the <b>museum</b>, the prepared specimen goes on its pedestal — that mounting is its publication.</p>
      <p><b>Damage is real, and recoverable.</b> A heavy tool near bone chips it — you'll hear the knock, see the prompt say why, and read the condition in the journal. Consolidant painted over a damaged surface stabilizes it. A specimen can be damaged; it cannot be destroyed, and a session cannot be failed.</p>
      <p><b>Story moments</b> play once, the first time something big happens. E, Space or a click steps Marlowe's lines; hold E to skip the moment. They never replay on a later visit.</p>
      <p>Saves live in this browser and can be <b>exported to a file</b> (top right) — browsers evict stored saves, so keep the file.</p>
      <p style="color:#8a7c64">Click Help again to close.</p>`;
  }

  setLoading(text: string | null) {
    if (text === null) { this.loadingEl.style.display = "none"; return; }
    this.loadingEl.style.display = "flex";
    this.loadingText.textContent = text;
  }

  /** The persistent objective line: "Next: <verb phrase>" + place label. */
  setObjective(text: string, place: string) {
    this.objectiveEl.textContent = text;
    this.objectivePlace.textContent = place.toUpperCase();
  }

  setPlace(place: "field" | "lab" | "museum") {
    for (const [k, b] of this.travelBtns)
      b.style.borderColor = k === place ? "rgba(232,201,160,.95)" : "rgba(232,201,160,.25)";
  }

  setTool(id: string) {
    for (const [k, b] of this.toolBtns)
      b.style.borderColor = k === id ? "rgba(232,201,160,.95)" : "rgba(232,201,160,.25)";
  }

  setToolBarVisible(v: boolean) { this.toolBar.style.display = v ? "flex" : "none"; }
  setWorkVisible(v: boolean) { this.workBtn.style.display = v ? "block" : "none"; }

  /** Centre interact prompt. glyph: a key cap ("E") or shape ("◉") shown
   *  in the chip; text may carry light HTML. The crosshair turns to a
   *  ring while a prompt is up (shape cue, not colour alone). */
  setPrompt(text: string | null, glyph = "◉") {
    this.promptEl.style.display = text ? "flex" : "none";
    if (text) {
      this.promptGlyph.textContent = glyph;
      const span = this.promptEl.querySelector("#bg-prompt-text") as HTMLSpanElement;
      span.innerHTML = text;
      this.crossEl.style.cssText = "position:absolute;left:50%;top:50%;width:16px;height:16px;margin:-8px;border-radius:50%;background:transparent;border:2px solid rgba(240,230,214,.9);box-shadow:0 0 4px rgba(0,0,0,.7);";
    } else {
      this.crossEl.style.cssText = "position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:rgba(240,230,214,.85);box-shadow:0 0 4px rgba(0,0,0,.7);";
    }
  }

  /** Names the running action ("Brushing…") under the crosshair. */
  setWorking(text: string | null) {
    this.workingEl.style.display = text ? "block" : "none";
    if (text) this.workingEl.textContent = text;
  }

  setWorkState(on: boolean) {
    this.workBtn.textContent = on ? "Working…" : "Work";
    this.workBtn.style.borderColor = on ? "rgba(232,201,160,.95)" : "rgba(232,201,160,.25)";
    this.workBtn.style.background = on ? "rgba(90,70,40,.85)" : "rgba(16,14,11,.82)";
  }

  /** Step ribbon: done steps labelled and filled, current labelled and
   *  enlarged, future steps as unlabelled dots. null hides it. */
  setRibbon(steps: RibbonStep[] | null) {
    if (!steps || !steps.length) { this.ribbonEl.style.display = "none"; return; }
    this.ribbonEl.style.display = "flex";
    this.ribbonEl.innerHTML = steps.map((s) => {
      const cur = s.state === "current";
      const fut = s.state === "future";
      return `<div style="padding:${cur ? "6px 11px" : "4px 9px"};font-size:${cur ? "13.5px" : "12px"};${PANEL}${cur ? "border-color:rgba(232,201,160,.95);" : fut ? "opacity:.5;" : "opacity:.8;"}">${s.state === "done" ? "✓ " : ""}${s.label}</div>`;
    }).join("");
  }

  setPlaque(html: string | null) {
    this.plaqueEl.style.display = html ? "block" : "none";
    if (html) this.plaqueEl.innerHTML = html;
  }

  /** Route a Marlowe line through the codec. `title` keeps the callers'
   *  shape — "Dr. June Marlowe — <beat title>" for beats, plain
   *  "Dr. June Marlowe" for cutscene lines; the beat title becomes the
   *  panel's subject line. */
  showDialogue(title: string, line: string, learned: string | null) {
    const sep = title.indexOf("—");
    const subject = sep >= 0 ? title.slice(sep + 1).trim() : null;
    this.codec.show(subject || null, line, learned);
  }
  hideDialogue() { this.codec.hide(); }
  get dialogueVisible() { return this.codec.visible; }

  setJournalOpen(open: boolean) {
    this.journalOpen = open;
    this.journalEl.style.display = open ? "block" : "none";
  }
  setHelpOpen(open: boolean) {
    this.helpOpen = open;
    this.helpEl.style.display = open ? "block" : "none";
  }

  renderJournal(s: JournalState, selectedId: string | null) {
    const rows = s.bones.map((b) => `
      <tr data-bone="${b.id}" style="cursor:pointer;${b.selected ? "background:rgba(232,201,160,.12);" : ""}">
        <td style="padding:5px 8px">${b.name}</td>
        <td style="padding:5px 8px">${b.mounted ? "On display" : b.prepped ? "Prepped" : b.extracted ? "In the lab queue" : STAGE_LABEL[b.stage]}</td>
        <td style="padding:5px 8px">${Math.round(b.exposure * 100)}%</td>
        <td style="padding:5px 8px">${Math.round(b.completion * 100)}%${b.prepClean !== null ? ` · prep ${Math.round(b.prepClean * 100)}%` : ""}</td>
        <td style="padding:5px 8px">${b.fieldCondition !== null ? Math.round(b.fieldCondition * 100) + "%" : "—"}${b.postPrepCondition !== null ? " → " + Math.round(b.postPrepCondition * 100) + "%" : ""}</td>
      </tr>`).join("");
    const sel = s.bones.find((b) => b.id === selectedId) ?? s.bones.find((b) => b.selected);
    const check = sel && !sel.extracted ? `
      <div style="margin-top:14px;border-top:1px solid rgba(232,201,160,.2);padding-top:10px">
        <div style="color:#e8c9a0;margin-bottom:6px">Jacketing — ${sel.name}</div>
        ${line("Mapped on the grid", s.mapped)}
        ${line("Crack found", sel.crackFound, sel.crackSkipped ? "skipped — the flip will tell" : undefined)}
        ${line(`Consolidant — ${Math.round(sel.consol * 100)}% coverage`, sel.consol >= 0.7)}
        ${line(`Trench — ${Math.round(sel.trench * 100)}% of the ring`, sel.trench >= 0.8)}
        ${line(`Undercut — ${Math.round(sel.undercut * 100)}% of the neck`, sel.undercut >= 0.7)}
        ${line(`Plaster jacket — ${Math.round(sel.jacket * 100)}% coverage`, sel.jacket >= 0.8)}
        <div style="margin-top:10px;display:flex;gap:8px">
          ${!sel.crackFound && !sel.crackSkipped && sel.stage === "ready" ? `<button id="j-skip" style="padding:7px 11px;font-family:Georgia,serif;cursor:pointer;${PANEL}">Move on without finding the crack</button>` : ""}
          ${sel.stage === "jacket" ? `<button id="j-flip" style="padding:7px 11px;font-family:Georgia,serif;cursor:pointer;${PANEL}">Flip and lift</button>` : ""}
        </div>
      </div>` : "";
    const missed = sel ? `
      <div style="margin-top:12px;font-size:14px">
        <span style="color:#e8c9a0">${sel.name} — next step:</span> ${sel.missed}
        <button id="j-missed" style="margin-left:10px;padding:7px 11px;font-family:Georgia,serif;cursor:pointer;${PANEL}">What have I missed? — show me</button>
      </div>` : "";
    const frags = s.bones.filter((b) => b.shed).map((b) =>
      `<div>· Fragment of ${b.name} — shed on the flip, recovered and bagged. It pieces back in the prep lab.</div>`).join("");
    const catalog = s.catalog ? `
      <div style="margin-top:14px;border-top:1px solid rgba(232,201,160,.2);padding-top:10px">
        <div style="color:#e8c9a0;margin-bottom:6px">${s.catalog.heading}</div>
        ${s.catalog.fields.map(([k, v]) => `<div style="font-size:13.5px"><span style="color:#b8a888">${k}:</span> ${v}</div>`).join("")}
        <p style="font-size:13.5px;line-height:1.5;margin-top:6px">${s.catalog.description}</p>
      </div>` : "";
    this.journalBody.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:baseline">
        <div style="font-size:20px;color:#e8c9a0">Field journal — Hell Creek quarry</div>
        <div style="font-size:13px;color:#b8a888">Float ${s.floatFound}/${s.floatTotal} · ${s.mapped ? "Grid mapped" : "Grid not laid"}</div>
      </div>
      <p style="font-size:13.5px;color:#b8a888;margin:8px 0 4px">One partial <i>Tyrannosaurus rex</i>, front and mid-body. What is not in this ground is not on this list — the rest of the animal was scattered before burial, or lies outside this quarry. Exposure and condition are recorded here, not at the dig face.</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <tr style="color:#e8c9a0;text-align:left"><th style="padding:5px 8px">Bone</th><th style="padding:5px 8px">Stage</th><th style="padding:5px 8px">Exposure</th><th style="padding:5px 8px">Journey</th><th style="padding:5px 8px">Condition (field → prep)</th></tr>
        ${rows}
      </table>
      ${check}
      ${missed}
      ${frags ? `<div style="margin-top:12px;font-size:13.5px">${frags}</div>` : ""}
      <div style="margin-top:14px;border-top:1px solid rgba(232,201,160,.2);padding-top:10px">
        <div style="color:#e8c9a0;margin-bottom:4px">Standing</div>
        <div style="font-size:14px">${s.skeleton}
        <br>Reputation ${s.reputation} — earned by published specimens, never by the clock.
        ${s.fundingAwarded ? `<br>Season funding ${s.funding} — awarded on the season's published work; it carries over.` : ""}
        ${s.publications.length ? `<br>Published: ${s.publications.join("; ")}.` : "Nothing published yet — a specimen publishes when it is mounted in the museum."}
        <br><span style="color:#b8a888">A Hell Creek specimen published in good condition is how a Morrison permit begins.</span></div>
      </div>
      ${catalog}
      ${s.notebook.length ? `<div style="margin-top:12px"><div style="color:#e8c9a0;margin-bottom:4px">Notebook</div>${s.notebook.map((n) => `<div style="font-size:13.5px">· ${n}</div>`).join("")}</div>` : ""}
      ${s.notes.length ? `<div style="margin-top:12px"><div style="color:#e8c9a0;margin-bottom:4px">Field notes</div>${s.notes.map((n) => `<div style="font-size:13.5px;margin-bottom:6px"><b>${n.title}.</b> ${n.body}</div>`).join("")}</div>` : ""}
      <div style="margin-top:14px;font-size:12.5px;color:#8a7c64">J or the Journal button closes this. Saves: Export (top right) writes a file you keep; Import restores one.</div>`;
    this.journalBody.querySelectorAll("[data-bone]").forEach((r) =>
      r.addEventListener("click", () => this.h.onSelectBone((r as HTMLElement).dataset.bone!)));
    this.journalBody.querySelector("#j-skip")?.addEventListener("click", () => this.h.onSkipCrack());
    this.journalBody.querySelector("#j-flip")?.addEventListener("click", () => this.h.onFlip());
    const selId = sel?.id;
    this.journalBody.querySelector("#j-missed")?.addEventListener("click", () => { if (selId) this.h.onMissed(selId); });
  }
}

function line(label: string, done: boolean, note?: string): string {
  return `<div style="font-size:14px;padding:2px 0">${done ? "☑" : "☐"} ${label}${note ? ` <span style="color:#b8a888">— ${note}</span>` : ""}</div>`;
}
