/*
 * Probe: `config firewall internet-service-custom` (captured on a real FortiOS 7.6.2 build3462: reputation 3 and comment on the service;
 * `config entry` with addr-mode, protocol 0-255 and dst; `config port-range` only under a TCP, UDP or SCTP protocol; an entry needs its
 * dst ("Please input destination address.", -56) and a service needs an entry). A policy with `set internet-service enable` and
 * `set internet-service-custom "<name>"` matches on the entries: destination in the entry's dst AND the entry's protocol and ports,
 * entry by entry, so the pairs are not crossed. Before the change 3 of the 7 cases fell (git stash): the two ACCEPTING cases and the schema
 * checks. The four others pass either way, and are named: the witness (no policy) and the three REFUSING cases (wrong port range, wrong
 * destination, wrong protocol), because without the table the policy was refused and nothing was allowed; each is paired with an
 * accepting twin that proves the match decides.
 *
 * PC -- port1 [FGT] port2 -- WEB (203.0.113.10) and DNS (203.0.113.20), nginx on 80 only.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

function run(sh: FortiShell, ...lines: string[]): string {
  let last = '';
  for (const line of lines) last = sh.execute(line);
  return last;
}

async function lab(...policyLines: string[]) {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const sh = new FortiShell(fw);
  const pc = new LinuxPC('linux-pc', 'PC', -100, 0);
  const web = new LinuxServer('linux-server', 'WEB', 100, 0);
  new Cable('a').connect(pc.getPort('eth0')!, fw.getPort('port1')!);
  new Cable('b').connect(fw.getPort('port2')!, web.getPort('eth0')!);
  run(sh, 'config system interface',
    'edit "port1"', 'set mode static', 'set ip 192.168.1.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit "port2"', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall address', 'edit "web"', 'set subnet 203.0.113.10 255.255.255.255', 'next',
    'edit "other"', 'set subnet 203.0.113.99 255.255.255.255', 'next', 'end', ...policyLines);
  for (const line of ['sudo ip link set eth0 up', 'sudo ip addr add 192.168.1.10/24 dev eth0', 'sudo ip route add default via 192.168.1.1']) {
    await pc.executeCommand(line);
  }
  for (const line of ['sudo ip link set eth0 up', 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip route add default via 203.0.113.1']) {
    await web.executeCommand(line);
  }
  await web.executeCommand('systemctl start nginx');
  return { sh, pc };
}

const service = (destination: string, protocol: number, ...ports: [number, number][]) => [
  'config firewall internet-service-custom', 'edit "svc"', 'config entry', 'edit 1', `set dst "${destination}"`, `set protocol ${protocol}`,
  ...(ports.length > 0 ? ['config port-range', ...ports.flatMap(([from, to], index) => [`edit ${index + 1}`, `set start-port ${from}`, `set end-port ${to}`, 'next']), 'end'] : []),
  'next', 'end', 'next', 'end',
];
const policy = [
  'config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"',
  'set internet-service enable', 'set internet-service-custom "svc"', 'set action accept', 'set schedule "always"', 'next', 'end',
];
const fetch = (pc: LinuxPC) => pc.executeCommand('curl -s -m 4 http://203.0.113.10/');

describe('firewall internet-service-custom in a policy', () => {
  it('witness: with no policy nothing passes', async () => {
    const { pc } = await lab();
    expect(await fetch(pc)).not.toMatch(/nginx/i);
  });

  it('a TCP entry for the destination and the port lets the request through', async () => {
    const { pc } = await lab(...service('web', 6, [80, 80]), ...policy);
    expect(await fetch(pc)).toMatch(/nginx/i);
  });

  it('a TCP entry whose port range excludes the request refuses it', async () => {
    const { pc } = await lab(...service('web', 6, [8000, 8100]), ...policy);
    expect(await fetch(pc)).not.toMatch(/nginx/i);
  });

  it('an entry for another destination refuses it', async () => {
    const { pc } = await lab(...service('other', 6, [80, 80]), ...policy);
    expect(await fetch(pc)).not.toMatch(/nginx/i);
  });

  it('an entry with another protocol refuses it', async () => {
    const { pc } = await lab(...service('web', 17, [80, 80]), ...policy);
    expect(await fetch(pc)).not.toMatch(/nginx/i);
  });

  it('protocol 0 means any protocol and any port', async () => {
    const { pc } = await lab(...service('web', 0), ...policy);
    expect(await fetch(pc)).toMatch(/nginx/i);
  });

  it('the schema keeps the real checks', async () => {
    const sh = new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
    run(sh, 'config firewall internet-service-custom', 'edit "s"');
    expect(run(sh, 'next')).toContain('Custom internet service must have at least one entry.');
    run(sh, 'edit "s"', 'config entry', 'edit 1');
    expect(run(sh, 'config port-range')).toContain("command parse error before 'port-range'");
    expect(run(sh, 'next')).toContain('Please input destination address.');
  });
});
