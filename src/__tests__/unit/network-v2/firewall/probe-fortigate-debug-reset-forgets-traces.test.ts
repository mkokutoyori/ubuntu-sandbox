/**
 * `diagnose debug reset` ends a debug session: a trace armed afterwards shows only the packets that crossed the box after it, never
 * the ones seen before the reset (a real FortiGate prints live and never replays an earlier packet).
 *
 * MESURÉ avant correctif (git stash de src/network) : 1 cas sur 2 tombe — la trace réarmée rejouait le refus de la politique 0 d'avant le reset ;
 * le témoin (la trace armée sans reset préalable voit bien le refus) passe dans les deux états.
 *
 * "without a flow trace started" (added later): 1 case, falls on the commit before it; `diagnose debug enable` alone, or after
 * `diagnose debug application ike -1`, printed the flow of every past packet. Its witness is the same laboratory with the trace started.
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

const ARM = ['diagnose debug reset', 'diagnose debug flow filter clear', 'diagnose debug flow filter daddr 192.168.20.10', 'diagnose debug flow trace start 20', 'diagnose debug enable'];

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
  ]);
  return { fgt, pc };
}

const POLICY = ['config firewall policy', 'edit 1', 'set name "LAN-DMZ"', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"', 'set service "ALL"', 'set action accept', 'next', 'end'];

describe('diagnose debug reset forgets the traces seen before it', () => {
  it('witness: a trace armed without a reset in between still shows the earlier refusal', async () => {
    const { fgt, pc } = await laboratory();
    await type(fgt, ARM);
    await pc.executeCommand('curl -s -m 2 http://192.168.20.10/');
    expect(await fgt.executeCommand('diagnose debug enable')).toMatch(/Denied by forward policy check \(policy 0\)/);
    await type(fgt, POLICY);
    await pc.executeCommand('curl -s -m 2 http://192.168.20.10/');
    const trace = await fgt.executeCommand('diagnose debug enable');
    expect(trace).toMatch(/Allowed by Policy-1/);
    expect(trace).toMatch(/Denied by forward policy check \(policy 0\)/);
  });

  it('re-armed after a reset, the trace shows only what crossed the box since', async () => {
    const { fgt, pc } = await laboratory();
    await type(fgt, ARM);
    await pc.executeCommand('curl -s -m 2 http://192.168.20.10/');
    await fgt.executeCommand('diagnose debug enable');
    await type(fgt, POLICY);
    await type(fgt, ARM);
    await pc.executeCommand('curl -s -m 2 http://192.168.20.10/');
    const trace = await fgt.executeCommand('diagnose debug enable');
    expect(trace).toMatch(/Allowed by Policy-1/);
    expect(trace).not.toMatch(/Denied by forward policy check/);
  });

  it('without a flow trace started, diagnose debug enable prints no packet', async () => {
    const { fgt, pc } = await laboratory();
    await pc.executeCommand('curl -s -m 2 http://192.168.20.10/');
    await type(fgt, ['diagnose debug application ike -1']);
    expect(await fgt.executeCommand('diagnose debug enable')).not.toMatch(/trace_id/);
    await type(fgt, ['diagnose debug flow trace start 20']);
    expect(await fgt.executeCommand('diagnose debug enable')).toMatch(/trace_id/);
  });
});
