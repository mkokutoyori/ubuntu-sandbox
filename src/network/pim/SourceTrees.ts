import type { IPv4Packet } from '../core/types';
import { decrementForForwarding } from '../layers/internet/InternetLayer';
import { makeMroutKey, type PimConfig, type PimJoinPruneBody, type PimMroutEntry, type PimRegisterBody } from './types';

const KEEPALIVE_MS = 210_000;
const REGISTER_SUPPRESSION_MS = 60_000;
const REGISTER_PROBE_MS = 5_000;
const RATE_WINDOW_MS = 1_000;

export interface PimUpstream { readonly iface: string; readonly neighborIp: string | null; readonly isDirect: boolean }

export type MulticastForwarding =
  | { readonly kind: 'none' }
  | { readonly kind: 'wrong-interface'; readonly expected: string }
  | { readonly kind: 'forward' };

export interface SourceTreePorts {
  readonly config: () => PimConfig;
  now(): number;
  isLocal(address: string): boolean;
  isDesignatedOn(iface: string): boolean;
  rendezvousPointOf(group: string): string | null;
  upstreamTowards(address: string): PimUpstream | null;
  joinPrune(iface: string, body: PimJoinPruneBody): void;
  register(rendezvousPoint: string, body: PimRegisterBody): void;
  registerStop(towards: string, group: string, source: string): void;
  emit(iface: string, packet: IPv4Packet, ingress: string): void;
  changed(entry: PimMroutEntry, reason: 'join' | 'prune' | 'oif-added' | 'oif-removed' | 'expiry'): void;
}

const NOWHERE: MulticastForwarding = Object.freeze({ kind: 'none' });

export class SourceTrees {
  private readonly rates = new Map<string, { sinceMs: number; bytes: number }>();
  admitsRegister?: (source: string, group: string) => boolean;
  infinityFor?: (group: string) => boolean;

  constructor(private readonly ports: SourceTreePorts) {}

  private entry(group: string, source: string | null): PimMroutEntry | undefined { return this.ports.config().mroutes.get(makeMroutKey(group, source)); }

  private treesOf(group: string): PimMroutEntry[] { return [...this.ports.config().mroutes.values()].filter((each) => each.sourceAddress !== null && each.groupAddress === group); }

  private ensure(group: string, source: string, upstream: PimUpstream): PimMroutEntry {
    const held = this.entry(group, source);
    if (held !== undefined) return held;
    const now = this.ports.now();
    const tree: PimMroutEntry = {
      groupAddress: group, sourceAddress: source, entryType: 's-g', incomingInterface: upstream.iface, upstreamNeighborIp: upstream.neighborIp, rpAddress: this.ports.rendezvousPointOf(group),
      outgoingInterfaces: new Set(), downstream: new Map(), prunedSources: new Map(), joinExpiryMs: 0, uptimeMs: now, lastJoinSentMs: 0, lastDataMs: now, packets: 0, bytes: 0, onSourceTree: false, joined: false,
    };
    this.ports.config().mroutes.set(makeMroutKey(group, source), tree);
    this.follow(tree);
    return tree;
  }

  private follow(tree: PimMroutEntry): void {
    const { groupAddress, sourceAddress, incomingInterface } = tree;
    const star = this.entry(groupAddress, null);
    const pruned = star?.prunedSources.get(sourceAddress!);
    const wanted = new Set([...[...star?.outgoingInterfaces ?? []].filter((iface) => !pruned?.has(iface)), ...tree.downstream.keys()]);
    if (incomingInterface !== null) wanted.delete(incomingInterface);
    const before = tree.outgoingInterfaces;
    tree.outgoingInterfaces = wanted;
    if ([...wanted].some((iface) => !before.has(iface))) this.ports.changed(tree, 'oif-added');
    if ([...before].some((iface) => !wanted.has(iface))) this.ports.changed(tree, 'oif-removed');
  }

