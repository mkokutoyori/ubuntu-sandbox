/**
 * FortiGate : `config router static` / `set blackhole enable` (FortiOS CLI Reference, router static).
 *
 * Measured on the base: the flag was parsed into DeclaredStaticRoute and then ignored (the route was never installed, so
 * `get router info routing-table static` did not list it and the traffic used the connected route), 2 of 3 cases fall:
 * the routing-table line (`S  <prefix> [distance/0] is a summary, Null`) and the drop of a flow forwarded through the firewall.
 * The witness (the host reaches the server with no blackhole route) passes in both states and bounds the drop case.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { createDevice, resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

type Cli = { executeCommand(c: string): Promise<string> };

async function run(device: Cli, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

async function lab(extra: readonly string[]) {
  const sw1 = new GenericSwitch('switch-generic', 'sw1', 8, 0, 0);
  const sw2 = new GenericSwitch('switch-generic', 'sw2', 8, 0, 0);
  const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli & { getPort(n: string): unknown };
  const pc = new LinuxPC('linux-pc', 'HOST', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
  new Cable('1').connect(pc.getPorts()[0], sw1.getPorts()[0]);
  new Cable('2').connect(sw1.getPorts()[7], fw.getPort('port1') as never);
  new Cable('3').connect(fw.getPort('wan1') as never, sw2.getPorts()[0]);
  new Cable('4').connect(srv.getPorts()[0], sw2.getPorts()[1]);
  pc.getPorts()[0].configureIP(new IPAddress('10.9.9.10'), new SubnetMask('255.255.255.0'));
  pc.setDefaultGateway(new IPAddress('10.9.9.1'));
  srv.getPorts()[0].configureIP(new IPAddress('11.1.1.5'), new SubnetMask('255.255.255.240'));
  srv.setDefaultGateway(new IPAddress('11.1.1.2'));
  await run(fw, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 10.9.9.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit wan1', 'set mode static', 'set ip 11.1.1.2 255.255.255.240', 'set allowaccess ping', 'next', 'end',
    'config firewall policy', 'edit 1', 'set name all', 'set srcintf port1', 'set dstintf wan1', 'set action accept',
    'set srcaddr all', 'set dstaddr all', 'set service ALL', 'next', 'end',
    ...extra,
  ]);
  return { fw, pc };
}

const BLACKHOLE = ['config router static', 'edit 999', 'set dst 11.1.1.5 255.255.255.255', 'set blackhole enable', 'next', 'end'];

describe('FortiGate static blackhole route', () => {
  it('witness: the host reaches the server through the firewall', async () => {
    const { pc } = await lab([]);
    expect(await pc.executeCommand('ping -c 2 11.1.1.5')).toContain('2 received');
  });

  it('lists the route as a summary to Null', async () => {
    const { fw } = await lab(BLACKHOLE);
    expect(await fw.executeCommand('get router info routing-table static')).toMatch(/S\s+11\.1\.1\.5\/32 \[\d+\/0\] is a summary, Null/);
  });

  it('drops the flow to the blackholed destination', async () => {
    const { pc } = await lab(BLACKHOLE);
    expect(await pc.executeCommand('ping -c 2 -W 1 11.1.1.5')).toContain('0 received');
  });
});
