import type { Ipv6AddressPool } from './Ipv6AddressPool';
import type { IPAddress } from '@/network/core/types';
import type { AsaAaaMethod } from '../AsaRunningState';
import { DEFAULT_GROUP_POLICY, DEFAULT_POLICY_ATTRIBUTES, policyLines, type AsaGroupPolicy, type AsaUserAttributes, type ResolvedGroupPolicy } from './AsaGroupPolicies';
import type { CertificateUserField } from './CertificateUser';

export type IkeVersion = 1 | 2;

export interface SecurityAssociationLimits {
  seconds?: number;
  kilobytes?: number | 'unlimited';
}

export interface AsaIkev1Policy {
  authentication: 'pre-share' | 'rsa-sig';
  encryption: string;
  hash: string;
  group: number;
  lifetime: number;
}

export interface AsaIkev2Policy {
  encryption: string[];
  integrity: string[];
  group: number[];
  prf: string[];
  lifetime: number;
}

export interface AsaTransformSet { encryption: string; authentication: string; transport: boolean }

export interface AsaIpsecProposal { encryption: string[]; integrity: string[] }

export interface AsaIpsecChoices extends SecurityAssociationLimits {
  ikev1Sets: string[];
  ikev2Proposals: string[];
  pfsGroup?: number;
  trustpoint?: string;
  sendsChain?: boolean;
}

export interface AsaIpsecProfile extends AsaIpsecChoices { responderOnly: boolean }

export type AsaConnectionType = 'answer-only' | 'bidirectional' | 'originate-only';

export type AsaDfBit = 'clear-df' | 'copy-df' | 'set-df';
export type AsaFragmentation = 'after-encryption' | 'before-encryption';

export const DUMMY_TRAFFIC_RANGES: Readonly<Record<keyof AsaDummyTraffic, readonly [number, number]>> = { burst: [1, 16], payload: [64, 1024], timeout: [10, 60] };

export interface AsaDummyTraffic { burst: number | 'auto'; payload: number | 'auto'; timeout: number | 'auto' }

export interface AsaCryptoMapEntry extends AsaIpsecChoices {
  dfBit?: AsaDfBit;
  natTDisabled?: boolean;
  dummyTraffic?: AsaDummyTraffic;
  validatesIcmpErrors?: boolean;
  acl?: string;
  peers: string[];
  connectionType: AsaConnectionType;
  aggressiveGroup?: number | 'default';
  reverseRoute?: 'static' | 'dynamic';
  dynamicMap?: string;
}

export interface AsaKeepalive { disabled: boolean; threshold: number | 'infinite'; retry: number }

export interface AsaPreSharedKey { readonly text: string; readonly hex: boolean }

export type AsaGroupMethod = 'ike-id' | 'ou' | 'peer-ip' | 'rules';

export interface AsaGroupRule { readonly map: string; readonly index: number; readonly group: string }

export const DEFAULT_GROUP_METHODS: readonly AsaGroupMethod[] = ['ike-id', 'ou', 'peer-ip'];

const keyWords = ({ text, hex }: AsaPreSharedKey): string => `pre-shared-key ${hex ? 'hex ' : ''}${text}`;

export interface AsaTunnelGroup {
  readonly type: string;
  policy?: string;
  ikev1Key?: string;
  localKey?: AsaPreSharedKey;
  remoteKey?: AsaPreSharedKey;
  trustpoint?: string;
  localTrustpoint?: string;
  remoteCertificate?: boolean;
  sendsChain?: boolean;
  keepalive?: AsaKeepalive;
  addressPools?: Map<string, readonly string[]>;
  ipv6AddressPools?: Map<string, readonly string[]>;
  authentication?: Map<string, AsaAaaMethod>;
  userAuthentication?: Map<string, 'none' | 'xauth'>;
  eap?: { readonly queryIdentity: boolean };
  userFromCertificate?: readonly CertificateUserField[];
}

export interface AsaAddressPool { readonly first: IPAddress; readonly last: IPAddress; readonly mask?: string }

const perInterface = <Value>(word: string, values: ReadonlyMap<string, Value> | undefined, written: (value: Value) => string): string[] => (
  [...values ?? []].map(([nameif, value]) => ` ${word} ${nameif === '' ? '' : `(${nameif}) `}${written(value)}`));

export const methodWords = ({ group, local }: AsaAaaMethod): string => [...(group === undefined ? [] : [group]), ...(local ? ['LOCAL'] : [])].join(' ');

