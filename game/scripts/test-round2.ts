// Round-2 integration tests: Claude's kit test/slice.ts adapted to the
// vendored modules (src/slice/round2/*) with the REAL site descriptor
// values and a REAL v1 save produced by the pre-round-2 build
// (ai-consults/claude-code-round2/real-v1-save.txt, captured via
// ?qa=savemake on the unmodified finish build).
//
// Run with tsx, from the game/ directory:
//   <path-to-tsx> scripts/test-round2.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { bakeBoneSDF, sampleSurface, BoneProbe } from '../src/slice/kit/boneField';
import { sample } from '../src/slice/kit/volume';
import { HELL_CREEK as S, validateSite, jacketBlocker, type SiteDef } from '../src/slice/round2/site';
import { buildCoarseVolume, stratumAt, contactHeights } from '../src/slice/round2/strata';
import { bakeSite, readSDF } from '../src/slice/round2/bake';
import {
  type Contact, type ToolId, wearOf, integrity, hasteFactor, senseContact, fitScale,
} from '../src/slice/round2/damage';
import { encodeSave, decodeSave, SaveStore, type SaveData, saveKey, sha256 } from '../src/slice/round2/save2';
import { encodeSave as encodeV1 } from '../src/slice/kit/save';
import { Telemetry, type Envelope } from '../src/slice/round2/telemetry';
import { mount } from '../src/slice/round2/gate';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, '../../../breaking-ground-support/ai-consults/claude-code-round2/real-v1-save.txt');

