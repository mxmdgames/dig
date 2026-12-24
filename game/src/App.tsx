import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { Engine, type HudState, type EngineEvent } from "./game/engine";
import {
  TOOLS, UPGRADES, LAYERS, SPECIES_TOTALS, conditionGrade, freshSave,
  type SaveState,
} from "./game/data";
import { MENTOR_BEATS, FIELD_NOTES, type MentorBeat } from "./game/education";
import { voice } from "./game/voice";
import { CodecPanel } from "./codec/CodecPanel";

type Panel = "none" | "inventory" | "journal" | "museum" | "shop" | "map" | "pause";

// ---- QA dig mode (?qa=dig) ----
// Probe-accessible regression test for the D1 brown-screen dig bug. When
// present: no start screen / panels / pointer lock, the engine starts
// immediately on a FRESH in-memory save, digs straight down 3 voxels on
// the game clock, samples state after each settle, verifies persistence
// through the normal api.saveGame/api.loadSave path, and renders a JSON
// verdict into <pre id="qa-readout"> (mirrored on window.__BG_QA__).
// Absent the param, none of this runs and gameplay is unchanged.
const QA_PARAMS = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
const QA_DIG = QA_PARAMS.get("qa") === "dig";
const QA_SEED = QA_PARAMS.get("seed");

interface QaBag {
  mode: string;
  samples: unknown[];
  shots: string[];
  errors: string[];
  done: boolean;
  persistence?: unknown;
  verdict?: string;
  reasons?: string[];
}
function qaBag(): QaBag {
  const w = window as unknown as { __BG_QA__?: QaBag };
  if (!w.__BG_QA__) w.__BG_QA__ = { mode: "qa-dig", samples: [], shots: [], errors: [], done: false };
  return w.__BG_QA__;
}
const IS_TOUCH = typeof window !== "undefined" && ("ontouchstart" in window || navigator.maxTouchPoints > 0);
const REPAIR_COST = 15;

const LOAD_TIPS = [
  "Tip: deeper is older — every layer down is a page further back in time.",
  "Tip: the brush never damages bone. Switch to it the moment a strike sounds hollow.",
  "Tip: on a phone, every control keeps its own zone — the world stays in the middle.",
  "Tip: fossils cataloged above 85% condition earn the museum-grade bonus.",
  "Tip: limestone here is an ancient sea floor — shells and ammonites, never dinosaurs.",
];

// Per-layer fauna for the Site panel, corrected stratigraphy (top -> bottom).
const LAYER_FAUNA = [
  "loose finds & teeth",
  "Hell Creek trio — occasional",
  "T. rex · Triceratops · Ankylosaurus",
  "Velociraptor — delicate!",
  "Marine fossils only — no dinosaurs",
  "Stegosaurus · Brachiosaurus — the oldest world",
];

interface Toast { id: number; title: string; body: string; kind: "discovery" | "info" | "warn" | "money" }

let toastId = 0;

