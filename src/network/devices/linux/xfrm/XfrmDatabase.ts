import { IP_PROTO_UDP } from '../../../core/types';
import type { ESPPacket, IPAddress, IPv4Packet, UDPPacket } from '../../../core/types';
import { espInUdp } from '../../../ipsec/EspInUdp';
import { IPSecEngine } from '../../../ipsec/IPSecEngine';
import type { SACryptoKeys } from '../../../ipsec/IPSecTypes';
import { StaticSaCarrier } from './StaticSaCarrier';
import {
  ANY_SELECTOR, sameSelector, selectorMatches, type XfrmDirection, type XfrmLimits, type XfrmPolicy, type XfrmSealed, type XfrmState, type XfrmTemplate,
} from './XfrmTypes';

const INDEX_STEP = 8;
const ACQUIRE_EXPIRES_MS = 165_000;
const DIRECTION_INDEX: Readonly<Record<XfrmDirection, number>> = Object.freeze({ in: 0, out: 1, fwd: 2 });

export type XfrmFault = 'EEXIST' | 'ESRCH' | 'ENOENT' | 'EINVAL';

export type XfrmEvent =
  | { readonly kind: 'state-added' | 'state-updated' | 'state-deleted' | 'state-expired'; readonly state: XfrmState }
  | { readonly kind: 'policy-added' | 'policy-updated' | 'policy-deleted' | 'policy-expired'; readonly policy: XfrmPolicy }
  | { readonly kind: 'state-flushed' | 'policy-flushed' }
  | { readonly kind: 'acquire'; readonly policy: XfrmPolicy; readonly template: XfrmTemplate; readonly packet: IPv4Packet; readonly device: string };

export interface XfrmKeyManager {
  acquire(policy: XfrmPolicy, packet: IPv4Packet): void;
}

export interface XfrmDatabaseHost {
  nowMs(): number;
  staticEngine(): IPSecEngine;
}

export interface XfrmDecapsulated {
  readonly packet: IPv4Packet;
  readonly state: XfrmState;
}

export interface StaticStateRequest extends Omit<XfrmState, 'carrier'> {
  readonly keys: SACryptoKeys;
  readonly inboundSequence: number;
  readonly outboundSequence: number;
}

export type XfrmPolicyRequest = Omit<XfrmPolicy, 'index'> & { readonly index?: number };

interface Expiring {
  readonly addedAtMs: number;
  usedAtMs: number | null;
}

function isUnset(address: IPAddress): boolean {
  return address.toUint32() === 0;
}

function lifetimeElapsed(limits: XfrmLimits, age: Expiring, nowMs: number): boolean {
  const added = limits.hardAddSeconds > 0 && nowMs - age.addedAtMs >= limits.hardAddSeconds * 1000;
  const used = limits.hardUseSeconds > 0 && age.usedAtMs !== null && nowMs - age.usedAtMs >= limits.hardUseSeconds * 1000;
  return added || used;
}

export class XfrmDatabase {
  private readonly stateAges = new Map<XfrmState, Expiring>();
  private readonly policyAges = new Map<XfrmPolicy, Expiring>();
  private stateList: XfrmState[] = [];
  private policyList: XfrmPolicy[] = [];
  private lookupOrder: XfrmPolicy[] = [];
  private indexGenerator = 0;
  private keyManager: XfrmKeyManager | null = null;
  private espLoaded = false;
  private readonly larvalUntilMs = new Map<number, number>();
  private readonly bypassedPorts = new Set<number>();
  private readonly transformed = new WeakSet<IPv4Packet>();
  private readonly listeners = new Set<(event: XfrmEvent) => void>();

  constructor(private readonly host: XfrmDatabaseHost) {}

