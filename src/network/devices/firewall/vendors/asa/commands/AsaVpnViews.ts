import { peerAddress } from '@/network/ipsec/IPSecEngine';
import { encapsulationOverhead } from '@/network/ipsec/EncapsulatedSize';
import type { IPSec_SA } from '@/network/ipsec/IPSecTypes';
import { cipherShapeOf, hashNameOf } from '@/network/ipsec/views/IkeAlgorithms';
import type { IkeSaView, IpsecSaView } from '@/network/ipsec/views/IpsecReadModel';
import { lastAddressOf, localEnd, remoteEnd, type SelectorEnd } from '@/network/ipsec/views/SelectorText';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import { cell, sessionDuration } from './AsaSessionText';
import { AsaSslSessionViews } from './AsaSslSessionViews';
import type { AsaSslSession } from '../webvpn/AsaSslSession';
import { renderEntry } from '../acl/AsaAccessEntry';
import type { AsaVpnSession } from '../vpn/AsaVpnSessions';
import type { IkeVersion } from '../vpn/AsaVpnConfiguration';

const NO_IPSEC_SA = 'There are no ipsec sas';
const RULE = '-'.repeat(75);

const SESSION_TITLES: Readonly<Record<string, string>> = { l2l: 'LAN-to-LAN', 'ra-ikev1-ipsec': 'IKEv1 IPsec', 'ra-ikev2-ipsec': 'Generic Remote-Access IKEv2 IPsec' };
const kindOf = ({ client, ike }: AsaVpnSession): string => (client === undefined ? 'l2l' : `ra-ikev${ike.version}-ipsec`);

function filteredBy({ client, peer, group }: AsaVpnSession, by: string): string | undefined {
  if (by === 'name') return client?.user;
  if (by === 'a-ipaddress') return client?.address;
  return by === 'tunnel-group' ? group : by === 'p-ipaddress' ? peerAddress(peer) : client?.address ?? peer;
}

export const SSL_KIND = 'anyconnect';
export const CLIENTLESS_KIND = 'webvpn';

function sslFilteredBy({ client, publicAddress }: Pick<AsaSslSession, 'client' | 'publicAddress'>, by: string): string | undefined {
  if (by === 'name') return client.user;
  if (by === 'tunnel-group') return client.group;
  return by === 'p-ipaddress' ? publicAddress : client.address;
}

const hex = (value: number): string => (value >>> 0).toString(16).toUpperCase().padStart(8, '0');

const identity = (end: SelectorEnd, protocol: number): string => `(${end.address}/${end.mask}/${protocol}/${end.port})`;

const range = (end: SelectorEnd): string => `${end.address}/${end.port} - ${lastAddressOf(end)}/${end.port === 0 ? 65535 : end.port}`;

function cipherLabel(word: string): string {
  const { family, keyBits } = cipherShapeOf(word);
  if (family === 'AES-CBC') return `AES${keyBits}`;
  if (family === 'AES-GCM') return `AES-GCM-${keyBits}`;
  return word.includes('null') ? 'none' : family;
}

const hashLabel = (word: string): string => hashNameOf(word)?.toUpperCase() ?? 'none';

const ikev1State = ({ aggressive }: IkeSaView): string => (aggressive ? 'AM_Active' : 'MM_Active');

const espCipher = (sa: Readonly<IPSec_SA>): string => sa.cryptoKeys.espEncAlgorithm;
const espHash = (sa: Readonly<IPSec_SA>): string => sa.cryptoKeys.espAuthAlgorithm;

export interface IpsecScope {
  readonly what?: 'entry' | 'identity' | 'map' | 'peer';
  readonly subject?: string;
  readonly detail: boolean;
}

export class AsaVpnViews {
  private readonly ssl: AsaSslSessionViews;

  constructor(private readonly fw: AsaFirewall) { this.ssl = new AsaSslSessionViews(fw); }

