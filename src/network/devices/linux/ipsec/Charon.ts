import { IPAddress, SubnetMask, IP_PROTO_UDP, UDP_PORT_IKE, UDP_PORT_IKE_NAT_T } from '../../../core/types';
import type { IPv4Packet, UDPPacket } from '../../../core/types';
import type { IEventBus } from '@/events/EventBus';
import { simulationNowMs } from '@/network/core/SystemClock';
import { IPSecEngine } from '../../../ipsec/IPSecEngine';
import { ipsecEngineHostFor } from '../../../ipsec/IpsecEngineHost';
import type { CryptoMapEntry, EapClientCredentials, EapRequestSeen, IPSec_SA } from '../../../ipsec/IPSecTypes';
import { CertificateVerifier } from '../../../pki/CertificateVerifier';
import type { X509Certificate } from '../../../pki/X509Certificate';
import { OP_CHALLENGE, OP_FAILURE, OP_SUCCESS, parseMschapv2Frame } from '../../../radius/eaptls/PeapMsChapV2InnerAuth';
import { bytesToUtf8 } from '@/crypto/encoding';
import { identityMatches, loadCaCertificates, signatureNamesOf, strongswanDn } from './StrongswanCredentials';
import { sameIpsecTransforms } from '../../../ipsec/transforms';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import {
  authRoundsOf, hostOf, ikeVersionOf, isAggressive, parseIpsecConf, parseIpsecSecrets,
  secretFor, xauthSecretFor, type AuthRound, type IpsecConn, type IpsecSecret,
} from './IpsecConf';
import {
  childAlgorithmsText, combinationsOf, defaultStrongswanProposal, formatStrongswanProposal,
  parseStrongswanProposals, type SelectedProposal, type StrongswanProposal,
} from './StrongswanProposal';
import { loadedCharonPlugins } from './CharonPlugins';

export const IPSEC_CONF_PATH = '/etc/ipsec.conf';
export const IPSEC_SECRETS_PATH = '/etc/ipsec.secrets';
const RESOLV_CONF_PATH = '/etc/resolv.conf';
const RESOLVCONF_EXEC = '/sbin/resolvconf';
const ROUTING_TABLE = 220;
const RETRANSMIT_TRIES = 5;
const DEFAULT_KEYINGTRIES = 3;
const DEFAULT_IKE_LIFETIME = 10800;
const DEFAULT_LIFETIME = 3600;
const DEFAULT_MARGIN = 540;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EAP_CLIENT_METHODS: ReadonlySet<string> = new Set(['eap', 'eap-mschapv2']);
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
  wallClock(): Date;
  kernel(): { readonly sysname: string; readonly release: string; readonly machine: string };
  cpuFlags(): readonly string[];
  localAddresses(): IPAddress[];
  egressFor(destination: IPAddress): CharonEgress | null;
  resolveHostSync(name: string): IPAddress | null;
  interfaceAddress(iface: string): IPAddress | null;
  interfaceDown(iface: string): boolean;
  interfaceMtu(iface: string): number | undefined;
  bindUdp(port: number, listener: (delivery: CharonDelivery) => void): boolean;
  closeUdp(port: number): void;
  sendUdp(destination: IPAddress, port: number, payload: unknown): boolean;
  addVirtualIp(iface: string, address: IPAddress): void;
  removeVirtualIp(iface: string, address: IPAddress): void;
  addRoute(table: number, network: IPAddress, mask: SubnetMask, nextHop: IPAddress, source: IPAddress): void;
  removeRoute(table: number, network: IPAddress, mask: SubnetMask): void;
  addRule(priority: number, table: number): void;
  removeRule(priority: number): void;
}

export class TrafficSelector {
  private constructor(readonly network: IPAddress, readonly mask: SubnetMask, readonly dynamic: boolean) {}

  static parse(text: string): TrafficSelector | null {
    const [address, bits] = text.trim().split('/');
    if (!IPAddress.isValid(address)) return null;
    const prefix = bits === undefined ? 32 : Number.parseInt(bits, 10);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
    const mask = SubnetMask.fromCIDR(prefix);
    return new TrafficSelector(new IPAddress(address).networkAddress(mask), mask, false);
  }

  static host(address: IPAddress): TrafficSelector {
    return new TrafficSelector(address, SubnetMask.fromCIDR(32), false);
  }

  static dynamicSelector(): TrafficSelector {
    return new TrafficSelector(new IPAddress('0.0.0.0'), SubnetMask.fromCIDR(0), true);
  }

  contains(address: IPAddress): boolean {
    return address.networkAddress(this.mask).equals(this.network);
  }

  wildcard(): string {
    return this.mask.toString().split('.').map(octet => 255 - Number(octet)).join('.');
  }

  toString(): string {
    return this.dynamic ? 'dynamic' : `${this.network}/${this.mask.toCIDR()}`;
  }
}

interface ChildSa {
  readonly name: string;
  readonly uniqueId: number;
  readonly reqid: number;
  readonly local: TrafficSelector;
  readonly remote: TrafficSelector;
  readonly entry: CryptoMapEntry;
  readonly proposal: SelectedProposal;
  readonly installedAt: number;
  readonly rekeyAt: number;
  readonly routeSource: IPAddress | null;
}