  sharedTreeChanged(group: string): void {
    for (const tree of this.treesOf(group)) {
      this.follow(tree);
      this.settle(tree);
    }
  }

  private settle(tree: PimMroutEntry): void {
    const wanted = tree.outgoingInterfaces.size > 0 && tree.upstreamNeighborIp !== null;
    if (wanted === tree.joined) return;
    tree.joined = wanted;
    this.send(tree, wanted ? { joinedSources: [tree.sourceAddress!] } : { prunedSources: [tree.sourceAddress!] });
    this.ports.changed(tree, wanted ? 'join' : 'prune');
  }

  private send(tree: PimMroutEntry, sources: { readonly joinedSources?: string[]; readonly prunedSources?: string[] }): void {
    if (tree.incomingInterface === null || tree.upstreamNeighborIp === null) return;
    tree.lastJoinSentMs = this.ports.now();
    this.ports.joinPrune(tree.incomingInterface, {
      upstreamNeighborIp: tree.upstreamNeighborIp, holdtimeSec: this.ports.config().joinPruneHoldtimeSec,
      groups: [{ groupAddress: tree.groupAddress, joinedSources: sources.joinedSources ?? [], prunedSources: sources.prunedSources ?? [], joinStarG: false, pruneStarG: false }],
    });
  }

  leftSharedTree(star: PimMroutEntry): string[] {
    return this.treesOf(star.groupAddress).filter((tree) => tree.onSourceTree && tree.incomingInterface !== star.incomingInterface).map(({ sourceAddress }) => sourceAddress!);
  }

  joinedBy(iface: string, group: string, source: string, untilMs: number): void {
    const upstream = this.ports.upstreamTowards(source);
    if (upstream === null) return;
    const tree = this.ensure(group, source, upstream);
    tree.downstream.set(iface, untilMs);
    tree.joinExpiryMs = untilMs;
    this.follow(tree);
    this.settle(tree);
  }

  prunedBy(iface: string, group: string, source: string): void {
    const tree = this.entry(group, source);
    if (tree?.downstream.delete(iface) !== true) return;
    this.follow(tree);
    this.settle(tree);
  }

  prunedFromSharedTree(iface: string, group: string, sources: readonly string[], untilMs: number): void {
    const star = this.entry(group, null);
    if (star === undefined) return;
    for (const [source, held] of star.prunedSources) if (!sources.includes(source)) held.delete(iface);
    for (const source of sources) star.prunedSources.set(source, (star.prunedSources.get(source) ?? new Map<string, number>()).set(iface, untilMs));
    this.sharedTreeChanged(group);
  }

  forward(inPort: string, packet: IPv4Packet): MulticastForwarding {
    const group = packet.destinationIP.toString();
    const source = packet.sourceIP.toString();
    const upstream = this.ports.upstreamTowards(source);
    const star = this.entry(group, null);
    const firstHop = upstream?.iface === inPort && upstream.isDirect && this.ports.rendezvousPointOf(group) !== null && this.ports.isDesignatedOn(inPort);
    const tree = this.entry(group, source) ?? (firstHop ? this.ensure(group, source, upstream) : undefined);
    if (tree === undefined && star === undefined) return NOWHERE;
    const refused = tree === undefined ? this.refusedBySharedTree(star!, inPort, upstream) : this.refusedByTree(tree, star, inPort, upstream);
    if (refused !== undefined) return refused;
    const counted = tree ?? star!;
    counted.lastDataMs = this.ports.now();
    counted.packets++;
    counted.bytes += packet.totalLength;
    const pruned = star?.prunedSources.get(source);
    const outgoing = tree === undefined ? [...star!.outgoingInterfaces].filter((iface) => !pruned?.has(iface)) : [...tree.outgoingInterfaces];
    const forwarded = this.copy(packet, outgoing, inPort);
    if (firstHop) this.announce(tree!, packet);
    else if (tree === undefined) this.considerSourceTree(star!, inPort, packet, upstream);
    return forwarded;
  }

