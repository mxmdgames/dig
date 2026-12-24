/** (f) Saves: IndexedDB as the working copy, a user-held file as the real backup. */
import { get, set } from 'idb-keyval';

export interface SaveData {
  siteId: string;
  bones: Record<string, { extracted: boolean; damage: number[] }>;
  notebook: string[];
  density: Float32Array;               // the whole dig volume
  specimens: Record<string, Float32Array>;
}
interface Envelope { magic: 'BGSAVE'; version: 1; savedAt: string; sha256: string; body: string }
const VERSION = 1, KEY = 'bg-save', BACKUP = 'bg-save-prev', MAX_BYTES = 64 * 1024 * 1024;

const pipe = async (bytes: Uint8Array, t: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(t)).arrayBuffer());

async function pack(f: Float32Array): Promise<string> {
  const gz = await pipe(new Uint8Array(f.buffer, f.byteOffset, f.byteLength), new CompressionStream('gzip'));
  let s = '';
  for (let i = 0; i < gz.length; i += 0x8000) s += String.fromCharCode(...gz.subarray(i, i + 0x8000));
  return btoa(s);
}
async function unpack(s: string): Promise<Float32Array> {
  const out = await pipe(Uint8Array.from(atob(s), c => c.charCodeAt(0)), new DecompressionStream('gzip'));
  return new Float32Array(out.buffer);
}
const hash = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
    .map(b => b.toString(16).padStart(2, '0')).join('');

export async function encodeSave(d: SaveData): Promise<string> {
  const specimens: Record<string, string> = {};
  for (const [k, v] of Object.entries(d.specimens)) specimens[k] = await pack(v);
  const body = JSON.stringify({ ...d, density: await pack(d.density), specimens });
  const env: Envelope = { magic: 'BGSAVE', version: VERSION, savedAt: new Date().toISOString(), sha256: await hash(body), body };
  return JSON.stringify(env);
}

export async function decodeSave(text: string): Promise<SaveData> {
  let env: Envelope;
  try { env = JSON.parse(text) as Envelope; } catch { throw new Error('Not a Breaking Ground save.'); }
  if (env?.magic !== 'BGSAVE' || typeof env.body !== 'string') throw new Error('Not a Breaking Ground save.');
  if (env.version !== VERSION) throw new Error(`Save version ${env.version} is not supported.`); // add migrations here
  if (await hash(env.body) !== env.sha256) throw new Error('Save file is damaged.');
  const raw = JSON.parse(env.body);
  const specimens: Record<string, Float32Array> = {};
  for (const [k, v] of Object.entries(raw.specimens)) specimens[k] = await unpack(v as string);
  return { ...raw, density: await unpack(raw.density), specimens };
}

let chain: Promise<unknown> = Promise.resolve();
/** Serialised so that an older autosave can never finish after a newer one. */
export function autosave(d: SaveData): Promise<void> {
  const snapshot = structuredClone(d);
  const run = chain.catch(() => {}).then(async () => {
    const next = await encodeSave(snapshot);
    const prev = await get<string>(KEY);
    if (prev) await set(BACKUP, prev);
    await set(KEY, next);
  });
  chain = run;
  return run;
}

/** null means "no save yet". A damaged save falls back to the previous one, else throws. */
export async function loadSave(): Promise<SaveData | null> {
  const main = await get<string>(KEY);
  if (!main) return null;
  try { return await decodeSave(main); }
  catch (e) {
    const prev = await get<string>(BACKUP);
    if (prev) return decodeSave(prev);
    throw e;
  }
}

/** Ask after the first real progress. A refusal is normal; surface the export button then. */
export async function requestPersistence(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return (await navigator.storage.persisted()) || navigator.storage.persist();
}

/** Prepare when the menu opens: iOS only allows share() while the tap is still "fresh". */
export async function prepareExport(d: SaveData): Promise<File> {
  const day = new Date().toISOString().slice(0, 10);
  return new File([await encodeSave(d)], `breaking-ground-${day}.txt`, { type: 'text/plain' });
}

/** Call DIRECTLY in the click handler, with no await before it. */
export function exportSave(file: File): void {
  if (navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).catch(e => { if ((e as Error).name !== 'AbortError') download(file); });
  } else download(file);
}
function download(file: File): void {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/** Validates completely before touching the current save. */
export async function importSave(file: File): Promise<SaveData> {
  if (file.size > MAX_BYTES) throw new Error('File is too large to be a save.');
  const data = await decodeSave(await file.text());
  await autosave(data);
  return data;
}
