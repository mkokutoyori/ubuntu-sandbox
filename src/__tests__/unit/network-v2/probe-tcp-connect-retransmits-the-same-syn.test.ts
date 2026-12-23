/*
 * A client whose SYN was lost "retransmitted" by opening a second connection: another port, another sequence number.
 * RFC 9293 3.8.1 and RFC 6298 2.1 retransmit the same segment after one second. The router that had asked for the
 * neighbour of the lost packet stayed silent for two seconds, where RFC 1122 2.3.2.1 allows one request per second.
 *
 * Measured against the commit before (e986026e2, in a worktree): 1 of the 2 cases falls, the other is the witness.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let clock: VirtualTimeScheduler;
let client: LinuxPC;
let server: LinuxServer;

beforeEach(async () => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  client = new LinuxPC('linux-pc', 'C', 0, 0);
  server = new LinuxServer('linux-server', 'S', 0, 0);
  const router = new CiscoRouter('R', 0, 0);
  for (const device of [client, server, router]) device.powerOn();
  new Cable('a').connect(client.getPort('eth0')!, router.getPort('GigabitEthernet0/0')!);
  const far = new Cable('b');
  far.connect(server.getPort('eth0')!, router.getPort('GigabitEthernet0/1')!);
  for (const line of ['enable', 'configure terminal', 'interface g0/0', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'interface g0/1', 'ip address 10.0.2.1 255.255.255.0', 'no shutdown', 'end']) await router.executeCommand(line);
  await client.executeCommand('sudo ip addr add 10.0.1.2/24 dev eth0; sudo ip link set eth0 up; sudo ip route add default via 10.0.1.1');
  await server.executeCommand('sudo ip addr add 10.0.2.2/24 dev eth0; sudo ip link set eth0 up; sudo ip route add default via 10.0.2.1');
});

async function settled<T>(work: Promise<T>): Promise<T> {
  let done = false;
  void work.finally(() => { done = true; });
  for (let turn = 0; turn < 200 && !done; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (!done) clock.advance(100);
  }
  return work;
}

describe('nc through a router that lost the first packet', () => {
  it('sends the same SYN again one second later, and connects', async () => {
    await server.executeCommand('sudo ip link set eth0 down');
    await settled(client.executeCommand('sudo tcpdump -ni eth0 -w /tmp/s.pcap tcp port 22 &'));
    const attempt = client.executeCommand('nc -zv -w 3 10.0.2.2 22');
    await new Promise((resolve) => setTimeout(resolve, 5));
    clock.advance(500);
    await server.executeCommand('sudo ip link set eth0 up; sudo ip route add default via 10.0.2.1');
    expect(await settled(attempt)).toContain('succeeded!');
    const syns = (await settled(client.executeCommand("sudo tcpdump -nr /tmp/s.pcap 2> /dev/null | grep 'Flags \\[S\\]'"))).trim().split('\n');
    expect(syns).toHaveLength(2);
    const identity = (line: string): string => /(\d+) > [\d.]+: Flags \[S\], seq (\d+)/.exec(line)!.slice(1).join(' ');
    expect(identity(syns[1])).toBe(identity(syns[0]));
  });
  it('witness: with the network up, one SYN is enough', async () => {
    await settled(client.executeCommand('ping -c 2 10.0.2.2'));
    expect(await settled(client.executeCommand('nc -zv -w 3 10.0.2.2 22'))).toContain('succeeded!');
  });
});
