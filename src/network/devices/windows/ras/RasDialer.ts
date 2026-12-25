import { IPAddress, SubnetMask, UDP_PORT_IKE, UDP_PORT_IKE_NAT_T } from '../../../core/types';
import type { IPv4Packet, UDPPacket } from '../../../core/types';
import type { IEventBus } from '@/events/EventBus';
import type { IScheduler } from '@/events/Scheduler';
import { IPSecEngine } from '../../../ipsec/IPSecEngine';
import { ipsecEngineHostFor } from '../../../ipsec/IpsecEngineHost';
import type { CryptoMapEntry, EapClientCredentials } from '../../../ipsec/IPSecTypes';
import { CertificateVerifier } from '../../../pki/CertificateVerifier';
import type { X509Certificate } from '../../../pki/X509Certificate';
import type { VpnIpsecPolicy, VpnPhonebookEntry } from '../vpnPhonebook';
import {
  ERROR_AUTHENTICATION_FAILURE, ERROR_IPSEC_IKE_AUTH_FAIL, ERROR_IPSEC_IKE_POLICY_MATCH, ERROR_VPN_TIMEOUT,
} from '../RasMessages';

const NAT_KEEPALIVE_SECONDS = 20;

export interface RasEgress {
  readonly sourceIp: IPAddress;
  readonly interfaceName: string;
  readonly nextHopIP: IPAddress;
}

export interface RasDelivery {
  readonly sourceIP: IPAddress;
  readonly destinationIP: IPAddress;
  readonly udp: UDPPacket;
}

export interface RasHost {
  readonly id: string;
  readonly name: string;
  hostname(): string;
  bus(): IEventBus;
  scheduler(): IScheduler;
  localAddresses(): IPAddress[];
  egressFor(destination: IPAddress): RasEgress | null;
  interfaceAddress(iface: string): IPAddress | null;
  interfaceDown(iface: string): boolean;
  interfaceMtu(iface: string): number | undefined;
  bindUdp(port: number, listener: (delivery: RasDelivery) => void): boolean;
  sendUdp(destination: IPAddress, port: number, payload: unknown, destinationPort?: number): boolean;
  trustedRoots(): readonly X509Certificate[];
  attachAdapter(
    connection: string, address: IPAddress, dnsServers: readonly IPAddress[], transmit: (packet: IPv4Packet) => void,
  ): string;
  detachAdapter(adapter: string): void;
  deliver(adapter: string, packet: IPv4Packet): void;
  sendOuter(packet: IPv4Packet): void;
  addRoute(network: IPAddress, mask: SubnetMask, iface: string, nextHop: IPAddress | null, metric: number): void;
  removeRoute(network: IPAddress, mask: SubnetMask, iface: string): void;
  connectionDropped(connection: string): void;
}

export type RasDialPhase = 'connecting' | 'verifying';

export type RasDialOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: number; readonly phase: RasDialPhase };

interface RasRoute {
  readonly network: IPAddress;
  readonly mask: SubnetMask;
  readonly iface: string;
}

interface RasConnection {
  readonly name: string;
  readonly peer: IPAddress;
  readonly egress: RasEgress;
  readonly adapter: string;
  readonly address: IPAddress;
  readonly entry: CryptoMapEntry;
  readonly routes: readonly RasRoute[];
}

const IKEV2_ENCRYPTION: Readonly<Record<VpnIpsecPolicy['encryptionMethod'], string>> = Object.freeze({
  DES: 'des', DES3: '3des', AES128: 'aes-cbc-128', AES192: 'aes-cbc-192', AES256: 'aes-cbc-256',
  GCMAES128: 'aes-gcm-128', GCMAES256: 'aes-gcm-256',
});

const IKEV2_INTEGRITY: Readonly<Record<VpnIpsecPolicy['integrityCheckMethod'], string>> = Object.freeze({
  MD5: 'md5', SHA1: 'sha1', SHA256: 'sha256', SHA384: 'sha384',
});

