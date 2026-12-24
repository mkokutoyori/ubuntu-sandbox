/**
 * `config router bgp` / `config redistribute` and `redistribute6` (FortiOS 7.6.2 build3462 captured on the reference unit: five predefined keyed blocks, connected, rip, ospf, static, isis, with `status` and `route-map`).
 * `redistribute connected|static` is evaluated: the BGP engine originates the connected networks or the static routes of the unit, filtered by the route-map named on the entry, with origin incomplete; a disabled entry originates nothing.
 * rip, ospf and isis sources and the IPv6 table are stored and rendered only (see TODO.md).
 * Measured before the fix: 4 of 6 cases fall (connected, route-map filter, static, show/get); the witness (no redistribution, the Cisco learns nothing) and the disabled entry (nothing originated) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Shell { executeCommand(command: string): Promise<string> }

async function type(device: Shell, commands: readonly string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const PERMIT_16 = ['config router prefix-list', 'edit "only16"', 'config rule', 'edit 1', 'set prefix 172.16.0.0 255.255.0.0', 'set action permit', 'next', 'end', 'next', 'end',
  'config router route-map', 'edit "keep16"', 'config rule', 'edit 1', 'set match-ip-address "only16"', 'next', 'end', 'next', 'end'];

async function lab(redistributeLines: readonly string[]) {
  const firewall = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const cisco = new CiscoRouter('R1', 200, 0);
  new Cable('transit').connect(firewall.getPort('port2')!, cisco.getPort('GigabitEthernet0/0')!);
  await type(firewall, [...PERMIT_16,
    'config system interface', 'edit port1', 'set ip 172.16.0.1 255.255.0.0', 'next',
    'edit port3', 'set ip 172.17.0.1 255.255.0.0', 'next',
    'edit port2', 'set ip 10.9.0.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config router static', 'edit 1', 'set dst 192.168.50.0 255.255.255.0', 'set gateway 10.9.0.2', 'set device port2', 'next', 'end']);
  await type(cisco, ['enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'ip address 10.9.0.2 255.255.255.0', 'no shutdown', 'exit',
    'router bgp 65002', 'bgp router-id 2.2.2.2', 'neighbor 10.9.0.1 remote-as 65001', 'end']);
  await type(firewall, ['config router bgp', 'set as 65001', 'set router-id 1.1.1.1',
    'config neighbor', 'edit "10.9.0.2"', 'set remote-as 65002', 'next', 'end',
    ...redistributeLines, 'end']);
  clock.advance(240_000);
  return { firewall, cisco };
}

const enable = (name: string, routeMap?: string): string[] => [`config redistribute "${name}"`, 'set status enable', ...(routeMap ? [`set route-map "${routeMap}"`] : []), 'end'];

describe('router bgp redistribute', () => {
  it('WITNESS: without redistribution the Cisco learns nothing', async () => {
    const { cisco } = await lab([]);
    const table = await cisco.executeCommand('show ip bgp');
    expect(table).not.toContain('172.16.0.0');
    expect(table).not.toContain('192.168.50.0');
  });

  it('connected originates every connected network', async () => {
    const { cisco } = await lab(enable('connected'));
    const table = await cisco.executeCommand('show ip bgp');
    expect(table).toContain('172.16.0.0');
    expect(table).toContain('172.17.0.0');
  });

  it('the route-map of the entry filters what is redistributed', async () => {
    const { cisco } = await lab(enable('connected', 'keep16'));
    const table = await cisco.executeCommand('show ip bgp');
    expect(table).toContain('172.16.0.0');
    expect(table).not.toContain('172.17.0.0');
  });

  it('static originates the static routes and not the connected ones', async () => {
    const { cisco } = await lab(enable('static'));
    const table = await cisco.executeCommand('show ip bgp');
    expect(table).toContain('192.168.50.0');
    expect(table).not.toContain('172.17.0.0');
  });

  it('a disabled entry originates nothing', async () => {
    const { cisco } = await lab(['config redistribute "connected"', 'set status enable', 'set status disable', 'end']);
    expect(await cisco.executeCommand('show ip bgp')).not.toContain('172.17.0.0');
  });

  it('show lists the five predefined entries of both tables, and get prints their rows', async () => {
    const { firewall } = await lab(enable('connected', 'keep16'));
    const shown = await firewall.executeCommand('show router bgp');
    expect(shown).toContain('config redistribute "connected"');
    expect(shown).toContain('config redistribute6 "isis"');
    await firewall.executeCommand('config router bgp');
    const got = await firewall.executeCommand('get');
    expect(got).toContain('name:     connected       status: enable            route-map: keep16');
    expect(got).toContain('redistribute6:');
  });
});
