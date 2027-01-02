import type { IpsecChildSaInstalledPayload, IpsecIkeSaInstalledPayload } from '../../../../../ipsec/events';
import type { SnmpNotification } from '../../../../../snmp/SnmpNotification';
import { ikeTunnelNotification, ipsecTunnelStarted, ipsecTunnelStopped } from './AsaSnmpNotifications';

const IKEV2 = 2;

export interface AsaTunnelSources {
  now(): number;
  localAddressToward(peer: string): string;
  selectorsOf(peer: string, spiInbound: number): string | undefined;
  raise(trap: string, notification: SnmpNotification): void;
}

interface Exchange { readonly index: number; readonly sinceMs: number }
interface Protection extends Exchange { spiInbound: number }

export class AsaSnmpTunnels {
  private readonly exchanges = new Map<string, Exchange>();
  private readonly protections = new Map<string, Protection>();
  private lastExchange = 0;
  private lastProtection = 0;

  constructor(private readonly sources: AsaTunnelSources) {}

  exchangeInstalled({ peerIp, version, lifetimeSec }: IpsecIkeSaInstalledPayload): void {
    if (version !== IKEV2 || this.exchanges.has(peerIp)) return;
    const exchange = { index: ++this.lastExchange, sinceMs: this.sources.now() };
    this.exchanges.set(peerIp, exchange);
    this.sources.raise('ikev2 start', ikeTunnelNotification({ up: true, index: exchange.index, local: this.sources.localAddressToward(peerIp), remote: peerIp, seconds: lifetimeSec }));
  }

  exchangeDeleted(peer: string, reason: string): void {
    const exchange = this.exchanges.get(peer);
    if (exchange === undefined || reason === 'replaced') return;
    this.exchanges.delete(peer);
    this.sources.raise('ikev2 stop', ikeTunnelNotification({ up: false, index: exchange.index, local: this.sources.localAddressToward(peer), remote: peer, seconds: this.activeSeconds(exchange) }));
  }

  protectionInstalled({ peerIp, spiInbound, lifetimeSec = 0, lifetimeKB = 0 }: IpsecChildSaInstalledPayload): void {
    const tunnel = `${peerIp} ${this.sources.selectorsOf(peerIp, spiInbound) ?? spiInbound}`;
    const renewed = this.protections.get(tunnel);
    if (renewed !== undefined) { renewed.spiInbound = spiInbound; return; }
    const protection = { index: ++this.lastProtection, sinceMs: this.sources.now(), spiInbound };
    this.protections.set(tunnel, protection);
    this.sources.raise('ipsec start', ipsecTunnelStarted({ index: protection.index, lifeSeconds: lifetimeSec, lifeKilobytes: lifetimeKB }));
  }

  protectionDeleted(spiInbound: number): void {
    const [tunnel, protection] = [...this.protections].find(([, each]) => each.spiInbound === spiInbound) ?? [];
    if (tunnel === undefined || protection === undefined) return;
    this.protections.delete(tunnel);
    this.sources.raise('ipsec stop', ipsecTunnelStopped(protection.index, this.activeSeconds(protection)));
  }

  forget(): void {
    this.exchanges.clear();
    this.protections.clear();
  }

  private activeSeconds({ sinceMs }: Exchange): number { return Math.floor((this.sources.now() - sinceMs) / 1000); }
}
