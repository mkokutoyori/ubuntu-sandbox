/**
 * OSPF process settings that were stored and never applied now decide.
 *
 * Authorities. Cisco IOS IP Routing: OSPF Command Reference (official_docs):
 * `max-metric router-lsa` (transit links at 65535, 16711680 for the external and
 * summary LSAs, `on-startup`), `summary-address` (the summary takes the LOWEST
 * metric of its components), `show ip ospf max-metric` and `show ip ospf
 * summary-address`, `area authentication`. RFC 6987 for the stub router, RFC
 * 2328 sections 9.5.1 (NBMA) and D (authentication). VRP: the stub-router pages
 * of the Huawei references (500 s by default) and an eNSP transcript
 * (ll-206/Notes-for-Network-Engineer-eNSP-) where the summary of imported routes
 * of cost 1 is learned with cost 2, the RFC 3101 rule.
 *
 * 6 of the 7 cases fall on ef03f68fb. The one that passes either way is the
 * witness of the lab: without the setting, the shortest path goes through C.
 */
import { describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { Cable } from '@/network/hardware/Cable';
import { restoreProductionDefaults } from '../../support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

const type = async (device: Cli, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
};

function virtualTime(): (seconds: number) => Promise<void> {
  restoreProductionDefaults();
  const clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  return async (seconds) => {
    for (let i = 0; i < seconds; i++) { clock.advance(1000); await new Promise((resolve) => setImmediate(resolve)); }
  };
}

const router = async (name: string, id: string, interfaces: ReadonlyArray<readonly [string, string]>, ...lines: string[]): Promise<CiscoRouter> => {
  const device = new CiscoRouter(name);
  await type(device, 'enable', 'configure terminal');
  for (const [iface, address] of interfaces) await type(device, `interface ${iface}`, `ip address ${address} 255.255.255.0`, 'no shutdown', 'exit');
  await type(device, ...lines, 'router ospf 1', `router-id ${id}`, 'network 10.0.0.0 0.255.255.255 area 0', 'redistribute static subnets', 'end');
  return device;
};

const link = (a: CiscoRouter | HuaweiRouter, portA: string, b: CiscoRouter | HuaweiRouter, portB: string): void => {
  new Cable(`${portA}-${portB}`).connect(a.getPort(portA)!, b.getPort(portB)!);
};

async function triangle() {
  const pass = virtualTime();
  const a = await router('A', '1.1.1.1', [['GigabitEthernet0/0', '10.0.12.1'], ['GigabitEthernet0/1', '10.0.13.1']]);
  const c = await router('C', '3.3.3.3', [['GigabitEthernet0/0', '10.0.23.3'], ['GigabitEthernet0/1', '10.0.13.3'], ['GigabitEthernet0/2', '10.0.34.3']],
    'ip route 172.16.1.0 255.255.255.0 Null0', 'ip route 172.16.2.0 255.255.255.0 Null0', 'ip route 172.17.1.0 255.255.255.0 Null0');
  const d = await router('D', '4.4.4.4', [['GigabitEthernet0/0', '10.0.34.4'], ['GigabitEthernet0/1', '10.0.14.4']]);
  const b = await router('B', '2.2.2.2', [['GigabitEthernet0/0', '10.0.12.2'], ['GigabitEthernet0/1', '10.0.23.2'], ['GigabitEthernet0/2', '10.0.14.2']]);
  link(a, 'GigabitEthernet0/0', b, 'GigabitEthernet0/0');
  link(a, 'GigabitEthernet0/1', c, 'GigabitEthernet0/1');
  link(b, 'GigabitEthernet0/1', c, 'GigabitEthernet0/0');
  link(c, 'GigabitEthernet0/2', d, 'GigabitEthernet0/0');
  link(b, 'GigabitEthernet0/2', d, 'GigabitEthernet0/1');
  await pass(60);
  return { a, c, pass };
}

const routes = (device: Cli): Promise<string> => type(device, 'show ip route ospf');

describe('max-metric router-lsa', () => {
  it('witness: without it the shortest path goes through C', async () => {
    const { a } = await triangle();
    expect(await routes(a)).toMatch(/10\.0\.34\.0\/24 \[110\/2\] via 10\.0\.13\.3/);
  });

  it('turns the transit traffic away and is undone', async () => {
    const { a, c, pass } = await triangle();
    await type(c, 'configure terminal', 'router ospf 1', 'max-metric router-lsa external-lsa', 'end');
    await pass(20);
    expect(await routes(a)).toMatch(/10\.0\.34\.0\/24 \[110\/3\] via 10\.0\.12\.2/);
    expect(await routes(a)).toMatch(/172\.16\.1\.0 \[110\/16711680\] via 10\.0\.13\.3/);
    const shown = await type(c, 'show ip ospf max-metric');
    expect(shown).toContain(' Originating router-LSAs with maximum metric\n    Condition: always, State: active\n    Advertise external-LSAs with metric 16711680');
    expect(await type(c, 'show running-config')).toContain('\n max-metric router-lsa external-lsa 16711680\n');
    await type(c, 'configure terminal', 'router ospf 1', 'no max-metric router-lsa', 'end');
    await pass(20);
    expect(await routes(a)).toMatch(/10\.0\.34\.0\/24 \[110\/2\] via 10\.0\.13\.3/);
  });

  it('on-startup waits for a restart and lasts the seconds it was given', async () => {
    const { a, c, pass } = await triangle();
    await type(c, 'configure terminal', 'router ospf 1', 'max-metric router-lsa on-startup 60', 'end', 'write memory');
    await pass(20);
    expect(await routes(a)).toMatch(/10\.0\.34\.0\/24 \[110\/2\] via 10\.0\.13\.3/);
    c.powerOff();
    await pass(60);
    c.powerOn();
    await pass(50);
    expect(await routes(a)).toMatch(/10\.0\.34\.0\/24 \[110\/3\] via 10\.0\.12\.2/);
    await pass(40);
    expect(await routes(a)).toMatch(/10\.0\.34\.0\/24 \[110\/2\] via 10\.0\.13\.3/);
  });
});

describe('the summary of redistributed routes', () => {
  it('IOS replaces the components, or hides them with not-advertise', async () => {
    const { a, c, pass } = await triangle();
    await type(c, 'configure terminal', 'router ospf 1', 'summary-address 172.16.0.0 255.255.0.0 tag 9',
      'summary-address 172.17.0.0 255.255.0.0 not-advertise', 'summary-address 198.51.100.0 255.255.255.0', 'end');
    await pass(20);
    const table = await routes(a);
    expect(table).toMatch(/O E2 +172\.16\.0\.0\/16 \[110\/20\]/);
    expect(table).not.toMatch(/172\.16\.1\.0|172\.17\./);
    expect(await type(a, 'show ip ospf database external 172.16.0.0')).toContain('External Route Tag: 9');
    expect(await type(c, 'show ip ospf summary-address')).toBe([
      'OSPF Process 1, Summary-address', '', '172.16.0.0/255.255.0.0 Metric 20, Type 2, Tag 9',
      '172.17.0.0/255.255.0.0 Metric 20, Type 2, Tag 0', '198.51.100.0/255.255.255.0 Metric -1, Type 0, Tag 0',
    ].join('\n'));
    await type(c, 'configure terminal', 'router ospf 1', 'no summary-address 172.16.0.0 255.255.0.0', 'end');
    await pass(20);
    expect(await routes(a)).toMatch(/172\.16\.1\.0 \[110\/20\]/);
  });

  it('VRP adds one to the highest type 2 cost, and applies stub-router', async () => {
    const pass = virtualTime();
    const [ar1, ar2] = [new HuaweiRouter('AR1'), new HuaweiRouter('AR2')];
    link(ar1, 'GE0/0/0', ar2, 'GE0/0/0');
    await type(ar1, 'system-view', 'interface GE0/0/0', 'ip address 10.0.12.1 24', 'undo shutdown', 'quit', 'ospf 1 router-id 1.1.1.1',
      'area 0', 'network 10.0.0.0 0.255.255.255', 'return');
    await type(ar2, 'system-view', 'interface GE0/0/0', 'ip address 10.0.12.2 24', 'undo shutdown', 'quit', 'ip route-static 10.11.1.0 24 NULL0',
      'ip route-static 10.11.2.0 24 NULL0', 'ospf 1 router-id 2.2.2.2', 'import-route static', 'asbr-summary 10.11.0.0 255.255.248.0',
      'stub-router include-stub', 'lsa-arrival-interval 500', 'area 0', 'network 10.0.0.0 0.255.255.255', 'return');
    await pass(30);
    const table = await type(ar1, 'display ip routing-table protocol ospf');
    expect(table).toContain('      10.11.0.0/21  O_ASE   150  2           D   10.0.12.2');
    expect(table).not.toContain('10.11.1.0/24');
    expect(await type(ar1, 'display ospf lsdb router originate-router 2.2.2.2')).toContain('     Metric : 65535');
    const configuration = (await type(ar2, 'display current-configuration')).split('\n');
    for (const line of [' asbr-summary 10.11.0.0 255.255.248.0', ' stub-router include-stub', ' lsa-arrival-interval 500']) expect(configuration).toContain(line);
    expect(await type(ar2, 'system-view', 'ospf 1', 'stub-router zorglub')).toContain('Error: Wrong parameter');
  });
});

describe('neighbors that must be named or authenticated', () => {
  async function pair(networkType: string | null) {
    const pass = virtualTime();
    const vrp = new HuaweiRouter('AR1');
    const ios = new CiscoRouter('R2');
    link(vrp, 'GE0/0/0', ios, 'GigabitEthernet0/0');
    await type(vrp, 'system-view', 'interface GE0/0/0', 'ip address 10.0.12.1 24', 'undo shutdown', ...(networkType ? ['ospf network-type nbma'] : []),
      'quit', 'ospf 1 router-id 1.1.1.1', 'area 0', 'network 10.0.0.0 0.255.255.255', 'return');
    await type(ios, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.12.2 255.255.255.0', 'no shutdown',
      ...(networkType ? ['ip ospf network non-broadcast'] : []), 'exit', 'router ospf 1', 'router-id 2.2.2.2', 'network 10.0.0.0 0.255.255.255 area 0', 'end');
    await pass(60);
    return { vrp, ios, pass };
  }
  const adjacent = async (ios: CiscoRouter): Promise<boolean> => (await type(ios, 'show ip ospf neighbor')).includes('FULL');

  it('an NBMA network finds nobody until a neighbor is configured', async () => {
    const { vrp, ios, pass } = await pair('nbma');
    expect(await adjacent(ios)).toBe(false);
    await type(vrp, 'system-view', 'ospf 1', 'peer 10.0.12.2', 'return');
    await pass(60);
    expect(await adjacent(ios)).toBe(true);
    expect(await type(vrp, 'display current-configuration')).toContain('\n peer 10.0.12.2\n');
  });

  it('area authentication breaks the adjacency until both sides share the key', async () => {
    const { vrp, ios, pass } = await pair(null);
    expect(await adjacent(ios)).toBe(true);
    await type(vrp, 'system-view', 'ospf 1', 'area 0', 'authentication-mode md5 1 cipher Clairval', 'return');
    await pass(60);
    expect(await adjacent(ios)).toBe(false);
    await type(ios, 'configure terminal', 'router ospf 1', 'area 0 authentication message-digest', 'exit', 'interface GigabitEthernet0/0',
      'ip ospf message-digest-key 1 md5 Clairval', 'end');
    await pass(60);
    expect(await adjacent(ios)).toBe(true);
    await type(ios, 'configure terminal', 'interface GigabitEthernet0/0', 'ip ospf authentication null', 'end');
    await pass(60);
    expect(await adjacent(ios)).toBe(false);
    expect(await type(ios, 'show running-config interface GigabitEthernet0/0')).toContain(' ip ospf authentication null');
    expect(await type(vrp, 'display current-configuration')).toContain('  authentication-mode md5 1 cipher Clairval');
  });
});
