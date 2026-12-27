/*
 * Probe: `config system settings / set ses-denied-traffic` (FortiOS 7.6.7 CLI reference, page of system settings: "Enable/disable including denied session in the
 * session table", default disable) and `config system global / set block-session-timer` ("Duration in seconds for blocked sessions", 1 to 300, default 30).
 * Seen in chapter 7 of the FortiGate book rendered again: a DNS query refused by the implicit policy stood in `diagnose sys session list` with policy_id=0.
 * On the commit before (ff45c40ba): the three first cases fall, the last one passes: it is the witness (an accepted ping has its session).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

let fgt: FortiGate;
let inside: LinuxPC;

const configure = async (...commands: string[]): Promise<string> => {
  let last = '';
  for (const command of commands) last = await fgt.executeCommand(command);
  return last;
};
const sessions = (): Promise<string> => fgt.executeCommand('diagnose sys session list');
const knock = (): Promise<string> => inside.executeCommand('ping -c 1 -W 1 192.168.20.10');

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  inside = new LinuxPC('linux-pc', 'IN', -200, 0);
  const outside = new LinuxPC('linux-pc', 'OUT', 200, 0);
  new Cable('a').connect(inside.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('b').connect(fgt.getPort('port3')!, outside.getPort('eth0')!);
  for (const [machine, net] of [[inside, 10], [outside, 20]] as const) {
    await machine.executeCommand('sudo systemctl stop chrony');
    await machine.executeCommand(`sudo ip addr add 192.168.${net}.10/24 dev eth0`);
    await machine.executeCommand('sudo ip link set eth0 up');
    await machine.executeCommand(`sudo ip route add default via 192.168.${net}.1`);
  }
  await configure('config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'next', 'end');
});

describe('denied traffic and the session table', () => {
  it('a refused packet leaves no session by default', async () => {
    expect(await knock()).toContain('100% packet loss');
    expect(await sessions()).toMatch(/total session 0\b/);
  });

  it('with ses-denied-traffic the refusal is recorded for block-session-timer seconds', async () => {
    await configure('config system settings', 'set ses-denied-traffic enable', 'end');
    await knock();
    expect(await sessions()).toMatch(/proto=1 proto_state=00 duration=\d+ expire=\d+ timeout=30\n[\s\S]*policy_id=0 [\s\S]*total session 1\b/);
    await configure('config system global', 'set block-session-timer 120', 'end', 'diagnose sys session clear');
    await knock();
    expect(await sessions()).toMatch(/timeout=120\n/);
  });

  it('both settings are shown and bounded', async () => {
    await configure('config system settings', 'set ses-denied-traffic enable', 'end');
    expect(await fgt.executeCommand('show system settings')).toContain('set ses-denied-traffic enable');
    expect(await configure('config system global', 'set block-session-timer 301')).toContain('value parse error before \'301\'');
  });

  it('witness: an accepted ping has its session', async () => {
    await configure('config firewall policy', 'edit 1', 'set srcintf port2', 'set dstintf port3', 'set srcaddr all', 'set dstaddr all', 'set service ALL',
      'set schedule always', 'set action accept', 'next', 'end');
    expect(await knock()).toContain(' 0% packet loss');
    expect(await sessions()).toMatch(/policy_id=1 [\s\S]*total session 1\b/);
  });
});
