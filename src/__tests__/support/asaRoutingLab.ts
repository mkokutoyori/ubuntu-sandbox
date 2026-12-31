import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import type { Cable } from '@/network/hardware/Cable';
import type { Equipment } from '@/network/equipment/Equipment';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from './productionDefaults';

export interface Cli { executeCommand(line: string): Promise<string> }

export async function play(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

export class AsaRoutingLab {
  readonly clock = new VirtualTimeScheduler();

  constructor() {
    restoreProductionDefaults();
    __setDefaultScheduler(this.clock);
  }

  async pass(seconds: number): Promise<void> {
    for (let second = 0; second < seconds; second++) {
      this.clock.advance(1000);
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  async run(device: Cli, line: string): Promise<string> {
    let answer: string | undefined;
    const running = device.executeCommand(line).then((output) => { answer = output; });
    for (let second = 0; answer === undefined && second < 120; second++) await this.pass(1);
    await running;
    return answer ?? '';
  }

  async asa(name: string, interfaces: Readonly<Record<number, readonly [nameif: string, address: string, ...extra: string[]]>>, ...lines: string[]): Promise<AsaFirewall> {
    const fw = new AsaFirewall('firewall-cisco', name, 0, 0);
    await play(fw, 'enable', 'configure terminal', ...Object.entries(interfaces).flatMap(([port, [nameif, address, ...extra]]) => [
      `interface GigabitEthernet0/${port}`, `nameif ${nameif}`, `ip address ${address} 255.255.255.0`, ...extra, 'no shutdown', 'exit',
    ]), ...lines);
    return fw;
  }

  async router(name: string, interfaces: Readonly<Record<string, string>>, ...lines: string[]): Promise<CiscoRouter> {
    const router = new CiscoRouter(name);
    await play(router, 'enable', 'configure terminal', ...Object.entries(interfaces).flatMap(([port, address]) => [
      `interface ${port}`, `ip address ${address} 255.255.255.0`, ...(port.startsWith('Loopback') ? [] : ['no shutdown']), 'exit',
    ]), ...lines, 'end');
    return router;
  }

  async host(name: string, address: string, gateway: string): Promise<LinuxPC> {
    const pc = new LinuxPC('linux-pc', name, 0, 0);
    await play(pc, `sudo ip addr add ${address}/24 dev eth0`, 'sudo ip link set eth0 up', `sudo ip route add default via ${gateway}`);
    return pc;
  }

  cable(left: Equipment, leftPort: string, right: Equipment, rightPort: string): Cable {
    const connection = buildConnection(left, leftPort, right, rightPort, 'ethernet');
    if (connection === null) throw new Error(`no cable between ${leftPort} and ${rightPort}`);
    return connection.cable;
  }
}

const SETTLING_SECONDS = 60;

export const PERMIT_ICMP: readonly string[] = ['access-list OUT extended permit icmp any any', 'access-group OUT in interface outside'];

export async function asaBesideRouter(asaLines: readonly string[], routerLines: readonly string[], outside: readonly string[] = [], settling = SETTLING_SECONDS) {
  const lab = new AsaRoutingLab();
  const fw = await lab.asa('ASA1', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1', ...outside] }, ...asaLines);
  const router = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.0.2', 'GigabitEthernet0/1': '172.16.0.1' }, ...routerLines);
  const pc = await lab.host('PC1', '192.168.1.10', '192.168.1.1');
  const server = await lab.host('PC2', '172.16.0.10', '172.16.0.1');
  lab.cable(pc, 'eth0', fw, 'GigabitEthernet0/0');
  const wan = lab.cable(fw, 'GigabitEthernet0/1', router, 'GigabitEthernet0/0');
  lab.cable(server, 'eth0', router, 'GigabitEthernet0/1');
  await lab.pass(settling);
  return { lab, fw, router, pc, server, wan };
}

export interface AsaSide {
  readonly routing: readonly string[];
  readonly outside?: readonly string[];
}

export async function asaBesideAsa(first: AsaSide, second: AsaSide, settling = SETTLING_SECONDS) {
  const lab = new AsaRoutingLab();
  const left = await lab.asa('ASA1', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1', ...first.outside ?? []] }, ...first.routing);
  const right = await lab.asa('ASA2', { 0: ['inside', '192.168.2.1'], 1: ['outside', '10.0.0.2', ...second.outside ?? []] }, ...second.routing);
  const [pc1, pc2] = [await lab.host('PC1', '192.168.1.10', '192.168.1.1'), await lab.host('PC2', '192.168.2.10', '192.168.2.1')];
  lab.cable(pc1, 'eth0', left, 'GigabitEthernet0/0');
  lab.cable(pc2, 'eth0', right, 'GigabitEthernet0/0');
  lab.cable(left, 'GigabitEthernet0/1', right, 'GigabitEthernet0/1');
  await lab.pass(settling);
  return { lab, left, right, pc1, pc2 };
}

const BGP_SETTLED = 130;

export const ipv6BgpRoutes = (fw: AsaFirewall): Promise<string> => play(fw, 'end', 'show ipv6 route bgp');

export const ipv6BgpProcess = (asn: number, id: string, ...lines: string[]): string[] => [`router bgp ${asn}`, `bgp router-id ${id}`, 'address-family ipv6 unicast', ...lines, 'exit-address-family', 'exit'];

export async function ipv6BgpPair(left: readonly string[], right: readonly string[], asns: readonly [number, number] = [65001, 65002], join?: (lab: AsaRoutingLab, one: AsaFirewall, two: AsaFirewall) => void) {
  const lab = new AsaRoutingLab();
  const box = (name: string, inside: number, host: number, ...lines: string[]) => lab.asa(name, {
    0: ['inside', `192.168.${inside}.1`, `ipv6 address 2001:db8:${inside}::1/64`], 1: ['outside', `10.0.0.${host}`, `ipv6 address 2001:db8:f::${host}/64`],
  }, ...lines);
  const statics = ['ipv6 route inside 2001:db8:20::/48 2001:db8:1::10', 'ipv6 route inside 2001:db8:21::/48 2001:db8:1::10'];
  const one = await box('ONE', 1, 1, ...statics, ...left);
  const two = await box('TWO', 2, 2, ...right);
  if (join === undefined) lab.cable(one, 'GigabitEthernet0/1', two, 'GigabitEthernet0/1');
  else join(lab, one, two);
  lab.cable(await lab.host('PC1', '192.168.1.10', '192.168.1.1'), 'eth0', one, 'GigabitEthernet0/0');
  lab.cable(await lab.host('PC2', '192.168.2.10', '192.168.2.1'), 'eth0', two, 'GigabitEthernet0/0');
  await lab.pass(BGP_SETTLED);
  const change = async (fw: AsaFirewall, ...lines: string[]): Promise<void> => {
    await play(fw, 'end', 'configure terminal', `router bgp ${fw === one ? asns[0] : asns[1]}`, 'address-family ipv6', ...lines, 'end');
    await lab.pass(BGP_SETTLED);
  };
  return { lab, one, two, change };
}

export async function learntRoutes(fw: AsaFirewall, protocol: string): Promise<string> {
  const table = (await play(fw, `show route ${protocol}`)).replaceAll(/ \n +/g, ' ').split('\n');
  return table.slice(table.findIndex((line) => line.startsWith('Gateway of last resort')) + 1).filter((line) => line !== '').join('\n');
}

export async function powerCycled(lab: AsaRoutingLab, fw: AsaFirewall): Promise<void> {
  await play(fw, 'end', 'write memory');
  fw.powerOff();
  await lab.pass(60);
  fw.powerOn();
  await lab.pass(60);
  await play(fw, 'enable');
}

export async function reopenedFrom(fw: AsaFirewall): Promise<AsaFirewall> {
  const saved = exportTopology('lab', new Map<string, Equipment>([[fw.getId(), fw]]), []);
  const reopened = await importTopology(JSON.parse(JSON.stringify(saved)));
  const copy = [...reopened.deviceInstances.values()][0] as AsaFirewall;
  await play(copy, 'enable');
  return copy;
}
