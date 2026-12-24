/** (A) Asset-build pre-bake, driven by the site descriptor. */
import type * as THREE from 'three';
import { bakeBoneSDF } from '../kit/boneField';
import type { Volume, Vec3 } from '../kit/volume';
import type { SiteDef } from './site';

/** [u32 header length][JSON header, space-padded to 4 bytes][float32 samples] */
export function writeSDF(v: Volume): ArrayBuffer {
  let head = JSON.stringify({ dims: v.dims, cell: v.cell, origin: v.origin });
  head += ' '.repeat((4 - (head.length % 4)) % 4);
  const out = new ArrayBuffer(4 + head.length + v.data.byteLength);
  new DataView(out).setUint32(0, head.length, true);
  new Uint8Array(out, 4, head.length).set(new TextEncoder().encode(head));
  new Float32Array(out, 4 + head.length).set(v.data);
  return out;
}
export function readSDF(buf: ArrayBuffer): Volume {
  const n = new DataView(buf).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as { dims: Vec3; cell: number; origin: Vec3 };
  const data = new Float32Array(buf.slice(4 + n));
  if (data.length !== h.dims[0] * h.dims[1] * h.dims[2]) throw new Error('bad SDF file');
  return { ...h, data };
}

/** `load` returns one watertight geometry in metres, with node transforms applied. */
export async function bakeSite(site: SiteDef, load: (url: string) => Promise<THREE.BufferGeometry>,
                               emit: (boneId: string, sdf: ArrayBuffer) => Promise<void> | void): Promise<void> {
  for (const bone of site.specimen.bones)
    await emit(bone.id, writeSDF(bakeBoneSDF(await load(bone.model), 0.01, 0.05)));
}
