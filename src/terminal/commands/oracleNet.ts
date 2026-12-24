/**
 * oracleNet — client side of Oracle Net (TNS) for the simulated network.
 *
 * Until now, `sqlplus user/pass@X` stripped the connect identifier and
 * always landed on the LOCAL instance, whatever X said — a DB client on
 * one machine could never reach a database on another, and a wrong
 * service name connected anyway. This module gives the terminal tools a
 * real client-side resolution pipeline, mirroring a real sqlplus client:
 *
 *   1. parse the connect identifier — EZConnect (`//host[:port]/service`,
 *      `host:port/service`) or a tnsnames.ora alias read from the LOCAL
 *      device's $ORACLE_HOME/network/admin/tnsnames.ora (editing that
 *      file really changes resolution);
 *   2. locate the target host on the simulated network with the same
 *      lookup the SSH client uses (IP, then hostname);
 *   3. walk the real Oracle error ladder: ORA-12154 (alias unknown),
 *      ORA-12545 (no such host), ORA-12170 (host down), ORA-12541
 *      (no listener / nothing listens on 1521), then delegate to the
 *      target listener's own attemptConnect for ORA-12514 / ORA-12528.
 *
 * The resolved handle is the target's OracleDatabase — a SQL*Plus session
 * can then bind to a REMOTE database across the topology.
 */

