/**
 * The VRP views of OSPF follow real output, and an ASBR is known across areas.
 *
 * Authorities. The Huawei AR troubleshooting guide "OSPF peer status abnormal"
 * (info.support.huawei.com, tsrev_ar) for `display ospf peer`, `peer brief`,
 * `interface`, `brief` and `peer last-nbr-down`; public eNSP transcripts
 * (ll-206/Notes-for-Network-Engineer-eNSP-, channith/Lab-Huawei,
 * FreddyMahery/huawei-ensp-ospf-labs) for `lsdb`, `routing`, `abr-asbr`,
 * `vlink` and the options of `import-route`. For IOS, the OSPF command
 * reference (official_docs/cisco/ios-ip-routing) for `border-routers`, and
 * RFC 2328 sections 12.4.1 (E-bit) and 12.4.3 (type 4 summaries).
 *
 * 12 of the 13 cases fall on 5a29faf3e. The one that passes either way is the
 * witness: it proves that the lab converges and that AR1 reaches the backbone.
 */
import { beforeEach, describe, expect, it } from 'vitest';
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

interface Lab { ar1: HuaweiRouter; ar2: HuaweiRouter; ar3: HuaweiRouter; ios: CiscoRouter; first: Cable; pass(seconds: number): Promise<void> }

async function buildLab(): Promise<Lab> {
  restoreProductionDefaults();
  const clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) { clock.advance(1000); await new Promise((resolve) => setImmediate(resolve)); }
  };
  const [ar1, ar2, ar3] = ['AR1', 'AR2', 'AR3'].map((name) => new HuaweiRouter(name));
  const ios = new CiscoRouter('R4');
  const first = new Cable('first');
  first.connect(ar1.getPort('GE0/0/0')!, ar2.getPort('GE0/0/0')!);
  new Cable('second').connect(ar2.getPort('GE0/0/1')!, ar3.getPort('GE0/0/0')!);
  new Cable('third').connect(ar3.getPort('GE0/0/1')!, ios.getPort('GigabitEthernet0/0')!);
  await type(ar1, 'system-view', 'interface LoopBack0', 'ip address 1.1.1.1 32', 'interface GE0/0/0', 'ip address 10.0.12.1 24', 'undo shutdown',
    'quit', 'ospf 1 router-id 1.1.1.1', 'area 1', 'network 1.1.1.1 0.0.0.0', 'network 10.0.12.0 0.0.0.255', 'return');
  await type(ar2, 'system-view', 'interface GE0/0/0', 'ip address 10.0.12.2 24', 'undo shutdown', 'interface GE0/0/1', 'ip address 10.0.23.2 24',
    'undo shutdown', 'quit', 'ospf 1 router-id 2.2.2.2', 'area 1', 'network 10.0.12.0 0.0.0.255', 'quit', 'area 0', 'network 10.0.23.0 0.0.0.255', 'return');
  await type(ar3, 'system-view', 'interface GE0/0/0', 'ip address 10.0.23.3 24', 'undo shutdown', 'interface GE0/0/1', 'ip address 10.0.34.3 24',
    'undo shutdown', 'quit', 'ospf 1 router-id 3.3.3.3', 'area 0', 'network 10.0.0.0 0.0.255.255', 'return');
  await type(ios, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.34.4 255.255.255.0', 'no shutdown', 'exit',
    'ip route 192.0.2.0 255.255.255.0 Null0', 'router ospf 1', 'router-id 4.4.4.4', 'network 10.0.34.0 0.0.0.255 area 0', 'redistribute static subnets', 'end');
  await pass(60);
  return { ar1, ar2, ar3, ios, first, pass };
}

