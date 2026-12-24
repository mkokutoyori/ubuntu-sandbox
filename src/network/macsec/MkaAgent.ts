import { TimerSet } from '@/events/TimerSet';
import { getDefaultScheduler, type IScheduler } from '@/events/Scheduler';
import { aesKeyWrap, aesKeyUnwrap } from '@/crypto/cipher';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { MACAddress, type EthernetFrame } from '../core/types';
import type { Port, PortFrameFilter } from '../hardware/Port';
import {
  ETHERTYPE_EAPOL, ETHERTYPE_MACSEC, CIPHER_SUITE_IDS, SAK_BYTES, protectFrame, validateFrame, sciKey,
  type MacsecCipherSuite, type MacsecPdu, type SecureChannelId,
} from './MacsecSecY';
import { MKA_MULTICAST, decodeBasic, decodeMkpdu, encodeMkpdu, type EapolMka, type Mkpdu, type PeerId } from './MkaPdu';
import { deriveIck, deriveKek } from './MkaKdf';

export const MKA_HELLO_MS = 2000;
export const MKA_LIFE_MS = 6000;
const PN_LIMIT = 0xc0000000;

export interface MkaPolicy {
  readonly name: string;
  readonly cipherSuite: MacsecCipherSuite;
  readonly keyServerPriority: number;
  readonly replayWindow: number;
  readonly sakRekeySeconds: number | null;
  readonly confidentiality: boolean;
}

export const DEFAULT_MKA_POLICY: MkaPolicy = {
  name: '*DEFAULT POLICY*', cipherSuite: 'gcm-aes-128', keyServerPriority: 0, replayWindow: 0, sakRekeySeconds: null, confidentiality: true,
};

export type MacsecAccessControl = 'must-secure' | 'should-secure';

export interface MkaPortConfig {
  readonly policy: MkaPolicy;
  readonly cak: Uint8Array;
  readonly ckn: Uint8Array;
  readonly accessControl: MacsecAccessControl;
}

export interface MacsecCounters {
  outPktsProtected: number;
  outPktsTooLong: number;
  inPktsOk: number;
  inPktsBadTag: number;
  inPktsNoSci: number;
  inPktsLate: number;
  inPktsNotValid: number;
  inPktsNoTag: number;
  inPktsUntagged: number;
}

interface PeerState {
  mi: string;
  mn: number;
  sci: SecureChannelId;
  priority: number;
  keyServer: boolean;
  desired: boolean;
  lastSeenMs: number;
  live: boolean;
  usesSak: boolean;
}

interface ReceiveChannel { keys: Map<number, Uint8Array>; highestPn: number }

interface Runtime {
  readonly port: string;
  config: MkaPortConfig;
  ick: Uint8Array;
  kek: Uint8Array;
  mi: string;
  mn: number;
  sci: SecureChannelId;
  peers: Map<string, PeerState>;
  kn: number;
  an: number;
  sak: Uint8Array | null;
  sakServerMi: string;
  txPn: number;
  receive: Map<string, ReceiveChannel>;
  lastSakAtMs: number;
  counters: MacsecCounters;
  timers: TimerSet;
  previousAn: number | null;
}

export interface MkaHost {
  readonly id: string;
  readonly name: string;
  getPort(name: string): Port | undefined;
  portMac(name: string): MACAddress;
  portNumber(name: string): number;
  randomBytes(length: number): Uint8Array;
  scheduler?(): IScheduler;
}

function emptyCounters(): MacsecCounters {
  return { outPktsProtected: 0, outPktsTooLong: 0, inPktsOk: 0, inPktsBadTag: 0, inPktsNoSci: 0, inPktsLate: 0, inPktsNotValid: 0, inPktsNoTag: 0, inPktsUntagged: 0 };
}

export interface MkaSessionView {
  readonly port: string;
  readonly policy: string;
  readonly localSci: SecureChannelId;
  readonly peerSci: SecureChannelId | null;
  readonly keyServer: boolean;
  readonly status: 'Secured' | 'Pending';
  readonly ckn: string;
  readonly kn: number;
  readonly cipherSuite: MacsecCipherSuite;
  readonly peers: number;
}

export class MkaAgent {
  private readonly runtimes = new Map<string, Runtime>();

  constructor(private readonly host: MkaHost) {}

