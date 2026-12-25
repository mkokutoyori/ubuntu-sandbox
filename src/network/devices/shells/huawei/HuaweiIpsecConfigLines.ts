import { cipherShapeOf, dhGroupNumber, hashNameOf } from '@/network/ipsec/views/IkeAlgorithms';
import type { IPSecEngine } from '@/network/ipsec/IPSecEngine';
import type { CryptoMapEntry, ISAKMPPolicy, TransformSet } from '@/network/ipsec/IPSecTypes';
import { DEFAULT_SA_LIFETIME_SECONDS } from '@/network/ipsec/SaLifetime';
import { VRP_DPD_DEFAULTS } from '@/network/ipsec/views/VrpIpsecViews';
import { shownPresharedKey, vrpKeyring, vrpKeyringPeers, type VrpKeyringPeer } from '@/network/ipsec/views/VrpIkePeer';

export const VRP_SA_LIFETIME_KILOBYTES = 1843200;
const DEFAULT_IKE_LIFETIME_SECONDS = 86400;

export interface VrpPolicyEntry extends CryptoMapEntry {
  template?: string;
  isTemplate?: boolean;
  tunnelLocal?: string;
  tunnelRemote?: string;
}

function cipherKeyword(word: string): string {
  const { family, keyBits, keyword } = cipherShapeOf(word);
  if (family === 'AES-CBC') return `aes-${keyBits}`;
  if (family === 'AES-GCM') return `aes-${keyBits}-gcm`;
  return family === 'OTHER' ? keyword.replace(/^esp-/, '') : family.toLowerCase();
}

function hashKeyword(word: string): string {
  const name = hashNameOf(word);
  if (name === null) return word;
  return name.startsWith('sha') && name !== 'sha1' ? `sha2-${name.slice(3)}` : name;
}

function ikeProposalLines(policy: ISAKMPPolicy): string[] {
  return [
    '#', `ike proposal ${policy.priority}`,
    ` encryption-algorithm ${cipherKeyword(policy.encryption)}`,
    ` dh group${policy.group}`,
    ` authentication-algorithm ${hashKeyword(policy.hash)}`,
    ...(policy.prf !== undefined ? [` prf hmac-${hashKeyword(policy.prf)}`] : []),
    ...(policy.auth === 'rsa-sig' ? [' authentication-method rsa-signature'] : []),
    ...(policy.lifetime !== DEFAULT_IKE_LIFETIME_SECONDS ? [` sa duration ${policy.lifetime}`] : []),
  ];
}

function livenessLines(engine: IPSecEngine): string[] {
  const liveness = engine.getDPDConfig();
  return liveness === null ? [] : [
    ` dpd type ${liveness.mode}`, ` dpd idle-time ${liveness.interval}`,
    ...(liveness.retryInterval === undefined || liveness.retryInterval === VRP_DPD_DEFAULTS.retryInterval ? [] : [` dpd retransmit-interval ${liveness.retryInterval}`]),
   ` dpd retry-limit ${liveness.retries}`,
  ];
}

function ikePeerLines(engine: IPSecEngine, peer: VrpKeyringPeer): string[] {
  return [
    '#', `ike peer ${peer.name}`,
    ...(peer.onlyVersion ? [` undo version ${peer.onlyVersion === 1 ? 2 : 1}`] : []),
    ...(peer.exchangeMode ? [` exchange-mode ${peer.exchangeMode}`] : []),
    ...(peer.preSharedKey ? [` pre-shared-key ${peer.keyForm ?? 'cipher'} ${shownPresharedKey(peer)}`] : []),
    ...(peer.proposal !== undefined ? [` ike-proposal ${peer.proposal}`] : []),
    ...(peer.localIdType ? [` local-id-type ${peer.localIdType}`] : []),
    ...(peer.localId ? [` local-id ${peer.localId}`] : []),
    ...(peer.remoteIdType ? [` remote-id-type ${peer.remoteIdType}`] : []),
    ...(peer.remoteId ? [` remote-id ${peer.remoteId}`] : []),
    ...(peer.localAddress ? [` local-address ${peer.localAddress}`] : []),
    ...(peer.address && peer.address !== '0.0.0.0' ? [` remote-address ${peer.address}`] : []),
    ...livenessLines(engine),
  ];
}

