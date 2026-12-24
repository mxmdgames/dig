/** (e) Worker entry. */
import { meshBlock, MeshJob } from './mesher';
self.onmessage = (e: MessageEvent<MeshJob>) => {
  const r = meshBlock(e.data);
  (self as unknown as Worker).postMessage(r, [r.position.buffer, r.normal.buffer, r.occ.buffer] as Transferable[]);
};
