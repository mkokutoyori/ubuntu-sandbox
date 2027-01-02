/*
 * IPv6 SNMP managers of a FortiGate: `config hosts6` of a community, `notify-hosts6` and `source-ipv6` of a user.
 * Authority: FortiOS 7.6.7 CLI reference, config system snmp community (config hosts6) and config system snmp user. The
 * manager is the net-snmp of a Linux server, over IPv6: queries and traps cross the cable.
 * Measured on the parent tree: 4 of the 6 cases fall. The witness (an IPv4 manager) passes either way; so does the refusal of
 * what is not an IPv6 prefix, since the parent refuses the whole table.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Device { executeCommand(command: string): Promise<string> }

const AGENT = 'udp6:[2001:db8:9::1]';
const NAME = '1.3.6.1.2.1.1.5.0';
const LINK_DOWN = /1\.3\.6\.1\.6\.3\.1\.1\.5\.3|iso\.3\.6\.1\.6\.3\.1\.1\.5\.3/;
let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: Device, ...lines: readonly string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function meanwhile(device: Device, command: string): Promise<string> {
  let settled = false;
  const answer = device.executeCommand(command);
  void answer.finally(() => { settled = true; });
  while (!settled) {
    clock.advance(200);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return answer;
}

async function lab(allowed: string, ...configuration: readonly string[]) {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const nms = new LinuxServer('linux-server', 'NMS', 0, 0);
  nms.powerOn();
  new Cable('c').connect(fw.getPort('port1')!, nms.getPorts()[0]);
  await type(nms, 'sudo ip addr add 10.9.0.10/24 dev eth0', 'sudo ip -6 addr add 2001:db8:9::10/64 dev eth0', 'sudo ip link set eth0 up',
    "echo 'authCommunity log s3cret' > /etc/snmp/snmptrapd.conf", 'snmptrapd -Lf /var/log/traps.log udp:162 udp6:162');
  await type(fw, 'config system interface', 'edit port1', 'set mode static', 'set ip 10.9.0.1 255.255.255.0', 'set allowaccess ping snmp',
    'config ipv6', 'set ip6-address 2001:db8:9::1/64', `set ip6-allowaccess ${allowed}`, 'end', 'next', 'end',
    'config system snmp sysinfo', 'set status enable', 'end', ...configuration);
  clock.advance(5000);
  const ask = (agent: string): Promise<string> => meanwhile(nms, `snmpget -r 0 -t 1 -v2c -c s3cret ${agent} ${NAME}`);
  const shut = (): Promise<string> => type(fw, 'config system interface', 'edit port2', 'set status down', 'next', 'end');
  const traps = async (): Promise<string> => { clock.advance(1000); return nms.executeCommand('cat /var/log/traps.log'); };
  return { fw, ask, shut, traps };
}

const community = (table: string, ...settings: readonly string[]): string[] =>
  ['config system snmp community', 'edit 1', 'set name s3cret', `config ${table}`, 'edit 1', ...settings, 'next', 'end', 'next', 'end'];

describe('config hosts6', () => {
  it('witness: the IPv4 manager of the community is served over IPv4', async () => {
    const { ask } = await lab('ping', ...community('hosts', 'set ip 10.9.0.10 255.255.255.255'));
    expect(await ask('10.9.0.1')).toContain('FGT');
  });

  it('serves the managers of the prefix, over IPv6 only', async () => {
    const { ask, fw } = await lab('ping snmp', ...community('hosts6', 'set ipv6 2001:db8:9::/64'));
    expect(await ask(AGENT)).toContain('FGT');
    expect(await ask('10.9.0.1')).toContain('Timeout');
    expect(await type(fw, 'show system snmp community')).toMatch(/config hosts6\n\s+edit 1\n\s+set ipv6 2001:db8:9::\/64\n\s+next\n\s+end/);
  });

  it('needs `snmp` in ip6-allowaccess, and a manager that covers the sender', async () => {
    const closed = await lab('ping', ...community('hosts6', 'set ipv6 2001:db8:9::10/128'));
    expect(await closed.ask(AGENT)).toContain('Timeout');
    const elsewhere = await lab('ping snmp', ...community('hosts6', 'set ipv6 2001:db8:9::11/128'));
    expect(await elsewhere.ask(AGENT)).toContain('Timeout');
  });

  it('sends the traps to a single IPv6 manager, not to one that only queries', async () => {
    const both = await lab('ping snmp', ...community('hosts6', 'set ipv6 2001:db8:9::10/128'));
    await both.shut();
    expect(await both.traps()).toMatch(LINK_DOWN);
    const queries = await lab('ping snmp', ...community('hosts6', 'set ipv6 2001:db8:9::10/128', 'set host-type query'));
    await queries.shut();
    expect(await queries.traps()).not.toMatch(LINK_DOWN);
  });

  it('refuses what is not an IPv6 prefix', async () => {
    const { fw } = await lab('ping');
    await type(fw, 'config system snmp community', 'edit 1', 'set name s3cret', 'config hosts6', 'edit 1');
    expect(await type(fw, 'set ipv6 10.9.0.10/32')).toMatch(/fail|error|invalid/i);
  });
});

describe('a user', () => {
  it('notifies its IPv6 hosts from the address of source-ipv6', async () => {
    const { shut, traps, fw } = await lab('ping snmp', 'config system interface', 'edit port1', 'config ipv6', 'end', 'next', 'end',
      'config system snmp user', 'edit auditor', 'set notify-hosts6 2001:db8:9::10', 'set source-ipv6 2001:db8:9::1', 'next', 'end');
    expect(await type(fw, 'show system snmp user')).toContain('set notify-hosts6 2001:db8:9::10');
    const sent: string[] = [];
    fw.getBus().subscribe('snmp.trap.sent', ({ payload }) => { sent.push(payload.destinationIp); });
    await shut();
    await traps();
    expect(sent).toContain('2001:db8:9::10');
  });
});
