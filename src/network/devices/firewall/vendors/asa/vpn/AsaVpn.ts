import type { IkeCertAuthConfig, IkePeerVerifier } from '@/network/ipsec/IkeCertAuthConfig';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { peerAddress, type IPSecEngine } from '@/network/ipsec/IPSecEngine';
import { AsaWebvpnSettings } from '../webvpn/AsaWebvpnSettings';
import { AsaRemoteAccess, type AsaRemoteAccessHost } from './AsaRemoteAccess';
import type { AsaMinutes } from './AsaGroupPolicies';
import { ConnectionProfiles } from './ConnectionProfiles';
import { subnetsOfRange } from '../../../../../core/ip';
import { IPAddress, type IPv4Packet } from '../../../../../core/types';
import type { CryptoMapEntry, DfBitPolicy, DynamicCryptoMapEntry } from '../../../../../ipsec/IPSecTypes';
import type { TreatedFlow } from '../../../session/FlowTreatment';
import type { CryptoAccessEntry, CryptoAccessList, CryptoMapPolicy } from '../../../vpn/CryptoMapDataPlane';
import { bringUpTunnel, cryptoMapName } from '../../../vpn/IpsecProgramming';
import type { IpsecTunnelTable } from '../../../vpn/IpsecTunnelTable';
import type { AsaAccessPolicy } from '../acl/AsaAccessPolicy';
import type { AsaAddress } from '../acl/AsaAddress';
import { asaProtocolNumber } from '../acl/AsaLiterals';
import {
  AsaVpnConfiguration, DUMMY_TRAFFIC_RANGES, type AsaDfBit, type AsaDummyTraffic, DEFAULT_IPSEC_LIMITS, DEFAULT_KEEPALIVE,
  type AsaCryptoMapEntry, type AsaIpsecChoices, type AsaIpsecProfile, type AsaTunnelGroup, type AsaTunnelInterface, type IkeVersion,
} from './AsaVpnConfiguration';

const KEEPALIVE_ATTEMPTS = 3;
const TUNNEL_RETRY_MS = 10_000;
const FIRST_ENTRY = 1;
const DF_POLICIES: Readonly<Record<AsaDfBit, DfBitPolicy>> = { 'clear-df': 'clear', 'copy-df': 'copy', 'set-df': 'set' };
const NO_KEY = { text: '', hex: false };
const ANY = { network: '0.0.0.0', mask: '0.0.0.0' };

const ISAKMP_CIPHERS: Readonly<Record<string, string>> = { aes: 'aes', 'aes-192': 'aes 192', 'aes-256': 'aes 256' };
const IKEV2_CIPHERS: Readonly<Record<string, string>> = {
  aes: 'aes-cbc-128', 'aes-192': 'aes-cbc-192', 'aes-256': 'aes-cbc-256',
  'aes-gcm': 'aes-gcm-128', 'aes-gcm-192': 'aes-gcm-192', 'aes-gcm-256': 'aes-gcm-256',
};
const IKEV2_HASHES: Readonly<Record<string, string>> = { sha: 'sha1', sha256: 'sha256', sha384: 'sha384', sha512: 'sha512' };
const ESP_CIPHERS: Readonly<Record<string, string>> = {
  aes: 'esp-aes', 'aes-192': 'esp-aes-192', 'aes-256': 'esp-aes-256',
  'aes-gcm': 'esp-gcm', 'aes-gcm-192': 'esp-gcm-192', 'aes-gcm-256': 'esp-gcm-256', null: 'esp-null',
};
const ESP_HASHES: Readonly<Record<string, string>> = {
  'sha-1': 'esp-sha-hmac', 'sha-256': 'esp-sha256-hmac', 'sha-384': 'esp-sha384-hmac', 'sha-512': 'esp-sha512-hmac',
};

const secondsOf = (minutes: AsaMinutes): number | undefined => (minutes === 'none' ? undefined : minutes * 60);

const wildcardOf = (mask: string): string => mask.split('.').map((octet) => 255 - Number(octet)).join('.');

