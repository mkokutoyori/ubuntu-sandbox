import type { IPv4Packet } from '../core/types';
import { decrementForForwarding } from '../layers/internet/InternetLayer';
import { AssertElection, type RouteMetric } from './AssertElection';
import { ForwardingCounters } from './ForwardingCounters';
import { makeMroutKey, type PimAssertBody, type PimConfig, type PimJoinPruneBody, type PimMroutEntry, type PimRegisterBody } from './types';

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
  servesMembersOn(iface: string): boolean;
  addressOn(iface: string): string | undefined;
  routeMetric(address: string): RouteMetric;
  assert(iface: string, body: PimAssertBody): void;
  sharedTreeReviewed(star: PimMroutEntry): void;
  rendezvousPointOf(group: string): string | null;
  upstreamTowards(address: string): PimUpstream | null;
  joinPrune(iface: string, body: PimJoinPruneBody): void;
  register(rendezvousPoint: string, body: PimRegisterBody): void;
  registerStop(towards: string, group: string, source: string): void;
  emit(iface: string, packet: IPv4Packet, ingress: string): void;
  changed(entry: PimMroutEntry, reason: 'join' | 'prune' | 'oif-added' | 'oif-removed' | 'expiry'): void;
}

export function noteOutgoing(entry: PimMroutEntry, nowMs: number): void {
  for (const iface of entry.outgoingSinceMs.keys()) if (!entry.outgoingInterfaces.has(iface)) entry.outgoingSinceMs.delete(iface);
  for (const iface of entry.outgoingInterfaces) if (!entry.outgoingSinceMs.has(iface)) entry.outgoingSinceMs.set(iface, nowMs);
}

const NOWHERE: MulticastForwarding = Object.freeze({ kind: 'none' });

export class SourceTrees {
  private readonly rates = new Map<string, { sinceMs: number; bytes: number }>();
  admitsRegister?: (source: string, group: string) => boolean;
  infinityFor?: (group: string) => boolean;
  oldRegisterChecksum = false;
  followsRootlessSources = false;
  readonly asserts: AssertElection;

  constructor(private readonly ports: SourceTreePorts) {
    this.asserts = new AssertElection({
      now: () => ports.now(), addressOn: (iface) => ports.addressOn(iface), routeMetric: (address) => ports.routeMetric(address), rendezvousPointOf: (group) => ports.rendezvousPointOf(group),
      upstreamInterface: (group, source) => this.upstreamInterface(group, source), couldAssert: (group, source, iface) => this.couldAssert(group, source, iface),
      tracks: (group, source, iface) => this.tracksAsserts(group, source, iface), send: (iface, body) => { ports.assert(iface, body); }, changed: (group, source, iface) => { this.assertChanged(group, source, iface); },
    });
  }

  private upstreamInterface(group: string, source: string | null): string | null {
    return source === null ? this.entry(group, null)?.incomingInterface ?? null : this.ports.upstreamTowards(source)?.iface ?? null;
  }

  private servedMembers(star: PimMroutEntry): string[] {
    return [...star.members].filter((iface) => this.asserts.won(star.groupAddress, null, iface) || this.ports.servesMembersOn(iface));
  }

  sharedOutgoing(star: PimMroutEntry): Set<string> {
    const lost = (iface: string): boolean => iface !== star.incomingInterface && this.asserts.winnerOver(star.groupAddress, null, iface) !== undefined;
    return new Set([...star.downstream.keys(), ...this.servedMembers(star)].filter((iface) => !lost(iface)));
  }

  private wantedFor(group: string, source: string): Set<string> {
    const star = this.entry(group, null);
    const pruned = star?.prunedSources.get(source);
    const members = pruned === undefined ? [] : this.servedMembers(star!);
    return new Set([...[...star?.outgoingInterfaces ?? []].filter((iface) => pruned?.has(iface) !== true || members.includes(iface)), ...this.entry(group, source)?.downstream.keys() ?? []]);
  }

  private reachesRoot(group: string, source: string | null): boolean {
    const root = source ?? this.ports.rendezvousPointOf(group);
    return root !== null && (this.ports.isLocal(root) || this.ports.upstreamTowards(root) !== null);
  }

  private couldAssert(group: string, source: string | null, iface: string): boolean {
    if (this.upstreamInterface(group, source) === iface || !this.reachesRoot(group, source)) return false;
    if (source !== null) return this.entry(group, source)?.onSourceTree === true && this.wantedFor(group, source).has(iface);
    const star = this.entry(group, null);
    return star !== undefined && (star.downstream.has(iface) || this.servedMembers(star).includes(iface));
  }