  ike(version: IkeVersion | undefined, detail: boolean): string {
    const associations = this.fw.getIpsecEngine().ikeSecurityAssociations(version).filter(({ established }) => established);
    const first = associations.filter((each) => each.version === 1);
    const second = associations.filter((each) => each.version === 2);
    return [
      ...(detail ? first.flatMap((each, at) => this.ikev1Detail(each, at)) : this.ikev1Rows(first)),
      ...(second.length === 0 ? [] : ['IKEv2 SAs:', ...second.flatMap((each) => this.ikev2Rows(each, detail))]),
    ].join('\n');
  }

  private typeOf({ remoteAddress }: IkeSaView): string { return this.fw.siteToSite().remoteAccess.clientOf(remoteAddress) === undefined ? 'L2L ' : 'user'; }

  private ikev1Rows(associations: readonly IkeSaView[]): string[] {
    if (associations.length === 0) return [];
    return ['IKE Peer            Type Dir Rky State', ...associations.map((each) => (
      `${padToWidth(each.remoteAddress, 20)}${this.typeOf(each)} ${each.initiator ? 'Init' : 'Resp'} No ${ikev1State(each)}`))];
  }

  private ikev1Detail(association: IkeSaView, at: number): string[] {
    const { family, keyBits } = cipherShapeOf(association.encryption);
    const cipher = family === 'AES-CBC' && keyBits !== 128 ? `aes-${keyBits}` : family === 'AES-CBC' ? 'aes' : family.toLowerCase();
    const row = `${at + 1} ${association.remoteAddress} ${this.typeOf(association)}  ${association.initiator ? 'Init' : 'Resp'}  No   ${ikev1State(association)}`;
    return [
      `IKE Peer      Type  Dir   Rky  State      Encrypt Hash  Auth    Lifetime`,
      `${padToWidth(row, row.length + 2)}${padToWidth(cipher, 8)}${padToWidth(hashNameOf(association.integrity) === 'sha1' ? 'SHA' : hashLabel(association.integrity), 6)}`
        + `${association.authentication === 'pre-share' ? 'preshrd' : 'rsa'} ${association.lifetimeSeconds}`,
    ];
  }

  private ikev2Rows(association: IkeSaView, detail: boolean): string[] {
    const engine = this.fw.getIpsecEngine();
    const children = engine.ipsecSecurityAssociations(association.remoteAddress);
    const session = this.fw.vpnSessions().all().find(({ peer }) => peer === association.remoteAddress)?.index ?? 0;
    const { family, keyBits } = cipherShapeOf(association.encryption);
    const at = (address: string): string => `${address}/${association.port}`;
    const combined = family === 'AES-GCM';
    const { liveness } = association;
    const auth = association.authentication === 'pre-share' ? 'PSK' : 'RSA';
    return [
      `Session-id:${session}, Status:UP-ACTIVE, IKE count:1, CHILD count:${children.length}`,
      'Tunnel-id                 Local                Remote     Status         Role',
      `${padToWidth(String(association.connId), 10)}${at(association.localAddress).padStart(21)} ${at(association.remoteAddress).padStart(21)}      READY    ${association.initiator ? 'INITIATOR' : 'RESPONDER'}`,
      `      Encr: ${family}, keysize: ${keyBits}, Hash: ${combined ? 'N/A' : hashLabel(association.integrity)}, DH Grp:${association.dhGroup}, Auth sign: ${auth}, Auth verify: ${auth}`,
      `      Life/Active Time: ${association.lifetimeSeconds}/${association.ageSeconds} sec`,
      ...(detail ? [
        `      Session-id: ${session}`, '      Status Description: Negotiation done',
        `      Local spi: ${association.localSpi.toUpperCase()}       Remote spi: ${(association.remoteSpi ?? '').toUpperCase()}`,
        `      Local id: ${association.localIdentity}`, `      Remote id: ${association.remoteIdentity}`,
        ...(liveness === null ? [] : [`      DPD configured for ${liveness.intervalSeconds} seconds, retry ${liveness.retryIntervalSeconds ?? liveness.intervalSeconds}`]),
        `      NAT-T is ${association.natTraversal ? '' : 'not '}detected`,
      ] : []),
      ...children.flatMap(({ sa }) => this.childRows(sa, detail)),
    ];
  }