  private copy(packet: IPv4Packet, outgoing: readonly string[], ingress: string): MulticastForwarding {
    const wanted = outgoing.filter((iface) => iface !== ingress);
    const aged = decrementForForwarding(packet);
    if (wanted.length === 0 || aged.kind === 'expired') return NOWHERE;
    for (const iface of wanted) this.ports.emit(iface, { ...aged.packet }, ingress);
    return { kind: 'forward' };
  }

  private refusedBySharedTree(star: PimMroutEntry, inPort: string, upstream: PimUpstream | null): MulticastForwarding | undefined {
    if (star.outgoingInterfaces.size === 0) return NOWHERE;
    const expected = star.incomingInterface ?? upstream?.iface;
    return expected === undefined || expected === inPort ? undefined : { kind: 'wrong-interface', expected };
  }

  private refusedByTree(tree: PimMroutEntry, star: PimMroutEntry | undefined, inPort: string, upstream: PimUpstream | null): MulticastForwarding | undefined {
    if (upstream !== null && (upstream.iface !== tree.incomingInterface || upstream.neighborIp !== tree.upstreamNeighborIp)) this.reroute(tree, upstream);
    if (inPort === tree.incomingInterface) {
      if (!tree.onSourceTree) this.reachedSourceTree(tree, star);
      return undefined;
    }
    if (!tree.onSourceTree && star !== undefined && star.incomingInterface === inPort) return undefined;
    return { kind: 'wrong-interface', expected: tree.incomingInterface ?? '' };
  }

  private reroute(tree: PimMroutEntry, upstream: PimUpstream): void {
    if (tree.joined) this.send(tree, { prunedSources: [tree.sourceAddress!] });
    Object.assign(tree, { incomingInterface: upstream.iface, upstreamNeighborIp: upstream.neighborIp, joined: false, onSourceTree: false });
    this.follow(tree);
    this.settle(tree);
  }

  private reachedSourceTree(tree: PimMroutEntry, star: PimMroutEntry | undefined): void {
    tree.onSourceTree = true;
    if (star?.upstreamNeighborIp == null || star.incomingInterface === null || star.incomingInterface === tree.incomingInterface) return;
    this.ports.joinPrune(star.incomingInterface, {
      upstreamNeighborIp: star.upstreamNeighborIp, holdtimeSec: this.ports.config().joinPruneHoldtimeSec,
      groups: [{ groupAddress: tree.groupAddress, joinedSources: [], prunedSources: [], prunedOnSharedTree: [tree.sourceAddress!], joinStarG: false, pruneStarG: false }],
    });
  }

  private announce(tree: PimMroutEntry, packet: IPv4Packet): void {
    const rendezvousPoint = this.ports.rendezvousPointOf(tree.groupAddress);
    if (rendezvousPoint === null || this.ports.isLocal(rendezvousPoint)) return;
    if (tree.registerSuppressedUntilMs !== undefined && this.ports.now() < tree.registerSuppressedUntilMs) return;
    tree.registerSuppressedUntilMs = undefined;
    tree.registering = true;
    this.ports.register(rendezvousPoint, { isNull: false, source: tree.sourceAddress!, group: tree.groupAddress, packet });
  }

  stopped(group: string, source: string): void {
    const tree = this.entry(group, source);
    if (tree?.registering !== true) return;
    tree.registerSuppressedUntilMs = this.ports.now() + REGISTER_SUPPRESSION_MS;
    tree.probed = false;
  }

  registered(senderIp: string, { group, source, packet, isNull }: PimRegisterBody): void {
    const rendezvousPoint = this.ports.rendezvousPointOf(group);
    const upstream = this.ports.upstreamTowards(source);
    if (rendezvousPoint === null || !this.ports.isLocal(rendezvousPoint) || upstream === null || this.admitsRegister?.(source, group) === false) {
      this.ports.registerStop(senderIp, group, source);
      return;
    }
    const tree = this.ensure(group, source, upstream);
    tree.lastDataMs = this.ports.now();
    const wasNative = tree.onSourceTree;
    if (!wasNative && !isNull && packet !== undefined) this.copy(packet, [...tree.outgoingInterfaces], upstream.iface);
    this.settle(tree);
    if (wasNative || tree.outgoingInterfaces.size === 0) this.ports.registerStop(senderIp, group, source);
  }

