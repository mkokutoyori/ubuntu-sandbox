/**
 * A URL blocked by a flow-mode web filter stays blocked for the whole session: when the client retransmits the refused request, the
 * firewall does not let it through the second time (the stream reassembler no longer saw a fresh payload, so the retransmission used to
 * proceed as "no-payload").
 *
 * MESURÉ avant correctif (git stash de src/network) : 1 cas sur 2 tombe — `curl -m 5` (assez long pour retransmettre) recevait la page
 * interdite ; le témoin (un hôte hors liste, même session de test) passe dans les deux états.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

interface Cmd { executeCommand(cmd: string): Promise<string> }

async function type(device: Cmd, commands: string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function laboratory() {
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC-LAN', -200, 0);
  const server = new LinuxServer('linux-server', 'SRV-DMZ', 200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('dmz').connect(fgt.getPort('port3')!, server.getPort('eth0')!);
  await type(pc, ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(server, ['sudo ip addr add 192.168.20.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.20.1', 'systemctl start nginx']);
  await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config webfilter urlfilter', 'edit 1', 'set name "L"', 'config entries', 'edit 1', 'set url "example.com"', 'set type simple', 'set action block', 'next', 'end', 'next', 'end',
    'config webfilter profile', 'edit "W"', 'set feature-set flow', 'config web', 'set urlfilter-table 1', 'end', 'next', 'end',
    'config firewall policy', 'edit 1', 'set name "p"', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"', 'set service "ALL"',
    'set action accept', 'set utm-status enable', 'set inspection-mode flow', 'set webfilter-profile "W"', 'next', 'end',
  ]);
  return { pc };
}

describe('a blocked URL stays blocked when the client retransmits', () => {
  it('witness: a host outside the list is served with the same patient client', async () => {
    const { pc } = await laboratory();
    expect(await pc.executeCommand('curl -sS -m 5 -H "Host: autre.test" http://192.168.20.10/')).toContain('nginx');
  });

  it('the listed host never gets the page, even with time to retransmit', async () => {
    const { pc } = await laboratory();
    expect(await pc.executeCommand('curl -sS -m 5 -H "Host: example.com" http://192.168.20.10/')).not.toContain('nginx');
  });
});
