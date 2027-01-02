import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { IPAddress, MACAddress, SubnetMask, type EthernetFrame } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { Cable } from '@/network/hardware/Cable';

export const ASA_REFUSED = "% Invalid input detected at '^' marker.";

export interface AsaBridgeLab {
  readonly clock: VirtualTimeScheduler;
  readonly asa: AsaFirewall;
  readonly inside: LinuxPC;
  readonly outside: LinuxPC;
  readonly dmz: LinuxPC;
  readonly type: (...lines: string[]) => string;
  readonly on: (host: LinuxPC, line: string) => Promise<string>;
}

export const BRIDGED = (group: number, address: string | undefined): string[] => [
  `interface bvi ${group}`, ...(address === undefined ? [] : [`ip address ${address} 255.255.255.0`]),
  'interface GigabitEthernet0/0', 'nameif inside', `bridge-group ${group}`, 'no shutdown',
  'interface GigabitEthernet0/1', 'nameif outside', `bridge-group ${group}`, 'no shutdown',
  'interface GigabitEthernet0/2', 'nameif dmz', 'security-level 50', `bridge-group ${group}`, 'no shutdown', 'exit',
];

export function asaBridgeLab(...lines: string[]): AsaBridgeLab {
  const clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  const asa = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
  const shell = new AsaShell(asa);
  const type = (...typed: string[]): string => typed.reduce((_, line) => {
    const answer = shell.execute(line);
    if (/^ERROR|% (Invalid|Incomplete|Ambiguous)/m.test(answer) && typed.length > 1) throw new Error(`${line} -> ${answer}`);
    return answer;
  }, '');
  type('enable', 'configure terminal', ...lines);
  const [inside, outside, dmz] = ['IN', 'OUT', 'DMZ'].map((name, at) => {
    const host = new LinuxPC('linux-pc', name, 0, 0);
    host.configureInterface('eth0', new IPAddress(`10.0.0.${10 * (at + 1)}`), new SubnetMask('255.255.255.0'));
    new Cable(name).connect(host.getPort('eth0')!, asa.getPort(`GigabitEthernet0/${at}`)!);
    return host;
  });
  return { clock, asa, inside, outside, dmz, type, on: async (host, line) => String(await clock.advanceUntilSettled(host.executeCommand(line))) };
}

export const macOf = (host: LinuxPC): MACAddress => host.getPort('eth0')!.getMAC();

export function emits(host: LinuxPC, frame: Partial<EthernetFrame> & Pick<EthernetFrame, 'etherType'>): void {
  host.getPort('eth0')!.sendFrame({ srcMAC: macOf(host), dstMAC: MACAddress.broadcast(), payload: { type: 'raw' }, ...frame } as EthernetFrame);
}
