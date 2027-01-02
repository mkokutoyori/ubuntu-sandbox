import type { WebSessionReplica } from '../webvpn/WebSessionReplica';
import { Ipv6AddressPool } from './Ipv6AddressPool';
import type { IkeConfigRequest, IkeConfigReply, CryptoMapEntry } from '@/network/ipsec/IPSecTypes';
import type { EapResponder } from '@/network/ipsec/Ikev2Eap';
import type { IkeConfigVerdict, IPSecEngine } from '@/network/ipsec/IPSecEngine';
import { ikev2IdentityOf } from '@/network/ipsec/Ikev2Identity';
import { RadiusEapRelay, type EapRound } from '@/network/devices/router/aaa/RadiusEapRelay';
import type { ModeCfgPool } from '../../../vpn/ModeCfgPool';
import type { AsaAaaMethod } from '../AsaRunningState';
import type { AsaVpnConfiguration } from './AsaVpnConfiguration';
import type { ResolvedGroupPolicy } from './AsaGroupPolicies';

const REFUSED = 'AUTHENTICATION_FAILED';
const NO_POOL = 'IPv4 pool is not configured';
const EXHAUSTED = 'IPv4 address pool is exhausted';
export const LOCAL_ONLY: AsaAaaMethod = { local: true };

export interface Ipv6Lease { readonly address: string; readonly prefixLength: number; readonly pool: string }

export interface RemoteClient {
  readonly peer: string;
  readonly user: string;
  readonly group: string;
  readonly policyName: string;
  readonly policy: ResolvedGroupPolicy;
  readonly address?: string;
  readonly netmask?: string;
  readonly nameif?: string;
  readonly pool?: string;
  readonly ipv6?: Ipv6Lease;
  readonly byCertificate?: boolean;
}

export interface AsaRemoteAccessHost {
  engine(): IPSecEngine;
  configuration(): AsaVpnConfiguration;
  pools(): ModeCfgPool;
  nameifTowards(peer: string): string;
  proves(method: AsaAaaMethod, user: string, password: string, from: string): Promise<boolean>;
  eapConversation(method: AsaAaaMethod): EapRound | null;
  networksOf(accessList: string): readonly string[];
  withinHours(timeRange: string): boolean;
  endSslSessions(peers: readonly string[]): void;
  sslActivityMs(peer: string): number | undefined;
}

export interface SslLogin { readonly key: string; readonly from: string; readonly group: string; readonly user: string; readonly password?: string; readonly byCertificate: boolean }

export const SSL_CLIENT = 'ssl-client';
export const SSL_CLIENTLESS = 'ssl-clientless';

const secondsOf = (minutes: ResolvedGroupPolicy['idleMinutes']): number | undefined => (minutes === 'none' ? undefined : minutes * 60);

export class AsaRemoteAccess {
  private readonly clients = new Map<string, RemoteClient>();

  constructor(private readonly host: AsaRemoteAccessHost) {}

  clientOf(peer: string): RemoteClient | undefined { return this.clients.get(peer); }

  all(): readonly RemoteClient[] { return [...this.clients.values()]; }

  private methodFor(group: string, peer: string): AsaAaaMethod {
    const methods = this.host.configuration().tunnelGroups.get(group)?.authentication;
    return methods?.get(this.host.nameifTowards(peer)) ?? methods?.get('') ?? LOCAL_ONLY;
  }

  eapServer(group: string, peer: string): (identity: string) => EapResponder | null {
    return (identity) => {
      const round = this.host.eapConversation(this.methodFor(group, peer));
      const queryIdentity = this.host.configuration().tunnelGroups.get(group)?.eap?.queryIdentity === true;
      return round === null ? null : new RadiusEapRelay(round, { identity: ikev2IdentityOf(identity), queryIdentity });
    };
  }