  private tracksAsserts(group: string, source: string | null, iface: string): boolean {
    const star = this.entry(group, null);
    const onSharedTree = (star?.outgoingInterfaces.size ?? 0) > 0 && star!.incomingInterface === iface;
    if (source === null) return onSharedTree || this.couldAssert(group, null, iface);
    const tree = this.entry(group, source);
    return this.wantedFor(group, source).has(iface) || (tree?.joined === true && tree.incomingInterface === iface) || (onSharedTree && tree?.onSourceTree !== true);
  }

  private assertChanged(group: string, source: string | null, iface: string): void {
    const star = this.entry(group, null);
    if (source === null) {
      if (star !== undefined) this.ports.sharedTreeReviewed(star);
      return;
    }
    const tree = this.entry(group, source);
    if (tree === undefined) return;
    if (tree.incomingInterface === iface) this.followAssert(tree, star);
    this.follow(tree);
    this.settle(tree);
  }

  private followAssert(tree: PimMroutEntry, star: PimMroutEntry | undefined): void {
    const upstream = this.towards(tree.groupAddress, tree.sourceAddress!);
    if (upstream === null || upstream.neighborIp === null) return;
    if (upstream.neighborIp !== tree.upstreamNeighborIp) Object.assign(tree, { upstreamNeighborIp: upstream.neighborIp, joined: false });
    if (tree.outgoingInterfaces.size > 0 && !tree.onSourceTree && this.asserts.winnerOver(tree.groupAddress, tree.sourceAddress, upstream.iface) !== undefined) this.reachedSourceTree(tree, star);
  }

  private towards(group: string, source: string): PimUpstream | null {
    const upstream = this.ports.upstreamTowards(source);
    if (upstream === null || upstream.isDirect) return upstream;
    if (this.followsRootlessSources && this.ports.rendezvousPointOf(group) === null) return { ...upstream, neighborIp: null };
    const winner = this.asserts.winnerOver(group, source, upstream.iface);
    return winner === undefined ? upstream : { ...upstream, neighborIp: winner };
  }

  private entry(group: string, source: string | null): PimMroutEntry | undefined { return this.ports.config().mroutes.get(makeMroutKey(group, source)); }

  private treesOf(group: string): PimMroutEntry[] { return [...this.ports.config().mroutes.values()].filter((each) => each.sourceAddress !== null && each.groupAddress === group); }

  private ensure(group: string, source: string, upstream: PimUpstream): PimMroutEntry {
    const held = this.entry(group, source);
    if (held !== undefined) return held;
    const now = this.ports.now();
    const tree: PimMroutEntry = {
      groupAddress: group, sourceAddress: source, entryType: 's-g', incomingInterface: upstream.iface, upstreamNeighborIp: upstream.neighborIp, rpAddress: this.ports.rendezvousPointOf(group),
      outgoingInterfaces: new Set(), members: new Set(), downstream: new Map(), prunedSources: new Map(), joinExpiryMs: 0, uptimeMs: now, lastJoinSentMs: 0, lastDataMs: now, traffic: new ForwardingCounters(() => this.ports.now()), outgoingSinceMs: new Map(), onSourceTree: false, joined: false,
    };
    this.ports.config().mroutes.set(makeMroutKey(group, source), tree);
    this.follow(tree);
    return tree;
  }

  private follow(tree: PimMroutEntry): void {
    const { groupAddress, sourceAddress, incomingInterface } = tree;
    const wanted = this.wantedFor(groupAddress, sourceAddress!);
    for (const iface of wanted) if (iface === incomingInterface || this.asserts.winnerOver(groupAddress, sourceAddress, iface) !== undefined) wanted.delete(iface);
    const before = tree.outgoingInterfaces;
    tree.outgoingInterfaces = wanted;
    noteOutgoing(tree, this.ports.now());
    if ([...wanted].some((iface) => !before.has(iface))) this.ports.changed(tree, 'oif-added');
    if ([...before].some((iface) => !wanted.has(iface))) this.ports.changed(tree, 'oif-removed');
  }

