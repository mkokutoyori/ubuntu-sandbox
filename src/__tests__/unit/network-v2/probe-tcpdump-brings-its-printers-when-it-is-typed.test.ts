/*
 * The 157 printers of tcpdump weigh 0.9 MB and every Linux machine carried them, which took it past the 14 MB the guard on platforms allows.
 * They are now a module that a command line naming tcpdump brings before it runs, so a capture started in the background by the same line
 * still sees its first packet. The unit suite loads them up front: this file forgets them first, as in the browser.
 * Before the change the 3 cases fail, because the module to forget did not exist.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { __forgetTcpdumpRunner, tcpdumpWantedBy } from '@/network/devices/linux/network/tcpdump/TcpdumpProgram';

describe('the printers of tcpdump', () => {
  let server: LinuxServer;

  beforeEach(() => {
    server = new LinuxServer('linux-server', 'SRV', 0, 0);
    server.powerOn();
    __forgetTcpdumpRunner();
  });

  it('come with the first line that names the program, and the capture misses nothing', async () => {
    const shown = await server.executeCommand('tcpdump -i lo -n -c 1 icmp > /tmp/seen 2>&1 & sleep 1; ping -c 1 127.0.0.1 > /dev/null; sleep 1; cat /tmp/seen');
    expect(shown).toContain('127.0.0.1 > 127.0.0.1: ICMP echo request');
  });

  it('are not asked for by a line that does not name it', () => {
    expect(tcpdumpWantedBy('uname -a; cat /var/log/tcpdump-notes')).toBeNull();
    expect(tcpdumpWantedBy('sudo tcpdump -D')).not.toBeNull();
  });

  it('are asked for once', async () => {
    await server.executeCommand('tcpdump --version');
    expect(tcpdumpWantedBy('tcpdump -D')).toBeNull();
  });
});
