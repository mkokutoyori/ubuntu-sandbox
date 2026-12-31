import { ETC_RESOLV_CONF } from '@/network/devices/linux/net/ResolvConfPaths';
import { IPAddress, SubnetMask, IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP, UDP_PORT_IKE, UDP_PORT_IKE_NAT_T, icmpTypeNumber } from '../../../core/types';
import type { ICMPPacket, IPv4Packet, UDPPacket } from '../../../core/types';
import type { IEventBus } from '@/events/EventBus';
import type { IScheduler } from '@/events/Scheduler';
import { simulationNowMs } from '@/network/core/SystemClock';
import { IPSecEngine, peerAddress } from '../../../ipsec/IPSecEngine';
import { ipsecEngineHostFor } from '../../../ipsec/IpsecEngineHost';
import { ikePortFor } from '../../../ipsec/exchange/IkeWire';
import { isIkeExchange, type IkeExchangeKind, type IkeExchangeMessage } from '../../../ipsec/exchange/IkeExchange';
import type {
  CryptoMapEntry, EapClientCredentials, EapRequestSeen, IkeConfigReply, IkeConfigRequest, IPSec_SA, SATrafficSelector,
} from '../../../ipsec/IPSecTypes';
import { EAP_METHOD } from '../../../ipsec/Ikev2Eap';
import type { IkeCertAuthConfig } from '../../../ipsec/IkeCertAuthConfig';
import { CertificateVerifier, type VerificationResult } from '../../../pki/CertificateVerifier';
import type { PkiPrivateKey } from '../../../pki/PkiKeyPair';
import type { X509Certificate } from '../../../pki/X509Certificate';
import { OP_CHALLENGE, OP_FAILURE, OP_SUCCESS, parseMschapv2Frame } from '../../../radius/eaptls/PeapMsChapV2InnerAuth';
import { bytesToUtf8 } from '@/crypto/encoding';
import {
  confirmedIdentity, identityMatches, keyOfCertificate, loadCaCertificates, loadEndEntityCertificate, loadPrivateKeys,
  signatureNamesOf, strongswanDn,
} from './StrongswanCredentials';
import { sameIpsecTransforms } from '../../../ipsec/transforms';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { XfrmDatabase, XfrmEvent } from '../xfrm/XfrmDatabase';
import type { XfrmMode, XfrmPolicy, XfrmState } from '../xfrm/XfrmTypes';
import {
  authRoundsOf, hostOf, ikeVersionOf, isAggressive, sharesPeerConfig, parseIpsecConf, parseIpsecSecrets,
  secretFor, xauthSecretFor, type AuthRound, type IpsecConn, type IpsecSecret,
} from './IpsecConf';
import {
  childAlgorithmsText, combinationsOf, defaultStrongswanProposal, formatStrongswanProposal, groupName,
  parseStrongswanProposals, type SelectedProposal, type StrongswanProposal,
} from './StrongswanProposal';
import { certificateListing } from './CharonCertificates';
import { CharonKernel, type ChildEndpoints, type InstalledPolicies, type SourceRouting } from './CharonKernel';
import { loadedCharonPlugins } from './CharonPlugins';
import { AddressPool } from './CharonPools';
import { SelectorList, TrafficSelector, pairsBetween } from './TrafficSelector';
import {
  CHARON_WORKER_THREADS, beforeStrokeListens, dbg0, dbg1, legacySyslogRecords, strokeReply, type CharonLine,
} from './CharonLog';

export const IPSEC_CONF_PATH = '/etc/ipsec.conf';
export const IPSEC_SECRETS_PATH = '/etc/ipsec.secrets';
const RESOLVCONF_EXEC = '/sbin/resolvconf';
const ROUTING_TABLE = 220;
const RETRANSMIT_TRIES = 5;
const DEFAULT_KEYINGTRIES = 3;
const DEFAULT_IKE_LIFETIME = 10800;
const DEFAULT_LIFETIME = 3600;
const DEFAULT_MARGIN = 540;
const DEFAULT_DPD_DELAY = 30;
const RETRANSMISSION_SECONDS = 165;
const REPLAY_WINDOW = 32;
const REKEY_RETRY_SECONDS = 15;
const REKEY_RETRY_JITTER = 10;
const ENGINE_NAME = 'charon';
const ANY_PEER = '0.0.0.0';
const OPENING_KINDS: ReadonlySet<IkeExchangeKind> = new Set(['main', 'aggressive', 'sa-init']);
const CHILD_KINDS: ReadonlySet<IkeExchangeKind> = new Set(['quick', 'create-child-sa']);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PSK_METHOD = 'pre-shared key';
const CERTIFICATE_AUTHENTICATED = '';
const CHARON_CONF_PATH = '/etc/strongswan.d/charon.conf';
const STRONGSWAN_CONF_PATH = '/etc/strongswan.conf';
const DEFAULT_NAT_KEEPALIVE = 20;
const AUTHENTICATION_REASONS = /PSK mismatch|AUTHENTICATION_FAILED|Certificate|Peer ID|TS_UNACCEPTABLE|No matching transform/;
const EAP_CLIENT_METHODS: ReadonlySet<string> = new Set([EAP_METHOD, 'eap-mschapv2']);
const EAP_METHOD_NAMES: Readonly<Record<string, string>> = Object.freeze({
  'md5-challenge': 'EAP_MD5', gtc: 'EAP_GTC', tls: 'EAP_TLS', ttls: 'EAP_TTLS', peap: 'EAP_PEAP',
});
const MSCHAPV2_ERROR_NAMES: Readonly<Record<number, string>> = Object.freeze({
  646: 'ERROR_RESTRICTED_LOGON_HOURS', 647: 'ERROR_ACCT_DISABLED', 648: 'ERROR_PASSWD_EXPIRED',
  649: 'ERROR_NO_DIALIN_PERMISSION', 691: 'ERROR_AUTHENTICATION_FAILURE', 709: 'ERROR_CHANGING_PASSWORD',
});

export interface CharonEgress {
  readonly sourceIp: IPAddress;
  readonly interfaceName: string;
  readonly nextHopIP: IPAddress;
}

export interface CharonDelivery {
  readonly sourceIP: IPAddress;
  readonly destinationIP: IPAddress;
  readonly udp: UDPPacket;
}

export interface CharonHost {
  readonly id: string;
  readonly name: string;
  readonly vfs: VirtualFileSystem;
  hostname(): string;
  bus(): IEventBus;
  scheduler(): IScheduler;
  syslog(priority: number, message: string): void;
  wallClock(): Date;
  kernel(): { readonly sysname: string; readonly release: string; readonly machine: string };
  cpuFlags(): readonly string[];
  localAddresses(): IPAddress[];
  egressFor(destination: IPAddress): CharonEgress | null;
  resolveHostSync(name: string): IPAddress | null;
  serviceName(port: number, protocol: 'tcp' | 'udp'): string | null;
  interfaceAddress(iface: string): IPAddress | null;
  interfaceDown(iface: string): boolean;
  interfaceMtu(iface: string): number | undefined;
  bindUdp(port: number, listener: (delivery: CharonDelivery) => void): boolean;
  closeUdp(port: number): void;
  sendUdp(destination: IPAddress, port: number, payload: unknown, destinationPort?: number): boolean;
  addVirtualIp(iface: string, address: IPAddress): void;
  removeVirtualIp(iface: string, address: IPAddress): void;
  addRoute(table: number, network: IPAddress, mask: SubnetMask, nextHop: IPAddress, source: IPAddress): void;
  removeRoute(table: number, network: IPAddress, mask: SubnetMask): void;
  addRule(priority: number, table: number): void;
  removeRule(priority: number): void;
  schedule(delayMs: number, task: () => void): () => void;
  readonly xfrm: XfrmDatabase;
}

interface ChildSa {
  readonly name: string;
  readonly resolved: ResolvedConn;
  readonly entry: CryptoMapEntry;
  readonly uniqueId: number;
  readonly endpoints: ChildEndpoints;
  readonly sa: IPSec_SA;
  readonly proposal: SelectedProposal;
  readonly installedAt: number;
  readonly rekeyAt: number | null;
  readonly policies: InstalledPolicies;
  readonly states: readonly XfrmState[];
  readonly cancelRekey: () => void;
}

interface VirtualAddressLease {
  readonly pool: AddressPool;
  readonly identity: string;
  readonly address: IPAddress;
}

interface IkeSa {
  readonly name: string;
  readonly key: string;
  uniqueId: number;
  readonly resolved: ResolvedConn;
  readonly version: 1 | 2;
  readonly initiator: boolean;
  readonly peer: IPAddress;
  readonly localHost: IPAddress;
  readonly localId: string;
  readonly remoteId: string;
  readonly egress: CharonEgress;
  readonly proposal: SelectedProposal;
  establishedAt: number;
  renewal: { readonly kind: 'reauthentication' | 'rekeying'; readonly at: number } | null;
  spis: IkeSpis;
  readonly localRounds: readonly AuthRound[];
  readonly virtualIp: IPAddress | null;
  readonly remoteXauthId: string | null;
  readonly lease: VirtualAddressLease | null;
  readonly dnsServers: readonly IPAddress[];
  readonly children: ChildSa[];
  cancelRenewal: () => void;
  childInAuthentication: boolean;
}

interface IkeSpis {
  readonly initiator: string;
  readonly responder: string;
}

interface HalfOpenExchange {
  readonly thread: number;
  readonly uniqueId: number;
  readonly version: 1 | 2;
  identity: string;
  readonly group: number;
  readonly localHost: IPAddress;
  selection: CharonLine[];
  readonly authLines: CharonLine[];
  readonly configLines: CharonLine[];
  remoteId: string | null;
  xauthId: string | null;
  lease: VirtualAddressLease | null;
}

interface InitiationAttempt {
  readonly lines: CharonLine[];
  readonly opening: CharonLine;
  group?: number;
}

interface TrapPolicy {
  readonly uniqueId: number;
  readonly policies: InstalledPolicies;
}

interface ResolvedConn {
  readonly conn: IpsecConn;
  readonly version: 1 | 2;
  readonly ike: readonly SelectedProposal[];
  readonly esp: readonly SelectedProposal[];
  readonly ikeLifetime: number;
  readonly lifetime: number;
  readonly margin: number;
  readonly keyingTries: number;
  readonly mode: XfrmMode;
  readonly rekeys: boolean;
  readonly reauthenticates: boolean;
  readonly dpd: { readonly action: string; readonly delay: number } | null;
}

export interface UpOutcome {
  readonly lines: string[];
  readonly established: boolean;
}

interface Conclusion {
  readonly lines: CharonLine[];
  readonly established: boolean;
}

type Concluding<T> = T | Promise<T>;
export type Initiation = Concluding<UpOutcome>;

function onceConcluded<T, R>(outcome: Concluding<T>, proceed: (outcome: T) => R): Concluding<R> {
  return outcome instanceof Promise ? outcome.then(proceed) : proceed(outcome);
}

function parseDuration(text: string | undefined, fallback: number): number {
  if (text === undefined) return fallback;
  const match = /^(\d+)([smhd]?)$/.exec(text.trim());
  if (!match) return fallback;
  const scale = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[match[2]] ?? 1;
  return Number.parseInt(match[1], 10) * scale;
}

function unacceptableIdentity(conn: IpsecConn, required: string | null): CharonLine[] {
  return [
    dbg1('CFG', `constraint check failed: identity '${required === null ? '%any' : strongswanDn(required)}' required `),
    dbg1('CFG', `selected peer config '${conn.name}' unacceptable: constraint checking failed`),
    dbg1('CFG', 'no alternative config found'),
  ];
}

function addressRefusal(reason: string): CharonLine[] {
  return /^IPv4 (address )?pool/.test(reason) ? [dbg1('IKE', 'received INTERNAL_ADDRESS_FAILURE notify, no CHILD_SA built')] : [];
}

function randomBelow(bound: number): number {
  return bound <= 0 ? 0 : Math.floor(Math.random() * bound);
}

function hex(value: number, width: number): string {
  return (value >>> 0).toString(16).padStart(width, '0');
}

function listed(subnets: string | undefined): string {
  return subnets === undefined ? 'dynamic' : subnets.split(',').map(subnet => subnet.trim()).join(' ');
}

function engineSelectors(local: SelectorList | null, remote: SelectorList | null, version: 1 | 2): SATrafficSelector {
  const anywhere = SelectorList.of([TrafficSelector.ofSide('', '')]);
  const [first, ...others] = pairsBetween(local ?? anywhere, remote ?? anywhere).map((pair): SATrafficSelector => ({
    srcAddress: pair.local.network.toString(), srcWildcard: pair.local.wildcard(),
    dstAddress: pair.remote.network.toString(), dstWildcard: pair.remote.wildcard(), protocol: 0, srcPort: 0, dstPort: 0,
  }));
  return version === 1 ? first : { ...first, furtherPairs: others };
}

function spiText(spi: string | undefined): string {
  return (spi ?? '').replace(/^0x/i, '').toLowerCase().padStart(16, '0');
}

export function timeDelta(seconds: number): string {
  let delta = Math.abs(Math.trunc(seconds));
  let unit = 'second';
  if (delta > 2 * 60 * 60 * 24) { delta = Math.trunc(delta / 86400); unit = 'day'; }
  else if (delta > 2 * 60 * 60) { delta = Math.trunc(delta / 3600); unit = 'hour'; }
  else if (delta > 2 * 60) { delta = Math.trunc(delta / 60); unit = 'minute'; }
  return `${delta} ${unit}${delta === 1 ? '' : 's'}`;
}

