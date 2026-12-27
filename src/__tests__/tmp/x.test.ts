import { readFileSync as rfs } from "fs";
import { it } from 'vitest';
import { readFileSync, appendFileSync } from 'fs';
import { createDevice } from '@/network/devices/DeviceFactory';
const L=(s:string)=>appendFileSync(process.env.OUTF!, s+'\n');
it('x', async () => {
  const lines = readFileSync(process.env.CMDS!, 'utf8').split('\n').filter(Boolean);
  for (const type of (process.env.TYPES ?? 'linux-server').split(',')) {
    const t0 = performance.now();
    const d = (createDevice as any)(type, "S1", 0, 0);
    d.powerOn?.(); (d as any).executor.vfs.writeFile('/tmp/mbox1', rfs('/tmp/claude-0/-home-user-ubuntu-sandbox/4224a50f-f5d7-570e-a33d-f6ca89944dd2/scratchpad/initd/mbox1','latin1'), 0, 0, 0o022); /*MBOX1*/
    L(`##### ${type} ${(performance.now()-t0).toFixed(0)}ms`);
    for (const l of lines) { const t=performance.now(); const out = await d.executeCommand(l); L(`$ ${l}   (${(performance.now()-t).toFixed(0)}ms)\n${out}`); }
  }
}, 300000);
