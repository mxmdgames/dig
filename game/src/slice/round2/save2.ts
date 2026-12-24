/** (C) Save schema v2. Replaces the envelope, load, autosave and import parts of save.ts.
 *
 * Vendored from the Claude round-2 code kit with ONE interface adaptation,
 * required by this build: SaveData carries an opaque `extras` field. The
 * slice's full run state (jacket work, prep progress, per-point damage
 * arrays) does not fit the kit's minimal schema, so sliceMain stores it in
 * `extras` — shape { slice: SliceExtras, pointDamage: Record<string,
 * number[]> } — and the envelope / checksum / guards / backup logic below
 * are the kit's, unchanged. On a v1 migration, decodeSave rebuilds that
 * same extras shape from the v1 body (its `slice` field and per-bone
 * damage arrays), so a migrated save restores exactly like a native one.
 */
import { get, set } from 'idb-keyval';
import { findSite, SiteDef, SITES } from './site';

export type BoneStage = 'ground' | 'jacketed' | 'prepped' | 'mounted';
export interface BoneSave { stage: BoneStage; wear: number }
export interface SaveData {
  siteId: string;
  bones: Record<string, BoneSave>;
  notebook: string[];
  publications: string[];
  density: Float32Array;
  specimens: Record<string, Float32Array>;
  /** Build-specific run state, carried opaquely (see header). */
  extras?: unknown;
}
export type SaveErrorCode = 'not-a-save' | 'damaged' | 'future-version' | 'unknown-site' | 'formation-mismatch' | 'shape-mismatch' | 'too-large';
export class SaveError extends Error {
  constructor(readonly code: SaveErrorCode, message: string) { super(message); }
}
export interface KV { get(k: string): Promise<string | undefined>; set(k: string, v: string): Promise<void> }
const idb: KV = { get: k => get<string>(k), set: (k, v) => set(k, v) };

const VERSION = 2, MAX_BYTES = 64 * 1024 * 1024, LEGACY_KEY = 'bg-save';
export const saveKey = (ns: string, siteId: string) => `${ns}:save:${siteId}`;

const pipe = async (bytes: Uint8Array, t: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(t)).arrayBuffer());
async function pack(f: Float32Array): Promise<string> {
  const gz = await pipe(new Uint8Array(f.buffer, f.byteOffset, f.byteLength), new CompressionStream('gzip'));
  let s = '';
  for (let i = 0; i < gz.length; i += 0x8000) s += String.fromCharCode(...gz.subarray(i, i + 0x8000));
  return btoa(s);
}
async function unpack(s: string): Promise<Float32Array> {
  return new Float32Array((await pipe(Uint8Array.from(atob(s), c => c.charCodeAt(0)), new DecompressionStream('gzip'))).buffer);
}
export const sha256 = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
    .map(b => b.toString(16).padStart(2, '0')).join('');

export async function encodeSave(d: SaveData, sites: Record<string, SiteDef> = SITES): Promise<string> {
  const site = findSite(d.siteId, sites);
  if (!site) throw new SaveError('unknown-site', `Unknown site ${d.siteId}.`);
  const specimens: Record<string, string> = {};
  for (const [k, v] of Object.entries(d.specimens)) specimens[k] = await pack(v);
  const body = JSON.stringify({ ...d, siteId: site.id, density: await pack(d.density), specimens });
  return JSON.stringify({
    magic: 'BGSAVE', version: VERSION, siteId: site.id, formation: site.formation,
    savedAt: new Date().toISOString(), sha256: await sha256(JSON.stringify([VERSION, site.id, site.formation, body])), body,
  });
}

