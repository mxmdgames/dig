/** (E) One designated bone can be mounted and published on its own. */
import type { SiteDef } from './site';
import type { BoneSave } from './save2';
import { integrity } from './damage';

export interface Publication { id: string; kind: 'single-element' | 'partial-skeleton'; boneIds: string[]; title: string }

export function publicationFor(site: SiteDef, bones: Record<string, BoneSave>): Publication | null {
  const { specimen } = site;
  const mounted = specimen.bones.filter(b => bones[b.id]?.stage === 'mounted');
  if (mounted.length === specimen.bones.length)
    return { id: `${site.id}:skeleton`, kind: 'partial-skeleton', boneIds: mounted.map(b => b.id),
             title: `A partial skeleton of ${specimen.taxon}` };
  const gate = mounted.find(b => b.id === specimen.gateBoneId);
  if (!gate) return null;
  const pct = Math.round(integrity(bones[gate.id]!.wear) * 100);
  return { id: `${site.id}:${gate.id}`, kind: 'single-element', boneIds: [gate.id],
           title: `Preliminary note: a single ${gate.name.toLowerCase()} referred to ${specimen.taxon} (${pct}% intact)` };
}

/** Returns new state; the other bones are untouched. null if this bone is not ready to mount. */
export function mount(site: SiteDef, bones: Record<string, BoneSave>, published: string[], boneId: string) {
  const bone = bones[boneId];
  if (!bone || bone.stage !== 'prepped') return null;
  const next = { ...bones, [boneId]: { ...bone, stage: 'mounted' as const } };
  const pub = publicationFor(site, next);
  const fresh = pub && !published.includes(pub.id) ? pub : null;
  return { bones: next, publication: fresh, publications: fresh ? [...published, fresh.id] : published };
}