const DH_GROUP: Readonly<Record<VpnIpsecPolicy['dhGroup'], number | null>> = Object.freeze({
  None: null, Group1: 1, Group2: 2, Group14: 14, ECP256: 19, ECP384: 20, Group24: 24,
});

const PFS_GROUP: Readonly<Record<Exclude<VpnIpsecPolicy['pfsGroup'], 'PFSMM'>, number | null>> = Object.freeze({
  None: null, PFS1: 1, PFS2: 2, PFS2048: 14, ECP256: 19, ECP384: 20, PFS24: 24,
});

const ESP_CIPHER: Readonly<Record<VpnIpsecPolicy['cipherTransformConstants'], string>> = Object.freeze({
  DES: 'esp-des', DES3: 'esp-3des', AES128: 'esp-aes', AES192: 'esp-aes-192', AES256: 'esp-aes-256',
  GCMAES128: 'esp-gcm', GCMAES192: 'esp-gcm-192', GCMAES256: 'esp-gcm-256', None: 'esp-null',
});

const ESP_AUTHENTICATION: Readonly<Record<VpnIpsecPolicy['authenticationTransformConstants'], string | null>> = Object.freeze({
  MD596: 'esp-md5-hmac', SHA196: 'esp-sha-hmac', SHA256128: 'esp-sha256-hmac',
  GCMAES128: null, GCMAES192: null, GCMAES256: null, None: null,
});

export const WINDOWS_IKEV2_DEFAULT_POLICY: VpnIpsecPolicy = Object.freeze({
  authenticationTransformConstants: 'SHA196',
  cipherTransformConstants: 'DES3',
  dhGroup: 'Group2',
  encryptionMethod: 'DES3',
  integrityCheckMethod: 'SHA1',
  pfsGroup: 'None',
});

const IKE_PROPOSAL_REFUSALS: ReadonlySet<string> = new Set(['No matching policy', 'No matching IKEv2 proposal']);
const CHILD_PROPOSAL_REFUSALS: ReadonlySet<string> = new Set(['No matching transform', 'TS_UNACCEPTABLE']);
const UNANSWERED = 'IKE negotiation failed';
const FULL_TUNNEL_METRIC = 0;
const SERVER_ROUTE_METRIC = 1;
const ANY = new IPAddress('0.0.0.0');
const HOST_MASK = SubnetMask.fromCIDR(32);
const ANY_MASK = SubnetMask.fromCIDR(0);

function mapName(connection: string): string {
  return `ras-${connection.toLowerCase()}`;
}

export class RasDialer {
  private engine: IPSecEngine | null = null;
  private readonly connections = new Map<string, RasConnection>();

  constructor(private readonly host: RasHost) {}

  connectedNames(): string[] {
    return [...this.connections.values()].map((connection) => connection.name);
  }

  dial(phonebook: VpnPhonebookEntry, serverName: string, server: IPAddress, user: string, password: string): RasDialOutcome {
    const engine = this.ensureEngine();
    const key = phonebook.name.toLowerCase();
    if (this.connections.has(key)) this.hangUp(phonebook.name);
    const egress = this.host.egressFor(server);
    if (egress === null) return { ok: false, error: ERROR_VPN_TIMEOUT, phase: 'connecting' };
    const peer = server.toString();
    const entry = this.program(engine, phonebook, peer, {
      identity: user, password,
      verifyServer: (certificate) => this.serverRefusal(certificate as X509Certificate, serverName),
    });
    engine.forgetConfigRequestFor(peer);
    engine.requestConfigFor(peer, { wantAddress: true });
    engine.initiateTunnel(peer, entry, egress.interfaceName);
    const sa = engine.getIPSecSAs(peer)[0];
    if (!engine.hasIkeSA(peer) || sa === undefined) {
      const refusal = this.refusal(engine.ikeFailureReason(peer), engine.hasIkeSA(peer));
      engine.clearSAsForPeer(peer, 'manual');
      return refusal;
    }
    const reply = engine.configReplyFor(peer);
    const address = reply === undefined ? null : IPAddress.tryParse(reply.address);
    if (address === null) {
      engine.clearSAsForPeer(peer, 'manual');
      return { ok: false, error: ERROR_IPSEC_IKE_POLICY_MATCH, phase: 'verifying' };
    }
    const dnsServers = (reply?.dnsServers ?? []).flatMap(text => {
      const parsed = IPAddress.tryParse(text);
      return parsed === null ? [] : [parsed];
    });
    const adapter = this.host.attachAdapter(phonebook.name, address, dnsServers, (packet) => {
      for (const outer of engine.processOutbound(packet, egress.interfaceName, entry) ?? []) this.host.sendOuter(outer);
    });
    const routes = this.installRoutes(phonebook, server, egress, adapter);
    this.connections.set(key, { name: phonebook.name, peer: server, egress, adapter, address, entry, routes });
    return { ok: true };
  }