import type { TcpStack } from '@/network/tcp/TcpStack';
import type { Equipment } from '@/network/equipment/Equipment';
import type { HostCapableDevice } from '@/network';
import type { ClientProgram } from '@/network/equipment/HostCapabilities';
import type { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { ORACLE_CONFIG, ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { readNativeServicesOffer } from '@/network/oracle-net/native/NativeServiceOffer';
import { secureOracleNetTransport } from '@/network/oracle-net/OracleNetTls';
import type { ClientFiles } from '@/database/oracle/commands/ClientFiles';
import { credentialFor } from '@/network/oracle-net/mkstore';
import { AUTO_LOGIN_FILE, parseWallet } from '@/network/oracle-net/OracleWallet';
import { findEquipmentByIp } from '@/shell/hostResolution';
import { isPathReachable } from '@/network/devices/linux/network/HostLookup';
import { IPAddress } from '@/network/core/types';
import { PortNumber } from '@/network/core/ports/PortNumber';
import {
  OracleNetClient, type OracleNetSession, type OracleNetTransport,
  type OracleNetTransportSocket,
} from '@/network/oracle-net/OracleNetClient';
import {
  findBalancedGroups, readConnectAddresses, readKeyword, readRequestedService,
} from '@/network/oracle-net/wire/ConnectDescriptor';
import { netParameter } from '@/network/oracle-net/NetParameterFile';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { identifyOverOracleNet } from '@/network/oracle-net/OracleNetSqlClient';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

const ORACLE_TCPS_DEFAULT_PORT = 2484;

export type TnsProtocol = 'tcp' | 'tcps';

export interface TnsDescriptor {
  host: string;
  port: number;
  service: string;
  protocol?: TnsProtocol;
  /** The alias the descriptor came from, when not EZConnect. */
  alias?: string;
  text?: string;
  /**
   * A full `(DESCRIPTION=...(ADDRESS_LIST=(ADDRESS=...)(ADDRESS=...))...)`
   * carries more than one address to try in order (TAF's ADDRESS_LIST
   * failover) — `host`/`port` above are always the FIRST address, kept
   * for every caller that only cares about a single target. `resolveOracleConnectTarget`
   * walks the full list when present.
   */
  addressList?: { host: string; port: number }[];
  /** `(FAILOVER=ON)` and/or a `FAILOVER_MODE` clause under CONNECT_DATA. */
  failoverEnabled?: boolean;
}

export type TnsResolution =
  | {
      ok: true; db: OracleDatabase; remote: boolean; descriptor: TnsDescriptor;
      session?: OracleNetSession;
    }
  | { ok: false; error: string };

/**
 * Parse a connect identifier into host/port/service. EZConnect forms are
 * handled inline; a bare word is looked up in the local tnsnames.ora.
 * Returns null when the alias cannot be resolved (→ ORA-12154).
 */
export function parseConnectIdentifier(
  localDevice: HostCapableDevice,
  identifier: string,
): TnsDescriptor | null {
  const id = identifier.trim();
  // Full TNS descriptor: (DESCRIPTION=(ADDRESS_LIST=...)(CONNECT_DATA=...)),
  // the form ADDRESS_LIST/TAF connect strings use.
  if (id.startsWith('(')) {
    return parseTnsDescription(id);
  }
  // EZConnect: [tcp[s]:]//host[:port]/service  or  host[:port]/service
  const protocolMatch = /^(tcps?):\/\//i.exec(id);
  const protocol: TnsProtocol = protocolMatch?.[1].toLowerCase() === 'tcps' ? 'tcps' : 'tcp';
  const ez = id.replace(/^(tcps?:)?\/\//i, '');
  const methods = namingMethods(clientConfigFile(localDevice, 'sqlnet.ora'));
  if ((ez.includes('/') || ez.includes(':')) && !namesHostsDirectly(methods)) return null;
  if (ez.includes('/') || ez.includes(':')) {
    const [addr, service] = splitOnce(ez, '/');
    const [host, portStr] = splitOnce(addr, ':');
    if (!host) return null;
    return {
      host,
      port: portStr ? Number.parseInt(portStr, 10) : protocol === 'tcps' ? ORACLE_TCPS_DEFAULT_PORT : ORACLE_CONFIG.PORT,
      service: service || ORACLE_CONFIG.SID,
      protocol,
    };
  }
  return methods.includes('TNSNAMES') ? lookupTnsAlias(localDevice, id) : null;
}

/**
 * Parses the classic Oracle Net `(DESCRIPTION=(...)...)` keyword-value
 * grammar — the nested-parens format used both in tnsnames.ora entries
 * (see `lookupTnsAlias` below, which extracts HOST/PORT/SERVICE_NAME/SID
 * the same textual way) and in a literal connect-string like
 * `sqlplus user/pass@(DESCRIPTION=(FAILOVER=ON)(ADDRESS_LIST=...))`.
 * Only the keys this client acts on are extracted (ADDRESS HOST/PORT in
 * order, CONNECT_DATA SERVICE_NAME/SID, FAILOVER/FAILOVER_MODE presence)
 * — every other real TNS keyword (SDU, RECV_BUF_SIZE, LOAD_BALANCE, …) is
 * silently ignored rather than rejected, matching this module's existing
 * EZConnect parser's own scope.
 */
function parseTnsDescription(text: string): TnsDescriptor | null {
  const addresses = readConnectAddresses(text);
  if (addresses.length === 0) return null;
  const failoverEnabled = /\(\s*FAILOVER\s*=\s*ON\s*\)/i.test(text) || /FAILOVER_MODE/i.test(text);
  return {
    host: addresses[0].host,
    port: addresses[0].port,
    service: readRequestedService(text) ?? ORACLE_CONFIG.SID,
    addressList: addresses.map((a) => ({ ...a })),
    failoverEnabled,
    protocol: /^tcps$/i.test(readKeyword(text, 'PROTOCOL') ?? '') ? 'tcps' : 'tcp',
  };
}

function splitOnce(s: string, sep: string): [string, string] {
  const i = s.indexOf(sep);
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)];
}

export interface NetAdministrationFile {
  readonly path: string;
  readonly content: string;
}

type ClientEnvironment = Readonly<Record<string, string>>;

function clientEnvironment(device: HostCapableDevice, session?: LinuxShellSession): ClientEnvironment | undefined {
  return (device as unknown as { oracleClientEnvironment?: (session?: LinuxShellSession) => ClientEnvironment }).oracleClientEnvironment?.(session);
}

export function readsNetMessageFile(device: HostCapableDevice, session?: LinuxShellSession): boolean {
  const environment = clientEnvironment(device, session);
  return environment === undefined || (environment.ORACLE_HOME ?? '').replace(/\/+$/, '') === ORACLE_CONFIG.HOME;
}

export function netAdministrationFile(localDevice: HostCapableDevice, name: string, session?: LinuxShellSession): NetAdministrationFile | null {
  const windowsClient = localDevice as unknown as { oracleClientFile?: (name: string) => NetAdministrationFile | null };
  if (windowsClient.oracleClientFile !== undefined) return windowsClient.oracleClientFile(name);
  const environment = clientEnvironment(localDevice, session);
  const home = environment === undefined ? ORACLE_CONFIG.HOME : environment.ORACLE_HOME ?? '';
  const directories = [environment?.TNS_ADMIN ?? '', home === '' ? '' : `${home}/network/admin`].filter((directory) => directory !== '');
  for (const directory of directories) {
    const path = `${directory}/${name}`;
    const content = localDevice.readFileForEditor?.(path) ?? null;
    if (content !== null) return { path, content };
  }
  return null;
}

function clientConfigFile(localDevice: HostCapableDevice, name: string): string | null {
  return netAdministrationFile(localDevice, name)?.content ?? null;
}

export type NamingMethod = 'TNSNAMES' | 'EZCONNECT' | 'HOSTNAME';

const NAMING_METHODS: readonly NamingMethod[] = ['TNSNAMES', 'EZCONNECT', 'HOSTNAME'];

export function namingMethods(sqlnet: string | null): readonly NamingMethod[] {
  const path = sqlnet === null ? undefined : netParameter(sqlnet, 'NAMES.DIRECTORY_PATH')?.value.toUpperCase();
  if (path === undefined) return ['TNSNAMES', 'HOSTNAME'];
  const listed = path.replace(/[()\s]/g, '').split(',');
  return NAMING_METHODS.filter((method) => listed.includes(method));
}

function namesHostsDirectly(methods: readonly NamingMethod[]): boolean {
  return methods.includes('EZCONNECT') || methods.includes('HOSTNAME');
}

function lookupTnsAlias(localDevice: HostCapableDevice, alias: string): TnsDescriptor | null {
  const content = clientConfigFile(localDevice, 'tnsnames.ora');
  const entry = content === null ? undefined : netParameter(content, alias);
  const descriptor = entry === undefined ? null : parseTnsDescription(entry.value);
  return descriptor === null || entry === undefined ? null : { ...descriptor, alias: alias.toUpperCase(), text: entry.value };
}

/** First configured IPv4 of a device, as a dotted string, if any. */
export function primaryIpv4(dev: unknown): string | undefined {
  const ports = (dev as { getPorts?: () => Array<{ getIPAddress: () => { toString(): string } | null }> } | null | undefined)?.getPorts?.();
  if (!ports) return undefined;
  for (const p of ports) {
    const ip = p.getIPAddress?.();
    if (ip) return ip.toString();
  }
  return undefined;
}

/** Is this address one of the local device's own identities? */
function resolveClientHost(localDevice: HostCapableDevice, host: string): string | null {
  const literal = IPAddress.tryParse(host);
  if (literal !== null) return literal.toString();
  const resolver = localDevice as unknown as { resolveHostnameSync?: (name: string) => IPAddress | null };
  return resolver.resolveHostnameSync?.(host)?.toString() ?? null;
}

export function isLocalAddress(localDevice: HostCapableDevice, host: string): boolean {
  const h = host.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0') return true;
  const hostname = (localDevice as unknown as { getHostname?: () => string }).getHostname?.();
  if (hostname && hostname.toLowerCase() === h) return true;
  const ports = (localDevice as unknown as {
    ports?: Map<string, { getIPAddress: () => { toString(): string } | null }>;
  }).ports;
  if (ports) {
    for (const p of ports.values()) {
      if (p.getIPAddress?.()?.toString() === host) return true;
    }
  }
  return false;
}

/** Resolve exactly one host/port/service against the topology — the
 *  single-address body `resolveOracleConnectTarget` used to run inline;
 *  factored out so an ADDRESS_LIST can retry it per address. */
const WIRE_ERRORS: Readonly<Record<string, string>> = Object.freeze({
  refused: ORACLE_ERRORS.ORA_12541,
  prohibited: ORACLE_ERRORS.ORA_12541,
  timeout: 'ORA-12170: TNS:Connect timeout occurred',
  unreachable: 'ORA-12170: TNS:Connect timeout occurred',
  'host-unreachable': 'ORA-12545: Connect failed because target host or object does not exist',
});

function tnsWireVerdict(
  localDevice: HostCapableDevice,
  dst: string | undefined,
  port: number,
): string | null {
  const dialer = localDevice as unknown as {
    tcpConnectOutcome?: (ip: IPAddress, port: number) => string;
  };
  if (typeof dialer.tcpConnectOutcome !== 'function') return null;
  if (!dst) return null;

  const outcome = dialer.tcpConnectOutcome(new IPAddress(dst), port);
  return outcome === 'open' ? null : (WIRE_ERRORS[outcome] ?? null);
}

function resolveByDialing(
  localDevice: HostCapableDevice,
  host: string,
  port: number,
  service: string,
  getDb: (deviceId: string) => OracleDatabase,
  protocol: TnsProtocol,
  client: ClientProgram | null,
): { ok: true; db: OracleDatabase; remote: boolean; session?: OracleNetSession }
  | { ok: false; error: string } {
  const unknownHost = { ok: false as const, error: 'ORA-12545: Connect failed because target host or object does not exist' };
  const dialed = openOracleNetSession(localDevice, host, port, service, protocol, client);
  if (dialed.ok === false) return { ok: false, error: dialed.error };
  const peer = identifyOverOracleNet(dialed.session);
  const answering = peer ? EquipmentRegistry.getInstance().getById(peer.deviceId) : null;
  if (!answering) {
    dialed.session.close();
    return unknownHost;
  }
  return { ok: true, db: getDb(answering.getId()), remote: true, session: dialed.session };
}

const LOOPBACK_ADDRESS = '127.0.0.1';

const localAddressOf = (localDevice: HostCapableDevice, host: string): string => resolveClientHost(localDevice, host) ?? LOOPBACK_ADDRESS;

function resolveOneAddress(
  localDevice: HostCapableDevice,
  host: string,
  port: number,
  service: string,
  getDb: (deviceId: string) => OracleDatabase,
  protocol: TnsProtocol,
  client: ClientProgram | null,
): { ok: true; db: OracleDatabase; remote: boolean; session?: OracleNetSession }
  | { ok: false; error: string } {
  let target: Equipment | HostCapableDevice = localDevice;
  let remote = false;
  if (!isLocalAddress(localDevice, host)) {
    const address = resolveClientHost(localDevice, host);
    if (address === null) {
      return { ok: false, error: ORACLE_ERRORS.ORA_12545 };
    }
    host = address;
    const found = findEquipmentByIp(host);
    if (!found) {
      return resolveByDialing(localDevice, host, port, service, getDb, protocol, client);
    }
    const isOn = (found as unknown as { getIsPoweredOn?: () => boolean }).getIsPoweredOn?.() ?? true;
    if (!isOn) {
      return { ok: false, error: 'ORA-12170: TNS:Connect timeout occurred' };
    }
    target = found;
    remote = true;
  }

  // Only Linux servers carry an Oracle home in this simulator — anything
  // else simply has nothing listening on the TNS port.
  if (target.getType() !== 'linux-server' && remote) {
    return { ok: false, error: ORACLE_ERRORS.ORA_12541 };
  }

  // The SYN to the listener crosses the target host's INPUT firewall
  // before any TNS negotiation. A blocked TCP 1521 must therefore look
  // exactly as it does on a real host: a DROP silently swallows the SYN
  // (client times out → ORA-12170), a REJECT actively refuses it
  // (indistinguishable from no listener → ORA-12541). Local bequest
  // connections never traverse the network, so they are exempt.
  if (remote) {
    const dstIP = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ? host : (primaryIpv4(target) ?? host);
    const srcIP = primaryIpv4(localDevice) ?? '0.0.0.0';

    // A cabled path that stops answering (an interface taken down, a
    // cable pulled) must fail the same way a real client's SYN would
    // time out — this is what lets a RAC client actually notice node1
    // disappearing instead of the connect identifier resolving forever.
    if (!isPathReachable(srcIP, dstIP, localDevice)) {
      return { ok: false, error: 'ORA-12170: TNS:Connect timeout occurred' };
    }

    const fwHost = target as unknown as {
      firewallAcceptsInboundTcp?: (srcIP: string, dstIP: string, dstPort: number) => 'accept' | 'drop' | 'reject';
    };
    if (typeof fwHost.firewallAcceptsInboundTcp === 'function') {
      const verdict = fwHost.firewallAcceptsInboundTcp(srcIP, dstIP, port);
      if (verdict === 'drop') {
        return { ok: false, error: 'ORA-12170: TNS:Connect timeout occurred' };
      }
      if (verdict === 'reject') {
        return { ok: false, error: ORACLE_ERRORS.ORA_12541 };
      }
    }
  }

  const db = getDb(target.getId());
  if (db.instance.listenerServing(port, protocol) === null) {
    return { ok: false, error: ORACLE_ERRORS.ORA_12541 };
  }
  const dstIp = !remote ? localAddressOf(localDevice, host) : /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ? host : (primaryIpv4(target) ?? host);
  const handshake = openOracleNetSession(localDevice, dstIp, port, service, protocol, client);
  if (handshake.ok === false) {
    return { ok: false, error: handshake.error };
  }
  return { ok: true, db, remote, session: handshake.session };
}

export type StoredLogon = { readonly username: string; readonly password: string } | { readonly error: string };

export function storedLogonFor(localDevice: HostCapableDevice, connectString: string): StoredLogon | null {
  const sqlnet = clientConfigFile(localDevice, 'sqlnet.ora') ?? '';
  const location = netParameter(sqlnet, 'WALLET_LOCATION')?.value;
  if (location === undefined || netParameter(sqlnet, 'SQLNET.WALLET_OVERRIDE')?.value.toUpperCase() !== 'TRUE') return null;
  const directory = /DIRECTORY\s*=\s*([^)\s]+)/i.exec(location)?.[1] ?? '';
  const callersFiles = (localDevice as unknown as { oracleClientFiles?: () => ClientFiles }).oracleClientFiles?.();
  const read = callersFiles?.read ?? ((path: string): string | null => localDevice.readFileForEditor?.(path) ?? null);
  const wallet = parseWallet(read(`${directory}/${AUTO_LOGIN_FILE}`));
  if (wallet === null) return { error: ORACLE_ERRORS.ORA_12578 };
  const credential = credentialFor(wallet, connectString);
  return credential === undefined ? null : { username: credential.username, password: credential.password };
}

