/*
 * Probe — an unanswered echo sent from a switch's SVI (Catalyst `interface Vlan`, Huawei `interface Vlanif`) waits its timeout before the
 * next one leaves, as the router's ping and traceroute already did. Measured before the fix: SwitchSvi.executePingSequence and
 * SwitchSvi.executeTraceroute ignored their timeout (`_timeoutMs`), so `ping 10.0.0.1` from a Catalyst whose target sat in another VLAN
 * printed its five dots in zero time where IOS announces "timeout is 2 seconds" and waits two seconds per dot, a `ping 10.0.0.1 repeat 1000`
 * ended at once, leaving an operator no time to fix the VLAN while it ran (the scenario of the VLAN-recovery probe), and a VRP `tracert`
 * printed its `*  *  *` hops in zero time.
 * Authority: the IP ping page is not in official_docs/; the IOS MPLS Command Reference (official_docs/cisco/mp-cr-book.pdf, ping mpls)
 * gives the same echo family's timeout as "the timeout interval in seconds ... The default is 2 seconds", the header IOS prints
 * ("timeout is 2 seconds", formatCiscoPing) announces it, and the router of the simulator (Router.executePingSequence,
 * Router.executeTraceroute) already waits it per silent probe, and once when the next hop never answers ARP.
 * Measured on a VirtualTimeScheduler: the virtual time a command takes is the sum of the waits it asked for.
 * Discriminated with git stash of SwitchSvi.ts and Switch.ts: 5 of the 9 cases fall before the fix. Pass either way: the WITNESS of an
 * answered ping and the WITNESS of an answered tracert from the same SVI (no wait: proves the lab reaches its target and the clock reads
 * the command), the WITNESS of the IOS router (it already waited: same lab, same command, same ten seconds), and the rendered text of the
 * unanswered ping, which did not change (only its duration did).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { HuaweiSwitch } from '@/network/devices/HuaweiSwitch';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Shell { executeCommand(command: string): Promise<string> | string }

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const MASK = new SubnetMask('255.255.255.0');

async function type(device: Shell, commands: readonly string[]): Promise<void> {
  for (const command of commands) await clock.advanceUntilSettled(Promise.resolve(device.executeCommand(command)));
}

async function timed(device: Shell, command: string): Promise<{ output: string; elapsedMs: number }> {
  const start = clock.now();
  const output = String(await clock.advanceUntilSettled(Promise.resolve(device.executeCommand(command))));
  return { output, elapsedMs: clock.now() - start };
}

function host(name: string, address: string): LinuxPC {
  const pc = new LinuxPC('linux-pc', name);
  pc.getPorts()[0].configureIP(new IPAddress(address), MASK);
  return pc;
}

async function catalyst(): Promise<CiscoSwitch> {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 26, 100, 0);
  new Cable('to-stranger').connect(host('STRANGER', '10.0.0.1').getPorts()[0], sw.getPort('FastEthernet0/1')!);
  new Cable('to-neighbour').connect(host('NEIGHBOUR', '10.0.0.3').getPorts()[0], sw.getPort('FastEthernet0/3')!);
  await type(sw, ['enable', 'configure terminal', 'vlan 10', 'exit', 'vlan 20', 'exit',
    'interface FastEthernet0/1', 'switchport mode access', 'switchport access vlan 20', 'exit',
    'interface FastEthernet0/3', 'switchport mode access', 'switchport access vlan 10', 'exit',
    'interface vlan 10', 'ip address 10.0.0.254 255.255.255.0', 'no shutdown', 'end']);
  return sw;
}

async function huawei(): Promise<{ sw: HuaweiSwitch; neighbour: LinuxPC }> {
  const sw = new HuaweiSwitch('switch-huawei', 'SW', 8, 0, 0);
  const neighbour = host('NEIGHBOUR', '10.0.0.3');
  new Cable('to-stranger').connect(host('STRANGER', '10.0.0.1').getPorts()[0], sw.getPort('GigabitEthernet0/0/1')!);
  new Cable('to-neighbour').connect(neighbour.getPorts()[0], sw.getPort('GigabitEthernet0/0/3')!);
  await type(sw, ['system-view', 'vlan batch 10 20', 'interface GigabitEthernet0/0/1',
    'port link-type access', 'port default vlan 20', 'quit', 'interface GigabitEthernet0/0/3',
    'port link-type access', 'port default vlan 10', 'quit', 'interface Vlanif10',
    'ip address 10.0.0.254 255.255.255.0', 'quit', 'quit']);
  return { sw, neighbour };
}

describe('a Catalyst pinging from its SVI an address nobody answers', () => {
  it('waits the default two seconds per dot: five dots take ten seconds', async () => {
    const sw = await catalyst();
    const { elapsedMs } = await timed(sw, 'ping 10.0.0.1');
    expect(elapsedMs).toBe(10_000);
  });

  it('waits the timeout the operator typed: repeat 3 timeout 1 takes three seconds', async () => {
    const sw = await catalyst();
    const { elapsedMs } = await timed(sw, 'ping 10.0.0.1 repeat 3 timeout 1');
    expect(elapsedMs).toBe(3_000);
  });

  it('prints what IOS prints for it (the text did not change, only the time it takes)', async () => {
    const sw = await catalyst();
    const { output } = await timed(sw, 'ping 10.0.0.1');
    expect(output).toContain('Sending 5, 100-byte ICMP Echos to 10.0.0.1, timeout is 2 seconds:');
    expect(output).toContain('.....');
    expect(output).toContain('Success rate is 0 percent (0/5)');
  });

  it('WITNESS: an answered ping from the same SVI does not wait', async () => {
    const sw = await catalyst();
    const { output, elapsedMs } = await timed(sw, 'ping 10.0.0.3');
    expect(output).toContain('!!!!!');
    expect(elapsedMs).toBe(0);
  });
});

describe('a Huawei switch pinging from its Vlanif an address nobody answers', () => {
  it('waits the default two seconds per echo: ping -c 2 takes four seconds', async () => {
    const { sw } = await huawei();
    const { output, elapsedMs } = await timed(sw, 'ping -c 2 10.0.0.1');
    expect(output).toContain('Request timeout');
    expect(elapsedMs).toBe(4_000);
  });
});

describe('a Huawei switch tracing from its Vlanif', () => {
  it('waits the timeout once when the next hop never answers ARP', async () => {
    const { sw } = await huawei();
    const { output, elapsedMs } = await timed(sw, 'tracert 10.0.0.1');
    expect(output).toContain(' 1  *  *  *');
    expect(elapsedMs).toBe(2_000);
  });

  it('waits the timeout for every silent probe: two hops of three probes take twelve seconds', async () => {
    const { sw, neighbour } = await huawei();
    await type(neighbour, ['sudo iptables -A INPUT -p icmp -j DROP']);
    const { output, elapsedMs } = await timed(sw, 'tracert -h 2 10.0.0.3');
    expect(output).toContain(' 2  *  *  *');
    expect(elapsedMs).toBe(12_000);
  });

  it('WITNESS: a traced neighbour that answers costs no wait', async () => {
    const { sw } = await huawei();
    const { output, elapsedMs } = await timed(sw, 'tracert 10.0.0.3');
    expect(output).toMatch(/ 1 10\.0\.0\.3 /);
    expect(elapsedMs).toBe(0);
  });
});

describe('WITNESS: the IOS router of the same lab', () => {
  it('already waited two seconds per dot', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 26, 100, 0);
    const router = new CiscoRouter('R1');
    new Cable('to-stranger').connect(host('STRANGER', '10.0.0.1').getPorts()[0], sw.getPort('FastEthernet0/1')!);
    new Cable('to-router').connect(router.getPorts()[0], sw.getPort('FastEthernet0/2')!);
    await type(sw, ['enable', 'configure terminal', 'vlan 10', 'exit', 'vlan 20', 'exit',
      'interface FastEthernet0/1', 'switchport mode access', 'switchport access vlan 20', 'exit',
      'interface FastEthernet0/2', 'switchport mode access', 'switchport access vlan 10', 'end']);
    await type(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/0',
      'ip address 10.0.0.254 255.255.255.0', 'no shutdown', 'end']);
    const { elapsedMs } = await timed(router, 'ping 10.0.0.1');
    expect(elapsedMs).toBe(10_000);
  });
});