  subscribe(listener: (event: XfrmEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private announce(event: XfrmEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  register(manager: XfrmKeyManager | null): void {
    this.keyManager = manager;
    this.larvalUntilMs.clear();
    if (manager !== null) this.espLoaded = true;
  }

  get active(): boolean {
    return this.policyList.length > 0 || this.stateList.length > 0;
  }

  states(): readonly XfrmState[] {
    this.expire();
    return this.stateList;
  }

  policies(): readonly XfrmPolicy[] {
    this.expire();
    return this.policyList;
  }

  addedAtMs(entry: XfrmState | XfrmPolicy): number {
    return (this.stateAges.get(entry as XfrmState) ?? this.policyAges.get(entry as XfrmPolicy))?.addedAtMs ?? 0;
  }

  policyUsedAtMs(policy: XfrmPolicy): number | null {
    return this.policyAges.get(policy)?.usedAtMs ?? null;
  }

  addState(state: XfrmState): XfrmFault | null {
    if (this.findState(state.destination, state.spi) !== undefined) return 'EEXIST';
    this.insertState(state);
    this.announce({ kind: 'state-added', state });
    return null;
  }

  addStaticState(request: StaticStateRequest, update: boolean): XfrmFault | null {
    this.expire();
    const existing = this.findState(request.destination, request.spi);
    if (update && existing === undefined) return 'ESRCH';
    if (!update && existing !== undefined) return 'EEXIST';
    if (existing !== undefined) this.dropState(existing);
    const { keys, inboundSequence, outboundSequence, ...state } = request;
    const digest = request.algorithms.find(algorithm => algorithm.kind === 'auth-trunc');
    const added: XfrmState = {
      ...state,
      carrier: new StaticSaCarrier(this.host.staticEngine(), {
        source: request.source, destination: request.destination, spi: request.spi, mode: request.mode, keys,
        truncationBits: digest?.kind === 'auth-trunc' ? digest.truncationBits : null,
        replayWindow: request.replayWindow, extendedSequence: request.flags.has('esn'),
        inboundSequence, outboundSequence, encapsulation: request.encapsulation,
      }),
    };
    this.insertState(added);
    this.announce({ kind: update ? 'state-updated' : 'state-added', state: added });
    return null;
  }

  private insertState(state: XfrmState): void {
    this.larvalUntilMs.delete(state.reqid);
    this.espLoaded = true;
    this.stateList = [state, ...this.stateList];
    this.stateAges.set(state, { addedAtMs: this.host.nowMs(), usedAtMs: null });
  }

  private dropState(state: XfrmState): void {
    this.stateList = this.stateList.filter(candidate => candidate !== state);
    this.stateAges.delete(state);
    state.carrier.release?.();
  }

  findState(destination: IPAddress, spi: number): XfrmState | undefined {
    return this.stateList.find(state => state.spi === spi && state.destination.equals(destination));
  }

  deleteState(state: XfrmState): void {
    if (!this.stateList.includes(state)) return;
    this.dropState(state);
    this.announce({ kind: 'state-deleted', state });
  }

  flushStates(): void {
    const flushed = this.stateList.length > 0;
    for (const state of this.stateList) this.dropState(state);
    if (flushed) this.announce({ kind: 'state-flushed' });
  }

  addPolicy(request: XfrmPolicyRequest, update: boolean): XfrmPolicy | XfrmFault {
    this.expire();
    const replaced = request.socket ? undefined : this.findPolicy(request.direction, request.selector);
    if (replaced !== undefined && !update) return 'EEXIST';
    const policy: XfrmPolicy = { ...request, index: replaced?.index ?? (request.index || this.nextIndex(request.direction)) };
    if (replaced !== undefined) this.dropPolicy(replaced);
    this.policyList = [policy, ...this.policyList];
    this.policyAges.set(policy, { addedAtMs: this.host.nowMs(), usedAtMs: null });
    if (!policy.socket) {
      const position = this.lookupOrder.findIndex(candidate => candidate.priority > policy.priority);
      this.lookupOrder.splice(position === -1 ? this.lookupOrder.length : position, 0, policy);
      this.announce({ kind: replaced === undefined ? 'policy-added' : 'policy-updated', policy });
    }
    return policy;
  }

  private nextIndex(direction: XfrmDirection): number {
    const index = this.indexGenerator | DIRECTION_INDEX[direction];
    this.indexGenerator += INDEX_STEP;
    return index === 0 ? INDEX_STEP : index;
  }

  private dropPolicy(policy: XfrmPolicy): void {
    this.policyList = this.policyList.filter(candidate => candidate !== policy);
    this.lookupOrder = this.lookupOrder.filter(candidate => candidate !== policy);
    this.policyAges.delete(policy);
  }

  findPolicy(direction: XfrmDirection, selector: XfrmPolicy['selector']): XfrmPolicy | undefined {
    return this.policyList.find(policy => !policy.socket && policy.direction === direction && sameSelector(policy.selector, selector));
  }

  deletePolicy(policy: XfrmPolicy): void {
    if (!this.policyList.includes(policy)) return;
    this.dropPolicy(policy);
    if (!policy.socket) this.announce({ kind: 'policy-deleted', policy });
  }

  flushPolicies(): void {
    const flushed = this.lookupOrder.length > 0;
    for (const policy of [...this.lookupOrder]) this.dropPolicy(policy);
    if (flushed) this.announce({ kind: 'policy-flushed' });
  }

  bypassSockets(ports: readonly number[]): void {
    for (const port of ports) this.bypassedPorts.add(port);
    for (const family of ['inet6', 'inet'] as const) {
      for (const direction of ports.flatMap(() => ['out', 'in'] as const)) {
        this.addPolicy({
          direction, socket: true, selector: ANY_SELECTOR, selectorFamily: family, action: 'allow', priority: 0,
          flags: { localOk: false, icmp: false }, templates: [], index: 0,
          limits: {
            softBytes: 0, hardBytes: 0, softPackets: 0, hardPackets: 0,
            softAddSeconds: 0, hardAddSeconds: 0, softUseSeconds: 0, hardUseSeconds: 0,
          },
        }, false);
      }
    }
  }

  releaseSockets(): void {
    this.bypassedPorts.clear();
    for (const policy of this.policyList.filter(candidate => candidate.socket)) this.dropPolicy(policy);
  }

  private bypasses(packet: IPv4Packet, port: 'sourcePort' | 'destinationPort'): boolean {
    if (this.transformed.has(packet)) return true;
    if (packet.protocol !== IP_PROTO_UDP) return false;
    const udp = packet.payload as UDPPacket | undefined;
    return udp?.[port] !== undefined && this.bypassedPorts.has(udp[port]);
  }

  private lookup(direction: XfrmDirection, packet: IPv4Packet, device: string | null): XfrmPolicy | null {
    const policy = this.lookupOrder.find(candidate => candidate.direction === direction
      && selectorMatches(candidate.selector, packet, device));
    if (policy === undefined) return null;
    const age = this.policyAges.get(policy);
    if (age !== undefined && age.usedAtMs === null) age.usedAtMs = this.host.nowMs();
    return policy;
  }

  outputPolicy(packet: IPv4Packet, device: string): XfrmPolicy | null {
    if (this.lookupOrder.length === 0 || this.bypasses(packet, 'sourcePort')) return null;
    this.expire();
    return this.lookup('out', packet, device);
  }

  pathMtu(packet: IPv4Packet, device: string): number {
    const templates = this.outputPolicy(packet, device)?.templates ?? [];
    return Math.min(...templates.map((template) => this.stateFor(template, packet, device)?.carrier.innerMtu() ?? Infinity));
  }

  output(packet: IPv4Packet, device: string): XfrmSealed | null {
    const policy = this.outputPolicy(packet, device);
    if (policy === null || (policy.action === 'allow' && policy.templates.length === 0)) return null;
    if (policy.action === 'block') return { packets: [], pathMtu: null };
    let carried: readonly IPv4Packet[] = [packet];
    let sealed = false;
    for (const template of policy.templates) {
      const state = this.stateFor(template, packet, device);
      if (state === undefined) {
        if (template.optional) continue;
        this.acquire(policy, template, packet, device);
        return { packets: [], pathMtu: null };
      }
      const next: IPv4Packet[] = [];
      for (const piece of carried) {
        const outcome = state.carrier.seal(piece);
        if (outcome.packets.length === 0) return outcome;
        next.push(...outcome.packets);
      }
      this.touch(state);
      carried = next;
      sealed = true;
    }
    if (!sealed) return null;
    for (const outer of carried) this.transformed.add(outer);
    return { packets: carried, pathMtu: null };
  }

  private acquire(policy: XfrmPolicy, template: XfrmTemplate, packet: IPv4Packet, device: string): void {
    const nowMs = this.host.nowMs();
    const larval = this.larvalUntilMs.get(template.reqid);
    if (larval !== undefined && nowMs < larval) return;
    this.announce({ kind: 'acquire', policy, template, packet, device });
    if (this.keyManager === null) return;
    this.larvalUntilMs.set(template.reqid, nowMs + ACQUIRE_EXPIRES_MS);
    this.keyManager.acquire(policy, packet);
  }

  bundleFor(packet: IPv4Packet, device: string): readonly XfrmState[] {
    const policy = this.outputPolicy(packet, device);
    if (policy === null || policy.action === 'block') return [];
    return policy.templates.flatMap(template => this.stateFor(template, packet, device) ?? []);
  }

  private touch(state: XfrmState): void {
    const age = this.stateAges.get(state);
    if (age !== undefined && age.usedAtMs === null) age.usedAtMs = this.host.nowMs();
  }

  private stateFor(template: XfrmTemplate, packet: IPv4Packet, device: string): XfrmState | undefined {
    const tunnelled = template.mode === 'tunnel';
    const destination = tunnelled || !isUnset(template.destination) ? template.destination : packet.destinationIP;
    const source = isUnset(template.source) ? null : template.source;
    return this.stateList.find(state => state.mode === template.mode && state.reqid === template.reqid
      && (template.spi === 0 || state.spi === template.spi)
      && state.destination.equals(destination)
      && (source === null ? tunnelled || state.source.equals(packet.sourceIP) || isUnset(state.source) : state.source.equals(source))
      && (!state.selector.specified || selectorMatches(state.selector, packet, device)));
  }

  encapsulatedEsp(packet: IPv4Packet): IPv4Packet | null {
    const carried = espInUdp(packet);
    if (carried === null || !this.bypassedPorts.has((packet.payload as UDPPacket).destinationPort)) return null;
    const state = this.findState(packet.destinationIP, (carried.payload as ESPPacket).spi);
    return state === undefined || state.encapsulation === null ? null : carried;
  }

  input(outer: IPv4Packet): XfrmDecapsulated | null | undefined {
    if (!this.espLoaded) return undefined;
    this.expire();
    const esp = outer.payload as ESPPacket;
    const state = esp?.type === 'esp' ? this.findState(outer.destinationIP, esp.spi) : undefined;
    if (state === undefined) return null;
    const packet = state.carrier.open(outer);
    if (packet === null) return null;
    this.touch(state);
    return { packet, state };
  }

  permits(direction: 'in' | 'fwd', packet: IPv4Packet, path: readonly XfrmState[], device: string): boolean {
    if (path.length === 0 && this.lookupOrder.length === 0) return true;
    if (direction === 'in' && this.bypasses(packet, 'destinationPort')) return true;
    if (path.some(state => state.selector.specified && !selectorMatches(state.selector, packet, device))) return false;
    this.expire();
    const policy = this.lookup(direction, packet, device);
    if (policy === null) return path.every(state => state.mode === 'transport');
    if (policy.action === 'block') return false;
    let reached = 0;
    for (const template of [...policy.templates].reverse()) {
      if (template.optional && template.mode === 'transport') continue;
      const next = this.satisfiedAt(template, path, reached);
      if (next === null) {
        if (template.optional && path.length === reached) continue;
        return false;
      }
      reached = next;
    }
    return path.slice(reached).every(state => state.mode === 'transport');
  }

  private satisfiedAt(template: XfrmTemplate, path: readonly XfrmState[], from: number): number | null {
    for (let index = from; index < path.length; index++) {
      if (this.satisfies(template, path[index])) return index + 1;
      if (path[index].mode !== 'transport') return null;
    }
    return null;
  }

  private satisfies(template: XfrmTemplate, state: XfrmState): boolean {
    if (template.mode !== state.mode) return false;
    if (template.spi !== 0 && template.spi !== state.spi) return false;
    if (template.reqid !== 0 && template.reqid !== state.reqid) return false;
    if (template.mode === 'transport') return true;
    return template.destination.equals(state.destination) && (isUnset(template.source) || template.source.equals(state.source));
  }

  private expire(): void {
    const nowMs = this.host.nowMs();
    for (const state of this.stateList) {
      const age = this.stateAges.get(state);
      if (age === undefined) continue;
      const { limits } = state;
      const counted = limits.hardBytes === Infinity && limits.hardPackets === Infinity ? null : state.carrier.counters();
      const spent = counted !== null && (counted.bytes >= limits.hardBytes || counted.packets >= limits.hardPackets);
      if (!spent && !lifetimeElapsed(limits, age, nowMs)) continue;
      this.dropState(state);
      this.announce({ kind: 'state-expired', state });
    }
    for (const policy of this.lookupOrder) {
      const age = this.policyAges.get(policy);
      if (age === undefined || !lifetimeElapsed(policy.limits, age, nowMs)) continue;
      this.dropPolicy(policy);
      this.announce({ kind: 'policy-expired', policy });
    }
  }
}

