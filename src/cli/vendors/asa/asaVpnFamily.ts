import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { ASA_ENABLED_MODES } from './asaModes';

type Version = 1 | 2;

export interface AsaVpnHost {
  ikePolicy(version: Version, text: string, present: boolean): string;
  ikev1Setting(setting: 'authentication' | 'encryption' | 'hash' | 'group' | 'lifetime', text: string | undefined): string;
  ikev2Setting(setting: 'encryption' | 'integrity' | 'group' | 'prf' | 'lifetime', text: string | undefined): string;
  enableIke(version: Version, nameif: string, present: boolean): string;
  refuseAggressive(refused: boolean): string;
  isakmpIdentity(text: string | undefined): string;
  transformSet(text: string, present: boolean): string;
  openProposal(name: string): string;
  removeProposal(name: string): string;
  protocolEsp(text: string): string;
  openProfile(name: string): string;
  removeProfile(name: string): string;
  profileSetting(text: string, present: boolean): string;
  responderOnly(only: boolean): string;
  globalLimits(text: string, present: boolean): string;
  cryptoMap(text: string, present: boolean): string;
  packetPolicy(setting: 'df-bit' | 'fragmentation', text: string, present: boolean): string;
  dynamicMap(text: string, present: boolean): string;
  tunnelGroupLine(name: string, text: string | undefined, present: boolean): string;
  defaultGroupPolicy(name: string | undefined): string;
  groupTrustpoint(side: 'trustpoint' | 'localTrustpoint', name: string | undefined): string;
  acceptsCertificates(on: boolean): string;
  ikev1Key(key: string | undefined): string;
  ikev2Key(side: 'localKey' | 'remoteKey', typed: string | undefined): string;
  sendsChain(on: boolean): string;
  groupMap(text: string, present: boolean): string;
  keepalive(text: string | undefined): string;
  groupPolicyLine(name: string, text: string | undefined, present: boolean): string;
  namedAttribute(which: 'filter' | 'domain' | 'splitList' | 'groupLock' | 'accessHours', text: string | undefined): string;
  listAttribute(which: 'dnsServers' | 'winsServers' | 'addressPools' | 'ipv6AddressPools', text: string | undefined): string;
  splitPolicy(which: 'splitPolicy' | 'ipv6SplitPolicy', policy: string | undefined): string;
  simultaneousLogins(text: string | undefined): string;
  clientBanner(text: string | undefined): string;
  userPolicy(name: string | undefined): string;
  framedAddress(text: string | undefined): string;
  addressPool(text: string, present: boolean): string;
  addressAssignment(text: string | undefined, present: boolean): string;
  userFromCertificate(text: string | undefined): string;
  groupIpv6AddressPools(text: string, present: boolean): string;
  ipv6AddressPool(text: string, present: boolean): string;
  showIpv6Pool(name: string): string;
  groupAddressPools(text: string, present: boolean): string;
  authenticationServers(text: string, present: boolean): string;
  userAuthentication(text: string, present: boolean): string;
  acceptsEap(queryIdentity: boolean, on: boolean): string;
  showPool(name: string): string;
  vpnMinutes(which: 'idleMinutes' | 'sessionMinutes', text: string | undefined): string;
  tunnelProtocols(text: string | undefined): string;
  permitTunnelled(permits: boolean): string;
  tunnelSetting(text: string, present: boolean): string;
  clearIke(version: Version | undefined, text: string | undefined): string;
  clearIpsec(text: string | undefined): string;
  logoff(text: string): string;
  showIke(version: Version | undefined, detail: boolean): string;
  showIpsec(text: string | undefined): string;
  showSessions(text: string | undefined): string;
}

type Args = Readonly<Record<string, string | undefined>>;

const keywords = (rows: readonly (readonly [string, string])[]): readonly EnumValue[] => rows.map(([keyword, description]) => ({ keyword, description }));

const rest = (name: string, description: string, alternatives: readonly EnumValue[] = [], optional = false): ArgumentSpec => ({
  name, type: 'REST', description, ...(alternatives.length > 0 ? { alternatives, leadingOnly: true } : {}), ...(optional ? { optional: true } : {}),
});

