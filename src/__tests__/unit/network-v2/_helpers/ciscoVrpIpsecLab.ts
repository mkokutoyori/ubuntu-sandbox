import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';

export interface CiscoVrpLab {
  cisco: CiscoRouter;
  vrp: HuaweiRouter;
  ciscoHost: LinuxPC;
  vrpHost: LinuxPC;
}

export interface CiscoVrpOptions {
  readonly ikeVersion?: 1 | 2;
  readonly vrpPeerLines?: readonly string[];
  readonly vrpPolicyLines?: readonly string[];
  readonly vrpKey?: string;
}

const IKEV1_CISCO = [
  'crypto isakmp policy 10', 'encryption aes 256', 'hash sha256', 'authentication pre-share', 'group 14', 'lifetime 28800', 'exit',
  'crypto isakmp key Farine2026! address 203.0.113.2',
];
const IKEV2_CISCO = [
  'crypto ikev2 proposal PROP', 'encryption aes-cbc-256', 'integrity sha256', 'group 14', 'exit',
  'crypto ikev2 policy POL', 'proposal PROP', 'exit',
  'crypto ikev2 keyring KR', 'peer VRP', 'address 203.0.113.2', 'pre-shared-key Farine2026!', 'exit', 'exit',
  'crypto ikev2 profile PROF', 'match identity remote address 203.0.113.2', 'authentication local pre-share',
  'authentication remote pre-share', 'keyring local KR', 'exit',
];

async function run(device: { executeCommand(line: string): Promise<string> }, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

export async function ciscoVrpIpsecLab(options: CiscoVrpOptions = {}): Promise<CiscoVrpLab> {
  const cisco = new CiscoRouter('R-CISCO');
  const vrp = new HuaweiRouter('R-VRP');
  const ciscoHost = new LinuxPC('linux-pc', 'PC-CISCO');
  const vrpHost = new LinuxPC('linux-pc', 'PC-VRP');
  const vrpPorts = vrp.getPortNames();
  new Cable('wan').connect(cisco.getPort('GigabitEthernet0/1')!, vrp.getPort(vrpPorts[0])!);
  new Cable('lan1').connect(ciscoHost.getPort('eth0')!, cisco.getPort('GigabitEthernet0/0')!);
  new Cable('lan2').connect(vrpHost.getPort('eth0')!, vrp.getPort(vrpPorts[1])!);
  const ikev2 = options.ikeVersion === 2;
  await run(cisco, [
    'enable', 'configure terminal',
    'interface GigabitEthernet0/1', 'ip address 203.0.113.1 255.255.255.252', 'no shutdown', 'exit',
    'interface GigabitEthernet0/0', 'ip address 10.20.0.1 255.255.255.0', 'no shutdown', 'exit',
    'ip route 0.0.0.0 0.0.0.0 203.0.113.2',
    ...(ikev2 ? IKEV2_CISCO : IKEV1_CISCO),
    'crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac', 'mode tunnel', 'exit',
    'ip access-list extended VERS-VRP', 'permit ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255', 'exit',
    'crypto map CMAP 10 ipsec-isakmp', 'set peer 203.0.113.2', 'set transform-set TS', 'match address VERS-VRP',
    ...(ikev2 ? ['set ikev2-profile PROF'] : []), 'exit',
    'interface GigabitEthernet0/1', 'crypto map CMAP', 'end',
  ]);
  await run(vrp, [
    'system-view',
    'interface GigabitEthernet0/0/0', 'ip address 203.0.113.2 30', 'undo shutdown', 'quit',
    'interface GigabitEthernet0/0/1', 'ip address 10.30.0.1 24', 'undo shutdown', 'quit',
    'ip route-static 0.0.0.0 0 203.0.113.1',
    'acl number 3000', 'rule 5 permit ip source 10.30.0.0 0.0.0.255 destination 10.20.0.0 0.0.0.255', 'quit',
    'ike proposal 10', 'encryption-algorithm aes-256', 'authentication-algorithm sha2-256', 'dh group14', 'sa duration 28800', 'quit',
    'ike peer CISCO', ...(options.vrpPeerLines ?? [`undo version ${ikev2 ? 1 : 2}`]),
    `pre-shared-key cipher ${options.vrpKey ?? 'Farine2026!'}`, 'ike-proposal 10', 'remote-address 203.0.113.1', 'quit',
    'ipsec proposal P-AES', 'esp authentication-algorithm sha2-256', 'esp encryption-algorithm aes-256', 'quit',
    'ipsec policy POL 10 isakmp', 'security acl 3000', 'ike-peer CISCO', 'proposal P-AES', ...(options.vrpPolicyLines ?? []), 'quit',
    'interface GigabitEthernet0/0/0', 'ipsec policy POL', 'return',
  ]);
  await run(ciscoHost, ['sudo ip addr add 10.20.0.10/24 dev eth0', 'sudo ip route add default via 10.20.0.1']);
  await run(vrpHost, ['sudo ip addr add 10.30.0.10/24 dev eth0', 'sudo ip route add default via 10.30.0.1']);
  return { cisco, vrp, ciscoHost, vrpHost };
}