function secureTransportOf(localDevice: HostCapableDevice, host: string): OracleNetTransport | null {
  const stack = (localDevice as unknown as { getTcpStack?: () => Parameters<typeof secureOracleNetTransport>[0] }).getTcpStack?.();
  const windowsClient = localDevice as unknown as { readOracleClientPath?: (path: string) => string | null };
  const readPath = (path: string): string | null => windowsClient.readOracleClientPath?.(path) ?? localDevice.readFileForEditor?.(path) ?? null;
  const sqlnet = clientConfigFile(localDevice, 'sqlnet.ora');
  const directory = sqlnet === null
    ? null
    : /DIRECTORY\s*=\s*([^)\s]+)/i.exec(sqlnet)?.[1] ?? null;
  const wallet = directory === null ? null : parseWallet(readPath(`${directory}/${AUTO_LOGIN_FILE}`));
  if (stack === undefined || wallet === null) return null;
  const user = wallet.userCertificates[0];
  return secureOracleNetTransport(stack, wallet.trustedCertificates, host,
    user === undefined ? undefined : { certificate: user.certificate, privateKey: user.privateKey });
}

function oracleNetTransportOf(localDevice: HostCapableDevice, program: ClientProgram | null): OracleNetTransport | null {
  const stack = (localDevice as unknown as {
    getTcpStack?: () => Pick<TcpStack, 'connect' | 'setSocketOwner'>;
  }).getTcpStack?.();
  if (!stack) return null;
  return {
    connect: (ip, port) => {
      const socket = stack.connect(ip.toString(), port);
      if (socket !== null && program !== null) stack.setSocketOwner(socket, program.pid);
      return socket;
    },
  };
}

