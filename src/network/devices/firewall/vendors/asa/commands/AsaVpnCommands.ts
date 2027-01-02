import { Ipv6AddressPool } from '../vpn/Ipv6AddressPool';
import type { AsaVpnHost } from '@/cli/vendors/asa/asaVpnFamily';
import { isValidIPv4 } from '@/network/core/ip';
import { IPAddress } from '@/network/core/types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { DEFAULT_GROUP_POLICY, type AsaGroupPolicy, type AsaMinutes, type AsaSplitPolicy, type AsaUserAttributes, type ListAttribute, type NameAttribute } from '../vpn/AsaGroupPolicies';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import {
  BUILT_IN_TUNNEL_GROUPS, DEFAULT_GROUP_METHODS, DEFAULT_KEEPALIVE, DUMMY_TRAFFIC_RANGES, type AsaDfBit, type AsaDummyTraffic, type AsaFragmentation, type AsaGroupMethod,
  type AsaCryptoMapEntry, type AsaIkev1Policy, type AsaIkev2Policy, type AsaIpsecChoices, type AsaIpsecProfile, type AsaIpsecProposal,
  type AsaTunnelGroup, type AsaTunnelInterface, type AsaVpnConfiguration, type IkeVersion, type SecurityAssociationLimits,
} from '../vpn/AsaVpnConfiguration';
import type { AsaModeControl } from './AsaAccessCommands';
import { AsaVpnViews, SSL_KIND, CLIENTLESS_KIND } from './AsaVpnViews';
import { readCertificateUserFields } from '../vpn/CertificateUser';

const POLICY_CEILING = 65535;
const CHOICES_CEILING = 11;
const PEERS_CEILING = 10;
const NAME_CEILING = 64;
const KEY_CEILING = 128;
const FOREVER = 2147483647;
const MINUTES_CEILING = 35791394;
const TUNNEL_PROTOCOLS = ['ikev1', 'ikev2', 'l2tp-ipsec', 'ssl-client', 'ssl-clientless'];
const IKEV1_CIPHERS = ['aes', 'aes-192', 'aes-256'];
const IKEV1_GROUPS = [14, 15, 16];
const IKE_GROUPS = [14, 15, 16, 19, 20, 21, 31];
const IKEV2_CHOICES: Readonly<Record<'encryption' | 'integrity' | 'prf', readonly string[]>> = {
  encryption: ['aes', 'aes-192', 'aes-256', 'aes-gcm', 'aes-gcm-192', 'aes-gcm-256'],
  integrity: ['sha', 'sha256', 'sha384', 'sha512', 'null'], prf: ['sha', 'sha256', 'sha384', 'sha512'],
};
const PROPOSAL_CHOICES: Readonly<Record<'encryption' | 'integrity', readonly string[]>> = {
  encryption: ['aes', 'aes-192', 'aes-256', 'aes-gcm', 'aes-gcm-192', 'aes-gcm-256', 'null'], integrity: ['sha-1', 'sha-256', 'sha-384', 'sha-512', 'null'],
};
const ESP_CIPHERS = ['esp-aes', 'esp-aes-192', 'esp-aes-256', 'esp-null'];
const ESP_HASHES = ['esp-sha-hmac', 'esp-none'];
const POOLS_CEILING = 6;
const REUSE_DELAY_CEILING = 480;
const NAME_SERVERS_CEILING = 2;
const NARROW_MASKS = ['255.255.255.254', '255.255.255.255'];
const EAP_NEEDS_CERTIFICATE = 'ERROR: The local-authentication method is required to be certificate based\nif remote-authentication allows EAP';
const GROUP_METHODS: readonly AsaGroupMethod[] = ['ike-id', 'ou', 'peer-ip', 'rules'];
const DF_BITS: readonly AsaDfBit[] = ['clear-df', 'copy-df', 'set-df'];
const FRAGMENTATION_POINTS: readonly AsaFragmentation[] = ['after-encryption', 'before-encryption'];
const TUNNEL_GROUP_TYPES = ['ipsec-l2l', 'remote-access', 'webvpn'];

const freshIkev1Policy = (): AsaIkev1Policy => ({ authentication: 'pre-share', encryption: 'aes', hash: 'sha', group: 14, lifetime: 86400 });
const freshIkev2Policy = (): AsaIkev2Policy => ({ encryption: ['aes'], integrity: ['sha'], group: [14], prf: ['sha'], lifetime: 86400 });

const among = (values: readonly string[]) => (word: string): string | undefined => (values.includes(word) ? word : undefined);

const wholeWithin = (least: number, most: number) => (word: string): number | undefined => (
  /^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);

const groupTyped = (word: string): number | undefined => {
  const group = Number(/^group(\d+)$/.exec(word)?.[1]);
  return IKE_GROUPS.includes(group) ? group : undefined;
};

const blankEntry = (): AsaCryptoMapEntry => ({ ikev1Sets: [], ikev2Proposals: [], peers: [], connectionType: 'bidirectional' });

export class AsaVpnCommands implements AsaVpnHost {
  readonly views: AsaVpnViews;
  private ikev1Policy?: AsaIkev1Policy;
  private ikev2Policy?: AsaIkev2Policy;
  private proposal?: AsaIpsecProposal;
  private profile?: AsaIpsecProfile;
  private tunnelGroup?: AsaTunnelGroup;
  private tunnelGroupName = '';
  private groupPolicy?: { readonly name: string; readonly attributes: AsaGroupPolicy };
  private tunnel?: AsaTunnelInterface;
  private user?: AsaUserAttributes;

  constructor(private readonly fw: AsaFirewall, private readonly modes: AsaModeControl) { this.views = new AsaVpnViews(fw); }

  private get configuration(): AsaVpnConfiguration { return this.fw.siteToSite().configuration; }

  private settled(): string { this.fw.siteToSite().apply(); return ''; }

  forgetSelection(): void {
    this.ikev1Policy = this.ikev2Policy = this.proposal = this.profile = this.tunnelGroup = this.groupPolicy = this.tunnel = this.user = undefined;
  }

  private open(mode: string): string { this.modes.enter(mode); return ''; }

