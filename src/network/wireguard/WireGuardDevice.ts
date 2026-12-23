import type { IPv4Packet } from '../core/types';
import { decodePacket, encodePacket } from '../ipsec/packetCodec';
import { systemRandom, type RandomSource } from '@/crypto/random';
import { x25519 } from '@/crypto/ecc/x25519';
import { DATA_HEADER_LEN, INITIATION_LEN, KEY_LEN, MESSAGE_DATA, MESSAGE_INITIATION, MESSAGE_RESPONSE, RESPONSE_LEN, TAG_LEN, aeadOpen, aeadSeal, compareBytes, consumeInitiation, consumeResponse, createInitiation, createResponse, deriveSessionKeys, equalBytes, publicKeyOf, validMac1, type InitiatorHandshake } from './WireGuardNoise';
import { concatBytes } from '@/crypto/encoding';

export const WIREGUARD_DEFAULT_MTU = 1420;
export const REKEY_AFTER_MESSAGES = 2n ** 60n;
export const REJECT_AFTER_MESSAGES = 2n ** 64n - 8192n - 2n;
export const REKEY_AFTER_TIME_MS = 120_000;
export const REJECT_AFTER_TIME_MS = 180_000;
export const REKEY_TIMEOUT_MS = 5_000;
const INITIATION_INTERVAL_MS = 20;
const REPLAY_WINDOW = 8192n - 64n;
const PAD_MULTIPLE = 16;

export interface AllowedIp {
  readonly network: number;
  readonly prefix: number;
  readonly text: string;
}

export interface WireGuardEndpoint {
  readonly ip: string;
  readonly port: number;
}

export interface WireGuardPeerConfig {
  readonly publicKey: Uint8Array;
  readonly presharedKey?: Uint8Array;
  readonly endpoint?: WireGuardEndpoint;
  readonly allowedIps?: readonly AllowedIp[];
  readonly persistentKeepalive?: number;
}

export interface WireGuardHost {
  nowMs(): number;
  sendDatagram(destination: WireGuardEndpoint, sourcePort: number, bytes: Uint8Array, wireBytes: number): boolean;
  deliver(packet: IPv4Packet): void;
  random?: RandomSource;
}

interface Keypair {
  readonly sending: Uint8Array;
  readonly receiving: Uint8Array;
  readonly localIndex: number;
  readonly remoteIndex: number;
  readonly initiator: boolean;
  readonly birthMs: number;
  sendCounter: bigint;
  highestReceived: bigint;
  window: Set<bigint>;
  confirmed: boolean;
}

interface PendingInitiation {
  readonly handshake: InitiatorHandshake;
  readonly sentMs: number;
}

export class WireGuardPeer {
  staticStatic: Uint8Array;
  endpoint: WireGuardEndpoint | undefined;
  allowedIps: AllowedIp[];
  persistentKeepalive: number;
  presharedKey: Uint8Array;
  current: Keypair | null = null;
  previous: Keypair | null = null;
  pending: PendingInitiation | null = null;
  latestTimestamp = new Uint8Array(12);
  lastInitiationConsumedMs = -Infinity;
  latestHandshakeMs = 0;
  rxBytes = 0;
  txBytes = 0;
  staged: IPv4Packet[] = [];

  constructor(config: WireGuardPeerConfig, staticStatic: Uint8Array) {
    this.staticStatic = staticStatic;
    this.endpoint = config.endpoint;
    this.allowedIps = [...(config.allowedIps ?? [])];
    this.persistentKeepalive = config.persistentKeepalive ?? 0;
    this.presharedKey = config.presharedKey ?? new Uint8Array(KEY_LEN);
    this.publicKey = config.publicKey;
  }

  readonly publicKey: Uint8Array;
}

export function parseAllowedIp(text: string): AllowedIp | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(text.trim());
  if (match === null) return null;
  const octets = match.slice(1, 5).map(Number);
  if (octets.some((octet) => octet > 255)) return null;
  const prefix = match[5] === undefined ? 32 : Number(match[5]);
  if (prefix > 32) return null;
  const address = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (address & mask) >>> 0;
  const normalised = [network >>> 24, (network >>> 16) & 255, (network >>> 8) & 255, network & 255].join('.');
  return { network, prefix, text: `${normalised}/${prefix}` };
}

