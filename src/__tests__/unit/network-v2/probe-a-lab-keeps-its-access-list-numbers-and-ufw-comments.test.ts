/*
 * Three facts a saved laboratory lost. (1) A named access list with a hole in its numbers was exported without them, so the list
 * came back renumbered and a later `27 permit ...` landed elsewhere. (2) `ufw allow PORT comment 'text'` was refused, the comment
 * being read on the long form only. (3) SSH_CONNECTION named the first address of the server instead of the one the client dialled.
 * Authorities: Cisco IOS Security Command Reference, `ip access-list resequence` (10 by 10); ufw 0.36.1, src/parser.py; sshd(8).
 * Before the change 5 of the 7 cases fail. Passing either way: the list that follows the numbering of IOS (non-regression: its
 * numbers stay implicit) and the comment on the full form (witness).
 */
import { describe, it, expect } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

async function typed(router: CiscoRouter, lines: readonly string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await router.executeCommand(line);
  return last;
}

const LIST = ['enable', 'configure terminal', 'ip access-list extended DEPUIS-INTERNET'];

describe('the numbers of a named access list in the running configuration', () => {
  it('stay visible when re-reading the text would number the entries otherwise', async () => {
    const router = new CiscoRouter('R1');
    router.powerOn();
    await typed(router, [...LIST, 'permit tcp any host 192.0.2.10 eq 443', 'permit icmp any any', 'deny ip any any', 'no 20', 'end']);
    const shown = await typed(router, ['enable', 'show running-config | section access-list']);
    expect(shown).toMatch(/^ permit tcp any host 192\.0\.2\.10 eq 443$/m);
    expect(shown).toMatch(/^ 30 deny ip any any$/m);
  });

  it('stay implicit when the list follows the numbering of IOS', async () => {
    const router = new CiscoRouter('R1');
    router.powerOn();
    await typed(router, [...LIST, 'permit tcp any host 192.0.2.10 eq 443', 'permit icmp any any', 'end']);
    const shown = await typed(router, ['enable', 'show running-config | section access-list']);
    expect(shown).toMatch(/^ permit icmp any any$/m);
    expect(shown).not.toMatch(/^ 20 /m);
  });

  it('come back the same after the text is typed in another router', async () => {
    const first = new CiscoRouter('R1');
    first.powerOn();
    await typed(first, [...LIST, 'permit tcp any host 192.0.2.10 eq 443', 'permit icmp any any', 'deny ip any any', 'no 20', 'end']);
    const text = (await typed(first, ['enable', 'show running-config | section access-list'])).split('\n').filter((line) => line.trim() !== '' && line !== '!');
    const second = new CiscoRouter('R2');
    second.powerOn();
    await typed(second, ['enable', 'configure terminal', ...text, 'end']);
    expect(await typed(second, ['enable', 'show access-lists DEPUIS-INTERNET'])).toBe(await typed(first, ['enable', 'show access-lists DEPUIS-INTERNET']));
  });
});

describe('a comment on a ufw rule', () => {
  const server = async (): Promise<LinuxServer> => {
    const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
    srv.powerOn();
    await srv.executeCommand('ufw --force enable');
    return srv;
  };

  it('is accepted on the short form', async () => {
    const srv = await server();
    await srv.executeCommand("ufw allow 51820/udp comment 'WireGuard'");
    expect(await srv.executeCommand('ufw status')).toMatch(/^51820\/udp +ALLOW +Anywhere +# WireGuard$/m);
  });

  it('is accepted on the full form', async () => {
    const srv = await server();
    await srv.executeCommand("ufw allow from 192.0.2.7 to any port 22 proto tcp comment 'Camille'");
    expect(await srv.executeCommand('ufw status')).toMatch(/^22\/tcp +ALLOW +192\.0\.2\.7 +# Camille$/m);
  });

  it('demands its text in the words of ufw', async () => {
    const srv = await server();
    expect(await srv.executeCommand('ufw allow 51820/udp comment')).toBe("ERROR: Option 'comment' missing required argument");
  });
});

describe('what an ssh session says of its two ends', () => {
  it('SSH_CONNECTION carries the address the client dialled, not the first one of the server', async () => {
    const win = new WindowsPC('windows-pc', 'WIN', 0, 0);
    const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
    win.powerOn();
    srv.powerOn();
    const mask = new SubnetMask('255.255.255.0');
    new Cable('c').connect(win.getPorts()[0], srv.getPorts()[1]);
    srv.getPorts()[0].configureIP(new IPAddress('10.1.0.1'), mask);
    srv.getPorts()[1].configureIP(new IPAddress('10.2.0.1'), mask);
    win.getPorts()[0].configureIP(new IPAddress('10.2.0.2'), mask);
    await srv.executeCommand('useradd -m -s /bin/bash alice; ssh-keygen -q -t ed25519 -N "" -f /root/k; install -d -m 700 -o alice -g alice /home/alice/.ssh; cp /root/k.pub /home/alice/.ssh/authorized_keys; chown alice:alice /home/alice/.ssh/authorized_keys; chmod 600 /home/alice/.ssh/authorized_keys');
    win.getFileSystem().mkdirp('C:\\Users\\User\\.ssh');
    win.getFileSystem().createFile('C:\\Users\\User\\.ssh\\id_ed25519', `${await srv.executeCommand('cat /root/k')}\n`);
    expect(await win.executeCommand('ssh alice@10.2.0.1 printenv SSH_CONNECTION')).toMatch(/^10\.2\.0\.2 \d+ 10\.2\.0\.1 22$/m);
  });
});