function ipv6NetworksOf(address: AsaAddress): readonly string[] {
  switch (address.kind) {
    case 'any': case 'any6': return ['::/0'];
    case 'host': return address.address.includes(':') ? [`${address.address}/128`] : [];
    case 'prefix': return [`${address.prefix}/${address.length}`];
    default: return [];
  }
}

function networksOf(address: AsaAddress): readonly { readonly network: string; readonly mask: string }[] {
  switch (address.kind) {
    case 'any': case 'any4': return [ANY];
    case 'host': return IPAddress.tryParse(address.address) === null ? [] : [{ network: address.address, mask: '255.255.255.255' }];
    case 'subnet': return [address];
    case 'range': return IPAddress.tryParse(address.first) === null ? [] : subnetsOfRange(address.first, address.last);
    default: return [];
  }
}

export interface AsaVpnHost extends Omit<AsaRemoteAccessHost, 'configuration' | 'networksOf' | 'withinHours'> {
  engine(): IPSecEngine;
  tunnelTable(): IpsecTunnelTable;
  accessPolicy(): AsaAccessPolicy;
  portNamed(nameif: string): string | undefined;
  nameOf(port: string): string;
  resolvePeer(name: string, retry: () => void): string | null;
  announcedName(): string;
  flowOf(packet: IPv4Packet): TreatedFlow;
  mayInitiate(): boolean;
  localNow(): number;
  setTunnelState(name: string, up: boolean): void;
  every(milliseconds: number, run: () => void): () => void;
  transmit(legs: readonly { readonly iface: string; readonly packet: IPv4Packet }[]): void;
  certificateFrom(trustpoint: string | undefined, withChain: boolean): IkeCertAuthConfig | undefined;
  peerVerifier(): IkePeerVerifier;
  certificateRulePermits(map: string, index: number, certificate: X509Certificate): boolean;
}

export class AsaVpn implements CryptoMapPolicy {
  readonly configuration = new AsaVpnConfiguration();
  readonly webvpn = new AsaWebvpnSettings();
  private readonly groups = new ConnectionProfiles(this.configuration, (map, index, certificate) => this.host.certificateRulePermits(map, index, certificate));
  readonly remoteAccess: AsaRemoteAccess;
  private stopKeepingUp?: () => void;
  private readonly policedPorts: string[] = [];
  private readonly dummyTimers = new Map<string, () => void>();

  constructor(private readonly host: AsaVpnHost) {
    this.remoteAccess = new AsaRemoteAccess({
      engine: () => host.engine(), configuration: () => this.configuration, pools: () => host.pools(), nameifTowards: (peer) => host.nameifTowards(peer),
      proves: (method, user, password, from) => host.proves(method, user, password, from), eapConversation: (method) => host.eapConversation(method), networksOf: (list) => this.splitNetworks(list),
      endSslSessions: (peers) => { host.endSslSessions(peers); }, sslActivityMs: (peer) => host.sslActivityMs(peer),
      withinHours: (range) => host.accessPolicy().withinHours(range, host.localNow()),
    });
  }

  protects(accessList: string, packet: IPv4Packet): boolean {
    return this.host.accessPolicy().classifies(accessList, this.host.flowOf(packet), false);
  }

  accessLists(): readonly CryptoAccessList[] {
    return this.configuration.cryptoAccessLists().map((name) => ({ name, entries: this.selectorsOf(name) }));
  }

  private selectorsOf(name: string): CryptoAccessEntry[] {
    const { lists } = this.host.accessPolicy();
    return (lists.get(name)?.entries ?? []).flatMap(({ entry }) => (entry.kind !== 'extended' || entry.inactive ? [] : lists.elementsOf(entry)
      .flatMap(({ service, source, destination }) => {
        const only = (match: typeof service.source): number => (match?.operator === 'eq' ? match.port : 0);
        return networksOf(source.address).flatMap((from) => networksOf(destination.address).map((to) => ({
          action: entry.action, srcIP: from.network, srcWildcard: wildcardOf(from.mask), dstIP: to.network, dstWildcard: wildcardOf(to.mask),
          protocol: service.protocol === 'ip' ? 0 : asaProtocolNumber(service.protocol) ?? 0,
          srcPort: only(service.source), dstPort: only(service.destination),
        })));
      })));
  }

