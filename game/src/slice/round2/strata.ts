/** (A) Replaces the Hell Creek constants in strata.ts. Everything takes a SiteDef. */
import { Volume, makeVolume, index } from '../kit/volume';
import type { SiteDef, Stratum } from './site';

/** Finite contacts only, ascending: feed to createTerrainMaterial({ tops }). */
export const contactHeights = (site: SiteDef): number[] =>
  site.strata.map(s => s.top).filter(Number.isFinite);

/** createTerrainMaterial wants one entry per layer; the last is open-ended. */
export const materialTops = (site: SiteDef): number[] => site.strata.map(s => Math.min(s.top, 1e6));

export const stratumAt = (site: SiteDef, y: number): Stratum =>
  site.strata.find(s => y <= s.top) ?? site.strata[site.strata.length - 1]!;

export function buildCoarseVolume(site: SiteDef): Volume {
  const { dims, cell, origin } = site.volume;
  const v = makeVolume(dims, cell, origin);
  for (let z = 0; z < dims[2]; z++)
    for (let x = 0; x < dims[0]; x++) {
      const h = site.surfaceHeight(origin[0] + x * cell, origin[2] + z * cell);
      for (let y = 0; y < dims[1]; y++) v.data[index(v, x, y, z)] = origin[1] + y * cell - h; // <0 = rock
    }
  return v;
}
