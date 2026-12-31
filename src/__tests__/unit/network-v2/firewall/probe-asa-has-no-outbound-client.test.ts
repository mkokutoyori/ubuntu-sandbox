/*
 * Probe: the ASA has no outbound telnet or SSH client, and the simulated one refuses the command as the real one does.
 * Sources: the ASA command reference describes `telnet` and `ssh` as access to the box only; an operator typing `ASA# telnet domain.com 25` got the
 * `Invalid input` marker (experts-exchange 24006102, Cisco Learning Network 68544, read through a search engine). The hidden `debug menu ssh` of
 * the TAC (gist.github.com/rdapaz/679c16075eb21e1e7a0255f1038bbbf8, unofficial) tests a login and gives no session.
 * All 5 cases pass on the previous sources too: they pin an answer that was already the right one. The ping of each case is the witness of the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

const INVALID = 'ERROR: % Invalid input detected at \'^\' marker.';

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

async function lab() {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  new Cable('out').connect(fw.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
  for (const line of ['sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip link set eth0 up']) await server.executeCommand(line);
  for (const line of ['enable', 'configure terminal', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'end']) await fw.executeCommand(line);
  await fw.executeCommand('ping 203.0.113.10 repeat 1');
  return { fw, framesSent: () => fw.getPort('GigabitEthernet0/1')!.getCounters().framesOut };
}

describe('no outbound client', () => {
  it.each(['telnet 203.0.113.10', 'telnet 203.0.113.10 25', 'ssh 203.0.113.10', 'ssh admin@203.0.113.10', 'ssh -l admin 203.0.113.10'])('`%s` is refused and sends nothing', async (line) => {
    const { fw, framesSent } = await lab();
    const before = framesSent();
    expect(await fw.executeCommand(line)).toBe(INVALID);
    await fw.executeCommand('configure terminal');
    expect(await fw.executeCommand(line)).toMatch(/^ERROR: %/);
    await fw.executeCommand('end');
    expect(framesSent()).toBe(before);
    expect(await fw.executeCommand('ping 203.0.113.10 repeat 1')).toContain('100 percent');
    expect(framesSent()).toBe(before + 1);
  });
});
