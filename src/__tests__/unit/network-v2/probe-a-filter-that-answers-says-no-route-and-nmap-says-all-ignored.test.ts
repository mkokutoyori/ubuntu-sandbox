/*
 * A Cisco ACL deny answers with ICMP destination unreachable, code 13 (communication administratively prohibited).
 * Linux 5.15 net/ipv4/icmp.c `icmp_err_convert[]` turns code 13 (ICMP_PKT_FILTERED) and code 10 (ICMP_HOST_ANO) into
 * EHOSTUNREACH, and code 9 (ICMP_NET_ANO) into ENETUNREACH; only ICMPv6 code 1 (administratively prohibited) is EACCES
 * (net/ipv6/icmp.c `tab_unreach`). The TCP stack answered EACCES for all of them, so `nc` said "Permission denied"
 * where Linux says "No route to host"; the UDP path already used the right table, and TCP now reads it too.
 * nmap 7.94 output.cc `printportoutput`: when every scanned port is in an ignored state, it first writes
 * "All %d scanned ports on %s are in ignored states.", and the plural of each "Not shown" part follows the count of
 * the STATE (`plist->getStateCounts(istate)`), not of the reason group.
 *
 * Measured with `git stash push -u -- src/network`: 3 of 4 cases fall before the fix.
 * Witness passing either way: "a port the ACL lets through still connects", which proves the lab routes and the
 * refusal comes from the ACL.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';

async function lab(): Promise<{ inside: LinuxPC; outside: LinuxPC }> {
  const router = new CiscoRouter('R1');
  const outside = new LinuxPC('linux-pc', 'OUT');
  const inside = new LinuxPC('linux-pc', 'IN');
  new Cable('1').connect(outside.getPort('eth0')!, router.getPort('GigabitEthernet0/0')!);
  new Cable('2').connect(inside.getPort('eth0')!, router.getPort('GigabitEthernet0/1')!);
  for (const line of [
    'enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/1', 'ip address 10.0.2.1 255.255.255.0', 'no shutdown', 'exit',
    'ip access-list extended FROM-OUTSIDE', 'permit tcp any any eq 22', 'deny ip any any', 'exit',
    'interface GigabitEthernet0/0', 'ip access-group FROM-OUTSIDE in', 'end',
  ]) await router.executeCommand(line);
  await outside.executeCommand('sudo ip addr add 10.0.1.10/24 dev eth0; sudo ip route add default via 10.0.1.1');
  await inside.executeCommand('sudo ip addr add 10.0.2.10/24 dev eth0; sudo ip route add default via 10.0.2.1');
  return { inside, outside };
}

describe('a filter that answers says no route, and nmap says all ignored', () => {
  it('a port the ACL lets through still connects', async () => {
    const { outside } = await lab();
    expect(await outside.executeCommand('nc -zv -w 1 10.0.2.10 22')).toMatch(/succeeded!/);
  });

  it('nc reports EHOSTUNREACH for an administratively prohibited answer, as icmp_err_convert does', async () => {
    const { outside } = await lab();
    expect(await outside.executeCommand('nc -zv -w 1 10.0.2.10 80')).toBe('nc: connect to 10.0.2.10 port 80 (tcp) failed: No route to host');
  });

  it('nmap says every port is in an ignored state when none is shown', async () => {
    const { outside } = await lab();
    const out = await outside.executeCommand('sudo nmap -Pn -p 23-130 10.0.2.10');
    expect(out).toMatch(/^All 108 scanned ports on 10\.0\.2\.10 are in ignored states\.\nNot shown: /m);
  });

  it('the plural of a Not shown part follows the count of its state', async () => {
    const { outside } = await lab();
    const out = await outside.executeCommand('sudo nmap -Pn -p 23-130 10.0.2.10');
    const line = out.split('\n').find((text) => text.startsWith('Not shown: ')) ?? '';
    for (const part of line.slice('Not shown: '.length).split(', ')) expect(part).toMatch(/^\d+ filtered tcp ports \(/);
  });
});
