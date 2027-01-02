import { ipToUint32 } from '../core/ip';
import { ANY_SOURCE, ASSERT_INFINITE_METRIC, ASSERT_INFINITE_PREFERENCE, type PimAssertBody } from './types';

const ASSERT_TIME_MS = 180_000;
const ASSERT_OVERRIDE_INTERVAL_MS = 3_000;
const DUPLICATE_ANSWER_MS = 1_000;

export interface RouteMetric { readonly preference: number; readonly metric: number }

interface AssertMetric extends RouteMetric { readonly onSharedTree: boolean; readonly address: string }

interface AssertState {
  readonly group: string;
  readonly source: string | null;
  readonly iface: string;
  readonly wasUpstream: boolean;
  won: boolean;
  winner: AssertMetric;
  dueMs: number;
  sentMs: number;
}

export interface AssertPorts {
  now(): number;
  addressOn(iface: string): string | undefined;
  routeMetric(address: string): RouteMetric;
  rendezvousPointOf(group: string): string | null;
  upstreamInterface(group: string, source: string | null): string | null;
  couldAssert(group: string, source: string | null, iface: string): boolean;
  tracks(group: string, source: string | null, iface: string): boolean;
  send(iface: string, body: PimAssertBody): void;
  changed(group: string, source: string | null, iface: string): void;
}

const keyOf = (group: string, source: string | null, iface: string): string => `${source ?? '*'}|${group}|${iface}`;

function isBetter(one: AssertMetric, other: AssertMetric): boolean {
  if (one.onSharedTree !== other.onSharedTree) return other.onSharedTree;
  if (one.preference !== other.preference) return one.preference < other.preference;
  if (one.metric !== other.metric) return one.metric < other.metric;
  return ipToUint32(one.address) > ipToUint32(other.address);
}

export class AssertElection {
  private readonly states = new Map<string, AssertState>();

  constructor(private readonly ports: AssertPorts) {}

  private held(group: string, source: string | null, iface: string): AssertState | undefined { return this.states.get(keyOf(group, source, iface)); }

  won(group: string, source: string | null, iface: string): boolean { return this.held(group, source, iface)?.won === true; }

  winnerOver(group: string, source: string | null, iface: string): string | undefined {
    const held = this.held(group, source, iface);
    return held === undefined || held.won ? undefined : held.winner.address;
  }

  private metricOf(group: string, source: string | null, iface: string): AssertMetric | undefined {
    const address = this.ports.addressOn(iface);
    if (address === undefined) return undefined;
    if (source !== null && this.ports.couldAssert(group, source, iface)) return { onSharedTree: false, ...this.ports.routeMetric(source), address };
    const rendezvousPoint = this.ports.rendezvousPointOf(group);
    if (rendezvousPoint === null || !this.ports.couldAssert(group, null, iface)) return undefined;
    return { onSharedTree: true, ...this.ports.routeMetric(rendezvousPoint), address };
  }

  duplicated(group: string, source: string, iface: string, onSourceTree: boolean): void {
    const machine = onSourceTree ? source : null;
    const held = this.held(group, machine, iface);
    if (held === undefined) {
      if (this.ports.addressOn(iface) !== undefined && this.ports.couldAssert(group, machine, iface)) this.win(group, machine, iface, source);
    } else if (held.won && this.ports.now() - held.sentMs >= DUPLICATE_ANSWER_MS) this.assertAgain(held, source);
  }

  received(iface: string, sender: string, body: PimAssertBody): void {
    const { group } = body;
    const source = body.source === ANY_SOURCE ? null : body.source;
    if (source !== null && (this.step(group, source, iface, sender, body) || this.held(group, source, iface) !== undefined)) return;
    this.step(group, null, iface, sender, body);
  }