  negotiatesOn(iface: string, version: IkeVersion): boolean {
    return this.configuration.enabled[version].has(this.host.nameOf(iface));
  }

  bypassesInterfaceRules(): boolean { return this.configuration.permitsTunnelled; }

  admitsTunnelled(peer: string, flowFromPeer: TreatedFlow): boolean {
    const { filter } = this.remoteAccess.clientOf(peer)?.policy ?? this.configuration.policyOf(this.groupOf(peer));
    return filter === null || this.host.accessPolicy().classifies(filter, flowFromPeer, false);
  }

  apply(): void {
    this.webvpn.forgetUnknownGroups(this.configuration);
    this.host.accessPolicy().refresh();
    this.programPhaseOne();
    this.programTransforms();
    this.programMaps();
    this.programTunnels();
    this.programPacketPolicies();
    this.keepDummyTraffic();
    this.forgetStrangers();
    this.host.engine().refreshReverseRoutes();
  }

  addressChanged(): void {
    if (this.configuration.tunnels.size > 0) this.programTunnels();
    this.host.engine().refreshReverseRoutes();
  }

  private programPhaseOne(): void {
    const engine = this.host.engine();
    const { ikev1Policies, ikev2Policies, aggressiveRefused, limits } = this.configuration;
    engine.setDefaultIkePolicyEnabled(false);
    engine.setDefaultTransformSetEnabled(false);
    engine.setAggressiveModeRefused(aggressiveRefused);
    engine.setGlobalSALifetime(limits.seconds ?? DEFAULT_IPSEC_LIMITS.seconds);
    engine.setGlobalSALifetimeKB(limits.kilobytes === 'unlimited' ? 0 : limits.kilobytes ?? DEFAULT_IPSEC_LIMITS.kilobytes);
    for (const { priority } of engine.getISAKMPPolicies()) engine.removeISAKMPPolicy(priority);
    for (const [priority, policy] of ikev1Policies) {
      Object.assign(engine.getOrCreateISAKMPPolicy(priority), {
        encryption: ISAKMP_CIPHERS[policy.encryption], hash: policy.hash, group: policy.group, auth: policy.authentication, lifetime: policy.lifetime,
      });
    }
    engine.forgetIkev2Objects('');
    for (const [index, policy] of [...ikev2Policies].sort(([left], [right]) => left - right)) {
      Object.assign(engine.getOrCreateIKEv2Proposal(`policy ${index}`), {
        encryption: policy.encryption.map((word) => IKEV2_CIPHERS[word]), integrity: policy.integrity.flatMap((word) => IKEV2_HASHES[word] ?? []),
        prf: policy.prf.map((word) => IKEV2_HASHES[word]), dhGroup: [...policy.group], lifetime: policy.lifetime,
      });
    }
  }

  private programTransforms(): void {
    const engine = this.host.engine();
    for (const [name, set] of this.configuration.transformSets) {
      engine.addTransformSet(`ikev1 ${name}`, [set.encryption, set.authentication].filter((word) => word !== 'esp-none'), set.transport ? 'transport' : 'tunnel');
    }
    for (const [name] of this.configuration.proposals) {
      this.transformsOfProposal(name).forEach((transforms, at) => engine.addTransformSet(`ikev2 ${name} ${at}`, transforms));
    }
  }

  private transformsOfProposal(name: string): string[][] {
    const proposal = this.configuration.proposals.get(name);
    return (proposal?.encryption ?? []).flatMap((cipher) => (cipher.startsWith('aes-gcm') ? [[ESP_CIPHERS[cipher]]]
      : proposal!.integrity.flatMap((hash) => (hash === 'null' ? [] : [[ESP_CIPHERS[cipher], ESP_HASHES[hash]]]))));
  }