  ikePolicy(version: IkeVersion, text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const priority = words.require(wholeWithin(1, POLICY_CEILING));
    words.finish();
    const policies: Map<number, unknown> = version === 1 ? this.configuration.ikev1Policies : this.configuration.ikev2Policies;
    if (!present) return policies.delete(priority) ? this.settled() : ASA_INVALID_INPUT;
    this.forgetSelection();
    if (!policies.has(priority)) policies.set(priority, version === 1 ? freshIkev1Policy() : freshIkev2Policy());
    if (version === 1) this.ikev1Policy = this.configuration.ikev1Policies.get(priority);
    else this.ikev2Policy = this.configuration.ikev2Policies.get(priority);
    this.settled();
    return this.open(version === 1 ? 'config-ikev1-policy' : 'config-ikev2-policy');
  }

  ikev1Setting(setting: keyof AsaIkev1Policy, text: string | undefined): string {
    const policy = this.ikev1Policy!;
    if (text === undefined) { Object.assign(policy, { [setting]: freshIkev1Policy()[setting] }); return this.settled(); }
    const words = WordCursor.of(text);
    if (setting === 'authentication') policy.authentication = words.require((word) => (word === 'pre-share' || word === 'rsa-sig' ? word : undefined));
    else if (setting === 'encryption') policy.encryption = words.require(among(IKEV1_CIPHERS));
    else if (setting === 'hash') policy.hash = words.require(among(['sha']));
    else if (setting === 'group') policy.group = words.require((word) => (IKEV1_GROUPS.includes(Number(word)) ? Number(word) : undefined));
    else policy.lifetime = words.require(wholeWithin(120, FOREVER));
    words.finish();
    return this.settled();
  }

  ikev2Setting(setting: keyof AsaIkev2Policy, text: string | undefined): string {
    const policy = this.ikev2Policy!;
    if (text === undefined) { Object.assign(policy, { [setting]: freshIkev2Policy()[setting] }); return this.settled(); }
    const words = WordCursor.of(text);
    if (setting === 'lifetime') {
      words.accept('seconds');
      policy.lifetime = words.require(wholeWithin(120, FOREVER));
    } else if (setting === 'group') policy.group = this.several(words, (word) => (IKE_GROUPS.includes(Number(word)) ? Number(word) : undefined));
    else policy[setting] = this.several(words, among(IKEV2_CHOICES[setting]));
    words.finish();
    return this.settled();
  }

  private several<T>(words: WordCursor, read: (word: string) => T | undefined): T[] {
    const chosen: T[] = [];
    do chosen.push(words.require(read)); while (!words.done());
    return [...new Set(chosen)];
  }

  enableIke(version: IkeVersion, nameif: string, present: boolean): string {
    const enabled = this.configuration.enabled[version];
    if (present && this.fw.portNamed(nameif) === undefined) return ASA_INVALID_INPUT;
    if (present) enabled.add(nameif);
    else if (!enabled.delete(nameif)) return ASA_INVALID_INPUT;
    return this.settled();
  }

  refuseAggressive(refused: boolean): string { this.configuration.aggressiveRefused = refused; return this.settled(); }

  isakmpIdentity(text: string | undefined): string {
    const words = WordCursor.of(text ?? 'auto');
    const kind = words.require((word) => (word === 'auto' || word === 'address' || word === 'hostname' || word === 'key-id' ? word : undefined));
    this.configuration.identity = kind === 'key-id' ? { kind, value: words.take() } : { kind };
    words.finish();
    return this.settled();
  }

  transformSet(text: string, present: boolean): string {
    const { transformSets } = this.configuration;
    const words = WordCursor.of(text);
    const name = words.require((word) => (word.length <= NAME_CEILING ? word : undefined));
    const known = transformSets.get(name);
    if (!present) {
      if (known === undefined) return ASA_INVALID_INPUT;
      if (words.accept('mode')) { words.expect('transport'); words.finish(); known.transport = false; return this.settled(); }
      transformSets.delete(name);
      return this.settled();
    }
    if (words.accept('mode')) {
      words.expect('transport');
      words.finish();
      if (known === undefined) return ASA_INVALID_INPUT;
      known.transport = true;
      return this.settled();
    }
    const encryption = words.require(among(ESP_CIPHERS));
    const authentication = words.done() ? 'esp-none' : words.require(among(ESP_HASHES));
    words.finish();
    transformSets.set(name, { encryption, authentication, transport: known?.transport ?? false });
    return this.settled();
  }

  openProposal(name: string): string {
    if (name.length > NAME_CEILING) return ASA_INVALID_INPUT;
    this.forgetSelection();
    this.proposal = this.configuration.proposals.get(name) ?? { encryption: ['aes'], integrity: ['sha-1'] };
    this.configuration.proposals.set(name, this.proposal);
    this.settled();
    return this.open('config-ipsec-proposal');
  }

  removeProposal(name: string): string { return this.configuration.proposals.delete(name) ? this.settled() : ASA_INVALID_INPUT; }

  protocolEsp(text: string): string {
    const words = WordCursor.of(text);
    words.expect('esp');
    const what = words.require((word) => (word === 'encryption' || word === 'integrity' ? word : undefined));
    this.proposal![what] = this.several(words, among(PROPOSAL_CHOICES[what]));
    return this.settled();
  }

  openProfile(name: string): string {
    if (name.length > NAME_CEILING) return ASA_INVALID_INPUT;
    this.forgetSelection();
    this.profile = this.configuration.profiles.get(name) ?? { ikev1Sets: [], ikev2Proposals: [], responderOnly: false };
    this.configuration.profiles.set(name, this.profile);
    this.settled();
    return this.open('config-ipsec-profile');
  }

  removeProfile(name: string): string {
    return !this.configuration.profileInUse(name) && this.configuration.profiles.delete(name) ? this.settled() : ASA_INVALID_INPUT;
  }

  profileSetting(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    this.choose(words, this.profile!, present);
    words.finish();
    return this.settled();
  }

  responderOnly(only: boolean): string { this.profile!.responderOnly = only; return this.settled(); }

  private choose(words: WordCursor, choices: AsaIpsecChoices, present: boolean): void {
    const { transformSets, proposals } = this.configuration;
    if (words.accept('ikev1')) {
      words.expect('transform-set');
      choices.ikev1Sets = this.chosenNames(words, choices.ikev1Sets, transformSets, present);
    } else if (words.accept('ikev2')) {
      words.expect('ipsec-proposal');
      choices.ikev2Proposals = this.chosenNames(words, choices.ikev2Proposals, proposals, present);
    } else if (words.accept('pfs')) {
      const group = words.done() ? 14 : words.require(groupTyped);
      choices.pfsGroup = present ? group : undefined;
    } else {
      words.expect('security-association');
      this.limits(words, choices, present);
    }
  }