  private childRows(sa: Readonly<IPSec_SA>, detail: boolean): string[] {
    const { family, keyBits } = cipherShapeOf(espCipher(sa));
    return [
      `Child sa: local selector  ${range(localEnd(sa.trafficSelectors))}`,
      `          remote selector ${range(remoteEnd(sa.trafficSelectors))}`,
      `          ESP spi in/out: 0x${sa.spiIn.toString(16)}/0x${sa.spiOut.toString(16)}`,
      ...(detail ? [
        '          AH spi in/out: 0x0/0x0', '          CPI in/out: 0x0/0x0',
        `          Encr: ${family}, keysize: ${keyBits}, esp_hmac: ${family === 'AES-GCM' ? 'N/A' : hashLabel(espHash(sa))}`,
        `          ah_hmac: None, comp: IPCOMP_NONE, mode ${sa.mode.toLowerCase()}`,
      ] : []),
    ];
  }

  ipsec(scope: IpsecScope): string {
    const views = this.fw.getIpsecEngine().ipsecSecurityAssociations().map((view) => ({ view, ...this.placeOf(view) }))
      .filter(({ view, map }) => (scope.what === 'peer' ? view.sa.peerIP === scope.subject : scope.what !== 'map' || map === scope.subject));
    if (views.length === 0) return NO_IPSEC_SA;
    const heading = ({ view, nameif, map }: typeof views[number]): string => {
      if (scope.what === 'entry' || scope.what === 'peer') return `peer address: ${view.sa.peerIP}`;
      return scope.what === 'map' ? `cryptomap: ${map}` : `interface: ${nameif}`;
    };
    const headings = [...new Set(views.map(heading))];
    return headings.flatMap((title) => [title, ...views.filter((each) => heading(each) === title).flatMap(({ view, map }) => this.association(view, map, scope))]).join('\n');
  }

  private placeOf(view: IpsecSaView): { nameif: string; map: string; entry?: number } {
    const tunnel = this.fw.getVdom().tunnels.all().find(({ remoteGateway }) => remoteGateway === view.sa.peerIP)?.name;
    const port = tunnel ?? view.interfaceName;
    return { nameif: this.fw.getZoneTable().zoneOf(port) ?? port, map: tunnel ?? view.policyName };
  }

