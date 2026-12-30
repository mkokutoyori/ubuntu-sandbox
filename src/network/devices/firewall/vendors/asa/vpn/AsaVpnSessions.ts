import type { IPSecEngine } from '../../../../../ipsec/IPSecEngine';
import type { IkeSaView, IpsecSaView } from '../../../../../ipsec/views/IpsecReadModel';
import type { AsaVpnConfiguration, IkeVersion } from './AsaVpnConfiguration';

export type AsaTunnelKind = 'IKEv1' | 'IKEv2' | 'IPsec' | 'IPsecOverNatT';

export interface AsaVpnSession {
  readonly index: number;
  readonly peer: string;
  readonly group: string;
  readonly startedMs: number;
  readonly ike: IkeSaView;
  readonly children: readonly IpsecSaView[];
}

interface Tally { cumulative: number; peak: number }

export interface AsaVpnSessionsHost {
  engine(): IPSecEngine;
  now(): number;
  configuration(): AsaVpnConfiguration;
}

const TUNNEL_KINDS: readonly AsaTunnelKind[] = ['IKEv1', 'IKEv2', 'IPsec', 'IPsecOverNatT'];

export class AsaVpnSessions {
  private readonly indexes = new Map<string, number>();
  private lastIndex = 0;
  readonly sessionTally: Readonly<Record<IkeVersion, Tally>> = { 1: { cumulative: 0, peak: 0 }, 2: { cumulative: 0, peak: 0 } };
  readonly tunnelTally = Object.fromEntries(TUNNEL_KINDS.map((kind) => [kind, { cumulative: 0, peak: 0 }])) as Record<AsaTunnelKind, Tally>;
  overallPeak = 0;

  constructor(private readonly host: AsaVpnSessionsHost) {}

  opened(peer: string, version: IkeVersion): void {
    if (this.indexes.has(peer)) return;
    this.indexes.set(peer, ++this.lastIndex);
    this.sessionTally[version].cumulative++;
    this.tunnelTally[version === 1 ? 'IKEv1' : 'IKEv2'].cumulative++;
    this.notePeaks();
  }

  protects(peer: string): void {
    const translated = this.host.engine().ipsecSecurityAssociations(peer).some(({ sa }) => sa.natT);
    this.tunnelTally[translated ? 'IPsecOverNatT' : 'IPsec'].cumulative++;
    this.notePeaks();
  }

  closed(peer: string, reason: string): void { if (reason !== 'replaced') this.indexes.delete(peer); }

  private notePeaks(): void {
    const sessions = this.all();
    this.overallPeak = Math.max(this.overallPeak, sessions.length);
    for (const version of [1, 2] as const) this.sessionTally[version].peak = Math.max(this.sessionTally[version].peak, this.active(version));
    for (const kind of TUNNEL_KINDS) this.tunnelTally[kind].peak = Math.max(this.tunnelTally[kind].peak, this.activeTunnels(kind));
  }

  active(version: IkeVersion): number { return this.all().filter(({ ike }) => ike.version === version).length; }

  activeTunnels(kind: AsaTunnelKind): number {
    const sessions = this.all();
    if (kind === 'IKEv1' || kind === 'IKEv2') return this.active(kind === 'IKEv1' ? 1 : 2);
    return sessions.flatMap(({ children }) => children).filter(({ sa }) => sa.natT === (kind === 'IPsecOverNatT')).length;
  }

  all(): readonly AsaVpnSession[] {
    const engine = this.host.engine();
    return engine.ikeSecurityAssociations().filter(({ established }) => established).map((ike) => ({
      index: this.indexes.get(ike.remoteAddress) ?? 0, peer: ike.remoteAddress, group: this.host.configuration().groupNameServing(ike.remoteAddress),
      startedMs: engine.sessionStartedMs(ike.remoteAddress) ?? ike.establishedAtMs, ike, children: engine.ipsecSecurityAssociations(ike.remoteAddress),
    }));
  }
}