  private chosenNames(words: WordCursor, held: readonly string[], known: ReadonlyMap<string, unknown>, present: boolean): string[] {
    if (!present && words.done()) return [];
    const typed = this.several(words, (word) => (!present || known.has(word) ? word : undefined));
    if (!present) return held.filter((name) => !typed.includes(name));
    const chosen = [...new Set([...held, ...typed])];
    return chosen.length > CHOICES_CEILING ? words.refuse() : chosen;
  }

  private limits(words: WordCursor, limits: SecurityAssociationLimits, present: boolean): void {
    words.expect('lifetime');
    if (!present && words.done()) { limits.seconds = limits.kilobytes = undefined; return; }
    do {
      const unit = words.require((word) => (word === 'seconds' || word === 'kilobytes' ? word : undefined));
      const read = unit === 'seconds' ? wholeWithin(120, 214783647) : (word: string) => (word === 'unlimited' ? word : wholeWithin(10, FOREVER)(word));
      const value = !present && words.done() ? undefined : words.require<number | 'unlimited'>(read);
      Object.assign(limits, { [unit]: present ? value : undefined });
    } while (!words.done());
  }

  globalLimits(text: string, present: boolean): string {
    this.limits(WordCursor.of(text), this.configuration.limits, present);
    return this.settled();
  }

  cryptoMap(text: string, present: boolean): string {
    const { maps, applied, dynamicMaps } = this.configuration;
    const words = WordCursor.of(text);
    const name = words.require((word) => (word.length <= NAME_CEILING ? word : undefined));
    const map = maps.get(name);
    if (words.accept('interface')) {
      const nameif = words.take();
      words.finish();
      if (map === undefined || this.fw.portNamed(nameif) === undefined) return ASA_INVALID_INPUT;
      if (present) applied.set(nameif, name);
      else if (applied.get(nameif) === name) applied.delete(nameif);
      else return ASA_INVALID_INPUT;
      return this.settled();
    }
    if (!present && words.done()) return this.withdrawMap(name);
    const sequence = words.require(wholeWithin(1, POLICY_CEILING));
    const held = map?.get(sequence);
    if (!present) {
      if (held === undefined) return ASA_INVALID_INPUT;
      if (words.done() || (held.dynamicMap !== undefined && words.accept('ipsec-isakmp'))) map!.delete(sequence);
      else this.entrySetting(words, held, false);
      if (map!.size === 0) return this.withdrawMap(name);
      return this.settled();
    }
    if (words.accept('ipsec-isakmp')) {
      words.expect('dynamic');
      const dynamicMap = words.require((word) => (dynamicMaps.has(word) ? word : undefined));
      words.finish();
      maps.set(name, (map ?? new Map<number, AsaCryptoMapEntry>()).set(sequence, { ...blankEntry(), dynamicMap }));
      return this.settled();
    }
    if (held?.dynamicMap !== undefined) return ASA_INVALID_INPUT;
    const entry = held ?? blankEntry();
    this.entrySetting(words, entry, true);
    words.finish();
    maps.set(name, (map ?? new Map<number, AsaCryptoMapEntry>()).set(sequence, entry));
    return this.settled();
  }

  dynamicMap(text: string, present: boolean): string {
    const { dynamicMaps } = this.configuration;
    const words = WordCursor.of(text);
    const name = words.require((word) => (word.length <= NAME_CEILING ? word : undefined));
    const map = dynamicMaps.get(name);
    if (!present && words.done()) return this.withdrawDynamicMap(name);
    const sequence = words.require(wholeWithin(1, POLICY_CEILING));
    const held = map?.get(sequence);
    if (!present && held === undefined) return ASA_INVALID_INPUT;
    if (!present && words.done()) map!.delete(sequence);
    else {
      if (words.peek() === 'set' && (words.after(1) === 'connection-type' || words.after(1) === 'trustpoint' || (words.after(1) === 'ikev1' && words.after(2) === 'phase1-mode'))) return ASA_INVALID_INPUT;
      const entry = held ?? blankEntry();
      this.entrySetting(words, entry, present);
      words.finish();
      if (entry.peers.length > 1) return ASA_INVALID_INPUT;
      dynamicMaps.set(name, (map ?? new Map<number, AsaCryptoMapEntry>()).set(sequence, entry));
    }
    return map?.size === 0 ? this.withdrawDynamicMap(name) : this.settled();
  }

  private withdrawDynamicMap(name: string): string {
    const { dynamicMaps, maps } = this.configuration;
    const referred = [...maps.values()].some((entries) => [...entries.values()].some(({ dynamicMap }) => dynamicMap === name));
    if (referred || !dynamicMaps.delete(name)) return ASA_INVALID_INPUT;
    return this.settled();
  }

  private withdrawMap(name: string): string {
    if (!this.configuration.maps.delete(name)) return ASA_INVALID_INPUT;
    for (const [nameif, applied] of this.configuration.applied) if (applied === name) this.configuration.applied.delete(nameif);
    return this.settled();
  }

  private entrySetting(words: WordCursor, entry: AsaCryptoMapEntry, present: boolean): void {
    if (words.accept('match')) {
      words.expect('address');
      const acl = !present && words.done() ? undefined : words.take();
      entry.acl = present ? acl : undefined;
      return;
    }
    words.expect('set');
    if (words.accept('peer')) this.peers(words, entry, present);
    else if (words.accept('trustpoint')) {
      const name = !present && words.done() ? undefined : words.require((word) => (this.fw.pki().pkiTrustpoints.has(word) ? word : undefined));
      entry.trustpoint = present ? name : undefined;
      entry.sendsChain = words.accept('chain') && present;
    } else if (words.accept('connection-type')) {
      const type = !present && words.done() ? undefined
        : words.require((word) => (word === 'answer-only' || word === 'bidirectional' || word === 'originate-only' ? word : undefined));
      entry.connectionType = present && type !== undefined ? type : 'bidirectional';
    } else if (words.accept('reverse-route')) {
      const dynamic = words.accept('dynamic');
      entry.reverseRoute = !present ? undefined : dynamic ? 'dynamic' : 'static';
    } else if (words.accept('nat-t-disable')) entry.natTDisabled = present;
    else if (words.accept('validate-icmp-errors')) entry.validatesIcmpErrors = present;
    else if (words.accept('df-bit')) {
      const policy = !present && words.done() ? undefined : words.require((word) => DF_BITS.find((each) => each === word));
      entry.dfBit = present ? policy : undefined;
    } else if (words.accept('tfc-packets')) entry.dummyTraffic = this.dummyTraffic(words, present);
    else if (words.peek() === 'ikev1' && words.after(1) === 'phase1-mode') {
      words.take();
      words.take();
      const aggressive = words.done() && !present ? false : words.require(among(['main', 'aggressive'])) === 'aggressive';
      const group = aggressive && !words.done() ? words.require(groupTyped) : 'default';
      entry.aggressiveGroup = present && aggressive ? group : undefined;
    } else this.choose(words, entry, present);
  }