  private now(): number {
    return (this.host.scheduler?.() ?? getDefaultScheduler()).now();
  }

  private timers(): TimerSet {
    return new TimerSet(() => this.host.scheduler?.() ?? getDefaultScheduler());
  }

  configure(portName: string, config: MkaPortConfig | null): void {
    this.dispose(portName);
    if (config === null) return;
    const port = this.host.getPort(portName);
    if (!port) return;
    const runtime: Runtime = {
      port: portName, config, ick: deriveIck(config.cak, config.ckn), kek: deriveKek(config.cak, config.ckn),
      mi: bytesToHex(this.host.randomBytes(12)), mn: 0,
      sci: { mac: this.host.portMac(portName).toString(), port: this.host.portNumber(portName) },
      peers: new Map(), kn: 0, an: 0, sak: null, sakServerMi: '', txPn: 1, receive: new Map(), lastSakAtMs: 0,
      counters: emptyCounters(), timers: this.timers(), previousAn: null,
    };
    this.runtimes.set(portName, runtime);
    runtime.timers.setInterval(() => this.tick(runtime), MKA_HELLO_MS);
    port.setFrameFilter(this.filterFor(runtime));
    this.sendHello(runtime);
  }

  dispose(portName: string): void {
    const runtime = this.runtimes.get(portName);
    if (!runtime) return;
    runtime.timers.clearAll();
    this.host.getPort(portName)?.setFrameFilter(null);
    this.runtimes.delete(portName);
  }

  configured(portName: string): MkaPortConfig | undefined { return this.runtimes.get(portName)?.config; }
  portNames(): readonly string[] { return [...this.runtimes.keys()]; }
  counters(portName: string): MacsecCounters | undefined { return this.runtimes.get(portName)?.counters; }

  session(portName: string): MkaSessionView | undefined {
    const runtime = this.runtimes.get(portName);
    if (!runtime) return undefined;
    const live = [...runtime.peers.values()].filter((peer) => peer.live);
    return {
      port: portName, policy: runtime.config.policy.name, localSci: runtime.sci, peerSci: live[0]?.sci ?? null,
      keyServer: this.electedServer(runtime) === runtime.mi, status: runtime.sak !== null ? 'Secured' : 'Pending',
      ckn: bytesToHex(runtime.config.ckn), kn: runtime.kn, cipherSuite: runtime.config.policy.cipherSuite, peers: live.length,
    };
  }

  private filterFor(runtime: Runtime): PortFrameFilter {
    return {
      egress: (frame) => this.egress(runtime, frame),
      ingress: (frame) => this.ingress(runtime, frame),
    };
  }

  private egress(runtime: Runtime, frame: EthernetFrame): EthernetFrame | null {
    if (frame.etherType === ETHERTYPE_EAPOL) return frame;
    if (runtime.sak === null || runtime.txPn >= PN_LIMIT) {
      return runtime.config.accessControl === 'must-secure' ? null : frame;
    }
    const pn = runtime.txPn++;
    runtime.counters.outPktsProtected++;
    return protectFrame(frame, runtime.sak, runtime.sci, runtime.an, pn, runtime.config.policy.confidentiality);
  }

  private ingress(runtime: Runtime, frame: EthernetFrame): EthernetFrame | null {
    if (frame.etherType === ETHERTYPE_EAPOL) {
      const payload = frame.payload as unknown as EapolMka | undefined;
      if (payload?.type === 'eapol-mka') { this.receiveMkpdu(runtime, frame, payload); return null; }
      return frame;
    }
    if (frame.etherType !== ETHERTYPE_MACSEC) {
      if (runtime.config.accessControl === 'must-secure') { runtime.counters.inPktsNoTag++; return null; }
      runtime.counters.inPktsUntagged++;
      return frame;
    }
    const pdu = frame.payload as unknown as MacsecPdu;
    const channel = runtime.receive.get(sciKey(pdu.sci));
    const key = channel?.keys.get(pdu.an);
    if (!channel || !key) { runtime.counters.inPktsNoSci++; return null; }
    const window = runtime.config.policy.replayWindow;
    if (pdu.pn + window <= channel.highestPn) { runtime.counters.inPktsLate++; return null; }
    const decoded = validateFrame(frame, key);
    if (typeof decoded === 'string') {
      if (decoded === 'icv') runtime.counters.inPktsNotValid++; else runtime.counters.inPktsBadTag++;
      return null;
    }
    channel.highestPn = Math.max(channel.highestPn, pdu.pn);
    runtime.counters.inPktsOk++;
    return decoded;
  }