  private step(group: string, source: string | null, iface: string, sender: string, body: PimAssertBody): boolean {
    const heard: AssertMetric = { onSharedTree: body.onSharedTree, preference: body.preference, metric: body.metric, address: sender };
    const cancelled = body.preference === ASSERT_INFINITE_PREFERENCE && body.metric === ASSERT_INFINITE_METRIC;
    const mine = this.metricOf(group, source, iface);
    const inferior = mine !== undefined && isBetter(mine, heard);
    const acceptable = !cancelled && (mine === undefined || isBetter(heard, mine));
    const ofThisTree = heard.onSharedTree === (source === null);
    const held = this.held(group, source, iface);
    if (held === undefined) {
      if (this.ports.couldAssert(group, source, iface) && (source === null ? heard.onSharedTree && inferior : heard.onSharedTree || inferior)) return this.win(group, source, iface, source);
      return ofThisTree && acceptable && this.ports.tracks(group, source, iface) && this.lose(group, source, iface, heard);
    }
    if (held.won) {
      if (!cancelled && isBetter(heard, mine ?? held.winner)) return this.lose(group, source, iface, heard);
      this.assertAgain(held, source);
      return false;
    }
    const fromWinner = heard.address === held.winner.address;
    if (ofThisTree && !cancelled && (isBetter(heard, held.winner) || (fromWinner && acceptable))) { this.lose(group, source, iface, heard); return false; }
    return fromWinner && (inferior || cancelled) && this.forget(held);
  }

  private win(group: string, source: string | null, iface: string, mentioned: string | null): boolean {
    const winner = this.metricOf(group, source, iface);
    if (winner === undefined) return false;
    const held: AssertState = { group, source, iface, wasUpstream: false, won: true, winner, dueMs: 0, sentMs: 0 };
    this.states.set(keyOf(group, source, iface), held);
    this.ports.changed(group, source, iface);
    this.assertAgain(held, mentioned);
    return true;
  }

  private assertAgain(held: AssertState, mentioned: string | null): void {
    const { group, source, iface } = held;
    held.winner = this.metricOf(group, source, iface) ?? held.winner;
    held.sentMs = this.ports.now();
    held.dueMs = held.sentMs + ASSERT_TIME_MS - ASSERT_OVERRIDE_INTERVAL_MS;
    const { onSharedTree, preference, metric } = held.winner;
    this.ports.send(iface, { group, source: mentioned ?? ANY_SOURCE, onSharedTree, preference, metric });
  }

  private lose(group: string, source: string | null, iface: string, winner: AssertMetric): boolean {
    this.states.set(keyOf(group, source, iface), {
      group, source, iface, wasUpstream: this.ports.upstreamInterface(group, source) === iface, won: false, winner, dueMs: this.ports.now() + ASSERT_TIME_MS, sentMs: 0,
    });
    this.ports.changed(group, source, iface);
    return true;
  }

  private forget({ group, source, iface }: AssertState): boolean {
    this.states.delete(keyOf(group, source, iface));
    this.ports.changed(group, source, iface);
    return true;
  }

  joined(group: string, source: string | null, iface: string): void {
    const held = this.held(group, source, iface);
    if (held?.won === false) this.forget(held);
  }

  neighborLost(iface: string, address: string): void {
    for (const held of [...this.states.values()]) if (!held.won && held.iface === iface && held.winner.address === address) this.forget(held);
  }

  interfaceLeft(iface: string): void {
    for (const held of [...this.states.values()]) if (held.iface === iface) this.forget(held);
  }

  reconsider(group?: string): void {
    for (const held of [...this.states.values()]) if ((group === undefined || held.group === group) && this.states.get(keyOf(held.group, held.source, held.iface)) === held) this.review(held);
  }

  private review(held: AssertState): void {
    const { group, source, iface } = held;
    if (held.won) {
      if (this.ports.couldAssert(group, source, iface)) return;
      this.forget(held);
      this.ports.send(iface, { group, source: source ?? ANY_SOURCE, onSharedTree: true, preference: ASSERT_INFINITE_PREFERENCE, metric: ASSERT_INFINITE_METRIC });
      return;
    }
    const mine = this.metricOf(group, source, iface);
    const movedAway = held.wasUpstream && this.ports.upstreamInterface(group, source) !== iface;
    if (movedAway || !this.ports.tracks(group, source, iface) || (mine !== undefined && isBetter(mine, held.winner))) this.forget(held);
  }

  tick(): void {
    if (this.states.size === 0) return;
    this.reconsider();
    const now = this.ports.now();
    for (const held of [...this.states.values()]) {
      if (now < held.dueMs) continue;
      if (held.won) this.assertAgain(held, held.source);
      else this.forget(held);
    }
  }
}
