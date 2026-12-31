import type { AsaConnection } from './AsaConnections';

export class AsaLocalHosts {
  private readonly flows = new Map<string, Map<string, number>>();
  private readonly peaks = new Map<string, number>();

  opened(connection: AsaConnection): void {
    for (const { nameif, address } of [connection.initiator, connection.responder]) {
      const hosts = this.flows.get(nameif) ?? new Map<string, number>();
      this.flows.set(nameif, hosts);
      hosts.set(address, (hosts.get(address) ?? 0) + 1);
      this.peaks.set(nameif, Math.max(this.peaks.get(nameif) ?? 0, hosts.size));
    }
  }

  closed(connection: AsaConnection): void {
    for (const { nameif, address } of [connection.initiator, connection.responder]) {
      const hosts = this.flows.get(nameif);
      const left = (hosts?.get(address) ?? 1) - 1;
      if (left > 0) hosts?.set(address, left);
      else hosts?.delete(address);
    }
  }

  most(nameif: string, active: number): number { return Math.max(this.peaks.get(nameif) ?? 0, active); }

  clear(): void { this.flows.clear(); this.peaks.clear(); }
}
