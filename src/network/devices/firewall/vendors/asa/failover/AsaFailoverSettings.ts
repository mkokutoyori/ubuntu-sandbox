import type { MACAddress } from '../../../../../core/types';
import { asaClock } from '../AsaClock';

export type FailoverUnit = 'primary' | 'secondary';

export interface FailoverLink { readonly name: string; readonly port: string }

export interface FailoverAddress { readonly active: string; readonly mask: string; readonly standby?: string }

export interface FailoverLinkAddress { readonly active: string; readonly standby: string; readonly configured: string }

export interface PollTimers { readonly pollMs: number; readonly holdMs: number }

export interface InterfacePolicy { readonly count: number; readonly percent: boolean }

export interface VirtualMacs { readonly active: MACAddress; readonly standby: MACAddress }

export const DEFAULT_UNIT_TIMERS: PollTimers = Object.freeze({ pollMs: 1000, holdMs: 15000 });
export const DEFAULT_INTERFACE_TIMERS: PollTimers = Object.freeze({ pollMs: 5000, holdMs: 25000 });
export const DEFAULT_LINK_STATE_MS = 500;
export const REPLICATION_RATES: readonly [number, number] = Object.freeze([8341, 50000] as [number, number]);
const DEFAULT_INTERFACE_POLICY: InterfacePolicy = Object.freeze({ count: 1, percent: false });

const inSeconds = (milliseconds: number): string => (milliseconds < 1000 ? `msec ${milliseconds}` : String(milliseconds / 1000));

export class AsaFailoverSettings {
  enabled = false;
  unit: FailoverUnit = 'secondary';
  lan?: FailoverLink;
  link?: FailoverLink;
  readonly linkAddresses = new Map<string, FailoverLinkAddress>();
  unitTimers = DEFAULT_UNIT_TIMERS;
  interfaceTimers = DEFAULT_INTERFACE_TIMERS;
  linkStateMs = DEFAULT_LINK_STATE_MS;
  interfacePolicy = DEFAULT_INTERFACE_POLICY;
  replicatesHttp = false;
  replicationRate = REPLICATION_RATES[1];
  standbyLocked = false;
  healthTemplate?: string;
  key?: string;
  ipsecKey?: string;
  reconnectSeconds = 0;
  waitDisabled = false;
  readonly virtualMacs = new Map<string, VirtualMacs>();
  readonly monitoring = new Map<string, boolean>();

  reset(): void {
    Object.assign(this, {
      enabled: false, unit: 'secondary', lan: undefined, link: undefined, unitTimers: DEFAULT_UNIT_TIMERS, interfaceTimers: DEFAULT_INTERFACE_TIMERS,
      linkStateMs: DEFAULT_LINK_STATE_MS, interfacePolicy: DEFAULT_INTERFACE_POLICY, replicatesHttp: false, replicationRate: REPLICATION_RATES[1], standbyLocked: false, healthTemplate: undefined, key: undefined, ipsecKey: undefined,
      reconnectSeconds: 0, waitDisabled: false,
    });
    this.linkAddresses.clear();
    this.virtualMacs.clear();
  }

  secret(): string { return this.ipsecKey ?? this.key ?? ''; }

  reserves(port: string): boolean { return this.lan?.port === port || this.link?.port === port; }

  isPrimary(): boolean { return this.unit === 'primary'; }

  threshold(monitored: number): number {
    const { count, percent } = this.interfacePolicy;
    return percent ? Math.max(1, Math.ceil((monitored * count) / 100)) : count;
  }

  lines(): string[] {
    const { unitTimers, interfaceTimers, interfacePolicy } = this;
    const timers = ({ pollMs, holdMs }: PollTimers): string => `${inSeconds(pollMs)} holdtime ${inSeconds(holdMs)}`;
    return [
      ...(this.enabled ? ['failover'] : ['no failover']),
      ...(this.unit === 'primary' ? ['failover lan unit primary'] : this.lan === undefined ? [] : ['failover lan unit secondary']),
      ...(this.lan === undefined ? [] : [`failover lan interface ${this.lan.name} ${this.lan.port}`]),
      ...(unitTimers === DEFAULT_UNIT_TIMERS ? [] : [`failover polltime unit ${timers(unitTimers)}`]),
      ...(interfaceTimers === DEFAULT_INTERFACE_TIMERS ? [] : [`failover polltime interface ${timers(interfaceTimers)}`]),
      ...(this.linkStateMs === DEFAULT_LINK_STATE_MS ? [] : [`failover polltime link-state msec ${this.linkStateMs}`]),
      ...(interfacePolicy === DEFAULT_INTERFACE_POLICY ? [] : [`failover interface-policy ${interfacePolicy.count}${interfacePolicy.percent ? '%' : ''}`]),
      ...(this.healthTemplate === undefined ? [] : [`failover health-check bfd ${this.healthTemplate}`]),
      ...(this.key === undefined ? [] : [`failover key ${this.key}`]),
      ...(this.replicatesHttp ? ['failover replication http'] : []),
      ...(this.replicationRate === REPLICATION_RATES[1] ? [] : [`failover replication rate ${this.replicationRate}`]),
      ...[...this.virtualMacs].map(([port, macs]) => `failover mac address ${port} ${macs.active.toCiscoString()} ${macs.standby.toCiscoString()}`),
      ...(this.link === undefined ? [] : [`failover link ${this.link.name} ${this.link.port}`]),
      ...[...this.linkAddresses].map(([name, { configured, standby }]) => `failover interface ip ${name} ${configured} standby ${standby}`),
      ...(this.ipsecKey === undefined ? [] : [`failover ipsec pre-shared-key ${this.ipsecKey}`]),
      ...(this.reconnectSeconds === 0 ? [] : [`failover timeout ${this.reconnectSeconds < 0 ? '-1' : asaClock(this.reconnectSeconds)}`]),
      ...(this.waitDisabled ? ['failover wait-disable'] : []),
      ...(this.standbyLocked ? ['failover standby config-lock'] : []),
    ];
  }

  restoreDefaultPolicy(): void { this.interfacePolicy = DEFAULT_INTERFACE_POLICY; }

  monitoringLines(): string[] {
    return [...this.monitoring].map(([nameif, on]) => `${on ? '' : 'no '}monitor-interface ${nameif}`);
  }
}
