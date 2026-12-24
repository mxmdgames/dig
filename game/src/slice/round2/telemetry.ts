/** (D) Protocol events. No dependencies on the game, so the cube build can use it too. */
import { createStore, set, del, entries } from 'idb-keyval';

type Stage = 'prospect' | 'grid' | 'dig' | 'jacket' | 'prep' | 'museum';
type None = Record<string, never>;
export interface Events {
  session_start: { device_class: string; screen: string; input: string };
  session_end: { device_class: string; screen: string; input: string; reason: string };
  first_control: { load_ms: number };
  stage_start: { stage: Stage };
  stage_complete: { stage: Stage; duration_ms: number };
  progress: { kind: 'float_found' | 'grid_cell' | 'exposure_step' | 'jacket_step' | 'prep_step'; value: string | number };
  heartbeat: { cell: string; tool: string; input_active: boolean; visible: boolean };
  stall_start: { stage: Stage | null; objective_id: string };
  stall_end: { stage: Stage | null; objective_id: string };
  objective_shown: { id: string };
  show_me: { id: string };
  journal_open: { id: string };
  cutscene_start: { id: string };
  cutscene_end: { id: string; skipped: boolean; seconds_watched: number };
  tool_change: { tool: string };
  invalid_action: { tool: string; reason: string };
  damage: { bone_id: string; tool: string; amount: number };
  interpretation: { question_id: string; choice: string; correct: boolean };
  marlowe_line: { line_id: string; interrupted: boolean };
  save_export: { success: boolean; error_code: string | null };
  save_import: { success: boolean; error_code: string | null };
  perf: { median_ms: number; p95_ms: number; memory_mb: number | null };
  error: { message: string; stack: string };
  survey: { question_id: string; answer: string };
  soft_time_up: { minutes: number; stage: Stage | null };
  quit: { minutes: number; stage: Stage | null };
}
export interface Envelope {
  name: keyof Events; data: object;
  participant: string; session: string; seq: number; t: number | null; // ms since first control
  build: string; version: string; stage: Stage | null;
}
export interface QueueStore {
  put(k: string, v: Envelope): Promise<void>;
  remove(k: string): Promise<void>;
  all(): Promise<[string, Envelope][]>;
}
export function idbQueue(): QueueStore {
  const s = createStore('bg-telemetry', 'queue');
  return {
    put: (k, v) => set(k, v, s), remove: k => del(k, s),
    all: async () => (await entries<string, Envelope>(s)),
  };
}
export interface TelemetryOptions {
  url: string; participant: string; build: string; version: string; consent: boolean;
  device: { device_class: string; screen: string; input: string };
  store?: QueueStore;
  now?: () => number;
  post?: (url: string, body: string) => Promise<boolean>;
  beacon?: (url: string, body: string) => boolean;
}
const key = (e: Envelope) => `${e.session}:${e.seq}`;
const MAX_CHARS = 14_000; // keeps a UTF-8 body safely under the ~64 KiB beacon budget

export class Telemetry {
  readonly session = crypto.randomUUID();
  stage: Stage | null = null;
  objectiveId = '';
  private seq = 0;
  private queue = new Map<string, Envelope>();
  private t0: number | null = null;
  private lastProgress = 0;
  private stalled = false;
  private paused = false;
  private softSent = false;
  private stageStarted = 0;
  private frames: number[] = [];
  private damageBins = new Map<string, Events['damage']>();
  private acc = { heart: 0, perf: 0, send: 0, damage: 0 };
  private sending = false;
  private store: QueueStore;
  private now: () => number;
  private ended = false;
  /** the game supplies these for the 5 s heartbeat */
  probe: () => Events['heartbeat'] = () => ({ cell: '', tool: '', input_active: false, visible: true });
  onSoftTimeUp: () => void = () => {};

  constructor(private o: TelemetryOptions) {
    this.store = o.store ?? idbQueue();
    this.now = o.now ?? (() => performance.now());
    if (!o.consent) return;
    void this.store.all().then(all => { for (const [k, v] of all) this.queue.set(k, v); }).catch(() => {});
    this.log('session_start', o.device);
  }

  log<K extends keyof Events>(name: K, data: Events[K]): void {
    if (!this.o.consent) return;
    const e: Envelope = {
      name, data, participant: this.o.participant, session: this.session, seq: this.seq++,
      t: this.t0 === null ? null : Math.round(this.now() - this.t0),
      build: this.o.build, version: this.o.version, stage: this.stage,
    };
    this.queue.set(key(e), e);
    void this.store.put(key(e), e).catch(() => {}); // storage failure must never break the game
  }

  firstControl(loadMs: number): void {
    if (this.t0 !== null) return;
    this.t0 = this.lastProgress = this.now();
    this.log('first_control', { load_ms: loadMs });
  }
  stageStart(stage: Stage): void { this.stage = stage; this.stageStarted = this.now(); this.log('stage_start', { stage }); this.touch(); }
  stageComplete(stage: Stage): void {
    this.log('stage_complete', { stage, duration_ms: Math.round(this.now() - this.stageStarted) }); this.touch();
  }
  progress(kind: Events['progress']['kind'], value: string | number): void { this.log('progress', { kind, value }); this.touch(); }
  objective(id: string): void { this.objectiveId = id; this.log('objective_shown', { id }); }
  /** true during cutscenes and menus: stall time does not accumulate */
  setPaused(p: boolean): void {
    if (this.paused && !p) this.lastProgress = this.now();
    this.paused = p;
  }
  private touch(): void {
    this.lastProgress = this.now();
    if (this.stalled) { this.stalled = false; this.log('stall_end', { stage: this.stage, objective_id: this.objectiveId }); }
  }
  damage(bone_id: string, tool: string, amount: number): void {
    const k = `${bone_id}|${tool}`, b = this.damageBins.get(k);
    if (b) b.amount += amount; else this.damageBins.set(k, { bone_id, tool, amount });
  }
  private flushDamage(): void {
    for (const d of this.damageBins.values()) this.log('damage', d);
    this.damageBins.clear();
  }