  sharedTreeChanged(group: string): void {
    for (const tree of this.treesOf(group)) {
      this.follow(tree);
      this.settle(tree);
    }
    this.asserts.reconsider(group);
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

  private leavesSharedTree(tree: PimMroutEntry, star: PimMroutEntry): boolean {
    return tree.incomingInterface !== star.incomingInterface || (tree.upstreamNeighborIp !== null && tree.upstreamNeighborIp !== star.upstreamNeighborIp);
  }

  leftSharedTree(star: PimMroutEntry): string[] {
    return this.treesOf(star.groupAddress).filter((tree) => tree.onSourceTree && this.leavesSharedTree(tree, star)).map(({ sourceAddress }) => sourceAddress!);
  }

  joinedBy(iface: string, group: string, source: string, untilMs: number): void {
    this.asserts.joined(group, source, iface);
    const upstream = this.towards(group, source);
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
    this.asserts.reconsider(group);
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
    const upstream = this.towards(group, source);
    const star = this.entry(group, null);
    const firstHop = upstream?.iface === inPort && upstream.isDirect && this.ports.rendezvousPointOf(group) !== null && this.ports.isDesignatedOn(inPort);
    const rootless = this.followsRootlessSources && star !== undefined && upstream?.iface === inPort && this.ports.rendezvousPointOf(group) === null;
    const tree = this.entry(group, source) ?? (firstHop || rootless ? this.ensure(group, source, upstream) : undefined);
    if (tree === undefined && star === undefined) return NOWHERE;
    const refused = tree === undefined ? this.refusedBySharedTree(star!, inPort, upstream) : this.refusedByTree(tree, star, inPort, upstream);
    const counted = tree ?? star!;
    if (refused !== undefined) {
      counted.traffic.refuse(refused.kind === 'wrong-interface' ? 'wrong-interface' : 'nowhere-to-go');
      const onSourceTree = tree?.onSourceTree === true;
      if (refused.kind === 'wrong-interface' && this.outgoingOf(tree, star, source).includes(inPort)) this.asserts.duplicated(group, source, inPort, onSourceTree);
      return refused;
    }
    counted.lastDataMs = this.ports.now();
    const sentOn = this.copy(packet, this.outgoingOf(tree, star, source), inPort);
    const registered = firstHop && this.announce(tree!, packet);
    if (registered || sentOn.length > 0) counted.traffic.forwarded(packet.totalLength, sentOn); else counted.traffic.refuse('nowhere-to-go');
    if (!firstHop && tree === undefined) this.considerSourceTree(star!, inPort, packet, upstream);
    return sentOn.length === 0 ? NOWHERE : { kind: 'forward' };
  }

  private outgoingOf(tree: PimMroutEntry | undefined, star: PimMroutEntry | undefined, source: string): readonly string[] {
    if (tree !== undefined) return [...tree.outgoingInterfaces];
    return [...this.wantedFor(star!.groupAddress, source)].filter((iface) => this.asserts.winnerOver(star!.groupAddress, source, iface) === undefined);
  }

  private copy(packet: IPv4Packet, outgoing: readonly string[], ingress: string): readonly string[] {
    const wanted = outgoing.filter((iface) => iface !== ingress);
    const aged = decrementForForwarding(packet);
    if (wanted.length === 0 || aged.kind === 'expired') return [];
    for (const iface of wanted) this.ports.emit(iface, { ...aged.packet }, ingress);
    return wanted;
  }

  private refusedBySharedTree(star: PimMroutEntry, inPort: string, upstream: PimUpstream | null): MulticastForwarding | undefined {
    if (star.outgoingInterfaces.size === 0) return NOWHERE;
    const expected = star.incomingInterface ?? upstream?.iface;
    return expected === undefined || expected === inPort ? undefined : { kind: 'wrong-interface', expected };
  }

  private refusedByTree(tree: PimMroutEntry, star: PimMroutEntry | undefined, inPort: string, upstream: PimUpstream | null): MulticastForwarding | undefined {
    if (upstream !== null && (upstream.iface !== tree.incomingInterface || upstream.neighborIp !== tree.upstreamNeighborIp)) this.reroute(tree, upstream);
    if (inPort === tree.incomingInterface) {
      if (!tree.onSourceTree && this.arrivedBySourceTree(tree, star, upstream)) this.reachedSourceTree(tree, star);
      return undefined;
    }
    if (!tree.onSourceTree && star !== undefined && star.incomingInterface === inPort) return undefined;
    return { kind: 'wrong-interface', expected: tree.incomingInterface ?? '' };
  }

  private arrivedBySourceTree(tree: PimMroutEntry, star: PimMroutEntry | undefined, upstream: PimUpstream | null): boolean {
    return upstream?.isDirect === true || tree.switched === true || star === undefined || star.outgoingInterfaces.size === 0 || star.incomingInterface !== tree.incomingInterface || star.upstreamNeighborIp === tree.upstreamNeighborIp;
  }

  private reroute(tree: PimMroutEntry, upstream: PimUpstream): void {
    if (tree.joined) this.send(tree, { prunedSources: [tree.sourceAddress!] });
    Object.assign(tree, { incomingInterface: upstream.iface, upstreamNeighborIp: upstream.neighborIp, joined: false, onSourceTree: false });
    this.follow(tree);
    this.settle(tree);
  }

  private reachedSourceTree(tree: PimMroutEntry, star: PimMroutEntry | undefined): void {
    tree.onSourceTree = true;
    this.asserts.reconsider(tree.groupAddress);
    if (star?.upstreamNeighborIp == null || star.incomingInterface === null || !this.leavesSharedTree(tree, star)) return;
    this.ports.joinPrune(star.incomingInterface, {
      upstreamNeighborIp: star.upstreamNeighborIp, holdtimeSec: this.ports.config().joinPruneHoldtimeSec,
      groups: [{ groupAddress: tree.groupAddress, joinedSources: [], prunedSources: [], prunedOnSharedTree: [tree.sourceAddress!], joinStarG: false, pruneStarG: false }],
    });
  }

  private announce(tree: PimMroutEntry, packet: IPv4Packet): boolean {
    const rendezvousPoint = this.ports.rendezvousPointOf(tree.groupAddress);
    if (rendezvousPoint === null || this.ports.isLocal(rendezvousPoint)) return false;
    if (tree.registerSuppressedUntilMs !== undefined && this.ports.now() < tree.registerSuppressedUntilMs) return false;
    tree.registerSuppressedUntilMs = undefined;
    tree.registering = true;
    this.register(rendezvousPoint, tree, packet);
    return true;
  }

  private register(rendezvousPoint: string, tree: PimMroutEntry, packet?: IPv4Packet): void {
    this.ports.register(rendezvousPoint, { isNull: packet === undefined, source: tree.sourceAddress!, group: tree.groupAddress, packet, ...(this.oldRegisterChecksum ? { wholeChecksum: true } : {}) });
  }

  stopped(group: string, source: string): void {
    const tree = this.entry(group, source);
    if (tree?.registering !== true) return;
    tree.registerSuppressedUntilMs = this.ports.now() + REGISTER_SUPPRESSION_MS;
    tree.probed = false;
  }

  registered(senderIp: string, { group, source, packet, isNull }: PimRegisterBody): void {
    const rendezvousPoint = this.ports.rendezvousPointOf(group);
    const upstream = this.towards(group, source);
    if (rendezvousPoint === null || !this.ports.isLocal(rendezvousPoint) || upstream === null || this.admitsRegister?.(source, group) === false) {
      this.ports.registerStop(senderIp, group, source);
      return;
    }
    const tree = this.ensure(group, source, upstream);
    tree.lastDataMs = this.ports.now();
    const wasNative = tree.onSourceTree;
    if (!wasNative && !isNull && packet !== undefined) {
      const sentOn = this.copy(packet, [...tree.outgoingInterfaces], upstream.iface);
      if (sentOn.length > 0) tree.traffic.forwarded(packet.totalLength, sentOn);
    }
    this.settle(tree);
    if (wasNative || tree.outgoingInterfaces.size === 0) this.ports.registerStop(senderIp, group, source);
  }

  private considerSourceTree(star: PimMroutEntry, inPort: string, packet: IPv4Packet, upstream: PimUpstream | null): void {
    const { groupAddress } = star;
    const members = [...star.members].some((iface) => star.outgoingInterfaces.has(iface));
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
    this.asserts.tick();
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
    if (rendezvousPoint !== null) this.register(rendezvousPoint, tree);
  }

  private age(entry: PimMroutEntry, now: number): void {
    let changed = false;
    for (const [iface, untilMs] of entry.downstream) {
      if (untilMs > now) continue;
      entry.downstream.delete(iface);
      changed = true;
    }
    for (const held of entry.prunedSources.values()) for (const [iface, untilMs] of held) if (untilMs <= now) { held.delete(iface); changed = true; }
    if (!changed) return;
    if (entry.sourceAddress === null) { this.ports.sharedTreeReviewed(entry); return; }
    this.follow(entry);
    this.settle(entry);
  }
}