  private association(view: IpsecSaView, map: string, scope: IpsecScope): string[] {
    const { sa } = view;
    const { protocol } = sa.trafficSelectors;
    const overhead = encapsulationOverhead({ keys: sa.cryptoKeys, hasESP: sa.hasESP, hasAH: sa.hasAH, natT: sa.natT, transport: sa.mode === 'Transport' });
    const port = sa.natT ? 4500 : 500;
    const sent = sa.pktsEncaps;
    const received = sa.pktsDecaps;
    const flow = this.protectingLine(sa);
    const half = (direction: 'inbound' | 'outbound'): string[] => {
      const spi = direction === 'inbound' ? sa.spiIn : sa.spiOut;
      const kilobytes = direction === 'inbound' ? view.inboundRemainingKilobytes : view.outboundRemainingKilobytes;
      return [
        `    ${direction} esp sas:`, `      spi: 0x${hex(spi)} (${spi >>> 0})`, '         SA State: active',
        `         transform: ${sa.transforms.join(' ')} no compression `,
        `         in use settings ={${this.fw.siteToSite().remoteAccess.clientOf(sa.peerIP) === undefined ? 'L2L' : 'RA'}, ${sa.mode},  ${sa.natT ? 'NAT-T-Encaps, ' : ''}${sa.pfsGroup === undefined ? '' : `PFS Group ${sa.pfsGroup.replace('group', '')}, `}IKEv${view.ikeVersion}, }`,
        `         slot: 0, conn_id: ${view.inboundConnId}, crypto-map: ${map}`,
        kilobytes === null ? `         sa timing: remaining key lifetime (sec): ${view.remainingSeconds}`
          : `         sa timing: remaining key lifetime (kB/sec): (${kilobytes}/${view.remainingSeconds})`,
        `         IV size: ${cipherShapeOf(espCipher(sa)).family === 'AES-GCM' ? 8 : espCipher(sa) === 'null' ? 0 : 16} bytes`,
        `         replay detection support: ${sa.replayWindowSize > 0 ? 'Y' : 'N'}`,
        '         Anti replay bitmap: ',
        `          0x${hex(direction === 'inbound' ? sa.replayBitmap[1] ?? 0 : 0)} 0x${hex(direction === 'inbound' ? sa.replayBitmap[0] ?? 0 : 1)}`,
      ];
    };
    return [
      `    Crypto map tag: ${map}, seq num: ${view.policySequence}, local addr: ${sa.localIP}`, '',
      ...(flow === undefined ? [] : [`      ${flow}`]),
      `      local ident (addr/mask/prot/port): ${identity(localEnd(sa.trafficSelectors), protocol)}`,
      `      remote ident (addr/mask/prot/port): ${identity(remoteEnd(sa.trafficSelectors), protocol)}`,
      `      current_peer: ${sa.peerIP}`, '', '',
      `      #pkts encaps: ${sent}, #pkts encrypt: ${sent}, #pkts digest: ${sent}`,
      `      #pkts decaps: ${received}, #pkts decrypt: ${received}, #pkts verify: ${received}`,
      '      #pkts compressed: 0, #pkts decompressed: 0',
      `      #pkts not compressed: ${sent}, #pkts comp failed: 0, #pkts decomp failed: 0`,
      ...(scope.detail ? [`      #pkts encaps failed (send): ${sa.sendErrors}, #pkts decaps failed (rcv): ${sa.recvErrors}`, `      #pkts replay failed (rcv): ${sa.pktsReplay}`] : []),
      `      #send errors: ${sa.sendErrors}, #recv errors: ${sa.recvErrors}`, '',
      ...(scope.what === 'identity' ? [] : [
        `      local crypto endpt.: ${sa.localIP}/${port}, remote crypto endpt.: ${sa.peerIP}/${port}`,
        `      path mtu ${sa.pathMTU}, ipsec overhead ${overhead.largest}(${overhead.headers}), media mtu ${this.fw.getPort(view.interfaceName)?.getMTU() ?? 1500}`,
        `      PMTU time remaining (sec): 0, DF policy: ${sa.dfBitPolicy}-df`,
        `      ICMP error validation: ${sa.validatesIcmpErrors ? 'enabled' : 'disabled'}, TFC packets: ${this.fw.siteToSite().sendsDummies(sa.peerIP) ? 'enabled' : 'disabled'}`,
        `      current outbound spi: ${hex(sa.spiOut)}`, `      current inbound spi : ${hex(sa.spiIn)}`, '',
        ...half('inbound'), ...half('outbound'), '',
      ]),
    ];
  }

  private protectingLine(sa: Readonly<IPSec_SA>): string | undefined {
    if (sa.aclName === '') return undefined;
    const from = localEnd(sa.trafficSelectors);
    const to = remoteEnd(sa.trafficSelectors);
    const held = this.fw.accessPolicy().lists.get(sa.aclName)?.entries.find(({ entry }) => entry.kind === 'extended' && entry.action === 'permit'
      && this.fw.accessPolicy().lists.elementsOf(entry).some(({ source, destination }) => covers(source.address, from) && covers(destination.address, to)));
    return held === undefined ? undefined : `access-list ${sa.aclName} ${renderEntry(held.entry)}`;
  }