interface IkeSa {
  readonly name: string;
  readonly uniqueId: number;
  readonly version: 1 | 2;
  readonly peer: IPAddress;
  readonly localHost: IPAddress;
  readonly localId: string;
  readonly remoteId: string;
  readonly egress: CharonEgress;
  readonly proposal: SelectedProposal;
  readonly establishedAt: number;
  readonly reauthAt: number;
  readonly spiI: string;
  readonly spiR: string;
  readonly localRounds: readonly AuthRound[];
  readonly virtualIp: IPAddress | null;
  readonly dnsServers: readonly IPAddress[];
  readonly children: ChildSa[];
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
}

export interface UpOutcome {
  readonly lines: string[];
  readonly established: boolean;
}

function parseDuration(text: string | undefined, fallback: number): number {
  if (text === undefined) return fallback;
  const match = /^(\d+)([smhd]?)$/.exec(text.trim());
  if (!match) return fallback;
  const scale = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[match[2]] ?? 1;
  return Number.parseInt(match[1], 10) * scale;
}

function randomBelow(bound: number): number {
  return bound <= 0 ? 0 : Math.floor(Math.random() * bound);
}

function hex(value: number, width: number): string {
  return (value >>> 0).toString(16).padStart(width, '0');
}

function randomSpi64(): string {
  return hex(Math.floor(Math.random() * 0x100000000), 8) + hex(Math.floor(Math.random() * 0x100000000), 8);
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

function pad12(text: string): string {
  return text.padStart(12, ' ');
}

export class Charon {
  private engine: IPSecEngine | null = null;
  private startedAtMs = 0;
  private startedWall = new Date(0);
  private nextIkeId = 1;
  private nextChildId = 1;
  private nextReqid = 1;
  private readonly sas = new Map<string, IkeSa>();
  private readonly traps = new Map<string, { readonly uniqueId: number; readonly reqid: number }>();
  private loaded: IpsecConn[] = [];
  private secrets: IpsecSecret[] = [];
  private caCerts: X509Certificate[] = [];
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly host: CharonHost) {}

  get running(): boolean {
    return this.engine !== null;
  }

  start(): void {
    if (this.engine !== null) return;
    const engine = new IPSecEngine(this.engineHost());
    engine.setEventBus(this.host.bus());
    engine.start();
    this.engine = engine;
    this.startedAtMs = simulationNowMs();
    this.startedWall = this.host.wallClock();
    this.nextIkeId = 1;
    this.nextChildId = 1;
    this.nextReqid = 1;
    this.reload();
    this.rereadCaCerts();
    this.host.bindUdp(UDP_PORT_IKE, (delivery) => this.receive(delivery));
    this.host.bindUdp(UDP_PORT_IKE_NAT_T, (delivery) => this.receive(delivery));
    this.host.addRule(ROUTING_TABLE, ROUTING_TABLE);
    const sub = this.host.bus().subscribe('ipsec.sa.deleted', (event) => {
      if (event.payload.deviceId !== this.host.id || event.payload.reason === 'replaced') return;
      if (event.payload.reason === 'manual') return;
      for (const sa of [...this.sas.values()]) {
        if (sa.peer.toString() === event.payload.peerIp) this.release(sa);
      }
    });
    this.unsubscribe = sub;
    for (const conn of this.connections()) {
      const auto = (conn.settings.get('auto') ?? 'ignore').toLowerCase();
      if (auto === 'route') this.route(conn.name);
      else if (auto === 'start') this.up(conn.name);
    }
  }

  route(name: string): string[] {
    const conn = this.connections().find(candidate => candidate.name === name);
    if (this.engine === null || conn === undefined) return [`no config named '${name}'`];
    if (!this.traps.has(name)) this.traps.set(name, { uniqueId: this.nextChildId++, reqid: this.nextReqid++ });
    return [`'${name}' routed`];
  }

  unroute(name: string): string[] {
    if (!this.traps.delete(name)) return [`configuration '${name}' not found`];
    return [`trap policy '${name}' unrouted`];
  }

  stop(): void {
    const engine = this.engine;
    if (engine === null) return;
    for (const sa of [...this.sas.values()]) {
      engine.clearSAsForPeer(sa.peer.toString(), 'manual');
      this.release(sa);
    }
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.traps.clear();
    engine.stop();
    this.engine = null;
    this.host.closeUdp(UDP_PORT_IKE);
    this.host.closeUdp(UDP_PORT_IKE_NAT_T);
    this.host.removeRule(ROUTING_TABLE);
  }

  peerNameOf(name: string): string | null {
    const conn = this.connections().find(candidate => candidate.name === name);
    if (conn === undefined) return null;
    const right = hostOf(conn, 'right');
    return IPAddress.isValid(right) || right.startsWith('%') ? null : right;
  }

  reload(): void {
    const text = this.host.vfs.readFile(IPSEC_CONF_PATH);
    this.loaded = text == null ? [] : parseIpsecConf(text).conns
      .filter(conn => (conn.settings.get('auto') ?? 'ignore').toLowerCase() !== 'ignore');
    this.rereadSecrets();
  }

  rereadSecrets(): void {
    this.secrets = parseIpsecSecrets(this.host.vfs.readFile(IPSEC_SECRETS_PATH) ?? '');
  }

  rereadCaCerts(): void {
    this.caCerts = loadCaCertificates(this.host.vfs);
  }

  connections(): IpsecConn[] {
    return [...this.loaded];
  }

  up(name: string, resolvedPeer?: IPAddress | null): UpOutcome {
    const engine = this.engine;
    const conn = this.connections().find(candidate => candidate.name === name);
    if (engine === null || conn === undefined) {
      return { lines: [`no config named '${name}'`], established: false };
    }
    const resolved = this.resolve(conn);
    const lines: string[] = [];
    const fail = (): UpOutcome => ({ lines: [...lines, `establishing connection '${name}' failed`], established: false });
    if (resolved === null) return fail();

    const existing = this.sas.get(name);
    if (existing) { engine.clearSAsForPeer(existing.peer.toString(), 'manual'); this.release(existing); }

    const right = hostOf(conn, 'right');
    const peer = IPAddress.tryParse(right)
      ?? (right.startsWith('%') ? null : resolvedPeer ?? this.host.resolveHostSync(right));
    if (peer === null) {
      lines.push(`unable to resolve ${right}, initiate aborted`);
      return fail();
    }
    const egress = this.host.egressFor(peer);
    const uniqueId = this.nextIkeId++;
    const opening = resolved.version === 1
      ? `initiating ${isAggressive(conn) ? 'Aggressive' : 'Main'} Mode IKE_SA ${name}[${uniqueId}] to ${peer}`
      : `initiating IKE_SA ${name}[${uniqueId}] to ${peer}`;
    const retransmitLine = (sent: number) => (resolved.version === 1
      ? `sending retransmit ${sent} of request message ID 0, seq 1`
      : `retransmit ${sent} of request with message ID 0`);

    const localRounds = authRoundsOf(conn, 'left');
    const remoteRounds = authRoundsOf(conn, 'right');
    const localId = localRounds[0].identity ?? egress?.sourceIp.toString() ?? '%any';
    const remoteId = remoteRounds[0].identity ?? peer.toString();
    const secrets = this.secrets;
    const psk = secretFor(secrets, localId, remoteId)
      ?? (egress === null ? null : secretFor(secrets, egress.sourceIp.toString(), peer.toString()));
    const xauthRound = localRounds.find(round => round.authClass === 'XAuth');
    const xauthIdentity = xauthRound ? (xauthRound.xauthIdentity ?? localId) : null;
    const xauthSecret = xauthIdentity === null ? null : xauthSecretFor(secrets, xauthIdentity, remoteId);
    const wantsVirtualIp = (conn.settings.get('leftsourceip') ?? '') === '%config';
    const eapRound = resolved.version === 2 && localRounds[0].authClass === 'EAP'
      && EAP_CLIENT_METHODS.has(localRounds[0].method.toLowerCase()) && remoteRounds[0].authClass === 'public key';

    if (localRounds[0].authClass !== 'pre-shared key' && !eapRound) {
      lines.push(opening);
      if (localRounds[0].authClass === 'public key') {
        lines.push(`no private key found for '${localRounds[0].identity ?? '%any'}'`);
      }
      if (resolved.version === 1) lines.push('configuration uses unsupported authentication');
      return fail();
    }

    const authLines: string[] = [];
    let serverId = remoteId;
    const eapClient = eapRound ? this.eapClient(conn, remoteRounds[0].identity, localId, authLines, (id) => { serverId = id; })
      : undefined;
    const entry = this.program(engine, resolved, peer, eapRound ? null : psk, localRounds[0].identity, eapClient);
    engine.forgetConfigRequestFor(peer.toString());
    if (xauthIdentity !== null || wantsVirtualIp) {
      engine.requestConfigFor(peer.toString(), {
        wantAddress: wantsVirtualIp,
        ...(xauthIdentity === null ? {} : { identity: xauthIdentity, credential: xauthSecret ?? '' }),
      });
    }

    for (let attempt = 1; ; attempt++) {
      lines.push(opening);
      let answered = false;
      for (let sent = 0; sent <= RETRANSMIT_TRIES; sent++) {
        if (sent > 0) lines.push(retransmitLine(sent));
        if (egress === null) {
          lines.push('error writing to socket: Network is unreachable');
          continue;
        }
        engine.initiateTunnel(peer.toString(), entry, egress.interfaceName);
        if (engine.hasIkeSA(peer.toString()) || engine.ikeFailureReason(peer.toString()) !== 'IKE negotiation failed') {
          answered = true;
          break;
        }
      }
      if (answered) break;
      lines.push(`giving up after ${RETRANSMIT_TRIES} retransmits`);
      const tries = resolved.keyingTries === 0 ? DEFAULT_KEYINGTRIES : resolved.keyingTries;
      if (attempt >= tries) {
        lines.push('establishing IKE_SA failed, peer not responding');
        return fail();
      }
      lines.push(`peer not responding, trying again (${attempt + 1}/${resolved.keyingTries})`);
    }

    if (egress === null) return fail();
    if (!engine.hasIkeSA(peer.toString()) && authLines.length > 0) {
      lines.push(`selected proposal: ${formatStrongswanProposal(resolved.ike[0])}`, ...authLines);
      return fail();
    }
    if (!engine.hasIkeSA(peer.toString())) {
      lines.push(...this.refusal(conn, engine.ikeFailureReason(peer.toString()) ?? '', psk, localId, egress, remoteId, peer,
        xauthIdentity, xauthSecret));
      return fail();
    }

    const ikeProposal = this.selectedIke(engine, resolved, peer);
    lines.push(`selected proposal: ${formatStrongswanProposal(ikeProposal)}`);
    if (xauthIdentity !== null) lines.push(`XAuth authentication of '${xauthIdentity}' (myself) successful`);
    if (eapRound) {
      lines.push(...authLines, 'EAP method EAP_MSCHAPV2 succeeded, MSK established',
        `authentication of '${localId}' (myself) with EAP`, `authentication of '${serverId}' with EAP successful`);
    }
    lines.push(`IKE_SA ${name}[${uniqueId}] established between ${egress.sourceIp}[${localId}]...${peer}[${serverId}]`);
    const reauthIn = resolved.ikeLifetime - resolved.margin - randomBelow(resolved.margin);
    lines.push(`scheduling reauthentication in ${reauthIn}s`);
    lines.push(`maximum IKE_SA lifetime ${reauthIn + resolved.margin}s`);

    const reply = engine.configReplyFor(peer.toString());
    const dnsServers: IPAddress[] = [];
    let virtualIp: IPAddress | null = null;
    if (wantsVirtualIp && reply !== undefined) {
      for (const server of reply.dnsServers ?? []) {
        if (!IPAddress.isValid(server)) continue;
        const address = new IPAddress(server);
        lines.push(this.installDns(address));
        dnsServers.push(address);
      }
      if (IPAddress.isValid(reply.address)) {
        virtualIp = new IPAddress(reply.address);
        lines.push(`installing new virtual IP ${virtualIp}`);
        this.host.addVirtualIp(egress.interfaceName, virtualIp);
      }
    }

    const sa = engine.getIPSecSAs(peer.toString())[0];
    const children: ChildSa[] = [];
    const ikeSa: IkeSa = {
      name, uniqueId, version: resolved.version, peer, localHost: egress.sourceIp, localId, remoteId: serverId, egress,
      proposal: ikeProposal, establishedAt: simulationNowMs(), reauthAt: simulationNowMs() + reauthIn * 1000,
      spiI: randomSpi64(), spiR: randomSpi64(), localRounds, virtualIp, dnsServers, children,
    };
    this.sas.set(name, ikeSa);
    if (sa === undefined) {
      lines.push('received NO_PROPOSAL_CHOSEN error notify');
      return fail();
    }
    const espProposal = this.selectedEsp(resolved, sa);
    lines.push(`selected proposal: ${formatStrongswanProposal(espProposal)}`);
    const local = this.localSelector(conn, virtualIp, egress.sourceIp);
    const remote = TrafficSelector.parse(conn.settings.get('rightsubnet') ?? `${peer}/32`) ?? TrafficSelector.host(peer);
    const routeSource = virtualIp ?? (local.contains(egress.sourceIp) ? egress.sourceIp : this.localAddressIn(local));
    const childId = this.nextChildId++;
    children.push({
      name, uniqueId: childId, reqid: this.nextReqid++, local, remote, entry, proposal: espProposal,
      installedAt: simulationNowMs(),
      rekeyAt: simulationNowMs() + (resolved.lifetime - resolved.margin - randomBelow(resolved.margin)) * 1000,
      routeSource,
    });
    if (routeSource !== null) {
      this.host.addRoute(ROUTING_TABLE, remote.network, remote.mask, egress.nextHopIP, routeSource);
    }
    lines.push(`CHILD_SA ${name}{${childId}} established with SPIs ${hex(sa.spiIn, 8)}_i ${hex(sa.spiOut, 8)}_o`
      + ` and TS ${local} === ${remote}`);
    lines.push(`connection '${name}' established successfully`);
    return { lines, established: true };
  }

  down(name: string): string[] {
    const engine = this.engine;
    const sa = this.sas.get(name);
    if (engine === null || sa === undefined) return [];
    const lines: string[] = [];
    for (const child of sa.children) {
      const ipsec = engine.getIPSecSAs(sa.peer.toString())[0];
      const spiIn = ipsec?.spiIn ?? 0;
      lines.push(`closing CHILD_SA ${child.name}{${child.uniqueId}} with SPIs ${hex(spiIn, 8)}_i (${ipsec?.bytesDecaps ?? 0} bytes)`
        + ` ${hex(ipsec?.spiOut ?? 0, 8)}_o (${ipsec?.bytesEncaps ?? 0} bytes) and TS ${child.local} === ${child.remote}`);
      lines.push(`sending DELETE for ESP CHILD_SA with SPI ${hex(spiIn, 8)}`);
    }
    lines.push(`deleting IKE_SA ${sa.name}[${sa.uniqueId}] between ${sa.localHost}[${sa.localId}]...${sa.peer}[${sa.remoteId}]`);
    lines.push(`sending DELETE for IKE_SA ${sa.name}[${sa.uniqueId}]`);
    engine.clearSAsForPeer(sa.peer.toString(), 'manual');
    this.release(sa);
    lines.push(`IKE_SA [${sa.uniqueId}] closed successfully`);
    return lines;
  }

  status(all: boolean, name?: string): string {
    const lines: string[] = [];
    if (all) lines.push(...this.statusHeader(name));
    const shown = [...this.sas.values()].filter(sa => name === undefined || sa.name === name);
    const routed = [...this.traps.entries()].filter(([trap]) => name === undefined || trap === name);
    if (routed.length > 0) lines.push('Routed Connections:');
    for (const [trap, ids] of routed) {
      const conn = this.connections().find(candidate => candidate.name === trap);
      const label = pad12(`${trap}{${ids.uniqueId}}`);
      lines.push(`${label}:  ROUTED, TUNNEL, reqid ${ids.reqid}`);
      lines.push(`${label}:   ${conn?.settings.get('leftsubnet') ?? 'dynamic'} === ${conn?.settings.get('rightsubnet') ?? 'dynamic'}`);
    }
    lines.push(`Security Associations (${this.sas.size} up, 0 connecting):`);
    for (const sa of shown) lines.push(...this.ikeSaLines(sa, all));
    if (shown.length === 0) lines.push(name === undefined ? '  none' : '  no match');
    return lines.join('\n');
  }

  xfrmOutput(packet: IPv4Packet): IPv4Packet[] | null {
    const engine = this.engine;
    if (engine === null || this.sas.size === 0 || this.bypassesPolicy(packet)) return null;
    for (const sa of this.sas.values()) {
      for (const child of sa.children) {
        if (!child.local.contains(packet.sourceIP) || !child.remote.contains(packet.destinationIP)) continue;
        return engine.processOutbound(packet, sa.egress.interfaceName, child.entry) ?? [];
      }
    }
    for (const name of this.traps.keys()) {
      if (this.sas.has(name)) continue;
      const conn = this.connections().find(candidate => candidate.name === name);
      if (conn === undefined || !this.trapMatches(conn, packet)) continue;
      this.up(name);
      return [];
    }
    return null;
  }

  private trapMatches(conn: IpsecConn, packet: IPv4Packet): boolean {
    const remote = TrafficSelector.parse(conn.settings.get('rightsubnet') ?? hostOf(conn, 'right'));
    if (remote === null || !remote.contains(packet.destinationIP)) return false;
    const declared = conn.settings.get('leftsubnet');
    const local = declared === undefined ? null : TrafficSelector.parse(declared);
    return local === null
      ? this.host.localAddresses().some(address => address.equals(packet.sourceIP))
      : local.contains(packet.sourceIP);
  }

  xfrmInput(packet: IPv4Packet): IPv4Packet | null | undefined {
    const engine = this.engine;
    if (engine === null) return undefined;
    const inner = engine.processInboundESP(packet);
    if (inner === null) return null;
    for (const sa of this.sas.values()) {
      for (const child of sa.children) {
        if (child.remote.contains(inner.sourceIP) && child.local.contains(inner.destinationIP)) return inner;
      }
    }
    return null;
  }

  private bypassesPolicy(packet: IPv4Packet): boolean {
    if (packet.protocol !== IP_PROTO_UDP) return false;
    const udp = packet.payload as UDPPacket | undefined;
    return udp?.sourcePort === UDP_PORT_IKE || udp?.sourcePort === UDP_PORT_IKE_NAT_T;
  }

  private receive(delivery: CharonDelivery): void {
    const engine = this.engine;
    if (engine === null) return;
    const payload = delivery.udp.payload as { type?: string } | undefined;
    if (delivery.udp.destinationPort === UDP_PORT_IKE_NAT_T && payload?.type === 'esp') {
      const espPacket = {
        sourceIP: delivery.sourceIP, destinationIP: delivery.destinationIP, protocol: 50, payload,
      } as unknown as IPv4Packet;
      engine.processInboundESP(espPacket);
      return;
    }
    engine.handleIkeDatagram(delivery.sourceIP.toString(), delivery.destinationIP.toString(), delivery.udp.payload);
  }

  private resolve(conn: IpsecConn): ResolvedConn | null {
    const version = ikeVersionOf(conn) === 'IKEv1' ? 1 : 2;
    const ikeText = conn.settings.get('ike');
    const espText = conn.settings.get('esp');
    const ike = ikeText === undefined ? [defaultStrongswanProposal('IKE')] : parseStrongswanProposals('IKE', ikeText);
    const esp = espText === undefined ? [defaultStrongswanProposal('ESP')] : parseStrongswanProposals('ESP', espText);
    if (ike === null || esp === null) return null;
    const tries = conn.settings.get('keyingtries');
    return {
      conn, version,
      ike: ike.flatMap((proposal: StrongswanProposal) => combinationsOf(proposal)),
      esp: esp.flatMap((proposal: StrongswanProposal) => combinationsOf(proposal)),
      ikeLifetime: parseDuration(conn.settings.get('ikelifetime'), DEFAULT_IKE_LIFETIME),
      lifetime: parseDuration(conn.settings.get('lifetime') ?? conn.settings.get('keylife'), DEFAULT_LIFETIME),
      margin: parseDuration(conn.settings.get('margintime') ?? conn.settings.get('rekeymargin'), DEFAULT_MARGIN),
      keyingTries: tries === '%forever' ? 0 : Number.parseInt(tries ?? '', 10) || DEFAULT_KEYINGTRIES,
    };
  }

  private program(
    engine: IPSecEngine, resolved: ResolvedConn, peer: IPAddress, psk: string | null, localId: string | null,
    eapClient?: EapClientCredentials,
  ): CryptoMapEntry {
    const name = resolved.conn.name;
    for (const policy of engine.getISAKMPPolicies().map(p => p.priority)) engine.removeISAKMPPolicy(policy);
    engine.removePreSharedKey(peer.toString());
    resolved.ike.forEach((proposal, index) => {
      const policy = engine.getOrCreateISAKMPPolicy(index + 1);
      policy.encryption = proposal.encryption.isakmp;
      policy.hash = proposal.integrity.isakmp;
      policy.group = proposal.group?.group ?? 14;
      policy.auth = 'pre-share';
      policy.lifetime = resolved.ikeLifetime;
    });
    if (psk !== null) engine.addPreSharedKey(peer.toString(), psk);
    engine.setAggressiveMode(isAggressive(resolved.conn));
    if (resolved.version === 2) {
      const proposal = engine.getOrCreateIKEv2Proposal(name);
      proposal.encryption = [...new Set(resolved.ike.map(p => p.encryption.ikev2))];
      proposal.integrity = [...new Set(resolved.ike.map(p => p.integrity.ikev2))];
      proposal.dhGroup = [...new Set(resolved.ike.map(p => p.group?.group ?? 14))];
      engine.getOrCreateIKEv2Policy(name).proposalNames = [name];
      const keyring = engine.getOrCreateIKEv2Keyring(name);
      keyring.peers.clear();
      if (psk !== null) keyring.peers.set(name, { name, address: peer.toString(), preSharedKey: psk });
      const profile = engine.getOrCreateIKEv2Profile(name);
      profile.matchIdentityRemoteAddress = peer.toString();
      profile.keyringName = name;
      profile.lifetime = resolved.ikeLifetime;
    }
    const transformSets: string[] = [];
    resolved.esp.forEach((proposal, index) => {
      const setName = `${name}-${index + 1}`;
      engine.addTransformSet(setName, [proposal.encryption.esp, proposal.integrity.esp]);
      transformSets.push(setName);
    });
    const entry = engine.getOrCreateCryptoMapEntry(`charon-${name}`, 1);
    entry.peers = [peer.toString()];
    entry.transformSets = transformSets;
    entry.saLifetimeSeconds = resolved.lifetime;
    const pfs = resolved.esp[0]?.group;
    entry.pfsGroup = pfs ? `group${pfs.group}` : undefined;
    entry.localIdentity = localId ?? undefined;
    entry.ikev2ProfileName = resolved.version === 2 ? name : undefined;
    entry.eapClient = eapClient;
    const local = resolved.conn.settings.get('leftsubnet');
    const remote = resolved.conn.settings.get('rightsubnet');
    const localTs = local === undefined ? null : TrafficSelector.parse(local);
    const remoteTs = remote === undefined ? null : TrafficSelector.parse(remote);
    entry.trafficSelectors = remoteTs === null ? undefined : {
      srcAddress: localTs?.network.toString() ?? '0.0.0.0', srcWildcard: localTs?.wildcard() ?? '255.255.255.255',
      dstAddress: remoteTs.network.toString(), dstWildcard: remoteTs.wildcard(),
      protocol: 0, srcPort: 0, dstPort: 0,
    };
    return entry;
  }

  private eapClient(
    conn: IpsecConn, required: string | null, localId: string, lines: string[], learnedServer: (id: string) => void,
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
      onRequest: (request) => this.eapRequestSeen(request, eapIdentity, serverId, secret() !== null, lines, () => {
        const first = !methodStarted;
        methodStarted = true;
        return first;
      }),
    };
  }

  private serverRefusal(
    conn: IpsecConn, cert: X509Certificate, subject: string, required: string | null, lines: string[],
  ): string | null {
    const names = signatureNamesOf(cert);
    lines.push(`received end entity cert "${subject}"`, `  using certificate "${subject}"`);
    const verdict = new CertificateVerifier({ trustAnchors: this.caCerts }).verify(cert);
    const issuer = this.caCerts.find(ca => strongswanDn(ca.subject) === strongswanDn(cert.issuer));
    if (verdict.ok === false && (issuer === undefined || verdict.reason === 'unknown' || verdict.reason === 'bad-signature')) {
      lines.push(`no issuer certificate found for "${subject}"`, `  issuer is "${strongswanDn(cert.issuer)}"`,
        `no trusted ${names.keyType} public key found for '${subject}'`);
      return 'Certificate unknown';
    }
    lines.push(`  using trusted ca certificate "${strongswanDn(issuer?.subject ?? cert.issuer)}"`);
    if (verdict.ok === false) {
      if (verdict.reason === 'expired' || verdict.reason === 'not-yet-valid') {
        lines.push(`subject certificate invalid (valid from ${wallTime(new Date(cert.notBefore))} to ${wallTime(new Date(cert.notAfter))})`);
      }
      lines.push(`no trusted ${names.keyType} public key found for '${subject}'`);
      return 'Certificate unknown';
    }
    if (loadedCharonPlugins(this.host.vfs, this.host.cpuFlags()).includes('revocation')) {
      lines.push(`checking certificate status of "${subject}"`, 'certificate status is not available');
    }
    lines.push('  reached self-signed root ca with a path length of 0', `authentication of '${subject}' with ${names.authMethod} successful`);
    if (!identityMatches(subject, required)) {
      lines.push(`constraint check failed: identity '${required === null ? '%any' : strongswanDn(required)}' required `,
        `selected peer config '${conn.name}' unacceptable: constraint checking failed`, 'no alternative config found');
      return 'Peer ID mismatch';
    }
    return null;
  }

  private eapRequestSeen(
    request: EapRequestSeen, eapIdentity: string, serverId: string, hasSecret: boolean, lines: string[], firstOfMethod: () => boolean,
  ): boolean {
    const id = `0x${hex(request.identifier, 2).toUpperCase()}`;
    if (request.eapType === 'identity') {
      lines.push(`server requested EAP_IDENTITY (id ${id}), sending '${eapIdentity}'`);
      return true;
    }
    if (request.eapType !== 'mschapv2') return false;
    if (firstOfMethod()) lines.push(`server requested EAP_MSCHAPV2 authentication (id ${id})`);
    const frame = parseMschapv2Frame(request.mschapv2Data ?? '');
    const tokens = frame === null ? [] : bytesToUtf8(frame.body).split(' ');
    const field = (prefix: string): string => tokens.filter(token => token.startsWith(prefix)).pop()?.slice(prefix.length) ?? '';
    if (frame?.opCode === OP_CHALLENGE && !hasSecret) {
      lines.push(`no EAP key found for hosts '${eapIdentity}' - '${serverId}'`, 'EAP_MSCHAPV2 method failed');
      return false;
    }
    if (frame?.opCode === OP_SUCCESS) lines.push(`EAP-MS-CHAPv2 succeeded: '${field('M=')}'`);
    if (frame?.opCode === OP_FAILURE) {
      const error = Number.parseInt(field('E='), 10);
      lines.push(`EAP-MS-CHAPv2 failed with error ${MSCHAPV2_ERROR_NAMES[error] ?? `(${error})`}: '${field('M=')}'`,
        'EAP_MSCHAPV2 method failed');
      return false;
    }
    return true;
  }

  private refusal(
    conn: IpsecConn, reason: string, psk: string | null, localId: string, egress: CharonEgress,
    remoteId: string, peer: IPAddress, xauthIdentity: string | null, xauthSecret: string | null,
  ): string[] {
    if (reason === 'No matching policy' || reason === 'No matching IKEv2 proposal' || reason === 'No matching transform') {
      return ['received NO_PROPOSAL_CHOSEN error notify'];
    }
    if (psk === null) {
      return [`no shared key found for '${localId}'[${egress.sourceIp}] - '${remoteId}'[${peer}]`,
        `no shared key found for ${egress.sourceIp} - ${peer}`];
    }
    if (reason === 'PSK mismatch') {
      return isAggressive(conn) || ikeVersionOf(conn) !== 'IKEv1'
        ? ['calculated HASH does not match HASH payload']
        : [`giving up after ${RETRANSMIT_TRIES} retransmits`];
    }
    if (reason === 'AUTHENTICATION_FAILED' && xauthIdentity !== null) {
      return xauthSecret === null
        ? [`no XAuth password found for '${xauthIdentity}' - '${remoteId}'`]
        : [`XAuth authentication of '${xauthIdentity}' (myself) failed`];
    }
    if (reason === 'AUTHENTICATION_FAILED') return ['received AUTHENTICATION_FAILED error notify'];
    if (reason === 'Peer ID mismatch') return ['received INVALID_ID_INFORMATION error notify'];
    return [];
  }

  private selectedIke(engine: IPSecEngine, resolved: ResolvedConn, peer: IPAddress): SelectedProposal {
    const v1 = engine.ikeSAFor(peer.toString());
    const v2 = engine.ikev2SAFor(peer.toString());
    const match = resolved.ike.find(proposal => (v1 !== undefined
      && proposal.encryption.isakmp === v1.encryption && proposal.integrity.isakmp === v1.hash
      && proposal.group?.group === v1.group)
      || (v2 !== undefined && proposal.encryption.ikev2 === v2.encryptionUsed
        && proposal.integrity.ikev2 === v2.integrityUsed && proposal.group?.group === v2.dhGroupUsed));
    return match ?? resolved.ike[0];
  }

  private selectedEsp(resolved: ResolvedConn, sa: IPSec_SA): SelectedProposal {
    const match = resolved.esp.find(proposal =>
      sameIpsecTransforms(sa.transforms, [proposal.encryption.esp, proposal.integrity.esp]));
    return match ?? resolved.esp[0];
  }

  private localSelector(conn: IpsecConn, virtualIp: IPAddress | null, source: IPAddress): TrafficSelector {
    const declared = conn.settings.get('leftsubnet');
    const parsed = declared === undefined ? null : TrafficSelector.parse(declared);
    if (parsed !== null) return parsed;
    return TrafficSelector.host(virtualIp ?? source);
  }

  private localAddressIn(selector: TrafficSelector): IPAddress | null {
    return this.host.localAddresses().find(address => selector.contains(address)) ?? null;
  }

  private installDns(server: IPAddress): string {
    if (this.host.vfs.exists(RESOLVCONF_EXEC)) return `installing DNS server ${server} via resolvconf`;
    const previous = this.host.vfs.readFile(RESOLV_CONF_PATH) ?? '';
    if (this.host.vfs.exists(RESOLV_CONF_PATH)) this.host.vfs.deleteFile(RESOLV_CONF_PATH);
    this.host.vfs.writeFile(RESOLV_CONF_PATH, `nameserver ${server}   # by strongSwan\n${previous}`, 0, 0, 0o022);
    return `installing DNS server ${server} to ${RESOLV_CONF_PATH}`;
  }

  private removeDns(server: IPAddress): void {
    const current = this.host.vfs.readFile(RESOLV_CONF_PATH);
    if (current == null) return;
    const marker = `nameserver ${server}   # by strongSwan`;
    const kept = current.split('\n').filter(line => !line.startsWith(marker)).join('\n');
    this.host.vfs.deleteFile(RESOLV_CONF_PATH);
    this.host.vfs.writeFile(RESOLV_CONF_PATH, kept, 0, 0, 0o022);
  }

  private release(sa: IkeSa): void {
    if (this.sas.get(sa.name) !== sa) return;
    this.sas.delete(sa.name);
    for (const child of sa.children) {
      if (child.routeSource !== null) this.host.removeRoute(ROUTING_TABLE, child.remote.network, child.remote.mask);
    }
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
        + `${[...this.sas.values()].reduce((total, sa) => total + 1 + sa.children.length, 0)}`,
      `  loaded plugins: charon ${loadedCharonPlugins(this.host.vfs, this.host.cpuFlags()).join(' ')}`,
      'Listening IP addresses:',
    ];
    const virtual = new Set([...this.sas.values()].flatMap(sa => sa.virtualIp === null ? [] : [sa.virtualIp.toString()]));
    for (const address of this.host.localAddresses()) {
      if (!virtual.has(address.toString())) lines.push(`  ${address}`);
    }
    lines.push('Connections:');
    for (const conn of this.connections()) {
      if (name !== undefined && conn.name !== name) continue;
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
      const identity = round.identity === null ? '' : ` [${round.identity}]`;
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
      return `${pad12(conn.name)}:   ${label}${identity} uses ${method}`;
    });
    lines.push(...authLines('left'), ...authLines('right'));
    const local = conn.settings.get('leftsubnet') ?? 'dynamic';
    const remote = conn.settings.get('rightsubnet') ?? 'dynamic';
    const mode = (conn.settings.get('type') ?? 'tunnel').toUpperCase();
    lines.push(`${pad12(conn.name)}:   child:  ${local} === ${remote} ${mode}`
      + `${dpd ? `, dpdaction=${conn.settings.get('dpdaction')}` : ''}`);
    return lines;
  }

  private ikeSaLines(sa: IkeSa, all: boolean): string[] {
    const now = simulationNowMs();
    const head = `${pad12(`${sa.name}[${sa.uniqueId}]`)}: ESTABLISHED ${timeDelta((now - sa.establishedAt) / 1000)} ago,`
      + ` ${sa.localHost}[${sa.localId}]...${sa.peer}[${sa.remoteId}]`;
    const lines = [head];
    if (all) {
      const label = sa.localRounds.map(round => round.authClass).join('+');
      lines.push(`${pad12(`${sa.name}[${sa.uniqueId}]`)}: IKEv${sa.version} SPIs: ${sa.spiI}_i* ${sa.spiR}_r,`
        + ` ${label} reauthentication in ${timeDelta((sa.reauthAt - now) / 1000)}`);
      lines.push(`${pad12(`${sa.name}[${sa.uniqueId}]`)}: IKE proposal: ${formatStrongswanProposal(sa.proposal).slice(4)}`);
    }
    const engine = this.engine;
    for (const child of sa.children) {
      const ipsec = engine?.getIPSecSAs(sa.peer.toString())[0];
      const label = pad12(`${child.name}{${child.uniqueId}}`);
      lines.push(`${label}:  INSTALLED, TUNNEL, reqid ${child.reqid}, ESP${ipsec?.natT ? ' in UDP' : ''} SPIs:`
        + ` ${hex(ipsec?.spiIn ?? 0, 8)}_i ${hex(ipsec?.spiOut ?? 0, 8)}_o`);
      if (all) {
        const usage = (bytes: number, packets: number, last: number | null): string => (last === null ? `${bytes}`
          : `${bytes} (${packets} pkt${packets === 1 ? '' : 's'}, ${Math.trunc((now - last) / 1000)}s ago)`);
        const bytesIn = ipsec?.bytesDecaps ?? 0;
        const bytesOut = ipsec?.bytesEncaps ?? 0;
        const lastActivity = ipsec?.lastActivityMs ?? null;
        const rekey = child.rekeyAt <= now ? 'active' : `in ${timeDelta((child.rekeyAt - now) / 1000)}`;
        lines.push(`${label}:  ${childAlgorithmsText(child.proposal)}, ${usage(bytesIn, ipsec?.pktsDecaps ?? 0,
          bytesIn > 0 ? lastActivity : null)} bytes_i, ${usage(bytesOut, ipsec?.pktsEncaps ?? 0,
          bytesOut > 0 ? lastActivity : null)} bytes_o, rekeying ${rekey}`);
      }
      lines.push(`${label}:   ${child.local} === ${child.remote}`);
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
      sendUdp: (destination, port, payload) => host.sendUdp(destination, port, payload),
    });
  }
}
