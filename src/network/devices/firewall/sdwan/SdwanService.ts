import type { IPv4Packet } from '../../../core/types';
import { SdwanHealthProbe, type ProbeDeps } from './SdwanHealthProbe';
import {
  SdwanTable,
  type SdwanConfiguration, type SdwanHealthTransition, type SdwanMember,
  type SdwanSteeringProbe,
} from './SdwanTable';

export interface SdwanHealthObserver {
  (changes: readonly SdwanHealthTransition[]): void;
}

const MIN_PROBING_PERIOD_MS = 1000;

export class SdwanService {
  private readonly table = new SdwanTable();
  private readonly probe: SdwanHealthProbe;
  private observer: SdwanHealthObserver | undefined;

  constructor(deps: ProbeDeps) {
    this.probe = new SdwanHealthProbe(deps);
  }

  apply(configuration: SdwanConfiguration): string | undefined {
    for (const member of configuration.members) {
      if (member.iface.length === 0) {
        return `member ${member.sequence} needs \`set interface\`.`;
      }
    }

    this.table.setStatus(configuration.enabled);
    this.table.setLoadBalanceMode(configuration.loadBalanceMode);

    const zones = new Map(configuration.zones.map(zone => [zone.name, zone]));
    for (const name of this.table.zoneNames()) {
      if (!zones.has(name)) this.table.removeZone(name);
    }
    for (const zone of zones.values()) this.table.setZone(zone);

    const sequences = new Set(configuration.members.map(member => member.sequence));
    for (const member of this.table.allMembers()) {
      if (!sequences.has(member.sequence)) this.table.removeMember(member.sequence);
    }
    for (const member of configuration.members) this.table.setMember(member);

    const checks = new Set(configuration.healthChecks.map(check => check.name));
    for (const check of this.table.allHealthChecks()) {
      if (!checks.has(check.name)) this.table.removeHealthCheck(check.name);
    }
    for (const check of configuration.healthChecks) this.table.setHealthCheck(check);

    this.table.replaceServices(configuration.services);
    return undefined;
  }

  probingPeriod(): number | undefined {
    const checks = this.table.allHealthChecks().filter(check => check.members.length > 0);
    if (!this.table.isEnabled() || checks.length === 0) return undefined;
    return Math.max(MIN_PROBING_PERIOD_MS, Math.min(...checks.map(check => check.intervalMs)));
  }

  onHealthChange(observer: SdwanHealthObserver): void {
    this.observer = observer;
  }

  async runHealthChecks(): Promise<void> {
    if (!this.table.isEnabled()) return;
    const changes = await this.probe.run(this.table);
    if (changes.length > 0) this.observer?.(changes);
  }

  observeReply(packet: IPv4Packet): boolean {
    return this.probe.observeReply(packet);
  }

  steer(
    probe: SdwanSteeringProbe,
    matchesAddress: (names: readonly string[], candidate: string) => boolean,
  ): { iface: string; gateway: string; ruleId: string } | undefined {
    return this.table.steer(probe, matchesAddress);
  }

  preferredMember(check: string, slaId?: number): SdwanMember | undefined {
    return this.table.preferredMember(check, slaId);
  }

  slaMet(check: string, sequence: number, slaId: number): boolean {
    return this.table.slaMet(check, sequence, slaId);
  }

  getTable(): SdwanTable { return this.table; }
}
