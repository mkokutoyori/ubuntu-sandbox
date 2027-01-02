/*
 * ASA dead connection detection: `set connection timeout dcd [retry_interval [max_retries]]`.
 *
 * Authorities: official_docs/cisco/asa, S commands, `set connection timeout` ("After a TCP connection times out, the ASA sends DCD probes to the end hosts";
 * "If one of the end hosts fails to respond after the maximum retries are exhausted, the ASA frees the connection. If both end hosts respond ... the ASA
 * updates the activity timeout to the current time"; defaults 0:0:15 and 5; half-closed connections are not affected) and `show conn detail` ("DCD probes
 * sent: Initiator 5, Responder 5"); syslog guide, messages 419004, 419005 and 419006; `set connection advanced-options`: a TCP state bypass connection times
 * out after 2 minutes. The two DCD lines of `show service-policy` are read in a search summary of a Cisco Community thread, the page itself being closed.
 *
 * Measured before the change: `dcd` was stored and displayed, and every idle connection was closed at its timeout.
 * Discriminated on the parent tree: 7 of the 9 cases fall. The 2 that pass either way are the WITNESS (an idle connection closes at its
 * timeout without DCD) and the half-closed connection, which DCD must leave alone.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { IPAddress, SubnetMask, type EthernetFrame, type IPv4Packet } from '@/network/core/types';
import type { TcpSegment } from '@/network/tcp/types';
import type { TcpSocket } from '@/network/tcp/TcpStack';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { buildConnection } from '@/store/networkStore';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';

interface Cli { executeCommand(line: string): Promise<string> }
interface Lab { readonly fw: AsaFirewall; readonly pc: LinuxPC; readonly srv: LinuxServer; readonly socket: TcpSocket; readonly heard: string[] }

const SECOND = 1000;
const MINUTE = 60 * SECOND;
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
    'object network LAN', 'subnet 10.0.0.0 255.255.255.0', 'nat (inside,outside) dynamic interface', 'exit',
    'logging enable', 'logging buffered informational', ...lines);
  const heard: string[] = [];
  srv.getTcpStack().listen(9000, { allowHalfOpen: true, onAccept: (accepted) => { accepted.onData((chunk) => { heard.push(chunk.toString()); }); } });
  const socket = await pc.tcpConnect('203.0.113.9', 9000);
  socket!.write('hello');
  clock.advance(SECOND);
  return { fw, pc, srv, socket: socket!, heard };
}

const watched = (timeout: string): string[] => ['policy-map global_policy', 'class class-default', `set connection timeout ${timeout}`, 'end'];
const connections = async ({ fw }: Lab, detail = ''): Promise<string> => play(fw, `show conn${detail}`);
const received = (frames: readonly EthernetFrame[]): TcpSegment[] => frames.map(({ payload }) => (payload as IPv4Packet).payload as TcpSegment).filter((segment) => segment?.type === 'tcp');

describe('ASA dead connection detection', () => {
  it('WITNESS: without DCD an idle connection is closed at its timeout', async () => {
    const set = await lab(...watched('idle 0:5:0'));
    expect(set.heard).toEqual(['hello']);
    expect(await connections(set)).toContain(':9000');
    clock.advance(5 * MINUTE);
    expect(await connections(set)).not.toContain(':9000');
  });

  it('keeps an idle connection whose two ends answer, and the ends still talk to each other', async () => {
    const set = await lab(...watched('idle 0:5:0 dcd'));
    clock.advance(23 * MINUTE);
    expect(await connections(set)).toContain(':9000');
    set.socket.write('again');
    clock.advance(SECOND);
    expect(set.heard).toEqual(['hello', 'again']);
  });

  it('sends a real probe to each end, whose answer stays on the ASA', async () => {
    const set = await lab(...watched('idle 0:5:0 dcd'));
    const [client, server] = [framesReceivedOn(set.pc, 'eth0'), framesReceivedOn(set.srv, 'eth0')];
    clock.advance(5 * MINUTE);
    expect(received(client).map(({ flags, payload }) => [flags.ack, flags.rst, payload])).toEqual([[true, false, undefined]]);
    expect(received(server)).toHaveLength(1);
    expect(await connections(set, ' detail')).toContain('\n  DCD probes sent: Initiator 1, Responder 1');
    expect(await connections(set, ' detail')).toMatch(/idle [0-3]s, /);
  });

  it('closes the connection when one end stays silent, after the retries', async () => {
    const set = await lab(...watched('idle 0:5:0 dcd 0:0:10 3'));
    set.srv.powerOff();
    clock.advance(5 * MINUTE + 25 * SECOND);
    expect(await connections(set)).toContain(':9000');
    clock.advance(6 * SECOND);
    expect(await connections(set)).not.toContain(':9000');
    expect(await play(set.fw, 'show service-policy set connection')).toContain([
      '      Set connection timeout policy: idle 0:05:00', '        DCD: enabled, retry-interval 0:00:10, max-retries 3', '        DCD: client-probe 1, server-probe 3, conn-expiration 1',
    ].join('\n'));
  });

  it('closes it at once when an end says that it has no such connection', async () => {
    const set = await lab(...watched('idle 0:5:0 dcd'));
    set.srv.powerOff();
    set.srv.powerOn();
    clock.advance(5 * MINUTE);
    expect(await connections(set)).not.toContain(':9000');
    expect(await play(set.fw, 'show logging')).toMatch(/%ASA-6-302014: Teardown TCP connection .* TCP Reset-O/);
  });

  it('logs the probe, the answer and the end', async () => {
    const set = await lab(...watched('idle 0:5:0 dcd 0:0:10 1'));
    const log = async (): Promise<string> => play(set.fw, 'show logging');
    clock.advance(5 * MINUTE);
    const ends = /TCP connection \d+ from inside:10\.0\.0\.9\/(\d+) \(203\.0\.113\.1\/\d+\) to outside:203\.0\.113\.9\/9000 \(203\.0\.113\.9\/9000\)/.source;
    expect(await log()).toMatch(new RegExp(`%ASA-6-419004: ${ends} is probed by DCD`));
    expect(await log()).toMatch(new RegExp(`%ASA-6-419005: ${ends} duration 0:05:0\\d data 5, is kept open by DCD as valid connection`));
    set.srv.powerOff();
    clock.advance(6 * MINUTE);
    expect(await log()).toMatch(new RegExp(`%ASA-6-419006: Teardown ${ends} duration 0:10:\\d\\d data 5, DCD probe was not responded from server interface outside`));
  });

  it('leaves a half-closed connection to its own timeout', async () => {
    const set = await lab(...watched('idle 0:5:0 half-closed 0:2:0 dcd'));
    set.socket.close();
    clock.advance(SECOND);
    expect(await connections(set)).toContain(':9000');
    clock.advance(2 * MINUTE);
    expect(await connections(set)).not.toContain(':9000');
  });

  it('clear service-policy starts the counters again, and the configuration keeps the setting', async () => {
    const set = await lab(...watched('idle 0:5:0 dcd 0:1:0 4'));
    clock.advance(5 * MINUTE);
    expect(await play(set.fw, 'show service-policy')).toContain('DCD: client-probe 1, server-probe 1, conn-expiration 0');
    expect(await play(set.fw, 'clear service-policy', 'show service-policy')).toContain('DCD: client-probe 0, server-probe 0, conn-expiration 0');
    expect(await play(set.fw, 'show running-config policy-map')).toContain('  set connection timeout idle 0:05:00 dcd 0:01:00 4');
  });

  it('a TCP state bypass connection closes after two minutes', async () => {
    const set = await lab('policy-map global_policy', 'class class-default', 'set connection advanced-options tcp-state-bypass', 'end');
    expect(await connections(set)).toContain(':9000');
    clock.advance(2 * MINUTE);
    expect(await connections(set)).not.toContain(':9000');
  });
});
