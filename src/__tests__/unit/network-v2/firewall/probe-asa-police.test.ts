/*
 * `police` in a policy map of the ASA: the rate limit drops, counts and is shown. Authority: ASA command reference (police, show
 * service-policy, example of the police view), on the token bucket of the IOS routers (qos/CarPolicer).
 * Before the change the command was refused: every case falls but the witness (ten pings without a limit).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function meanwhile<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  while (!done) {
    clock.advance(200);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const [pc, server] = ['PC', 'SRV'].map((name) => new LinuxPC('linux-pc', name, 0, 0));
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
  new Cable('b').connect(fw.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
  await type(pc, 'sudo ip addr add 10.1.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.1.0.1');
  await type(server, 'sudo ip addr add 10.2.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.2.0.1');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 10.2.0.1 255.255.255.0', 'no shutdown', 'exit',
    'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit', 'logging enable', 'logging buffered debugging', ...settings);
  return { fw, pc, server };
}

const reaches = async (pc: LinuxPC, target = '10.2.0.10'): Promise<boolean> => (await meanwhile(type(pc, `ping -c 1 -W 1 ${target}`))).includes(' 0% packet loss');

const pings = async (pc: LinuxPC, count = 10): Promise<number> => Number(/(\d+) received/.exec(await meanwhile(type(pc, `ping -c ${count} -i 0.2 -s 972 10.2.0.10`)))?.[1]);
const policy = (action: string, where = 'interface inside'): string[] => ['class-map ALL', 'match any', 'policy-map LIMIT', 'class ALL', action, 'exit', 'exit', `service-policy LIMIT ${where}`];

describe('police', () => {
  it('witness: ten pings pass without a limit', async () => {
    expect(await pings((await lab()).pc)).toBe(10);
  });

  it('drops what exceeds the rate entering the interface, and shows it', async () => {
    const { fw, pc } = await lab(...policy('police input 8000 3000'));
    expect(await pings(pc)).toBe(4);
    const shown = await type(fw, 'show service-policy police');
    expect(shown).toMatch(/Interface inside:\n {2}Service-policy: LIMIT\n {4}Class-map: ALL\n {6}Input police Interface inside:\n {8}cir 8000 bps, bc 3000 bytes\n {8}conformed 4 packets, 4000 bytes; actions: transmit\n {8}exceeded 6 packets, 6000 bytes; actions: drop\n {8}conformed 106 bps, exceed 160 bps$/);
    expect(await type(fw, 'show asp drop')).toMatch(/QoS rate exceeded \(rate-exceeded\) +6/);
    await type(fw, 'clear service-policy interface inside');
    expect(await type(fw, 'show service-policy police')).toContain('conformed 0 packets, 0 bytes');
  });

  it('limits the answers when it polices the other direction, and nothing with transmit', async () => {
    const { fw, pc } = await lab(...policy('police output 8000 3000'));
    expect(await pings(pc)).toBe(4);
    expect(await type(fw, 'show service-policy police')).toContain('Output police Interface inside:');
    await type(fw, 'policy-map LIMIT', 'class ALL', 'police output 8000 3000 conform-action transmit exceed-action transmit');
    clock.advance(10_000);
    expect(await pings(pc)).toBe(10);
  });

  it('applies everywhere with a global policy, to the class it names only', async () => {
    const { fw, pc } = await lab('no service-policy global_policy global', 'access-list UDP extended permit udp any4 any4', 'class-map UDPONLY', 'match access-list UDP', 'policy-map LIMIT', 'class UDPONLY', 'police input 8000 1000', 'exit', 'class inspection_default', 'inspect icmp', 'exit', 'exit', 'service-policy LIMIT global');
    expect(await pings(pc)).toBe(10);
    await type(fw, 'policy-map LIMIT', 'class class-default', 'police input 8000 3000');
    clock.advance(10_000);
    expect(await pings(pc)).toBe(4);
  });

  it('renders, refuses and removes', async () => {
    const { fw } = await lab(...policy('police input 100000'));
    const lines = async (): Promise<string[]> => (await type(fw, 'show running-config policy-map')).split('\n').filter((line) => line.includes('police'));
    await type(fw, 'policy-map LIMIT', 'class ALL', 'police output 100000 20000 conform-action drop');
    expect(await lines()).toEqual(['  police input 100000', '  police output 100000 20000 conform-action drop exceed-action drop']);
    expect(await type(fw, 'show service-policy police')).toContain('cir 100000 bps, bc 3125 bytes');
    for (const line of ['police', 'police input 7999', 'police both 100000', 'police input 100000 999', 'police input 100000 exceed-action drop']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'no police output');
    expect(await lines()).toEqual(['  police input 100000']);
    await type(fw, 'no police');
    expect(await lines()).toEqual([]);
  });
});