  private dummyTraffic(words: WordCursor, present: boolean): AsaDummyTraffic | undefined {
    const chosen: AsaDummyTraffic = { burst: 'auto', payload: 'auto', timeout: 'auto' };
    const settings = [['burst', 'burst'], ['payload-size', 'payload'], ['timeout', 'timeout']] as const;
    for (const [keyword, setting] of settings) {
      if (words.accept(keyword)) chosen[setting] = words.require<number | 'auto'>((word) => (word === 'auto' ? word : wholeWithin(...DUMMY_TRAFFIC_RANGES[setting])(word)));
    }
    return present ? chosen : undefined;
  }

  packetPolicy(setting: 'df-bit' | 'fragmentation', text: string, present: boolean): string {
    const { dfBits, fragmentations } = this.configuration;
    const words = WordCursor.of(text);
    const policy = setting === 'df-bit' ? DF_BITS.find((each) => words.accept(each)) ?? 'copy-df' : words.require((word) => FRAGMENTATION_POINTS.find((each) => each === word));
    const nameif = words.require((word) => (!present || this.fw.portNamed(word) !== undefined ? word : undefined));
    words.finish();
    const held: Map<string, string> = setting === 'df-bit' ? dfBits : fragmentations;
    if (present) held.set(nameif, policy);
    else if (!held.delete(nameif)) return ASA_INVALID_INPUT;
    return this.settled();
  }

  private peers(words: WordCursor, entry: AsaCryptoMapEntry, present: boolean): void {
    if (!present && words.done()) { entry.peers = []; return; }
    const typed = this.several(words, (word) => (/^[\d.]+$/.test(word) && !isValidIPv4(word) ? undefined : word));
    const wanted = present ? [...new Set([...entry.peers, ...typed])] : entry.peers.filter((peer) => !typed.includes(peer));
    if (wanted.length > PEERS_CEILING) words.refuse();
    entry.peers = wanted;
  }

  tunnelGroupLine(name: string, text: string | undefined, present: boolean): string {
    const { tunnelGroups } = this.configuration;
    const words = WordCursor.of(text);
    const known = tunnelGroups.get(name);
    if (!present) {
      if (known === undefined || (words.done() && this.configuration.groupMapsTo(name)) || (name in BUILT_IN_TUNNEL_GROUPS && words.done())) return ASA_INVALID_INPUT;
      if (words.done() || words.accept('type')) tunnelGroups.delete(name);
      else if (words.accept('general-attributes')) known.policy = known.addressPools = known.authentication = undefined;
      else if (words.accept('webvpn-attributes')) this.fw.siteToSite().webvpn.groups.delete(name);
      else { words.expect('ipsec-attributes'); known.ikev1Key = known.localKey = known.remoteKey = known.keepalive = known.trustpoint = known.localTrustpoint = known.remoteCertificate = known.sendsChain = known.eap = known.userAuthentication = undefined; }
      return this.settled();
    }
    if (words.accept('type')) {
      const type = words.require(among(TUNNEL_GROUP_TYPES));
      words.finish();
      if (name.length > NAME_CEILING || (known !== undefined && known.type !== type)) return ASA_INVALID_INPUT;
      if (known === undefined) tunnelGroups.set(name, { type });
      return this.settled();
    }
    const section = words.require(among(['general-attributes', 'ipsec-attributes', 'webvpn-attributes']));
    words.finish();
    if (known === undefined) return ASA_INVALID_INPUT;
    this.forgetSelection();
    this.tunnelGroup = known;
    this.tunnelGroupName = name;
    if (section === 'webvpn-attributes') return this.open('config-tunnel-webvpn');
    return this.open(section === 'general-attributes' ? 'config-tunnel-general' : 'config-tunnel-ipsec');
  }

  defaultGroupPolicy(name: string | undefined): string {
    if (name !== undefined && !this.configuration.groupPolicies.has(name)) return ASA_INVALID_INPUT;
    this.tunnelGroup!.policy = name;
    return this.settled();
  }

  ikev1Key(key: string | undefined): string {
    if (key !== undefined && key.length > KEY_CEILING) return ASA_INVALID_INPUT;
    this.tunnelGroup!.ikev1Key = key;
    return this.settled();
  }

  ikev2Key(side: 'localKey' | 'remoteKey', typed: string | undefined): string {
    const words = WordCursor.of(typed);
    const hex = words.after(1) !== undefined && words.accept('hex');
    const text = typed === undefined ? undefined : words.require((word) => (word.length > (hex ? 2 * KEY_CEILING : KEY_CEILING) || (hex && !/^(?:[\da-f]{2})+$/i.test(word)) ? undefined : word));
    words.finish();
    this.tunnelGroup![side] = text === undefined ? undefined : { text, hex };
    if (side === 'localKey' && text !== undefined && this.tunnelGroup!.eap !== undefined) { this.tunnelGroup!.localKey = undefined; return EAP_NEEDS_CERTIFICATE; }
    if (side === 'localKey' && text !== undefined) this.tunnelGroup!.localTrustpoint = undefined;
    return this.settled();
  }

  groupTrustpoint(side: 'trustpoint' | 'localTrustpoint', name: string | undefined): string {
    if (name !== undefined && !this.fw.pki().pkiTrustpoints.has(name)) return ASA_INVALID_INPUT;
    this.tunnelGroup![side] = name;
    if (side === 'localTrustpoint' && name !== undefined) this.tunnelGroup!.localKey = undefined;
    return this.settled();
  }