export async function decodeSave(text: string, sites: Record<string, SiteDef> = SITES): Promise<SaveData> {
  const bad = () => new SaveError('not-a-save', 'This is not a Breaking Ground save.');
  let env: any;
  try { env = JSON.parse(text); } catch { throw bad(); }
  if (env?.magic !== 'BGSAVE' || typeof env.body !== 'string') throw bad();
  if (env.version > VERSION) throw new SaveError('future-version', 'This save is from a newer version. Reload the game.');
  if (env.version !== 1 && env.version !== 2) throw bad();
  const signed = env.version === 1 ? env.body : JSON.stringify([env.version, env.siteId, env.formation, env.body]);
  if (await sha256(signed) !== env.sha256) throw new SaveError('damaged', 'This save file is damaged.');

  const raw = JSON.parse(env.body);
  const site = findSite(env.version === 1 ? raw.siteId : env.siteId, sites);
  if (!site) throw new SaveError('unknown-site', 'This save is for a site this version does not have.');
  if (env.version === 2 && env.formation !== site.formation)
    throw new SaveError('formation-mismatch', 'This save was made in different rock and cannot be loaded here.');

  const bones: Record<string, BoneSave> = {};
  for (const [id, b] of Object.entries<any>(raw.bones)) {
    if (!site.specimen.bones.some(x => x.id === id)) throw new SaveError('shape-mismatch', `Unknown bone ${id}.`);
    if (env.version === 2) bones[id] = b;
    else { // v1 held per-point damage and an "extracted" flag
      const mean = b.damage.length ? b.damage.reduce((a: number, n: number) => a + n, 0) / b.damage.length : 0;
      bones[id] = { stage: b.extracted ? 'jacketed' : 'ground', wear: -Math.log(Math.max(0.05, 1 - mean)) };
    }
  }
  const specimens: Record<string, Float32Array> = {};
  for (const [k, v] of Object.entries<any>(raw.specimens)) specimens[k] = await unpack(v);
  const density = await unpack(raw.density);
  const [x, y, z] = site.volume.dims;
  if (density.length !== x * y * z) throw new SaveError('shape-mismatch', 'This save does not fit the current dig site.');
  // extras: native in v2 bodies; rebuilt from the v1 body on migration so
  // the restoring code sees one shape either way (see header).
  let extras: unknown = raw.extras;
  if (env.version === 1) {
    const pointDamage: Record<string, number[]> = {};
    for (const [id, b] of Object.entries<any>(raw.bones)) pointDamage[id] = b.damage ?? [];
    extras = { slice: raw.slice, pointDamage };
  }
  return { siteId: site.id, bones, notebook: raw.notebook, publications: raw.publications ?? [], density, specimens, extras };
}

export class SaveStore {
  private chain: Promise<unknown> = Promise.resolve();
  /** `ns` differs per game version so the two builds never share a slot. */
  constructor(private ns: string, private kv: KV = idb, private sites: Record<string, SiteDef> = SITES) {}

  autosave(d: SaveData): Promise<void> {
    const snapshot = structuredClone(d);
    const run = this.chain.catch(() => {}).then(async () => {
      const next = await encodeSave(snapshot, this.sites);
      const key = saveKey(this.ns, findSite(snapshot.siteId, this.sites)!.id);
      const prev = await this.kv.get(key);
      if (prev) {
        try { await decodeSave(prev, this.sites); await this.kv.set(`${key}:prev`, prev); }
        catch (e) {
          // A damaged file may be replaced, but never becomes the backup. A readable save this
          // build rejects (newer version, other formation or shape) is someone's dig: keep it.
          if (!(e instanceof SaveError && (e.code === 'damaged' || e.code === 'not-a-save'))) throw e;
        }
      }
      await this.kv.set(key, next);
    });
    this.chain = run;
    return run;
  }

  async load(siteId: string): Promise<SaveData | null> {
    const site = findSite(siteId, this.sites);
    if (!site) throw new SaveError('unknown-site', `Unknown site ${siteId}.`);
    const key = saveKey(this.ns, site.id);
    const main = await this.kv.get(key);
    if (!main) {
      const old = await this.kv.get(LEGACY_KEY);     // left in place: rollback stays possible
      if (!old) return null;
      const d = await decodeSave(old, this.sites);
      return d.siteId === site.id ? d : null;
    }
    try { return await decodeSave(main, this.sites); }
    catch (e) {
      const prev = await this.kv.get(`${key}:prev`);
      if (prev && !(e instanceof SaveError && e.code === 'future-version')) return decodeSave(prev, this.sites);
      throw e;
    }
  }

  /** A save for another site goes to that site's slot; the current dig is untouched. */
  async import(file: File, currentSiteId: string): Promise<{ data: SaveData; isCurrentSite: boolean }> {
    if (file.size > MAX_BYTES) throw new SaveError('too-large', 'This file is too large to be a save.');
    const data = await decodeSave(await file.text(), this.sites);
    await this.autosave(data);
    return { data, isCurrentSite: data.siteId === findSite(currentSiteId, this.sites)?.id };
  }
}