  private tick(runtime: Runtime): void {
    const now = this.now();
    let lost = false;
    for (const [mi, peer] of runtime.peers) {
      if (now - peer.lastSeenMs > MKA_LIFE_MS) {
        runtime.peers.delete(mi);
        if (peer.live) lost = true;
      }
    }
    if (lost) this.dropSak(runtime);
    this.maintainSak(runtime);
    this.sendHello(runtime);
  }

  private dropSak(runtime: Runtime): void {
    runtime.sak = null;
    runtime.receive.clear();
    runtime.txPn = 1;
  }

  private peerIds(runtime: Runtime, live: boolean): PeerId[] {
    return [...runtime.peers.values()].filter((peer) => peer.live === live).map((peer) => ({ mi: peer.mi, mn: peer.mn }));
  }

  private electedServer(runtime: Runtime): string | null {
    const candidates = [
      { mi: runtime.mi, priority: runtime.config.policy.keyServerPriority, sci: runtime.sci },
      ...[...runtime.peers.values()].filter((peer) => peer.live && peer.keyServer).map((peer) => ({ mi: peer.mi, priority: peer.priority, sci: peer.sci })),
    ].filter((candidate) => candidate.priority !== 255);
    candidates.sort((a, b) => a.priority - b.priority || sciKey(a.sci).localeCompare(sciKey(b.sci)));
    return candidates[0]?.mi ?? null;
  }

  private maintainSak(runtime: Runtime): void {
    if (this.electedServer(runtime) !== runtime.mi) return;
    const live = [...runtime.peers.values()].filter((peer) => peer.live);
    if (live.length === 0) return;
    const rekey = runtime.config.policy.sakRekeySeconds;
    const due = rekey !== null && this.now() - runtime.lastSakAtMs >= rekey * 1000;
    const missingReceiver = live.some((peer) => !runtime.receive.has(sciKey(peer.sci)));
    if (runtime.sak !== null && !due && !missingReceiver && runtime.txPn < PN_LIMIT) return;
    this.installNewSak(runtime, live);
  }

  private installNewSak(runtime: Runtime, live: readonly PeerState[]): void {
    const suite = runtime.config.policy.cipherSuite;
    runtime.kn += 1;
    runtime.previousAn = runtime.sak === null ? null : runtime.an;
    runtime.an = (runtime.an + 1) & 0x03;
    runtime.sak = this.host.randomBytes(SAK_BYTES[suite]);
    runtime.sakServerMi = runtime.mi;
    runtime.txPn = 1;
    runtime.lastSakAtMs = this.now();
    for (const peer of live) this.installReceive(runtime, peer.sci, runtime.an, runtime.sak);
  }

  private installReceive(runtime: Runtime, sci: SecureChannelId, an: number, key: Uint8Array): void {
    const id = sciKey(sci);
    const channel = runtime.receive.get(id) ?? { keys: new Map<number, Uint8Array>(), highestPn: 0 };
    channel.keys.set(an, key);
    if (runtime.previousAn !== null && runtime.previousAn !== an) channel.keys.delete((an + 2) & 0x03);
    channel.highestPn = 0;
    runtime.receive.set(id, channel);
  }

  private basic(runtime: Runtime): Mkpdu['basic'] {
    return {
      priority: runtime.config.policy.keyServerPriority, keyServer: this.electedServer(runtime) === runtime.mi, macsecDesired: true,
      capability: runtime.config.policy.confidentiality ? 2 : 1, sci: runtime.sci, mi: runtime.mi, mn: runtime.mn, ckn: runtime.config.ckn,
    };
  }

