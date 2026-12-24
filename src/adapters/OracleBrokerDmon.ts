import type { OracleDatabase } from '@/database/oracle/OracleDatabase';
import type { HostCapableDevice } from '@/network';

export type BrokerCommandRunner = (device: HostCapableDevice, database: OracleDatabase, command: string) => string;

let runner: BrokerCommandRunner | null = null;

export function registerBrokerCommandRunner(next: BrokerCommandRunner): void {
  runner = next;
}

export function answerBrokerCommand(device: HostCapableDevice | null, database: OracleDatabase, command: string): string {
  return device === null || runner === null ? '' : runner(device, database, command);
}