  groupOf(peer: string): string { return this.host.engine().negotiatedEntryFor(peer)?.connectionProfile ?? this.configuration.groupNameServing(peerAddress(peer)); }

  splitNetworks(name: string): readonly string[] { return this.splitAddresses(name).flatMap(networksOf).map(({ network, mask }) => `${network}/${mask}`); }

  ipv6SplitNetworks(name: string): readonly string[] { return this.splitAddresses(name).flatMap(ipv6NetworksOf); }

  private splitAddresses(name: string): readonly AsaAddress[] {
    const { lists } = this.host.accessPolicy();
    return (lists.get(name)?.entries ?? []).flatMap(({ entry }) => {
      if (entry.kind === 'remark' || entry.action !== 'permit') return [];
      if (entry.kind === 'webtype' || entry.kind === 'ethertype') return [];
      return entry.kind === 'standard' ? [entry.destination] : lists.elementsOf(entry).map(({ source }) => source.address);
    });
  }

  private programDynamicMaps(): void {
    const engine = this.host.engine();
    engine.keepDynamicMapEntries(this.configuration.dynamicMaps);
    for (const [name, entries] of this.configuration.dynamicMaps) {
      for (const [sequence, entry] of entries) {
        const target = engine.getOrCreateDynamicMapEntry(name, sequence);
        this.programChoices(target, entry, entry.peers[0] ?? '');
        target.peers = this.addressesOf(entry);
        target.aclName = entry.acl;
        target.reverseRoute = this.reverseRouteOf(entry);
        this.programTreatment(target, entry);
      }
    }
  }

  private addressesOf(entry: AsaCryptoMapEntry): string[] { return entry.peers.flatMap((peer) => this.host.resolvePeer(peer, () => this.apply()) ?? []); }

  private reverseRouteOf({ reverseRoute }: AsaCryptoMapEntry): CryptoMapEntry['reverseRoute'] {
    return reverseRoute === undefined ? undefined : { enabled: true, permanent: reverseRoute === 'static' };
  }

  private programPacketPolicies(): void {
    const engine = this.host.engine();
    const { dfBits, fragmentations } = this.configuration;
    for (const port of this.policedPorts.splice(0)) { engine.setDfBit(null, port); engine.setFragmentationPoint(null, port); }
    for (const nameif of new Set([...dfBits.keys(), ...fragmentations.keys()])) {
      const port = this.host.portNamed(nameif);
      if (port === undefined) continue;
      const policy = dfBits.get(nameif);
      engine.setDfBit(policy === undefined ? null : DF_POLICIES[policy], port);
      engine.setFragmentationPoint(fragmentations.get(nameif) ?? null, port);
      this.policedPorts.push(port);
    }
  }

  private dummyTrafficTowards(peer: string): AsaDummyTraffic | undefined {
    const { maps, dynamicMaps } = this.configuration;
    const entries = [...maps.values(), ...dynamicMaps.values()].flatMap((map) => [...map.values()]);
    const acl = this.host.engine().getIPSecSAs(peer)[0]?.aclName;
    const declared = entries.filter(({ dummyTraffic, dynamicMap }) => dummyTraffic !== undefined && dynamicMap === undefined);
    return (declared.find((entry) => this.addressesOf(entry).includes(peerAddress(peer))) ?? declared.find((entry) => entry.peers.length === 0 && (entry.acl ?? '') === acl))?.dummyTraffic;
  }

  sendsDummies(peer: string): boolean { return this.dummyTimers.has(peer); }

  private keepDummyTraffic(): void {
    const engine = this.host.engine();
    const protectedPeers = new Set(engine.ipsecSecurityAssociations().map(({ sa }) => sa.peerIP));
    for (const [peer, stop] of this.dummyTimers) if (!protectedPeers.has(peer) || this.dummyTrafficTowards(peer) === undefined) { stop(); this.dummyTimers.delete(peer); }
    for (const peer of protectedPeers) if (!this.dummyTimers.has(peer) && this.dummyTrafficTowards(peer) !== undefined) this.scheduleDummies(peer);
  }