  summary(): string {
    const sessions = this.fw.vpnSessions();
    const all = sessions.all();
    const clients = this.fw.sslSessions().sessions();
    const sites = all.filter(({ client }) => client === undefined);
    const siteTotal = sessions.sessionTally[1].cumulative + sessions.sessionTally[2].cumulative;
    const total = siteTotal + sessions.remoteTally[1].cumulative + sessions.remoteTally[2].cumulative + sessions.sslTally.cumulative + sessions.clientlessTally.cumulative;
    if (total === 0) return '';
    const row = (label: string, active: number, cumulative: number, peak?: number, width = 11): string => (
      `${padToWidth(label, 29)}:${String(active).padStart(7)} :${String(cumulative).padStart(11)}${peak === undefined ? '' : ` :${String(peak).padStart(width)}`}`);
    const kinds = ([1, 2] as const).filter((version) => sessions.sessionTally[version].cumulative > 0).reverse();
    const tunnels = Object.entries(sessions.tunnelTally).filter(([, { cumulative }]) => cumulative > 0);
    const active = tunnels.reduce((sum, [kind]) => sum + sessions.activeTunnels(kind as 'IPsec'), 0);
    return [
      RULE, 'VPN Session Summary', RULE,
      `${' '.repeat(31)}Active : Cumulative : Peak Concur : Inactive`, `${' '.repeat(29)}${'-'.repeat(46)}`,
      ...this.ssl.summaryRows((label, active, cumulative, peak) => row(label, active, cumulative, peak)),
      ...(sessions.remoteTally[2].cumulative === 0 ? [] : [row('Generic IKEv2 Remote Access', sessions.active(2, 'remote'), sessions.remoteTally[2].cumulative, sessions.remoteTally[2].peak, 12)]),
      ...(sessions.remoteTally[1].cumulative === 0 ? [] : [row('IKEv1 IPsec/L2TP IPsec', sessions.active(1, 'remote'), sessions.remoteTally[1].cumulative, sessions.remoteTally[1].peak, 12)]),
      ...(kinds.length === 0 ? [] : [row('Site-to-Site VPN', sites.length, siteTotal, sites.length === all.length ? sessions.overallPeak : Math.max(sessions.sessionTally[1].peak, sessions.sessionTally[2].peak), 12)]),
      ...kinds.map((version) => row(`  IKEv${version} IPsec`, sessions.active(version, 'l2l'), sessions.sessionTally[version].cumulative, sessions.sessionTally[version].peak, 12)),
      RULE, `${row('Total Active and Inactive', all.length + clients.length + this.fw.sslSessions().clientless().length, 0).split(':').slice(0, 2).join(':').trimEnd()}             Total Cumulative : ${String(total).padStart(7)}`, RULE, '',
      RULE, 'Tunnels Summary', RULE,
      `${' '.repeat(31)}Active : Cumulative : Peak Concurrent`, `${' '.repeat(29)}${'-'.repeat(46)}`,
      ...this.ssl.tunnelRows((label, held, cumulative, peak) => row(label, held, cumulative, peak, 16)),
      ...tunnels.map(([kind, tally]) => row(kind, sessions.activeTunnels(kind as 'IPsec'), tally.cumulative, tally.peak, 16)),
      RULE, row('Totals', active + this.fw.sslSessions().clientless().length + clients.length + clients.filter(({ isConnected }) => isConnected).length + clients.filter(({ hasDatagrams }) => hasDatagrams).length, tunnels.reduce((sum, [, { cumulative }]) => sum + cumulative, 2 * sessions.sslTally.cumulative + sessions.dtlsTally.cumulative + sessions.clientlessTally.cumulative)), RULE,
    ].join('\n');
  }