  /** Once per rendered frame while visible. */
  update(dtMs: number): void {
    if (!this.o.consent || this.ended) return;
    if (dtMs < 1000) this.frames.push(dtMs);
    const a = this.acc;
    a.heart += dtMs; a.perf += dtMs; a.send += dtMs; a.damage += dtMs;
    if (a.damage >= 1000) { a.damage = 0; this.flushDamage(); }
    if (a.heart >= 5000) { a.heart = 0; this.log('heartbeat', this.probe()); }
    if (a.perf >= 30000 && this.frames.length) {
      a.perf = 0;
      const f = this.frames.sort((x, y) => x - y), at = (q: number) => f[Math.min(f.length - 1, Math.floor(q * f.length))]!;
      const mem = (performance as { memory?: { usedJSHeapSize: number } }).memory;
      this.log('perf', { median_ms: at(0.5), p95_ms: at(0.95), memory_mb: mem ? Math.round(mem.usedJSHeapSize / 1e6) : null });
      this.frames = [];
    }
    if (this.t0 !== null) {
      if (!this.paused && !this.stalled && this.now() - this.lastProgress >= 60_000) {
        this.stalled = true; this.log('stall_start', { stage: this.stage, objective_id: this.objectiveId });
      }
      if (!this.softSent && this.now() - this.t0 >= 20 * 60_000) {
        this.softSent = true; this.log('soft_time_up', { minutes: 20, stage: this.stage }); this.onSoftTimeUp();
      }
    }
    if (a.send >= 10_000) { a.send = 0; void this.send(); }
  }

  private batch(): { keys: string[]; body: string } {
    const keys: string[] = [], parts: string[] = [];
    let size = 0;
    for (const [k, e] of this.queue) {
      const s = JSON.stringify(e);
      if (parts.length && size + s.length > MAX_CHARS) break;
      keys.push(k); parts.push(s); size += s.length;
    }
    return { keys, body: `[${parts.join(',')}]` };
  }

  /** Removes events only after the server says it has them.
   * Empty-URL guard (round-2 feedback fix, 2026-12-23): with no
   * collector configured, fetch('') resolves against the page itself
   * and a static host answers 200 — without this guard the queue
   * would be deleted as "delivered" when nothing was sent anywhere.
   * An unset URL must therefore never reach post() at all. */
  async send(): Promise<void> {
    if (this.sending || !this.queue.size || !this.o.url) return;
    this.sending = true;
    const post = this.o.post ?? (async (url, body) =>
      (await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'text/plain' }, keepalive: true })).ok);
    try {
      const { keys, body } = this.batch();
      if (await post(this.o.url, body))
        for (const k of keys) { this.queue.delete(k); await this.store.remove(k).catch(() => {}); }
    } catch { /* offline: retry on the next tick */ }
    finally { this.sending = false; }
  }

  /** On hide. A beacon is not an acknowledgement, so events stay queued; the server dedupes. */
  flushBeacon(): void {
    if (!this.o.consent) return;
    this.flushDamage();
    if (!this.queue.size || !this.o.url) return; // empty-URL guard: never beacon to the page itself
    const beacon = this.o.beacon ?? ((url, body) => navigator.sendBeacon(url, body));
    beacon(this.o.url, this.batch().body);
  }

  end(reason: string): void {
    if (this.ended) return;
    this.flushDamage();
    const minutes = this.t0 === null ? 0 : Math.round((this.now() - this.t0) / 6000) / 10;
    this.log('quit', { minutes, stage: this.stage });
    this.log('session_end', { ...this.o.device, reason });
    this.ended = true;
    this.flushBeacon();
  }

  /** Browser wiring. Returns an unsubscribe function. */
  attach(): () => void {
    let hiddenAt: number | null = null;
    const hide = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = this.now(); this.flushBeacon(); }
      else if (hiddenAt !== null) { this.lastProgress += this.now() - hiddenAt; hiddenAt = null; } // not a stall
    };
    const leave = (e: PageTransitionEvent) => e.persisted ? this.flushBeacon() : this.end('pagehide');
    const err = (e: ErrorEvent) => this.log('error', { message: String(e.message).slice(0, 300), stack: String(e.error?.stack ?? '').slice(0, 2000) });
    const rej = (e: PromiseRejectionEvent) =>
      this.log('error', { message: String(e.reason).slice(0, 300), stack: String(e.reason?.stack ?? '').slice(0, 2000) });
    document.addEventListener('visibilitychange', hide);
    addEventListener('pagehide', leave); addEventListener('error', err); addEventListener('unhandledrejection', rej);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      removeEventListener('pagehide', leave); removeEventListener('error', err); removeEventListener('unhandledrejection', rej);
    };
  }
}