const word = (name: string, description: string): ArgumentSpec => ({ name, type: 'WORD', description });

const VALUE_OR_NONE = keywords([['none', 'No value, and none inherited'], ['value', 'Value of the attribute']]);
const NAMED_ATTRIBUTES = [['vpn-access-hours', 'accessHours', 'Enter name of a configured time-range policy'], ['vpn-filter', 'filter', 'Enter name of a configured ACL to apply to users'], ['group-lock', 'groupLock', 'Enter name of an existing tunnel-group that the user is required to connect with']] as const;
const POLICY_NAMES = [['default-domain', 'domain', 'Configure the default domain name given to users of this group'], ['split-tunnel-network-list', 'splitList', 'Configure the name of the access list for split tunnels']] as const;
const LIST_ATTRIBUTES = [['ipv6-address-pools', 'ipv6AddressPools', 'Configure list of up to 6 IPv6 address pools'], ['address-pools', 'addressPools', 'Configure list of up to 6 address pools'], ['dns-server', 'dnsServers', 'Configure the primary and secondary DNS servers'], ['wins-server', 'winsServers', 'Configure the primary and secondary WINS servers']] as const;

const PACKET_POLICIES = [
  ['df-bit', 'DF bit policy of an interface', [['clear-df', 'Clear the DF bit of the outer header'], ['copy-df', 'Copy the DF bit of the original packet'], ['set-df', 'Set the DF bit of the outer header']]],
  ['fragmentation', 'Fragmentation policy of an interface', [['after-encryption', 'Fragment after encryption'], ['before-encryption', 'Fragment before encryption']]],
] as const;

const KEY = rest('key', 'Enter an alphanumeric string between 1-128 characters', keywords([['hex', 'Hexadecimal pre-shared key']]));

const AES = [['aes', 'aes encryption'], ['aes-192', 'aes-192 encryption'], ['aes-256', 'aes-256 encryption']] as const;
const GCM = [['aes-gcm', 'aes-gcm encryption'], ['aes-gcm-192', 'aes-gcm-192 encryption'], ['aes-gcm-256', 'aes-gcm-256 encryption']] as const;
const SHA = [['sha', 'set hash sha1'], ['sha256', 'set hash sha256'], ['sha384', 'set hash sha384'], ['sha512', 'set hash sha512']] as const;
const groups = (numbers: readonly number[]): readonly EnumValue[] => keywords(numbers.map((group) => [String(group), `Diffie-Hellman group ${group}`]));

const IKEV1_SETTINGS = [
  ['authentication', 'Set authentication method (pre-share or rsa-sig)', keywords([['pre-share', 'set auth pre-share'], ['rsa-sig', 'set auth rsa-sig']])],
  ['encryption', 'Set encryption algorithm', keywords(AES)],
  ['hash', 'Set hash algorithm', keywords([SHA[0]])],
  ['group', 'Set Diffie-Hellman group', groups([14, 15, 16])],
  ['lifetime', 'Set IKEV1 SA lifetime (seconds)', []],
] as const;

const IKEV2_SETTINGS = [
  ['encryption', 'Configure one or more encryption algorithm', keywords([...AES, ...GCM])],
  ['integrity', 'Configure one or more integrity algorithm', keywords([...SHA, ['null', 'set hash null']])],
  ['group', 'Configure one or more DH groups', groups([14, 15, 16, 19, 20, 21, 31])],
  ['prf', 'Configure one or more hash algorithm', keywords(SHA)],
  ['lifetime', 'Configure the ikev2 lifetime', keywords([['seconds', 'lifetime in seconds']])],
] as const;

const PROFILE_SET = keywords([
  ['ikev1', 'Configure IKEv1 policy'], ['ikev2', 'Configure IKEv2 policy'], ['pfs', 'Specify pfs settings'], ['security-association', 'Security association parameters'],
]);

const TUNNEL_SET = keywords([
  ['destination', 'Destination of tunnel'], ['mode', 'Tunnel encapsulation method'], ['protection', 'Enable tunnel protection'], ['source', 'Source of tunnel packets'],
]);