export interface AsaTunnelInterface {
  source?: string;
  destination?: string;
  modeSet: boolean;
  shutdown: boolean;
  profile?: string;
}

export type AsaIsakmpIdentity = { readonly kind: 'auto' | 'address' | 'hostname' } | { readonly kind: 'key-id'; readonly value: string };

export const DEFAULT_L2L_GROUP = 'DefaultL2LGroup';
export const DEFAULT_RA_GROUP = 'DefaultRAGroup';
export const BUILT_IN_TUNNEL_GROUPS: Readonly<Record<string, string>> = Object.freeze({
  [DEFAULT_L2L_GROUP]: 'ipsec-l2l', [DEFAULT_RA_GROUP]: 'remote-access', DefaultWEBVPNGroup: 'webvpn',
});
export const DEFAULT_IPSEC_LIMITS = Object.freeze({ seconds: 28800, kilobytes: 4608000 });
export const DEFAULT_KEEPALIVE: Readonly<AsaKeepalive> = Object.freeze({ disabled: false, threshold: 10, retry: 2 });

const SECRET = /^(key chain .*(?:\n .*)*)|^( key | ikev[12] (?:(?:local|remote)-authentication )?pre-shared-key (?:hex )?|failover (?:key|ipsec pre-shared-key) )\S.*$/gm;

const SNMP_COMMUNITY = /^(snmp-server (?:host .* )?community )\S+/gm;
const FTP_PASSWORD = /^(logging ftp-server \S+ \S+ \S+ )\S+$/gm;
const NTP_KEY = /^(ntp authentication-key \d+ \S+ )\S+$/gm;

export function maskAsaSecrets(text: string): string { return text.replace(SECRET, (_whole, keyChain: string | undefined, lead: string) => keyChain ?? `${lead}*****`).replace(NTP_KEY, '$1*****').replace(FTP_PASSWORD, '$1*****').replace(SNMP_COMMUNITY, '$1*****'); }

const listed = (word: string, values: readonly (string | number)[]): string[] => (values.length === 0 ? [] : [` ${word} ${values.join(' ')}`]);

function limitWords({ seconds, kilobytes }: SecurityAssociationLimits): string[] {
  return [...(seconds === undefined ? [] : [`lifetime seconds ${seconds}`]), ...(kilobytes === undefined ? [] : [`lifetime kilobytes ${kilobytes}`])];
}

const forwardSecrecyWords = ({ pfsGroup }: AsaIpsecChoices): string[] => (pfsGroup === undefined ? [] : [`set pfs group${pfsGroup}`]);

const protectionWords = ({ ikev1Sets, ikev2Proposals }: AsaIpsecChoices): string[] => [
  ...(ikev1Sets.length === 0 ? [] : [`set ikev1 transform-set ${ikev1Sets.join(' ')}`]),
  ...(ikev2Proposals.length === 0 ? [] : [`set ikev2 ipsec-proposal ${ikev2Proposals.join(' ')}`]),
];

const profileWords = (profile: AsaIpsecProfile): string[] => [
  ...protectionWords(profile), ...forwardSecrecyWords(profile), ...limitWords(profile).map((words) => `set security-association ${words}`),
  ...(profile.responderOnly ? ['responder-only'] : []),
];

const inOrder = (map: ReadonlyMap<number, AsaCryptoMapEntry> | undefined): readonly (readonly [number, AsaCryptoMapEntry])[] => [...map ?? []].sort(([left], [right]) => left - right);

export class AsaVpnConfiguration {
  readonly ikev1Policies = new Map<number, AsaIkev1Policy>();
  readonly ikev2Policies = new Map<number, AsaIkev2Policy>();
  readonly enabled: Readonly<Record<IkeVersion, Set<string>>> = { 1: new Set(), 2: new Set() };
  readonly transformSets = new Map<string, AsaTransformSet>();
  readonly proposals = new Map<string, AsaIpsecProposal>();
  readonly profiles = new Map<string, AsaIpsecProfile>();
  readonly limits: SecurityAssociationLimits = {};
  readonly maps = new Map<string, Map<number, AsaCryptoMapEntry>>();
  readonly dynamicMaps = new Map<string, Map<number, AsaCryptoMapEntry>>();
  readonly applied = new Map<string, string>();
  readonly dfBits = new Map<string, AsaDfBit>();
  readonly fragmentations = new Map<string, AsaFragmentation>();
  readonly tunnelGroups = new Map<string, AsaTunnelGroup>(Object.entries(BUILT_IN_TUNNEL_GROUPS).map(([name, type]) => [name, { type }]));
  readonly groupPolicies = new Map<string, AsaGroupPolicy>([[DEFAULT_GROUP_POLICY, {}]]);
  readonly tunnels = new Map<string, AsaTunnelInterface>();
  readonly pools = new Map<string, AsaAddressPool>();
  readonly ipv6Pools = new Map<string, Ipv6AddressPool>();
  readonly userAttributes = new Map<string, AsaUserAttributes>();
  identity: AsaIsakmpIdentity = { kind: 'auto' };
  aggressiveRefused = false;
  groupRules: AsaGroupRule[] = [];
  readonly groupMethods = new Set<AsaGroupMethod>(DEFAULT_GROUP_METHODS);
  defaultGroup?: string;
  permitsTunnelled = true;
  assignsFromAaa = true;
  assignsFromPools = true;
  reuseDelayMinutes = 0;