  sendsChain(on: boolean): string { this.tunnelGroup!.sendsChain = on || undefined; return this.settled(); }

  groupMap(text: string, present: boolean): string {
    const { configuration } = this;
    const words = WordCursor.of(text);
    if (words.accept('enable')) {
      const method = words.require((word) => GROUP_METHODS.find((each) => each === word));
      words.finish();
      if (present) configuration.groupMethods.add(method);
      else configuration.groupMethods.delete(method);
      return this.settled();
    }
    const group = (): string | undefined => (words.done() && !present ? undefined : words.require((word) => (configuration.tunnelGroups.has(word) ? word : undefined)));
    if (words.accept('default-group')) {
      const chosen = group();
      configuration.defaultGroup = present ? chosen : undefined;
      return this.settled();
    }
    const map = words.take();
    const index = words.require(wholeWithin(1, POLICY_CEILING));
    const chosen = group();
    words.finish();
    const others = configuration.groupRules.filter((rule) => rule.map !== map || rule.index !== index);
    if (present && !this.fw.pki().certificateMaps.some(({ label, sequence }) => label === map && sequence === index)) return ASA_INVALID_INPUT;
    if (!present && others.length === configuration.groupRules.length) return ASA_INVALID_INPUT;
    configuration.groupRules = present ? [...others, { map, index, group: chosen! }] : others;
    return this.settled();
  }

  acceptsCertificates(on: boolean): string { this.tunnelGroup!.remoteCertificate = on || undefined; return this.settled(); }

  keepalive(text: string | undefined): string {
    if (text === undefined) { this.tunnelGroup!.keepalive = undefined; return this.settled(); }
    const words = WordCursor.of(text);
    const chosen = { ...DEFAULT_KEEPALIVE };
    if (words.accept('disable')) chosen.disabled = true;
    else if (words.accept('threshold')) chosen.threshold = words.require<number | 'infinite'>((word) => (word === 'infinite' ? word : wholeWithin(10, 3600)(word)));
    if (words.accept('retry')) chosen.retry = words.require(wholeWithin(2, 10));
    words.finish();
    if (chosen.threshold === DEFAULT_KEEPALIVE.threshold && chosen.retry === DEFAULT_KEEPALIVE.retry && !chosen.disabled) this.tunnelGroup!.keepalive = undefined;
    else this.tunnelGroup!.keepalive = chosen;
    return this.settled();
  }

  groupPolicyLine(name: string, text: string | undefined, present: boolean): string {
    const { groupPolicies, tunnelGroups } = this.configuration;
    const words = WordCursor.of(text);
    if (!present) {
      const used = [...tunnelGroups.values()].some(({ policy }) => policy === name) || [...this.configuration.userAttributes.values()].some(({ groupPolicy }) => groupPolicy === name);
      if (words.accept('attributes') && groupPolicies.has(name)) { groupPolicies.set(name, {}); return this.settled(); }
      return name !== DEFAULT_GROUP_POLICY && !used && groupPolicies.delete(name) ? this.settled() : ASA_INVALID_INPUT;
    }
    if (words.accept('internal')) {
      const origin = words.accept('from') ? words.require((word) => groupPolicies.get(word)) : {};
      words.finish();
      if (!groupPolicies.has(name)) groupPolicies.set(name, { ...origin });
      return this.settled();
    }
    words.expect('attributes');
    words.finish();
    const attributes = groupPolicies.get(name);
    if (attributes === undefined) return ASA_INVALID_INPUT;
    this.forgetSelection();
    this.groupPolicy = { name, attributes };
    return this.open('config-group-policy');
  }

  selectUser(name: string): void {
    this.forgetSelection();
    const { userAttributes } = this.configuration;
    const held = userAttributes.get(name) ?? {};
    userAttributes.set(name, held);
    this.user = held;
  }

  selectedTunnelGroup(): string { return this.tunnelGroupName; }

  get attributes(): AsaGroupPolicy { return this.groupPolicy?.attributes ?? this.user!; }

  namedAttribute(which: NameAttribute, text: string | undefined): string {
    const words = WordCursor.of(text);
    const value = text === undefined ? undefined : words.accept('none') ? null : (words.expect('value'), words.require((word) => (this.acceptsName(which, word) ? word : undefined)));
    words.finish();
    this.attributes[which] = value;
    return this.settled();
  }

  private acceptsName(which: NameAttribute, word: string): boolean {
    if (which === 'groupLock') return this.configuration.tunnelGroups.has(word);
    if (which === 'accessHours') return this.fw.accessPolicy().getTimeRange(word) !== undefined;
    return which !== 'domain' || /^[a-z\d.-]+$/i.test(word);
  }

  listAttribute(which: ListAttribute, text: string | undefined): string {
    const words = WordCursor.of(text);
    if (text === undefined || words.accept('none')) this.attributes[which] = text === undefined ? undefined : null;
    else {
      words.expect('value');
      const pools = which === 'ipv6AddressPools' ? this.configuration.ipv6Pools : which === 'addressPools' ? this.configuration.pools : undefined;
      const [read, most] = pools !== undefined ? [(word: string) => (pools.has(word) ? word : undefined), POOLS_CEILING] : [(word: string) => (isValidIPv4(word) ? word : undefined), NAME_SERVERS_CEILING];
      const values = this.several(words, read);
      if (values.length > most) return ASA_INVALID_INPUT;
      this.attributes[which] = values;
    }
    words.finish();
    return this.settled();
  }

  splitPolicy(which: 'splitPolicy' | 'ipv6SplitPolicy', policy: string | undefined): string { this.attributes[which] = policy as AsaSplitPolicy | undefined; return this.settled(); }

  simultaneousLogins(text: string | undefined): string {
    const count = text === undefined ? undefined : wholeWithin(0, FOREVER)(text);
    if (text !== undefined && count === undefined) return ASA_INVALID_INPUT;
    this.attributes.logins = count;
    return this.settled();
  }

  clientBanner(text: string | undefined): string {
    if (text === undefined) { this.attributes.banner = undefined; return this.settled(); }
    if (text.trim() === 'none') { this.attributes.banner = null; return this.settled(); }
    const line = /^value (.+)$/.exec(text)?.[1];
    if (line === undefined) return ASA_INVALID_INPUT;
    this.attributes.banner = [...this.attributes.banner ?? [], line];
    return this.settled();
  }