  answer(peer: string, request: IkeConfigRequest, entry: CryptoMapEntry | null | undefined): IkeConfigVerdict | Promise<IkeConfigVerdict> {
    const group = entry?.connectionProfile ?? '';
    if (entry === null || entry === undefined || this.host.configuration().tunnelGroups.get(group)?.type !== 'remote-access') return undefined;
    const admitted = (): IkeConfigVerdict => this.admit(peer, group, request, entry);
    if (request.credential === undefined) return entry.requireXauth === true && request.version === 1 ? REFUSED : admitted();
    return this.host.proves(this.methodFor(group, peer), request.identity ?? '', request.credential, peer).then((proven) => (proven ? admitted() : REFUSED));
  }

  private admit(peer: string, group: string, request: IkeConfigRequest, entry: CryptoMapEntry): IkeConfigVerdict {
    const configuration = this.host.configuration();
    const user = request.identity ?? request.peerIdentity ?? '';
    const policy = configuration.policyOf(group, user);
    if (!this.entitles(policy, group, `ikev${request.version}`) || !this.makesRoom(peer, user, policy.logins)) return REFUSED;
    entry.idleTimeSeconds = secondsOf(policy.idleMinutes);
    entry.sessionTimeSeconds = secondsOf(policy.sessionMinutes);
    const client = { peer, user, group, policyName: configuration.policyNameOf(group, user), policy };
    this.release(peer);
    if (!request.wantAddress) { this.clients.set(peer, client); return undefined; }
    const given = this.addressFor(client);
    if (typeof given === 'string') return given;
    this.clients.set(peer, { ...client, ...given });
    return this.settings(given.address, given.netmask, policy);
  }

  private entitles(policy: ResolvedGroupPolicy, group: string, protocol: string): boolean {
    return (policy.groupLock === null || policy.groupLock === group) && (policy.accessHours === null || this.host.withinHours(policy.accessHours)) && policy.protocols.includes(protocol);
  }

  adopt({ browser, index, user, group, address, netmask, nameif, pool, ipv6, byCertificate }: WebSessionReplica): RemoteClient {
    const configuration = this.host.configuration();
    const peer = `ssl ${index}`;
    const client = { peer, user, group, policyName: configuration.policyNameOf(group, user), policy: configuration.policyOf(group, user), nameif, byCertificate, ...(browser ? {} : { address, netmask, pool, ipv6 }) };
    if (pool !== undefined && address !== undefined) this.host.pools().hold(pool, peer, address, netmask ?? '', user);
    if (ipv6 !== undefined) this.host.pools().hold(Ipv6AddressPool.leaseName(ipv6.pool), peer, ipv6.address, '', user);
    this.clients.set(peer, client);
    return client;
  }

  async admitClientless({ key, from, group, user, password, byCertificate }: SslLogin): Promise<RemoteClient | { readonly message: string } | string> {
    const configuration = this.host.configuration();
    if (password === undefined ? !byCertificate : !await this.host.proves(this.methodFor(group, from), user, password, from)) return REFUSED;
    const policy = configuration.policyOf(group, user);
    if (!this.entitles(policy, group, SSL_CLIENTLESS)) return { message: policy.denyMessage ?? '' };
    if (!this.makesRoom(key, user, policy.logins)) return REFUSED;
    const client = { peer: key, user, group, policyName: configuration.policyNameOf(group, user), policy, nameif: this.host.nameifTowards(from), byCertificate };
    this.clients.set(key, client);
    return client;
  }

  async admitSsl({ key, from, group, user, password, byCertificate }: SslLogin): Promise<RemoteClient | string> {
    const configuration = this.host.configuration();
    if (password === undefined ? !byCertificate : !await this.host.proves(this.methodFor(group, from), user, password, from)) return REFUSED;
    const policy = configuration.policyOf(group, user);
    if (!this.entitles(policy, group, SSL_CLIENT) || !this.makesRoom(key, user, policy.logins)) return REFUSED;
    const client = { peer: key, user, group, policyName: configuration.policyNameOf(group, user), policy, nameif: this.host.nameifTowards(from), byCertificate };
    const given = this.addressFor(client);
    const ipv6 = this.ipv6For(client);
    if (typeof given === 'string' && ipv6 === undefined) return given;
    const admitted = { ...client, ...(typeof given === 'string' ? {} : given), ...(ipv6 === undefined ? {} : { ipv6 }) };
    this.clients.set(key, admitted);
    return admitted;
  }