type OracleNetDial =
  | { readonly error: string }
  | { readonly client: OracleNetClient; readonly port: PortNumber; readonly explained: (error: string) => string };

function oracleNetClientFor(localDevice: HostCapableDevice, dstIp: string, port: number, protocol: TnsProtocol, client: ClientProgram | null): OracleNetDial {
  const plain = oracleNetTransportOf(localDevice, client);
  const secured = protocol === 'tcps' ? secureTransportOf(localDevice, dstIp) : null;
  if (protocol === 'tcps' && secured === null) return { error: ORACLE_ERRORS.ORA_28759 };
  const transport = protocol === 'tcps' ? secured : plain;
  const portNumber = PortNumber.tryParse(String(port));
  if (!transport || !portNumber) return { error: ORACLE_ERRORS.ORA_12541 };
  let handshakeFailed = false;
  const observed: OracleNetTransport = {
    connect: (ip, remotePort) => {
      const socket = transport.connect(ip, remotePort);
      if (socket === null && protocol === 'tcps') handshakeFailed = true;
      return socket;
    },
  };
  const explained = (error: string): string => {
    const verdict = error === ORACLE_ERRORS.ORA_12541 ? tnsWireVerdict(localDevice, dstIp, port) : null;
    return verdict ?? (handshakeFailed ? ORACLE_ERRORS.ORA_29024 : error);
  };
  const services = protocol === 'tcps' ? null : readNativeServicesOffer(clientConfigFile(localDevice, 'sqlnet.ora'), 'CLIENT');
  return { client: new OracleNetClient(observed, services), port: portNumber, explained };
}