  groupNameServing(peer: string): string {
    return this.tunnelGroups.get(peer)?.type === 'ipsec-l2l' ? peer : DEFAULT_L2L_GROUP;
  }

  policyNameOf(group: string, user?: string): string { return this.userAttributes.get(user ?? '')?.groupPolicy ?? this.tunnelGroups.get(group)?.policy ?? DEFAULT_GROUP_POLICY; }

  policyOf(group: string, user?: string): ResolvedGroupPolicy {
    const layers = [this.groupPolicies.get(DEFAULT_GROUP_POLICY), this.groupPolicies.get(this.policyNameOf(group, user)), this.userAttributes.get(user ?? '')];
    return layers.reduce<ResolvedGroupPolicy>((resolved, layer) => ({ ...resolved, ...Object.fromEntries(Object.entries(layer ?? {}).filter(([, value]) => value !== undefined)) }), DEFAULT_POLICY_ATTRIBUTES);
  }

  authenticationMethods(): readonly AsaAaaMethod[] { return [...this.tunnelGroups.values()].flatMap(({ authentication }) => [...authentication?.values() ?? []]); }

  poolInUse(name: string): boolean {
    return [...this.tunnelGroups.values()].some(({ addressPools }) => [...addressPools?.values() ?? []].some((names) => names.includes(name)))
      || [...this.groupPolicies.values(), ...this.userAttributes.values()].some(({ addressPools }) => addressPools?.includes(name) === true);
  }

  ipv6PoolInUse(name: string): boolean {
    return [...this.tunnelGroups.values()].some(({ ipv6AddressPools }) => [...ipv6AddressPools?.values() ?? []].some((names) => names.includes(name)))
      || [...this.groupPolicies.values()].some(({ ipv6AddressPools }) => ipv6AddressPools?.includes(name) === true);
  }

  poolLines(): string[] {
    return [
      ...[...this.pools].map(([name, { first, last, mask }]) => `ip local pool ${name} ${first}-${last}${mask === undefined ? '' : ` mask ${mask}`}`),
      ...[...this.ipv6Pools].map(([name, pool]) => `ipv6 local pool ${name} ${pool}`),
    ];
  }

  assignmentLines(): string[] {
    const local = this.reuseDelayMinutes === 0 ? [] : [`vpn-addr-assign local reuse-delay ${this.reuseDelayMinutes}`];
    return [...(this.assignsFromAaa ? [] : ['no vpn-addr-assign aaa']), ...(this.assignsFromPools ? local : ['no vpn-addr-assign local'])];
  }

  accessListsUsed(): readonly string[] {
    const filters = [...this.groupPolicies.values(), ...this.userAttributes.values()].flatMap(({ filter, splitList }) => [filter, splitList].filter((name): name is string => typeof name === 'string'));
    return [...new Set([...this.cryptoAccessLists(), ...filters])];
  }

  cryptoAccessLists(): readonly string[] {
    return [...new Set([...this.maps.values(), ...this.dynamicMaps.values()].flatMap((map) => [...map.values()].flatMap(({ acl }) => acl ?? [])))];
  }

  entriesOf(map: string): readonly (readonly [number, AsaCryptoMapEntry])[] {
    return inOrder(this.maps.get(map));
  }

  profileInUse(name: string): boolean { return [...this.tunnels.values()].some(({ profile }) => profile === name); }

