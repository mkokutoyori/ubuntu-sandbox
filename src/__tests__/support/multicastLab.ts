import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import type { IPv4Packet } from '@/network/core/types';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import type { Equipment } from '@/network/equipment/Equipment';
import { resetLab } from './asaTunnelLab';
import { framesSentOn } from './wireWatch';

export interface Cli { executeCommand(line: string): Promise<string> }

export const [E0, E1, E2] = ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2'];

let clock: VirtualTimeScheduler;

export function startMulticastLab(): void {
  resetLab();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
}

export async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

export async function seconds(count: number): Promise<void> {
  for (let at = 0; at < count; at++) {
    clock.advance(1000);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
}

export function packetsSentOn(device: unknown, port: string): () => IPv4Packet[] {
  const frames = framesSentOn(device as Equipment, port);
  return () => frames.map(({ payload }) => payload as IPv4Packet).filter(({ type: kind }) => kind === 'ipv4');
}

export async function delivered(device: unknown, port: string, sender: LinuxPC, group: string, count = 2, ...options: string[]): Promise<number> {
  const sent = packetsSentOn(device, port);
  await Promise.all([type(sender, ['sudo ping', '-c', count, '-W 1 -t 8', ...options, group].join(' ')), seconds(count + 3)]);
  return sent().filter(({ destinationIP, protocol }) => destinationIP.toString() === group && protocol === 1).length;
}
