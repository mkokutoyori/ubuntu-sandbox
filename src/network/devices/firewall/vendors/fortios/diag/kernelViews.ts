import type { Firewall } from '../../../Firewall';
import { prefixLength } from './getViews';
import { samePrefix, type FirewallRoute } from '../../../l3/RouteTable';
import type { IpsecTunnelTable } from '../../../vpn/IpsecTunnelTable';

const MAIN_TABLE = 254;
const PROTO_KERNEL = 2;
const PROTO_STATIC = 11;
const PROTO_OTHER = 14;
const SCOPE_UNIVERSE = 0;
const SCOPE_LINK = 253;

function protocolNumber(kind: string, protocol: string | undefined): number {
  if (protocol !== undefined) return PROTO_OTHER;
  return kind === 'connected' ? PROTO_KERNEL : PROTO_STATIC;
}

export function renderKernelRoutes(fw: Firewall): string {
  const selected = fw.getRouteTable().selected();
  const balanced = (route: FirewallRoute): readonly FirewallRoute[] =>
    selected.filter(path => path.kind !== 'connected' && samePrefix(path, route) && path.priority === route.priority);
  return selected.filter(route => (balanced(route)[0] ?? route) === route).map((route) => {
    const connected = route.kind === 'connected';
    const gateway = route.nextHop !== undefined && route.nextHop.length > 0 && !connected ? route.nextHop : '0.0.0.0';
    const source = connected ? fw.listL3Interfaces().find((entry) => entry.name === route.iface)?.ip ?? '0.0.0.0' : '0.0.0.0';
    const paths = balanced(route);
    const reached = paths.length > 1
      ? paths.map(path => `\n        gwy=${path.nextHop ?? '0.0.0.0'} flag=04 hops=0 oif=${fw.interfaceIndex(path.iface)}(${path.iface})`).join('')
      : ` gwy=${gateway} dev=${fw.interfaceIndex(route.iface)}(${route.iface})`;
    return `tab=${MAIN_TABLE} vf=0 scope=${connected ? SCOPE_LINK : SCOPE_UNIVERSE} type=1 `
      + `proto=${protocolNumber(route.kind, route.protocol)} prio=${route.priority} `
      + `0.0.0.0/0->${route.network}/${prefixLength(route.mask)} pref=${source}${reached}`;
  }).join('\n');
}

export function renderNetlinkInterfaceList(fw: Firewall, name?: string): string {
  return fw.listL3Interfaces().filter((iface) => name === undefined || iface.name === name).map((iface) => {
    const port = fw.getPort(iface.name);
    const counters = port?.getCounters();
    const flags = iface.up ? 'up broadcast run multicast' : 'broadcast multicast';
    return [
      `if=${iface.name} family=00 type=1 index=${fw.interfaceIndex(iface.name)} mtu=${iface.mtu} link=0 master=0`,
      `ref=1 state=${iface.up ? 'start present' : 'present'} fw_flags=0 flags=${flags}`,
      `Qdisc=pfifo_fast hw_addr=${port?.getMAC().toString() ?? '00:00:00:00:00:00'} broadcast_addr=ff:ff:ff:ff:ff:ff`,
      `stat: rxp=${counters?.framesIn ?? 0} txp=${counters?.framesOut ?? 0} rxb=${counters?.bytesIn ?? 0} `
        + `txb=${counters?.bytesOut ?? 0} rxe=${counters?.errorsIn ?? 0} txe=${counters?.errorsOut ?? 0} `
        + `rxd=${counters?.dropsIn ?? 0} txd=${counters?.dropsOut ?? 0} mc=${counters?.multicastIn ?? 0} collision=0`,
      're: rxl=0 rxo=0 rxc=0 rxf=0 rxfi=0 rxm=0',
      'te: txa=0 txc=0 txfi=0 txh=0 txw=0',
      'misc rxc=0 txc=0',
      `input_type=0 state=${iface.up ? 3 : 0} arp_entry=0 refcnt=1`,
      '',
    ].join('\n');
  }).join('\n');
}

const CIPHER_ROWS = ['null', 'des', '3des', 'aes'] as const;
const INTEGRITY_ROWS = ['null', 'md5', 'sha1', 'sha256', 'sha384', 'sha512'] as const;

function cipherRow(cipher: string): string {
  if (cipher.startsWith('aes')) return 'aes';
  return cipher;
}

export function renderIpsecCryptoStats(tunnels: IpsecTunnelTable): string {
  const cipher = new Map<string, [number, number]>();
  const integrity = new Map<string, [number, number]>();
  const add = (table: Map<string, [number, number]>, key: string, sent: number, received: number): void => {
    const [s, r] = table.get(key) ?? [0, 0];
    table.set(key, [s + sent, r + received]);
  };
  for (const tunnel of tunnels.all()) {
    const counters = tunnels.stateOf(tunnel.name)?.counters;
    const proposal = tunnel.proposals[0];
    if (counters === undefined || proposal === undefined) continue;
    add(cipher, cipherRow(proposal.cipher), counters.sentPackets, counters.receivedPackets);
    add(integrity, proposal.integrity, counters.sentPackets, counters.receivedPackets);
  }
  const rows = (names: readonly string[], table: Map<string, [number, number]>): string[] =>
    names.map((name) => {
      const [sent, received] = table.get(name) ?? [0, 0];
      return `        ${`${name}:`.padEnd(8)}${sent}      ${received}`;
    });
  return [
    'IPsec crypto devices in use:',
    'SOFTWARE (encrypted/decrypted):',
    ...rows(CIPHER_ROWS, cipher),
    'SOFTWARE (generated/validated):',
    ...rows(INTEGRITY_ROWS, integrity),
  ].join('\n');
}

const BFD_STATE_LABEL: Readonly<Record<string, string>> = { up: 'UP', down: 'DOWN', init: 'INIT', 'admin-down': 'ADMIN DOWN' };

export function renderBfdNeighbors(fw: Firewall): string {
  const sessions = fw.getBfdAgent().listSessions();
  if (sessions.length === 0) return '';
  const rows = sessions.map((session) => [
    fw.getPort(session.iface)?.getIPAddress()?.toString() ?? '0.0.0.0',
    session.neighborIp,
    BFD_STATE_LABEL[session.state] ?? session.state,
    session.iface,
    `${session.localDiscriminator}/${session.remoteDiscriminator}`,
  ]);
  const header = ['OurAddress', 'NeighAddress', 'State', 'Interface', 'LDesc/RDesc'];
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => row[column].length)) + 3);
  const line = (cells: readonly string[]): string => cells.map((cell, column) => cell.padEnd(widths[column])).join('').trimEnd();
  return [line(header), ...rows.map(line)].join('\n');
}
