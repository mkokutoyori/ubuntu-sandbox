/**
 * ArpInspectionPipeline — wires `ArpInspectionEngine` and
 * `ArpRateLimiter` to a host switch.
 *
 * Responsibilities (in order):
 *   1. Bump the per-port `received` counter.
 *   2. Refuse the frame if the port is currently err-disabled by DAI.
 *   3. Apply the rate-limiter (untrusted ports only).
 *   4. Run the inspection engine against config + ACLs + bindings.
 *   5. Update per-port stats, log to the snooping log, and publish a
 *      typed `ArpDomainEvent` on the host's event bus.
 *   6. On `pass`, hand the frame back to the switch's normal pipeline;
 *      on `drop`, swallow it.
 *
 * The pipeline holds no policy of its own — every knob lives in the
 * `ArpInspectionConfig` carried by the switch, which keeps the running
 * / startup config the single source of truth.
 */
import { simulationNowMs } from '@/network/core/SystemClock';

import type { IEventBus } from '@/events/EventBus';
import type {
  ArpAccessList, ArpDropReason, ArpInspectionConfig, ArpInspectionContext, ArpInspectionVerdict,
  ArpStats,
} from './types';
import type { DHCPSnoopingBinding } from '../dhcp/types';
import { ArpInspectionEngine } from './ArpInspectionEngine';
import { ArpRateLimiter } from './ArpRateLimiter';
import { createDefaultArpStats } from './types';
import { Logger } from '../core/Logger';
import { ciscoShortInterfaceName } from '@/network/core/ciscoInterfaceNames';

export interface ArpInspectionHost {
  id: string;
  name: string;
  nowMs?(): number;
  _getArpInspectionConfig(): ArpInspectionConfig;
  _getArpAccessLists(): Map<string, ArpAccessList>;
  _getSnoopingBindings(): DHCPSnoopingBinding[];
  _addSnoopingLog(msg: string): void;
  _arpErrDisable(port: string): void;
  _isArpErrDisabled(port: string): boolean;
}

export interface DaiLogEntry {
  port: string;
  vlan: number;
  senderMac: string;
  senderIp: string;
  numPkts: number;
  reason: ArpDropReason;
  lastSeenMs: number;
}

const DAI_LOG_BUFFER_SIZE = 32;

function bump(targets: ArpStats[], field: keyof ArpStats): void {
  for (const s of targets) s[field]++;
}

export class ArpInspectionPipeline {
  private readonly engine = new ArpInspectionEngine();
  private readonly limiter = new ArpRateLimiter();
  private readonly stats: Map<string, ArpStats> = new Map();
  private readonly vlanStats: Map<number, ArpStats> = new Map();
  private readonly log: DaiLogEntry[] = [];

  constructor(
    private readonly host: ArpInspectionHost,
    private readonly getBus: () => IEventBus,
  ) {}

  private get bus(): IEventBus { return this.getBus(); }

  /**
   * Inspect an ARP frame. Returns `true` to let the caller forward it
   * through the normal L2 pipeline; `false` means the engine dropped
   * the frame and the caller must stop processing it.
   */
  process(ctx: ArpInspectionContext): boolean {
    const cfg = this.host._getArpInspectionConfig();
    const port = ctx.ingressPort;
    const counters = [
      this.stats.get(port) ?? this.installStats(port),
      this.vlanStats.get(ctx.vlan) ?? this.installVlanStats(ctx.vlan),
    ];
    bump(counters, 'received');

    if (this.host._isArpErrDisabled(port)) {
      bump(counters, 'dropped');
      bump(counters, 'droppedDisabled');
      this.publish({ kind: 'drop', reason: 'port-err-disabled', detail: 'port is err-disabled by arp-inspection' }, ctx);
      return false;
    }

    if (cfg.vlans.has(ctx.vlan) && !cfg.trustedPorts.has(port)) {
      const limit = cfg.rateLimits.get(port);
      if (limit && limit > 0) {
        const r = this.limiter.consume(port, limit, cfg.rateBurstSec);
        if (r.ok === false) {
          bump(counters, 'dropped');
          bump(counters, 'droppedRateLimit');
          this.host._arpErrDisable(port);
          this.bus.publish({
            topic: 'arp.rate-limit-exceeded',
            payload: {
              switchId: this.host.id, switchName: this.host.name,
              ingressPort: port, rateLimitPps: r.limit, observedPps: r.observedPps,
            },
          });
          this.appendLog(
            `%SW_DAI-4-PACKET_RATE_EXCEEDED: ${port} exceeded ${r.limit} pps; err-disabled`,
            cfg.loggingEnabled,
          );
          this.recordLogEntry(ctx, 'rate-limit');
          this.publish({ kind: 'drop', reason: 'rate-limit', detail: `>${r.limit} pps` }, ctx);
          return false;
        }
      }
    }

    const verdict = this.engine.inspect(
      ctx, cfg, this.host._getArpAccessLists(), this.host._getSnoopingBindings(),
    );

    if (verdict.kind === 'pass') {
      bump(counters, 'forwarded');
    } else {
      bump(counters, 'dropped');
      this.bumpDropCounter(counters, verdict);
      this.appendLog(this.formatDropLog(ctx, verdict), cfg.loggingEnabled);
      this.recordLogEntry(ctx, verdict.reason);
      this.bus.publish({
        topic: 'arp.violation',
        payload: {
          switchId: this.host.id, switchName: this.host.name,
          ingressPort: port, vlan: ctx.vlan,
          senderIp: ctx.senderIp.toString(), senderMac: ctx.senderMac.toString().toLowerCase(),
          reason: verdict.reason, detail: verdict.detail,
        },
      });
    }
    this.publish(verdict, ctx);
    return verdict.kind === 'pass';
  }

