/*
 * The time to live of the packets that cross an ASA, and the rate of the ICMP errors it sends.
 *
 * Authorities: official_docs/cisco/asa. S commands, `set connection decrement-ttl`: "By default, the ASA does not decrement the time to live";
 * "packets with a TTL of 1 will be dropped, but a connection will be opened for the session"; "along with the icmp unreachable command, is required to
 * allow a traceroute through the ASA that shows the ASA as one of the hops". I-R commands, `icmp unreachable`: rate 1-100 per second, default 1; burst 1-10.
 *
 * Measured before the change: every packet left the ASA with one hop less, `set connection decrement-ttl` was refused as invalid input, the ASA was
 * always a hop of a traceroute, and `icmp unreachable rate-limit` was stored and displayed without limiting anything.
 * Discriminated on the parent tree: 8 of the 9 cases fall. The one that passes either way is the WITNESS (a ping crosses, so the lab is sound).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { IPAddress, SubnetMask, type IPv4Packet } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { buildConnection } from '@/store/networkStore';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';

interface Cli { executeCommand(line: string): Promise<string> }
interface Lab { readonly fw: AsaFirewall; readonly pc: LinuxPC; readonly srv: LinuxServer }

let clock: VirtualTimeScheduler;

beforeEach(() => {
  restoreProductionDefaults();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function play(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function lab(...lines: string[]): Promise<Lab> {
  const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV1', 0, 0);
  buildConnection(pc, 'eth0', fw, 'GigabitEthernet0/0', 'ethernet');
  buildConnection(srv, 'eth0', fw, 'GigabitEthernet0/1', 'ethernet');
  for (const [host, address, gateway] of [[pc, '10.0.0.9', '10.0.0.1'], [srv, '203.0.113.9', '203.0.113.1']] as const) {
    host.getPort('eth0')!.configureIP(new IPAddress(address), new SubnetMask('255.255.255.0'));
    host.setDefaultGateway(new IPAddress(gateway));
  }
  await play(fw, 'enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit',
    'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit', ...lines);
  return { fw, pc, srv };
}

const DECREMENT = ['policy-map global_policy', 'class class-default', 'set connection decrement-ttl', 'exit', 'exit'];
const QUICK_ERRORS = 'icmp unreachable rate-limit 50 burst-size 6';

const onClock = async (host: Cli, line: string): Promise<string> => String(await clock.advanceUntilSettled(host.executeCommand(line)));
const ping = ({ pc }: Lab, options: string): Promise<string> => onClock(pc, `ping ${options} 203.0.113.9`);
const traceroute = ({ pc }: Lab): Promise<string> => onClock(pc, 'traceroute -n -m 4 203.0.113.9');

describe('ASA time to live', () => {
  it('WITNESS: a ping crosses the ASA', async () => {
    expect(await ping(await lab(), '-c 1')).toContain(' 0% packet loss');
  });

  it('a packet leaves the ASA with the time to live it came with, until a class decrements it', async () => {
    const set = await lab();
    const { srv, fw } = set;
    const frames = framesReceivedOn(srv, 'eth0');
    await ping(set, '-c 1');
    await play(fw, ...DECREMENT);
    await ping(set, '-c 1');
    await play(fw, 'policy-map global_policy', 'class class-default', 'no set connection decrement-ttl');
    await ping(set, '-c 1');
    const seen = frames.map(({ payload }) => payload as IPv4Packet).filter(({ type }) => type === 'ipv4').map(({ ttl }) => ttl);
    expect(seen).toEqual([64, 63, 64]);
  });

  it('a traceroute shows the ASA only with decrement-ttl and a sufficient ICMP rate', async () => {
    const set = await lab();
    expect(await traceroute(set)).toMatch(/\n 1 {2}203\.0\.113\.9 /);
    await play(set.fw, ...DECREMENT, QUICK_ERRORS);
    expect(await traceroute(set)).toMatch(/\n 1 {2}10\.0\.0\.1 [^*]*\n 2 {2}203\.0\.113\.9 /);
  });

  it('a packet with a TTL of 1 is dropped, but its connection is opened', async () => {
    const set = await lab(...DECREMENT, 'policy-map global_policy', 'class inspection_default', 'no inspect icmp', 'end');
    expect(await ping(set, '-c 1 -t 1')).toContain('Time to live exceeded');
    expect(await play(set.fw, 'show conn')).toContain('ICMP outside 203.0.113.9:0 inside 10.0.0.9:');
    expect(await play(set.fw, 'show asp drop')).toContain('ttl-exceeded');
  });

  it('the setting applies to the class it is typed in', async () => {
    const set = await lab('access-list ONE extended permit ip any host 203.0.113.9', 'class-map ONE', 'match access-list ONE', 'exit',
      'policy-map global_policy', 'class ONE', 'set connection decrement-ttl', 'exit', 'exit', QUICK_ERRORS);
    expect(await ping(set, '-c 1 -t 1')).toContain('Time to live exceeded');
    await play(set.fw, 'access-list ONE extended permit ip any host 203.0.113.77', 'no access-list ONE extended permit ip any host 203.0.113.9', 'clear conn all');
    expect(await ping(set, '-c 1 -t 1')).toContain(' 0% packet loss');
  });

  it('the running configuration keeps it', async () => {
    const { fw } = await lab(...DECREMENT);
    expect(await play(fw, 'show running-config policy-map')).toContain(' class class-default\n  set connection decrement-ttl');
  });
});

describe('ASA ICMP error rate', () => {
  const errors = (out: string): number => (out.match(/Time to live exceeded/g) ?? []).length;

  it('one error a second by default, whatever the number of packets refused', async () => {
    expect(errors(await ping(await lab(...DECREMENT), '-c 10 -i 0.2 -t 1'))).toBe(2);
  });

  it('the rate and the burst that were typed decide', async () => {
    const set = await lab(...DECREMENT, 'icmp unreachable rate-limit 1 burst-size 6');
    expect(errors(await ping(set, '-c 10 -i 0.01 -t 1'))).toBe(6);
    await play(set.fw, 'icmp unreachable rate-limit 100 burst-size 1');
    expect(errors(await ping(set, '-c 10 -i 0.01 -t 1'))).toBe(10);
  });

  it('the limit also holds for the "fragmentation needed" messages', async () => {
    const { fw, pc } = await lab('mtu outside 1000');
    const told = async (first: number): Promise<number> => {
      const out = await onClock(pc, `for host in ${[0, 1, 2, 3, 4].map((at) => first + at).join(' ')}; do ping -c 1 -M do -s 1200 203.0.113.$host & done; wait`);
      return (out.match(/Frag needed and DF set \(mtu = 1000\)/g) ?? []).length;
    };
    await onClock(pc, 'ping -c 1 203.0.113.9');
    await play(fw, 'icmp unreachable rate-limit 1 burst-size 3');
    expect(await told(20)).toBe(3);
    await play(fw, QUICK_ERRORS);
    expect(await told(30)).toBe(5);
  });
});