  hangUp(connection: string): boolean {
    const current = this.connections.get(connection.toLowerCase());
    if (current === undefined) return false;
    this.engine?.clearSAsForPeer(current.peer.toString(), 'manual');
    this.release(current);
    return true;
  }

  xfrmInput(packet: IPv4Packet): null | undefined {
    const engine = this.engine;
    if (engine === null) return undefined;
    const inner = engine.processInboundESP(packet);
    if (inner !== null) this.deliver(inner);
    return null;
  }

  private deliver(inner: IPv4Packet): void {
    for (const connection of this.connections.values()) {
      if (connection.address.equals(inner.destinationIP)) {
        this.host.deliver(connection.adapter, inner);
        return;
      }
    }
  }

  private ensureEngine(): IPSecEngine {
    if (this.engine !== null) return this.engine;
    const host = this.host;
    const engine = new IPSecEngine(ipsecEngineHostFor({
      id: host.id,
      name: host.name,
      hostname: () => host.hostname(),
      localAddresses: () => host.localAddresses(),
      interfaceAddress: (iface) => host.interfaceAddress(iface),
      interfaceDown: (iface) => host.interfaceDown(iface),
      interfaceMtu: (iface) => host.interfaceMtu(iface),
      egressInterfaceFor: (destination) => host.egressFor(destination)?.interfaceName,
      sendUdp: (destination, port, payload, destinationPort) => host.sendUdp(destination, port, payload, destinationPort),
    }));
    engine.setIdleNatKeepalive(NAT_KEEPALIVE_SECONDS);
    engine.setEventBus(host.bus());
    engine.setScheduler(host.scheduler());
    engine.start();
    host.bindUdp(UDP_PORT_IKE, (delivery) => this.receive(engine, delivery));
    host.bindUdp(UDP_PORT_IKE_NAT_T, (delivery) => this.receive(engine, delivery));
    host.bus().subscribe('ipsec.sa.deleted', (event) => {
      if (event.payload.deviceId !== host.id || event.payload.reason === 'manual' || event.payload.reason === 'replaced') return;
      for (const connection of [...this.connections.values()]) {
        if (connection.peer.toString() === event.payload.peerIp) this.release(connection);
      }
    });
    this.engine = engine;
    return engine;
  }

  private receive(engine: IPSecEngine, delivery: RasDelivery): void {
    const payload = delivery.udp.payload as { type?: string } | undefined;
    if (delivery.udp.destinationPort === UDP_PORT_IKE_NAT_T && payload?.type === 'esp') {
      const inner = engine.processInboundESP({
        sourceIP: delivery.sourceIP, destinationIP: delivery.destinationIP, protocol: 50, payload,
      } as unknown as IPv4Packet);
      if (inner !== null) this.deliver(inner);
      return;
    }
    engine.handleIkeDatagram(delivery.sourceIP.toString(), delivery.destinationIP.toString(), delivery.udp.payload, delivery.udp.sourcePort);
  }

