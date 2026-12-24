/*
 * Probe: `config system dns-server / set mode` and the settings of `config system dns-database` were stored and printed, never read.
 * Authorities: administration guide 7.6.2, "FortiGate DNS server" (forward to system DNS: "the local DNS database is bypassed"; recursive: the shadow
 * database first, then the system DNS) and page 650959 (dig of an entry of a zone with `authoritative disable`: `flags: qr rd ra`, TTL 86400);
 * CLI reference 7.6.7 (`non-recursive Public DNS database only`, `ipv6`, `canonical-name`).
 * Measured before: the three modes answered from every zone, with `aa` and without `ra`; `set status disable`, `set ttl` and `set view` decided
 * nothing; the AAAA and CNAME entries were dropped in silence. With git stash on src/network 7 of 9 fall; the 2 `witness` cases pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function lab(mode: string, zone: readonly string[] = [], entries: readonly string[] = []) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  for (const command of ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up']) await pc.executeCommand(command);
  for (const command of [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'next', 'end',
    'config system dns-server', 'edit "port2"', `set mode ${mode}`, 'next', 'end',
    'config system dns-database', 'edit "z"', 'set domain "lab.local"', ...zone,
    'config dns-entry', 'edit 1', 'set hostname "www"', 'set ip 192.168.20.10', 'next', ...entries, 'end', 'next', 'end',
  ]) await fgt.executeCommand(command);
  return (name: string, type = 'A') => pc.executeCommand(`dig @192.168.10.1 ${name} ${type}`);
}

const ANSWER = /www\.lab\.local\.\s+\d+\s+IN\s+A\s+192\.168\.20\.10/;

describe('the mode of the DNS server decides', () => {
  it('witness: recursive answers from the shadow database', async () => {
    expect(await (await lab('recursive'))('www.lab.local')).toMatch(ANSWER);
  });

  it('forward-only bypasses the local database', async () => {
    expect(await (await lab('forward-only'))('www.lab.local')).not.toMatch(ANSWER);
  });

  it('non-recursive answers from a public zone and refuses the others', async () => {
    expect(await (await lab('non-recursive', ['set view public']))('www.lab.local')).toMatch(ANSWER);
    expect(await (await lab('non-recursive'))('www.lab.local')).toContain('status: REFUSED');
  });

  it('recursive does not read a public zone', async () => {
    expect(await (await lab('recursive', ['set view public']))('www.lab.local')).not.toMatch(ANSWER);
  });
});

describe('the settings of the zone decide', () => {
  it('a zone that is not authoritative answers without aa, and offers recursion', async () => {
    const answer = await (await lab('recursive', ['set authoritative disable']))('www.lab.local');
    expect(answer).toContain(';; flags: qr rd ra; QUERY: 1, ANSWER: 1, AUTHORITY: 0');
    expect(answer).not.toContain('recursion requested but not available');
  });

  it('witness: an authoritative zone keeps aa', async () => {
    expect(await (await lab('recursive'))('www.lab.local')).toMatch(/;; flags: qr aa /);
  });

  it('the TTL of the zone applies to an entry that has none', async () => {
    expect(await (await lab('recursive'))('www.lab.local')).toMatch(/www\.lab\.local\.\s+86400\s/);
    expect(await (await lab('recursive', ['set ttl 300']))('www.lab.local')).toMatch(/www\.lab\.local\.\s+300\s/);
  });

  it('a disabled zone does not answer', async () => {
    expect(await (await lab('recursive', ['set status disable']))('www.lab.local')).not.toMatch(ANSWER);
  });

  it('AAAA and CNAME entries are served', async () => {
    const dig = await lab('recursive', [], ['edit 2', 'set type AAAA', 'set hostname "v6"', 'set ipv6 2001:db8::10', 'next',
      'edit 3', 'set type CNAME', 'set hostname "portal"', 'set canonical-name "www.lab.local"', 'next']);
    expect(await dig('v6.lab.local', 'AAAA')).toMatch(/v6\.lab\.local\.\s+\d+\s+IN\s+AAAA\s+2001:db8::10/);
    expect(await dig('portal.lab.local', 'CNAME')).toMatch(/portal\.lab\.local\.\s+\d+\s+IN\s+CNAME\s+www\.lab\.local/);
  });
});