  getStats(): Map<string, ArpStats> {
    return new Map(this.stats);
  }

  getVlanStats(): Map<number, ArpStats> {
    return new Map(this.vlanStats);
  }

  getLog(): DaiLogEntry[] {
    return [...this.log];
  }

  getPortStats(port: string): ArpStats {
    return this.stats.get(port) ?? this.installStats(port);
  }

  resetStats(): void {
    this.stats.clear();
    this.vlanStats.clear();
    this.limiter.clear();
  }

  /**
   * Discard rate-limit accounting for a port. Counters are kept across
   * link flaps to match Cisco DAI behaviour — they only reset on an
   * explicit `clear ip arp inspection statistics`.
   */
  resetPort(port: string): void {
    this.limiter.reset(port);
  }

  // ── helpers ────────────────────────────────────────────────────────

  private installStats(port: string): ArpStats {
    const s = createDefaultArpStats();
    this.stats.set(port, s);
    return s;
  }

  private installVlanStats(vlan: number): ArpStats {
    const s = createDefaultArpStats();
    this.vlanStats.set(vlan, s);
    return s;
  }

  private bumpDropCounter(targets: ArpStats[], v: ArpInspectionVerdict): void {
    if (v.kind !== 'drop') return;
    switch (v.reason) {
      case 'binding-mismatch':  bump(targets, 'droppedBindingMismatch'); break;
      case 'acl-deny':          bump(targets, 'droppedAclDeny'); break;
      case 'src-mac-mismatch':  bump(targets, 'droppedSrcMacMismatch'); break;
      case 'dst-mac-mismatch':  bump(targets, 'droppedDstMacMismatch'); break;
      case 'invalid-ip':        bump(targets, 'droppedInvalidIp'); break;
      case 'rate-limit':        bump(targets, 'droppedRateLimit'); break;
      case 'port-err-disabled': bump(targets, 'droppedDisabled'); break;
    }
  }

  private publish(v: ArpInspectionVerdict, ctx: ArpInspectionContext): void {
    this.bus.publish({
      topic: 'arp.inspected',
      payload: {
        switchId: this.host.id, switchName: this.host.name,
        ingressPort: ctx.ingressPort, vlan: ctx.vlan,
        senderIp: ctx.senderIp.toString(),
        senderMac: ctx.senderMac.toString().toLowerCase(),
        targetIp: ctx.targetIp.toString(),
        operation: ctx.operation,
        verdict: v.kind, reason: v.reason,
      },
    });
  }

  private recordLogEntry(ctx: ArpInspectionContext, reason: ArpDropReason): void {
    const senderMac = ctx.senderMac.toString().toLowerCase();
    const senderIp = ctx.senderIp.toString();
    const existing = this.log.find((e) =>
      e.port === ctx.ingressPort && e.vlan === ctx.vlan &&
      e.senderMac === senderMac && e.senderIp === senderIp && e.reason === reason);
    if (existing) {
      existing.numPkts++;
      existing.lastSeenMs = simulationNowMs();
      return;
    }
    this.log.push({
      port: ctx.ingressPort, vlan: ctx.vlan, senderMac, senderIp,
      numPkts: 1, reason, lastSeenMs: simulationNowMs(),
    });
    if (this.log.length > DAI_LOG_BUFFER_SIZE) this.log.shift();
  }

  private formatDropLog(ctx: ArpInspectionContext, v: ArpInspectionVerdict): string {
    const operation = ctx.operation === 'request' ? 'Req' : 'Res';
    const mnemonic = v.reason === 'acl-deny' ? 'ACL_DENY' : 'DHCP_SNOOPING_DENY';
    const pairs = [ctx.senderMac.toCiscoString(), ctx.senderIp, ctx.targetMac.toCiscoString(), ctx.targetIp].join('/');
    return `%SW_DAI-4-${mnemonic}: 1 Invalid ARPs (${operation}) on ${ciscoShortInterfaceName(ctx.ingressPort)}, vlan ${ctx.vlan}.([${pairs}])`;
  }

  private appendLog(line: string, enabled: boolean): void {
    if (!enabled) return;
    const ts = new Date((this.host.nowMs ?? simulationNowMs).call(this.host)).toISOString();
    this.host._addSnoopingLog(`*${ts}: ${line}`);
    Logger.warn(this.host.id, 'switch:arp-inspection', line.replace(/^%SW_DAI-4-\w+: /, ''), { mnemonic: /-4-(\w+):/.exec(line)?.[1] });
  }
}
