/*
 * Probe: measured with journalctl on ORA-PRD of the Lumiere lab, every sqlplus session ended with `kernel: oracleORCL[55] terminated by signal SIGKILL`, one line per session
 * and per logon the lab performed, although a session that logs off exits by itself. The Oracle adapter reaps the process-table entry of a closed dedicated server process
 * with a silent SIGKILL (bookkeeping, as the comment on LinuxProcessManager.kill says: not a signal anyone delivered), but the exit event still carried the signal, and the
 * journal projection logged every signal-driven exit as a kernel message. A silent reap now reports a normal exit (status 0).
 *
 * The first witness used to say that a real `kill -9` IS logged by the kernel. That was the defect itself: Linux 5.15 writes nothing to the ring buffer when a process is
 * killed by a signal (only the OOM killer and fatal faults print), so the `terminated by signal` line was an invention of the projection and has been removed. The witness
 * now proves the journal is read at all (a `logger` line appears, as journalctl prints it: `probe[pid]:`, the pid being the _PID journald took from the credentials) while
 * neither a real kill -9 nor the sqlplus sessions leave a kernel line. The sessions are proven to have run by their own output, since a dedicated server process that
 * starts and exits writes nothing to the journal of a real host either.
 *
 * Discriminated with git stash on src: 1 of 2 falls before the fix; the witness (a real kill -9 leaves no kernel line, a logger line is seen) falls before the second fix.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

beforeEach(() => { __setSuperuserIsOsdba(true); EquipmentRegistry.getInstance().clear(); resetAllOracleInstances(); });

describe('the journal of an Oracle server', () => {
  it('WITNESS: a real kill -9 leaves no kernel line, and a logger line proves the journal is read', async () => {
    const server = new LinuxServer('linux-server', 'ORA');
    await server.executeCommand('sleep 300 &');
    await server.executeCommand('kill -9 $!');
    await server.executeCommand('logger -t probe journal-read');
    const journal = await server.executeCommand('journalctl --no-pager');
    expect(journal).toMatch(/ probe\[\d+\]: journal-read$/m);
    expect(journal).not.toContain('terminated by signal');
    expect(journal).not.toContain('received signal');
  });

  it('sqlplus sessions that log off normally leave no termination by signal', async () => {
    const server = new LinuxServer('linux-server', 'ORA');
    for (let i = 0; i < 3; i++) {
      const output = await server.executeCommand("sqlplus -s / as sysdba <<'EOF'\nSELECT 1 FROM dual;\nEXIT\nEOF");
      expect(output).toMatch(/^\s+1$/m);
    }
    const journal = await server.executeCommand('journalctl --no-pager');
    expect(journal).toContain('Started Oracle Database (SID=ORCL).');
    expect(journal).not.toContain('terminated by signal');
  });
});
