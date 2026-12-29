import { IPAddress, IPv6Address, SubnetMask } from '../core/types';
import { addressMatch, describeRemoteMatch, remoteMatches, type Ikev2Identity, type Ikev2RemoteMatch } from './Ikev2Identity';

export interface Ikev2KeyText {
  readonly text: string;
  readonly hex: boolean;
}

export interface IKEv2KeyringPeer {
  name: string;
  address: string;
  mask?: SubnetMask;
  prefixLength?: number;
  description?: string;
  hostname?: string;
  identity?: Ikev2RemoteMatch;
  preSharedKey: string;
  symmetricKeyIsHex?: boolean;
  localKey?: Ikev2KeyText;
  remoteKey?: Ikev2KeyText;
}

export interface IKEv2Keyring {
  name: string;
  peers: Map<string, IKEv2KeyringPeer>;
}

export interface Ikev2KeyPair {
  readonly signing: string;
  readonly verifying: string;
}

export interface Ikev2KeySearch {
  readonly address: string;
  readonly hostname?: string;
  readonly identity?: Ikev2Identity;
}

const secretOf = ({ text, hex }: Ikev2KeyText): string =>
  (hex ? (text.match(/../g) ?? []).map((pair) => String.fromCharCode(parseInt(pair, 16))).join('') : text);

const NO_KEY: Ikev2KeyText = { text: '', hex: false };

function keysOf(peer: IKEv2KeyringPeer): Ikev2KeyPair {
  const symmetric = peer.preSharedKey ? { text: peer.preSharedKey, hex: peer.symmetricKeyIsHex === true } : NO_KEY;
  return { signing: secretOf(peer.localKey ?? symmetric), verifying: secretOf(peer.remoteKey ?? symmetric) };
}

function addressPrecision(peer: IKEv2KeyringPeer, wanted: string): number {
  if (peer.address === '') return -1;
  const network = IPAddress.tryParse(peer.address);
  if (network !== null) {
    const match = addressMatch(network, peer.mask);
    return match.kind === 'address' && remoteMatches(match, { kind: 'address', value: wanted }) ? match.mask.toCIDR() : -1;
  }
  const prefix = IPv6Address.tryParse(peer.address);
  if (prefix === null) return peer.address === wanted ? Number.MAX_SAFE_INTEGER : -1;
  const length = peer.prefixLength ?? 128;
  return remoteMatches({ kind: 'prefix', prefix, length }, { kind: 'address', value: wanted }) ? length : -1;
}

function bestAddress(peers: readonly IKEv2KeyringPeer[], wanted: string): IKEv2KeyringPeer | undefined {
  let best: IKEv2KeyringPeer | undefined;
  let precision = -1;
  for (const peer of peers) {
    const found = addressPrecision(peer, wanted);
    if (found > precision) { best = peer; precision = found; }
  }
  return best;
}

export function findIkev2Keys(keyrings: readonly IKEv2Keyring[], search: Ikev2KeySearch): Ikev2KeyPair | null {
  for (const keyring of keyrings) {
    const peers = [...keyring.peers.values()];
    const { hostname, identity } = search;
    const peer = (hostname === undefined ? undefined : peers.find((known) => known.hostname?.toLowerCase() === hostname.toLowerCase()))
      ?? (identity === undefined ? undefined : peers.find((known) => known.identity !== undefined && remoteMatches(known.identity, identity)))
      ?? bestAddress(peers, search.address);
    if (peer) return keysOf(peer);
  }
  return null;
}

export function sharedKeySeed(initiator: string, responder: string): string {
  return initiator === responder ? initiator : `${initiator}\0${responder}`;
}

function addressLine(peer: IKEv2KeyringPeer): string {
  if (peer.prefixLength !== undefined) return `${peer.address}/${peer.prefixLength}`;
  return peer.mask === undefined || peer.mask.toCIDR() === 32 ? peer.address : `${peer.address} ${peer.mask}`;
}

const keyLine = ({ text, hex }: Ikev2KeyText): string => `${hex ? 'hex ' : ''}${text}`;

export function keyringPeerLines(peer: IKEv2KeyringPeer): string[] {
  return [
    ...(peer.description ? [`description ${peer.description}`] : []),
    ...(peer.hostname ? [`hostname ${peer.hostname}`] : []),
    ...(peer.address ? [`address ${addressLine(peer)}`] : []),
    ...(peer.identity ? [`identity ${identityLine(peer.identity)}`] : []),
    ...(peer.localKey ? [`pre-shared-key local ${keyLine(peer.localKey)}`] : []),
    ...(peer.remoteKey ? [`pre-shared-key remote ${keyLine(peer.remoteKey)}`] : []),
    ...(peer.preSharedKey ? [`pre-shared-key ${keyLine({ text: peer.preSharedKey, hex: peer.symmetricKeyIsHex === true })}`] : []),
  ];
}

function identityLine(identity: Ikev2RemoteMatch): string {
  if (identity.kind === 'address') return `address ${identity.address}`;
  if (identity.kind === 'prefix') return `address ${identity.prefix}`;
  return describeRemoteMatch(identity);
}