  vpnMinutes(which: 'idleMinutes' | 'sessionMinutes', text: string | undefined): string {
    const words = WordCursor.of(text);
    this.attributes[which] = text === undefined ? undefined
      : words.require<AsaMinutes>((word) => (word === 'none' ? word : wholeWithin(1, MINUTES_CEILING)(word)));
    words.finish();
    return this.settled();
  }

  tunnelProtocols(text: string | undefined): string {
    const typed = text === undefined ? undefined : this.several(WordCursor.of(text), among(TUNNEL_PROTOCOLS));
    this.attributes.protocols = typed === undefined ? undefined : TUNNEL_PROTOCOLS.filter((protocol) => typed.includes(protocol));
    return this.settled();
  }

  userPolicy(name: string | undefined): string {
    if (name !== undefined && !this.configuration.groupPolicies.has(name)) return ASA_INVALID_INPUT;
    this.user!.groupPolicy = name;
    return this.settled();
  }

  framedAddress(text: string | undefined): string {
    const words = WordCursor.of(text);
    this.user!.framed = text === undefined ? undefined : { address: words.require((word) => IPAddress.tryParse(word) ?? undefined), mask: words.require((word) => (isValidIPv4(word) ? word : undefined)) };
    words.finish();
    return this.settled();
  }

  addressPool(text: string, present: boolean): string {
    const { configuration } = this;
    const words = WordCursor.of(text);
    const name = words.require((word) => (word.length <= NAME_CEILING ? word : undefined));
    if (!present) return configuration.poolInUse(name) || !configuration.pools.delete(name) ? ASA_INVALID_INPUT : this.settled();
    const [first, last] = words.require((word) => {
      const ends = word.split('-').map((end) => IPAddress.tryParse(end));
      return ends.length === 2 && ends[0] !== null && ends[1] !== null && ends[0].toUint32() <= ends[1].toUint32() ? ends as [IPAddress, IPAddress] : undefined;
    });
    const mask = words.accept('mask') ? words.require((word) => (isValidIPv4(word) && !NARROW_MASKS.includes(word) ? word : undefined)) : undefined;
    words.finish();
    configuration.pools.set(name, { first, last, mask });
    return this.settled();
  }

  addressAssignment(text: string | undefined, present: boolean): string {
    const { configuration } = this;
    const words = WordCursor.of(text);
    const source = words.done() && !present ? undefined : words.require((word) => (word === 'aaa' || word === 'local' ? word : undefined));
    const delays = source === 'local' && words.accept('reuse-delay');
    const delay = delays && (present || !words.done()) ? words.require(wholeWithin(0, REUSE_DELAY_CEILING)) : 0;
    words.finish();
    if (source !== 'local') configuration.assignsFromAaa = present;
    if (source !== 'aaa') configuration.assignsFromPools = present || delays;
    if (source !== 'aaa' && (delays || !present)) configuration.reuseDelayMinutes = present ? delay : 0;
    return this.settled();
  }

  private interfaceOf(words: WordCursor): string {
    const nameif = /^\((.+)\)$/.exec(words.peek() ?? '')?.[1];
    if (nameif === undefined) return '';
    words.take();
    return this.fw.portNamed(nameif) === undefined ? words.refuse() : nameif;
  }

  private perInterface<Value>(held: Map<string, Value> | undefined, text: string, present: boolean, read: (words: WordCursor) => Value): Map<string, Value> | undefined {
    const words = WordCursor.of(text);
    const values = new Map(held);
    const nameif = this.interfaceOf(words);
    if (present) { values.set(nameif, read(words)); words.finish(); }
    else if (!values.delete(nameif)) words.refuse();
    return values.size === 0 ? undefined : values;
  }

  userFromCertificate(text: string | undefined): string {
    const fields = text === undefined ? undefined : readCertificateUserFields(text.trim().split(/\s+/));
    if (text !== undefined && fields === undefined) return ASA_INVALID_INPUT;
    this.tunnelGroup!.userFromCertificate = fields;
    return '';
  }

  groupIpv6AddressPools(text: string, present: boolean): string {
    const group = this.tunnelGroup!;
    group.ipv6AddressPools = this.perInterface(group.ipv6AddressPools, text, present, (words) => {
      const names = this.several(words, (word) => (this.configuration.ipv6Pools.has(word) ? word : undefined));
      return names.length > POOLS_CEILING ? words.refuse() : names;
    });
    return this.settled();
  }

  ipv6AddressPool(text: string, present: boolean): string {
    const { configuration } = this;
    const words = WordCursor.of(text);
    const name = words.require((word) => (word.length <= NAME_CEILING ? word : undefined));
    if (!present) return configuration.ipv6PoolInUse(name) || !configuration.ipv6Pools.delete(name) ? ASA_INVALID_INPUT : this.settled();
    const pool = Ipv6AddressPool.read(words.take(), words.take());
    words.finish();
    if (pool === undefined) return ASA_INVALID_INPUT;
    configuration.ipv6Pools.set(name, pool);
    return this.settled();
  }

  showIpv6Pool(name: string): string {
    const pool = this.configuration.ipv6Pools.get(name);
    if (pool === undefined) return ASA_INVALID_INPUT;
    const leases = this.fw.getModeCfgPool();
    const used = leases.assignmentsOf(Ipv6AddressPool.leaseName(name)).map(({ address }) => address);
    const resting = leases.restingIn(Ipv6AddressPool.leaseName(name));
    const all = [...pool.addresses()];
    const free = all.filter((address) => !used.includes(address) && !resting.includes(address));
    return [
      `IPv6 Pool ${name}`, `Begin Address: ${all[0]}`, `End Address: ${all.at(-1)}`, `Prefix Length: ${pool.prefixLength}`, `Pool Size: ${pool.size}`,
      `Number of used addresses: ${used.length}`, `Number of available addresses: ${free.length}`, ...(used.length === 0 ? [] : ['In Use Addresses:', ...used]), 'Available Addresses:', ...free,
    ].join('\n');
  }

  groupAddressPools(text: string, present: boolean): string {
    const group = this.tunnelGroup!;
    group.addressPools = this.perInterface(group.addressPools, text, present, (words) => {
      const names = this.several(words, (word) => (this.configuration.pools.has(word) ? word : undefined));
      return names.length > POOLS_CEILING ? words.refuse() : names;
    });
    return this.settled();
  }