  private scheduleDummies(peer: string): void {
    const settings = this.dummyTrafficTowards(peer);
    if (settings === undefined) return;
    const drawn = (setting: keyof AsaDummyTraffic): number => {
      const [least, most] = DUMMY_TRAFFIC_RANGES[setting];
      const wanted = settings[setting];
      return wanted === 'auto' ? least + Math.floor(Math.random() * (most - least + 1)) : wanted;
    };
    const stop = this.host.every(drawn('timeout') * 1000, () => {
      stop();
      this.host.transmit(this.host.engine().dummyPacketsTowards(peer, Array.from({ length: drawn('burst') }, () => drawn('payload'))));
      this.scheduleDummies(peer);
    });
    this.dummyTimers.set(peer, stop);
  }

  private programMaps(): void {
    this.programDynamicMaps();
    const engine = this.host.engine();
    const { applied, maps } = this.configuration;
    const wanted = new Map([...applied].flatMap(([nameif, map]) => {
      const port = this.host.portNamed(nameif);
      return port === undefined || !maps.has(map) ? [] : [[port, map] as const];
    }));
    const names = new Set(wanted.values());
    for (const { name, interfaces } of engine.ipsecPolicies()) {
      for (const iface of interfaces) if (wanted.get(iface) !== name) engine.removeCryptoMapFromInterface(iface);
      if (!names.has(name) && !this.configuration.tunnels.has(name.slice(cryptoMapName('').length))) engine.removeCryptoMap(name);
    }
    for (const name of names) {
      const declared = maps.get(name)!;
      const held = engine.getCryptoMap(name);
      for (const sequence of [...held?.staticEntries.keys() ?? []]) if (declared.get(sequence)?.dynamicMap !== undefined || !declared.has(sequence)) engine.removeCryptoMapEntry(name, sequence);
      for (const sequence of [...held?.dynamicEntries.keys() ?? []]) if (declared.get(sequence)?.dynamicMap === undefined) engine.removeCryptoMapEntry(name, sequence);
      for (const [sequence, entry] of declared) {
        if (entry.dynamicMap === undefined) this.programEntry(engine.getOrCreateCryptoMapEntry(name, sequence), entry);
        else engine.addDynamicRefToCryptoMap(name, sequence, entry.dynamicMap);
      }
    }
    for (const [port, name] of wanted) if (engine.cryptoMapOn(port) !== name) engine.applyCryptoMapToInterface(port, name);
  }

  private programEntry(target: CryptoMapEntry, entry: AsaCryptoMapEntry): void {
    const engine = this.host.engine();
    const peers = this.addressesOf(entry);
    if (String(target.peerList?.addresses() ?? []) !== String(peers)) {
      engine.removeCryptoPeer(target);
      for (const peer of peers) engine.addCryptoPeer(target, new IPAddress(peer), false);
    }
    this.programChoices(target, entry, peers[0] ?? '');
    target.aclName = entry.acl ?? '';
    target.connectionType = entry.connectionType;
    target.initiatedExchangeMode = entry.aggressiveGroup === undefined ? 'main' : 'aggressive';
    target.reverseRoute = this.reverseRouteOf(entry);
    this.programTreatment(target, entry);
  }

  private programTreatment(target: CryptoMapEntry | DynamicCryptoMapEntry, { dfBit, natTDisabled, validatesIcmpErrors }: AsaCryptoMapEntry): void {
    target.dfBit = dfBit === undefined ? undefined : DF_POLICIES[dfBit];
    target.natTDisabled = natTDisabled;
    target.validatesIcmpErrors = validatesIcmpErrors;
  }