function addressValue(text: string): number {
  const parts = text.split('.').map(Number);
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function covers(allowed: AllowedIp, address: number): boolean {
  const mask = allowed.prefix === 0 ? 0 : (0xffffffff << (32 - allowed.prefix)) >>> 0;
  return ((address & mask) >>> 0) === allowed.network;
}

export type WireGuardDrop =
  | 'no-private-key' | 'no-peer-for-destination' | 'no-endpoint' | 'bad-mac1' | 'bad-message' | 'unknown-peer'
  | 'replay' | 'flood' | 'bad-keypair' | 'source-not-allowed' | 'bad-decrypt' | 'expired';

export class WireGuardDevice {
  private privateKey: Uint8Array | null = null;
  publicKey: Uint8Array | null = null;
  listenPort = 0;
  fwmark = 0;
  readonly peers = new Map<string, WireGuardPeer>();
  readonly drops = new Map<WireGuardDrop, number>();
  private readonly keypairsByIndex = new Map<number, { peer: WireGuardPeer; keypair: Keypair }>();
  private readonly handshakesByIndex = new Map<number, WireGuardPeer>();

  constructor(readonly name: string, private readonly host: WireGuardHost) {}

  private random(): RandomSource { return this.host.random ?? systemRandom; }

  private drop(reason: WireGuardDrop): false {
    this.drops.set(reason, (this.drops.get(reason) ?? 0) + 1);
    return false;
  }

  setPrivateKey(key: Uint8Array | null): void {
    this.privateKey = key;
    this.publicKey = key === null ? null : publicKeyOf(key);
    for (const peer of this.peers.values()) {
      const secret = this.privateKey;
      peer.staticStatic = secret === null ? new Uint8Array(KEY_LEN) : x25519(secret, peer.publicKey);
      peer.current = peer.previous = peer.pending = null;
    }
    this.keypairsByIndex.clear();
    this.handshakesByIndex.clear();
  }

  hasPrivateKey(): boolean { return this.privateKey !== null; }
  getPrivateKey(): Uint8Array | null { return this.privateKey; }

  static keyId(publicKey: Uint8Array): string {
    return [...publicKey].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  setPeer(config: WireGuardPeerConfig, options: { replaceAllowedIps?: boolean } = {}): WireGuardPeer {
    const id = WireGuardDevice.keyId(config.publicKey);
    const secret = this.privateKey;
    const staticStatic = secret === null ? new Uint8Array(KEY_LEN) : x25519(secret, config.publicKey);
    const held = this.peers.get(id);
    if (held === undefined) {
      const peer = new WireGuardPeer(config, staticStatic);
      this.peers.set(id, peer);
      return peer;
    }
    if (config.endpoint !== undefined) held.endpoint = config.endpoint;
    if (config.presharedKey !== undefined) held.presharedKey = config.presharedKey;
    if (config.persistentKeepalive !== undefined) held.persistentKeepalive = config.persistentKeepalive;
    if (config.allowedIps !== undefined) {
      held.allowedIps = options.replaceAllowedIps === false
        ? [...held.allowedIps, ...config.allowedIps.filter((added) => !held.allowedIps.some((known) => known.text === added.text))]
        : [...config.allowedIps];
    }
    return held;
  }

  removePeer(publicKey: Uint8Array): boolean {
    return this.peers.delete(WireGuardDevice.keyId(publicKey));
  }

  private ownerOf(allowedText: string, except?: WireGuardPeer): WireGuardPeer | undefined {
    return [...this.peers.values()].find((peer) => peer !== except && peer.allowedIps.some((entry) => entry.text === allowedText));
  }

  claimAllowedIps(peer: WireGuardPeer): void {
    for (const entry of peer.allowedIps) {
      const owner = this.ownerOf(entry.text, peer);
      if (owner !== undefined) owner.allowedIps = owner.allowedIps.filter((known) => known.text !== entry.text);
    }
  }

  peerForDestination(address: string): WireGuardPeer | null {
    const value = addressValue(address);
    let best: WireGuardPeer | null = null;
    let bestPrefix = -1;
    for (const peer of this.peers.values()) {
      for (const entry of peer.allowedIps) {
        if (entry.prefix > bestPrefix && covers(entry, value)) { best = peer; bestPrefix = entry.prefix; }
      }
    }
    return best;
  }

  transmit(packet: IPv4Packet): boolean {
    if (this.privateKey === null) return this.drop('no-private-key');
    const peer = this.peerForDestination(packet.destinationIP.toString());
    if (peer === null) return this.drop('no-peer-for-destination');
    const keypair = this.usableKeypair(peer);
    if (keypair === null) {
      if (peer.staged.length < 128) peer.staged.push(packet);
      return this.initiate(peer);
    }
    return this.sendData(peer, keypair, packet);
  }

  private usableKeypair(peer: WireGuardPeer): Keypair | null {
    const keypair = peer.current;
    if (keypair === null) return null;
    const age = this.host.nowMs() - keypair.birthMs;
    if (age >= REJECT_AFTER_TIME_MS || keypair.sendCounter >= REJECT_AFTER_MESSAGES) return null;
    return keypair;
  }

  private claimIndex(): number {
    let index = new DataView(this.random()(4).buffer).getUint32(0, true);
    while (index === 0 || this.keypairsByIndex.has(index) || this.handshakesByIndex.has(index)) index = (index + 1) >>> 0;
    return index;
  }

  initiate(peer: WireGuardPeer): boolean {
    if (this.privateKey === null || this.publicKey === null) return this.drop('no-private-key');
    if (peer.endpoint === undefined) return this.drop('no-endpoint');
    const now = this.host.nowMs();
    if (peer.pending !== null && now - peer.pending.sentMs < REKEY_TIMEOUT_MS) return true;
    const index = this.claimIndex();
    const created = createInitiation(
      index, { privateKey: this.privateKey, publicKey: this.publicKey }, peer.publicKey, peer.staticStatic, now, this.random());
    if (created === null) return false;
    peer.pending = { handshake: created.handshake, sentMs: now };
    this.handshakesByIndex.set(index, peer);
    peer.txBytes += created.message.length;
    return this.host.sendDatagram(peer.endpoint, this.listenPort, created.message, INITIATION_LEN);
  }

  private sendData(peer: WireGuardPeer, keypair: Keypair, packet: IPv4Packet | null): boolean {
    if (peer.endpoint === undefined) return this.drop('no-endpoint');
    const plain = packet === null ? new Uint8Array(0) : encodePacket(packet);
    const wireLength = packet === null ? 0 : Math.ceil(packet.totalLength / PAD_MULTIPLE) * PAD_MULTIPLE;
    const padded = packet === null ? plain : concatBytes([plain, new Uint8Array((PAD_MULTIPLE - (plain.length % PAD_MULTIPLE)) % PAD_MULTIPLE)]);
    const counter = keypair.sendCounter++;
    const header = new Uint8Array(DATA_HEADER_LEN);
    const view = new DataView(header.buffer);
    view.setUint32(0, MESSAGE_DATA, true);
    view.setUint32(4, keypair.remoteIndex, true);
    view.setBigUint64(8, counter, true);
    const message = concatBytes([header, aeadSeal(keypair.sending, counter, new Uint8Array(0), padded)]);
    peer.txBytes += message.length;
    return this.host.sendDatagram(peer.endpoint, this.listenPort, message, DATA_HEADER_LEN + wireLength + TAG_LEN);
  }

  sendKeepalive(peer: WireGuardPeer): boolean {
    const keypair = this.usableKeypair(peer);
    if (keypair === null) return this.initiate(peer);
    return this.sendData(peer, keypair, null);
  }

  receive(source: WireGuardEndpoint, bytes: Uint8Array): boolean {
    if (this.privateKey === null || this.publicKey === null) return this.drop('no-private-key');
    if (bytes.length < 4) return this.drop('bad-message');
    const type = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
    if (type === MESSAGE_INITIATION && bytes.length === INITIATION_LEN) return this.receiveInitiation(source, bytes);
    if (type === MESSAGE_RESPONSE && bytes.length === RESPONSE_LEN) return this.receiveResponse(source, bytes);
    if (type === MESSAGE_DATA && bytes.length >= DATA_HEADER_LEN + TAG_LEN) return this.receiveData(source, bytes);
    return this.drop('bad-message');
  }

  private receiveInitiation(source: WireGuardEndpoint, bytes: Uint8Array): boolean {
    const own = { privateKey: this.privateKey as Uint8Array, publicKey: this.publicKey as Uint8Array };
    if (!validMac1(bytes, own.publicKey)) return this.drop('bad-mac1');
    let found: WireGuardPeer | null = null;
    const consumed = consumeInitiation(bytes, own, (remoteStatic) => {
      found = this.peers.get(WireGuardDevice.keyId(remoteStatic)) ?? null;
      return found === null ? null : (found as WireGuardPeer).staticStatic;
    });
    const peer = found as WireGuardPeer | null;
    if (consumed === null || peer === null) return this.drop('unknown-peer');
    const now = this.host.nowMs();
    if (compareBytes(consumed.timestamp, peer.latestTimestamp) <= 0) return this.drop('replay');
    if (now - peer.lastInitiationConsumedMs < INITIATION_INTERVAL_MS) return this.drop('flood');
    peer.latestTimestamp = consumed.timestamp;
    peer.lastInitiationConsumedMs = now;
    const index = this.claimIndex();
    const response = createResponse(index, consumed, peer.presharedKey, this.random());
    if (response === null) return this.drop('bad-keypair');
    const keys = deriveSessionKeys(response.state, false);
    const keypair: Keypair = {
      ...keys, localIndex: index, remoteIndex: consumed.remoteIndex, initiator: false, birthMs: now,
      sendCounter: 0n, highestReceived: -1n, window: new Set(), confirmed: false,
    };
    this.installKeypair(peer, keypair);
    peer.endpoint = source;
    peer.latestHandshakeMs = now;
    peer.rxBytes += bytes.length;
    peer.txBytes += response.message.length;
    return this.host.sendDatagram(source, this.listenPort, response.message, RESPONSE_LEN);
  }

  private receiveResponse(source: WireGuardEndpoint, bytes: Uint8Array): boolean {
    const own = { privateKey: this.privateKey as Uint8Array, publicKey: this.publicKey as Uint8Array };
    if (!validMac1(bytes, own.publicKey)) return this.drop('bad-mac1');
    const receiverIndex = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
    const peer = this.handshakesByIndex.get(receiverIndex);
    if (peer === undefined || peer.pending === null) return this.drop('unknown-peer');
    const consumed = consumeResponse(bytes, peer.pending.handshake, own, peer.presharedKey);
    if (consumed === null) return this.drop('bad-keypair');
    const now = this.host.nowMs();
    const keys = deriveSessionKeys(consumed.state, true);
    const keypair: Keypair = {
      ...keys, localIndex: receiverIndex, remoteIndex: consumed.remoteIndex, initiator: true, birthMs: now,
      sendCounter: 0n, highestReceived: -1n, window: new Set(), confirmed: true,
    };
    this.handshakesByIndex.delete(receiverIndex);
    peer.pending = null;
    this.installKeypair(peer, keypair);
    peer.endpoint = source;
    peer.latestHandshakeMs = now;
    peer.rxBytes += bytes.length;
    this.sendData(peer, keypair, null);
    const staged = peer.staged;
    peer.staged = [];
    for (const packet of staged) this.sendData(peer, keypair, packet);
    return true;
  }

  private installKeypair(peer: WireGuardPeer, keypair: Keypair): void {
    if (peer.previous !== null) this.keypairsByIndex.delete(peer.previous.localIndex);
    peer.previous = peer.current;
    peer.current = keypair;
    this.keypairsByIndex.set(keypair.localIndex, { peer, keypair });
  }

  private receiveData(source: WireGuardEndpoint, bytes: Uint8Array): boolean {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const entry = this.keypairsByIndex.get(view.getUint32(4, true));
    if (entry === undefined) return this.drop('unknown-peer');
    const { peer, keypair } = entry;
    const counter = view.getBigUint64(8, true);
    const now = this.host.nowMs();
    if (now - keypair.birthMs >= REJECT_AFTER_TIME_MS || counter >= REJECT_AFTER_MESSAGES) return this.drop('expired');
    if (this.replayed(keypair, counter)) return this.drop('replay');
    const plain = aeadOpen(keypair.receiving, counter, new Uint8Array(0), bytes.subarray(DATA_HEADER_LEN));
    if (plain === null) return this.drop('bad-decrypt');
    this.markReceived(keypair, counter);
    keypair.confirmed = true;
    peer.endpoint = source;
    peer.rxBytes += bytes.length;
    if (plain.length === 0) return true;
    let packet: IPv4Packet;
    try {
      let end = plain.length;
      while (end > 0 && plain[end - 1] === 0) end--;
      packet = decodePacket(plain.subarray(0, end));
    } catch {
      return this.drop('bad-message');
    }
    const from = addressValue(packet.sourceIP.toString());
    if (!peer.allowedIps.some((allowed) => covers(allowed, from))) return this.drop('source-not-allowed');
    this.host.deliver(packet);
    return true;
  }

  private replayed(keypair: Keypair, counter: bigint): boolean {
    if (counter + REPLAY_WINDOW <= keypair.highestReceived) return true;
    return keypair.window.has(counter);
  }

  private markReceived(keypair: Keypair, counter: bigint): void {
    keypair.window.add(counter);
    if (counter > keypair.highestReceived) keypair.highestReceived = counter;
    for (const held of keypair.window) if (held + REPLAY_WINDOW <= keypair.highestReceived) keypair.window.delete(held);
  }

  equalsPublicKey(key: Uint8Array): boolean {
    return this.publicKey !== null && equalBytes(this.publicKey, key);
  }
}