  authenticationServers(text: string, present: boolean): string {
    const group = this.tunnelGroup!;
    group.authentication = this.perInterface(group.authentication, text, present, (words) => {
      if (words.accept('LOCAL')) return { local: true };
      const tag = words.require((word) => (this.fw.aaaServers().groups.has(word) ? word : undefined));
      return { group: tag, local: words.accept('LOCAL') };
    });
    return this.settled();
  }

  userAuthentication(text: string, present: boolean): string {
    const group = this.tunnelGroup!;
    group.userAuthentication = this.perInterface(group.userAuthentication, text, present, (words) => words.require((word) => (word === 'none' || word === 'xauth' ? word : undefined)));
    return this.settled();
  }

  acceptsEap(queryIdentity: boolean, on: boolean): string {
    const group = this.tunnelGroup!;
    if (on && group.localTrustpoint === undefined) return EAP_NEEDS_CERTIFICATE;
    group.eap = on ? { queryIdentity } : undefined;
    return this.settled();
  }

  showPool(name: string): string {
    const pool = this.configuration.pools.get(name);
    if (pool === undefined) return ASA_INVALID_INPUT;
    const leases = this.fw.getModeCfgPool();
    const used = leases.assignmentsOf(name).map(({ address }) => address);
    const held = leases.restingIn(name);
    const all = Array.from({ length: pool.last.toUint32() - pool.first.toUint32() + 1 }, (_, at) => IPAddress.fromUint32(pool.first.toUint32() + at).toString());
    const free = all.filter((address) => !used.includes(address) && !held.includes(address));
    return [
      'Begin           End             Mask                            Free      Held        In use',
      `${padToWidth(pool.first.toString(), 16)}${padToWidth(pool.last.toString(), 16)}${padToWidth(pool.mask ?? '', 16)}${padToWidth(String(free.length), 20, 'right')}${padToWidth(String(held.length), 10, 'right')}${padToWidth(String(used.length), 12, 'right')}`,
      '', 'Available Addresses:', ...free, ...(used.length === 0 ? [] : ['', 'In Use Addresses:', ...used]),
    ].join('\n');
  }

  permitTunnelled(permits: boolean): string { this.configuration.permitsTunnelled = permits; return this.settled(); }

  openTunnel(name: string): void {
    const { tunnels } = this.configuration;
    this.forgetSelection();
    this.tunnel = tunnels.get(name) ?? { modeSet: false, shutdown: false };
    if (tunnels.has(name)) return;
    tunnels.set(name, this.tunnel);
    this.settled();
  }

  removeTunnel(name: string): boolean {
    if (!this.configuration.tunnels.delete(name)) return false;
    this.settled();
    return true;
  }

  shutdownTunnel(down: boolean): string { this.tunnel!.shutdown = down; return this.settled(); }

  tunnelSetting(text: string, present: boolean): string {
    if (this.tunnel === undefined) return ASA_INVALID_INPUT;
    const { tunnel } = this;
    const words = WordCursor.of(text);
    const what = words.require(among(['source', 'destination', 'mode', 'protection']));
    const value = (...lead: readonly string[]): string | undefined => {
      if (!present && words.done()) return undefined;
      for (const word of lead) words.expect(word);
      return present || !words.done() ? words.take() : undefined;
    };
    if (what === 'source') {
      const nameif = value('interface');
      if (present && this.fw.portNamed(nameif!) === undefined) return ASA_INVALID_INPUT;
      tunnel.source = present ? nameif : undefined;
    } else if (what === 'destination') {
      const target = value();
      if (present && /^[\d.]+$/.test(target!) && !isValidIPv4(target!)) return ASA_INVALID_INPUT;
      tunnel.destination = present ? target : undefined;
    } else if (what === 'mode') {
      if (value('ipsec') !== 'ipv4' && present) return ASA_INVALID_INPUT;
      tunnel.modeSet = present;
    } else {
      const profile = value('ipsec', 'profile');
      tunnel.profile = present ? profile : undefined;
    }
    words.finish();
    return this.settled();
  }

  clearConfiguration(section: string, name: string | undefined): string {
    const { configuration } = this;
    if (section === 'tunnel-group' || section === 'group-policy') {
      const held: Map<string, unknown> = section === 'tunnel-group' ? configuration.tunnelGroups : configuration.groupPolicies;
      if (name !== undefined && !held.has(name)) return ASA_INVALID_INPUT;
      for (const each of name === undefined ? [...held.keys()] : [name]) {
        if (each in BUILT_IN_TUNNEL_GROUPS && section === 'tunnel-group') configuration.tunnelGroups.set(each, { type: BUILT_IN_TUNNEL_GROUPS[each] });
        else if (each === DEFAULT_GROUP_POLICY) configuration.groupPolicies.set(each, {});
        else held.delete(each);
      }
      return this.settled();
    }
    if (section === 'tunnel-group-map') {
      if (name !== undefined) return ASA_INVALID_INPUT;
      configuration.groupRules = [];
      configuration.defaultGroup = undefined;
      configuration.groupMethods.clear();
      for (const method of DEFAULT_GROUP_METHODS) configuration.groupMethods.add(method);
      return this.settled();
    }
    if (section === 'sysopt') { configuration.permitsTunnelled = true; return this.settled(); }
    const emptied: Readonly<Record<string, () => void>> = {
      map: () => { configuration.maps.clear(); configuration.applied.clear(); },
      'dynamic-map': () => {
        for (const entries of configuration.maps.values()) for (const [sequence, { dynamicMap }] of entries) if (dynamicMap !== undefined) entries.delete(sequence);
        configuration.dynamicMaps.clear();
      },
      ikev1: () => { configuration.ikev1Policies.clear(); configuration.enabled[1].clear(); configuration.aggressiveRefused = false; },
      ikev2: () => { configuration.ikev2Policies.clear(); configuration.enabled[2].clear(); },
      isakmp: () => { emptied.ikev1(); emptied.ikev2(); configuration.identity = { kind: 'auto' }; },
      ipsec: () => {
        configuration.transformSets.clear();
        configuration.proposals.clear();
        for (const each of [...configuration.profiles.keys()]) if (!configuration.profileInUse(each)) configuration.profiles.delete(each);
        configuration.limits.seconds = configuration.limits.kilobytes = undefined;
        configuration.dfBits.clear();
        configuration.fragmentations.clear();
      },
    };
    if (name !== undefined && !(name in emptied)) return ASA_INVALID_INPUT;
    for (const each of name === undefined ? ['map', 'dynamic-map', 'isakmp', 'ipsec'] : [name]) emptied[each]();
    return this.settled();
  }