  tunnelLines(name: string): string[] {
    const tunnel = this.tunnels.get(name);
    if (tunnel === undefined) return [];
    return [
      ...(tunnel.source === undefined ? [] : [` tunnel source interface ${tunnel.source}`]),
      ...(tunnel.destination === undefined ? [] : [` tunnel destination ${tunnel.destination}`]),
      ...(tunnel.modeSet ? [' tunnel mode ipsec ipv4'] : []),
      ...(tunnel.profile === undefined ? [] : [` tunnel protection ipsec profile ${tunnel.profile}`]),
    ];
  }

  sysoptLines(): string[] { return this.permitsTunnelled ? [] : ['no sysopt connection permit-vpn']; }

  cryptoLines(): string[] {
    return [
      ...[...this.transformSets].flatMap(([name, set]) => [
        `crypto ipsec ikev1 transform-set ${name} ${set.encryption} ${set.authentication} `,
        ...(set.transport ? [`crypto ipsec ikev1 transform-set ${name} mode transport`] : []),
      ]),
      ...[...this.proposals].flatMap(([name, proposal]) => [
        `crypto ipsec ikev2 ipsec-proposal ${name}`,
        ...listed('protocol esp encryption', proposal.encryption), ...listed('protocol esp integrity', proposal.integrity),
      ]),
      ...[...this.profiles].flatMap(([name, profile]) => [
        `crypto ipsec profile ${name}`, ...profileWords(profile).map((line) => ` ${line}`),
      ]),
      ...limitWords(this.limits).map((words) => `crypto ipsec security-association ${words}`),
      ...[...this.dfBits].map(([nameif, policy]) => `crypto ipsec df-bit ${policy} ${nameif}`),
      ...[...this.fragmentations].map(([nameif, point]) => `crypto ipsec fragmentation ${point} ${nameif}`),
      ...[...this.dynamicMaps.keys()].flatMap((map) => this.dynamicMapLines(map)),
      ...[...this.maps.keys()].flatMap((map) => this.mapLines(map)),
      ...this.identityLines(),
      ...[...this.ikev2Policies].sort(([left], [right]) => left - right).flatMap(([index, policy]) => [
        `crypto ikev2 policy ${index}`, ...listed('encryption', policy.encryption), ...listed('integrity', policy.integrity),
        ...listed('group', policy.group), ...listed('prf', policy.prf), ` lifetime seconds ${policy.lifetime}`,
      ]),
      ...[...this.enabled[2]].map((nameif) => `crypto ikev2 enable ${nameif}`),
      ...(this.aggressiveRefused ? ['crypto ikev1 am-disable'] : []),
      ...[...this.enabled[1]].map((nameif) => `crypto ikev1 enable ${nameif}`),
      ...[...this.ikev1Policies].sort(([left], [right]) => left - right).flatMap(([priority, policy]) => [
        `crypto ikev1 policy ${priority}`, ` authentication ${policy.authentication}`, ` encryption ${policy.encryption}`,
        ` hash ${policy.hash}`, ` group ${policy.group}`, ` lifetime ${policy.lifetime}`,
      ]),
    ];
  }

  dynamicMapLines(map: string): string[] {
    return inOrder(this.dynamicMaps.get(map)).flatMap(([sequence, entry]) => this.entryWords(entry).map((words) => `crypto dynamic-map ${map} ${sequence} ${words}`));
  }

  mapLines(map: string): string[] {
    const applied = [...this.applied].filter(([, name]) => name === map).map(([nameif]) => `crypto map ${map} interface ${nameif}`);
    return [...this.entriesOf(map).flatMap(([sequence, entry]) => this.entryWords(entry).map((words) => `crypto map ${map} ${sequence} ${words}`)), ...applied];
  }

  private entryWords(entry: AsaCryptoMapEntry): string[] {
    const { aggressiveGroup } = entry;
    if (entry.dynamicMap !== undefined) return [`ipsec-isakmp dynamic ${entry.dynamicMap}`];
    return [
      ...(entry.acl === undefined ? [] : [`match address ${entry.acl}`]),
      ...forwardSecrecyWords(entry),
      ...(entry.connectionType === 'bidirectional' ? [] : [`set connection-type ${entry.connectionType}`]),
      ...(entry.peers.length === 0 ? [] : [`set peer ${entry.peers.join(' ')} `]),
      ...(aggressiveGroup === undefined ? [] : [`set ikev1 phase1-mode aggressive${aggressiveGroup === 'default' ? '' : ` group${aggressiveGroup}`}`]),
      ...protectionWords(entry),
      ...(entry.trustpoint === undefined ? [] : [`set trustpoint ${entry.trustpoint}${entry.sendsChain ? ' chain' : ''}`]),
      ...limitWords(entry).map((words) => `set security-association ${words}`),
      ...(entry.natTDisabled ? ['set nat-t-disable'] : []), ...(entry.dfBit === undefined ? [] : [`set df-bit ${entry.dfBit}`]),
      ...(entry.dummyTraffic === undefined ? [] : [`set tfc-packets burst ${entry.dummyTraffic.burst} payload-size ${entry.dummyTraffic.payload} timeout ${entry.dummyTraffic.timeout}`]),
      ...(entry.validatesIcmpErrors ? ['set validate-icmp-errors'] : []),
      ...(entry.reverseRoute === undefined ? [] : [`set reverse-route${entry.reverseRoute === 'dynamic' ? ' dynamic' : ''}`]),
    ];
  }