function openOracleNetSession(
  localDevice: HostCapableDevice,
  dstIp: string,
  port: number,
  service: string,
  protocol: TnsProtocol,
  program: ClientProgram | null,
): { ok: true; session: OracleNetSession } | { ok: false; error: string } {
  const dial = oracleNetClientFor(localDevice, dstIp, port, protocol, program);
  if ('error' in dial) return { ok: false, error: dial.error };
  const hostname = (localDevice as unknown as { getHostname?: () => string }).getHostname?.();
  const outcome = dial.client.connect(new IPAddress(dstIp), dial.port, {
    host: dstIp,
    port,
    service,
    programName: program?.name ?? 'sqlplus',
    hostName: hostname ?? (primaryIpv4(localDevice) ?? 'unknown'),
    userName: program?.user ?? 'oracle',
  });
  return outcome.ok === false ? { ok: false, error: dial.explained(outcome.error) } : outcome;
}

export function clientAddressOf(localDevice: HostCapableDevice, host: string): string | null {
  return isLocalAddress(localDevice, host) ? localAddressOf(localDevice, host) : resolveClientHost(localDevice, host);
}

export interface ResolvedTarget {
  readonly descriptor: TnsDescriptor;
  readonly heading: readonly string[];
  readonly text: string;
}

export function directHostTarget(device: HostCapableDevice, identifier: string, methods: readonly NamingMethod[]): ResolvedTarget | null {
  if (!namesHostsDirectly(methods)) return null;
  const bareHost = !/[/:]/.test(identifier);
  const descriptor = parseConnectIdentifier(device, bareHost ? `//${identifier}:${ORACLE_CONFIG.PORT}` : identifier);
  const address = descriptor === null ? null : clientAddressOf(device, descriptor.host);
  if (descriptor === null || address === null) return null;
  const service = identifier.replace(/^(tcps?:)?\/\//i, '').split('/')[1] ?? '';
  return {
    descriptor,
    heading: [`Used ${methods.includes('EZCONNECT') ? 'EZCONNECT' : 'HOSTNAME'} adapter to resolve the alias`],
    text: `(DESCRIPTION=(CONNECT_DATA=(SERVICE_NAME=${service}))(ADDRESS=(PROTOCOL=${descriptor.protocol ?? 'tcp'})(HOST=${address})(PORT=${descriptor.port})))`,
  };
}

export function listenerAcceptsConnection(localDevice: HostCapableDevice, host: string, port: number): boolean {
  const address = clientAddressOf(localDevice, host);
  return address !== null && tnsWireVerdict(localDevice, address, port) === null;
}

export function pingOracleListener(localDevice: HostCapableDevice, host: string, port: number, protocol: TnsProtocol = 'tcp'): string | null {
  const address = clientAddressOf(localDevice, host);
  if (address === null) return ORACLE_ERRORS.ORA_12545;
  const dial = oracleNetClientFor(localDevice, address, port, protocol, localDevice.clientProgram?.() ?? null);
  if ('error' in dial) return dial.error;
  const failure = dial.client.ping(new IPAddress(address), dial.port);
  return failure === null ? null : dial.explained(failure);
}

export function administerRemoteListener(localDevice: HostCapableDevice, host: string, port: number, command: string, listener: string): string {
  const address = clientAddressOf(localDevice, host);
  if (address === null) return ORACLE_ERRORS.ORA_12545;
  const dial = oracleNetClientFor(localDevice, address, port, 'tcp', null);
  if ('error' in dial) return dial.error;
  return dial.explained(dial.client.administer(new IPAddress(address), dial.port, { command, hostName: localDevice.getHostname(), listener }));
}

/**
 * Resolve a connect identifier all the way to a target OracleDatabase,
 * walking the client-visible Oracle Net error ladder. An ADDRESS_LIST
 * descriptor tries every address in order and returns the first that
 * succeeds — real Oracle Net client failover behaviour — reporting the
 * LAST address's error only if every one of them fails.
 */
export function resolveOracleConnectTarget(
  localDevice: HostCapableDevice,
  identifier: string,
  /** Injected to avoid a database.ts ⇄ oracleNet import cycle. */
  getDb: (deviceId: string) => OracleDatabase,
  client: ClientProgram | null = localDevice.clientProgram?.() ?? null,
): TnsResolution {
  if (/^(?!tcps?:\/\/)[A-Za-z]*:\/\//i.test(identifier.trim())) return { ok: false, error: ORACLE_ERRORS.ORA_12538 };
  const desc = parseConnectIdentifier(localDevice, identifier);
  if (!desc) {
    return { ok: false, error: 'ORA-12154: TNS:could not resolve the connect identifier specified' };
  }

  const addresses = desc.addressList ?? [{ host: desc.host, port: desc.port }];
  let lastError = 'ORA-12154: TNS:could not resolve the connect identifier specified';
  for (const addr of addresses) {
    const res = resolveOneAddress(localDevice, addr.host, addr.port, desc.service, getDb, desc.protocol ?? 'tcp', client);
    if (res.ok !== false) {
      return {
        ok: true, db: res.db, remote: res.remote, session: res.session,
        descriptor: { ...desc, host: addr.host, port: addr.port },
      };
    }
    lastError = res.error;
  }
  return { ok: false, error: lastError };
}