const GROUP_SECTIONS = keywords([
  ['general-attributes', 'Enter the general-attributes sub command mode'], ['ipsec-attributes', 'Enter the ipsec-attributes sub command mode'], ['type', 'Enter the type of this group-policy'], ['webvpn-attributes', 'Enter the webvpn-attributes sub command mode'],
]);

const IPSEC_SCOPES = keywords([
  ['detail', 'Show details'], ['entry', 'Show IPsec SAs sorted by peer address'], ['identity', 'Show IPsec SAs without the ESP blocks'],
  ['map', 'Show IPsec SAs of a crypto map'], ['peer', 'Show IPsec SAs of a peer'],
]);

const SA_CLEARED = keywords([
  ['counters', 'Clear IPsec SA counters'], ['entry', 'Clear the IPsec SA of an address, a protocol and an SPI'], ['map', 'Clear the IPsec SAs of a crypto map'], ['peer', 'Clear the IPsec SAs of a peer'],
]);

const SESSIONS = keywords([
  ['anyconnect', 'Show AnyConnect VPN client sessions'], ['webvpn', 'Show clientless SSL VPN sessions'],
  ['detail', 'Show detailed output'], ['filter', 'Filter the output'], ['index', 'Show the session with this index'], ['l2l', 'Show LAN-to-LAN sessions'],
  ['ra-ikev1-ipsec', 'Show IKEv1 IPsec remote access sessions'], ['ra-ikev2-ipsec', 'Show IKEv2 IPsec remote access sessions'], ['summary', 'Show VPN session summary'],
]);

const LEAVING = keywords([
  ['anyconnect', 'AnyConnect VPN client sessions'], ['webvpn', 'Clientless SSL VPN sessions'],
  ['all', 'All sessions'], ['index', 'The session with this index'], ['ipaddress', 'The sessions of an IP address'], ['l2l', 'LAN-to-LAN sessions'], ['name', 'The sessions of a user'],
  ['ra-ikev1-ipsec', 'IKEv1 remote access sessions'], ['ra-ikev2-ipsec', 'IKEv2 remote access sessions'], ['protocol', 'The sessions that use a protocol'], ['tunnel-group', 'The sessions of a tunnel group'],
]);