  sessions(wanted: { readonly detail: boolean; readonly subject?: string; readonly index?: string; readonly filter?: { readonly by: string; readonly value: string } }): string {
    const { filter } = wanted;
    const shown = this.fw.vpnSessions().all().filter((session) => (wanted.index === undefined || String(session.index) === wanted.index)
      && (wanted.subject === undefined || kindOf(session) === wanted.subject) && (filter === undefined || filteredBy(session, filter.by) === filter.value));
    const kinds = [...new Set(shown.map(kindOf))];
    const clients = this.fw.sslSessions().sessions().filter((session) => (wanted.index === undefined || String(session.index) === wanted.index)
      && (wanted.subject === undefined || wanted.subject === SSL_KIND) && (filter === undefined || sslFilteredBy(session, filter.by) === filter.value));
    const browsers = this.fw.sslSessions().clientless().filter((session) => (wanted.index === undefined || String(session.index) === wanted.index)
      && (wanted.subject === undefined || wanted.subject === CLIENTLESS_KIND) && (filter === undefined || sslFilteredBy(session, filter.by) === filter.value));
    return [...(browsers.length === 0 ? [] : [`Session Type: WebVPN${wanted.detail ? ' Detailed' : ''}`, ...browsers.flatMap((session) => ['', ...this.ssl.clientlessLines(session, wanted.detail)])]),
      ...(clients.length === 0 ? [] : [`Session Type: AnyConnect${wanted.detail ? ' Detailed' : ''}`, ...clients.flatMap((session) => ['', ...this.ssl.lines(session, wanted.detail)])]), ...kinds.flatMap((kind) => [`Session Type: ${SESSION_TITLES[kind]}${wanted.detail ? ' Detailed' : ''}`,
      ...shown.filter((session) => kindOf(session) === kind).flatMap((session) => ['', ...this.session(session, wanted.detail)])])].join('\n');
  }

  private session(session: AsaVpnSession, detail: boolean): string[] {
    const { ike, children, index, client } = session;
    const ikeKind = `IKEv${ike.version}`;
    const childKind = children.some(({ sa }) => sa.natT) ? 'IPsecOverNatT' : 'IPsec';
    const summed = (ikeLabel: string, labels: readonly string[]): string => [
      `${ikeKind}: (1)${ikeLabel}`, ...[...new Set(labels)].map((label) => `${childKind}: (${labels.filter((each) => each === label).length})${label}`),
    ].join('  ');
    const total = (read: (sa: Readonly<IPSec_SA>) => number): number => children.reduce((sum, { sa }) => sum + read(sa), 0);
    const now = this.fw.now();
    return [
      ...(client === undefined ? [`Connection   : ${session.group}`, cell(['Index', index], ['IP Addr', session.peer])]
        : [cell(['Username', client.user], ['Index', index]), cell(['Assigned IP', client.address ?? ''], ['Public IP', peerAddress(session.peer)])]),
      cell(['Protocol', children.length === 0 ? ikeKind : `${ikeKind} ${childKind}`]),
      cell(['Encryption', summed(cipherLabel(ike.encryption), children.map(({ sa }) => cipherLabel(espCipher(sa))))]),
      cell(['Hashing', summed(hashLabel(ike.integrity), children.map(({ sa }) => hashLabel(espHash(sa))))]),
      cell(['Bytes Tx', total((sa) => sa.bytesEncaps)], ['Bytes Rx', total((sa) => sa.bytesDecaps)]),
      ...(client === undefined ? [] : [cell(['Group Policy', client.policyName], ['Tunnel Group', client.group])]),
      cell(['Login Time', this.fw.deviceClock().weekdayStamp(session.startedMs)]), cell(['Duration', sessionDuration(now - session.startedMs)]),
      ...(detail ? ['', `${ikeKind} Tunnels: 1`, ...(children.length === 0 ? [] : [`${childKind} Tunnels: ${children.length}`]), '', ...this.ikeTunnel(session), ...this.childTunnels(session, childKind)] : []),
    ];
  }