describe('the VRP views of OSPF', () => {
  let lab: Lab;
  beforeEach(async () => { lab = await buildLab(); });

  it('witness: the lab converges and AR1 routes to the backbone', async () => {
    expect(await type(lab.ar1, 'display ip routing-table')).toContain('10.0.34.0/24');
  });

  it('display ospf peer names the area, the interface and the two routers of the link', async () => {
    const shown = await type(lab.ar1, 'display ospf peer');
    expect(shown.split('\n').slice(0, 8)).toEqual([
      '', '\t OSPF Process 1 with Router ID 1.1.1.1', '\t\t Neighbors', '',
      " Area 0.0.0.1 interface 10.0.12.1(GigabitEthernet0/0/0)'s neighbors",
      ' Router ID: 2.2.2.2          Address: 10.0.12.2',
      '   State: Full  Mode:Nbr is  Master  Priority: 1',
      '   DR: 10.0.12.1  BDR: 10.0.12.2  MTU: 0',
    ]);
    expect(shown).toContain('   Neighbor is up for 00:01:00');
  });

  it('display ospf peer brief, with or without the process number, is the statistic table', async () => {
    const shown = await type(lab.ar1, 'display ospf peer brief');
    expect(shown.split('\n').slice(2)).toEqual([
      '\t\t  Peer Statistic Information', ` ${'-'.repeat(76)}`,
      ' Area Id          Interface                        Neighbor id      State',
      ' 0.0.0.1          GigabitEthernet0/0/0             2.2.2.2          Full', ` ${'-'.repeat(76)}`,
    ]);
    expect(await type(lab.ar1, 'display ospf 1 peer brief')).toBe(shown);
  });

  it('display ospf interface is a table and one interface is a block', async () => {
    expect(await type(lab.ar1, 'display ospf interface')).toContain([
      ' Area: 0.0.0.1          (MPLS TE not enabled)',
      ' IP Address      Type         State    Cost    Pri   DR              BDR',
      ' 1.1.1.1         P2P          P-2-P    0       1     0.0.0.0         0.0.0.0',
      ' 10.0.12.1       Broadcast    DR       1       1     10.0.12.1       10.0.12.2',
    ].join('\n'));
    expect(await type(lab.ar1, 'display ospf interface GigabitEthernet 0/0/0')).toContain([
      ' Interface: 10.0.12.1 (GigabitEthernet0/0/0)',
      ' Cost: 1       State: DR        Type: Broadcast    MTU: 1500',
      ' Priority: 1', ' Designated Router: 10.0.12.1', ' Backup Designated Router: 10.0.12.2',
      ' Timers: Hello 10 , Dead 40 , Poll  120 , Retransmit 5 , Transmit Delay 1',
    ].join('\n'));
  });

  it('an ASBR of the backbone is described by a type 4 summary in the other area', async () => {
    const lsdb = await type(lab.ar1, 'display ospf lsdb');
    expect(lsdb).toContain(' Type      LinkState ID    AdvRouter          Age  Len   Sequence   Metric');
    expect(lsdb).toMatch(/^ Sum-Asbr {2}4\.4\.4\.4 {9}2\.2\.2\.2 +\d+ {2}28 {4}8000000\d {7}2$/m);
    expect(lsdb).toMatch(/^ External {2}192\.0\.2\.0 {7}4\.4\.4\.4 +\d+ {2}36 {4}8000000\d {5}20$/m);
    expect(await type(lab.ar1, 'display ospf lsdb asbr')).toContain('  Ls id     : 4.4.4.4\n  Adv rtr   : 2.2.2.2');
  });

  it('display ospf abr-asbr and routing reach the ASBR through the border router', async () => {
    const borders = await type(lab.ar1, 'display ospf abr-asbr');
    expect(borders).toContain(' Intra-area  2.2.2.2           0.0.0.1    1     10.0.12.2       ABR');
    expect(borders).toContain(' Inter-area  4.4.4.4           0.0.0.1    3     10.0.12.2       ASBR');
    const routing = await type(lab.ar1, 'display ospf routing');
    expect(routing).toContain(' 10.0.34.0/24       3     Inter-area 10.0.12.2       2.2.2.2         0.0.0.1');
    expect(routing).toContain(' 192.0.2.0/24       20        Type2      0           10.0.12.2       4.4.4.4');
    expect(routing).toContain(' Total Nets: 5\n Intra Area: 2  Inter Area: 2  ASE: 1  NSSA: 0');
  });

  it('an external route costs 150 and an internal one 10, below a static route of 60', async () => {
    const table = await type(lab.ar1, 'display ip routing-table');
    expect(table).toMatch(/^ +192\.0\.2\.0\/24 +O_ASE +150 /m);
    expect(table).toMatch(/^ +10\.0\.34\.0\/24 +OSPF +10 /m);
    await type(lab.ar1, 'system-view', 'ip route-static 10.0.34.0 24 NULL0', 'return');
    const replies = lab.ar1.executeCommand('ping -c 1 10.0.34.4');
    await lab.pass(3);
    expect(await replies).toContain('1 packet(s) received, 0% packet loss');
  });

  it('import-route applies its cost, type, tag and route policy, and the configuration keeps them', async () => {
    await type(lab.ar2, 'system-view', 'acl 2000', 'rule 5 permit source 10.11.1.0 0.0.0.255', 'quit',
      'route-policy lxf permit node 10', 'if-match acl 2000', 'quit',
      'ip route-static 10.11.1.0 24 NULL0', 'ip route-static 10.12.1.0 24 NULL0',
      'ospf 1', 'import-route static cost 30 type 1 tag 9 route-policy lxf', 'return');
    await lab.pass(5);
    const routing = await type(lab.ar1, 'display ospf routing');
    expect(routing).toContain(' 10.11.1.0/24       31        Type1      9           10.0.12.2       2.2.2.2');
    expect(routing).not.toContain('10.12.1.0/24');
    expect(await type(lab.ar2, 'display current-configuration')).toContain(' import-route static cost 30 type 1 tag 9 route-policy lxf\n');
    expect(await type(lab.ar2, 'system-view', 'ospf 1', 'import-route static cost zorglub')).toContain('Wrong parameter');
  });

  it('the configuration of the process survives in display current-configuration', async () => {
    await type(lab.ar2, 'system-view', 'ospf 1', 'silent-interface GigabitEthernet 0/0/2', 'preference ase 140', 'default-route-advertise always cost 7',
      'area 1', 'stub no-summary', 'default-cost 5', 'return');
    const configuration = await type(lab.ar2, 'display current-configuration');
    for (const line of [' silent-interface GigabitEthernet0/0/2', ' preference ase 140', ' default-route-advertise always cost 7', '  stub no-summary', '  default-cost 5']) {
      expect(configuration.split('\n')).toContain(line);
    }
  });

  it('peer last-nbr-down tells which neighbor was lost and why', async () => {
    lab.first.disconnect();
    await lab.pass(45);
    const shown = await type(lab.ar1, 'display ospf peer last-nbr-down');
    expect(shown).toContain('        Neighbor Router Id  : 2.2.2.2\n        Interface           : GigabitEthernet0/0/0');
    expect(shown).toContain('        Immediate Reason    : Neighbor Down Due to Kill Neighbor');
  });

  it('ospf network-type p2p really removes the designated router', async () => {
    for (const router of [lab.ar1, lab.ar2]) await type(router, 'system-view', 'interface GE0/0/0', 'ospf network-type p2p', 'return');
    await lab.pass(60);
    expect(await type(lab.ar1, 'display ospf interface')).toContain(' 10.0.12.1       P2P          P-2-P    1       1     0.0.0.0         0.0.0.0');
    expect(await type(lab.ar1, 'display ospf peer brief')).toContain('2.2.2.2          Full');
    expect(await type(lab.ar1, 'display ospf lsdb')).not.toMatch(/^ Network /m);
    expect(await type(lab.ar1, 'display current-configuration')).toContain(' ospf network-type p2p\n');
  });

  it('words VRP does not have are refused', async () => {
    expect(await type(lab.ar1, 'display ospf peer verbose')).toContain('Error: Wrong parameter');
    expect(await type(lab.ar1, 'display ospf')).toContain('Error: Incomplete command');
  });

  it('IOS: border-routers gives cost, next hop, interface and role, and the tag is redistributed', async () => {
    await type(lab.ios, 'configure terminal', 'router ospf 1', 'redistribute static subnets tag 7', 'end');
    await lab.pass(5);
    const shown = await type(lab.ios, 'show ip ospf border-routers');
    expect(shown).toMatch(/^OSPF Process 1 internal Routing Table\nCodes: i - Intra-area route, I - Inter-area route\n/);
    expect(shown).toMatch(/^i 2\.2\.2\.2 \[2\] via 10\.0\.34\.3, GigabitEthernet0\/0, ABR, Area 0, SPF \d+$/m);
    expect(await type(lab.ios, 'show running-config')).toContain(' redistribute static tag 7 subnets\n');
    expect(await type(lab.ar1, 'display ospf lsdb ase')).toContain('  Tag       : 7');
  });
});
