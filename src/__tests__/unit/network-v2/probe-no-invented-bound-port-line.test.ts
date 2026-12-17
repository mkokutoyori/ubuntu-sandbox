/**
 * Probe — starting a unit that listens writes no `systemd[1]: X.service: bound port N (source: ...)` line.
 *
 * Measured before the fix: every unit start that opened a port appended that line to
 * /var/log/messages. systemd 249 has no such message (unit.c, service.c and job.c log
 * `Starting %s...`, `Started %s.`, never a port), and Ubuntu 22.04 has no /var/log/messages:
 * the rsyslog 50-default.conf of the jammy package keeps that rule commented out.
 *
 * `git stash push -- src/network`: 2 of the 3 cases fail before the fix. The witness (nginx
 * really listens and systemd's own start lines are in the journal) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

describe('a listening unit writes no invented port line', () => {
  it('[witness] nginx listens on 80 and systemd writes its own start lines', async () => {
    const server = new LinuxServer('linux-server', 'srv', 0, 0);
    await server.executeCommand('systemctl restart nginx');
    expect(await server.executeCommand('ss -tln')).toMatch(/:80\b/);
    expect(await server.executeCommand('journalctl -u nginx --no-pager'))
      .toContain('systemd[1]: Started A high performance web server and a reverse proxy server.');
  });

  it('[fails before] /var/log/messages does not exist on Ubuntu 22.04', async () => {
    const server = new LinuxServer('linux-server', 'srv', 0, 0);
    await server.executeCommand('systemctl restart nginx');
    expect(await server.executeCommand('cat /var/log/messages'))
      .toBe('cat: /var/log/messages: No such file or directory');
  });

  it('[fails before] no file of /var/log names a bound port', async () => {
    const server = new LinuxServer('linux-server', 'srv', 0, 0);
    await server.executeCommand('systemctl restart nginx');
    expect(await server.executeCommand('grep -r "bound port" /var/log')).toBe('');
  });
});