  private program(
    engine: IPSecEngine, phonebook: VpnPhonebookEntry, peer: string, credentials: EapClientCredentials,
  ): CryptoMapEntry {
    const policy = phonebook.ipsecPolicy ?? WINDOWS_IKEV2_DEFAULT_POLICY;
    const name = mapName(phonebook.name);
    const ikeGroup = DH_GROUP[policy.dhGroup];
    const proposal = engine.getOrCreateIKEv2Proposal(name);
    proposal.encryption = [IKEV2_ENCRYPTION[policy.encryptionMethod]];
    proposal.integrity = [IKEV2_INTEGRITY[policy.integrityCheckMethod]];
    proposal.dhGroup = ikeGroup === null ? [] : [ikeGroup];
    engine.getOrCreateIKEv2Policy(name).proposalNames = [name];
    const keyring = engine.getOrCreateIKEv2Keyring(name);
    keyring.peers.clear();
    const profile = engine.getOrCreateIKEv2Profile(name);
    profile.matchIdentityRemoteAddress = peer;
    profile.keyringName = name;
    const authentication = ESP_AUTHENTICATION[policy.authenticationTransformConstants];
    engine.addTransformSet(name, [ESP_CIPHER[policy.cipherTransformConstants], ...(authentication === null ? [] : [authentication])]);
    const entry = engine.getOrCreateCryptoMapEntry(name, 1);
    entry.peers = [peer];
    entry.transformSets = [name];
    const pfs = policy.pfsGroup === 'PFSMM' ? ikeGroup : PFS_GROUP[policy.pfsGroup];
    entry.pfsGroup = pfs === null ? undefined : `group${pfs}`;
    entry.ikev2ProfileName = name;
    entry.eapClient = credentials;
    return entry;
  }

  private serverRefusal(certificate: X509Certificate, serverAddress: string): string | null {
    const verdict = new CertificateVerifier({ trustAnchors: this.host.trustedRoots() }).verify(certificate, serverAddress);
    return verdict.ok ? null : `Certificate ${verdict.reason}`;
  }

  private refusal(reason: string | undefined, ikeUp: boolean): RasDialOutcome {
    if (reason === undefined || reason === UNANSWERED) {
      return ikeUp
        ? { ok: false, error: ERROR_IPSEC_IKE_POLICY_MATCH, phase: 'verifying' }
        : { ok: false, error: ERROR_VPN_TIMEOUT, phase: 'connecting' };
    }
    if (IKE_PROPOSAL_REFUSALS.has(reason)) return { ok: false, error: ERROR_IPSEC_IKE_POLICY_MATCH, phase: 'connecting' };
    if (CHILD_PROPOSAL_REFUSALS.has(reason)) return { ok: false, error: ERROR_IPSEC_IKE_POLICY_MATCH, phase: 'verifying' };
    if (reason === 'AUTHENTICATION_FAILED') return { ok: false, error: ERROR_AUTHENTICATION_FAILURE, phase: 'verifying' };
    return { ok: false, error: ERROR_IPSEC_IKE_AUTH_FAIL, phase: 'verifying' };
  }

  private installRoutes(phonebook: VpnPhonebookEntry, server: IPAddress, egress: RasEgress, adapter: string): RasRoute[] {
    const routes: RasRoute[] = [];
    const add = (network: IPAddress, mask: SubnetMask, iface: string, nextHop: IPAddress | null, metric: number): void => {
      this.host.addRoute(network, mask, iface, nextHop, metric);
      routes.push({ network, mask, iface });
    };
    add(server, HOST_MASK, egress.interfaceName, egress.nextHopIP, SERVER_ROUTE_METRIC);
    if (!phonebook.splitTunneling) add(ANY, ANY_MASK, adapter, null, FULL_TUNNEL_METRIC);
    for (const route of phonebook.routes) {
      if (route.destination.family !== 'IPv4') continue;
      const mask = SubnetMask.fromCIDR(route.destination.prefixLength);
      const [network] = route.destination.text.split('/');
      add(new IPAddress(network).networkAddress(mask), mask, adapter, null, route.routeMetric);
    }
    return routes;
  }

  private release(connection: RasConnection): void {
    if (this.connections.get(connection.name.toLowerCase()) !== connection) return;
    this.connections.delete(connection.name.toLowerCase());
    for (const route of connection.routes) this.host.removeRoute(route.network, route.mask, route.iface);
    this.host.detachAdapter(connection.adapter);
    this.host.connectionDropped(connection.name);
  }

}