  private programChoices(target: CryptoMapEntry | DynamicCryptoMapEntry, choices: AsaIpsecChoices, peer: string): void {
    const usual = this.configuration.groupNameServing(peer);
    this.programProfile(target, choices, usual);
    target.tailoredTo = (facts) => {
      const name = this.groups.nameFor(facts);
      if (name === usual) return null;
      const patch = {} as CryptoMapEntry;
      this.programProfile(patch, choices, name);
      if (this.configuration.tunnelGroups.get(name)?.type === 'remote-access') this.programRemoteAccess(patch, name, facts.address);
      return patch;
    };
  }

  private programProfile(target: CryptoMapEntry | DynamicCryptoMapEntry, choices: AsaIpsecChoices, name: string): void {
    const group = this.configuration.tunnelGroups.get(name)!;
    const policy = this.configuration.policyOf(name);
    const keepalive = group.keepalive ?? DEFAULT_KEEPALIVE;
    const serving = (protocol: string, names: () => string[]): string[] => (policy.protocols.includes(protocol) ? names() : []);
    target.versionTransformSets = {
      1: serving('ikev1', () => choices.ikev1Sets.map((name) => `ikev1 ${name}`)),
      2: serving('ikev2', () => choices.ikev2Proposals.flatMap((name) => this.transformsOfProposal(name).map((_transforms, at) => `ikev2 ${name} ${at}`))),
    };
    target.transformSets = Object.values(target.versionTransformSets).flat();
    target.pfsGroup = choices.pfsGroup === undefined ? undefined : `group${choices.pfsGroup}`;
    target.saLifetimeSeconds = choices.seconds;
    target.saLifetimeKilobytes = choices.kilobytes === 'unlimited' ? 0 : choices.kilobytes;
    target.idleTimeSeconds = secondsOf(policy.idleMinutes);
    target.sessionTimeSeconds = secondsOf(policy.sessionMinutes);
    target.localIdentity = this.identityAnnounced();
    target.connectionProfile = name;
    this.programAuthentication(target, choices, group);
    target.liveness = keepalive.disabled || keepalive.threshold === 'infinite' ? null
      : { interval: keepalive.threshold, retries: KEEPALIVE_ATTEMPTS, mode: 'periodic', retryInterval: keepalive.retry };
  }

  private programRemoteAccess(target: CryptoMapEntry, name: string, peer: string): void {
    const { userAuthentication, eap } = this.configuration.tunnelGroups.get(name)!;
    const nameif = this.host.nameifTowards(peer);
    target.narrowsToAssigned = true;
    target.reverseRoute = { enabled: true };
    target.requireXauth = (userAuthentication?.get(nameif) ?? userAuthentication?.get('') ?? 'xauth') === 'xauth';
    if (eap === undefined) return;
    target.ikev2Methods = [...target.ikev2Methods ?? [], 'eap'];
    target.eapServer = this.remoteAccess.eapServer(name, peer);
  }

  private programAuthentication(target: CryptoMapEntry | DynamicCryptoMapEntry, choices: AsaIpsecChoices, group: AsaTunnelGroup): void {
    const chosen = choices.trustpoint;
    const chain = group.sendsChain === true;
    target.versionCertAuth = {
      1: this.host.certificateFrom(chosen ?? group.trustpoint, chosen === undefined ? chain : choices.sendsChain === true),
      2: this.host.certificateFrom(group.localTrustpoint, chain),
    };
    target.presharedKey = group.trustpoint === undefined && chosen === undefined ? group.ikev1Key ?? '' : '';
    target.ikev2Keys = { local: group.localKey ?? NO_KEY, remote: group.remoteKey ?? NO_KEY };
    target.ikev2Methods = [...(group.remoteKey === undefined ? [] : ['pre-share' as const]), ...(group.remoteCertificate ? ['certificate' as const] : [])];
    target.ikev2PeerVerifier = this.host.peerVerifier();
  }

  private identityAnnounced(): string | undefined {
    const { identity } = this.configuration;
    if (identity.kind === 'key-id') return identity.value;
    return identity.kind === 'hostname' ? this.host.announcedName() : undefined;
  }

