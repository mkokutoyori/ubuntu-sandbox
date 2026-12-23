/*
 * Probe: the SD-WAN views of a real FortiOS 7.6.2 build 3462, captured with one member that answers its probe and two that do not.
 * A health check that names no member watched none where the box watches them all (`members 0`); the lines lacked the MOS and the bandwidths; `member`, `zone` and
 * `service4` had an older layout or none; two checks could share a server. The MOS formula is the usual E-model reduction, checked against two published
 * figures: 4.366 on the box, 4.404 in the administration guide.
 * Discriminated on the previous commit: 6 of 6 fall (0 pass).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function type(device: { executeCommand(command: string): Promise<string> }, commands: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out;
}

async function lab(check: readonly string[]) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const peer = new LinuxPC('linux-pc', 'PEER', 200, 0);
  new Cable('a').connect(fgt.getPort('port1')!, peer.getPort('eth0')!);
  await type(peer, ['sudo ip addr add 10.1.0.2/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.1.0.1']);
  const typed = await type(fgt, ['config system interface', 'edit port1', 'set mode static', 'set ip 10.1.0.1 255.255.255.0', 'next', 'edit port3', 'set mode static', 'set ip 10.3.0.1 255.255.255.0', 'next', 'end',
    'config firewall address', 'edit "NET"', 'set subnet 192.168.40.0 255.255.255.0', 'next', 'end',
    'config system sdwan', 'set status enable', 'config zone', 'edit "WAN"', 'next', 'end',
    'config members', 'edit 1', 'set interface "port1"', 'set zone "WAN"', 'set gateway 10.1.0.2', 'next', 'edit 2', 'set interface "port3"', 'set gateway 10.3.0.2', 'next', 'end',
    'config health-check', 'edit "hc"', 'set server "10.1.0.2"', ...check, 'config sla', 'edit 1', 'set latency-threshold 250', 'next', 'end', 'next', 'end',
    'config service', 'edit 1', 'set mode sla', 'set src "NET"', 'set dst "all"', 'set priority-members 1 2', 'config sla', 'edit "hc"', 'set id 1', 'next', 'end', 'next', 'end', 'end']);
  await fgt.runSdwanHealthChecks();
  return { fgt, typed };
}

describe('diagnose sys sdwan', () => {
  it('health-check measures every member when the check names none, and leaves out the factory checks', async () => {
    const { fgt } = await lab([]);
    const view = await fgt.executeCommand('diagnose sys sdwan health-check');
    expect(view.match(/Health Check/g)).toHaveLength(1);
    expect(view).toMatch(/^Health Check\(hc\): \nSeq\(1 port1\): state\(alive\), packet-loss\(0\.000%\), latency\(\d+\.\d{3}\), jitter\(\d+\.\d{3}\), mos\(4\.\d{3}\), bandwidth-up\(\d+\), bandwidth-dw\(\d+\), bandwidth-bi\(\d+\), sla_map=0x1\nSeq\(2 port3\): state\(dead\), packet-loss\(100\.000%\), sla_map=0x0$/);
  });

  it('witness: a check that names one member measures that one', async () => {
    const { fgt } = await lab(['set members 2']);
    expect(await fgt.executeCommand('diagnose sys sdwan health-check status hc')).toBe('Health Check(hc): \nSeq(2 port3): state(dead), packet-loss(100.000%), sla_map=0x0');
  });

  it('member, zone and service4 carry the fields of the real box', async () => {
    const { fgt } = await lab([]);
    expect((await fgt.executeCommand('diagnose sys sdwan member')).split('\n')[0]).toBe(
      'Member(1): type: 0, transport-group: 0, interface: port1, flags=0x0, gateway: 10.1.0.2, source 10.1.0.1, priority: 1 1024, weight: 0');
    expect(await fgt.executeCommand('diagnose sys sdwan zone')).toMatch(/^Zone WAN index=2\n\t members\(1\): \d+\(port1\)\nZone virtual-wan-link index=1\n\t members\(1\): \d+\(port3\)$/);
    const service = await fgt.executeCommand('diagnose sys sdwan service4 1');
    expect(service).toContain('    1: Seq_num(1 port1 WAN), alive, sla(0x1), gid(0), cfg_order(0), local cost(0), selected\n    2: Seq_num(2 port3 virtual-wan-link), dead, sla(0x0), gid(0), cfg_order(1), local cost(0)');
    expect(service).toContain('  Src address(1): \n\t192.168.40.0-192.168.40.255\n  Dst address(1): \n\t0.0.0.0-255.255.255.255');
  });

  it('two checks cannot probe the same server', async () => {
    const { fgt } = await lab([]);
    const replies = await type(fgt, ['config system sdwan', 'config health-check', 'edit "autre"', 'set server "10.1.0.2"', 'next']);
    expect(replies[4]).toContain('Server 10.1.0.2 is duplicated in the autre and hc\nobject set operator error, -7 discard the setting');
  });
});

describe('the mean opinion score', () => {
  it.each([
    [22.960, 24.756, 0, '4.366'],
    [0.171, 0.004, 0, '4.404'],
  ])('%d ms of latency and %d ms of jitter score what the real box prints', async (latency, jitter, loss, score) => {
    const { meanOpinionScore } = await import('@/network/devices/firewall/sdwan/LinkQuality');
    expect(meanOpinionScore(latency, jitter, loss).toFixed(3)).toBe(score);
  });
});
