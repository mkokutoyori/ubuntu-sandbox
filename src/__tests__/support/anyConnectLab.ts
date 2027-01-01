import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LinuxPC } from '@/network/devices/LinuxPC';
import type { Cable } from '@/network/hardware/Cable';
import type { EthernetFrame, IPv4Packet } from '@/network/core/types';
import { asaSite, joinOutside, LEFT, resetLab, type AsaSite } from './asaTunnelLab';

let clock: VirtualTimeScheduler;

export function startClock(): void {
  resetLab();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
}

export const POLICY = ['vpn-tunnel-protocol ssl-client', 'dns-server value 10.1.1.53', 'default-domain value corp.example'];
export const SPLIT = ['split-tunnel-policy tunnelspecified', 'split-tunnel-network-list value SPLIT'];

export const gatewayForm = (policy: readonly string[]): string[] => [
  'ip local pool VPN 10.9.9.10-10.9.9.20 mask 255.255.255.0', 'access-list SPLIT standard permit 10.1.1.0 255.255.255.0', 'username alice password Secret123', 'username bob password Secret456',
  'group-policy RA internal', 'group-policy RA attributes', ...policy, 'exit',
  'tunnel-group RA type remote-access', 'tunnel-group RA general-attributes', 'address-pool VPN', 'default-group-policy RA', 'exit', 'tunnel-group RA webvpn-attributes', 'group-alias Staff enable',
  'group-url https://203.0.113.1/staff enable', 'exit', 'webvpn', 'enable outside', 'anyconnect enable', 'tunnel-group-list enable', 'exit', 'logging enable', 'logging buffered debugging',
];

export async function waited<T>(run: Promise<T>, step = 200): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  for (let turn = 0; !done && turn < 400; turn++) {
    clock.advance(step);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

export async function passing(seconds: number): Promise<void> {
  for (let at = 0; at < seconds; at += 5) { clock.advance(5000); await new Promise((resolve) => { setImmediate(resolve); }); }
}

export async function laptop(name: string): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', name, 0, 0);
  for (const line of ['ip link set eth0 up', 'ip addr add 203.0.113.2/24 dev eth0', 'ip route add default via 203.0.113.1', 'apt-get install -y openconnect']) await waited(pc.executeCommand(`sudo ${line}`));
  return pc;
}

export interface Lab { readonly site: AsaSite; readonly pc: LinuxPC; readonly wan: Cable }

export async function lab(policy: readonly string[] = [...POLICY, ...SPLIT], ...extra: string[]): Promise<Lab> {
  const site = await asaSite('ASA1', LEFT);
  site.run(...gatewayForm(policy), ...extra);
  const pc = await laptop('ROAD');
  return { site, pc, wan: joinOutside(site.fw.getPort('GigabitEthernet0/1')!, pc.getPort('eth0')!) };
}

export const sh = (pc: LinuxPC, line: string): Promise<string> => waited(pc.executeCommand(line));

export const pinOf = async (pc: LinuxPC): Promise<string> => /--servercert (\S+)/.exec(await sh(pc, 'sudo openconnect --non-inter 203.0.113.1'))![1];

export async function connect({ pc }: Lab, options = '', password = 'Secret123', target = '203.0.113.1'): Promise<string> {
  const pin = await pinOf(pc);
  return sh(pc, `echo ${password} | sudo openconnect -b --servercert ${pin} -u alice --passwd-on-stdin ${options} ${target}`);
}

export const reaches = async (pc: LinuxPC, address: string): Promise<boolean> => (await sh(pc, `ping -c 1 -W 1 ${address}`)).includes(' 0% packet loss');

export const packetsIn = (frames: readonly EthernetFrame[]): IPv4Packet[] => frames.map((frame) => frame.payload as IPv4Packet).filter((packet) => packet?.type === 'ipv4');