  private makesRoom(peer: string, user: string, logins: number): boolean {
    if (logins === 0) return false;
    const engine = this.host.engine();
    const lastActivity = (each: RemoteClient): number => this.host.sslActivityMs(each.peer) ?? Math.max(0, ...engine.getIPSecSAs(each.peer).map(({ lastActivityMs }) => lastActivityMs));
    const held = this.all().filter((each) => each.user === user && each.peer !== peer).sort((left, right) => lastActivity(left) - lastActivity(right));
    const leaving = held.slice(0, Math.max(0, held.length - logins + 1)).map(({ peer: idlest }) => idlest);
    for (const idlest of leaving) engine.clearSAsForPeer(idlest);
    this.host.endSslSessions(leaving);
    return true;
  }

  private addressFor({ peer, user, group, policy, nameif }: RemoteClient): { readonly address: string; readonly netmask: string; readonly pool?: string } | string {
    const configuration = this.host.configuration();
    const framed = configuration.userAttributes.get(user)?.framed;
    if (framed !== undefined && configuration.assignsFromAaa) return { address: framed.address.toString(), netmask: framed.mask };
    const declared = configuration.tunnelGroups.get(group)?.addressPools;
    const names = !configuration.assignsFromPools ? [] : policy.addressPools ?? declared?.get(nameif ?? this.host.nameifTowards(peer)) ?? declared?.get('') ?? [];
    const pools = names.flatMap((name) => { const pool = configuration.pools.get(name); return pool === undefined ? [] : [{ name, ...pool }]; });
    if (pools.length === 0) return NO_POOL;
    for (const { name, first, last, mask } of pools) {
      const assignment = this.host.pools().assign({ name, modeCfg: true, poolStart: first.toString(), poolEnd: last.toString(), poolNetmask: mask }, peer, user);
      if (typeof assignment === 'object') return { address: assignment.address, netmask: assignment.netmask, pool: name };
    }
    return EXHAUSTED;
  }

  private ipv6For({ peer, user, group, policy, nameif }: RemoteClient): Ipv6Lease | undefined {
    const configuration = this.host.configuration();
    const declared = configuration.tunnelGroups.get(group)?.ipv6AddressPools;
    for (const name of !configuration.assignsFromPools ? [] : policy.ipv6AddressPools ?? declared?.get(nameif ?? '') ?? declared?.get('') ?? []) {
      const pool = configuration.ipv6Pools.get(name);
      const lease = pool === undefined ? 'exhausted' : this.host.pools().assignFrom({ name: Ipv6AddressPool.leaseName(name) }, pool.addresses(), peer, user);
      if (pool !== undefined && lease !== 'exhausted') return { address: lease.address, prefixLength: pool.prefixLength, pool: name };
    }
    return undefined;
  }

  private settings(address: string, netmask: string, policy: ResolvedGroupPolicy): IkeConfigReply {
    const split = policy.splitPolicy === 'tunnelspecified' && policy.splitList !== null ? this.host.networksOf(policy.splitList) : [];
    return {
      address, netmask, splitInclude: split, dnsServers: policy.dnsServers ?? [], winsServers: policy.winsServers ?? [],
      ...(policy.domain === null ? {} : { domain: policy.domain }), ...(policy.banner === null ? {} : { banner: policy.banner.join('\n') }),
    };
  }

  release(peer: string): void {
    const held = this.clients.get(peer);
    if (held?.pool !== undefined) this.host.pools().release(held.pool, peer, this.host.configuration().reuseDelayMinutes * 60_000);
    if (held?.ipv6 !== undefined) this.host.pools().release(Ipv6AddressPool.leaseName(held.ipv6.pool), peer, this.host.configuration().reuseDelayMinutes * 60_000);
    this.clients.delete(peer);
  }
}
