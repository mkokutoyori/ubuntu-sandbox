/*
 * Probe: measured with journalctl on ORA-PRD of the Lumiere lab, every sqlplus session ended with `kernel: oracleORCL[55] terminated by signal SIGKILL`, one line per session
 * and per logon the lab performed, although a session that logs off exits by itself. The Oracle adapter reaps the process-table entry of a closed dedicated server process
 * with a silent SIGKILL (bookkeeping, as the comment on LinuxProcessManager.kill says: not a signal anyone delivered), but the exit event still carried the signal, and the
 * journal projection logs every signal-driven exit as a kernel message. A silent reap now reports a normal exit (status 0). A real `kill -9` still logs the line.
 *
 * Discriminated with git stash on src: 1 of 2 falls before the fix; the witness (a real kill -9 is logged) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

beforeEach(() => { __setSuperuserIsOsdba(true); EquipmentRegistry.getInstance().clear(); resetAllOracleInstances(); });

describe('the journal of an Oracle server', () => {
  it('WITNESS: a real kill -9 is logged as a kernel termination by signal', async () => {
    const server = new LinuxServer('linux-server', 'ORA');
    await server.executeCommand('sleep 300 &');
    await server.executeCommand('kill -9 $!');
    expect(await server.executeCommand('journalctl --no-pager')).toContain('terminated by signal SIGKILL');
  });

  it('sqlplus sessions that log off normally leave no termination by signal', async () => {
    const server = new LinuxServer('linux-server', 'ORA');
    for (let i = 0; i < 3; i++) await server.executeCommand("sqlplus -s / as sysdba <<'EOF'\nSELECT 1 FROM dual;\nEXIT\nEOF");
    const journal = await server.executeCommand('journalctl --no-pager');
    expect(journal).toContain('oracleORCL');
    expect(journal).not.toContain('terminated by signal');
  });
});
