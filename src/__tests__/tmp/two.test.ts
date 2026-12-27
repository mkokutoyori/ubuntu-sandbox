import { it } from 'vitest';
import { readFileSync, appendFileSync } from 'fs';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
const L=(s:string)=>appendFileSync(process.env.OUTF!, s+'\n');
it('x', async () => {
  const a = new LinuxServer('linux-server','A',0,0), b = new LinuxServer('linux-server','B',0,0);
  a.powerOn(); b.powerOn();
  new Cable('c').connect(a.getPort('eth0')!, b.getPort('eth0')!);
  for (const [d,ip] of [[a,'10.0.0.1'],[b,'10.0.0.2']] as const) await d.executeCommand(`ip addr add ${ip}/24 dev eth0; ip link set eth0 up`);
  for (const l of readFileSync(process.env.CMDS!, 'utf8').split('\n').filter(Boolean)) {
    const d = l.startsWith('B ') ? b : a; const c = l.slice(2);
    const t=performance.now(); const out = await d.executeCommand(c); L(`${l[0]}$ ${c}   (${(performance.now()-t).toFixed(0)}ms)\n${out}`);
  }
}, 100000);
