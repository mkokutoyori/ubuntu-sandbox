import { errDisabledMessage, errRecoverMessage } from '@/network/errdisable/errdisableMessages';
import type { IEventBus } from '@/events/EventBus';
import type { IScheduler, TimerHandle } from '@/events/Scheduler';
import type { ManagedAgent } from '../devices/AgentRegistry';
import { Logger } from '../core/Logger';
import { simulationNowMs } from '../core/SystemClock';

export type ErrdisableMode = 'port' | 'vlan' | 'port/vlan';

interface ReasonRow { readonly reason: string; readonly shown: string; readonly mode: ErrdisableMode }

const ROWS: readonly ReasonRow[] = [
  { reason: 'arp-inspection', shown: 'arp-inspection', mode: 'port' },
  { reason: 'bpduguard', shown: 'bpduguard', mode: 'vlan' },
  { reason: 'channel-misconfig', shown: 'channel-misconfig', mode: 'port' },
  { reason: 'community-limit', shown: 'community-limit', mode: 'port' },
  { reason: 'dhcp-rate-limit', shown: 'dhcp-rate-limit', mode: 'port' },
  { reason: 'dtp-flap', shown: 'dtp-flap', mode: 'port' },
  { reason: 'gbic-invalid', shown: 'gbic-invalid', mode: 'port' },
  { reason: 'inline-power', shown: 'inline-power', mode: 'port' },
  { reason: 'invalid-policy', shown: 'invalid-policy', mode: 'port' },
  { reason: 'l2ptguard', shown: 'l2ptguard', mode: 'port' },
  { reason: 'link-flap', shown: 'link-flap', mode: 'port' },
  { reason: 'loopback', shown: 'loopback', mode: 'port' },
  { reason: 'lsgroup', shown: 'lsgroup', mode: 'port' },
  { reason: 'pagp-flap', shown: 'pagp-flap', mode: 'port' },
  { reason: 'psecure-violation', shown: 'psecure-violation', mode: 'port/vlan' },
  { reason: 'security-violation', shown: 'security-violatio', mode: 'port' },
  { reason: 'sfp-config-mismatch', shown: 'sfp-config-mismat', mode: 'port' },
  { reason: 'storm-control', shown: 'storm-control', mode: 'port' },
  { reason: 'udld', shown: 'udld', mode: 'port' },
  { reason: 'vmps', shown: 'vmps', mode: 'port' },
];

export const ERRDISABLE_DETECT_KEYWORDS: readonly string[] = [
  ...ROWS.map((row) => row.reason), 'pppoe-ia-rate-limit', 'psp',
];

export const LINK_FLAP_MAX_FLAPS = 5;
export const LINK_FLAP_WINDOW_MS = 10_000;
export const DEFAULT_RECOVERY_INTERVAL_SEC = 300;

export interface ErrdisableHost {
  readonly id: string;
  readonly name: string;
  getPort(name: string): { setUp(up: boolean): void } | undefined;
  isPortErrDisabled(name: string): boolean;
}

export class ErrdisableAgent implements ManagedAgent {
  private readonly disabledDetection = new Set<string>();
  private readonly acceptedOnly = new Set<string>();
  private readonly flapTimes = new Map<string, number[]>();
  private readonly linkFlapDisabled = new Map<string, number>();
  private linkFlapRecovery = false;
  private recoveryIntervalSec = DEFAULT_RECOVERY_INTERVAL_SEC;
  private unsubscribers: Array<() => void> = [];
  private timer: TimerHandle | null = null;

  constructor(
    private readonly host: ErrdisableHost,
    private readonly bus: () => IEventBus,
    private readonly scheduler: () => IScheduler,
  ) {}

  start(): void {
    const bus = this.bus();
    this.unsubscribers.push(bus.subscribeWhere('port.link.down',
      (payload) => payload.deviceId === this.host.id,
      (event) => this.onLinkDown(event.payload.portName, event.payload.adminDown === true)));
    this.ensureTimer();
  }

  stop(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    if (this.timer !== null) { this.scheduler().clear(this.timer); this.timer = null; }
  }

  detectionEnabled(reason: string): boolean { return !this.disabledDetection.has(reason); }

  setDetection(reason: string, enabled: boolean): boolean {
    const targets = reason === 'all' ? ROWS.map((row) => row.reason) : [reason];
    if (reason !== 'all' && !ERRDISABLE_DETECT_KEYWORDS.includes(reason)) return false;
    for (const target of targets) {
      if (enabled) this.disabledDetection.delete(target); else this.disabledDetection.add(target);
    }
    if (reason !== 'all' && !ROWS.some((row) => row.reason === reason)) {
      if (enabled) this.acceptedOnly.delete(reason); else this.acceptedOnly.add(reason);
    }
    return true;
  }

  detectionLines(): string[] {
    const lines = ['ErrDisable Reason    Detection               Mode', '-----------------    ---------               ----'];
    for (const row of ROWS) {
      lines.push(`${row.shown.padEnd(21)}${(this.detectionEnabled(row.reason) ? 'Enabled' : 'Disabled').padEnd(24)}${row.mode}`);
    }
    return lines;
  }

  configurationLines(): string[] {
    return [...this.disabledDetection, ...this.acceptedOnly]
      .filter((reason, index, all) => all.indexOf(reason) === index)
      .sort()
      .map((reason) => `no errdisable detect cause ${reason === 'bpduguard' ? 'bpduguard shutdown vlan' : reason === 'security-violation' ? 'security-violation shutdown vlan' : reason}`);
  }

  setLinkFlapRecovery(enabled: boolean): void {
    this.linkFlapRecovery = enabled;
    this.ensureTimer();
  }

  linkFlapRecoveryEnabled(): boolean { return this.linkFlapRecovery; }

  setRecoveryInterval(seconds: number): void { this.recoveryIntervalSec = seconds; }

  recoveryInterval(): number { return this.recoveryIntervalSec; }

  isErrDisabled(portName: string): boolean { return this.linkFlapDisabled.has(portName); }

  clear(portName: string): boolean {
    if (!this.linkFlapDisabled.delete(portName)) return false;
    this.flapTimes.delete(portName);
    this.host.getPort(portName)?.setUp(true);
    Logger.warn(this.host.id, 'pm:err-recover',
      errRecoverMessage('link-flap', portName));
    return true;
  }

  private onLinkDown(portName: string, adminDown: boolean): void {
    if (adminDown) { this.linkFlapDisabled.delete(portName); this.flapTimes.delete(portName); return; }
    if (this.host.isPortErrDisabled(portName) || !this.detectionEnabled('link-flap')) return;
    const now = simulationNowMs();
    const recent = (this.flapTimes.get(portName) ?? []).filter((at) => now - at < LINK_FLAP_WINDOW_MS);
    recent.push(now);
    this.flapTimes.set(portName, recent);
    if (recent.length < LINK_FLAP_MAX_FLAPS) return;
    this.linkFlapDisabled.set(portName, now);
    Logger.warn(this.host.id, 'pm:link-flap',
      errDisabledMessage('link-flap', portName));
    this.host.getPort(portName)?.setUp(false);
    this.ensureTimer();
  }

  private ensureTimer(): void {
    if (this.timer !== null || !this.linkFlapRecovery || this.unsubscribers.length === 0) return;
    this.timer = this.scheduler().setInterval(() => this.recoverDue(), 1000);
  }

  private recoverDue(): void {
    const now = simulationNowMs();
    for (const [portName, since] of [...this.linkFlapDisabled]) {
      if (this.linkFlapRecovery && (now - since) / 1000 >= this.recoveryIntervalSec) this.clear(portName);
    }
  }
}
