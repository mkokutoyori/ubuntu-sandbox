import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
it('scratch', async () => {
  __setSuperuserIsOsdba(true);
  const server = new LinuxServer('linux-server', 'ORA');
  const script = readFileSync('/tmp/claude-0/scratch/battery2.sql', 'utf8').split('\n').filter(l => l && !l.startsWith('alter session set container'));
  const out = await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${script.join('\n')}\nEXIT\nEOF`);
  writeFileSync('/tmp/claude-0/scratch/battery.sim', out);
}, 120000);