// A: descriptor (real values), strata, bake, jacket blocker
{
  assert.deepEqual(validateSite(S), []);
  assert.equal(S.specimen.bones.length, 10);
  assert.equal(S.specimen.gateBoneId, 'trex-neck-vertebra');
  assert.deepEqual(S.legacyIds, ['hell-creek-slice-1']);
  assert.deepEqual(contactHeights(S), [4.15, 6.35]);
  assert.equal(stratumAt(S, 5).id, 'floodplain-mudstone');
  assert.equal(stratumAt(S, 3).id, 'channel-sandstone');
  assert.equal(stratumAt(S, 9).id, 'topsoil');
  const v = buildCoarseVolume(S);
  assert.equal(v.data.length, 57 * 22 * 57);
  assert(sample(v, 0, 1, 0) < 0 && sample(v, 0, 8, 0) > 0);
  let emits = 0;
  await bakeSite(S, async () => new THREE.BoxGeometry(0.1, 0.06, 0.06), (_id, buf) => {
    emits++;
    assert(readSDF(buf).data.length > 0);
  });
  assert.equal(emits, 10);
  // real jacket.ts thresholds: exposure .9, trench .8, undercut .7, plaster .8
  assert.equal(jacketBlocker(S.jacket, { exposure: 0.5, trench: 1, undercut: 1, plaster: 1 })?.step, 'exposure');
  assert.equal(jacketBlocker(S.jacket, { exposure: 1, trench: 1, undercut: 0.2, plaster: 1 })?.step, 'undercut');
  assert.equal(jacketBlocker(S.jacket, { exposure: 0.9, trench: 0.8, undercut: 0.7, plaster: 0.8 }), null);
  console.log('ok A (real descriptor)');
}
// B: tessellation independence and calibration (kit test, unchanged)
{
  const probe = (seg: number) => {
    const g = new THREE.BoxGeometry(0.2, 0.08, 0.08, seg, seg, seg);
    return new BoneProbe(bakeBoneSDF(g, 0.01, 0.05), sampleSurface(g, 50), new THREE.Matrix4());
  };
  const run = (p: BoneProbe, air: number) => {
    const c = senseContact(p, 'pick', new THREE.Vector3(0, 0.07, 0), 0.03, 0.6, 0, 0.05, () => air);
    return c ? wearOf(c) : 0;
  };
  const a = run(probe(1), 1), b = run(probe(12), 1);
  assert(a > 0 && Math.abs(a - b) < 1e-9, 'mesh independent');
  assert(Math.abs(run(probe(1), -1) - a * 0.25) < 1e-9, 'cover');

  const trace = (tool: ToolId, seconds: number, force: number): Contact[] =>
    Array.from({ length: Math.round(seconds * 20) }, () =>
      ({ tool, contact: 1, cover: 1, haste: hasteFactor(force, 0), dt: 0.05 }));
  const total = (t: Contact[]) => integrity(t.reduce((s, c) => s + wearOf(c), 0));
  const careful = total([...trace('brush', 60, 0.4), ...trace('trowel', 20, 0.4), ...trace('airScribe', 10, 0.4)]);
  const rough = [...trace('brush', 30, 0.4), ...trace('trowel', 20, 0.6), ...trace('pick', 3, 0.65)];
  const hasty = total(trace('pick', 10, 0.9));
  assert(careful >= 0.9, String(careful));
  assert(Math.abs(total(rough) - 0.7) < 0.02, String(total(rough)));
  assert(hasty < 0.4);
  assert(Math.abs(fitScale(rough, total(rough), 'pick') - 1) < 1e-6);
  console.log('ok B  careful', careful.toFixed(3), 'rough', total(rough).toFixed(3), 'hasty', hasty.toFixed(3));
}
// B2: regression — bare shovel must out-wear bare pick (Claude round-2
// feedback). The first calibration fit the shovel base rate down to
// 0.01315, which made a bare-bone shovel GENTLER than a bare pick
// (10 s bare at force 0.9: shovel 0.385 vs pick 0.114) — inverted.
// The correction restored WEAR_RATE.shovel = 0.06 and moved the fit
// into THROUGH_MATRIX.shovel = 0.077. This test pins the ordering on
// the live constants under identical bare-bone conditions; it fails
// with the 0.01315 rate.
{
  const g = new THREE.BoxGeometry(0.2, 0.08, 0.08, 4, 4, 4);
  const probe = new BoneProbe(bakeBoneSDF(g, 0.01, 0.05), sampleSurface(g, 50), new THREE.Matrix4());
  const bare = () => 1; // volume convention: d > 0 is air -> no matrix above the point -> cover = 1
  const tip = new THREE.Vector3(0, 0.07, 0);
  const cs = senseContact(probe, 'shovel', tip, 0.03, 0.9, 0, 0.05, bare);
  const cp = senseContact(probe, 'pick', tip, 0.03, 0.9, 0, 0.05, bare);
  assert(cs && cp, 'both tools sense the bare bone');
  assert.equal(cs.cover, 1); assert.equal(cp.cover, 1);
  assert.equal(cs.haste, cp.haste); assert.equal(cs.contact, cp.contact);
  const wS = wearOf(cs), wP = wearOf(cp);
  assert(wS > wP, `bare shovel wear ${wS} must exceed bare pick wear ${wP}`);
  // Claude's framing: 10 s of identical bare contact at force 0.9
  const ten = (c: Contact) => integrity(wearOf(c) / c.dt * 10);
  assert(ten(cs) < ten(cp), 'over 10 s bare, the shovel must end harsher than the pick');
  console.log('ok B2 bare shovel > bare pick: per-tick', wS.toFixed(5), '>', wP.toFixed(5),
    '| 10 s bare integrity shovel', ten(cs).toFixed(3), '< pick', ten(cp).toFixed(3));
}
// C: v2 round trip, v1 migration (synthetic + the real fixture), guards, backup safety
{
  const n = S.volume.dims.reduce((x, y) => x * y);
  const d: SaveData = {
    siteId: S.id, bones: { 'trex-neck-vertebra': { stage: 'ground', wear: 0.1 } },
    notebook: [], publications: [], density: new Float32Array(n), specimens: {},
  };
  const text = await encodeSave(d);
  const back = await decodeSave(text);
  assert.equal(back.siteId, d.siteId);
  assert.deepEqual(back.bones, d.bones);
  assert.deepEqual(back.density, d.density);
  const v1 = await encodeV1({
    siteId: 'hell-creek-slice-1', bones: { 'trex-neck-vertebra': { extracted: true, damage: [0.2, 0.4] } },
    notebook: [], density: new Float32Array(n), specimens: {},
  });
  const m = await decodeSave(v1);
  assert.equal(m.siteId, S.id);
  assert.equal(m.bones['trex-neck-vertebra']!.stage, 'jacketed'); // decision C: extracted -> jacketed
  assert(Math.abs(integrity(m.bones['trex-neck-vertebra']!.wear) - 0.7) < 1e-6);
  const env = JSON.parse(text);
  const forge = async (patch: object) => {
    const e = { ...env, ...patch };
    e.sha256 = await sha256(JSON.stringify([e.version, e.siteId, e.formation, e.body]));
    return JSON.stringify(e);
  };
  const code = (c: string) => (e: any) => e.code === c;
  await assert.rejects(decodeSave(await forge({ formation: 'morrison' })), code('formation-mismatch'));
  await assert.rejects(decodeSave(await forge({ siteId: 'gobi' })), code('unknown-site'));
  await assert.rejects(decodeSave(await forge({ version: 3 })), code('future-version'));
  await assert.rejects(decodeSave(JSON.stringify({ ...env, siteId: 'hc1' })), code('damaged'));
  const other: SiteDef = { ...S, volume: { ...S.volume, dims: [3, 3, 3] } };
  await assert.rejects(decodeSave(text, { [other.id]: other }), code('shape-mismatch'));

  const mem = new Map<string, string>();
  const store = new SaveStore('t', { get: async k => mem.get(k), set: async (k, v) => void mem.set(k, v) });
  await store.autosave(d); await store.autosave(d);
  const key = saveKey('t', S.id), good = mem.get(`${key}:prev`);
  mem.set(key, 'garbage');
  assert(await store.load(S.id));
  await store.autosave(d);
  assert.equal(mem.get(`${key}:prev`), good, 'good backup kept');
  mem.set(key, await forge({ version: 3 }));
  await assert.rejects(store.autosave(d), code('future-version'));
  console.log('ok C (synthetic)');

  // The real v1 save from the unmodified build (?qa=savemake fixture)
  const fixtureText = readFileSync(FIXTURE, 'utf8');
  const fixtureBody = JSON.parse(JSON.parse(fixtureText).body);
  const mig = await decodeSave(fixtureText);
  assert.equal(mig.siteId, 'hell-creek-01');
  const vert = fixtureBody.bones['trex-neck-vertebra'];
  assert.equal(vert.extracted, true);
  assert.equal(mig.bones['trex-neck-vertebra']!.stage, 'jacketed');
  const mean = vert.damage.reduce((x: number, y: number) => x + y, 0) / vert.damage.length;
  assert(Math.abs(integrity(mig.bones['trex-neck-vertebra']!.wear) - Math.max(0.05, 1 - mean)) < 1e-9,
    'migrated wear preserves the recorded integrity');
  const extras = mig.extras as { slice?: unknown; pointDamage?: Record<string, number[]> };
  assert(extras.slice, 'v1 slice extras carried through migration');
  assert.equal(extras.pointDamage?.['trex-neck-vertebra']?.length, vert.damage.length);
  assert.equal(mig.density.length, n);
  assert(mig.specimens['trex-bed']?.length > 0, 'fine grid carried through migration');
  for (const id of Object.keys(fixtureBody.bones))
    assert(mig.bones[id], `bone ${id} present after migration`);
  console.log('ok C (real v1 fixture: integrity', (1 - mean).toFixed(3), '-> stage jacketed, extras intact)');
}
// D: stalls, damage binning, ack-only removal, beacon size (kit test, unchanged)
{
  let now = 0, online = false;
  const disk = new Map<string, Envelope>(), sent: Envelope[] = [], beacons: string[] = [];
  const t = new Telemetry({
    url: '/t', participant: 'p1', build: 'abc', version: 'slate', consent: true,
    device: { device_class: 'phone', screen: '390x844', input: 'touch' }, now: () => now,
    store: { put: async (k, v) => void disk.set(k, v), remove: async k => void disk.delete(k), all: async () => [...disk] },
    post: async (_u, body) => { if (online) sent.push(...JSON.parse(body)); return online; },
    beacon: (_u, body) => (beacons.push(body), true),
  });
  const step = (ms: number) => { for (let i = 0; i < ms; i += 500) { now += 500; t.update(500); } };
  t.firstControl(900); t.stageStart('dig');
  t.damage('v', 'pick', 0.01); t.damage('v', 'pick', 0.02);
  step(61_000);
  t.progress('exposure_step', 1);
  await t.send();
  assert(disk.size > 0 && sent.length === 0, 'kept while offline');
  t.flushBeacon();
  assert(beacons[0]!.length <= 14_002 && disk.size > 0);
  online = true;
  for (let i = 0; i < 20 && disk.size; i++) await t.send();
  const names = sent.map(e => e.name);
  for (const nm of ['session_start', 'first_control', 'stage_start', 'damage', 'heartbeat', 'perf', 'stall_start', 'stall_end'])
    assert(names.includes(nm as never), nm);
  assert.equal(names.filter(nm => nm === 'damage').length, 1);
  assert.equal(disk.size, 0);
  console.log('ok D');
}
// D2: empty-URL guard (Claude round-2 feedback). With no collector
// configured, send() must never call post() — fetch('') resolves
// against the page itself and a 200 from the host would otherwise
// delete the queue as "delivered". The queue must survive a send
// attempt (and a beacon flush) with an unset URL even when the
// transport would have acked.
{
  const disk = new Map<string, Envelope>();
  let postCalls = 0, beaconCalls = 0;
  const t = new Telemetry({
    url: '', participant: 'p2', build: 'abc', version: 'slate', consent: true,
    device: { device_class: 'phone', screen: '390x844', input: 'touch' }, now: () => 0,
    store: { put: async (k, v) => void disk.set(k, v), remove: async k => void disk.delete(k), all: async () => [...disk] },
    post: async () => { postCalls++; return true; }, // a host that answers 200
    beacon: () => { beaconCalls++; return true; },
  });
  t.firstControl(120);
  const queued = disk.size;
  assert(queued > 0, 'events queued');
  await t.send();
  assert.equal(postCalls, 0, 'post must not be called with an empty URL');
  assert.equal(disk.size, queued, 'queue survives a send attempt with an empty URL');
  t.flushBeacon();
  assert.equal(beaconCalls, 0, 'beacon must not be called with an empty URL');
  assert.equal(disk.size, queued, 'queue survives a beacon flush with an empty URL');
  // control: the same transport with a real URL still drains the queue
  const t2 = new Telemetry({
    url: '/t', participant: 'p2', build: 'abc', version: 'slate', consent: true,
    device: { device_class: 'phone', screen: '390x844', input: 'touch' }, now: () => 0,
    store: { put: async (k, v) => void disk.set(k, v), remove: async k => void disk.delete(k), all: async () => [...disk] },
    post: async () => true, beacon: () => true,
  });
  t2.firstControl(120);
  for (let i = 0; i < 20 && disk.size; i++) await t2.send();
  assert.equal(disk.size, 0, 'a configured URL still sends and drains');
  console.log('ok D2 (empty-URL guard: queue survives; configured URL still drains)');
}
// E: gate bone publishes alone (real site); others stay unpublished
{
  const bones: Record<string, { stage: 'ground' | 'jacketed' | 'prepped' | 'mounted'; wear: number }> = {};
  for (const b of S.specimen.bones) bones[b.id] = { stage: 'ground', wear: 0 };
  bones['trex-rib-1'] = { stage: 'prepped', wear: 0 };
  assert.equal(mount(S, bones, [], 'trex-rib-1')!.publication, null);
  bones['trex-neck-vertebra'] = { stage: 'prepped', wear: 0.05 };
  const r = mount(S, bones, [], 'trex-neck-vertebra')!;
  assert.equal(r.publication!.kind, 'single-element');
  assert(r.publication!.title.includes('neck vertebra'), r.publication!.title);
  assert(r.publication!.title.includes('Tyrannosaurus rex'), r.publication!.title);
  assert.equal(r.bones['trex-rib-1']!.stage, 'prepped');
  assert.equal(mount(S, r.bones, r.publications, 'trex-neck-vertebra'), null);
  assert.equal(mount(S, bones, [], 'trex-skull'), null); // still in the ground
  console.log('ok E (real site) —', r.publication!.title);
}
console.log('ROUND-2 INTEGRATION TESTS: ALL PASS');
