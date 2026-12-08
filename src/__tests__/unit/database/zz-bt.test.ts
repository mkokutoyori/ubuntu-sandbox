import { it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { readFileSync, writeFileSync } from 'fs';
it('x', async () => {
  __setSuperuserIsOsdba(true); resetAllOracleInstances();
  const server = new LinuxServer('linux-server', 'ORA');
  const script = readFileSync('/tmp/claude-0/scratch/in.sql', 'utf8');
  const out = await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${script}\nEXIT\nEOF`);
  writeFileSync('/tmp/claude-0/scratch/out.sim', out);
}, 120000);
