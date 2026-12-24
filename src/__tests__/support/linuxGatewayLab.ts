import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { Cable } from '@/network/hardware/Cable';
import { IP_PROTO_ESP, type IPv4Packet } from '@/network/core/types';

export interface LinuxGatewayLab {
  readonly west: LinuxServer;
  readonly westGateway: LinuxServer;
  readonly eastGateway: LinuxServer;
  readonly east: LinuxServer;
  readonly wan: IPv4Packet[];
}

export async function type(device: LinuxServer, commands: readonly string[]): Promise<string[]> {
  const outputs: string[] = [];
  for (const command of commands) outputs.push(await device.executeCommand(command));
  return outputs;
}

export async function linuxGatewayLab(): Promise<LinuxGatewayLab> {
  const west = new LinuxServer('linux-server', 'WEST', 0, 0);
  const westGateway = new LinuxServer('linux-server', 'GW-WEST', 100, 0);
  const eastGateway = new LinuxServer('linux-server', 'GW-EAST', 200, 0);
  const east = new LinuxServer('linux-server', 'EAST', 300, 0);
  new Cable('west').connect(west.getPort('eth0')!, westGateway.getPort('eth1')!);
  new Cable('wan').connect(westGateway.getPort('eth0')!, eastGateway.getPort('eth0')!);
  new Cable('east').connect(eastGateway.getPort('eth1')!, east.getPort('eth0')!);
  await type(west, ['sudo ip addr add 10.1.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.1.0.1']);
  await type(east, ['sudo ip addr add 10.2.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.2.0.1']);
  await type(westGateway, [
    'sudo ip addr add 198.51.100.1/24 dev eth0', 'sudo ip addr add 10.1.0.1/24 dev eth1', 'sudo ip link set eth0 up', 'sudo ip link set eth1 up',
    'sudo sysctl -w net.ipv4.ip_forward=1', 'sudo ip route add 10.2.0.0/24 via 198.51.100.2',
  ]);
  await type(eastGateway, [
    'sudo ip addr add 198.51.100.2/24 dev eth0', 'sudo ip addr add 10.2.0.1/24 dev eth1', 'sudo ip link set eth0 up', 'sudo ip link set eth1 up',
    'sudo sysctl -w net.ipv4.ip_forward=1', 'sudo ip route add 10.1.0.0/24 via 198.51.100.1',
  ]);
  const wan: IPv4Packet[] = [];
  westGateway.getPort('eth0')!.attachTap(({ frame }) => {
    const packet = frame.payload as IPv4Packet;
    if (packet?.type === 'ipv4') wan.push(packet);
  });
  return { west, westGateway, eastGateway, east, wan };
}

export const isEsp = (packet: IPv4Packet): boolean => packet.protocol === IP_PROTO_ESP;

export function simulatedClock(): VirtualTimeScheduler {
  const scheduler = new VirtualTimeScheduler();
  scheduler.setEpochOrigin(Date.UTC(2026, 11, 28, 7, 30));
  __setDefaultScheduler(scheduler);
  return scheduler;
}

export async function typeOnClock(clock: VirtualTimeScheduler, device: LinuxServer, command: string): Promise<string> {
  let answer: string | undefined;
  void device.executeCommand(command).then((output) => { answer = output; });
  for (let step = 0; step < 600 && answer === undefined; step++) {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    if (answer === undefined) clock.advance(100);
  }
  if (answer === undefined) throw new Error(`no answer to ${command}`);
  return answer;
}

export async function strongswan(gateway: LinuxServer, conf: readonly string[], secrets: readonly string[]): Promise<void> {
  const file = (lines: readonly string[]): string => lines.map((line) => `'${line}'`).join(' ');
  await type(gateway, [
    'sudo apt install -y strongswan',
    `printf '%s\\n' ${file(conf)} | sudo tee /etc/ipsec.conf`,
    `printf '%s\\n' ${file(secrets)} | sudo tee /etc/ipsec.secrets`,
    'sudo ipsec restart',
  ]);
}

export async function charonLog(gateway: LinuxServer): Promise<string[]> {
  return (await gateway.executeCommand("sudo grep 'charon:' /var/log/syslog")).split('\n').map((line) => line.replace(/^.*? charon: \d\d/, ''));
}
