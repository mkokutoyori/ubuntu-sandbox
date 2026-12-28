/**
 * `display ip routing-table` and its neighbours follow real VRP output, and the
 * preferences VRP prints are the ones that choose the route.
 *
 * Authorities. eNSP transcripts (ll-206/Notes-for-Network-Engineer-eNSP-,
 * channith/Lab-Huawei for the switch), the captures P1-04 (equal-cost static
 * routes, flags RD) and P1-08 of FreddyMahery/huawei-ensp-ospf-labs, and
 * networktocode/ntc-templates (huawei_vrp display_ip_routing-table_verbose, an AR
 * where EBGP holds preference 255) for `verbose`. `protocol` prints the active
 * and inactive sections of the public eNSP lab write-ups.
 *
 * 6 of the 7 cases fall on ef03f68fb. The one that passes either way is the
 * witness: it proves that the lab converges and that every source fills the table.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { HuaweiSwitch } from '@/network/devices/HuaweiSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { restoreProductionDefaults } from '../../support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

const type = async (device: Cli, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
};

const HEADER = [
  'Route Flags: R - relay, D - download to fib',
  '-'.repeat(78),
];
const COLUMNS = ['Destination/Mask    Proto   Pre  Cost      Flags NextHop         Interface', ''];

describe('the routing table of a VRP router', () => {
  let ar1: HuaweiRouter;
  let pass: (seconds: number) => Promise<void>;

  beforeEach(async () => {
    restoreProductionDefaults();
    const clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    pass = async (seconds) => {
      for (let i = 0; i < seconds; i++) { clock.advance(1000); await new Promise((resolve) => setImmediate(resolve)); }
    };
    ar1 = new HuaweiRouter('AR1');
    const ar2 = new HuaweiRouter('AR2');
    const ios = new CiscoRouter('R4');
    new Cable('ospf').connect(ar1.getPort('GE0/0/0')!, ios.getPort('GigabitEthernet0/0')!);
    new Cable('rip').connect(ar1.getPort('GE0/0/1')!, ar2.getPort('GE0/0/0')!);
    await type(ar1, 'system-view', 'interface LoopBack0', 'ip address 1.1.1.1 32', 'interface GE0/0/0', 'ip address 10.0.12.1 24', 'undo shutdown',
      'interface GE0/0/1', 'ip address 10.0.13.1 24', 'undo shutdown', 'quit', 'ospf 1 router-id 1.1.1.1', 'area 0', 'network 10.0.12.0 0.0.0.255',
      'quit', 'quit', 'rip 1', 'version 2', 'network 10.0.0.0', 'quit', 'bgp 65001', 'peer 10.0.12.4 as-number 65001', 'quit',
      'ip route-static 172.16.0.0 16 NULL0', 'ip route-static 172.17.0.0 16 10.0.12.4', 'ip route-static 172.17.0.0 16 10.0.13.2',
      'ip route-static 172.18.0.0 16 GE0/0/1 10.0.13.2', 'ip route-static 192.0.2.0 24 10.0.13.2', 'return');
    await type(ar2, 'system-view', 'interface GE0/0/0', 'ip address 10.0.13.2 24', 'undo shutdown', 'interface LoopBack0', 'ip address 2.2.2.2 24',
      'interface LoopBack1', 'ip address 10.77.0.1 16', 'quit', 'rip 1', 'version 2', 'undo summary', 'network 2.0.0.0', 'network 10.0.0.0', 'return');
    await type(ios, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.12.4 255.255.255.0', 'no shutdown', 'exit',
      'ip route 192.0.2.0 255.255.255.0 Null0', 'ip route 10.77.0.0 255.255.0.0 Null0', 'ip route 10.78.0.0 255.255.0.0 Null0',
      'router ospf 1', 'network 10.0.12.0 0.0.0.255 area 0', 'redistribute static subnets', 'exit',
      'router bgp 65001', 'neighbor 10.0.12.1 remote-as 65001', 'network 10.78.0.0 mask 255.255.0.0', 'end');
    await pass(90);
  });

  it('witness: static, RIP and OSPF all fill the table of the lab', async () => {
    const table = await type(ar1, 'display ip routing-table');
    for (const prefix of ['172.16.0.0/16', '2.2.2.0/24', '10.78.0.0/16']) expect(table).toContain(prefix);
  });

  it('prints every route in address order, with the host routes and the interface wrapped at 80 columns', async () => {
    expect((await type(ar1, 'display ip routing-table')).split('\n')).toEqual([
      ...HEADER, 'Routing Tables: Public', '         Destinations : 18       Routes : 19       ', '', ...COLUMNS,
      '        1.1.1.1/32  Direct  0    0           D   127.0.0.1       LoopBack0',
      '        2.2.2.0/24  RIP     100  1           D   10.0.13.2       GigabitEthernet', '0/0/1',
      '      10.0.12.0/24  Direct  0    0           D   10.0.12.1       GigabitEthernet', '0/0/0',
      '      10.0.12.1/32  Direct  0    0           D   127.0.0.1       GigabitEthernet', '0/0/0',
      '    10.0.12.255/32  Direct  0    0           D   127.0.0.1       GigabitEthernet', '0/0/0',
      '      10.0.13.0/24  Direct  0    0           D   10.0.13.1       GigabitEthernet', '0/0/1',
      '      10.0.13.1/32  Direct  0    0           D   127.0.0.1       GigabitEthernet', '0/0/1',
      '    10.0.13.255/32  Direct  0    0           D   127.0.0.1       GigabitEthernet', '0/0/1',
      '      10.77.0.0/16  RIP     100  1           D   10.0.13.2       GigabitEthernet', '0/0/1',
      '      10.78.0.0/16  O_ASE   150  20          D   10.0.12.4       GigabitEthernet', '0/0/0',
      '      127.0.0.0/8   Direct  0    0           D   127.0.0.1       InLoopBack0',
      '      127.0.0.1/32  Direct  0    0           D   127.0.0.1       InLoopBack0',
      '127.255.255.255/32  Direct  0    0           D   127.0.0.1       InLoopBack0',
      '     172.16.0.0/16  Static  60   0           D   0.0.0.0         NULL0',
      '     172.17.0.0/16  Static  60   0          RD   10.0.12.4       GigabitEthernet', '0/0/0',
      '                    Static  60   0          RD   10.0.13.2       GigabitEthernet', '0/0/1',
      '     172.18.0.0/16  Static  60   0           D   10.0.13.2       GigabitEthernet', '0/0/1',
      '      192.0.2.0/24  Static  60   0          RD   10.0.13.2       GigabitEthernet', '0/0/1',
      '255.255.255.255/32  Direct  0    0           D   127.0.0.1       InLoopBack0',
    ]);
  });

  it('one protocol has an active and an inactive section', async () => {
    const [active, inactive] = (await type(ar1, 'display ip routing-table protocol ospf')).split('OSPF routing table status : <Inactive>');
    expect(active).toContain('Public routing table : OSPF\n         Destinations : 3        Routes : 3        \n\nOSPF routing table status : <Active>');
    expect(active).toContain('      10.78.0.0/16  O_ASE');
    expect(inactive).toContain('      10.77.0.0/16  O_ASE   150  20              10.0.12.4       GigabitEthernet\n0/0/0');
    expect(inactive).toContain('      192.0.2.0/24  O_ASE');
    expect(await type(ar1, 'display ip routing-table protocol zorglub')).toContain('Error: Wrong parameter');
  });

  it('RIP (100) is preferred to an external OSPF route (150), BGP (255) to nothing', async () => {
    const bgp = await type(ar1, 'display ip routing-table protocol bgp');
    expect(bgp.split('<Inactive>')[1]).toContain('10.78.0.0/16  IBGP    255  0');
    await type(ar1, 'system-view', 'rip 1', 'preference 200', 'return');
    expect(await type(ar1, 'display ip routing-table 10.77.0.1')).toContain('      10.77.0.0/16  O_ASE   150');
    expect(await type(ar1, 'display current-configuration')).toContain('\n preference 200\n');
    await type(ar1, 'system-view', 'rip 1', 'undo preference', 'return');
    expect(await type(ar1, 'display ip routing-table 10.77.0.1')).toContain('      10.77.0.0/16  RIP     100');
  });

  it('a destination shows its equal-cost routes', async () => {
    expect(await type(ar1, 'display ip routing-table 172.17.4.4')).toBe([
      ...HEADER, 'Routing Table : Public', 'Summary Count : 2', ...COLUMNS,
      '     172.17.0.0/16  Static  60   0          RD   10.0.12.4       GigabitEthernet', '0/0/0',
      '                    Static  60   0          RD   10.0.13.2       GigabitEthernet', '0/0/1',
    ].join('\n'));
  });

  it('verbose details each route, the inactive ones included', async () => {
    const shown = await type(ar1, 'display ip routing-table verbose');
    expect(shown).toContain([
      'Destination: 10.77.0.0/16',
      '     Protocol: O_ASE            Process ID: 1',
      '   Preference: 150                    Cost: 20',
      '      NextHop: 10.0.12.4         Neighbour: 0.0.0.0',
      '        State: Inactive Adv            Age: ',
    ].join('\n'));
    expect(shown).toContain(' RelayNextHop: 0.0.0.0           Interface: GigabitEthernet0/0/0\n     TunnelID: 0x0                   Flags:  D');
  });
});

describe('the routing table of a VRP switch', () => {
  it('has no broadcast host route and answers by protocol and by destination', async () => {
    restoreProductionDefaults();
    const sw = new HuaweiSwitch('switch-huawei', 'LSW1', 24, 0, 0);
    new Cable('member').connect(new LinuxPC('linux-pc', 'PC1').getPort('eth0')!, sw.getPort('GigabitEthernet0/0/1')!);
    await type(sw, 'system-view', 'vlan 10', 'quit', 'interface GigabitEthernet0/0/1', 'port link-type access', 'port default vlan 10', 'quit',
      'interface Vlanif10', 'ip address 192.168.12.1 24', 'quit', 'ip route-static 10.9.0.0 24 192.168.12.2',
      'ip route-static 10.9.0.0 24 192.168.12.3 preference 100');
    expect((await type(sw, 'display ip routing-table')).split('\n').slice(3)).toEqual([
      '         Destinations : 5        Routes : 5        ', '', ...COLUMNS,
      '       10.9.0.0/24  Static  60   0          RD   192.168.12.2    Vlanif10',
      '      127.0.0.0/8   Direct  0    0           D   127.0.0.1       InLoopBack0',
      '      127.0.0.1/32  Direct  0    0           D   127.0.0.1       InLoopBack0',
      '   192.168.12.0/24  Direct  0    0           D   192.168.12.1    Vlanif10',
      '   192.168.12.1/32  Direct  0    0           D   127.0.0.1       Vlanif10',
    ]);
    expect((await type(sw, 'display ip routing-table protocol static')).split('<Inactive>')[1]).toContain('192.168.12.3');
    expect(await type(sw, 'display ip routing-table 10.9.0.7')).toContain('Summary Count : 1');
  });
});
