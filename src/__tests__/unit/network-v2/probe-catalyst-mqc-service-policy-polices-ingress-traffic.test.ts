/*
 * Probe: MQC on a Catalyst (IOS XE 17.15 Catalyst 9600 command reference: class-map, policy-map, service-policy (Wired), show policy-map,
 * show class-map). The switch had none of it: `policy-map` fell into host-name resolution. class-map/policy-map/class/match/police now
 * reuse the router's declarations (mapSpecs, classMapSubmodeSpecs, policyMapSubmodeSpecs, policyClassSubmodeSpecs) and its CiscoSecurityConfig
 * store; `service-policy input|output NAME` is accepted on an interface (refused with "Policy map X not configured" when X does not exist),
 * rendered in the running-config and shown by `show policy-map interface`. Input policies are EVALUATED: a class is chosen the way IOS does
 * it (first class whose class-map matches, class-default last; `match access-group` evaluated by the switch's ACL engine, `match any`), and a
 * `police <bps> [burst] conform-action X exceed-action Y` action runs a token bucket per port, policy and class (ServicePolicyPolicer).
 * The control-plane form is not part of the Catalyst reference (the page notes `control-plane` is not supported by show policy-map).
 *
 * Measured before the change: 5 of 8 cases fall (no MQC command existed); the witness (a switch without policy forwards the burst), the
 * non-matching class and the removal pass either way, since nothing was policed on the base.
 *
 * Not sourced (TODO.md): the default burst of `police <bps>` without a burst (max(1500 bytes, bps/32)), `match protocol` (no NBAR: fails closed),
 * `police rate percent`, and the effect of `service-policy output`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask, MACAddress } from '@/network/core/types';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function cfg(sw: CiscoSwitch, lines: readonly string[]): Promise<string> {
  const out: string[] = [];
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) out.push(await sw.executeCommand(line));
  return out.join('\n');
}

async function lab(policy: readonly string[] = []) {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8);
  const a = new LinuxPC('linux-pc', 'A', 0, 0);
  const b = new LinuxPC('linux-pc', 'B', 0, 0);
  sw.powerOn(); a.powerOn(); b.powerOn();
  new Cable('a').connect(a.getPorts()[0], sw.getPort('FastEthernet0/1') as never);
  new Cable('b').connect(b.getPorts()[0], sw.getPort('FastEthernet0/2') as never);
  const mask = new SubnetMask('255.255.255.0');
  a.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  b.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  await cfg(sw, policy);
  return { sw, a };
}

const POLICE_ALL = [
  'policy-map LIMIT', 'class class-default', 'police 8000 1500 conform-action transmit exceed-action drop', 'exit', 'exit',
  'interface FastEthernet0/1', 'service-policy input LIMIT',
];

const received = async (a: LinuxPC) => {
  const out = await a.executeCommand('ping -c 30 -i 0.01 -W 1 10.0.0.2');
  return Number(/(\d+) received/.exec(out)?.[1] ?? '0');
};

describe('MQC service-policy on a Catalyst', () => {
  it('witness: with no policy the whole burst crosses the switch', async () => {
    const { a } = await lab();
    expect(await received(a)).toBe(30);
  });

  it('the commands exist: class-map, match access-group, policy-map, class and police build the policy', async () => {
    const { sw } = await lab(['access-list 101 permit icmp any any', 'class-map match-any ICMPS', 'match access-group 101', 'exit',
      'policy-map P', 'class ICMPS', 'police 8000 conform-action transmit exceed-action drop']);
    const policy = await sw.executeCommand('show policy-map P');
    expect(policy).toContain('Class ICMPS');
    expect(policy).toContain('police 8000');
    expect(await sw.executeCommand('show class-map')).toContain('Match access-group 101');
  });

  it('a policy that does not exist is refused on the interface', async () => {
    const { sw } = await lab();
    expect(await cfg(sw, ['interface FastEthernet0/1', 'service-policy input NOPE'])).toContain('Policy map NOPE not configured');
  });

  it('the attachment is rendered in the running-config', async () => {
    const { sw } = await lab(POLICE_ALL);
    expect(await sw.executeCommand('show running-config')).toMatch(/interface FastEthernet0\/1\n[^!]*service-policy input LIMIT/);
  });

  it('class-default police drops the traffic above the rate', async () => {
    const { a } = await lab(POLICE_ALL);
    expect(await received(a)).toBeLessThan(30);
  });

  it('show policy-map interface counts what conformed and what exceeded', async () => {
    const { sw, a } = await lab(POLICE_ALL);
    await received(a);
    const view = await sw.executeCommand('show policy-map interface FastEthernet0/1');
    expect(view).toContain('Service-policy input: LIMIT');
    expect(view).toMatch(/exceeded [1-9]\d* packets/);
  });

  it('a class that does not match the traffic leaves it alone', async () => {
    const { a } = await lab(['access-list 102 permit tcp any any', 'class-map match-any TCPS', 'match access-group 102', 'exit',
      'policy-map TCPONLY', 'class TCPS', 'police 8000 1500 conform-action transmit exceed-action drop', 'exit', 'exit',
      'interface FastEthernet0/1', 'service-policy input TCPONLY']);
    expect(await received(a)).toBe(30);
  });

  it('removing the attachment lifts the limit', async () => {
    const { sw, a } = await lab(POLICE_ALL);
    await cfg(sw, ['interface FastEthernet0/1', 'no service-policy input LIMIT']);
    expect(await received(a)).toBe(30);
  });
});