  clearAll(): void {
    this.configuration.pools.clear();
    this.configuration.ipv6Pools.clear();
    this.addressAssignment('aaa', true);
    this.addressAssignment('local reuse-delay 0', true);
    this.configuration.userAttributes.clear();
    for (const section of ['crypto', 'tunnel-group-map', 'tunnel-group', 'group-policy', 'sysopt']) this.clearConfiguration(section, undefined);
  }

  clearIke(version: IkeVersion | undefined, text: string | undefined): string {
    const engine = this.fw.getIpsecEngine();
    const words = WordCursor.of(text);
    if (!words.done()) words.expect('sa');
    const peer = words.done() ? undefined : words.require((word) => (isValidIPv4(word) ? word : undefined));
    words.finish();
    for (const { remoteAddress } of engine.ikeSecurityAssociations(version)) {
      if (peer === undefined || remoteAddress === peer) engine.clearSAsForPeer(remoteAddress);
    }
    return '';
  }

  clearIpsec(text: string | undefined): string {
    const engine = this.fw.getIpsecEngine();
    const words = WordCursor.of(text);
    const what = words.done() ? undefined : words.require((word) => (word === 'counters' || word === 'entry' || word === 'map' || word === 'peer' ? word : undefined));
    if (what === undefined) { engine.clearIPSecSAs(); return ''; }
    if (what === 'counters') { words.finish(); engine.clearSACounters(); return ''; }
    const subject = words.take();
    if (what === 'entry') {
      words.expect('esp');
      const spi = words.require((word) => (/^(0x)?[0-9a-f]{1,8}$/i.test(word) ? parseInt(word, 16) : undefined));
      words.finish();
      if (!engine.getIPSecSAs(subject).some(({ spiIn }) => spiIn === spi)) return ASA_INVALID_INPUT;
      engine.clearIPSecSAs(subject);
      return '';
    }
    words.finish();
    const views = engine.ipsecSecurityAssociations().filter(({ sa, policyName }) => (what === 'peer' ? sa.peerIP : policyName) === subject);
    for (const peer of new Set(views.map(({ sa }) => sa.peerIP))) engine.clearIPSecSAs(peer);
    return '';
  }

  logoff(text: string): string {
    const words = WordCursor.of(text);
    const sessions = this.fw.vpnSessions().all();
    const what = words.require(among(['all', 'anyconnect', 'webvpn', 'index', 'ipaddress', 'l2l', 'name', 'protocol', 'ra-ikev1-ipsec', 'ra-ikev2-ipsec', 'tunnel-group']));
    const value = what === 'all' || what === 'l2l' || what === SSL_KIND || what === CLIENTLESS_KIND || what.startsWith('ra-') ? '' : words.take();
    words.accept('noconfirm');
    words.finish();
    const clients = [...what === CLIENTLESS_KIND ? [] : this.fw.sslSessions().sessions(), ...what === SSL_KIND ? [] : this.fw.sslSessions().clientless()].filter(({ index, client, publicAddress }) => what === 'all' || what === SSL_KIND || what === CLIENTLESS_KIND || (what === 'index' && String(index) === value) || (what === 'name' && client.user === value)
      || (what === 'ipaddress' && (publicAddress === value || client.address === value)) || (what === 'tunnel-group' && client.group === value) || (what === 'protocol' && (value === 'anyconnectParent' || value === 'ssltunnel')));
    for (const session of clients) this.fw.sslSessions().close(session, 'Administrator Reset');
    const leaving = sessions.filter((session) => {
      if (what === SSL_KIND || what === CLIENTLESS_KIND) return false;
      if (what === 'index') return String(session.index) === value;
      if (what === 'ipaddress') return session.peer === value;
      if (what === 'l2l') return session.client === undefined;
      if (what === 'name') return session.client?.user === value;
      if (what.startsWith('ra-')) return session.client !== undefined && what === `ra-ikev${session.ike.version}-ipsec`;
      if (what === 'tunnel-group') return session.group === value;
      if (what === 'protocol') return value === `ikev${session.ike.version}`;
      return true;
    });
    for (const { peer } of leaving) this.fw.getIpsecEngine().clearSAsForPeer(peer);
    return '';
  }

  showIke(version: IkeVersion | undefined, detail: boolean): string { return this.views.ike(version, detail); }

  showIpsec(text: string | undefined): string {
    const words = WordCursor.of(text);
    const what = words.done() || words.peek() === 'detail' ? undefined : words.require(among(['entry', 'identity', 'map', 'peer']));
    const subject = what === 'map' || what === 'peer' ? words.take() : undefined;
    const detail = words.accept('detail');
    words.finish();
    return this.views.ipsec({ what: what as 'entry' | 'identity' | 'map' | 'peer' | undefined, subject, detail });
  }

  showSessions(text: string | undefined): string {
    const words = WordCursor.of(text);
    if (words.done() || words.peek() === 'summary') { words.accept('summary'); words.finish(); return this.views.summary(); }
    let detail = false;
    let subject: string | undefined;
    let index: string | undefined;
    let filter: { readonly by: string; readonly value: string } | undefined;
    while (!words.done()) {
      if (words.accept('detail')) detail = true;
      else if (words.accept('l2l')) subject = 'l2l';
      else if (words.accept(SSL_KIND)) subject = SSL_KIND;
      else if (words.accept(CLIENTLESS_KIND)) subject = CLIENTLESS_KIND;
      else if (words.accept('ra-ikev1-ipsec')) subject = 'ra-ikev1-ipsec';
      else if (words.accept('ra-ikev2-ipsec')) subject = 'ra-ikev2-ipsec';
      else if (words.accept('index')) index = words.take();
      else if (words.accept('filter')) filter = { by: words.require(among(['a-ipaddress', 'ipaddress', 'name', 'p-ipaddress', 'tunnel-group'])), value: words.take() };
      else { words.take(); words.refuse(); }
    }
    if (subject === undefined && index === undefined) return ASA_INCOMPLETE;
    return this.views.sessions({ detail, index, filter, subject });
  }
}
