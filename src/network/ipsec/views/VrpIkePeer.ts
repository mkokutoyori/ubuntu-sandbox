import type { CryptoMapEntry, IKEv2Keyring, IKEv2KeyringPeer, ISAKMPPolicy } from '../IPSecTypes';
import type { IPSecEngine } from '../IPSecEngine';
import { huaweiCipher } from '@/crypto/passwords/huawei';
import { cipherShapeOf, hashNameOf } from './IkeAlgorithms';
import type { IkeVersion } from './IpsecReadModel';

export type VrpIdentityType = 'ip' | 'fqdn' | 'user-fqdn' | 'dn' | 'key-id' | 'name' | 'any' | 'none';

export interface VrpKeyringPeer extends IKEv2KeyringPeer {
  onlyVersion?: IkeVersion;
  exchangeMode?: 'main' | 'aggressive';
  proposal?: number;
  localAddress?: string;
  localIdType?: VrpIdentityType;
  localId?: string;
  remoteIdType?: VrpIdentityType;
  remoteId?: string;
  keyForm?: 'cipher' | 'simple';
}

export interface VrpKeyring extends IKEv2Keyring {
  localName?: string;
}

export interface VrpIkePeer {
  readonly name: string;
  readonly version: IkeVersion | 'both';
  readonly exchangeMode: 'main' | 'aggressive';
  readonly shownKey: string;
  readonly proposal: number | null;
  readonly localIdType: VrpIdentityType;
  readonly localId: string | null;
  readonly localName: string | null;
  readonly remoteIdType: VrpIdentityType | null;
  readonly remoteId: string | null;
  readonly localAddress: string | null;
  readonly remoteAddress: string | null;
}

const PEER_KEYRING = 'default';
const INITIATED_VERSION: IkeVersion = 2;
const UNSET_ADDRESS = '0.0.0.0';
export const VRP_PROGRAMMED_PREFIX = '#ike-peer-';

export function vrpKeyring(engine: IPSecEngine): VrpKeyring {
  return engine.getOrCreateIKEv2Keyring(PEER_KEYRING);
}

export function vrpKeyringPeers(engine: IPSecEngine): VrpKeyringPeer[] {
  return [...vrpKeyring(engine).peers.values()];
}

export function vrpKeyringPeer(engine: IPSecEngine, name: string): VrpKeyringPeer | undefined {
  return vrpKeyring(engine).peers.get(name);
}

export function shownPresharedKey(peer: VrpKeyringPeer): string {
  if (!peer.preSharedKey) return '';
  return peer.keyForm === 'simple' ? peer.preSharedKey : huaweiCipher(peer.preSharedKey);
}

export function vrpIkePeers(engine: IPSecEngine): VrpIkePeer[] {
  const localName = vrpKeyring(engine).localName ?? null;
  return vrpKeyringPeers(engine).map((peer) => ({
    name: peer.name,
    version: peer.onlyVersion ?? 'both',
    exchangeMode: peer.exchangeMode ?? 'main',
    shownKey: shownPresharedKey(peer),
    proposal: peer.proposal ?? null,
    localIdType: peer.localIdType ?? 'ip',
    localId: peer.localId ?? null,
    localName,
    remoteIdType: peer.remoteIdType ?? null,
    remoteId: peer.remoteId ?? null,
    localAddress: peer.localAddress ?? null,
    remoteAddress: peer.address && peer.address !== UNSET_ADDRESS ? peer.address : null,
  }));
}

function ikev2Cipher(word: string): string {
  const { family, keyBits, keyword } = cipherShapeOf(word);
  return family === 'AES-CBC' || family === 'AES-GCM' ? `${family.toLowerCase()}-${keyBits}` : keyword;
}

function proposalsFor(engine: IPSecEngine, peer: VrpKeyringPeer): ISAKMPPolicy[] {
  return engine.getISAKMPPolicies()
    .filter((policy) => peer.proposal === undefined || policy.priority === peer.proposal)
    .sort((a, b) => a.priority - b.priority);
}

interface ProgrammedPeer {
  readonly profileName: string;
  readonly proposalNames: readonly string[];
}

function programIkev2(engine: IPSecEngine, peer: VrpKeyringPeer): ProgrammedPeer {
  const profileName = `${VRP_PROGRAMMED_PREFIX}${peer.name}`;
  const proposalNames: string[] = [];
  const policies = proposalsFor(engine, peer);
  for (const policy of policies) {
    const proposal = engine.getOrCreateIKEv2Proposal(`${profileName}-${policy.priority}`);
    proposalNames.push(proposal.name);
    proposal.encryption = [ikev2Cipher(policy.encryption)];
    proposal.integrity = [hashNameOf(policy.hash) ?? policy.hash];
    proposal.dhGroup = [policy.group];
    proposal.prf = policy.prf === undefined ? undefined : [policy.prf];
  }
  const profile = engine.getOrCreateIKEv2Profile(profileName);
  profile.matchIdentityRemoteAddress = peer.address;
  profile.keyringName = PEER_KEYRING;
  profile.lifetime = policies[0]?.lifetime;
  const liveness = engine.getDPDConfig();
  profile.dpd = liveness ?? undefined;
  return { profileName, proposalNames };
}

function localIdentityOf(peer: VrpKeyringPeer, fallbackName: string): string | undefined {
  if (peer.localIdType === undefined || peer.localIdType === 'ip') return peer.localId;
  return peer.localId ?? fallbackName;
}

function applyToEntry(entry: CryptoMapEntry, peer: VrpKeyringPeer, fallbackName: string, programmed: ProgrammedPeer | undefined): void {
  entry.ikeVersion = peer.onlyVersion;
  entry.initiatedIkeVersion = peer.onlyVersion ?? INITIATED_VERSION;
  entry.localAddress = peer.localAddress;
  entry.exchangeMode = peer.onlyVersion === 2 ? undefined : peer.exchangeMode;
  entry.ikev2ProfileName = programmed?.profileName;
  entry.ikev2ProposalNames = programmed?.proposalNames;
  entry.isakmpPolicyPriority = peer.proposal;
  entry.localIdentity = localIdentityOf(peer, fallbackName);
  const checked = peer.remoteId !== undefined && peer.remoteIdType !== 'any' && peer.remoteIdType !== 'none';
  entry.acceptedPeerIdentities = checked ? [peer.remoteId!] : undefined;
  entry.requirePeerIdentity = checked ? true : undefined;
}

export function programVrpIkePeers(engine: IPSecEngine, sysname: string): void {
  engine.forgetIkev2Objects(VRP_PROGRAMMED_PREFIX);
  const fallbackName = vrpKeyring(engine).localName ?? sysname;
  const profiles = new Map<string, ProgrammedPeer>();
  for (const peer of vrpKeyringPeers(engine)) {
    if (peer.onlyVersion !== 1) profiles.set(peer.name, programIkev2(engine, peer));
  }
  for (const entry of engine.configuredCryptoMapEntries()) {
    const peer = entry.ikePeerName === undefined ? undefined : vrpKeyringPeer(engine, entry.ikePeerName);
    if (peer) applyToEntry(entry, peer, fallbackName, profiles.get(peer.name));
  }
}
