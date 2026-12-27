/*
 * Probe: the SSL-VPN and the HTTPS administration on the same TCP port.
 *
 * Measured before: `set port 443` followed by `end` answered `SSL-VPN cannot listen on port 443.` and no portal was served, while 443 is the
 * default of both services on the real box; `port` defaulted to 10443, and `port-precedence` was stored and read by nothing.
 *
 * Authorities. Default port 443: the capture of FortiOS 7.6.2 (fixtures/fortios-7.6.2-uncovered-capture.json, `show` prints `set port 443`).
 * port-precedence: the help text of the CLI reference 7.4.12 ("Enable means that if SSL-VPN connections are allowed on an interface admin GUI
 * connections are blocked on that interface") and the Fortinet community article 196064. Text of the warning: a Fortinet staff answer that
 * quotes the CLI (community thread 228531).
 *
 * Discriminated on ad419ea0d: 6 of 7 fall. The one that passes either way is the WITNESS (two different ports, each its own service).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Typist { executeCommand(line: string): Promise<string> }

const type = async (device: Typist, ...lines: string[]): Promise<string> => {
  const said: string[] = [];
  for (const line of lines) said.push(await device.executeCommand(line));
  return said.join('\n');
};

let clock: VirtualTimeScheduler;
beforeEach(() => {
  restoreProductionDefaults();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const WAN = '198.51.100.1';
const LAN = '192.168.1.99';

async function lab(wanAccess: string, ...settings: string[]) {
  const gateway = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const outside = new LinuxPC('linux-pc', 'OUT', 100, 0);
  const inside = new LinuxPC('linux-pc', 'IN', 200, 0);
  new Cable('wan').connect(outside.getPort('eth0')!, gateway.getPort('port1')!);
  new Cable('lan').connect(inside.getPort('eth0')!, gateway.getPort('port2')!);
  await type(gateway,
    'config system interface', 'edit port1', 'set mode static', `set ip ${WAN} 255.255.255.0`, `set allowaccess ${wanAccess}`, 'next',
    'edit port2', `set ip ${LAN} 255.255.255.0`, 'set allowaccess ping https', 'next', 'end');
  await type(outside, 'sudo ip addr add 198.51.100.10/24 dev eth0', 'sudo ip route add default via 198.51.100.1');
  await type(inside, 'sudo ip addr add 192.168.1.10/24 dev eth0');
  const said = await type(gateway, 'config vpn ssl settings', 'set status enable', 'set servercert "Fortinet_Factory"', ...settings,
    'set source-interface port1', 'set source-address all', 'set default-portal full-access', 'end');
  return { gateway, outside, inside, said };
}

async function page(client: LinuxPC, address: string, port = 443): Promise<'ssl-vpn' | 'administration' | 'closed'> {
  let answer: string | null = null;
  void client.executeCommand(`curl -sk -m 2 https://${address}:${port}/remote/login`).then((text) => { answer = text; });
  for (let step = 0; answer === null && step < 200; step++) {
    await new Promise((resolve) => setImmediate(resolve));
    if (answer === null && step > 20) clock.advance(100);
  }
  if ((answer ?? '') === '') return 'closed';
  return (answer ?? '').includes('SSL-VPN') ? 'ssl-vpn' : 'administration';
}

describe('SSL-VPN and administration on one port', () => {
  it('WITNESS: on two different ports each service answers on its own', async () => {
    const { outside, inside } = await lab('ping', 'set port 10443');
    expect(await page(outside, WAN, 10443)).toBe('ssl-vpn');
    expect(await page(outside, WAN)).toBe('closed');
    expect(await page(inside, LAN)).toBe('administration');
  });

  it('443 is the default port, and choosing it is a warning, not a refusal', async () => {
    const { gateway, said } = await lab('ping', 'set port 443');
    expect(said.trim()).toBe(['Warning: SSL-VPN is using the same port number as administrative HTTPS GUI access.',
      'If both are set to 443 and you have enabled port-precedence in the SSL-VPN settings,',
      'you may have issues connecting to the administrative HTTPS GUI access. To resolve',
      'this, you may change the administrative HTTPS GUI port or the SSL-VPN port.'].join('\n'));
    expect(await gateway.executeCommand('show vpn ssl settings')).toContain('set port 443');
  });

  it('without a port the portal answers on 443 outside, and the administration keeps 443 inside', async () => {
    const { outside, inside } = await lab('ping');
    expect(await page(outside, WAN)).toBe('ssl-vpn');
    expect(await page(inside, LAN)).toBe('administration');
  });

  it('port-precedence decides on the interface that allows both', async () => {
    const { gateway, outside } = await lab('ping https');
    expect(await page(outside, WAN)).toBe('ssl-vpn');
    await type(gateway, 'config vpn ssl settings', 'set port-precedence disable', 'end');
    expect(await page(outside, WAN)).toBe('administration');
  });

  it('without precedence the portal still answers where the administration is not allowed', async () => {
    const { outside } = await lab('ping', 'set port-precedence disable');
    expect(await page(outside, WAN)).toBe('ssl-vpn');
  });

  it('an administration port moved onto the one of the portal afterwards is shared too', async () => {
    const { gateway, outside, inside } = await lab('ping', 'set port 4443');
    await type(gateway, 'config system global', 'set admin-sport 4443', 'end');
    expect(await page(outside, WAN, 4443)).toBe('ssl-vpn');
    expect(await page(inside, LAN, 4443)).toBe('administration');
  });

  it('switching the portal off gives the port back to the administration alone', async () => {
    const { gateway, outside, inside } = await lab('ping');
    expect(await page(outside, WAN)).toBe('ssl-vpn');
    await type(gateway, 'config vpn ssl settings', 'set status disable', 'end');
    expect(await page(outside, WAN)).toBe('closed');
    expect(await page(inside, LAN)).toBe('administration');
  });
});
