/**
 * Measured on the lab of the Windows Server book: `ping` of an address nobody holds behind the router printed two "Reply from ...
 * Destination host unreachable." lines followed by "Received = 0, Lost = 2 (100% loss)", and the replies came from the address of the
 * far interface of the router.
 *
 * Authority: Windows counts every ICMP answer as received, only a success feeds the round trip block (ping.c of ReactOS, EchosReceived
 * and EchosSuccessful; the capture of learn.microsoft.com/answers/a/1957879 shows "Destination host unreachable" with 0% loss). RFC 1812
 * section 4.3.2.4: a router sources an ICMP error from the interface over which it is transmitted.
 *
 * Discrimination (production files of c0318a12a put back): 4 of the 5 cases fall; "counts a real echo and prints its round trip" passes
 * either way, it is the witness that the lab routes.
 */
import { describe, it, expect } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';

async function routedLab(): Promise<WindowsPC> {
  const router = new CiscoRouter('R1', 0, 0);
  const near = new WindowsPC('windows-pc', 'NEAR', 0, 0);
  const far = new WindowsPC('windows-pc', 'FAR', 0, 0);
  new Cable('near').connect(near.getPort('eth0')!, router.getPort('GigabitEthernet0/0')!);
  new Cable('far').connect(far.getPort('eth0')!, router.getPort('GigabitEthernet0/1')!);
  for (const line of ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/1', 'ip address 10.0.2.1 255.255.255.0', 'no shutdown', 'end']) await router.executeCommand(line);
  await near.executeCmdCommand('netsh interface ip set address name="eth0" static 10.0.1.10 255.255.255.0 10.0.1.1');
  await far.executeCmdCommand('netsh interface ip set address name="eth0" static 10.0.2.10 255.255.255.0 10.0.2.1');
  return near;
}

describe('ping on Windows: an error message is a reply', () => {
  it('counts the unreachable messages of the router as received', async () => {
    const out = await (await routedLab()).executeCmdCommand('ping -n 2 10.0.2.77');
    expect(out).toContain('Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),');
    expect(out).not.toContain('Approximate round trip times');
  });

  it('shows the router answering from the interface of the machine that asked', async () => {
    const out = await (await routedLab()).executeCmdCommand('ping -n 2 10.0.2.77');
    expect(out.match(/Reply from 10\.0\.1\.1: Destination host unreachable\./g)).toHaveLength(2);
    expect(out).not.toContain('Reply from 10.0.2.1');
  });

  it('counts the refusal the machine sends itself for a silent neighbour', async () => {
    const out = await (await routedLab()).executeCmdCommand('ping -n 2 10.0.1.77');
    expect(out.match(/Reply from 10\.0\.1\.10: Destination host unreachable\./g)).toHaveLength(2);
    expect(out).toContain('Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),');
  });

  it('counts an expired TTL as received', async () => {
    const out = await (await routedLab()).executeCmdCommand('ping -n 2 -i 1 10.0.2.10');
    expect(out.match(/Reply from 10\.0\.1\.1: TTL expired in transit\./g)).toHaveLength(2);
    expect(out).toContain('Received = 2, Lost = 0 (0% loss),');
  });

  it('counts a real echo and prints its round trip', async () => {
    const out = await (await routedLab()).executeCmdCommand('ping -n 2 10.0.2.10');
    expect(out).toContain('Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),');
    expect(out).toContain('Approximate round trip times');
  });
});