  private completeTunnel(tunnel: AsaTunnelInterface): { boundInterface: string; destination: string; profile: AsaIpsecProfile } | undefined {
    const boundInterface = tunnel.source === undefined ? undefined : this.host.portNamed(tunnel.source);
    const destination = tunnel.destination === undefined ? null : this.host.resolvePeer(tunnel.destination, () => this.apply());
    const profile = this.configuration.profiles.get(tunnel.profile ?? '');
    return boundInterface === undefined || destination === null || profile === undefined || !tunnel.modeSet || tunnel.shutdown ? undefined : { boundInterface, destination, profile };
  }

  private programTunnels(): void {
    const engine = this.host.engine();
    const table = this.host.tunnelTable();
    for (const name of table.phase1Names()) if (!this.configuration.tunnels.has(name)) this.withdrawTunnel(name);
    for (const [name, tunnel] of this.configuration.tunnels) {
      const complete = this.completeTunnel(tunnel);
      table.setPhase1({
        name, boundInterface: complete?.boundInterface ?? '', ikeVersion: 2, type: 'static', remoteGateway: complete?.destination ?? '',
        proposals: [], dhGroups: [], presharedKey: '', keyLifeSeconds: complete?.profile.seconds ?? DEFAULT_IPSEC_LIMITS.seconds, authMethod: 'psk', certificate: '',
        dpd: 'on-idle', dpdRetryIntervalSeconds: DEFAULT_KEEPALIVE.retry, dpdRetryCount: KEEPALIVE_ATTEMPTS, natTraversal: 'enable', policyBased: false,
      });
      if (complete === undefined) { engine.removeCryptoMap(cryptoMapName(name)); this.host.setTunnelState(name, false); continue; }
      const entry = engine.getOrCreateCryptoMapEntry(cryptoMapName(name), FIRST_ENTRY);
      entry.peers = [complete.destination];
      entry.routeBased = true;
      entry.connectionType = complete.profile.responderOnly ? 'answer-only' : 'bidirectional';
      this.programChoices(entry, complete.profile, complete.destination);
    }
    this.keepTunnelsUp();
  }

  private withdrawTunnel(name: string): void {
    const peer = this.host.tunnelTable().getPhase1(name)?.remoteGateway ?? '';
    this.host.engine().removeCryptoMap(cryptoMapName(name));
    if (peer !== '') this.host.engine().clearSAsForPeer(peer);
    this.host.tunnelTable().removePhase1(name);
  }

  private keepTunnelsUp(): void {
    this.stopKeepingUp?.();
    this.stopKeepingUp = this.configuration.tunnels.size === 0 ? undefined : this.host.every(TUNNEL_RETRY_MS, () => this.initiateTunnels());
    this.initiateTunnels();
  }

  private initiateTunnels(): void {
    if (this.host.mayInitiate()) for (const [name, tunnel] of this.configuration.tunnels) {
      const complete = this.completeTunnel(tunnel);
      if (complete === undefined || complete.profile.responderOnly || this.tunnelIsUp(name)) continue;
      bringUpTunnel(this.host.engine(), this.host.tunnelTable(), name);
    }
    this.followSecurityAssociations();
  }

  tunnelIsUp(name: string): boolean {
    const peer = this.host.tunnelTable().getPhase1(name)?.remoteGateway ?? '';
    return peer !== '' && this.host.engine().getIPSecSAs(peer).length > 0;
  }

  followSecurityAssociations(): void {
    this.keepDummyTraffic();
    for (const name of this.configuration.tunnels.keys()) this.host.setTunnelState(name, this.tunnelIsUp(name));
  }

  private forgetStrangers(): void {
    const engine = this.host.engine();
    const known = new Set(engine.configuredCryptoMapEntries().flatMap(({ peers }) => peers));
    for (const { remoteAddress } of engine.ikeSecurityAssociations()) {
      const negotiated = engine.negotiatedEntryFor(remoteAddress);
      const served = known.has(remoteAddress) || (negotiated !== undefined && engine.interfaceApplying(negotiated) !== undefined);
      if (!served) engine.clearSAsForPeer(remoteAddress);
    }
  }
}