export function App() {
  const queryClient = useQueryClient();
  const saveQuery = useQuery({ queryKey: ["save"], queryFn: () => api.loadSave({}) });
  const saveMut = useMutation({ mutationFn: (state: string) => api.saveGame({ state }), onError: () => {} });
  const resetMut = useMutation({
    mutationFn: () => api.resetSave({}),
    onError: () => {},
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["save"] }),
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const saveTimer = useRef<number | null>(null);
  const bootT0 = useRef(performance.now());
  const [ready, setReady] = useState(false);
  const [buildProgress, setBuildProgress] = useState(0);
  const [loadMs, setLoadMs] = useState<number | null>(null);
  const [tipIdx, setTipIdx] = useState(0);
  const [started, setStarted] = useState(false);
  const [hasSave, setHasSave] = useState(false);
  const [hud, setHud] = useState<HudState | null>(null);
  const [panel, setPanel] = useState<Panel>("none");
  const panelRef = useRef<Panel>("none");
  panelRef.current = panel;
  const [snap, setSnap] = useState<SaveState | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [beat, setBeat] = useState<{ beat: MentorBeat; line: number } | null>(null);
  const beatRef = useRef<{ beat: MentorBeat; line: number } | null>(null);
  beatRef.current = beat;
  const beatQueue = useRef<MentorBeat[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const [sprintOn, setSprintOn] = useState(false);
  const [precisionOn, setPrecisionOn] = useState(false);
  const [portrait, setPortrait] = useState(false);
  const [portraitLayout, setPortraitLayout] = useState(() => { try { return localStorage.getItem("bg-portrait-layout") === "1"; } catch { return false; } });
  const [ctxLost, setCtxLost] = useState(false);
  const [debugOn, setDebugOn] = useState(false);
  const [rendererInfo, setRendererInfo] = useState<{ label: string; software: boolean } | null>(null);
  const [voiceMuted, setVoiceMuted] = useState(() => { try { return localStorage.getItem("bg-voice-muted") === "1"; } catch { return false; } });
  const [voiceVolume, setVoiceVolume] = useState(() => { try { const v = Number(localStorage.getItem("bg-voice-vol")); return Number.isFinite(v) && v > 0 ? Math.min(1, v) : 1; } catch { return 1; } });
  const lastLayer = useRef<string>("");
  const startedRef = useRef(false);
  const [qaText, setQaText] = useState<string | null>(null);
  const [qaShots, setQaShots] = useState<string[]>([]);
  const qaRan = useRef(false);

  const pushToast = useCallback((t: Omit<Toast, "id">) => {
    const id = ++toastId;
    setToasts((prev) => [...prev.slice(-2), { ...t, id }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 6500);
  }, []);

  const refreshSnap = useCallback(() => {
    const e = engineRef.current;
    if (e) setSnap(JSON.parse(JSON.stringify(e.save)) as SaveState);
  }, []);

  const persist = useCallback(() => {
    const e = engineRef.current;
    if (!e) return;
    e.syncPlayerToSave();
    const state = JSON.stringify(e.save);
    try { localStorage.setItem("breaking-ground-save", state); } catch { /* private mode */ }
    saveMut.mutate(state);
  }, [saveMut]);

  const schedulePersist = useCallback(() => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { persist(); refreshSnap(); }, 700);
  }, [persist, refreshSnap]);

  // Advance the showing mentor beat one step: next line, else the next
  // queued beat, else dismiss. Shared by the Next button, desktop clicks
  // on the game container, and E/Space via the engine.
  const advanceBeat = useCallback(() => {
    const cur = beatRef.current;
    if (!cur) return;
    if (cur.line + 1 < cur.beat.lines.length) setBeat({ beat: cur.beat, line: cur.line + 1 });
    else setBeat(beatQueue.current.length ? { beat: beatQueue.current.shift()!, line: 0 } : null);
  }, []);
  const advanceBeatRef = useRef(advanceBeat);
  advanceBeatRef.current = advanceBeat;

  // ---- education triggers ----
  const fireTrigger = useCallback((trigger: string) => {
    const e = engineRef.current;
    if (!e) return;
    const sv = e.save;
    if (!Array.isArray(sv.seenTeach)) sv.seenTeach = [];
    if (!Array.isArray(sv.fieldNotes)) sv.fieldNotes = [];
    let changed = false;
    for (const note of FIELD_NOTES) {
      if (note.unlockTrigger === trigger && !sv.fieldNotes.some((n) => n.title === note.title)) {
        sv.fieldNotes.push({ topic: note.topic, title: note.title, body: note.body });
        changed = true;
      }
    }
    const b = MENTOR_BEATS[trigger];
    if (b && !sv.seenTeach.includes(trigger)) {
      sv.seenTeach.push(trigger);
      changed = true;
      if (beatQueue.current.length < 3) {
        beatQueue.current.push(b);
        setBeat((cur) => cur ?? { beat: beatQueue.current.shift()!, line: 0 });
      }
    }
    if (changed) schedulePersist();
  }, [schedulePersist]);

  const handleEvent = useCallback((ev: EngineEvent) => {
    const e = engineRef.current;
    if (ev.type === "discovery") {
      pushToast({ kind: "discovery", title: `Discovery — ${ev.fossil.bone}`, body: `${ev.fossil.species} · ${ev.fossil.age} · integrity ${ev.integrity}% (${conditionGrade(ev.integrity)}). Brush it clean, then extract.` });
      fireTrigger("first_bone_strike");
      fireTrigger("first_fossil_found");
      if (ev.fossil.speciesId !== "loose") fireTrigger(`identify:${ev.fossil.speciesId}`);
    } else if (ev.type === "extracted") {
      pushToast({ kind: "money", title: `Extracted — ${ev.fossil.bone}`, body: `${ev.fossil.species} · condition ${ev.integrity}% (${conditionGrade(ev.integrity)}). In your field bag — catalog it at the camp table.` });
      fireTrigger("first_extract");
      fireTrigger("extract_mineralized_bone");
    } else if (ev.type === "damaged") {
      pushToast({ kind: "warn", title: `Fossil damaged — ${ev.fossil.bone}`, body: `Integrity down to ${ev.integrity}% (${conditionGrade(ev.integrity)}). Switch to the brush near bone.` });
    } else if (ev.type === "notice") {
      pushToast({ kind: "info", title: "Field note", body: ev.text });
      if (ev.text.includes("skeleton complete")) {
        if (ev.text.includes("Tyrannosaurus")) fireTrigger("complete_skeleton:tyrannosaurus-rex");
      }
    } else if (ev.type === "cataloged") {
      pushToast({ kind: "money", title: `Cataloged ${ev.count} specimen${ev.count > 1 ? "s" : ""}`, body: `+$${ev.money} credits · +${ev.research} research. Collection updated in the Museum panel.` });
    } else if (ev.type === "mineral") {
      pushToast({ kind: "money", title: `Mineral find — ${ev.name}`, body: `Sold to the survey for +$${ev.value}. ${ev.layer} layer.` });
      fireTrigger("find_mineral");
    }
    refreshSnap();
    void e;
  }, [pushToast, fireTrigger, refreshSnap]);

  const wireEngine = useCallback((engine: Engine) => {
    engine.onHud = (h) => {
      setHud(h);
      if (startedRef.current && h.layerName !== lastLayer.current) {
        lastLayer.current = h.layerName;
        fireTrigger(`enter_layer:${h.layerName.toLowerCase()}`);
      }
    };
    engine.onEvent = handleEvent;
    engine.onDialogueAdvance = () => advanceBeatRef.current();
    engine.onDirty = schedulePersist;
    engine.onContextLost = () => setCtxLost(true);
  }, [fireTrigger, handleEvent, schedulePersist]);

  // ---- engine boot (once the save query resolves) ----
  useEffect(() => {
    if (saveQuery.isPending || ready || !containerRef.current) return;
    let cancelled = false;
    let initial: SaveState = freshSave();
    let existed = false;
    if (QA_DIG && QA_SEED) { const s = Number(QA_SEED); if (Number.isFinite(s)) initial.seed = s; }
    // QA dig mode runs on a fresh in-memory save — the stored save is
    // deliberately NOT loaded for the dig sequence.
    const raw = QA_DIG ? null : (saveQuery.data?.state ?? (() => { try { return localStorage.getItem("breaking-ground-save"); } catch { return null; } })());
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as SaveState;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.dug) && parsed.fossils) { initial = { ...freshSave(), ...parsed }; existed = true; }
      } catch { /* corrupted save -> fresh */ }
    }
    setHasSave(existed);
    const engine = new Engine(containerRef.current, IS_TOUCH);
    if (QA_DIG) { engine.qaMode = true; engine.preserveBuffer = true; qaBag(); }
    engineRef.current = engine;
    wireEngine(engine);
    void (async () => {
      await engine.init(initial, (f) => { if (!cancelled) setBuildProgress(f); });
      if (cancelled) { engine.destroy(); return; }
      setSnap(JSON.parse(JSON.stringify(engine.save)) as SaveState);
      setLoadMs(Math.round(performance.now() - bootT0.current));
      setRendererInfo({ label: engine.rendererLabel, software: engine.softwareRenderer });
      setReady(true);
    })();
    return () => { cancelled = true; engine.destroy(); engineRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveQuery.isPending, saveQuery.data]);

  // periodic position autosave
  useEffect(() => {
    if (!ready) return;
    const t = window.setInterval(() => { if (startedRef.current) persist(); }, 15000);
    return () => window.clearInterval(t);
  }, [ready, persist]);

  // loading tips rotate while the site builds
  useEffect(() => {
    if (ready) return;
    const t = window.setInterval(() => setTipIdx((i) => (i + 1) % LOAD_TIPS.length), 3500);
    return () => window.clearInterval(t);
  }, [ready]);

  // Viewport shape is judged ONLY from live dimensions, re-checked on
  // resize + orientationchange (matchMedia/screen.orientation can lag or
  // never fire in in-app browsers).
  useEffect(() => {
    const update = () => setPortrait(window.innerHeight > window.innerWidth);
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("orientationchange", update); };
  }, []);

  // pause the game behind panels and the start screen
  useEffect(() => {
    if (QA_DIG) { engineRef.current?.setPaused(false); return; }
    engineRef.current?.setPaused(!started || panel !== "none" || !ready);
  }, [started, panel, ready]);

  // keep the engine's dialogue input mode in sync with the showing beat
  useEffect(() => {
    const e = engineRef.current;
    if (e) e.dialogueActive = !!beat;
  }, [beat, ready]);

  // ---- QA dig sequence (only under ?qa=dig) ----
  useEffect(() => {
    if (!QA_DIG || !ready || qaRan.current) return;
    qaRan.current = true;
    const e = engineRef.current;
    if (!e) return;
    const bag = qaBag();
    const samples: ReturnType<Engine["qaSample"]>[] = [];
    let persistence: { dugBefore: number; dugAfterReload: number; match: boolean } | null = null;
    const reasons: string[] = [];

    // QA waits ride the same rAF clock as the game loop (PERFORMANCE-
    // DOCTRINE: no interval-driven frame/gameplay work anywhere, tests
    // included — and rAF's hidden-tab pause is desired here too).
    const waitGameMs = (ms: number) => new Promise<void>((res) => {
      const start = e.gameTimeMs;
      const step = () => { if (e.gameTimeMs - start >= ms || e.destroyed) res(); else requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
    const waitUntil = (cond: () => boolean, timeoutMs: number) => new Promise<boolean>((res) => {
      const t0 = performance.now();
      const step = () => {
        if (cond()) res(true);
        else if (performance.now() - t0 > timeoutMs || e.destroyed) res(false);
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    // Settled = feet exactly on the column ground, sustained 0.3 game-seconds.
    const waitSettled = async () => {
      let since: number | null = null;
      const ok = await waitUntil(() => {
        if (Math.abs(e.qaFeetY() - e.qaGroundAt()) < 0.001) {
          if (since === null) since = e.gameTimeMs;
          return e.gameTimeMs - since >= 300;
        }
        since = null;
        return false;
      }, 20000);
      if (!ok) reasons.push("player did not settle on the column ground within 20s");
    };

    void (async () => {
      try {
        e.setPaused(false);
        e.teleportToPit();
        e.pitch = -1.45; // aimed at the voxel under the player
        e.tool = "shovel";
        await waitGameMs(120); // a few frames at the pit before digging
        for (let dig = 1; dig <= 3; dig++) {
          const dugBefore = e.save.dug.length;
          e.usingTool = true;
          const dugOk = await waitUntil(() => e.save.dug.length > dugBefore, 20000);
          e.usingTool = false;
          if (!dugOk) reasons.push(`dig ${dig}: no voxel removed within 20s`);
          await waitSettled();
          const s = e.qaSample(dig);
          samples.push(s);
          bag.samples = samples;
          try {
            const url = e.qaCanvas()?.toDataURL("image/png") ?? "";
            if (url) { bag.shots.push(url); setQaShots([...bag.shots]); }
          } catch { /* screenshot is best-effort; state sample is the verdict input */ }
          setQaText(JSON.stringify({ mode: "qa-dig", running: true, samples }, null, 2));
        }
        // Persistence check through the game's normal save path
        // (api.saveGame / api.loadSave — the same functions saveMut wraps).
        const dugListBefore = [...e.save.dug].sort((a, b) => a - b);
        e.syncPlayerToSave();
        await api.saveGame({ state: JSON.stringify(e.save) });
        const loaded = await api.loadSave({});
        let dugListAfter: number[] = [];
        try { dugListAfter = [...((JSON.parse(loaded.state ?? "{}") as SaveState).dug ?? [])].sort((a, b) => a - b); } catch { /* match stays false */ }
        persistence = {
          dugBefore: dugListBefore.length,
          dugAfterReload: dugListAfter.length,
          match: JSON.stringify(dugListBefore) === JSON.stringify(dugListAfter),
        };
      } catch (err) {
        bag.errors.push(err instanceof Error ? err.message : String(err));
      }
      for (const s of samples) {
        if (s.eyeCellSolid) reasons.push(`sample ${s.dig}: eye cell is solid`);
        if (s.feetY < s.groundAt - 0.01) reasons.push(`sample ${s.dig}: feetY ${s.feetY} below groundAt ${s.groundAt}`);
      }
      if (bag.errors.length) reasons.push(`${bag.errors.length} error(s) recorded`);
      if (persistence && !persistence.match) reasons.push("persistence mismatch after reload");
      if (!persistence) reasons.push("persistence check did not run");
      if (samples.length !== 3) reasons.push(`expected 3 samples, got ${samples.length}`);
      const verdict = reasons.length === 0 ? "QA-DIG: PASS" : "QA-DIG: FAIL";
      const readout = { mode: "qa-dig", samples, persistence, errors: [...bag.errors], verdict, reasons };
      bag.persistence = persistence;
      bag.verdict = verdict;
      bag.reasons = reasons;
      bag.done = true;
      setQaText(JSON.stringify(readout, null, 2));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Forced-landscape stage: on a touch device with a portrait-shaped
  // viewport (e.g. an in-app browser that never rotates), the whole stage —
  // canvas and HUD together — is presented sideways at landscape size, so
  // turning the phone puts the full landscape layout upright in front of
  // the player. No prompt, no gate: the stage is simply always landscape
  // unless the player opts into the tall layout in settings.
  const forcedLandscape = IS_TOUCH && portrait && !portraitLayout;

  // ---- mentor voice: play the displayed beat's recording, stop on dismiss ----
  const beatTrigger = beat?.beat.trigger ?? null;
  useEffect(() => {
    if (beatTrigger) voice.play(beatTrigger);
    else voice.stop();
  }, [beatTrigger]);
  useEffect(() => { if (panel !== "none") voice.stop(); }, [panel]);
  useEffect(() => { voice.setMuted(voiceMuted); try { localStorage.setItem("bg-voice-muted", voiceMuted ? "1" : "0"); } catch { /* noop */ } }, [voiceMuted]);
  useEffect(() => { voice.setVolume(voiceVolume); try { localStorage.setItem("bg-voice-vol", String(voiceVolume)); } catch { /* noop */ } }, [voiceVolume]);
  useEffect(() => { try { localStorage.setItem("bg-portrait-layout", portraitLayout ? "1" : "0"); } catch { /* noop */ } }, [portraitLayout]);

  const beginPlay = useCallback(() => {
    startedRef.current = true;
    setStarted(true);
    lastLayer.current = "";
    fireTrigger("welcome");
  }, [fireTrigger]);

  const startGame = (fresh: boolean) => {
    const e = engineRef.current;
    if (!e) return;
    e.audio.ensure();
    if (fresh) {
      resetMut.mutate();
      try { localStorage.removeItem("breaking-ground-save"); } catch { /* noop */ }
      e.destroy();
      const engine = new Engine(containerRef.current!, IS_TOUCH);
      engineRef.current = engine;
      wireEngine(engine);
      setReady(false);
      setBuildProgress(0);
      const fs = freshSave();
      void (async () => {
        await engine.init(fs, (f) => setBuildProgress(f));
        setSnap(JSON.parse(JSON.stringify(fs)) as SaveState);
        setHasSave(false);
        setRendererInfo({ label: engine.rendererLabel, software: engine.softwareRenderer });
        setReady(true);
        beginPlay();
      })();
      return;
    }
    beginPlay();
  };

  // ---- desktop mouse controls ----
  useEffect(() => {
    if (!ready) return;
    const el = containerRef.current;
    if (!el) return;
    const canvas = () => el.querySelector("canvas");
    const onMove = (ev: MouseEvent) => {
      if (document.pointerLockElement && engineRef.current) engineRef.current.look(ev.movementX, ev.movementY);
    };
    const onDown = (ev: MouseEvent) => {
      if (!startedRef.current || panelRef.current !== "none") return;
      // A mentor beat is showing: any click advances the dialogue and
      // does nothing else — no lock request, no tool use, no precision.
      if (beatRef.current) {
        const e = engineRef.current;
        if (e) e.usingTool = false;
        advanceBeatRef.current();
        return;
      }
      const e = engineRef.current; if (!e) return;
      e.audio.ensure();
      if (!IS_TOUCH && document.pointerLockElement !== canvas()) { canvas()?.requestPointerLock(); return; }
      if (ev.button === 0) e.usingTool = true;
      if (ev.button === 2) { e.setPrecision(true); setPrecisionOn(true); }
    };
    const onUp = (ev: MouseEvent) => {
      const e = engineRef.current; if (!e) return;
      if (ev.button === 0) e.usingTool = false;
      if (ev.button === 2) { e.setPrecision(false); setPrecisionOn(false); }
    };
    const onCtx = (ev: Event) => ev.preventDefault();
    const onLock = () => {
      if (!document.pointerLockElement && startedRef.current && !IS_TOUCH && panelRef.current === "none") setPanel("pause");
    };
    const onKey = (ev: KeyboardEvent) => {
      if (!startedRef.current) return;
      if (ev.code === "Tab") { ev.preventDefault(); togglePanel("inventory"); }
      if (ev.code === "KeyJ") togglePanel("journal");
      if (ev.code === "KeyM") togglePanel("map");
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("keydown", onKey);
    el.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    el.addEventListener("contextmenu", onCtx);
    document.addEventListener("pointerlockchange", onLock);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("keydown", onKey);
      el.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      el.removeEventListener("contextmenu", onCtx);
      document.removeEventListener("pointerlockchange", onLock);
    };
  }, [ready]);

  // ---- touch look-drag on the canvas container ----
  const lookPointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const onLookDown = (ev: React.PointerEvent) => {
    if (!IS_TOUCH || !started || panel !== "none") return;
    if ((ev.target as HTMLElement).closest("button, [data-ui]")) return;
    lookPointer.current = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
  };
  const onLookMove = (ev: React.PointerEvent) => {
    const lp = lookPointer.current;
    if (!lp || lp.id !== ev.pointerId) return;
    const dx = ev.clientX - lp.x, dy = ev.clientY - lp.y;
    // In the sideways stage, screen-space drag deltas are remapped through
    // the 90° stage rotation so looking tracks the finger exactly.
    if (forcedLandscape) engineRef.current?.look(dy * 2.4, -dx * 2.4);
    else engineRef.current?.look(dx * 2.4, dy * 2.4);
    lp.x = ev.clientX; lp.y = ev.clientY;
  };
  const onLookUp = (ev: React.PointerEvent) => { if (lookPointer.current?.id === ev.pointerId) lookPointer.current = null; };

  // ---- joystick ----
  const joyRef = useRef<HTMLDivElement>(null);
  const joyPointer = useRef<number | null>(null);
  const joyMove = (ev: React.PointerEvent) => {
    const base = joyRef.current; if (!base) return;
    const r = base.getBoundingClientRect();
    let dx = (ev.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (ev.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    // Same rotation remap as look-drag: the stick vector is measured in
    // screen axes (getBoundingClientRect is transform-aware) and converted
    // into stage axes so the player moves where the knob points.
    if (forcedLandscape) engineRef.current?.setMove(dy, -dx, sprintOn);
    else engineRef.current?.setMove(dx, dy, sprintOn);
  };

  const eng = () => engineRef.current;
  // Closing a panel never re-locks directly: pointer lock is re-acquired
  // only on the next in-game canvas mousedown (see onDown above).
  const closePanel = () => { setPanel("none"); };
  const openPanel = (p: Panel) => { setPanel(p); refreshSnap(); if (document.pointerLockElement) document.exitPointerLock(); };
  const togglePanel = (p: Panel) => { if (panelRef.current === p) closePanel(); else openPanel(p); };

  const money = snap?.money ?? 0;
  const research = snap?.research ?? 0;
  const hudDim = hud?.digging ? "opacity-30" : "opacity-100";

  return (
    <div className="fixed inset-0 overflow-hidden bg-[var(--bg)] text-[var(--text)] select-none">
      <div
        className={forcedLandscape ? "absolute" : "relative h-full w-full"}
        style={forcedLandscape
          ? { width: "100dvh", height: "100dvw", left: "50%", top: "50%", transform: "translate(-50%, -50%) rotate(90deg)" }
          : { height: "100dvh" }}
      >
        {/* 3D viewport */}
        <div
          ref={containerRef}
          className="absolute inset-0"
          onPointerDown={onLookDown}
          onPointerMove={onLookMove}
          onPointerUp={onLookUp}
          onPointerCancel={onLookUp}
        />

        {/* ---------- loading screen ---------- */}
        {!ready && (
          <div data-ui className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-[var(--bg)] px-6 text-center">
            <h1 className="font-display text-5xl font-bold tracking-wide">BREAKING GROUND</h1>
            <div className="w-[min(82vw,430px)]">
              <div className="h-2.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Building the dig site" aria-valuenow={Math.round(buildProgress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-[var(--accent)] transition-all duration-300" style={{ width: `${Math.round(buildProgress * 100)}%` }} />
              </div>
              <div className="mt-2 text-sm text-[var(--dim)]">
                {saveQuery.isPending ? "Loading your save…" : `Building the dig site… ${Math.round(buildProgress * 100)}%`}
              </div>
            </div>
            <p className="max-w-md text-sm text-[var(--dim)]">{LOAD_TIPS[tipIdx]}</p>
          </div>
        )}

        {/* ---------- HUD: fixed zones, nothing overlaps ---------- */}
        {started && panel === "none" && (
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col">
            {/* top row: status chip | depth+layer | menu */}
            <div
              className={`grid grid-cols-[1fr_auto_1fr] items-start gap-2 pt-safe transition-opacity duration-500 ${hudDim}`}
              style={{ paddingLeft: "max(12px, env(safe-area-inset-left))", paddingRight: "max(12px, env(safe-area-inset-right))" }}
            >
              <div data-ui className="pointer-events-auto justify-self-start">
                <div className="rounded-md bg-black/55 px-3 py-2 backdrop-blur-sm">
                  <div className="text-sm font-semibold whitespace-nowrap">
                    ${money.toLocaleString()} credits · {research} research · bag {snap?.bag.length ?? 0}
                  </div>
                  {hud && (
                    <div className="text-xs whitespace-nowrap text-[var(--dim)]">
                      {TOOLS.find((t) => t.id === hud.tool)?.name} — condition {hud.durability}%
                      {hud.tool === "drill" ? ` · battery ${hud.battery}%` : ""}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-col items-center gap-1 justify-self-center">
                <div className="rounded-md bg-black/55 px-3 py-1.5 text-center whitespace-nowrap backdrop-blur-sm">
                  <span className="font-display text-lg leading-5">{hud ? `${hud.depth.toFixed(1)} m` : "0.0 m"}</span>
                  <span className="text-sm text-[var(--dim)]"> · {hud?.layerName ?? "Surface"}</span>
                </div>
                {debugOn && hud?.stats && (
                  <div className="rounded bg-black/70 px-2 py-1 text-[11px] whitespace-nowrap text-[var(--dim)]">
                    draws {hud.stats.calls} · tris {hud.stats.tris.toLocaleString()} · {hud.stats.frameMs} ms · {hud.fps} fps · chunks {hud.stats.chunksVis}/{hud.stats.chunksTotal}
                  </div>
                )}
              </div>
              <div data-ui className="pointer-events-auto flex gap-1.5 justify-self-end">
                {([["inventory", "Bag"], ["journal", "Journal"], ["museum", "Museum"], ["shop", "Shop"], ["map", "Site"], ["pause", "II"]] as [Panel, string][]).map(([p, label]) => (
                  <button key={p} type="button" aria-label={p === "pause" ? "Pause" : label} className="game-btn h-10 min-w-10 px-2 text-[13px]" onClick={() => openPanel(p)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* middle: crosshair, fossil readout beside it, toasts at left edge */}
            <div className="relative flex-1">
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
                <div className={`h-2.5 w-2.5 rounded-full border-2 ${hud?.targetFossil ? "border-[#e9e0c9] bg-[#e9e0c9]/40" : "border-white/70"}`} />
              </div>
              {hud?.targetFossil && (
                <div className="absolute top-1/2 left-1/2 w-44 -translate-y-1/2 rounded-md bg-black/55 px-3 py-2 backdrop-blur-sm" style={{ marginLeft: 22 }}>
                  <div className="text-sm font-semibold">{hud.targetFossil.bone} — {hud.targetFossil.species}</div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded bg-white/15">
                    <div className="h-full bg-[#e9e0c9]" style={{ width: `${Math.round(hud.targetFossil.exposure * 100)}%` }} />
                  </div>
                  <div className="mt-1 text-xs text-[var(--dim)]">
                    Exposed {Math.round(hud.targetFossil.exposure * 100)}% · integrity {Math.round(hud.targetFossil.integrity)}% ({conditionGrade(hud.targetFossil.integrity)})
                    {hud.targetFossil.ready ? " · READY TO EXTRACT" : " · brush to 90%"}
                  </div>
                </div>
              )}
              <div data-ui className={`pointer-events-none absolute top-1/2 left-3 flex w-[min(76vw,320px)] -translate-y-1/2 flex-col gap-2 transition-opacity duration-500 ${hudDim}`}>
                {toasts.map((t) => (
                  <div key={t.id} className={`rounded-md border-l-4 bg-black/70 px-3 py-2 backdrop-blur-sm ${t.kind === "warn" ? "border-red-400" : t.kind === "money" ? "border-emerald-400" : t.kind === "discovery" ? "border-[#e9e0c9]" : "border-[var(--accent)]"}`}>
                    <div className="text-sm font-semibold">{t.title}</div>
                    <div className="text-xs text-[var(--dim)]">{t.body}</div>
                  </div>
                ))}
              </div>
              {/* Marlowe arrives as a codec call (portrait + frequency +
                  her recorded voice, which the beat effect above plays)
                  — never as a figure in the scene. Anchored to the
                  bottom of the middle zone, above the prompt strip. */}
              {beat && (
                <div data-ui className="pointer-events-auto absolute bottom-3 left-1/2 z-30 w-[min(94vw,600px)] -translate-x-1/2">
                  <CodecPanel
                    subject={beat.beat.title}
                    line={beat.beat.lines[beat.line]!}
                    learned={beat.line + 1 >= beat.beat.lines.length ? beat.beat.learned : null}
                    progress={`${beat.line + 1}/${beat.beat.lines.length}`}
                    last={beat.line + 1 >= beat.beat.lines.length}
                    onAdvance={advanceBeat}
                    onSkip={() => { beatQueue.current = []; setBeat(null); }}
                  />
                </div>
              )}
            </div>

            {/* bottom row: joystick | dialogue strip + tool bar | action cluster */}
            <div
              className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 pb-safe"
              style={{ paddingLeft: "max(12px, env(safe-area-inset-left))", paddingRight: "max(12px, env(safe-area-inset-right))" }}
            >
              <div className="justify-self-start">
                {IS_TOUCH ? (
                  <div
                    ref={joyRef}
                    data-ui
                    aria-label="Movement joystick"
                    className="pointer-events-auto h-28 w-28 rounded-full border border-white/25 bg-black/30 backdrop-blur-sm"
                    style={{ touchAction: "none" }}
                    onPointerDown={(ev) => { joyPointer.current = ev.pointerId; (ev.target as HTMLElement).setPointerCapture(ev.pointerId); joyMove(ev); }}
                    onPointerMove={(ev) => { if (joyPointer.current === ev.pointerId) joyMove(ev); }}
                    onPointerUp={() => { joyPointer.current = null; eng()?.setMove(0, 0, sprintOn); }}
                    onPointerCancel={() => { joyPointer.current = null; eng()?.setMove(0, 0, sprintOn); }}
                  >
                    <div className="relative top-1/2 left-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/25" />
                  </div>
                ) : (
                  <div className="pointer-events-none max-w-[230px] pb-1 text-[11px] leading-snug text-white/60">
                    WASD move · mouse look · hold LMB dig · RMB precision · E interact · F lamp · Tab bag · J journal
                  </div>
                )}
              </div>

              <div className="flex w-[min(94vw,600px)] flex-col items-center gap-2 justify-self-center">
                {/* prompt strip: space is always reserved, lines never jump
                    or slide under controls. Mentor beats no longer render
                    here — they arrive as the codec call above. */}
                <div data-ui className="pointer-events-auto flex h-24 w-full items-stretch gap-2 overflow-hidden rounded-md border border-[var(--border)] bg-[#1d1710]/92 px-3 py-2 backdrop-blur">
                  <div className="flex flex-1 items-center justify-center text-center">
                    {hud?.prompt && <p className="text-[13px] text-[var(--dim)]">{hud.prompt}</p>}
                  </div>
                </div>
                {/* tool bar */}
                <div data-ui className="pointer-events-auto flex gap-1.5">
                  {TOOLS.map((t) => {
                    const locked = t.id === "drill" && !(snap?.upgrades.includes("drill"));
                    const active = hud?.tool === t.id;
                    return (
                      <button key={t.id} type="button" aria-label={`Select ${t.name}`}
                        className={`game-btn h-12 w-12 flex-col px-1 text-[10px] leading-tight sm:h-14 sm:w-16 sm:text-[11px] ${active ? "on" : ""} ${locked ? "opacity-45" : ""}`}
                        onClick={() => eng()?.selectTool(t.id)}>
                        <span className="font-display text-base leading-4">{t.key}</span>
                        <span>{t.name.replace("Excavation ", "").replace("Geological ", "").replace("Hand ", "")}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="justify-self-end">
                {IS_TOUCH && (
                  <div data-ui className="pointer-events-auto flex items-end gap-2">
                    <div className="flex flex-col gap-1.5">
                      <div className="flex gap-1.5">
                        <button type="button" aria-label="Jump" className="game-btn h-11 w-11 text-[11px]" onClick={() => eng()?.jump()}>Jump</button>
                        <button type="button" aria-label="Toggle flashlight" className={`game-btn h-11 w-11 text-[11px] ${hud?.flashlight ? "on" : ""}`} onClick={() => eng()?.toggleFlashlight()}>Lamp</button>
                        <button type="button" aria-label="Toggle sprint" className={`game-btn h-11 w-11 text-[11px] ${sprintOn ? "on" : ""}`} onClick={() => setSprintOn((s) => !s)}>Run</button>
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button type="button" aria-label="Precision mode" className={`game-btn h-11 px-3 text-[11px] ${precisionOn ? "on" : ""}`}
                          onClick={() => { const v = !precisionOn; setPrecisionOn(v); eng()?.setPrecision(v); }}>Precise</button>
                        <button type="button" aria-label="Interact" className="game-btn h-11 px-4 text-[13px]" onClick={() => eng()?.interact()}>Interact</button>
                      </div>
                    </div>
                    <button type="button" aria-label="Use tool — dig"
                      className="game-btn h-[76px] w-[76px] shrink-0 text-lg"
                      onPointerDown={(ev) => { ev.preventDefault(); const e = eng(); if (e) { e.audio.ensure(); e.usingTool = true; } }}
                      onPointerUp={() => { const e = eng(); if (e) e.usingTool = false; }}
                      onPointerCancel={() => { const e = eng(); if (e) e.usingTool = false; }}
                      onPointerLeave={() => { const e = eng(); if (e) e.usingTool = false; }}>
                      DIG
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------- panels: full-screen overlays, game paused behind ---------- */}
        {started && panel !== "none" && (
          <div data-ui className="absolute inset-0 z-40 bg-[var(--surface)]">
            <div className="mx-auto flex h-full w-full max-w-3xl flex-col px-4 pt-safe pb-safe">
              <div className="flex items-center justify-between border-b border-[var(--border)] py-3">
                <h2 className="font-display text-2xl tracking-wide">
                  {panel === "inventory" ? "FIELD BAG & SPECIMENS" : panel === "journal" ? "JOURNAL & FIELD NOTES" : panel === "museum" ? "MUSEUM — SKELETON RECONSTRUCTION" : panel === "shop" ? "EQUIPMENT & UPGRADES" : panel === "map" ? "SITE & STRATA" : "PAUSED"}
                </h2>
                <button type="button" aria-label="Close panel" className="game-btn h-10 w-10 text-lg" onClick={closePanel}>✕</button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto py-3">
                {panel === "inventory" && snap && (
                  <>
                    <h3 className="font-display text-lg">In your bag — catalog at the camp table ({snap.bag.length})</h3>
                    {snap.bag.length === 0 && <p className="text-sm text-[var(--dim)]">Empty. Extract a fully exposed fossil (brush to 90%) and it lands here.</p>}
                    {snap.bag.map((s) => (
                      <div key={s.fossilId} className="mt-2 rounded border border-[var(--border)] px-3 py-2">
                        <div className="font-semibold">{s.bone} — {s.species}</div>
                        <div className="text-sm text-[var(--dim)]">{s.age} · found {s.depth} m down · condition {s.integrity}% ({conditionGrade(s.integrity)}) · worth ${s.value} + {s.research} research</div>
                        <div className="text-sm text-[var(--dim)]">{s.notes}</div>
                      </div>
                    ))}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" className="game-btn h-11 px-4" aria-label="Go to camp" onClick={() => { eng()?.teleportToCamp(); closePanel(); }}>Walk to camp (fast-travel)</button>
                      <button type="button" className="game-btn h-11 px-4" aria-label="Catalog bag at camp table" onClick={() => { const e = eng(); if (e) { e.teleportToCamp(); e.catalogAtCamp(); refreshSnap(); } }}>Catalog bag now</button>
                    </div>
                    <h3 className="mt-5 font-display text-lg">Cataloged collection ({snap.collection.length})</h3>
                    {snap.collection.map((s) => (
                      <div key={s.fossilId} className="mt-1 text-sm text-[var(--dim)]">{s.bone} — {s.species} · {s.integrity}% ({conditionGrade(s.integrity)}) · ${s.value}</div>
                    ))}
                  </>
                )}
                {panel === "journal" && snap && (
                  <>
                    <h3 className="font-display text-lg">Discoveries ({Object.values(snap.fossils).filter((f) => f.discovered).length})</h3>
                    {eng()?.fossils.filter((f) => snap.fossils[f.id]?.discovered).map((f) => {
                      const st = snap.fossils[f.id]!;
                      return (
                        <div key={f.id} className="mt-2 rounded border border-[var(--border)] px-3 py-2">
                          <div className="font-semibold">{f.bone} — {f.species} {st.extracted ? "· extracted" : `· exposed ${Math.round(st.exposure * 100)}%`}</div>
                          <div className="text-sm text-[var(--dim)]">{f.age} · {LAYERS[Math.min(5, Math.floor(f.gy / 2))]?.name} layer, {f.gy + 1} m · integrity {Math.round(st.integrity)}% ({conditionGrade(st.integrity)}) · fragility {f.fragility}/10</div>
                          <div className="text-sm text-[var(--dim)]">{f.notes}</div>
                        </div>
                      );
                    })}
                    {Object.values(snap.fossils).every((f) => !f.discovered) && <p className="text-sm text-[var(--dim)]">Nothing yet. Dig — when a strike sounds hollow, you've found bone.</p>}
                    <h3 className="mt-5 font-display text-lg">Field Notes — what the ground has taught you ({snap.fieldNotes?.length ?? 0}/{FIELD_NOTES.length})</h3>
                    {["Layers", "Fossilization", "Mineralization", "Species"].map((topic) => (
                      <div key={topic}>
                        <h4 className="mt-3 font-display text-base text-[#e9c46a]">{topic}</h4>
                        {(snap.fieldNotes ?? []).filter((n) => n.topic === topic).map((n) => (
                          <details key={n.title} className="mt-1 rounded border border-[var(--border)] px-3 py-2">
                            <summary className="cursor-pointer font-semibold">{n.title}</summary>
                            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{n.body}</p>
                          </details>
                        ))}
                        {(snap.fieldNotes ?? []).filter((n) => n.topic === topic).length === 0 && <p className="text-sm text-[var(--dim)]">Nothing filed yet — keep digging.</p>}
                      </div>
                    ))}
                  </>
                )}
                {panel === "museum" && snap && (
                  <>
                    {Object.entries(SPECIES_TOTALS).map(([species, total]) => {
                      const owned = snap.collection.filter((c) => c.species === species);
                      const pct = Math.round((owned.length / total) * 100);
                      const avg = owned.length ? Math.round(owned.reduce((a, c) => a + c.integrity, 0) / owned.length) : 0;
                      return (
                        <div key={species} className="mt-3">
                          <div className="flex justify-between text-sm"><span className="font-semibold">{species}</span><span>{owned.length}/{total} bones · {pct}%{owned.length ? ` · avg condition ${avg}%${avg >= 85 && owned.length >= total ? " · MUSEUM-GRADE" : ""}` : ""}</span></div>
                          <div className="mt-1 h-2.5 overflow-hidden rounded bg-white/10"><div className="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} /></div>
                          <div className="text-xs text-[var(--dim)]">{owned.map((c) => c.bone).join(" · ") || "No bones cataloged yet."}</div>
                        </div>
                      );
                    })}
                    <p className="mt-4 text-sm text-[var(--dim)]">Complete a skeleton to earn its set research bonus. A set cataloged at 85%+ average condition earns the museum-grade credit bonus (+25%).</p>
                  </>
                )}
                {panel === "shop" && snap && (
                  <>
                    <p className="text-sm">Balance: <strong>${money.toLocaleString()}</strong> · {research} research</p>
                    {UPGRADES.map((u) => {
                      const owned = snap.upgrades.includes(u.id);
                      return (
                        <div key={u.id} className="mt-2 flex items-center justify-between gap-3 rounded border border-[var(--border)] px-3 py-2">
                          <div><div className="font-semibold">{u.name} — ${u.cost}</div><div className="text-sm text-[var(--dim)]">{u.blurb}</div></div>
                          <button type="button" aria-label={`Buy ${u.name}`} disabled={owned || money < u.cost} className="game-btn h-11 shrink-0 px-4 disabled:opacity-40"
                            onClick={() => { if (eng()?.buyUpgrade(u.id, u.cost)) pushToast({ kind: "money", title: `Purchased — ${u.name}`, body: u.blurb }); refreshSnap(); }}>
                            {owned ? "Owned" : money < u.cost ? "Need $" : "Buy"}
                          </button>
                        </div>
                      );
                    })}
                    <div className="mt-2 flex items-center justify-between gap-3 rounded border border-[var(--border)] px-3 py-2">
                      <div><div className="font-semibold">Repair all tools — ${REPAIR_COST}</div><div className="text-sm text-[var(--dim)]">Restore every tool to 100% condition. Current: {Object.entries(snap.durability).map(([k, v]) => `${k} ${Math.round(v)}%`).join(" · ")}</div></div>
                      <button type="button" aria-label="Repair all tools" disabled={money < REPAIR_COST} className="game-btn h-11 shrink-0 px-4 disabled:opacity-40"
                        onClick={() => { if (eng()?.repairAll(REPAIR_COST)) pushToast({ kind: "info", title: "Tools repaired", body: "All tools back to 100% condition." }); refreshSnap(); }}>Repair</button>
                    </div>
                    <h3 className="mt-4 font-display text-lg">Tool stats</h3>
                    {TOOLS.map((t) => (
                      <div key={t.id} className="mt-1 text-sm text-[var(--dim)]"><strong className="text-[var(--text)]">{t.name}</strong> — power {t.power}{snap.upgrades.includes("reinforced") ? " (+35%)" : ""} · {t.blurb}</div>
                    ))}
                  </>
                )}
                {panel === "map" && (
                  <>
                    <p className="text-sm text-[var(--dim)]">Camp and the research table sit north of the gridded dig field. You are {hud ? `${hud.depth.toFixed(1)} m` : "0 m"} down, in the {hud?.layerName ?? "Topsoil"}. Deeper is always older on this site — the column below follows the law of superposition with no exceptions.</p>
                    <h3 className="mt-3 font-display text-lg">Stratigraphy — deeper is older</h3>
                    {LAYERS.map((l, i) => (
                      <div key={l.name} className="mt-1 flex items-center gap-3">
                        <div className="h-6 w-10 shrink-0 rounded-sm" style={{ background: `#${l.color.toString(16).padStart(6, "0")}` }} />
                        <div className="text-sm"><strong>{l.name}</strong> · {l.depthLabel} · {l.ageLabel} · {l.formation} · {LAYER_FAUNA[i]}</div>
                      </div>
                    ))}
                    <p className="mt-3 text-sm text-[var(--dim)]">Between the limestone and the deep deposits lies the site's major unconformity: roughly 60 million years of rock are missing at that single surface, which is why the animals below it belong to a completely different world.</p>
                    <div className="mt-3 flex gap-2">
                      <button type="button" className="game-btn h-11 px-4" aria-label="Go to dig field" onClick={() => { eng()?.teleportToPit(); closePanel(); }}>Go to dig field</button>
                      <button type="button" className="game-btn h-11 px-4" aria-label="Go to camp" onClick={() => { eng()?.teleportToCamp(); closePanel(); }}>Go to camp</button>
                    </div>
                  </>
                )}
                {panel === "pause" && snap && (
                  <>
                    <p className="text-sm text-[var(--dim)]">Progress autosaves as you dig. {hasSave ? "A saved game was loaded at launch." : ""}</p>
                    <label className="mt-3 block text-sm" htmlFor="quality">Graphics quality</label>
                    <select id="quality" className="mt-1 h-11 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2" value={snap.quality}
                      onChange={(ev) => { eng()?.applyQuality(ev.target.value); schedulePersist(); refreshSnap(); }}>
                      <option value="auto">Auto (adaptive — recommended)</option>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="ultra">Ultra</option>
                    </select>
                    {rendererInfo && (rendererInfo.software ? (
                      <p className="mt-2 rounded border border-[#8a6d2f] bg-[#2a2113] px-3 py-2 text-sm text-[#e9c46a]">
                        Software rendering (CPU) — {rendererInfo.label}. No GPU acceleration was available on this device/browser, so graphics quality is capped to keep the game playable. Frame times here are CPU timings, not GPU performance.
                      </p>
                    ) : (
                      <p className="mt-2 text-sm text-[var(--dim)]">Renderer: {rendererInfo.label} · WebGL2, GPU accelerated.</p>
                    ))}
                    <div className="mt-4 flex items-center justify-between gap-3 rounded border border-[var(--border)] px-3 py-2">
                      <div><div className="font-semibold">Mentor voice — Dr. Marlowe</div><div className="text-sm text-[var(--dim)]">Recorded lines play with the dialogue. Beats without a recording show as text only.</div></div>
                      <button type="button" aria-label="Toggle mentor voice mute" className="game-btn h-11 shrink-0 px-4" onClick={() => setVoiceMuted((m) => !m)}>{voiceMuted ? "Unmute" : "Mute"}</button>
                    </div>
                    <label className="mt-3 block text-sm" htmlFor="voice-volume">Voice volume</label>
                    <input id="voice-volume" aria-label="Mentor voice volume" type="range" min={0} max={1} step={0.05} value={voiceVolume} className="mt-1 w-full"
                      onChange={(ev) => setVoiceVolume(Number(ev.target.value))} />
                    <div className="mt-2 flex items-center justify-between gap-3 rounded border border-[var(--border)] px-3 py-2">
                      <div><div className="font-semibold">Performance readout</div><div className="text-sm text-[var(--dim)]">Draw calls, triangles, frame time and visible chunks, shown under the depth readout.</div></div>
                      <button type="button" aria-label="Toggle performance readout" className="game-btn h-11 shrink-0 px-4" onClick={() => setDebugOn((d) => !d)}>{debugOn ? "On" : "Off"}</button>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-3 rounded border border-[var(--border)] px-3 py-2">
                      <div><div className="font-semibold">Portrait layout</div><div className="text-sm text-[var(--dim)]">Use the tall layout on this phone instead of the wide one.</div></div>
                      <button type="button" aria-label="Toggle portrait layout" className="game-btn h-11 shrink-0 px-4" onClick={() => setPortraitLayout((v) => !v)}>{portraitLayout ? "On" : "Off"}</button>
                    </div>
                    <div className="mt-4 grid gap-2 text-sm">
                      <button type="button" className="game-btn h-11 px-4" aria-label="Save game now" onClick={() => { persist(); pushToast({ kind: "info", title: "Saved", body: "Terrain, fossils, bag, money and upgrades are stored." }); }}>Save now</button>
                      <button type="button" className="game-btn h-11 px-4" aria-label="Resume game" onClick={closePanel}>Resume</button>
                      {!confirmReset ? (
                        <button type="button" className="game-btn h-11 px-4" aria-label="New game" onClick={() => setConfirmReset(true)}>New game (reset world)</button>
                      ) : (
                        <div className="rounded border border-red-400/60 px-3 py-2">
                          <p className="text-sm">Wipe this world — terrain, fossils, money, everything — and start fresh?</p>
                          <div className="mt-2 flex gap-2">
                            <button type="button" className="game-btn h-11 px-4" aria-label="Confirm new game" onClick={() => { setConfirmReset(false); setPanel("none"); startGame(true); }}>Yes, start fresh</button>
                            <button type="button" className="game-btn h-11 px-4" aria-label="Cancel new game" onClick={() => setConfirmReset(false)}>Cancel</button>
                          </div>
                        </div>
                      )}
                    </div>
                    <h3 className="mt-4 font-display text-lg">Controls</h3>
                    <p className="text-sm leading-relaxed text-[var(--dim)]">
                      Desktop: WASD move · mouse look (pointer lock) · hold left mouse to dig · right mouse precision · E interact · F flashlight · Shift sprint · Space jump · 1–5 tools · Tab bag · J journal · M site map.<br />
                      Phone (landscape): left joystick to move · drag to look · DIG button to dig · Interact / Jump / Run / Lamp / Precise buttons · tap the tool bar and top buttons for panels.
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------- graphics context lost ---------- */}
        {ctxLost && (
          <div data-ui className="absolute inset-0 z-[70] flex flex-col items-center justify-center gap-4 bg-[var(--bg)] px-8 text-center">
            <h2 className="font-display text-3xl tracking-wide">The view was interrupted</h2>
            <p className="max-w-sm text-[15px] text-[var(--dim)]">Your phone's graphics context was reset (this can happen under memory pressure). Your dig is saved — reload to keep digging.</p>
            <button type="button" className="game-btn on h-12 px-6 text-base" aria-label="Reload the game" onClick={() => window.location.reload()}>Reload the game</button>
          </div>
        )}

        {/* ---------- QA dig readout (?qa=dig only) ---------- */}
        {QA_DIG && (
          <div data-ui className="absolute inset-0 z-[80] overflow-y-auto bg-black/85 p-4">
            <pre id="qa-readout" className="whitespace-pre-wrap text-left text-[13px] leading-snug text-[#b6f2b6]">{qaText ?? "QA-DIG: RUNNING"}</pre>
            <div className="mt-3 flex flex-wrap gap-2">
              {qaShots.map((src, i) => (
                <img key={i} src={src} alt={`QA dig sample ${i + 1}`} width={320} />
              ))}
            </div>
          </div>
        )}

        {/* ---------- start screen ---------- */}
        {ready && !started && !QA_DIG && (
          <div data-ui className="absolute inset-0 z-50 flex items-end justify-center bg-gradient-to-t from-black/85 via-black/35 to-transparent p-4 pb-safe sm:items-center">
            <div className="w-full max-w-xl rounded-lg border border-[var(--border)] bg-[#1d1710]/94 p-5 backdrop-blur">
              <h1 className="font-display text-5xl font-bold tracking-wide">BREAKING GROUND</h1>
              <p className="mt-1 text-[15px] text-[var(--dim)]">
                First-person fossil excavation. Dig real holes in layered earth, hear the strike turn hollow over bone,
                brush it clean without cracking it, and carry it back to Dr. Marlowe's camp table.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-[var(--dim)]">
                <span>1 · Dig the gridded field</span><span>2 · Brush fossils to 90%</span>
                <span>3 · Extract &amp; bag them</span><span>4 · Catalog at camp, earn &amp; upgrade</span>
              </div>
              <p className="mt-3 text-sm text-[var(--dim)]">
                {IS_TOUCH ? "Touch: joystick moves, drag looks, DIG digs." : "Desktop: WASD + mouse (pointer lock), hold click to dig. Also fully playable with touch controls."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="game-btn on h-13 px-7 text-lg" style={{ minHeight: 52 }} aria-label={hasSave ? "Continue digging" : "Start digging"} onClick={() => startGame(false)}>
                  {hasSave ? "Continue digging" : "Start digging"}
                </button>
                {hasSave && (
                  <button type="button" className="game-btn h-13 px-5 text-base" style={{ minHeight: 52 }} aria-label="Start a new game" onClick={() => setConfirmReset(true)}>
                    New game
                  </button>
                )}
              </div>
              {confirmReset && !started && (
                <div className="mt-3 rounded border border-red-400/60 px-3 py-2">
                  <p className="text-sm">Wipe the saved world and start fresh?</p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" className="game-btn h-11 px-4" aria-label="Confirm new game" onClick={() => { setConfirmReset(false); startGame(true); }}>Yes, start fresh</button>
                    <button type="button" className="game-btn h-11 px-4" aria-label="Cancel new game" onClick={() => setConfirmReset(false)}>Cancel</button>
                  </div>
                </div>
              )}
              <p className="mt-3 text-xs text-[var(--dim)]">
                84 bones from six articulated skeletons, every one in its own era's rock: the Hell Creek trio (T. rex, Triceratops, Ankylosaurus) in the channel sandstone, Velociraptor in the desert shale, marine fossils only in the seaway limestone, and Stegosaurus with Brachiosaurus in the deep Morrison — the oldest world on the site, across a 60-million-year unconformity. Progress autosaves.
                {loadMs != null ? ` Site built in ${(loadMs / 1000).toFixed(1)}s.` : ""}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