  private sendHello(runtime: Runtime): void {
    const port = this.host.getPort(runtime.port);
    if (!port) return;
    runtime.mn += 1;
    const server = this.electedServer(runtime) === runtime.mi && runtime.sak !== null;
    const live = [...runtime.peers.values()].filter((peer) => peer.live);
    const destination = new MACAddress(MKA_MULTICAST);
    const source = this.host.portMac(runtime.port);
    const mkpdu: Mkpdu = {
      basic: this.basic(runtime), live: this.peerIds(runtime, true), potential: this.peerIds(runtime, false),
      ...(server && live.some((peer) => !peer.usesSak) ? {
        distributedSak: {
          an: runtime.an, confidentialityOffset: 0, kn: runtime.kn,
          cipherSuite: runtime.config.policy.cipherSuite === 'gcm-aes-128' ? null : CIPHER_SUITE_IDS[runtime.config.policy.cipherSuite],
          wrapped: aesKeyWrap(runtime.kek, runtime.sak!),
        },
      } : {}),
      ...(runtime.sak !== null && runtime.sakServerMi !== '' ? {
        sakUse: { latestAn: runtime.an, latestTx: true, latestRx: true, serverMi: runtime.sakServerMi, kn: runtime.kn, lowestPn: 0 },
      } : {}),
    };
    const bytes = encodeMkpdu(mkpdu, runtime.ick, destination, source);
    const payload: EapolMka = { type: 'eapol-mka', bytes };
    port.sendFrame({ srcMAC: source, dstMAC: destination, etherType: ETHERTYPE_EAPOL, payload: payload as never });
  }

  private receiveMkpdu(runtime: Runtime, frame: EthernetFrame, payload: EapolMka): void {
    const basicProbe = decodeBasic(payload.bytes);
    if (basicProbe === null || bytesToHex(basicProbe.ckn) !== bytesToHex(runtime.config.ckn)) return;
    const mkpdu = decodeMkpdu(payload.bytes, runtime.ick, frame.dstMAC, frame.srcMAC);
    if (mkpdu === null || mkpdu.basic.mi === runtime.mi) return;
    const known = runtime.peers.get(mkpdu.basic.mi);
    const peer: PeerState = known ?? {
      mi: mkpdu.basic.mi, mn: 0, sci: mkpdu.basic.sci, priority: 0, keyServer: false, desired: false, lastSeenMs: 0, live: false, usesSak: false,
    };
    peer.mn = mkpdu.basic.mn;
    peer.sci = mkpdu.basic.sci;
    peer.priority = mkpdu.basic.priority;
    peer.keyServer = mkpdu.basic.priority !== 255;
    peer.desired = mkpdu.basic.macsecDesired;
    peer.lastSeenMs = this.now();
    const lists = [...mkpdu.live, ...mkpdu.potential];
    const heardMe = lists.some((entry) => entry.mi === runtime.mi);
    const becameLive = heardMe && !peer.live;
    if (becameLive) peer.live = true;
    runtime.peers.set(peer.mi, peer);
    if (mkpdu.sakUse && runtime.sak !== null && mkpdu.sakUse.kn === runtime.kn && mkpdu.sakUse.serverMi === runtime.sakServerMi) peer.usesSak = true;
    if (mkpdu.distributedSak && peer.live && this.electedServer(runtime) === peer.mi) this.acceptSak(runtime, peer, mkpdu.distributedSak);
    if (becameLive) {
      this.maintainSak(runtime);
      this.sendHello(runtime);
    }
  }

  private acceptSak(runtime: Runtime, server: PeerState, distributed: NonNullable<Mkpdu['distributedSak']>): void {
    if (distributed.kn <= runtime.kn && runtime.sakServerMi === server.mi) return;
    const suite: MacsecCipherSuite = distributed.cipherSuite === null || distributed.cipherSuite === CIPHER_SUITE_IDS['gcm-aes-128'] ? 'gcm-aes-128' : 'gcm-aes-256';
    if (distributed.cipherSuite !== null && distributed.cipherSuite !== CIPHER_SUITE_IDS[suite]) return;
    const sak = aesKeyUnwrap(runtime.kek, distributed.wrapped);
    if (sak === null || sak.length !== SAK_BYTES[suite]) return;
    if (suite !== runtime.config.policy.cipherSuite) return;
    runtime.kn = distributed.kn;
    runtime.previousAn = runtime.sak === null ? null : runtime.an;
    runtime.an = distributed.an;
    runtime.sak = sak;
    runtime.sakServerMi = server.mi;
    runtime.txPn = 1;
    runtime.lastSakAtMs = this.now();
    for (const peer of runtime.peers.values()) if (peer.live) this.installReceive(runtime, peer.sci, runtime.an, sak);
    this.sendHello(runtime);
  }
}

export { hexToBytes };
