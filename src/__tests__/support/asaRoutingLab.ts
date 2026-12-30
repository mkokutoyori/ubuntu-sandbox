import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import type { Cable } from '@/network/hardware/Cable';
import type { Equipment } from '@/network/equipment/Equipment';
import { buildConnection } from '@/store/networkStore';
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