export function asaVpnFamily(host: () => AsaVpnHost): CommandSpec[] {
  const spec = (
    id: string, path: readonly CommandStep[], description: string, modes: readonly string[], run: (args: Args) => string, undo?: (args: Args) => string, bareUndo = false,
  ): CommandSpec => ({
    id, path, description, modes, minPrivilege: modes === ASA_ENABLED_MODES && path[0] === 'show' ? 1 : 15,
    run: (_session: unknown, args: Args) => run(args),
    ...(undo ? { undo: (_session: unknown, args: Args) => undo(args) } : {}), ...(bareUndo ? { undoOmitsArguments: true } : {}),
  } as unknown as CommandSpec);

  const setting = (mode: string, path: readonly string[], argument: ArgumentSpec, description: string, set: (text: string | undefined) => string): CommandSpec =>
    spec(`${mode}-${path.join('-')}`, [...path, argument], description, [mode], (args) => set(args[argument.name]), () => set(undefined), true);

  const versions = [1, 2] as const;

  const shared = (mode: string): CommandSpec[] => [
    ...NAMED_ATTRIBUTES.map(([word_, which, description]) => setting(mode, [word_], rest('value', description, VALUE_OR_NONE), description, (text) => host().namedAttribute(which, text))),
    setting(mode, ['vpn-idle-timeout'], rest('minutes', '<1-35791394>  Number of minutes', keywords([['none', 'No idle timeout']])), 'Enter idle timeout period in minutes', (text) => host().vpnMinutes('idleMinutes', text)),
    setting(mode, ['vpn-session-timeout'], rest('minutes', '<1-35791394>  Number of minutes', keywords([['none', 'No session timeout']])), 'Enter maximum user connection time in minutes', (text) => host().vpnMinutes('sessionMinutes', text)),
    setting(mode, ['vpn-simultaneous-logins'], word('logins', '<0-2147483647>  Number of simultaneous logins'), 'Enter maximum number of simultaneous logins allowed', (text) => host().simultaneousLogins(text)),
    setting(mode, ['vpn-tunnel-protocol'], rest('protocols', 'Permitted tunneling protocols', keywords([
      ['ikev1', 'IKE version 1'], ['ikev2', 'IKE version 2'], ['l2tp-ipsec', 'L2TP using IPSec for security'], ['ssl-client', 'SSL VPN Client'], ['ssl-clientless', 'Clientless SSL VPN'],
    ])), 'Enter permitted tunneling protocols', (text) => host().tunnelProtocols(text)),
  ];

  const both = (mode: string, path: readonly string[], text: string, description: string, set: (text: string, present: boolean) => string): CommandSpec => (
    spec(`${mode}-${path.join('-')}`, [...path, rest('text', text)], description, [mode], (args) => set(args.text ?? '', true), (args) => set(args.text ?? '', false)));

  const remoteAccess: CommandSpec[] = [
    ...LIST_ATTRIBUTES.map(([word_, which, description]) => setting('config-group-policy', [word_], rest('values', description, VALUE_OR_NONE), description, (text) => host().listAttribute(which, text))),
    ...POLICY_NAMES.map(([word_, which, description]) => setting('config-group-policy', [word_], rest('value', description, VALUE_OR_NONE), description, (text) => host().namedAttribute(which, text))),
    ...([['split-tunnel-policy', 'splitPolicy'], ['ipv6-split-tunnel-policy', 'ipv6SplitPolicy']] as const).map(([keyword, which]) => setting('config-group-policy', [keyword], { name: 'policy', type: 'ENUM', description: 'Split tunneling policy', values: keywords([
      ['excludespecified', 'Exclude only networks specified by the split-tunnel-network-list'], ['tunnelall', 'Tunnel everything'], ['tunnelspecified', 'Tunnel only networks specified by the split-tunnel-network-list'],
    ]) } as ArgumentSpec, 'Select method for how split tunnels should be handled', (policy) => host().splitPolicy(which, policy))),
    setting('config-group-policy', ['banner'], rest('banner', 'Text shown to the client', VALUE_OR_NONE), 'Configure a banner displayed to the remote clients', (text) => host().clientBanner(text)),
    setting('config-username', ['vpn-group-policy'], word('name', 'Name of the group policy'), 'Enter name of a group-policy to inherit attributes from', (name) => host().userPolicy(name)),
    setting('config-username', ['vpn-framed-ip-address'], rest('address', 'IP address and mask'), 'Enter the IP address and the net mask to be assigned to the client', (text) => host().framedAddress(text)),
    both('config', ['ipv6', 'local', 'pool'], 'Name, first address with its prefix length, number of addresses', 'Define a local pool of IPv6 addresses', (text, present) => host().ipv6AddressPool(text, present)),
    both('config', ['ip', 'local', 'pool'], 'Name, first-last addresses, mask', 'Define a local pool of IP addresses', (text, present) => host().addressPool(text, present)),
    spec('config-vpn-addr-assign', ['vpn-addr-assign', rest('source', 'Source of the addresses', keywords([
      ['aaa', 'Allow AAA servers to specify an IP address'], ['local', 'Allow local pools to specify an IP address'],
    ]))], 'Global settings for VPN IP address assignment policy', ['config'], (args) => host().addressAssignment(args.source, true), (args) => host().addressAssignment(args.source, false), true),
    both('config-tunnel-general', ['ipv6-address-pool'], '(interface) and names of the pools', 'Enter a list of IPv6 address pools to assign addresses from', (text, present) => host().groupIpv6AddressPools(text, present)),
    both('config-tunnel-general', ['address-pool'], '(interface) and names of the pools', 'Enter a list of address pools to assign addresses from', (text, present) => host().groupAddressPools(text, present)),
    both('config-tunnel-general', ['authentication-server-group'], '(interface), server group and LOCAL', 'Enter name of the authentication server group', (text, present) => host().authenticationServers(text, present)),
    setting('config-tunnel-general', ['username-from-certificate'], rest('fields', 'Primary and secondary attributes, or use-entire-name'), 'The DN of the peer certificate used as username for authorization', (text) => host().userFromCertificate(text)),
    both('config-tunnel-ipsec', ['ikev1', 'user-authentication'], '(interface) none or xauth', 'Set the IKEv1 user authentication method', (text, present) => host().userAuthentication(text, present)),
    spec('config-tunnel-ipsec-eap', ['ikev2', 'remote-authentication', 'eap'], 'Authenticate the remote user with EAP', ['config-tunnel-ipsec'], () => host().acceptsEap(false, true), () => host().acceptsEap(false, false)),
    spec('config-tunnel-ipsec-eap-identity', ['ikev2', 'remote-authentication', 'eap', 'query-identity'], 'Request the EAP identity from the peer', ['config-tunnel-ipsec'], () => host().acceptsEap(true, true), () => host().acceptsEap(true, false)),
    spec('show-ipv6-local-pool', ['show', 'ipv6', 'local', 'pool', word('name', 'Name of the address pool')], 'Show the addresses of an IPv6 pool', ASA_ENABLED_MODES, (args) => host().showIpv6Pool(args.name ?? '')),
    spec('show-ip-local-pool', ['show', 'ip', 'local', 'pool', word('name', 'Name of the address pool')], 'Show the addresses of a pool', ASA_ENABLED_MODES, (args) => host().showPool(args.name ?? '')),
  ];

  return [
    ...versions.flatMap((version) => [
      spec(`ikev${version}-policy`, ['crypto', `ikev${version}`, 'policy', rest('priority', '<1-65535>  Priority of the policy')], `Set IKEV${version} policy suite`, ['config'],
        (args) => host().ikePolicy(version, args.priority ?? '', true), (args) => host().ikePolicy(version, args.priority ?? '', false)),
      spec(`ikev${version}-enable`, ['crypto', `ikev${version}`, 'enable', word('nameif', 'Name of the interface')], `Enable IKEV${version} on the specified interface`, ['config'],
        (args) => host().enableIke(version, args.nameif ?? '', true), (args) => host().enableIke(version, args.nameif ?? '', false)),
    ]),
    spec('ikev1-am-disable', ['crypto', 'ikev1', 'am-disable'], 'Disable inbound aggressive mode connections', ['config'],
      () => host().refuseAggressive(true), () => host().refuseAggressive(false)),
    spec('isakmp-identity', ['crypto', 'isakmp', 'identity', rest('identity', 'Identity sent to the peer', keywords([
      ['address', 'Use the IP address of the interface'], ['auto', 'Identity automatically determined by the connection type'], ['hostname', 'Use the hostname of the device'], ['key-id', 'Use the specified key-id'],
    ]))], 'Set identity type (address, hostname or key-id)', ['config'], (args) => host().isakmpIdentity(args.identity), () => host().isakmpIdentity(undefined), true),
    ...IKEV1_SETTINGS.map(([name, description, values]) => setting('config-ikev1-policy', [name], rest('value', description, values), description, (text) => host().ikev1Setting(name, text))),
    ...IKEV2_SETTINGS.map(([name, description, values]) => setting('config-ikev2-policy', [name], rest('value', description, values), description, (text) => host().ikev2Setting(name, text))),

    spec('ipsec-transform-set', ['crypto', 'ipsec', 'ikev1', 'transform-set', rest('set', 'Transform set name and transforms')], 'Define transform and settings', ['config'],
      (args) => host().transformSet(args.set ?? '', true), (args) => host().transformSet(args.set ?? '', false)),
    spec('ipsec-proposal', ['crypto', 'ipsec', 'ikev2', 'ipsec-proposal', word('name', 'Name of the proposal')], 'Configure IKEv2 IPSec Policy', ['config'],
      (args) => host().openProposal(args.name ?? ''), (args) => host().removeProposal(args.name ?? '')),
    spec('ipsec-proposal-protocol', ['protocol', rest('protocol', 'Protocol and algorithms', keywords([['esp', 'IPsec Encapsulating Security Payload']]))],
      'Configure a protocol for the IPSec proposal', ['config-ipsec-proposal'], (args) => host().protocolEsp(args.protocol ?? '')),
    spec('ipsec-profile', ['crypto', 'ipsec', 'profile', word('name', 'Name of the profile')], 'Configure an ipsec policy profile', ['config'],
      (args) => host().openProfile(args.name ?? ''), (args) => host().removeProfile(args.name ?? '')),
    spec('ipsec-profile-set', ['set', rest('setting', 'Profile settings', PROFILE_SET)], 'Configure crypto ipsec profile policies', ['config-ipsec-profile'],
      (args) => host().profileSetting(args.setting ?? '', true), (args) => host().profileSetting(args.setting ?? '', false)),
    spec('ipsec-profile-responder', ['responder-only'], 'Set the tunnel interface to responder only mode', ['config-ipsec-profile'],
      () => host().responderOnly(true), () => host().responderOnly(false)),
    spec('ipsec-lifetime', ['crypto', 'ipsec', 'security-association', rest('lifetime', 'Security association lifetime', keywords([['lifetime', 'Security association lifetime']]))],
      'Set security association parameters', ['config'], (args) => host().globalLimits(args.lifetime ?? '', true), (args) => host().globalLimits(args.lifetime ?? '', false)),
    ...PACKET_POLICIES.map(([setting, description, values]) => spec(`ipsec-${setting}`, ['crypto', 'ipsec', setting, rest('policy', description, keywords(values))], description, ['config'],
      (args) => host().packetPolicy(setting, args.policy ?? '', true), (args) => host().packetPolicy(setting, args.policy ?? '', false))),
    spec('crypto-dynamic-map', ['crypto', 'dynamic-map', rest('map', 'Dynamic crypto map name, sequence and settings')], 'Configure a dynamic crypto map', ['config'],
      (args) => host().dynamicMap(args.map ?? '', true), (args) => host().dynamicMap(args.map ?? '', false)),
    spec('crypto-map', ['crypto', 'map', rest('map', 'Crypto map name, sequence and settings')], 'Configure a crypto map', ['config'],
      (args) => host().cryptoMap(args.map ?? '', true), (args) => host().cryptoMap(args.map ?? '', false)),

    spec('tunnel-group', ['tunnel-group', word('name', 'Name of the tunnel group'), rest('section', 'Tunnel group section', GROUP_SECTIONS, true)],
      'Create and manage the database of connection specific records for IPSec connections', ['config'],
      (args) => host().tunnelGroupLine(args.name ?? '', args.section, true), (args) => host().tunnelGroupLine(args.name ?? '', args.section, false)),
    setting('config-tunnel-general', ['default-group-policy'], word('name', 'Name of the group policy'), 'Enter name of the default group policy', (name) => host().defaultGroupPolicy(name)),
    setting('config-tunnel-ipsec', ['ikev1', 'pre-shared-key'], word('key', 'Enter an alphanumeric string between 1-128 characters'), 'Associate a pre-shared key with the connection policy',
      (key) => host().ikev1Key(key)),
    setting('config-tunnel-ipsec', ['ikev2', 'local-authentication', 'pre-shared-key'], KEY, 'Configure the local pre-shared-key used to authenticate to the remote peer',
      (key) => host().ikev2Key('localKey', key)),
    setting('config-tunnel-ipsec', ['ikev2', 'remote-authentication', 'pre-shared-key'], KEY, 'Configure the pre-shared-key used to authenticate the remote peer',
      (key) => host().ikev2Key('remoteKey', key)),
    setting('config-tunnel-ipsec', ['ikev1', 'trust-point'], word('trustpoint', 'Trustpoint that identifies the certificate to be sent to the IKE peer'), 'Select the trustpoint of the IKEv1 certificate',
      (name) => host().groupTrustpoint('trustpoint', name)),
    setting('config-tunnel-ipsec', ['ikev2', 'local-authentication', 'certificate'], word('trustpoint', 'Trustpoint that identifies the certificate to send to the remote peer'), 'Select the trustpoint of the IKEv2 certificate',
      (name) => host().groupTrustpoint('localTrustpoint', name)),
    spec('config-tunnel-ipsec-remote-certificate', ['ikev2', 'remote-authentication', 'certificate'], 'Authenticate the remote peer with its certificate', ['config-tunnel-ipsec'],
      () => host().acceptsCertificates(true), () => host().acceptsCertificates(false)),
    setting('config-tunnel-ipsec', ['isakmp', 'keepalive'], rest('keepalive', 'Keepalive settings', keywords([
      ['disable', 'Disable IKE keepalives'], ['retry', 'Interval between retries'], ['threshold', 'Idle time before keepalives start'],
    ])), 'Configure ISAKMP keepalives', (text) => host().keepalive(text)),

    spec('config-tunnel-ipsec-chain', ['chain'], 'Send the certificate chain', ['config-tunnel-ipsec'], () => host().sendsChain(true), () => host().sendsChain(false)),
    spec('tunnel-group-map', ['tunnel-group-map', rest('mapping', 'Certificate map, rule and tunnel group', keywords([
      ['default-group', 'Tunnel group used when no other method gives one'], ['enable', 'Method that derives the tunnel group from a certificate'],
    ]))], 'Map certificate-based sessions to tunnel groups', ['config'], (args) => host().groupMap(args.mapping ?? '', true), (args) => host().groupMap(args.mapping ?? '', false)),

    spec('group-policy', ['group-policy', word('name', 'Name of the group policy'), rest('form', 'Group policy form', keywords([
      ['attributes', 'Enter the attributes sub command mode'], ['internal', 'Enter this keyword to specify an internal group policy'],
    ]), true)], 'Configure or remove a group policy', ['config'],
      (args) => host().groupPolicyLine(args.name ?? '', args.form, true), (args) => host().groupPolicyLine(args.name ?? '', args.form, false)),
    ...['config-group-policy', 'config-username'].flatMap(shared),
    ...remoteAccess,

    spec('sysopt-permit-vpn', ['sysopt', 'connection', 'permit-vpn'], 'Implicitly permit any packet that came from an IPSec tunnel', ['config'],
      () => host().permitTunnelled(true), () => host().permitTunnelled(false)),
    spec('tunnel', ['tunnel', rest('setting', 'Tunnel settings', TUNNEL_SET)], 'Protocol-over-protocol tunneling', ['config-if'],
      (args) => host().tunnelSetting(args.setting ?? '', true), (args) => host().tunnelSetting(args.setting ?? '', false)),

    ...([['ikev1', 1], ['ikev2', 2], ['isakmp', undefined]] as const).flatMap(([name, version]) => [
      spec(`show-crypto-${name}-sa`, ['show', 'crypto', name, 'sa'], `Show ${name} SAs`, ASA_ENABLED_MODES, () => host().showIke(version, false)),
      spec(`show-crypto-${name}-sa-detail`, ['show', 'crypto', name, 'sa', 'detail'], `Show ${name} SAs in detail`, ASA_ENABLED_MODES, () => host().showIke(version, true)),
      spec(`clear-crypto-${name}`, ['clear', 'crypto', name, rest('scope', 'SAs to clear', keywords([['sa', `Clear ${name} SAs`]]), true)], `Clear ${name} SAs`, ASA_ENABLED_MODES,
        (args) => host().clearIke(version, args.scope)),
    ]),
    ...([['crypto', 'ipsec', 'sa'], ['ipsec', 'sa']] as const).flatMap((path) => [
      spec(`show-${path.join('-')}`, ['show', ...path, rest('scope', 'IPsec SAs to display', IPSEC_SCOPES, true)], 'Show IPsec SAs', ASA_ENABLED_MODES, (args) => host().showIpsec(args.scope)),
      spec(`clear-${path.join('-')}`, ['clear', ...path, rest('scope', 'IPsec SAs to clear', SA_CLEARED, true)], 'Clear IPsec SAs', ASA_ENABLED_MODES, (args) => host().clearIpsec(args.scope)),
    ]),
    spec('show-vpn-sessiondb', ['show', 'vpn-sessiondb', rest('scope', 'Sessions to display', SESSIONS, true)], 'Show VPN session information', ASA_ENABLED_MODES, (args) => host().showSessions(args.scope)),
    spec('vpn-sessiondb-logoff', ['vpn-sessiondb', 'logoff', rest('sessions', 'Sessions to log off', LEAVING)], 'Log off VPN sessions', ASA_ENABLED_MODES, (args) => host().logoff(args.sessions ?? '')),
  ];
}