  private ikeTunnel({ ike, index, peer, client }: AsaVpnSession): string[] {
    const { filter } = client?.policy ?? this.fw.siteToSite().configuration.policyOf(this.fw.siteToSite().groupOf(peer));
    const proof = ike.authentication === 'pre-share' ? 'preSharedKeys' : 'rsaCertificate';
    const auth = ike.version === 1 && client !== undefined ? `${proof}Xauth` : proof;
    return [
      `IKEv${ike.version}:`, `  ${cell(['Tunnel ID', `${index}.1`])}`, `  ${cell(['UDP Src Port', ike.port], ['UDP Dst Port', ike.port])}`,
      ...(ike.version === 1 ? [`  ${cell(['IKE Neg Mode', ike.aggressive ? 'Aggressive' : 'Main'], ['Auth Mode', auth])}`]
        : [`  ${cell(['Rem Auth Mode', ike.eap?.proves === 'remote' ? 'EAP' : auth])}`, `  ${cell(['Loc Auth Mode', auth])}`]),
      `  ${cell(['Encryption', cipherLabel(ike.encryption)], ['Hashing', hashLabel(ike.integrity)])}`,
      `  ${cell(['Rekey Int (T)', `${ike.lifetimeSeconds} Seconds`], ['Rekey Left(T)', `${ike.lifetimeSeconds - ike.ageSeconds} Seconds`])}`,
      ...(ike.version === 1 ? [`  ${cell(['D/H Group', ike.dhGroup])}`] : [`  ${cell(['PRF', hashLabel(ike.prf ?? ike.integrity)], ['D/H Group', ike.dhGroup])}`]),
      `  Filter Name  : ${filter ?? ''}`.trimEnd(),
    ];
  }

  private childTunnels({ children, index }: AsaVpnSession, kind: string): string[] {
    const end = (selector: SelectorEnd, protocol: number): string => `${selector.address}/${selector.mask}/${protocol}/${selector.port}`;
    const now = this.fw.now();
    return children.flatMap((view, at) => {
      const { sa } = view;
      const idle = Math.floor((sa.idleTimeSec ?? 0) / 60);
      const left = Math.max(0, Math.floor(((sa.idleTimeSec ?? 0) - (now - sa.lastActivityMs) / 1000) / 60));
      const kilobytes = view.outboundRemainingKilobytes;
      return [
        '', `${kind}:`, `  ${cell(['Tunnel ID', `${index}.${at + 2}`])}`,
        `  ${cell(['Local Addr', end(localEnd(sa.trafficSelectors), sa.trafficSelectors.protocol)])}`,
        `  ${cell(['Remote Addr', end(remoteEnd(sa.trafficSelectors), sa.trafficSelectors.protocol)])}`,
        `  ${cell(['Encryption', cipherLabel(espCipher(sa))], ['Hashing', hashLabel(espHash(sa))])}`,
        `  ${sa.pfsGroup === undefined ? cell(['Encapsulation', sa.mode]) : cell(['Encapsulation', sa.mode], ['PFS Group', sa.pfsGroup.replace('group', '')])}`,
        `  ${cell(['Rekey Int (T)', `${sa.lifetime} Seconds`], ['Rekey Left(T)', `${view.remainingSeconds} Seconds`])}`,
        ...(kilobytes === null ? [] : [`  ${cell(['Rekey Int (D)', `${sa.lifetimeKB} K-Bytes`], ['Rekey Left(D)', `${kilobytes} K-Bytes`])}`]),
        `  ${cell(['Idle Time Out', `${idle} Minutes`], ['Idle TO Left', `${left} Minutes`])}`,
        `  ${cell(['Bytes Tx', sa.bytesEncaps], ['Bytes Rx', sa.bytesDecaps])}`, `  ${cell(['Pkts Tx', sa.pktsEncaps], ['Pkts Rx', sa.pktsDecaps])}`,
      ];
    });
  }
}

function covers(address: { readonly kind: string; readonly address?: string; readonly network?: string; readonly mask?: string }, end: SelectorEnd): boolean {
  if (address.kind === 'host') return address.address === end.address;
  if (address.kind === 'subnet') return address.network === end.address && address.mask === end.mask;
  return address.kind === 'range' || end.mask === '0.0.0.0';
}
