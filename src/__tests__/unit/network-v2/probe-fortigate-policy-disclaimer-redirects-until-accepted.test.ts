/**
 * FortiOS `config firewall policy` / `set disclaimer enable` (FortiOS CLI Reference, firewall policy): a user whose address has not
 * accepted the disclaimer is redirected to the authentication portal (303 See Other, Location .../fgtauth, the captive-portal
 * answer of this simulator) and the policy only lets traffic through once the disclaimer is accepted.
 *
 * Measured on the base: `disclaimer` was refused as "not modelled" (2 of 4 cases fall; the CLI acceptance case and the witness pass either way); the witness (a policy without disclaimer lets the
 * page through) passes either way and bounds them.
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

async function lab(disclaimer: boolean) {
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
  await srv.executeCommand('systemctl start nginx');
  for (const line of [
    'config system interface', 'edit port1', 'set mode static', 'set ip 10.9.9.1 255.255.255.0', 'set allowaccess ping http', 'next',
    'edit wan1', 'set mode static', 'set ip 11.1.1.2 255.255.255.240', 'next', 'end',
    'config firewall policy', 'edit 1', 'set name web', 'set srcintf port1', 'set dstintf wan1', 'set action accept',
    'set srcaddr all', 'set dstaddr all', 'set service ALL', ...(disclaimer ? ['set disclaimer enable'] : []), 'next', 'end',
  ]) await fw.executeCommand(line);
  return { pc, fw };
}

describe('FortiGate policy disclaimer', () => {
  it('witness: without a disclaimer the page goes through', async () => {
    const { pc } = await lab(false);
    expect(await pc.executeCommand('curl -s http://11.1.1.5/')).toMatch(/nginx/i);
  });

  it('is accepted by the CLI and shown in the policy', async () => {
    const { fw } = await lab(true);
    expect(await fw.executeCommand('show firewall policy 1')).toContain('set disclaimer enable');
  });

  it('redirects an HTTP request to the portal until the disclaimer is accepted', async () => {
    const { pc } = await lab(true);
    const answer = await pc.executeCommand('curl -s -i http://11.1.1.5/');
    expect(answer).toMatch(/HTTP\/1\.1 303/);
    expect(answer).toMatch(/Location: http:\/\/10\.9\.9\.1:1000\/fgtauth/);
    expect(answer).not.toMatch(/nginx/i);
  });

  it('lets the traffic through after the disclaimer was accepted on the portal', async () => {
    const { pc } = await lab(true);
    await pc.executeCommand('curl -s -i http://11.1.1.5/');
    await pc.executeCommand('curl -s -d action=accept http://10.9.9.1:1000/');
    expect(await pc.executeCommand('curl -s http://11.1.1.5/')).toMatch(/nginx/i);
  });
});
