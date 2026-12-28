import type { LinuxMachine } from '@/network/devices/LinuxMachine';

export function stopTimeDaemon<T extends LinuxMachine>(machine: T): T {
  const { executor } = machine as unknown as { executor: { execute(command: string): string } };
  executor.execute('sudo systemctl stop chrony');
  executor.execute('sudo iptables -Z');
  return machine;
}