  private identityLines(): string[] {
    if (this.identity.kind === 'auto') return [];
    return [`crypto isakmp identity ${this.identity.kind}${this.identity.kind === 'key-id' ? ` ${this.identity.value}` : ''}`];
  }

  groupPolicyLines(): string[] {
    return [...this.groupPolicies].flatMap(([name, policy]) => {
      const attributes = policyLines(policy);
      return [
        ...(name === DEFAULT_GROUP_POLICY ? [] : [`group-policy ${name} internal`]),
        ...(attributes.length === 0 ? [] : [`group-policy ${name} attributes`, ...attributes]),
      ];
    });
  }

  groupMapsTo(group: string): boolean { return this.defaultGroup === group || this.groupRules.some((rule) => rule.group === group); }

  groupMapLines(): string[] {
    return [
      ...(['ike-id', 'ou', 'peer-ip', 'rules'] as const).filter((method) => this.groupMethods.has(method) !== DEFAULT_GROUP_METHODS.includes(method))
        .map((method) => `${this.groupMethods.has(method) ? '' : 'no '}tunnel-group-map enable ${method}`),
      ...(this.defaultGroup === undefined ? [] : [`tunnel-group-map default-group ${this.defaultGroup}`]),
      ...this.groupRules.map(({ map, index, group }) => `tunnel-group-map ${map} ${index} ${group}`),
    ];
  }

  tunnelGroupLines(webLines: (group: string) => readonly string[] = () => []): string[] {
    return [...this.tunnelGroups].flatMap(([name, group]) => {
      const { keepalive } = group;
      const general = [
        ...perInterface('address-pool', group.addressPools, (names) => names.join(' ')), ...perInterface('ipv6-address-pool', group.ipv6AddressPools, (names) => names.join(' ')), ...perInterface('authentication-server-group', group.authentication, methodWords),
        ...(group.policy === undefined ? [] : [` default-group-policy ${group.policy}`]),
        ...(group.userFromCertificate === undefined ? [] : [` username-from-certificate ${group.userFromCertificate.join(' ')}`]),
      ];
      const ipsec = [
        ...(group.ikev1Key === undefined ? [] : [` ikev1 pre-shared-key ${group.ikev1Key}`]),
        ...(group.sendsChain ? [' chain'] : []),
        ...(group.trustpoint === undefined ? [] : [` ikev1 trust-point ${group.trustpoint}`]),
        ...(keepalive === undefined ? [] : [` isakmp keepalive ${keepalive.disabled ? 'disable' : `threshold ${keepalive.threshold} retry ${keepalive.retry}`}`]),
        ...(group.remoteKey === undefined ? [] : [` ikev2 remote-authentication ${keyWords(group.remoteKey)}`]),
        ...(group.remoteCertificate ? [' ikev2 remote-authentication certificate'] : []),
        ...(group.localTrustpoint === undefined ? [] : [` ikev2 local-authentication certificate ${group.localTrustpoint}`]),
        ...(group.eap === undefined ? [] : [` ikev2 remote-authentication eap${group.eap.queryIdentity ? ' query-identity' : ''}`]),
        ...perInterface('ikev1 user-authentication', group.userAuthentication, (value) => value),
        ...(group.localKey === undefined ? [] : [` ikev2 local-authentication ${keyWords(group.localKey)}`]),
      ];
      return [
        ...(name in BUILT_IN_TUNNEL_GROUPS ? [] : [`tunnel-group ${name} type ${group.type}`]),
        ...(general.length === 0 ? [] : [`tunnel-group ${name} general-attributes`, ...general]),
        ...(ipsec.length === 0 ? [] : [`tunnel-group ${name} ipsec-attributes`, ...ipsec]),
        ...webLines(name),
      ];
    });
  }
}
