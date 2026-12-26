/*
 * A FortiGate whose syslog collector lives behind its own IPsec tunnel (the recovery site of the Lumiere lab). Measured before the fix: the
 * VPN event log introduced by 2231907df was forwarded while IKE was still negotiating, so the datagram asked for the tunnel being built and a
 * refused tunnel fed on its own failures. The records now wait until the negotiation has returned, and one wake sends at most two rounds.
 *
 * Discriminated with git stash: 1 of the 4 cases falls, the refused tunnel (more than twenty failures and 50 s for one ping). The two tunnels
 * that come up and the one without a collector pass either way: they are witnesses. The lost traffic itself is held by ecommerce-lumiere and
 * ecommerce-lumiere-tutorial, red on 2231907df and green with the fix.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

interface Site { readonly type: (...lines: string[]) => string; readonly fw: FortiGate }

function site(name: string, wan: string, peer: string, lan: string, remoteLan: string, key: string, collector: string | null): Site {
  const fw = new FortiGate('firewall-fortinet', name, 0, 0);
  const shell = new FortiShell(fw);
  const type = (...lines: string[]): string => lines.map((line) => shell.execute(line)).join('\n');
  type('config system interface',
    'edit "port1"', 'set mode static', `set ip ${lan}.1 255.255.255.0`, 'set allowaccess ping', 'next',
    'edit "port2"', 'set mode static', `set ip ${wan} 255.255.255.0`, 'set allowaccess ping', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "VPN"', 'set interface "port2"', 'set ike-version 2', `set remote-gw ${peer}`,
    `set psksecret "${key}"`, 'set proposal aes256-sha256', 'set dhgrp 14', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-P2"', 'set phase1name "VPN"', 'set proposal aes256-sha256', 'next', 'end',
    'config router static', 'edit 1', `set dst ${remoteLan}.0 255.255.255.0`, 'set device "VPN"', 'next', 'end',
    'config firewall policy',
    'edit 1', 'set srcintf "port1"', 'set dstintf "VPN"', 'set srcaddr "all"', 'set dstaddr "all"', 'set service "ALL"', 'set schedule "always"', 'set action accept', 'next',
    'edit 2', 'set srcintf "VPN"', 'set dstintf "port1"', 'set srcaddr "all"', 'set dstaddr "all"', 'set service "ALL"', 'set schedule "always"', 'set action accept', 'next', 'end');
  if (collector !== null) type('config log syslogd setting', 'set status enable', `set server "${collector}"`, 'end',
    'config log syslogd filter', 'set severity information', 'set forward-traffic enable', 'end');
  return { fw, type };
}

async function host(name: string, lan: string, gateway: Site): Promise<LinuxServer> {
  const machine = new LinuxServer('linux-server', name, 0, 0);
  new Cable(`lan-${name}`).connect(machine.getPort('eth0')!, gateway.fw.getPort('port1')!);
  await machine.executeCommand(`sudo ip addr add ${lan}.10/24 dev eth0`);
  await machine.executeCommand('sudo ip link set eth0 up');
  await machine.executeCommand(`sudo ip route add default via ${lan}.1`);
  return machine;
}

async function sites(options: { key?: string; loggedBy?: 'initiator' | 'responder' | 'nobody' } = {}): Promise<{ west: Site; client: LinuxServer }> {
  const loggedBy = options.loggedBy ?? 'initiator';
  const west = site('OUEST', '203.0.113.1', '203.0.113.2', '10.1.0', '10.2.0', 'Meule-Bise', loggedBy === 'initiator' ? '10.2.0.10' : null);
  const east = site('EST', '203.0.113.2', '203.0.113.1', '10.2.0', '10.1.0', options.key ?? 'Meule-Bise', loggedBy === 'responder' ? '10.1.0.10' : null);
  new Cable('wan').connect(west.fw.getPort('port2')!, east.fw.getPort('port2')!);
  await host('collecteur', '10.2.0', east);
  return { west, client: await host('client', '10.1.0', west) };
}

const vpnLog = (gate: Site): string => gate.type('execute log filter reset', 'execute log filter category event',
  'execute log filter field subtype vpn', 'execute log filter view-lines 100', 'execute log display');

describe('VPN events sent through the tunnel they describe', () => {
  it.each(['initiator', 'responder'] as const)('the tunnel carries the traffic when the %s logs through it', async (loggedBy) => {
    const { west, client } = await sites({ loggedBy });
    expect(await client.executeCommand('ping -c 3 10.2.0.10')).toMatch(/3 packets transmitted, 3 received/);
    expect(vpnLog(west)).toMatch(/action="tunnel-up"/);
    expect(vpnLog(west)).not.toMatch(/negotiate_error/);
  });

  it('the same tunnel without a collector (witness)', async () => {
    const { client } = await sites({ loggedBy: 'nobody' });
    expect(await client.executeCommand('ping -c 3 10.2.0.10')).toMatch(/3 packets transmitted, 3 received/);
  });

  it('a refused tunnel does not feed on its own failures', async () => {
    const { west, client } = await sites({ key: 'Autre-Cle' });
    expect(await client.executeCommand('ping -c 1 10.2.0.10')).toMatch(/0 received/);
    const failures = vpnLog(west).match(/negotiate_error/g)?.length ?? 0;
    expect(failures).toBeGreaterThan(0);
    expect(failures).toBeLessThan(20);
  });
});
