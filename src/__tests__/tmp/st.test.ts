import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { STANDARD_BIN_PATHS, canonicalBinPath, shippedCommandAt } from '@/network/devices/linux/service/CriticalFiles';
it('x', async () => {
  for (const m of [new LinuxServer('linux-server','s',0,0), new LinuxPC('linux-pc','p',0,0)]) {
    const ex = (m as any).executor;
    const names = new Set([...Object.keys(STANDARD_BIN_PATHS), ...ex.knownCommandSet()]);
    for (const n of names) for (const d of ['/usr/local/sbin','/usr/local/bin','/usr/sbin','/usr/bin']) {
      const c = ex.vfs.readFile(`${d}/${n}`); if (c === null) continue;
      const s = shippedCommandAt(`${d}/${n}`, c);
      if (s !== n) appendFileSync(process.env.OUTF!, `${d}/${n} -> ${s} ${JSON.stringify(c.slice(0,60))}\n`);
    }
  }
});
