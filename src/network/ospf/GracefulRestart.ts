import type { TimerSet } from '@/events/TimerSet';
import { OSPF_MAX_AGE, type GraceLSA, type GracefulRestartReason, type LSA, type LSAHeader, type OSPFInterface, type OSPFNeighbor } from './types';

export const DEFAULT_GRACE_PERIOD_SEC = 120;
const MAX_REMEMBERED_PERIOD_SEC = 3600;
const PLANNED_REASONS: ReadonlySet<GracefulRestartReason> = new Set([1, 2]);

export type RestartTolerance = 'any-change-ends' | 'inconsistency-ends' | 'changes-ignored';
export type RestartOutcome = 'completed' | 'expired' | 'topology-change';
export type AdjacencyStanding = 'restored' | 'pending' | 'inconsistent';

export interface GracefulRestartRequest {
  readonly periodSec: number;
  readonly reason: GracefulRestartReason;
  readonly tolerance: RestartTolerance;
}

export interface GracefulHelperPolicy {
  readonly enabled: boolean;
  readonly strictLsaChecking: boolean;
  readonly ignoresExternalChanges?: boolean;
  readonly plannedOnly?: boolean;
}

export interface CompletedRestart {
  readonly outcome: RestartOutcome;
  readonly endedAt: number;
  readonly tookMs: number;
}

export interface GracefulRestartHost {
  readonly timers: TimerSet;
  now(): number;
  ownRouterId(): string;
  links(): OSPFInterface[];
  composeGrace(iface: OSPFInterface, request: GracefulRestartRequest, sequence: number): GraceLSA;
  isNewer(candidate: LSAHeader, held: LSAHeader): boolean;
  sendOnLink(iface: OSPFInterface, lsa: LSA): void;
  floodsTo(iface: OSPFInterface, areaId: string, lsa: LSAHeader): boolean;
  countsAsTopology(lsa: LSAHeader): boolean;
  isExternal(lsa: LSAHeader): boolean;
  adjacencyStanding(): AdjacencyStanding;
  restartEnded(): void;
  helpEnded(iface: OSPFInterface, neighbor: OSPFNeighbor, heardOneWay: boolean): void;
}

interface HeldGrace {
  readonly lsa: GraceLSA;
  readonly receivedAt: number;
}

interface RestartInProgress {
  readonly request: GracefulRestartRequest;
  readonly startedAt: number;
  readonly timer: symbol;
}

export class GracefulRestart {
  private helper: GracefulHelperPolicy = { enabled: false, strictLsaChecking: true };
  private readonly held = new Map<string, Map<string, HeldGrace>>();
  private readonly helpTimers = new WeakMap<OSPFNeighbor, symbol>();
  private inProgress: RestartInProgress | null = null;
  private last: CompletedRestart | null = null;
  private sequence = 0x80000000;

  constructor(private readonly host: GracefulRestartHost) {}

  setHelperPolicy(policy: GracefulHelperPolicy): void { this.helper = policy; }

  helperPolicy(): GracefulHelperPolicy { return this.helper; }

  isRestarting(): boolean { return this.inProgress !== null; }

  lastRestart(): CompletedRestart | null { return this.last; }

  restartEndsAt(): number | null {
    return this.inProgress === null ? null : this.inProgress.startedAt + this.inProgress.request.periodSec * 1000;
  }

  announce(request: GracefulRestartRequest): void {
    if (this.inProgress !== null) this.host.timers.clear(this.inProgress.timer);
    this.sequence += 1;
    for (const iface of this.host.links()) {
      for (const neighbor of iface.neighbors.values()) this.forgetHelp(neighbor);
      const lsa = this.host.composeGrace(iface, request, this.sequence);
      this.store(iface).set(lsa.advertisingRouter, { lsa, receivedAt: this.host.now() });
      this.host.sendOnLink(iface, lsa);
    }
    const timer = this.host.timers.setTimeout(() => this.finish('expired'), request.periodSec * 1000);
    this.inProgress = { request, startedAt: this.host.now(), timer };
  }

  abandon(): void {
    if (this.inProgress === null) return;
    this.host.timers.clear(this.inProgress.timer);
    this.inProgress = null;
    this.withdraw();
  }

  review(): void {
    if (this.inProgress === null) return;
    const standing = this.host.adjacencyStanding();
    if (standing === 'restored') this.finish('completed');
    else if (standing === 'inconsistent' && this.inProgress.request.tolerance !== 'changes-ignored') this.finish('topology-change');
  }

  topologyChanged(areaId: string, lsa: LSAHeader, replacedAnother: boolean): void {
    if (!this.host.countsAsTopology(lsa)) return;
    if (this.inProgress !== null) {
      if (replacedAnother && this.inProgress.request.tolerance === 'any-change-ends') this.finish('topology-change');
      return;
    }
    if (!this.helper.strictLsaChecking || (this.helper.ignoresExternalChanges && this.host.isExternal(lsa))) return;
    for (const iface of this.host.links()) {
      for (const neighbor of iface.neighbors.values()) {
        if (neighbor.helping && this.host.floodsTo(iface, areaId, lsa)) this.endHelp(iface, neighbor);
      }
    }
  }

