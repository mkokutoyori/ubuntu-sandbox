import { it } from 'vitest';
import { writeFileSync } from 'fs';
import { LinuxServer } from '@/network/devices/LinuxServer';
it('dbg', async () => {
  let out = '';
  try {
    const t0 = performance.now();
    const server = new LinuxServer('linux-server', 'DB');
    const t1 = performance.now();
    out += await server.executeCommand("printf 'select 1 from dual;\\n' | sqlplus -s / as sysdba");
    const t2 = performance.now();
    out += await server.executeCommand("printf 'select 1 from dual;\\n' | sqlplus -s / as sysdba");
    const t3 = performance.now();
    out += `\nnew=${(t1 - t0).toFixed(0)} first=${(t2 - t1).toFixed(0)} second=${(t3 - t2).toFixed(0)}\n`;
    out += await server.executeCommand('ls -l /u01/app/oracle/admin/ORCL/adump | head; ls /u01/app/oracle/admin/ORCL/adump | wc -l; du -sb /u01/app/oracle/admin/ORCL/adump');
  } catch (e) { out = 'ERR ' + (e as Error).stack; }
  writeFileSync('/tmp/claude-0/s/611035388582/scratchpad/dbg.out', out);
}, 60000);