function wallTime(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${MONTHS[date.getMonth()]} ${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:`
    + `${two(date.getSeconds())} ${String(date.getFullYear()).padStart(4, '0')}`;
}

function modeOf(conn: IpsecConn): XfrmMode {
  return conn.settings.get('type')?.toLowerCase() === 'transport' ? 'transport' : 'tunnel';
}

function retriesFor(delay: number): number {
  return 1 + Math.round(RETRANSMISSION_SECONDS / Math.max(1, delay));
}

function pad12(text: string): string {
  return text.padStart(12, ' ');
}

class RecordingVerifier extends CertificateVerifier {
  constructor(
    trustAnchors: readonly X509Certificate[], private readonly own: X509Certificate,
    private readonly judge: (certificate: X509Certificate) => string | null,
  ) { super({ trustAnchors }); }

  override verify(certificate: X509Certificate): VerificationResult {
    if (certificate.signature === this.own.signature) return { ok: true };
    return this.judge(certificate) === null ? { ok: true } : { ok: false, reason: 'unknown' };
  }
}

export class Charon {
  private engine: IPSecEngine | null = null;
  private startedAtMs = 0;
  private startedWall = new Date(0);
  private nextIkeId = 1;
  private nextChildId = 1;
  private sas: IkeSa[] = [];
  private readonly traps = new Map<string, TrapPolicy>();
  private loaded: IpsecConn[] = [];
  private secrets: IpsecSecret[] = [];
  private caCerts: X509Certificate[] = [];
  private privateKeys: PkiPrivateKey[] = [];
  private pools = new Map<string, AddressPool>();
  private kernel: CharonKernel;
  private readonly entryOwners = new WeakMap<CryptoMapEntry, string>();
  private readonly initiating = new Map<string, InitiationAttempt>();
  private readonly halfOpen = new Map<string, HalfOpenExchange>();
  private readonly offeredSelectors = new Map<string, SATrafficSelector>();
  private readonly pendingTimers = new Set<() => void>();
  private unsubscribe: (() => void) | null = null;
  private lastWorkerThread = 0;

  constructor(private readonly host: CharonHost) {
    this.kernel = new CharonKernel(host.xfrm, this.sourceRouting());
  }

  private nextWorkerThread(): number {
    this.lastWorkerThread = this.lastWorkerThread % CHARON_WORKER_THREADS + 1;
    return this.lastWorkerThread;
  }

  private publish(thread: number, lines: readonly CharonLine[]): string[] {
    for (const line of lines) {
      for (const record of legacySyslogRecords(thread, line)) this.host.syslog(record.priority, record.message);
    }
    return lines.filter(line => line.heardByStroke).map(line => line.text);
  }

  private later(delayMs: number, task: () => void): () => void {
    const cancel = this.host.schedule(delayMs, () => {
      this.pendingTimers.delete(cancel);
      if (this.engine !== null) task();
    });
    this.pendingTimers.add(cancel);
    return () => {
      this.pendingTimers.delete(cancel);
      cancel();
    };
  }

  get running(): boolean {
    return this.engine !== null;
  }

  start(): void {
    if (this.engine !== null) return;
    const engine = new IPSecEngine(this.engineHost());
    engine.setEventBus(this.host.bus());
    engine.setScheduler(this.host.scheduler());
    engine.setReplayWindowSize(REPLAY_WINDOW);
    engine.setIdleNatKeepalive(this.natKeepaliveSeconds());
    engine.setConfigMethod((peerIp, request, entry) => this.assignConfiguration(peerIp, request, entry ?? null));
    engine.start();
    this.engine = engine;
    this.startedAtMs = simulationNowMs();
    this.startedWall = this.host.wallClock();
    this.nextIkeId = 1;
    this.nextChildId = 1;
    this.pools = new Map();
    this.kernel = new CharonKernel(this.host.xfrm, this.sourceRouting());
    this.host.xfrm.register({ acquire: (policy, packet) => this.acquire(policy, packet) });
    this.host.xfrm.bypassSockets([UDP_PORT_IKE, UDP_PORT_IKE_NAT_T]);
    this.reload();
    this.rereadCaCerts();
    this.host.bindUdp(UDP_PORT_IKE, (delivery) => this.receive(delivery));
    this.host.bindUdp(UDP_PORT_IKE_NAT_T, (delivery) => this.receive(delivery));
    this.host.addRule(ROUTING_TABLE, ROUTING_TABLE);
    this.unsubscribe = this.followEngine();
    for (const conn of this.connections()) {
      const auto = (conn.settings.get('auto') ?? 'ignore').toLowerCase();
      if (auto === 'route') this.route(conn.name);
      else if (auto === 'start') this.persist(conn.name);
    }
  }

  private followEngine(): () => void {
    const bus = this.host.bus();
    const own = (payload: { readonly deviceId: string }): boolean => payload.deviceId === this.host.id;
    const subscriptions = [
      bus.subscribe('ipsec.sa.installed', ({ payload }) => { if (own(payload)) this.childInstalled(payload.peerIp); }),
      bus.subscribe('ipsec.ike.sa-installed', ({ payload }) => { if (own(payload)) this.ikeInstalled(payload.peerIp, payload.localIp); }),
      bus.subscribe('ipsec.sa.deleted', ({ payload }) => {
        if (own(payload) && payload.reason !== 'replaced' && payload.reason !== 'manual') {
          this.childDeleted(payload.peerIp, payload.spiInbound, payload.reason);
        }
      }),
      bus.subscribe('ipsec.ike.sa-deleted', ({ payload }) => {
        if (!own(payload) || payload.reason === 'replaced' || payload.reason === 'manual' || this.initiating.has(payload.peerIp)) return;
        if (payload.reason === 'peer') {
          for (const sa of this.sasWith(payload.peerIp)) this.publish(this.nextWorkerThread(), this.deletedByPeerLines(sa));
        }
        this.lost(payload.peerIp, payload.reason);
      }),
      bus.subscribe('ipsec.dpd.peer-down', ({ payload }) => {
        if (own(payload)) this.publish(this.nextWorkerThread(), [dbg1('IKE', `giving up after ${RETRANSMIT_TRIES} retransmits`)]);
      }),
      this.host.xfrm.subscribe((event) => this.kernelEvent(event)),
    ];
    return () => { for (const cancel of subscriptions) cancel(); };
  }

  private kernelEvent(event: XfrmEvent): void {
    if (event.kind !== 'state-expired') return;
    for (const sa of this.sas) {
      const child = sa.children.find(candidate => candidate.states.includes(event.state));
      if (child === undefined) continue;
      this.publish(this.nextWorkerThread(), [dbg0('IKE', `closing expired CHILD_SA ${child.name}{${child.uniqueId}} with SPIs `
        + `${hex(child.sa.spiIn, 8)}_i ${hex(child.sa.spiOut, 8)}_o and TS ${child.endpoints.local} === ${child.endpoints.remote}`)]);
      this.dropChild(sa, child);
      return;
    }
  }

  private childDeleted(peerIp: string, spiInbound: number, reason: string): void {
    for (const ike of this.sasWith(peerIp)) {
      const child = ike.children.find(candidate => candidate.sa.spiIn >>> 0 === spiInbound >>> 0);
      if (child === undefined) continue;
      if (reason === 'peer') {
        this.publish(this.nextWorkerThread(), [
          dbg1('IKE', `received DELETE for ESP CHILD_SA with SPI ${hex(child.sa.spiOut, 8)}`), this.closingLine(child),
          ...(ike.version === 1 ? [] : [
            dbg1('IKE', `sending DELETE for ESP CHILD_SA with SPI ${hex(child.sa.spiIn, 8)}`), dbg1('IKE', 'CHILD_SA closed')]),
        ]);
      }
      this.dropChild(ike, child);
      if (reason === 'peer') this.applyAction(child.name, child.resolved.conn.settings.get('closeaction'));
    }
  }

  private lost(peerIp: string, reason: string): void {
    if (this.engine?.getIPSecSAs(peerIp).length) this.engine.clearSAsForPeer(peerIp, 'replaced');
    for (const sa of this.sasWith(peerIp)) {
      const children = [...sa.children];
      this.release(sa);
      for (const { name, resolved } of children) {
        if (reason === 'dpd') this.applyAction(name, resolved.dpd?.action);
        if (reason === 'peer') this.applyAction(name, resolved.conn.settings.get('closeaction'));
      }
    }
  }

  private applyAction(name: string, declared: string | undefined): void {
    const action = declared?.toLowerCase();
    if (action === 'hold') this.trap(name);
    if (action !== 'restart') return;
    this.publish(this.nextWorkerThread(), [dbg1('IKE', `restarting CHILD_SA ${name}`)]);
    this.later(0, () => this.persist(name));
  }

  private persist(name: string): void {
    if (this.sas.some(sa => sa.children.some(child => child.name === name))) return;
    onceConcluded(this.up(name), ({ established }) => {
      const forever = this.connection(name)?.settings.get('keyingtries') === '%forever';
      if (!established && forever) this.later(RETRANSMISSION_SECONDS * 1000, () => this.persist(name));
    });
  }

  route(name: string): string[] {
    const thread = this.nextWorkerThread();
    const received = beforeStrokeListens(dbg1('CFG', `received stroke: route '${name}'`));
    if (this.engine === null || this.connection(name) === undefined) {
      return this.publish(thread, [received, beforeStrokeListens(dbg1('CFG', `no config named '${name}'`)),
        strokeReply(`no config named '${name}'`)]);
    }
    const problem = this.trap(name);
    if (problem !== null) return this.publish(thread, [received, dbg1('CFG', problem), strokeReply(`routing '${name}' failed`)]);
    return this.publish(thread, [received, strokeReply(`'${name}' routed`)]);
  }

  private trap(name: string): string | null {
    const conn = this.connection(name);
    if (conn === undefined || this.traps.has(name)) return null;
    const peer = this.peerAddressOf(conn);
    if (peer === null) return 'installing trap failed, remote address unknown';
    const localHost = this.localHostOf(conn, peer) ?? new IPAddress(ANY_PEER);
    const local = this.configuredLocal(conn) ?? SelectorList.host(localHost);
    const remote = this.configuredRemote(conn) ?? SelectorList.host(peer);
    const endpoints: ChildEndpoints = {
      local, remote, localHost, peer, mode: modeOf(conn), reqid: this.kernel.reqids.acquire(local, remote),
    };
    this.traps.set(name, { uniqueId: this.nextChildId++, policies: this.kernel.installPolicies(endpoints, true, 0) });
    return null;
  }

  unroute(name: string): string[] {
    const thread = this.nextWorkerThread();
    const received = beforeStrokeListens(dbg1('CFG', `received stroke: unroute '${name}'`));
    if (!this.untrap(name)) return this.publish(thread, [received, strokeReply(`configuration '${name}' not found`)]);
    return this.publish(thread, [received, strokeReply(`trap policy '${name}' unrouted`)]);
  }

  private untrap(name: string): boolean {
    const trap = this.traps.get(name);
    if (trap === undefined) return false;
    this.traps.delete(name);
    this.kernel.removePolicies(trap.policies);
    this.kernel.reqids.release(trap.policies.endpoints.reqid);
    return true;
  }

  stop(): void {
    const engine = this.engine;
    if (engine === null) return;
    for (const sa of [...this.sas]) {
      engine.clearSAsForPeer(sa.key, 'manual');
      this.release(sa);
    }
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const name of [...this.traps.keys()]) this.untrap(name);
    for (const cancel of [...this.pendingTimers]) cancel();
    this.pendingTimers.clear();
    this.halfOpen.clear();
    this.offeredSelectors.clear();
    engine.stop();
    this.engine = null;
    this.host.xfrm.register(null);
    this.host.xfrm.releaseSockets();
    this.host.closeUdp(UDP_PORT_IKE);
    this.host.closeUdp(UDP_PORT_IKE_NAT_T);
    this.host.removeRule(ROUTING_TABLE);
  }

  private connection(name: string): IpsecConn | undefined {
    return this.loaded.find(candidate => candidate.name === name);
  }

  private headOf(conn: IpsecConn): IpsecConn {
    return this.loaded.find(candidate => sharesPeerConfig(candidate, conn)) ?? conn;
  }

  private sasOf(name: string): IkeSa[] {
    return this.sas.filter(sa => sa.name === name);
  }

  private sasWith(peerIp: string): IkeSa[] {
    return this.sas.filter(sa => sa.key === peerIp);
  }

  peerNameOf(name: string): string | null {
    const conn = this.connection(name);
    if (conn === undefined) return null;
    const right = hostOf(conn, 'right');
    return IPAddress.isValid(right) || right.startsWith('%') ? null : right;
  }

  private peerAddressOf(conn: IpsecConn): IPAddress | null {
    const right = hostOf(conn, 'right');
    return IPAddress.tryParse(right) ?? (right.startsWith('%') ? null : this.host.resolveHostSync(right));
  }

  private localHostOf(conn: IpsecConn, peer: IPAddress): IPAddress | null {
    return IPAddress.tryParse(hostOf(conn, 'left')) ?? this.host.egressFor(peer)?.sourceIp ?? null;
  }

  reload(): void {
    const text = this.host.vfs.readFile(IPSEC_CONF_PATH);
    for (const conn of this.loaded) this.engine?.removeCryptoMap(`${ENGINE_NAME}-${conn.name}`);
    this.loaded = text == null ? [] : parseIpsecConf(text).conns
      .filter(conn => (conn.settings.get('auto') ?? 'ignore').toLowerCase() !== 'ignore');
    this.rereadSecrets();
    if (this.engine === null) return;
    for (const conn of this.loaded) this.poolOf(conn);
    this.focus(this.engine, this.resolvedConnections(), null);
  }

  rereadSecrets(): void {
    this.secrets = parseIpsecSecrets(this.host.vfs.readFile(IPSEC_SECRETS_PATH) ?? '');
    this.privateKeys = loadPrivateKeys(this.host.vfs, this.secrets);
  }

  rereadCaCerts(): void {
    this.caCerts = loadCaCertificates(this.host.vfs);
  }

  connections(): IpsecConn[] {
    return [...this.loaded];
  }

  private resolvedConnections(): ResolvedConn[] {
    return this.loaded.flatMap(conn => {
      const resolved = this.resolve(conn);
      return resolved === null ? [] : [resolved];
    });
  }

  up(name: string, resolvedPeer?: IPAddress | null): Initiation {
    const thread = this.nextWorkerThread();
    this.publish(thread, [beforeStrokeListens(dbg1('CFG', `received stroke: initiate '${name}'`))]);
    return onceConcluded(this.initiate(name, resolvedPeer), ({ lines, established }) => ({ lines: this.publish(thread, lines), established }));
  }

  private acquire(policy: XfrmPolicy, packet: IPv4Packet): void {
    const reqid = policy.templates[0]?.reqid;
    this.publish(this.nextWorkerThread(), [dbg1('KNL',
      `creating acquire job for policy ${this.flowText(packet, 'source')} === ${this.flowText(packet, 'destination')} with reqid {${reqid}}`)]);
    const trapped = [...this.traps.entries()].find(([, trap]) => trap.policies.endpoints.reqid === reqid)?.[0];
    const name = trapped ?? this.sas.flatMap(sa => sa.children).find(child => child.endpoints.reqid === reqid)?.name;
    if (name === undefined) {
      this.publish(this.nextWorkerThread(), [dbg1('CFG', `trap not found, unable to acquire reqid ${reqid}`)]);
      return;
    }
    onceConcluded(this.initiate(name), ({ lines }) => this.publish(this.nextWorkerThread(), lines));
  }

  private flowText(packet: IPv4Packet, side: 'source' | 'destination'): string {
    const host = `${side === 'source' ? packet.sourceIP : packet.destinationIP}/32`;
    if (packet.protocol === IP_PROTO_ICMP) {
      const type = icmpTypeNumber((packet.payload as ICMPPacket).icmpType);
      return `${host}[icmp${side === 'source' ? `/${type}` : ''}]`;
    }
    if (packet.protocol !== IP_PROTO_TCP && packet.protocol !== IP_PROTO_UDP) return `${host}[${packet.protocol}]`;
    const transport = packet.payload as UDPPacket;
    const port = side === 'source' ? transport.sourcePort : transport.destinationPort;
    const protocol = packet.protocol === IP_PROTO_TCP ? 'tcp' : 'udp';
    return `${host}[${protocol}/${this.host.serviceName(port, protocol) ?? port}]`;
  }

  private initiate(name: string, resolvedPeer?: IPAddress | null): Concluding<Conclusion> {
    const engine = this.engine;
    const conn = this.connection(name);
    if (engine === null || conn === undefined) {
      return {
        lines: [beforeStrokeListens(dbg1('CFG', `no config named '${name}'`)), strokeReply(`no config named '${name}'`)],
        established: false,
      };
    }
    const resolved = this.resolve(conn);
    const lines: CharonLine[] = [];
    const fail = () => ({ lines: [...lines, strokeReply(`establishing connection '${name}' failed`)], established: false });
    if (resolved === null) return fail();

    const shared = this.sas.find(sa => sharesPeerConfig(sa.resolved.conn, conn) && engine.hasIkeSA(sa.key));
    if (shared !== undefined) return this.initiateChild(engine, shared, resolved);

    for (const existing of this.sasOf(name)) { engine.clearSAsForPeer(existing.key, 'manual'); this.release(existing); }

    const right = hostOf(conn, 'right');
    const peer = IPAddress.tryParse(right)
      ?? (right.startsWith('%') ? null : resolvedPeer ?? this.host.resolveHostSync(right));
    if (peer === null) {
      lines.push(dbg1('IKE', `unable to resolve ${right}, initiate aborted`));
      return fail();
    }
    const egress = this.host.egressFor(peer);
    const uniqueId = this.nextIkeId++;
    const ikeName = this.headOf(conn).name;
    const opening = dbg0('IKE', resolved.version === 1
      ? `initiating ${isAggressive(conn) ? 'Aggressive' : 'Main'} Mode IKE_SA ${ikeName}[${uniqueId}] to ${peer}`
      : `initiating IKE_SA ${ikeName}[${uniqueId}] to ${peer}`);
    const retransmitLine = (sent: number, messageId = 0) => dbg1('IKE', resolved.version === 1
      ? `sending retransmit ${sent} of request message ID 0, seq 1`
      : `retransmit ${sent} of request with message ID ${messageId}`);

    const localRounds = authRoundsOf(conn, 'left');
    const remoteRounds = authRoundsOf(conn, 'right');
    const signing = localRounds[0].authClass === 'public key';
    const credential = signing ? this.localCredential(conn) : null;
    const localId = this.localIdentity(conn, egress?.sourceIp ?? null);
    const remoteId = remoteRounds[0].identity ?? peer.toString();
    const psk = this.pskFor(localId, remoteId, egress?.sourceIp ?? null, peer);
    const xauthRound = localRounds.find(round => round.authClass === 'XAuth');
    const xauthIdentity = xauthRound ? (xauthRound.xauthIdentity ?? localId) : null;
    const xauthSecret = xauthIdentity === null ? null : xauthSecretFor(this.secrets, xauthIdentity, remoteId);
    const wantsVirtualIp = (conn.settings.get('leftsourceip') ?? '') === '%config';
    const eapRound = resolved.version === 2 && localRounds[0].authClass === 'EAP'
      && EAP_CLIENT_METHODS.has(localRounds[0].method.toLowerCase()) && remoteRounds[0].authClass === 'public key';

    if (localRounds[0].authClass !== 'pre-shared key' && !eapRound && credential === null) {
      lines.push(opening);
      if (signing) lines.push(dbg1('IKE', `no private key found for '${conn.settings.has('leftcert') ? localId : localRounds[0].identity ?? '%any'}'`));
      if (resolved.version === 1) lines.push(dbg1('CFG', 'configuration uses unsupported authentication'));
      return fail();
    }

    const authLines: CharonLine[] = [];
    let serverId = remoteId;
    const learnServer = (id: string) => { serverId = id; };
    const eapClient = eapRound ? this.eapClient(conn, remoteRounds[0].identity, localId, authLines, learnServer) : undefined;
    this.focus(engine, [resolved], { peer, identity: null, localHost: egress?.sourceIp ?? null, authLines, learnServer });
    const entry = this.entryOf(engine, resolved);
    entry.eapClient = eapClient;
    engine.clearSAsForPeer(peer.toString(), 'replaced');
    engine.forgetConfigRequestFor(peer.toString());
    if (xauthIdentity !== null || wantsVirtualIp) {
      engine.requestConfigFor(peer.toString(), {
        wantAddress: wantsVirtualIp,
        ...(xauthIdentity === null ? {} : { identity: xauthIdentity, credential: xauthSecret ?? '' }),
      });
    }

    this.initiating.set(peer.toString(), { lines, opening });
    try {
      for (let attempt = 1; ; attempt++) {
        lines.push(opening);
        let answered = false;
        for (let sent = 0; sent <= RETRANSMIT_TRIES; sent++) {
          if (sent > 0) lines.push(retransmitLine(sent));
          if (egress === null) {
            lines.push(dbg1('NET', 'error writing to socket: Network is unreachable'));
            continue;
          }
          engine.initiateTunnel(peer.toString(), entry, egress.interfaceName);
          if (engine.hasIkeSA(peer.toString()) || engine.ikeFailureReason(peer.toString()) !== 'IKE negotiation failed') {
            answered = true;
            break;
          }
        }
        if (answered) break;
        lines.push(dbg1('IKE', `giving up after ${RETRANSMIT_TRIES} retransmits`));
        const tries = resolved.keyingTries === 0 ? DEFAULT_KEYINGTRIES : resolved.keyingTries;
        if (attempt >= tries) {
          lines.push(dbg1('IKE', 'establishing IKE_SA failed, peer not responding'));
          return fail();
        }
        lines.push(dbg1('IKE', `peer not responding, trying again (${attempt + 1}/${resolved.keyingTries})`));
      }
    } finally {
      this.initiating.delete(peer.toString());
    }

    if (egress === null) return fail();
    const showsAuth = resolved.version === 2 && !eapRound;
    const conclude = (): Conclusion => {
      const ownAuth = (): CharonLine[] => (!showsAuth ? [] : [
        dbg1('IKE', `authentication of '${localId}' (myself) with ${credential === null ? PSK_METHOD
          : `${signatureNamesOf(credential.certificate).authMethod} successful`}`),
        ...(credential === null && psk === null ? [] : [dbg0('IKE', `establishing CHILD_SA ${name}{${this.nextChildId}}${this.traps.has(name)
          ? ` reqid ${this.traps.get(name)?.policies.endpoints.reqid}` : ''}`)]),
      ]);
      if (showsAuth) {
        const beforeSilence = lines.length;
        let sent = 0;
        while (sent < RETRANSMIT_TRIES && engine.repeatUnansweredRequest(peer.toString())) lines.push(retransmitLine(++sent, 1));
        if (sent > 0 && !engine.hasIkeSA(peer.toString())) {
          lines.splice(beforeSilence, 0, dbg1('CFG', `selected proposal: ${formatStrongswanProposal(resolved.ike[0])}`), ...ownAuth());
          lines.push(dbg1('IKE', `giving up after ${RETRANSMIT_TRIES} retransmits`), dbg1('IKE', 'establishing IKE_SA failed, peer not responding'));
          return fail();
        }
      }
      if (!engine.hasIkeSA(peer.toString()) && authLines.length > 0) {
        lines.push(dbg1('CFG', `selected proposal: ${formatStrongswanProposal(resolved.ike[0])}`), ...ownAuth(), ...authLines,
          ...addressRefusal(engine.ikeFailureReason(peer.toString()) ?? ''));
        return fail();
      }
      if (!engine.hasIkeSA(peer.toString())) {
        const reason = engine.ikeFailureReason(peer.toString()) ?? '';
        if (AUTHENTICATION_REASONS.test(reason)) {
          lines.push(...(resolved.version === 2 ? [dbg1('CFG', `selected proposal: ${formatStrongswanProposal(resolved.ike[0])}`)] : []),
            ...ownAuth());
        }
        lines.push(...this.refusal(conn, resolved.version, reason, credential === null ? psk : CERTIFICATE_AUTHENTICATED, localId, egress,
          remoteId, peer, xauthIdentity, xauthSecret));
        return fail();
      }

      const ikeProposal = this.selectedIke(engine, resolved, peer.toString());
      lines.push(dbg1('CFG', `selected proposal: ${formatStrongswanProposal(ikeProposal)}`), ...ownAuth());
      if (credential !== null) lines.push(...authLines);
      else if (showsAuth) lines.push(dbg1('IKE', `authentication of '${serverId}' with ${PSK_METHOD} successful`));
      if (xauthIdentity !== null) lines.push(dbg1('IKE', `XAuth authentication of '${xauthIdentity}' (myself) successful`));
      if (eapRound) {
        lines.push(...authLines, dbg1('IKE', 'EAP method EAP_MSCHAPV2 succeeded, MSK established'),
          dbg1('IKE', `authentication of '${localId}' (myself) with EAP`),
          dbg1('IKE', `authentication of '${serverId}' with EAP successful`));
      }

      const reply = engine.configReplyFor(peer.toString());
      const dnsServers: IPAddress[] = [];
      const configured: CharonLine[] = [];
      let virtualIp: IPAddress | null = null;
      if (wantsVirtualIp && reply !== undefined) {
        for (const server of reply.dnsServers ?? []) {
          if (!IPAddress.isValid(server)) continue;
          const address = new IPAddress(server);
          configured.push(dbg1('IKE', this.installDns(address)));
          dnsServers.push(address);
        }
        if (IPAddress.isValid(reply.address)) {
          virtualIp = new IPAddress(reply.address);
          configured.push(dbg1('IKE', `installing new virtual IP ${virtualIp}`));
          this.host.addVirtualIp(egress.interfaceName, virtualIp);
        }
      }
      const ikeSa = this.establish(engine, resolved, lines, {
        key: peer.toString(), uniqueId, initiator: true, peer, localHost: egress.sourceIp, localId, remoteId: serverId, egress, proposal: ikeProposal,
        localRounds, virtualIp, remoteXauthId: null, lease: null, dnsServers,
      });
      lines.push(...configured);
      if (!this.adoptChild(engine, ikeSa, lines)) {
        ikeSa.childInAuthentication = false;
        lines.push(...this.childRefusal(engine, ikeSa.version, peer.toString()));
        return fail();
      }
      lines.push(strokeReply(`connection '${name}' established successfully`));
      return { lines, established: true };
    };
    if (showsAuth || !engine.isAwaitingPeer(peer.toString())) return conclude();
    this.initiating.set(peer.toString(), { lines, opening });
    return engine.awaitIke(peer.toString()).then(() => {
      this.initiating.delete(peer.toString());
      return conclude();
    });
  }

  private initiateChild(engine: IPSecEngine, ike: IkeSa, resolved: ResolvedConn): Conclusion {
    const { name } = resolved.conn;
    const peer = ike.key;
    const reqid = this.traps.get(name)?.policies.endpoints.reqid;
    const lines = ike.version === 1 ? []
      : [dbg0('IKE', `establishing CHILD_SA ${name}{${this.nextChildId}}${reqid === undefined ? '' : ` reqid ${reqid}`}`)];
    const failed = strokeReply(`establishing connection '${name}' failed`);
    this.focus(engine, [resolved], { peer: ike.peer, identity: ike.remoteId, localHost: ike.localHost, authLines: [], learnServer: () => {} });
    const former = ike.children.filter(child => child.name === name);
    this.exchangeWith(ike, () => engine.openChildSA(peer, this.entryOf(engine, resolved), ike.egress.interfaceName));
    if (!engine.hasIkeSA(peer)) {
      lines.push(dbg1('IKE', `giving up after ${RETRANSMIT_TRIES} retransmits`), failed);
      this.lost(peer, 'dpd');
      return { lines, established: false };
    }
    if (!this.adoptChild(engine, ike, lines)) {
      lines.push(...this.childRefusal(engine, ike.version, peer));
      return { lines: [...lines, failed], established: false };
    }
    const live = engine.getIPSecSAs(peer);
    for (const child of former) if (!live.includes(child.sa)) this.dropChild(ike, child);
    return { lines: [...lines, strokeReply(`connection '${name}' established successfully`)], established: true };
  }

  private establish(
    engine: IPSecEngine, resolved: ResolvedConn, lines: CharonLine[],
    facts: Pick<IkeSa, 'key' | 'uniqueId' | 'initiator' | 'peer' | 'localHost' | 'localId' | 'remoteId' | 'egress' | 'proposal'
      | 'localRounds' | 'virtualIp' | 'remoteXauthId' | 'lease' | 'dnsServers'>,
  ): IkeSa {
    const { conn } = resolved;
    const nowMs = simulationNowMs();
    lines.push(dbg0('IKE', `IKE_SA ${this.headOf(conn).name}[${facts.uniqueId}] established between `
      + `${facts.localHost}[${facts.localId}]...${facts.peer}[${facts.remoteId}]`));
    const { spis, version } = this.negotiatedIke(engine, facts.key);
    const sa: IkeSa = {
      ...facts, name: this.headOf(conn).name, resolved, version,
      establishedAt: nowMs, renewal: null, spis, children: [], cancelRenewal: () => {},
      childInAuthentication: version === 2,
    };
    this.sas.push(sa);
    this.scheduleRenewal(sa, lines);
    return sa;
  }

  private scheduleRenewal(sa: IkeSa, lines: CharonLine[]): void {
    const { resolved } = sa;
    if (!resolved.rekeys) return;
    const kind = resolved.reauthenticates || sa.version === 1 ? 'reauthentication' : 'rekeying';
    const renewIn = resolved.ikeLifetime - resolved.margin - randomBelow(resolved.margin);
    lines.push(dbg1('IKE', `scheduling ${kind} in ${renewIn}s`), dbg1('IKE', `maximum IKE_SA lifetime ${renewIn + resolved.margin}s`));
    sa.renewal = { kind, at: simulationNowMs() + renewIn * 1000 };
    if (sa.initiator) sa.cancelRenewal = this.later(renewIn * 1000, () => this.renew(sa));
  }

  private negotiatedIke(engine: IPSecEngine, key: string): { readonly version: 1 | 2; readonly spis: IkeSpis } {
    const header = engine.ikeHeaderOf(key);
    return { version: header?.version ?? 2, spis: { initiator: spiText(header?.initiatorSpi), responder: spiText(header?.responderSpi) } };
  }

  private renew(sa: IkeSa): void {
    const engine = this.engine;
    if (engine === null || !this.sas.includes(sa)) return;
    const thread = this.nextWorkerThread();
    if (sa.renewal?.kind === 'reauthentication') {
      this.publish(thread, [
        dbg0('IKE', `reauthenticating IKE_SA ${sa.name}[${sa.uniqueId}]`),
        dbg0('IKE', `deleting IKE_SA ${sa.name}[${sa.uniqueId}] between ${this.saEndpoints(sa)}`),
        dbg1('IKE', `sending DELETE for IKE_SA ${sa.name}[${sa.uniqueId}]`),
        dbg0('IKE', 'IKE_SA deleted'), dbg1('IKE', `restarting CHILD_SA ${sa.name}`),
      ]);
    }
    if (sa.renewal?.kind !== 'rekeying') {
      const names = new Set([sa.resolved.conn.name, ...sa.children.map(child => child.name)]);
      engine.clearSAsForPeer(sa.key, 'manual');
      this.release(sa);
      for (const name of names) onceConcluded(this.initiate(name), ({ lines }) => this.publish(thread, lines));
      return;
    }
    if (this.exchangeWith(sa, () => engine.renewIkeSA(sa.key))) this.ikeRekeyed(sa, true);
    else this.unanswered(engine, sa, thread);
  }

  private exchangeWith(sa: IkeSa, exchange: () => boolean): boolean {
    const peer = sa.key;
    this.initiating.set(peer, { lines: [], opening: dbg0('IKE', '') });
    try {
      return exchange();
    } finally {
      this.initiating.delete(peer);
    }
  }

  private unanswered(engine: IPSecEngine, sa: IkeSa, thread: number): void {
    this.publish(thread, [dbg1('IKE', `giving up after ${RETRANSMIT_TRIES} retransmits`)]);
    engine.clearSAsForPeer(sa.key, 'dpd');
    this.lost(sa.key, 'dpd');
  }

  private ikeRekeyed(sa: IkeSa, byUs: boolean): void {
    const engine = this.engine;
    if (engine === null) return;
    const former = `IKE_SA ${sa.name}[${sa.uniqueId}]`;
    const lines: CharonLine[] = [];
    sa.uniqueId = this.nextIkeId++;
    lines.push(dbg0('IKE', byUs ? `initiating IKE_SA ${sa.name}[${sa.uniqueId}] to ${sa.peer}` : `${sa.peer} is initiating an IKE_SA`),
      dbg1('CFG', `selected proposal: ${formatStrongswanProposal(sa.proposal)}`),
      dbg0('IKE', `IKE_SA ${sa.name}[${sa.uniqueId}] rekeyed between ${this.saEndpoints(sa)}`));
    sa.cancelRenewal();
    sa.establishedAt = simulationNowMs();
    sa.spis = this.negotiatedIke(engine, sa.key).spis;
    this.scheduleRenewal(sa, lines);
    const deleting = dbg0('IKE', `deleting ${former} between ${this.saEndpoints(sa)}`);
    lines.push(...(byUs ? [deleting, dbg1('IKE', `sending DELETE for ${former}`)] : [dbg1('IKE', `received DELETE for ${former}`), deleting]),
      dbg0('IKE', 'IKE_SA deleted'));
    this.publish(this.nextWorkerThread(), lines);
  }

  private adoptChild(engine: IPSecEngine, ike: IkeSa, lines: CharonLine[]): boolean {
    const sa = engine.getIPSecSAs(ike.key).find(candidate => !ike.children.some(child => child.sa === candidate));
    if (sa === undefined) return false;
    const child = this.installChild(engine, ike, sa);
    lines.push(dbg1('CFG', `selected proposal: ${formatStrongswanProposal(child.proposal)}`));
    lines.push(dbg0('IKE', `CHILD_SA ${this.childText(child)}`));
    return true;
  }

  private childText(child: ChildSa): string {
    return `${child.name}{${child.uniqueId}} established with SPIs ${hex(child.sa.spiIn, 8)}_i ${hex(child.sa.spiOut, 8)}_o`
      + ` and TS ${child.endpoints.local} === ${child.endpoints.remote}`;
  }

  private childConfigOf(ike: IkeSa, sa: IPSec_SA): ResolvedConn {
    const local = SelectorList.localOf(sa.trafficSelectors);
    const remote = SelectorList.remoteOf(sa.trafficSelectors);
    const fits = (resolved: ResolvedConn): boolean => (this.configuredLocal(resolved.conn)?.meets(local) ?? true)
      && (this.configuredRemote(resolved.conn)?.meets(remote) ?? true);
    if (fits(ike.resolved)) return ike.resolved;
    return this.resolvedConnections().find(resolved => sharesPeerConfig(resolved.conn, ike.resolved.conn) && fits(resolved)) ?? ike.resolved;
  }

  private installChild(engine: IPSecEngine, ike: IkeSa, sa: IPSec_SA): ChildSa {
    const resolved = this.childConfigOf(ike, sa);
    const proposal = this.selectedEsp(resolved, sa, ike.childInAuthentication);
    ike.childInAuthentication = false;
    const entry: CryptoMapEntry = { ...this.entryOf(engine, resolved), peers: [ike.key] };
    const { conn } = resolved;
    const configuredLocal = this.configuredLocal(conn) ?? SelectorList.host(ike.virtualIp ?? ike.localHost);
    const configuredRemote = ike.lease === null
      ? this.configuredRemote(conn) ?? SelectorList.host(ike.peer) : SelectorList.host(ike.lease.address);
    const local = configuredLocal.narrowedTo(SelectorList.localOf(sa.trafficSelectors));
    const remote = configuredRemote.narrowedTo(SelectorList.remoteOf(sa.trafficSelectors));
    const endpoints: ChildEndpoints = {
      local, remote, localHost: ike.localHost, peer: ike.peer, mode: sa.mode === 'Transport' ? 'transport' : 'tunnel',
      reqid: this.kernel.reqids.acquire(local, remote),
    };
    const life = Math.min(resolved.lifetime, sa.lifetime);
    const soft = life - resolved.margin - randomBelow(resolved.margin);
    const rekeyIn = soft > 0 ? soft : Math.max(1, Math.floor(life / 2));
    const { rekeys } = resolved;
    const nowMs = simulationNowMs();
    const states = this.kernel.installStates(engine, sa, endpoints, entry, ike.egress.interfaceName,
      { rekeySeconds: rekeys ? rekeyIn : 0, lifeSeconds: life });
    const child: ChildSa = {
      name: conn.name, resolved, entry, uniqueId: this.nextChildId++, endpoints, sa, proposal, installedAt: nowMs,
      rekeyAt: rekeys ? nowMs + rekeyIn * 1000 : null, policies: this.kernel.installPolicies(endpoints, false, sa.spiOut), states,
      cancelRekey: rekeys && ike.initiator ? this.later(rekeyIn * 1000, () => this.rekeyChild(ike, child)) : () => {},
    };
    ike.children.push(child);
    return child;
  }

  private rekeyChild(ike: IkeSa, old: ChildSa): void {
    const engine = this.engine;
    if (engine === null || !ike.children.includes(old) || !this.sas.includes(ike)) return;
    const thread = this.nextWorkerThread();
    const peer = ike.key;
    this.publish(thread, [
      dbg1('KNL', `creating rekey job for CHILD_SA ESP/0x${hex(old.sa.spiIn, 8)}/${ike.localHost}`),
      dbg0('IKE', `establishing CHILD_SA ${old.name}{${this.nextChildId}} reqid ${old.endpoints.reqid}`),
    ]);
    if (this.exchangeWith(ike, () => engine.renewChildSA(peer, old.sa.spiIn, old.entry))) {
      this.adoptNewChildren(engine, ike, thread, true);
      return;
    }
    if (!engine.hasIkeSA(peer)) {
      this.unanswered(engine, ike, thread);
      return;
    }
    const retry = REKEY_RETRY_SECONDS - randomBelow(REKEY_RETRY_JITTER);
    this.publish(thread, [...this.childRefusal(engine, ike.version, peer),
      dbg1('IKE', `CHILD_SA rekeying failed, trying again in ${retry} seconds`)]);
    this.later(retry * 1000, () => this.rekeyChild(ike, old));
  }

  private childRefusal(engine: IPSecEngine, version: 1 | 2, peer: string): CharonLine[] {
    const mismatched = engine.ikeFailureReason(peer) === 'TS_UNACCEPTABLE';
    if (version === 1) return [dbg1('IKE', `received ${mismatched ? 'INVALID_ID_INFORMATION' : 'NO_PROPOSAL_CHOSEN'} error notify`)];
    return [dbg1('IKE', `received ${mismatched ? 'TS_UNACCEPTABLE' : 'NO_PROPOSAL_CHOSEN'} notify, no CHILD_SA built`),
      dbg1('IKE', 'failed to establish CHILD_SA, keeping IKE_SA')];
  }

  private adoptNewChildren(engine: IPSecEngine, ike: IkeSa, thread: number, byUs: boolean): void {
    const live = engine.getIPSecSAs(ike.key);
    const superseded = ike.children.filter(child => !live.includes(child.sa));
    const lines: CharonLine[] = [];
    for (const sa of live) {
      if (ike.children.some(child => child.sa === sa)) continue;
      const child = this.installChild(engine, ike, sa);
      const old = superseded.find(candidate => candidate.endpoints.reqid === child.endpoints.reqid);
      lines.push(...this.adoptionLines(ike, child, old, byUs));
      if (old !== undefined) this.dropChild(ike, old);
    }
    if (lines.length > 0) this.publish(thread, lines);
  }

  private adoptionLines(ike: IkeSa, child: ChildSa, old: ChildSa | undefined, byUs: boolean): CharonLine[] {
    const selected = dbg1('CFG', `selected proposal: ${formatStrongswanProposal(child.proposal)}`);
    const established = dbg0('IKE', `CHILD_SA ${this.childText(child)}`);
    if (old === undefined) return [selected, established];
    const received = dbg1('IKE', `received DELETE for ESP CHILD_SA with SPI ${hex(old.sa.spiOut, 8)}`);
    const sending = dbg1('IKE', `sending DELETE for ESP CHILD_SA with SPI ${hex(old.sa.spiIn, 8)}`);
    const closing = this.closingLine(old);
    if (ike.version === 1) {
      return byUs ? [selected, established, closing, sending]
        : [dbg1('IKE', `detected rekeying of CHILD_SA ${old.name}{${old.uniqueId}}`), selected, established, received, closing];
    }
    const inbound = dbg0('IKE', `inbound CHILD_SA ${this.childText(child)}`);
    const outbound = dbg0('IKE', `outbound CHILD_SA ${this.childText(child)}`);
    const closed = dbg1('IKE', 'CHILD_SA closed');
    return byUs ? [selected, inbound, outbound, closing, sending, received, closed]
      : [selected, inbound, received, closing, sending, closed, outbound];
  }

  private closingLine(child: ChildSa): CharonLine {
    return dbg0('IKE', `closing CHILD_SA ${child.name}{${child.uniqueId}} with SPIs ${hex(child.sa.spiIn, 8)}_i`
      + ` (${child.sa.bytesDecaps} bytes) ${hex(child.sa.spiOut, 8)}_o (${child.sa.bytesEncaps} bytes)`
      + ` and TS ${child.endpoints.local} === ${child.endpoints.remote}`);
  }

  private dropChild(ike: IkeSa, child: ChildSa): void {
    const index = ike.children.indexOf(child);
    if (index === -1) return;
    ike.children.splice(index, 1);
    child.cancelRekey();
    this.kernel.removeStates(child.states);
    this.kernel.removePolicies(child.policies);
    this.kernel.reqids.release(child.endpoints.reqid);
  }

  private childInstalled(peerIp: string): void {
    const engine = this.engine;
    if (engine === null || this.initiating.has(peerIp)) return;
    for (const ike of this.sasWith(peerIp)) this.adoptNewChildren(engine, ike, this.nextWorkerThread(), false);
  }

  private ikeInstalled(peerIp: string, localIp: string): void {
    const engine = this.engine;
    const address = peerAddress(peerIp);
    const opened = this.halfOpen.get(address);
    if (engine === null || opened === undefined || this.initiating.has(peerIp)) return;
    this.halfOpen.delete(address);
    const peer = new IPAddress(address);
    const localHost = IPAddress.tryParse(localIp) ?? opened.localHost;
    const negotiated = engine.negotiatedEntryFor(peerIp);
    const owner = negotiated === undefined ? undefined : this.entryOwners.get(negotiated);
    const conn = owner === undefined ? undefined : this.connection(owner);
    const resolved = conn === undefined ? null : this.resolve(conn);
    const egress = this.host.egressFor(peer);
    if (conn === undefined || resolved === null || egress === null) return;
    const localRounds = authRoundsOf(conn, 'left');
    const signing = localRounds[0].authClass === 'public key';
    const localId = this.localIdentity(conn, localHost);
    const remoteId = opened.remoteId ?? authRoundsOf(conn, 'right')[0].identity ?? opened.identity;
    const credential = signing ? this.localCredential(conn) : null;
    const lines: CharonLine[] = [dbg1('CFG', `selected proposal: ${formatStrongswanProposal(this.selectedIke(engine, resolved, peerIp))}`)];
    lines.push(...this.selectionLines(resolved, opened.version, localHost, peer, remoteId));
    if (opened.version === 2) {
      lines.push(...(signing ? opened.authLines : [dbg1('IKE', `authentication of '${remoteId}' with ${PSK_METHOD} successful`)]));
      for (const duplicate of this.sasWith(peerIp)) {
        lines.push(dbg1('IKE', `destroying duplicate IKE_SA for peer '${duplicate.remoteId}', received INITIAL_CONTACT`));
        this.release(duplicate);
      }
      lines.push(dbg1('IKE', `authentication of '${localId}' (myself) with ${credential === null ? PSK_METHOD
        : `${signatureNamesOf(credential.certificate).authMethod} successful`}`));
    } else {
      for (const duplicate of this.sasWith(peerIp)) {
        lines.push(dbg1('IKE', `deleting duplicate IKE_SA for peer '${duplicate.remoteId}' due to uniqueness policy`));
        this.release(duplicate);
      }
      lines.push(...opened.authLines);
    }
    this.establish(engine, resolved, lines, {
      key: peerIp, uniqueId: opened.uniqueId, initiator: false, peer, localHost, localId, remoteId, egress,
      proposal: this.selectedIke(engine, resolved, peerIp), localRounds, virtualIp: null,
      remoteXauthId: opened.xauthId, lease: opened.lease, dnsServers: [],
    });
    lines.push(...opened.configLines);
    this.publish(opened.thread, lines);
  }

  private receive(delivery: CharonDelivery): void {
    const engine = this.engine;
    if (engine === null) return;
    const message = delivery.udp.payload;
    const peerIp = delivery.sourceIP.toString();
    const forward = () => engine.handleIkeDatagram(peerIp, delivery.destinationIP.toString(), message, delivery.udp.sourcePort);
    if (!isIkeExchange(message)) return forward();
    this.keyGroupRefused(peerIp, message);
    if (message.offer?.trafficSelectors !== undefined) this.offeredSelectors.set(spiText(message.header.initiatorSpi), message.offer.trafficSelectors);
    const opens = message.number === 1 && OPENING_KINDS.has(message.kind);
    const identifies = message.offer?.identity !== undefined && this.halfOpen.has(peerIp);
    if ((opens || identifies) && !this.prepareResponder(engine, delivery, message)) return;
    if (message.number === 1 && message.offer !== undefined && CHILD_KINDS.has(message.kind) && message.rekeyIke !== true) this.offerChildren(engine, message);
    forward();
    const rekeyed = message.rekeyIke === true && message.offer !== undefined ? this.saOf(message) : undefined;
    if (rekeyed !== undefined && this.negotiatedIke(engine, rekeyed.key).spis.initiator !== rekeyed.spis.initiator) this.ikeRekeyed(rekeyed, false);
  }

  private offerChildren(engine: IPSecEngine, message: IkeExchangeMessage): void {
    const ike = this.saOf(message);
    if (ike === undefined) return;
    this.focus(engine, this.resolvedConnections().filter(resolved => sharesPeerConfig(resolved.conn, ike.resolved.conn)), {
      peer: ike.peer, identity: ike.remoteId, localHost: ike.localHost, authLines: [], learnServer: () => {},
    });
  }

  private keyGroupRefused(peerIp: string, message: IkeExchangeMessage): void {
    const attempt = this.initiating.get(peerIp);
    if (attempt?.group === undefined || message.kind !== 'sa-init' || message.invalidKeGroup === undefined) return;
    attempt.lines.push(
      dbg1('IKE', `peer didn't accept DH group ${groupName(attempt.group)}, it requested ${groupName(message.invalidKeGroup)}`),
      attempt.opening);
  }

  private refuse(delivery: CharonDelivery, message: IkeExchangeMessage, reject: string): false {
    const { header, kind, number, natTraversalPort } = message;
    const refusal: IkeExchangeMessage = {
      type: 'ike', step: 'exchange', header: { ...header, fromInitiator: !header.fromInitiator }, kind, number: number + 1, reject, natTraversalPort,
    };
    this.host.sendUdp(delivery.sourceIP, ikePortFor(refusal), refusal, delivery.udp.sourcePort);
    return false;
  }

  private prepareResponder(engine: IPSecEngine, delivery: CharonDelivery, message: IkeExchangeMessage): boolean {
    const peer = delivery.sourceIP;
    const peerIp = peer.toString();
    const { version } = message.header;
    const candidates = this.resolvedConnections().filter(resolved => this.serves(resolved, delivery, version));
    if (candidates.length === 0) {
      this.publish(this.nextWorkerThread(), [dbg1('IKE',
        `no IKE config found for ${delivery.destinationIP}...${peer}, sending NO_PROPOSAL_CHOSEN`)]);
      return this.refuse(delivery, message, version === 2 ? 'No matching IKEv2 proposal' : 'No matching policy');
    }
    const opening = message.number === 1 ? this.openExchange(delivery, message) : this.halfOpen.get(peerIp);
    const aggressivePsk = message.kind === 'aggressive'
      && candidates.every(({ conn }) => authRoundsOf(conn, 'right')[0].authClass === 'pre-shared key');
    if (aggressivePsk && !this.aggressivePskAllowed()) {
      this.halfOpen.delete(peerIp);
      this.publish(this.nextWorkerThread(), [dbg1('IKE', 'Aggressive Mode PSK disabled for security reasons')]);
      return this.refuse(delivery, message, 'AUTHENTICATION_FAILED');
    }
    const known = message.offer?.identity;
    if (opening !== undefined && known !== undefined) opening.identity = known;
    if (known === undefined) {
      this.focus(engine, candidates, {
        peer, identity: null, localHost: delivery.destinationIP, authLines: opening?.authLines ?? [], learnServer: () => {},
      });
      return true;
    }
    const identity = known;
    const matching = candidates.filter(({ conn }) => {
      const round = authRoundsOf(conn, 'right')[0];
      return round.authClass === 'public key' || identityMatches(identity, round.identity);
    });
    const chosen = matching[0];
    if (opening !== undefined && chosen !== undefined) {
      opening.selection = this.selectionLines(chosen, version, delivery.destinationIP, peer, identity);
    }
    this.focus(engine, matching.length > 0 ? matching : candidates, {
      peer, identity, localHost: delivery.destinationIP, authLines: opening?.authLines ?? [],
      learnServer: (id) => { if (opening !== undefined) opening.remoteId = id; },
    });
    return true;
  }

  private selectionLines(resolved: ResolvedConn, version: 1 | 2, localHost: IPAddress, peer: IPAddress, remoteId: string): CharonLine[] {
    const { conn } = resolved;
    const signing = authRoundsOf(conn, 'left')[0].authClass === 'public key';
    return [
      dbg1('CFG', version === 1
        ? `looking for ${signing ? 'RSA signature' : PSK_METHOD} peer configs matching ${localHost}...${peer}[${remoteId}]`
        : `looking for peer configs matching ${localHost}[${this.localIdentity(conn, localHost)}]...${peer}[${remoteId}]`),
      dbg1('CFG', `selected peer config '${conn.name}'`),
    ];
  }

  private openExchange(delivery: CharonDelivery, message: IkeExchangeMessage): HalfOpenExchange {
    const thread = this.nextWorkerThread();
    const { version } = message.header;
    const exchange: HalfOpenExchange = {
      thread, uniqueId: this.nextIkeId++, version, group: message.offer?.keyExchange?.group ?? 0,
      localHost: delivery.destinationIP, selection: [],
      identity: message.offer?.identity ?? delivery.sourceIP.toString(), authLines: [], configLines: [], remoteId: null, xauthId: null, lease: null,
    };
    this.halfOpen.set(delivery.sourceIP.toString(), exchange);
    this.publish(thread, [dbg0('IKE', version === 1
      ? `${delivery.sourceIP} is initiating a ${message.kind === 'aggressive' ? 'Aggressive' : 'Main'} Mode IKE_SA`
      : `${delivery.sourceIP} is initiating an IKE_SA`)]);
    return exchange;
  }

  private daemonOption(name: string): string | undefined {
    for (const path of [CHARON_CONF_PATH, STRONGSWAN_CONF_PATH]) {
      const set = new RegExp(`^\\s*${name}\\s*=\\s*(\\S+)`, 'm').exec(this.host.vfs.readFile(path) ?? '');
      if (set !== null) return set[1];
    }
    return undefined;
  }

  private aggressivePskAllowed(): boolean {
    return /^(yes|true|1|enabled)$/.test(this.daemonOption('i_dont_care_about_security_and_use_aggressive_mode_psk') ?? '');
  }

  private natKeepaliveSeconds(): number {
    return parseDuration(this.daemonOption('keep_alive'), DEFAULT_NAT_KEEPALIVE);
  }

  private serves(resolved: ResolvedConn, delivery: CharonDelivery, version: 1 | 2): boolean {
    const { conn } = resolved;
    const declared = ikeVersionOf(conn);
    if (declared !== 'IKEv1/2' && declared !== `IKEv${version}`) return false;
    const left = hostOf(conn, 'left');
    const own = IPAddress.tryParse(left);
    if (own !== null && !own.equals(delivery.destinationIP)) return false;
    const right = hostOf(conn, 'right');
    if (right.startsWith('%')) return true;
    const range = TrafficSelector.parse(right);
    if (range !== null) return range.contains(delivery.sourceIP);
    return this.host.resolveHostSync(right)?.equals(delivery.sourceIP) ?? false;
  }

  private answering(destination: IPAddress, message: IkeExchangeMessage): void {
    const peerIp = destination.toString();
    const attempt = this.initiating.get(peerIp);
    if (attempt !== undefined) {
      attempt.group = message.offer?.keyExchange?.group ?? attempt.group;
      return;
    }
    if (CHILD_KINDS.has(message.kind) && message.reject !== undefined) this.childRefused(message, message.reject);
    else if (message.accept?.childRejected !== undefined) this.childRefused(message, message.accept.childRejected);
    else if (message.invalidKeGroup !== undefined) this.keyGroupUnacceptable(peerIp, message.invalidKeGroup);
    else if (message.reject !== undefined) this.rejected(peerIp, message.reject);
  }

  private keyGroupUnacceptable(peerIp: string, wanted: number): void {
    const opened = this.halfOpen.get(peerIp);
    if (opened === undefined) return;
    this.halfOpen.delete(peerIp);
    this.publish(opened.thread, [dbg1('IKE', `DH group ${groupName(opened.group)} unacceptable, requesting ${groupName(wanted)}`)]);
  }

  private saOf(message: IkeExchangeMessage): IkeSa | undefined {
    const wanted = spiText(message.header.initiatorSpi);
    return this.sas.find(sa => sa.spis.initiator === wanted);
  }

  private childRefused(message: IkeExchangeMessage, reason: string): void {
    const ike = this.saOf(message);
    const offered = this.offeredSelectors.get(spiText(message.header.initiatorSpi));
    if (ike === undefined) return;
    ike.childInAuthentication = false;
    const local = offered === undefined ? 'dynamic' : SelectorList.remoteOf(offered);
    const remote = offered === undefined ? 'dynamic' : SelectorList.localOf(offered);
    const mismatched = reason === 'TS_UNACCEPTABLE';
    if (ike.version === 1) {
      this.publish(this.nextWorkerThread(), [dbg1('IKE', mismatched ? `no matching CHILD_SA config found for ${remote} === ${local}`
        : 'no matching proposal found, sending NO_PROPOSAL_CHOSEN')]);
      return;
    }
    this.publish(this.nextWorkerThread(), [
      dbg1('IKE', mismatched ? `traffic selectors ${local} === ${remote} unacceptable` : 'no acceptable proposal found'),
      dbg1('IKE', 'failed to establish CHILD_SA, keeping IKE_SA'),
    ]);
  }

  private rejected(peerIp: string, reason: string): void {
    const opened = this.halfOpen.get(peerIp);
    if (opened === undefined) return;
    this.halfOpen.delete(peerIp);
    if (opened.lease !== null) opened.lease.pool.release(opened.lease.identity, opened.lease.address);
    const lines: CharonLine[] = /^No matching (policy|IKEv2)|^Peer ID/.test(reason) ? [] : [...opened.selection, ...opened.authLines];
    const localId = opened.localHost.toString();
    if (/^No matching (policy|IKEv2 proposal)/.test(reason)) {
      lines.push(dbg1('IKE', 'received proposals unacceptable'));
    } else if (reason === 'PSK mismatch') {
      const secret = this.pskFor(localId, opened.identity, opened.localHost, new IPAddress(peerIp));
      lines.push(dbg1('IKE', secret === null ? `no shared key found for '${localId}' - '${opened.identity}'`
        : `tried 1 shared key for '${localId}' - '${opened.identity}', but MAC mismatched`));
    } else if (reason === 'Peer ID mismatch') {
      lines.push(dbg1('CFG', `looking for peer configs matching ${opened.localHost}[%any]...${peerIp}[${opened.identity}]`),
        dbg1('CFG', 'no matching peer config found'));
    }
    this.publish(opened.thread, lines);
  }

  private assignConfiguration(peerIp: string, request: IkeConfigRequest, entry: CryptoMapEntry | null): IkeConfigReply | string {
    const opened = this.halfOpen.get(peerAddress(peerIp));
    const owner = entry === null ? undefined : this.entryOwners.get(entry);
    const conn = owner === undefined ? undefined : this.connection(owner);
    if (opened === undefined || conn === undefined) return 'INTERNAL_ADDRESS_FAILURE';
    const localId = this.localIdentity(conn, opened.localHost);
    if (authRoundsOf(conn, 'right').some(round => round.authClass === 'XAuth')) {
      const user = request.identity ?? '';
      const secret = xauthSecretFor(this.secrets, user, localId);
      if (secret === null || secret !== request.credential) {
        opened.authLines.push(dbg1('IKE', secret === null ? `no XAuth secret found for '${localId}' - '${user}'`
          : `XAuth authentication of '${user}' failed`));
        return 'AUTHENTICATION_FAILED';
      }
      opened.xauthId = user;
      opened.authLines.push(dbg1('IKE', `XAuth authentication of '${user}' successful`));
    }
    if (!request.wantAddress) return { address: ANY_PEER, netmask: ANY_PEER };
    const identity = opened.xauthId ?? opened.remoteId ?? opened.identity;
    const pool = this.poolOf(conn);
    const address = pool?.acquire(identity) ?? null;
    opened.configLines.push(dbg1('IKE', 'peer requested virtual IP %any'));
    if (pool === null || address === null) {
      opened.authLines.push(...opened.configLines, dbg1('IKE', `no virtual IP found for %any requested by '${identity}'`),
        dbg1('IKE', 'no virtual IP found, sending INTERNAL_ADDRESS_FAILURE'));
      return 'INTERNAL_ADDRESS_FAILURE';
    }
    opened.lease = { pool, identity, address };
    opened.configLines.push(dbg1('IKE', `assigning virtual IP ${address} to peer '${identity}'`));
    const dnsServers = (conn.settings.get('rightdns') ?? '').split(',').map(server => server.trim()).filter(server => IPAddress.isValid(server));
    const splitInclude = (conn.settings.get('leftsubnet') ?? '').split(',').map(subnet => subnet.trim()).filter(subnet => subnet !== '');
    return { address: address.toString(), netmask: '255.255.255.255', dnsServers, splitInclude };
  }

  private poolOf(conn: IpsecConn): AddressPool | null {
    const name = conn.settings.get('rightsourceip')?.split(',')[0].trim();
    if (name === undefined || name === '') return null;
    if (name.startsWith('%')) return this.pools.get(name.slice(1)) ?? null;
    const known = this.pools.get(name);
    if (known !== undefined) return known;
    const pool = AddressPool.parse(name);
    if (pool !== null) this.pools.set(name, pool);
    return pool;
  }

  leases(name?: string, address?: string): string {
    const shown = [...this.pools.values()].filter(pool => name === undefined || pool.name === name);
    if (shown.length === 0) return name === undefined ? 'no pools found' : `pool '${name}' not found`;
    return shown.flatMap(pool => pool.listing(address === undefined ? null : IPAddress.tryParse(address))).join('\n');
  }

  listCertificates(kind: 'end-entity' | 'ca'): string {
    const own = this.loaded.flatMap(conn => (['leftcert', 'rightcert'] as const).flatMap(side => {
      const name = conn.settings.get(side);
      const certificate = name === undefined ? null : loadEndEntityCertificate(this.host.vfs, name);
      return certificate === null ? [] : [certificate];
    }));
    const isCa = (certificate: X509Certificate): boolean => certificate.extensions?.basicConstraints?.cA === true;
    const certificates = kind === 'ca' ? this.caCerts : own.filter(certificate => !isCa(certificate));
    return certificateListing(kind === 'ca' ? 'X.509 CA Certificate' : 'X.509 End Entity Certificate',
      certificates.map(certificate => ({ certificate, hasPrivateKey: keyOfCertificate(this.privateKeys, certificate) !== null })),
      { nowMs: this.host.wallClock().getTime(), clockText: epochMs => wallTime(new Date(epochMs)), delta: timeDelta });
  }

  down(target: string): string[] {
    const engine = this.engine;
    const thread = this.nextWorkerThread();
    const lines: CharonLine[] = [beforeStrokeListens(dbg1('CFG', `received stroke: terminate '${target}'`))];
    const childTarget = /^(.*?)\{(\d+|\*)?\}$/.exec(target);
    if (childTarget !== null) return this.closeChildren(engine, thread, lines[0], childTarget[1], childTarget[2]);
    const [, name, id] = /^(.*?)(?:\[(\d+|\*)?\])?$/.exec(target) ?? [];
    const matching = this.sas.filter(sa => (name === '' || sa.name === name) && (id === undefined || id === '*' || sa.uniqueId === Number(id)));
    const chosen = id === '*' ? matching : matching.slice(0, 1);
    if (engine === null || chosen.length === 0) {
      const wanted = id !== undefined && id !== '*' ? `no IKE_SA with ID [${id}] found` : `no IKE_SA named '${name}' found`;
      return this.publish(thread, [...lines, beforeStrokeListens(dbg1('CFG', wanted))]);
    }
    for (const sa of chosen) {
      if (sa.version === 1) {
        for (const child of sa.children) {
          lines.push(this.closingLine(child), dbg1('IKE', `sending DELETE for ESP CHILD_SA with SPI ${hex(child.sa.spiIn, 8)}`));
        }
      }
      lines.push(dbg0('IKE', `deleting IKE_SA ${sa.name}[${sa.uniqueId}] between ${this.saEndpoints(sa)}`));
      lines.push(dbg1('IKE', `sending DELETE for IKE_SA ${sa.name}[${sa.uniqueId}]`));
      if (sa.version === 2) lines.push(dbg0('IKE', 'IKE_SA deleted'));
      engine.clearSAsForPeer(sa.key, 'manual');
      this.release(sa);
      lines.push(strokeReply(`IKE_SA [${sa.uniqueId}] closed successfully`));
    }
    return this.publish(thread, lines);
  }

  private closeChildren(engine: IPSecEngine | null, thread: number, received: CharonLine, name: string, id: string | undefined): string[] {
    const matching = this.sas.flatMap(ike => ike.children.map(child => ({ ike, child }))).filter(({ child }) => (
      (name === '' || child.name === name) && (id === undefined || id === '*' || child.uniqueId === Number(id))));
    const chosen = id === '*' ? matching : matching.slice(0, 1);
    const lines: CharonLine[] = [received];
    if (engine === null || chosen.length === 0) {
      return this.publish(thread, [...lines, ...(id === undefined || id === '*'
        ? [beforeStrokeListens(dbg1('CFG', `no CHILD_SA named '${name}' found`))] : [strokeReply(`closing CHILD_SA {${id}} failed`)])]);
    }
    for (const { ike, child } of chosen) {
      lines.push(this.closingLine(child), dbg1('IKE', `sending DELETE for ESP CHILD_SA with SPI ${hex(child.sa.spiIn, 8)}`));
      if (ike.version === 2) {
        lines.push(dbg1('IKE', `received DELETE for ESP CHILD_SA with SPI ${hex(child.sa.spiOut, 8)}`), dbg1('IKE', 'CHILD_SA closed'));
      }
      engine.closeChildSA(ike.key, child.sa.spiIn);
      this.dropChild(ike, child);
      lines.push(strokeReply(`CHILD_SA {${child.uniqueId}} closed successfully`));
    }
    return this.publish(thread, lines);
  }

  private saEndpoints(sa: IkeSa): string {
    return `${sa.localHost}[${sa.localId}]...${sa.peer}[${sa.remoteId}]`;
  }

  private deletedByPeerLines(sa: IkeSa): CharonLine[] {
    return [
      dbg1('IKE', `received DELETE for IKE_SA ${sa.name}[${sa.uniqueId}]`),
      dbg0('IKE', `deleting IKE_SA ${sa.name}[${sa.uniqueId}] between ${this.saEndpoints(sa)}`),
      ...(sa.version === 2 ? [dbg0('IKE', 'IKE_SA deleted')] : []),
    ];
  }

  status(all: boolean, name?: string): string {
    const lines: string[] = [];
    if (all) lines.push(...this.statusHeader(name));
    const childrenShown = (sa: IkeSa): ChildSa[] => sa.children.filter(child => name === undefined || child.name === name);
    const shown = this.sas.filter(sa => name === undefined || sa.name === name || childrenShown(sa).length > 0);
    const routed = [...this.traps.entries()].filter(([trap]) => name === undefined || trap === name);
    if (routed.length > 0) lines.push('Routed Connections:');
    for (const [trap, { uniqueId, policies }] of routed) {
      const label = pad12(`${trap}{${uniqueId}}`);
      const { endpoints } = policies;
      lines.push(`${label}:  ROUTED, ${endpoints.mode.toUpperCase()}, reqid ${endpoints.reqid}`);
      lines.push(`${label}:   ${endpoints.local} === ${endpoints.remote}`);
    }
    lines.push(`Security Associations (${this.sas.length} up, 0 connecting):`);
    for (const sa of shown) lines.push(...this.ikeSaLines(sa, all, childrenShown(sa)));
    if (shown.length === 0) lines.push(name === undefined ? '  none' : '  no match');
    return lines.join('\n');
  }

  private resolve(conn: IpsecConn): ResolvedConn | null {
    const version = ikeVersionOf(conn) === 'IKEv1' ? 1 : 2;
    const ikeText = conn.settings.get('ike');
    const espText = conn.settings.get('esp');
    const ike = ikeText === undefined ? [defaultStrongswanProposal('IKE')] : parseStrongswanProposals('IKE', ikeText);
    const esp = espText === undefined ? [defaultStrongswanProposal('ESP')] : parseStrongswanProposals('ESP', espText);
    if (ike === null || esp === null) return null;
    const tries = conn.settings.get('keyingtries');
    const enabled = (key: string): boolean => (conn.settings.get(key) ?? 'yes').toLowerCase() !== 'no';
    const action = (conn.settings.get('dpdaction') ?? 'none').toLowerCase();
    return {
      conn, version, mode: modeOf(conn), rekeys: enabled('rekey'), reauthenticates: enabled('reauth'),
      dpd: action === 'none' ? null : { action, delay: parseDuration(conn.settings.get('dpddelay'), DEFAULT_DPD_DELAY) },
      ike: ike.flatMap((proposal: StrongswanProposal) => combinationsOf(proposal)),
      esp: esp.flatMap((proposal: StrongswanProposal) => combinationsOf(proposal)),
      ikeLifetime: parseDuration(conn.settings.get('ikelifetime'), DEFAULT_IKE_LIFETIME),
      lifetime: parseDuration(conn.settings.get('lifetime') ?? conn.settings.get('keylife'), DEFAULT_LIFETIME),
      margin: parseDuration(conn.settings.get('margintime') ?? conn.settings.get('rekeymargin'), DEFAULT_MARGIN),
      keyingTries: tries === '%forever' ? 0 : Number.parseInt(tries ?? '', 10) || DEFAULT_KEYINGTRIES,
    };
  }

  private pskFor(localId: string, remoteId: string, localHost: IPAddress | null, peer: IPAddress): string | null {
    return secretFor(this.secrets, localId, remoteId)
      ?? (localHost === null ? null : secretFor(this.secrets, localHost.toString(), peer.toString()));
  }

  private localCredential(conn: IpsecConn): { readonly certificate: X509Certificate; readonly key: PkiPrivateKey } | null {
    const name = conn.settings.get('leftcert');
    const certificate = name === undefined ? null : loadEndEntityCertificate(this.host.vfs, name);
    const key = certificate === null ? null : keyOfCertificate(this.privateKeys, certificate);
    return certificate === null || key === null ? null : { certificate, key };
  }

  private localIdentity(conn: IpsecConn, localHost: IPAddress | null): string {
    const round = authRoundsOf(conn, 'left')[0];
    const name = conn.settings.get('leftcert');
    const certificate = name === undefined || round.authClass !== 'public key' ? null : loadEndEntityCertificate(this.host.vfs, name);
    if (certificate === null) return round.identity ?? localHost?.toString() ?? '%any';
    const declared = conn.settings.has('leftid') ? round.identity : null;
    return (declared === null ? null : confirmedIdentity(certificate, declared)) ?? strongswanDn(certificate.subject);
  }

  private entryOf(engine: IPSecEngine, resolved: ResolvedConn): CryptoMapEntry {
    return engine.getOrCreateCryptoMapEntry(`${ENGINE_NAME}-${resolved.conn.name}`, 1);
  }

  private focus(
    engine: IPSecEngine, resolvedConns: readonly ResolvedConn[],
    exchange: {
      readonly peer: IPAddress; readonly identity: string | null; readonly localHost: IPAddress | null;
      readonly authLines: CharonLine[]; readonly learnServer: (id: string) => void;
    } | null,
  ): void {
    for (const policy of engine.getISAKMPPolicies().map(p => p.priority)) engine.removeISAKMPPolicy(policy);
    const wanted = new Set(resolvedConns.map(({ conn }) => conn.name));
    for (const conn of this.loaded) if (!wanted.has(conn.name)) engine.removeCryptoMap(`${ENGINE_NAME}-${conn.name}`);
    const ike = resolvedConns.flatMap(resolved => resolved.ike.map(proposal => ({ proposal, resolved })));
    ike.forEach(({ proposal, resolved }, index) => {
      const policy = engine.getOrCreateISAKMPPolicy(index + 1);
      policy.encryption = proposal.encryption.isakmp;
      policy.hash = proposal.integrity.isakmp;
      policy.group = proposal.group?.group ?? 14;
      policy.auth = authRoundsOf(resolved.conn, 'left')[0].authClass === 'public key' ? 'rsa-sig' : 'pre-share';
      policy.lifetime = resolved.ikeLifetime;
    });
    const proposal = engine.getOrCreateIKEv2Proposal(ENGINE_NAME);
    proposal.encryption = [...new Set(ike.map(({ proposal: p }) => p.encryption.ikev2))];
    proposal.integrity = [...new Set(ike.map(({ proposal: p }) => p.integrity.ikev2))];
    proposal.dhGroup = [...new Set(ike.map(({ proposal: p }) => p.group?.group ?? 14))];
    engine.getOrCreateIKEv2Policy(ENGINE_NAME).proposalNames = [ENGINE_NAME];
    const keyring = engine.getOrCreateIKEv2Keyring(ENGINE_NAME);
    keyring.peers.clear();
    const liveness = resolvedConns.find(resolved => resolved.dpd !== null)?.dpd ?? null;
    if (liveness !== null) engine.setDPD(liveness.delay, retriesFor(liveness.delay), 'periodic');
    for (const resolved of resolvedConns) {
      const entry = this.programEntry(engine, resolved, exchange);
      if (entry.presharedKey === undefined || exchange === null) continue;
      for (const address of new Set([exchange.peer.toString(), exchange.identity ?? exchange.peer.toString()])) {
        if (keyring.peers.has(address)) continue;
        keyring.peers.set(address, { name: address, address, preSharedKey: entry.presharedKey });
      }
    }
  }

  private programEntry(
    engine: IPSecEngine, resolved: ResolvedConn, exchange: Parameters<Charon['focus']>[2],
  ): CryptoMapEntry {
    const { conn } = resolved;
    const mapName = `${ENGINE_NAME}-${conn.name}`;
    const entry = this.entryOf(engine, resolved);
    this.entryOwners.set(entry, conn.name);
    engine.applyCryptoMapToInterface(mapName, mapName);
    const rightRounds = authRoundsOf(conn, 'right');
    const leftRound = authRoundsOf(conn, 'left')[0];
    const peer = exchange?.peer ?? this.peerAddressOf(conn);
    const localHost = exchange?.localHost ?? (peer === null ? null : this.localHostOf(conn, peer));
    const psk = peer === null || leftRound.authClass !== 'pre-shared key' ? null
      : this.pskFor(this.localIdentity(conn, localHost), exchange?.identity ?? rightRounds[0].identity ?? peer.toString(), localHost, peer);
    const profile = engine.getOrCreateIKEv2Profile(conn.name);
    profile.keyringName = ENGINE_NAME;
    profile.lifetime = resolved.ikeLifetime;
    profile.dpd = resolved.dpd === null ? undefined
      : { interval: resolved.dpd.delay, retries: retriesFor(resolved.dpd.delay), mode: 'periodic' };
    entry.peers = [peer?.toString() ?? ANY_PEER];
    entry.transformSets = resolved.esp.map((proposal, index) => {
      const setName = `${conn.name}-${index + 1}`;
      engine.addTransformSet(setName, [proposal.encryption.esp, proposal.integrity.esp], resolved.mode);
      return setName;
    });
    entry.saLifetimeSeconds = resolved.lifetime;
    const pfs = resolved.esp[0]?.group;
    entry.pfsGroup = pfs ? `group${pfs.group}` : undefined;
    entry.ikev2ProfileName = resolved.version === 2 ? conn.name : undefined;
    entry.ikeVersion = ikeVersionOf(conn) === 'IKEv1/2' ? undefined : resolved.version;
    entry.exchangeMode = isAggressive(conn) ? 'aggressive' : 'main';
    entry.presharedKey = psk ?? undefined;
    entry.requireXauth = rightRounds.some(round => round.authClass === 'XAuth');
    entry.eapClient = undefined;
    const credential = leftRound.authClass === 'public key' ? this.localCredential(conn) : null;
    entry.localIdentity = leftRound.authClass === 'public key' ? undefined : leftRound.identity ?? undefined;
    entry.ikeAuthentication = leftRound.authClass === 'public key' ? 'signature' : 'pre-share';
    entry.ikeCertAuth = credential === null ? undefined
      : this.certificateAuthentication(conn, credential, exchange?.authLines ?? [], exchange?.learnServer ?? (() => {}));
    const accepted = rightRounds[0].authClass === 'pre-shared key' ? rightRounds[0].identity : null;
    entry.acceptedPeerIdentities = accepted === null || accepted === '%any' ? undefined : [accepted];
    entry.requirePeerIdentity = entry.acceptedPeerIdentities !== undefined && conn.settings.has('rightid');
    const local = this.configuredLocal(conn);
    const remote = this.configuredRemote(conn);
    const assigned = exchange === null ? null : this.halfOpen.get(exchange.peer.toString())?.lease ?? null;
    entry.offersAssignedSource = resolved.version === 1 && local === null;
    entry.trafficSelectors = remote === null && peer === null && assigned === null && local === null ? undefined
      : engineSelectors(local, remote, resolved.version);
    return entry;
  }

  private certificateAuthentication(
    conn: IpsecConn, credential: { readonly certificate: X509Certificate; readonly key: PkiPrivateKey }, lines: CharonLine[],
    learnPeer: (id: string) => void,
  ): IkeCertAuthConfig {
    const required = authRoundsOf(conn, 'right')[0].identity;
    const expected = conn.settings.has('rightid') ? required : null;
    return {
      localCert: credential.certificate, localKey: credential.key, trustAnchors: this.caCerts,
      verifier: new RecordingVerifier(this.caCerts, credential.certificate, (certificate) => {
        learnPeer(confirmedIdentity(certificate, expected) ?? strongswanDn(certificate.subject));
        return this.serverRefusal(conn, certificate, strongswanDn(certificate.subject), expected, lines);
      }),
    };
  }

  private configuredLocal(conn: IpsecConn): SelectorList | null {
    return SelectorList.parse(conn.settings.get('leftsubnet') ?? '');
  }

  private configuredRemote(conn: IpsecConn): SelectorList | null {
    return SelectorList.parse(conn.settings.get('rightsubnet') ?? '');
  }

  private sourceRouting(): SourceRouting {
    return {
      sourceFor: ({ local }) => this.host.localAddresses().find(address => local.contains(address)) ?? null,
      addRoute: (remote, peer, source) => {
        const nextHop = this.host.egressFor(peer)?.nextHopIP;
        if (nextHop !== undefined) this.host.addRoute(ROUTING_TABLE, remote.network, remote.mask, nextHop, source);
      },
      removeRoute: (remote) => this.host.removeRoute(ROUTING_TABLE, remote.network, remote.mask),
    };
  }

  private eapClient(
    conn: IpsecConn, required: string | null, localId: string, lines: CharonLine[], learnedServer: (id: string) => void,
  ): EapClientCredentials {
    const eapIdentity = conn.settings.get('eap_identity') ?? localId;
    let serverId = required ?? '%any';
    const secret = (): string | null => xauthSecretFor(this.secrets, eapIdentity, serverId);
    let methodStarted = false;
    return {
      identity: eapIdentity,
      password: secret() ?? '',
      verifyServer: (certificate) => {
        const cert = certificate as X509Certificate;
        serverId = strongswanDn(cert.subject);
        learnedServer(serverId);
        return this.serverRefusal(conn, cert, serverId, required, lines);
      },
      onRequest: (request) => this.eapRequestSeen(request, authRoundsOf(conn, 'left')[0].method.toLowerCase(), eapIdentity, serverId, secret() !== null, lines, () => {
        const first = !methodStarted;
        methodStarted = true;
        return first;
      }),
    };
  }

  private serverRefusal(
    conn: IpsecConn, cert: X509Certificate, subject: string, required: string | null, lines: CharonLine[],
  ): string | null {
    const names = signatureNamesOf(cert);
    lines.push(dbg1('IKE', `received end entity cert "${subject}"`), dbg1('CFG', `  using certificate "${subject}"`));
    const verdict = new CertificateVerifier({ trustAnchors: this.caCerts }).verify(cert);
    const issuer = this.caCerts.find(ca => strongswanDn(ca.subject) === strongswanDn(cert.issuer));
    if (verdict.ok === false && (issuer === undefined || verdict.reason === 'unknown' || verdict.reason === 'bad-signature')) {
      lines.push(dbg1('CFG', `no issuer certificate found for "${subject}"`),
        dbg1('CFG', `  issuer is "${strongswanDn(cert.issuer)}"`),
        dbg1('IKE', `no trusted ${names.keyType} public key found for '${subject}'`));
      return 'Certificate unknown';
    }
    lines.push(dbg1('CFG', `  using trusted ca certificate "${strongswanDn(issuer?.subject ?? cert.issuer)}"`));
    if (verdict.ok === false) {
      if (verdict.reason === 'expired' || verdict.reason === 'not-yet-valid') {
        lines.push(dbg1('CFG', `subject certificate invalid (valid from ${wallTime(new Date(cert.notBefore))}`
          + ` to ${wallTime(new Date(cert.notAfter))})`));
      }
      lines.push(dbg1('IKE', `no trusted ${names.keyType} public key found for '${subject}'`));
      return 'Certificate unknown';
    }
    if (loadedCharonPlugins(this.host.vfs, this.host.cpuFlags()).includes('revocation')) {
      lines.push(dbg1('CFG', `checking certificate status of "${subject}"`), dbg1('CFG', 'certificate status is not available'));
    }
    lines.push(dbg1('CFG', '  reached self-signed root ca with a path length of 0'),
      dbg1('IKE', `authentication of '${confirmedIdentity(cert, required) ?? subject}' with ${names.authMethod} successful`));
    if (confirmedIdentity(cert, required) === null) {
      lines.push(...unacceptableIdentity(conn, required));
      return 'Peer ID mismatch';
    }
    return null;
  }

  private eapRequestSeen(
    request: EapRequestSeen, configured: string, eapIdentity: string, serverId: string, hasSecret: boolean, lines: CharonLine[],
    firstOfMethod: () => boolean,
  ): boolean {
    const id = `0x${hex(request.identifier, 2).toUpperCase()}`;
    if (request.eapType === 'identity') {
      lines.push(dbg1('IKE', `server requested EAP_IDENTITY (id ${id}), sending '${eapIdentity}'`));
      return true;
    }
    if (request.eapType !== 'mschapv2') {
      const asked = EAP_METHOD_NAMES[request.eapType];
      if (asked === undefined) return false;
      lines.push(dbg1('IKE', `server requested ${asked} authentication (id ${id})`),
        dbg1('IKE', configured === EAP_METHOD ? 'EAP method not supported, sending EAP_NAK' : 'requesting EAP_MSCHAPV2 authentication, sending EAP_NAK'));
      return true;
    }
    if (firstOfMethod()) lines.push(dbg1('IKE', `server requested EAP_MSCHAPV2 authentication (id ${id})`));
    const frame = parseMschapv2Frame(request.mschapv2Data ?? '');
    const tokens = frame === null ? [] : bytesToUtf8(frame.body).split(' ');
    const field = (prefix: string): string => tokens.filter(token => token.startsWith(prefix)).pop()?.slice(prefix.length) ?? '';
    if (frame?.opCode === OP_CHALLENGE && !hasSecret) {
      lines.push(dbg1('IKE', `no EAP key found for hosts '${eapIdentity}' - '${serverId}'`), dbg1('IKE', 'EAP_MSCHAPV2 method failed'));
      return false;
    }
    if (frame?.opCode === OP_SUCCESS) lines.push(dbg1('IKE', `EAP-MS-CHAPv2 succeeded: '${field('M=')}'`));
    if (frame?.opCode === OP_FAILURE) {
      const error = Number.parseInt(field('E='), 10);
      lines.push(dbg1('IKE', `EAP-MS-CHAPv2 failed with error ${MSCHAPV2_ERROR_NAMES[error] ?? `(${error})`}: '${field('M=')}'`),
        dbg1('IKE', 'EAP_MSCHAPV2 method failed'));
      return false;
    }
    return true;
  }

  private refusal(
    conn: IpsecConn, version: 1 | 2, reason: string, psk: string | null, localId: string, egress: CharonEgress,
    remoteId: string, peer: IPAddress, xauthIdentity: string | null, xauthSecret: string | null,
  ): CharonLine[] {
    const notified = (notify: string): CharonLine => dbg1('IKE', version === 1
      ? `received ${notify} error notify`
      : `received ${notify} notify error`);
    if (reason === 'No matching policy' || reason === 'No matching IKEv2 proposal' || reason === 'No matching transform') {
      return [notified('NO_PROPOSAL_CHOSEN')];
    }
    if (psk === null) {
      return version === 1
        ? [dbg1('IKE', `no shared key found for '${localId}'[${egress.sourceIp}] - '${remoteId}'[${peer}]`),
          dbg1('IKE', `no shared key found for ${egress.sourceIp} - ${peer}`)]
        : [dbg1('IKE', `no shared key found for '${localId}' - '${remoteId}'`)];
    }
    if (reason === 'PSK mismatch') {
      if (version === 2) return [notified('AUTHENTICATION_FAILED')];
      return isAggressive(conn)
        ? [dbg1('IKE', 'calculated HASH does not match HASH payload')]
        : [dbg1('IKE', `giving up after ${RETRANSMIT_TRIES} retransmits`)];
    }
    if (reason === 'AUTHENTICATION_FAILED' && xauthIdentity !== null) {
      return xauthSecret === null
        ? [dbg1('IKE', `no XAuth password found for '${xauthIdentity}' - '${remoteId}'`)]
        : [dbg1('IKE', `XAuth authentication of '${xauthIdentity}' (myself) failed`)];
    }
    if (reason === 'AUTHENTICATION_FAILED' || /^(Certificate|CRL)/.test(reason)) return [notified('AUTHENTICATION_FAILED')];
    const presented = /^Peer ID mismatch: received (.*)$/.exec(reason)?.[1];
    if (presented !== undefined) {
      const required = authRoundsOf(conn, 'right')[0].identity ?? peer.toString();
      return version === 1 ? [dbg1('IKE', `IDir '${presented}' does not match to '${required}'`)] : [
        dbg1('IKE', `authentication of '${presented}' with ${PSK_METHOD} successful`), ...unacceptableIdentity(conn, required),
      ];
    }
    if (reason === 'Peer ID mismatch') return [notified(version === 1 ? 'INVALID_ID_INFORMATION' : 'AUTHENTICATION_FAILED')];
    return [];
  }

  private selectedIke(engine: IPSecEngine, resolved: ResolvedConn, key: string): SelectedProposal {
    const v1 = engine.ikeSAFor(key);
    const v2 = engine.ikev2SAFor(key);
    const match = resolved.ike.find(proposal => (v1 !== undefined
      && proposal.encryption.isakmp === v1.encryption && proposal.integrity.isakmp === v1.hash
      && proposal.group?.group === v1.group)
      || (v2 !== undefined && proposal.encryption.ikev2 === v2.encryptionUsed
        && proposal.integrity.ikev2 === v2.integrityUsed && proposal.group?.group === v2.dhGroupUsed));
    return match ?? resolved.ike[0];
  }

  private selectedEsp(resolved: ResolvedConn, sa: IPSec_SA, withoutKeyExchange: boolean): SelectedProposal {
    const match = resolved.esp.find(proposal =>
      sameIpsecTransforms(sa.transforms, [proposal.encryption.esp, proposal.integrity.esp])) ?? resolved.esp[0];
    return withoutKeyExchange ? { ...match, group: null } : match;
  }

  private installDns(server: IPAddress): string {
    if (this.host.vfs.exists(RESOLVCONF_EXEC)) return `installing DNS server ${server} via resolvconf`;
    const previous = this.host.vfs.readFile(ETC_RESOLV_CONF) ?? '';
    if (this.host.vfs.exists(ETC_RESOLV_CONF)) this.host.vfs.deleteFile(ETC_RESOLV_CONF);
    this.host.vfs.writeFile(ETC_RESOLV_CONF, `nameserver ${server}   # by strongSwan\n${previous}`, 0, 0, 0o022);
    return `installing DNS server ${server} to ${ETC_RESOLV_CONF}`;
  }

  private removeDns(server: IPAddress): void {
    const current = this.host.vfs.readFile(ETC_RESOLV_CONF);
    if (current == null) return;
    const marker = `nameserver ${server}   # by strongSwan`;
    const kept = current.split('\n').filter(line => !line.startsWith(marker)).join('\n');
    this.host.vfs.deleteFile(ETC_RESOLV_CONF);
    this.host.vfs.writeFile(ETC_RESOLV_CONF, kept, 0, 0, 0o022);
  }

  private release(sa: IkeSa): void {
    if (!this.sas.includes(sa)) return;
    this.sas = this.sas.filter(candidate => candidate !== sa);
    sa.cancelRenewal();
    this.offeredSelectors.delete(sa.spis.initiator);
    for (const child of [...sa.children]) this.dropChild(sa, child);
    if (sa.lease !== null) sa.lease.pool.release(sa.lease.identity, sa.lease.address);
    if (sa.virtualIp !== null) this.host.removeVirtualIp(sa.egress.interfaceName, sa.virtualIp);
    for (const server of sa.dnsServers) this.removeDns(server);
  }

  private statusHeader(name?: string): string[] {
    const kernel = this.host.kernel();
    const uptime = (simulationNowMs() - this.startedAtMs) / 1000;
    const lines = [
      `Status of IKE charon daemon (strongSwan 5.9.5, ${kernel.sysname} ${kernel.release}, ${kernel.machine}):`,
      `  uptime: ${timeDelta(uptime)}, since ${wallTime(this.startedWall)}`,
      '  worker threads: 11 of 16 idle, 5/0/0/0 working, job queue: 0/0/0/0, scheduled: '
        + `${this.sas.reduce((total, sa) => total + 1 + sa.children.length, 0)}`,
      `  loaded plugins: charon ${loadedCharonPlugins(this.host.vfs, this.host.cpuFlags()).join(' ')}`,
    ];
    if (this.pools.size > 0) {
      lines.push('Virtual IP pools (size/online/offline):',
        ...[...this.pools.values()].map(pool => `  ${pool.name}: ${pool.size}/${pool.online}/${pool.offline}`));
    }
    lines.push('Listening IP addresses:');
    const virtual = new Set(this.sas.flatMap(sa => sa.virtualIp === null ? [] : [sa.virtualIp.toString()]));
    for (const address of this.host.localAddresses()) {
      if (!virtual.has(address.toString())) lines.push(`  ${address}`);
    }
    lines.push('Connections:');
    for (const conn of this.connections()) {
      if ((name !== undefined && conn.name !== name) || this.headOf(conn) !== conn) continue;
      lines.push(...this.connectionLines(conn));
    }
    return lines;
  }

  private connectionLines(conn: IpsecConn): string[] {
    const version = ikeVersionOf(conn);
    const dpd = conn.settings.get('dpdaction') !== undefined && conn.settings.get('dpdaction') !== 'none'
      ? parseDuration(conn.settings.get('dpddelay'), 30) : 0;
    const head = `${pad12(conn.name)}:  ${hostOf(conn, 'left')}...${hostOf(conn, 'right')}  ${version}`
      + `${version === 'IKEv1' && isAggressive(conn) ? ' Aggressive' : ''}${dpd ? `, dpddelay=${dpd}s` : ''}`;
    const lines = [head];
    const authLines = (side: 'left' | 'right') => authRoundsOf(conn, side).map(round => {
      const label = side === 'left' ? 'local: ' : 'remote:';
      const own = side === 'left' && round.authClass === 'public key' ? this.localIdentity(conn, null) : round.identity;
      const identity = own === null || own === '%any' ? '' : ` [${own}]`;
      let method = `${round.authClass} authentication`;
      if (round.authClass === 'EAP') {
        const eapType = /^eap-(.+)$/i.exec(round.method)?.[1];
        const eapIdentity = side === 'left' ? conn.settings.get('eap_identity') : undefined;
        method = `${eapType === undefined ? 'EAP' : `EAP_${eapType.toUpperCase()}`} authentication`
          + (eapIdentity === undefined ? '' : ` with EAP identity '${eapIdentity}'`);
      }
      if (round.authClass === 'XAuth') {
        method = `XAuth authentication: ${round.xauthBackend ?? 'any'}`
          + (round.xauthIdentity === null ? '' : ` with XAuth identity '${round.xauthIdentity}'`);
      }
      const certName = conn.settings.get(`${side}cert`);
      const certificate = certName === undefined || round.authClass !== 'public key' ? null : loadEndEntityCertificate(this.host.vfs, certName);
      const line = `${pad12(conn.name)}:   ${label}${identity} uses ${method}`;
      return certificate === null ? line : `${line}\n${pad12(conn.name)}:    cert:  "${strongswanDn(certificate.subject)}"`;
    });
    lines.push(...authLines('left'), ...authLines('right'));
    for (const { name, settings } of this.connections().filter(candidate => this.headOf(candidate) === conn)) {
      const mode = (settings.get('type') ?? 'tunnel').toUpperCase();
      lines.push(`${pad12(name)}:   child:  ${listed(settings.get('leftsubnet'))} === ${listed(settings.get('rightsubnet'))} ${mode}`
        + `${dpd ? `, dpdaction=${settings.get('dpdaction') ?? 'none'}` : ''}`);
    }
    return lines;
  }

  private ikeSaLines(sa: IkeSa, all: boolean, children: readonly ChildSa[]): string[] {
    const now = simulationNowMs();
    const head = `${pad12(`${sa.name}[${sa.uniqueId}]`)}: ESTABLISHED ${timeDelta((now - sa.establishedAt) / 1000)} ago,`
      + ` ${sa.localHost}[${sa.localId}]...${sa.peer}[${sa.remoteId}]`;
    const lines = [head];
    if (all) {
      const classes = sa.localRounds.map(round => round.authClass).join('+');
      const renewal = sa.renewal === null ? 'rekeying disabled'
        : `${sa.renewal.kind === 'reauthentication' ? `${classes} reauthentication` : 'rekeying'} in ${timeDelta((sa.renewal.at - now) / 1000)}`;
      if (sa.remoteXauthId !== null) lines.push(`${pad12(`${sa.name}[${sa.uniqueId}]`)}: Remote XAuth identity: ${sa.remoteXauthId}`);
      lines.push(`${pad12(`${sa.name}[${sa.uniqueId}]`)}: IKEv${sa.version} SPIs: ${sa.spis.initiator}_i${sa.initiator ? '*' : ''}`
        + ` ${sa.spis.responder}_r${sa.initiator ? '' : '*'}, ${renewal}`);
      lines.push(`${pad12(`${sa.name}[${sa.uniqueId}]`)}: IKE proposal: ${formatStrongswanProposal(sa.proposal).slice(4)}`);
    }
    for (const child of children) {
      const { endpoints, sa: ipsec } = child;
      const label = pad12(`${child.name}{${child.uniqueId}}`);
      lines.push(`${label}:  INSTALLED, ${endpoints.mode.toUpperCase()}, reqid ${endpoints.reqid}, ESP${ipsec.natT ? ' in UDP' : ''} SPIs:`
        + ` ${hex(ipsec.spiIn, 8)}_i ${hex(ipsec.spiOut, 8)}_o`);
      if (all) {
        const usage = (bytes: number, packets: number, unit: string): string => (packets === 0 ? `${bytes} ${unit}`
          : `${bytes} ${unit} (${packets} pkt${packets === 1 ? '' : 's'}, ${Math.trunc((now - ipsec.lastActivityMs) / 1000)}s ago)`);
        const rekey = child.rekeyAt === null ? 'disabled' : child.rekeyAt < now ? 'active' : `in ${timeDelta((child.rekeyAt - now) / 1000)}`;
        lines.push(`${label}:  ${childAlgorithmsText(child.proposal)}, ${usage(ipsec.bytesDecaps, ipsec.pktsDecaps, 'bytes_i')}, `
          + `${usage(ipsec.bytesEncaps, ipsec.pktsEncaps, 'bytes_o')}, rekeying ${rekey}`);
      }
      lines.push(`${label}:   ${endpoints.local} === ${endpoints.remote}`);
    }
    return lines;
  }

  private engineHost(): ConstructorParameters<typeof IPSecEngine>[0] {
    const host = this.host;
    return ipsecEngineHostFor({
      id: host.id,
      name: host.name,
      hostname: () => host.hostname(),
      localAddresses: () => host.localAddresses(),
      interfaceAddress: (iface) => host.interfaceAddress(iface),
      interfaceDown: (iface) => host.interfaceDown(iface),
      interfaceMtu: (iface) => host.interfaceMtu(iface),
      egressInterfaceFor: (destination) => host.egressFor(destination)?.interfaceName,
      sendUdp: (destination, port, payload, destinationPort) => {
        if (isIkeExchange(payload)) this.answering(destination, payload);
        else if (port === UDP_PORT_IKE_NAT_T) this.publish(this.nextWorkerThread(), [dbg1('IKE', `sending keep alive to ${destination}[${destinationPort ?? port}]`)]);
        return host.sendUdp(destination, port, payload, destinationPort);
      },
    });
  }
}
