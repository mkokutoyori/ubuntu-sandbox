import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
it('scratch', async () => {
  __setSuperuserIsOsdba(true);
  const server = new LinuxServer('linux-server', 'ORA');
  const script = readFileSync('/tmp/claude-0/scratch/bat4.sql', 'utf8');
  writeFileSync('/tmp/claude-0/scratch/bat4.sim', await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${script}\nEXIT\nEOF`));
}, 120000);