function ipsecProposalLines(proposal: TransformSet): string[] {
  const authentication = proposal.transforms.find((word) => word.startsWith('esp-') && word.endsWith('-hmac'));
  const encryption = proposal.transforms.find((word) => word.startsWith('esp-') && !word.endsWith('-hmac'));
  const header = proposal.transforms.find((word) => word.startsWith('ah-'));
  const declared = (proposal as TransformSet & { protocol?: string }).protocol;
  return [
    '#', `ipsec proposal ${proposal.name}`,
    ...(declared ? [` transform ${declared}`] : []),
    ` encapsulation-mode ${proposal.mode}`,
    ...(header ? [` ah authentication-algorithm ${hashKeyword(header)}`] : []),
    ...(authentication ? [` esp authentication-algorithm ${hashKeyword(authentication)}`] : []),
    ...(encryption ? [` esp encryption-algorithm ${cipherKeyword(encryption)}`] : []),
  ];
}

function policyLines(name: string, entry: VrpPolicyEntry): string[] {
  const head = entry.isTemplate
    ? `ipsec policy-template ${name} ${entry.seq}`
    : `ipsec policy ${name} ${entry.seq} isakmp${entry.template ? ` template ${entry.template}` : ''}`;
  const peer = entry.ikePeerName ?? entry.peers[0];
  const pfs = dhGroupNumber(entry.pfsGroup);
  return [
    '#', head,
    ...(entry.aclName ? [` security acl ${entry.aclName}`] : []),
    ...(pfs !== null ? [` pfs dh-group${pfs}`] : []),
    ...(peer ? [` ike-peer ${peer}`] : []),
    ...(entry.transformSets.length > 0 ? [` proposal ${entry.transformSets.join(' ')}`] : []),
    ...(entry.tunnelLocal ? [` tunnel local ${entry.tunnelLocal}`] : []),
    ...(entry.tunnelRemote ? [` tunnel remote ${entry.tunnelRemote}`] : []),
    ...(entry.saLifetimeSeconds ? [` sa duration time-based ${entry.saLifetimeSeconds}`] : []),
  ];
}

export function huaweiIpsecConfigLines(engine: IPSecEngine): string[] {
  const defaults = engine.ipsecDefaults();
  const localName = vrpKeyring(engine).localName;
  const globals = [
    ...(defaults.lifetimeSeconds !== DEFAULT_SA_LIFETIME_SECONDS
      ? [`ipsec sa global-duration time-based ${defaults.lifetimeSeconds}`] : []),
    ...(defaults.lifetimeKilobytes !== VRP_SA_LIFETIME_KILOBYTES
      ? [`ipsec sa global-duration traffic-based ${defaults.lifetimeKilobytes}`] : []),
    ...(localName ? [`ike local-name ${localName}`] : []),
  ];
  return [
    ...(globals.length > 0 ? ['#', ...globals] : []),
    ...engine.getISAKMPPolicies().flatMap(ikeProposalLines),
    ...vrpKeyringPeers(engine).flatMap((peer) => ikePeerLines(engine, peer)),
    ...engine.getTransformSets().flatMap(ipsecProposalLines),
    ...engine.ipsecPolicies().flatMap((policy) => policy.entries.flatMap(({ entry }) => policyLines(policy.name, entry))),
    ...engine.getIPSecProfiles().flatMap((profile) => [
      '#', `ipsec profile ${profile.name}`, ...(profile.transformSetName ? [` proposal ${profile.transformSetName}`] : []),
    ]),
  ];
}