  watchesTopology(): boolean {
    return this.inProgress !== null
      || this.host.links().some((iface) => [...iface.neighbors.values()].some((neighbor) => neighbor.helping !== undefined));
  }

  receive(iface: OSPFInterface, lsa: GraceLSA): void {
    const current = this.lookup(iface, lsa.advertisingRouter);
    if (current && !this.host.isNewer(lsa, current)) return;
    if (lsa.advertisingRouter === this.host.ownRouterId()) {
      if (this.inProgress === null) this.host.sendOnLink(iface, { ...lsa, lsAge: OSPF_MAX_AGE });
      return;
    }
    const restarting = this.neighborDescribedBy(iface, lsa);
    if (lsa.lsAge >= OSPF_MAX_AGE) {
      this.store(iface).delete(lsa.advertisingRouter);
      if (restarting?.helping) this.endHelp(iface, restarting);
      return;
    }
    this.store(iface).set(lsa.advertisingRouter, { lsa, receivedAt: this.host.now() });
    if (restarting) this.help(iface, restarting, lsa);
  }

  lookup(iface: OSPFInterface, advertisingRouter: string): GraceLSA | undefined {
    const entry = this.store(iface).get(advertisingRouter);
    if (!entry) return undefined;
    const lsAge = entry.lsa.lsAge + Math.floor((this.host.now() - entry.receivedAt) / 1000);
    if (lsAge < Math.min(entry.lsa.gracePeriodSec, MAX_REMEMBERED_PERIOD_SEC)) return { ...entry.lsa, lsAge };
    this.store(iface).delete(advertisingRouter);
    return undefined;
  }

  describedOn(iface: OSPFInterface): GraceLSA[] {
    return [...this.store(iface).keys()].flatMap((router) => this.lookup(iface, router) ?? []);
  }

  forgetHelp(neighbor: OSPFNeighbor): void {
    this.host.timers.clear(this.helpTimers.get(neighbor) ?? null);
    this.helpTimers.delete(neighbor);
    neighbor.helping = undefined;
  }

  reset(): void {
    this.held.clear();
    this.inProgress = null;
    this.last = null;
  }

  private help(iface: OSPFInterface, neighbor: OSPFNeighbor, lsa: GraceLSA): void {
    if (neighbor.helping === undefined && !this.mayHelp(neighbor, lsa)) return;
    const remainingMs = (lsa.gracePeriodSec - lsa.lsAge) * 1000;
    this.host.timers.clear(this.helpTimers.get(neighbor) ?? null);
    this.helpTimers.set(neighbor, this.host.timers.setTimeout(() => {
      this.store(iface).delete(lsa.advertisingRouter);
      this.endHelp(iface, neighbor);
    }, remainingMs));
    neighbor.helping = {
      heardOneWay: false, fullSince: neighbor.fullSince, ...neighbor.helping, endsAt: this.host.now() + remainingMs, reason: lsa.reason,
    };
  }

  private mayHelp(neighbor: OSPFNeighbor, lsa: GraceLSA): boolean {
    return this.helper.enabled && (!this.helper.plannedOnly || PLANNED_REASONS.has(lsa.reason)) && this.inProgress === null && neighbor.state === 'Full' && lsa.lsAge < lsa.gracePeriodSec
      && !neighbor.lsRetransmissionList.some((pending) => this.host.countsAsTopology(pending));
  }

  private endHelp(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    const heardOneWay = neighbor.helping?.heardOneWay === true;
    this.forgetHelp(neighbor);
    if (iface.neighbors.get(neighbor.routerId) === neighbor) this.host.helpEnded(iface, neighbor, heardOneWay);
  }

  private finish(outcome: RestartOutcome): void {
    if (this.inProgress === null) return;
    const { startedAt, timer } = this.inProgress;
    this.host.timers.clear(timer);
    this.inProgress = null;
    this.last = { outcome, endedAt: this.host.now(), tookMs: this.host.now() - startedAt };
    this.host.restartEnded();
    this.withdraw();
  }

  private withdraw(): void {
    for (const iface of this.host.links()) {
      const own = this.store(iface).get(this.host.ownRouterId());
      if (!own) continue;
      this.store(iface).delete(this.host.ownRouterId());
      this.host.sendOnLink(iface, { ...own.lsa, lsAge: OSPF_MAX_AGE });
    }
  }

  private neighborDescribedBy(iface: OSPFInterface, lsa: GraceLSA): OSPFNeighbor | undefined {
    if (lsa.interfaceAddress === undefined || iface.networkType === 'point-to-point') return iface.neighbors.get(lsa.advertisingRouter);
    return [...iface.neighbors.values()].find((neighbor) => neighbor.ipAddress === lsa.interfaceAddress);
  }

  private store(iface: OSPFInterface): Map<string, HeldGrace> {
    const known = this.held.get(iface.name);
    if (known) return known;
    const created = new Map<string, HeldGrace>();
    this.held.set(iface.name, created);
    return created;
  }
}

