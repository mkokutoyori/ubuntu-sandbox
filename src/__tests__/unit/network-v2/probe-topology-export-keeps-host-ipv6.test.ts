/**
 * An exported topology must give back the IPv6 configuration typed on a host.
 *
 * Measured before: the interface export only carried `ipAddress`/`subnetMask`, so
 * a Linux or Windows host came back with its link-local address alone, no default
 * router and no route; the headquarters lab of the FortiGate book (21-siege-ipv6)
 * answered `Network is unreachable` after an import.
 *
 * On the previous commit 3 of 4 cases fall. The witness that holds either way is
 * the IPv4 address of the same host.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { exportTopology, importTopology } from '@/store/topologySerializer';

interface Typed { executeCommand(line: string): Promise<string> }

async function reopened(device: LinuxPC | WindowsPC): Promise<Typed> {
  const file = JSON.parse(JSON.stringify(exportTopology('probe', new Map([[device.getId(), device]]), [])));
  const { deviceInstances } = await importTopology(file);
  return [...deviceInstances.values()][0] as unknown as Typed;
}

describe('the IPv6 configuration of a host survives an export', () => {
  let pc: LinuxPC;

  beforeEach(async () => {
    pc = new LinuxPC('linux-pc', 'PC');
    await pc.executeCommand('sudo ip addr add 10.0.0.1/24 dev eth0');
    await pc.executeCommand('sudo ip -6 addr add 2001:db8:1::5/64 dev eth0');
    await pc.executeCommand('sudo ip -6 route add 2001:db8:9::/48 via 2001:db8:1::9');
    await pc.executeCommand('sudo ip -6 route add default via 2001:db8:1::1');
  });

  it('witness: the IPv4 address comes back', async () => {
    expect(await (await reopened(pc)).executeCommand('ip -4 addr show eth0')).toContain('10.0.0.1/24');
  });

  it('the address comes back once, the link-local one is not exported', async () => {
    const shown = await (await reopened(pc)).executeCommand('ip -6 addr show eth0');
    expect(shown.match(/2001:db8:1::5\/64/g)).toHaveLength(1);
    expect(shown.match(/scope link/g)).toHaveLength(1);
  });

  it('the static and default routes come back as they were', async () => {
    const before = await pc.executeCommand('ip -6 route show');
    expect(before).toContain('default via 2001:db8:1::1');
    expect(await (await reopened(pc)).executeCommand('ip -6 route show')).toBe(before);
  });

  it('a Windows host keeps its address too', async () => {
    const windows = new WindowsPC('windows-pc', 'WIN');
    const adapter = windows.getPorts()[0].getName();
    await windows.executeCommand(`netsh interface ipv6 add address "${adapter}" 2001:db8:1::6/64`);
    expect(await windows.executeCommand('ipconfig')).toContain('2001:db8:1::6');
    expect(await (await reopened(windows)).executeCommand('ipconfig')).toContain('2001:db8:1::6');
  });
});