  private considerSourceTree(star: PimMroutEntry, inPort: string, packet: IPv4Packet, upstream: PimUpstream | null): void {
    const { groupAddress } = star;
    const members = [...star.outgoingInterfaces].some((iface) => !star.downstream.has(iface));
    if (!members || star.incomingInterface !== inPort || upstream === null || upstream.neighborIp === null) return;
    if (!this.exceedsThreshold(groupAddress, packet)) return;
    const tree = this.ensure(groupAddress, packet.sourceIP.toString(), upstream);
    tree.switched = true;
    this.settle(tree);
  }

  keepsSharedTree(group: string): boolean { return this.ports.config().sptThreshold === 'infinity' && this.infinityFor?.(group) !== false; }

  private exceedsThreshold(group: string, packet: IPv4Packet): boolean {
    const { sptThreshold } = this.ports.config();
    if (sptThreshold === 'infinity') return !this.keepsSharedTree(group);
    if (sptThreshold === null || sptThreshold <= 0) return true;
    const key = makeMroutKey(group, packet.sourceIP.toString());
    const now = this.ports.now();
    const measured = this.rates.get(key) ?? { sinceMs: now, bytes: 0 };
    measured.bytes += packet.totalLength;
    this.rates.set(key, measured);
    const elapsed = now - measured.sinceMs;
    if (elapsed < RATE_WINDOW_MS) return false;
    this.rates.delete(key);
    return (measured.bytes * 8) / elapsed >= sptThreshold;
  }

  tick(): void {
    const now = this.ports.now();
    const { mroutes, interfaces, joinPruneIntervalSec } = this.ports.config();
    for (const [key, entry] of [...mroutes]) {
      this.age(entry, now);
      if (entry.sourceAddress === null) continue;
      if (entry.downstream.size === 0 && now - entry.lastDataMs > KEEPALIVE_MS) {
        if (entry.joined) this.send(entry, { prunedSources: [entry.sourceAddress] });
        mroutes.delete(key);
        this.ports.changed(entry, 'expiry');
        continue;
      }
      const interval = (interfaces.get(entry.incomingInterface ?? '')?.joinPruneIntervalSec ?? joinPruneIntervalSec) * 1000;
      if (entry.joined && now - entry.lastJoinSentMs >= interval) this.send(entry, { joinedSources: [entry.sourceAddress] });
      if (entry.registerSuppressedUntilMs !== undefined && entry.probed === false && now >= entry.registerSuppressedUntilMs - REGISTER_PROBE_MS) this.probe(entry);
    }
  }

  private probe(tree: PimMroutEntry): void {
    const rendezvousPoint = this.ports.rendezvousPointOf(tree.groupAddress);
    tree.probed = true;
    if (rendezvousPoint !== null) this.ports.register(rendezvousPoint, { isNull: true, source: tree.sourceAddress!, group: tree.groupAddress });
  }

  private age(entry: PimMroutEntry, now: number): void {
    let changed = false;
    for (const [iface, untilMs] of entry.downstream) {
      if (untilMs > now) continue;
      entry.downstream.delete(iface);
      if (entry.sourceAddress === null) { entry.outgoingInterfaces.delete(iface); this.ports.changed(entry, 'oif-removed'); }
      changed = true;
    }
    for (const held of entry.prunedSources.values()) for (const [iface, untilMs] of held) if (untilMs <= now) { held.delete(iface); changed = true; }
    if (!changed) return;
    if (entry.sourceAddress === null) { this.sharedTreeChanged(entry.groupAddress); return; }
    this.follow(entry);
    this.settle(entry);
  }
}
