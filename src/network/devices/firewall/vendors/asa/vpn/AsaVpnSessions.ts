import type { IPSecEngine } from '../../../../../ipsec/IPSecEngine';
import type { IkeSaView, IpsecSaView } from '../../../../../ipsec/views/IpsecReadModel';
import type { RemoteClient } from './AsaRemoteAccess';
import type { IkeVersion } from './AsaVpnConfiguration';

export type AsaTunnelKind = 'IKEv1' | 'IKEv2' | 'IPsec' | 'IPsecOverNatT';

export interface AsaVpnSession {
  readonly index: number;
  readonly peer: string;
  readonly group: string;
  readonly startedMs: number;
  readonly ike: IkeSaView;
  readonly children: readonly IpsecSaView[];
  readonly client?: RemoteClient;
}

interface Tally { cumulative: number; peak: number }

export interface AsaVpnSessionsHost {
  engine(): IPSecEngine;
  now(): number;
  groupOf(peer: string): string;
  clientOf(peer: string): RemoteClient | undefined;
}

const TUNNEL_KINDS: readonly AsaTunnelKind[] = ['IKEv1', 'IKEv2', 'IPsec', 'IPsecOverNatT'];

export class AsaVpnSessions {
  private readonly indexes = new Map<string, number>();
  private lastIndex = 0;
  readonly sessionTally: Readonly<Record<IkeVersion, Tally>> = { 1: { cumulative: 0, peak: 0 }, 2: { cumulative: 0, peak: 0 } };
  readonly remoteTally: Readonly<Record<IkeVersion, Tally>> = { 1: { cumulative: 0, peak: 0 }, 2: { cumulative: 0, peak: 0 } };
  readonly tunnelTally = Object.fromEntries(TUNNEL_KINDS.map((kind) => [kind, { cumulative: 0, peak: 0 }])) as Record<AsaTunnelKind, Tally>;
  overallPeak = 0;

  constructor(private readonly host: AsaVpnSessionsHost) {}

  opened(peer: string, version: IkeVersion): void {
    if (this.indexes.has(peer)) return;
    this.indexes.set(peer, ++this.lastIndex);
    this.tallyOf(peer)[version].cumulative++;
    this.tunnelTally[version === 1 ? 'IKEv1' : 'IKEv2'].cumulative++;
    this.notePeaks();
  }

  protects(peer: string): void {
    const translated = this.host.engine().ipsecSecurityAssociations(peer).some(({ sa }) => sa.natT);
    this.tunnelTally[translated ? 'IPsecOverNatT' : 'IPsec'].cumulative++;
    this.notePeaks();
  }

  indexTaken(index: number): void { this.lastIndex = Math.max(this.lastIndex, index); }

  nextIndex(): number { return ++this.lastIndex; }

  closed(peer: string, reason: string): void { if (reason !== 'replaced') this.indexes.delete(peer); }

  readonly sslTally: Tally = { cumulative: 0, peak: 0 };

  readonly dtlsTally: Tally = { cumulative: 0, peak: 0 };

  noteDtls(active: number): void { this.dtlsTally.cumulative++; this.dtlsTally.peak = Math.max(this.dtlsTally.peak, active); }

  readonly clientlessTally: Tally = { cumulative: 0, peak: 0 };

  noteClientless(active: number): void { this.clientlessTally.cumulative++; this.clientlessTally.peak = Math.max(this.clientlessTally.peak, active); }

  noteSsl(active: number): void { this.sslTally.cumulative++; this.sslTally.peak = Math.max(this.sslTally.peak, active); }

  forget(): void { this.indexes.clear(); }

  private notePeaks(): void {
    const sessions = this.all();
    this.overallPeak = Math.max(this.overallPeak, sessions.length);
    for (const version of [1, 2] as const) {
      this.sessionTally[version].peak = Math.max(this.sessionTally[version].peak, this.active(version, 'l2l'));
      this.remoteTally[version].peak = Math.max(this.remoteTally[version].peak, this.active(version, 'remote'));
    }
    for (const kind of TUNNEL_KINDS) this.tunnelTally[kind].peak = Math.max(this.tunnelTally[kind].peak, this.activeTunnels(kind));
  }

  active(version: IkeVersion, kind?: 'l2l' | 'remote'): number {
    return this.all().filter(({ ike, client }) => ike.version === version && (kind === undefined || (kind === 'remote') === (client !== undefined))).length;
  }

  private tallyOf(peer: string): Readonly<Record<IkeVersion, Tally>> { return this.host.clientOf(peer) === undefined ? this.sessionTally : this.remoteTally; }

  activeTunnels(kind: AsaTunnelKind): number {
    const sessions = this.all();
    if (kind === 'IKEv1' || kind === 'IKEv2') return this.active(kind === 'IKEv1' ? 1 : 2);
    return sessions.flatMap(({ children }) => children).filter(({ sa }) => sa.natT === (kind === 'IPsecOverNatT')).length;
  }

  all(): readonly AsaVpnSession[] {
    const engine = this.host.engine();
    return engine.ikeSecurityAssociations().filter(({ established }) => established).map((ike) => ({
      index: this.indexes.get(ike.remoteAddress) ?? 0, peer: ike.remoteAddress, group: this.host.groupOf(ike.remoteAddress), client: this.host.clientOf(ike.remoteAddress),
      startedMs: engine.sessionStartedMs(ike.remoteAddress) ?? ike.establishedAtMs, ike, children: engine.ipsecSecurityAssociations(ike.remoteAddress),
    }));
  }
}
