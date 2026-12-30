import { padToWidth, renderTable, type TableColumn, type TableStyle } from '@/network/devices/shells/cli/TextTable';
import { formatClockDuration, shortCryptoInterfaceName } from '../CryptoSessionView';
import { findIpsecTransform } from '../transforms';
import { cipherShapeOf, hashNameOf } from './IkeAlgorithms';
import type { IkeAuthentication, IkeSaView, IpsecPolicyView, IpsecSaView } from './IpsecReadModel';
import { lastAddressOf, localEnd, remoteEnd, type SelectorEnd } from './SelectorText';

const SIBLING_FLAGS = { Tunnel: '80000040', Transport: '80000000' } as const;

export function spiText(spi: number): string {
  return `0x${(spi >>> 0).toString(16).toUpperCase()}(${spi >>> 0})`;
}

export function iosTransformName(word: string): string {
  const transform = findIpsecTransform(word);
  if (transform === null) return word;
  if (transform.algorithm === 'aes-cbc-192') return 'esp-192-aes';
  if (transform.algorithm === 'aes-cbc-256') return 'esp-256-aes';
  if (transform.algorithm === 'aes-gcm-192') return 'esp-gcm 192';
  if (transform.algorithm === 'aes-gcm-256') return 'esp-gcm 256';
  return transform.keyword;
}

function transformText(view: IpsecSaView, protocol: 'esp' | 'ah'): string {
  return view.sa.transforms.filter((word) => word.startsWith(protocol)).map(iosTransformName).join(' ');
}

function settingsText(view: IpsecSaView): string {
  return `${view.sa.mode}${view.sa.natT ? ' UDP-Encaps' : ''}`;
}

function ivBytes(view: IpsecSaView): number {
  const algorithm = view.sa.cryptoKeys.espEncAlgorithm;
  if (algorithm === 'null') return 0;
  return cipherShapeOf(algorithm).family === 'AES-CBC' || /aria|seed/.test(algorithm) ? 16 : 8;
}

interface SaDirection {
  readonly spi: number;
  readonly connId: number;
  readonly remainingKilobytes: number | null;
}

function saLines(view: IpsecSaView, protocol: 'esp' | 'ah', direction: SaDirection, detail: boolean): string[] {
  const replay = view.sa.replayWindowSize > 0;
  const timing = direction.remainingKilobytes === null
    ? `(sec): ${view.remainingSeconds}`
    : `(k/sec): (${direction.remainingKilobytes}/${view.remainingSeconds})`;
  return [
    `      spi: ${spiText(direction.spi)}`,
    `        transform: ${transformText(view, protocol)} ,`,
    `        in use settings ={${settingsText(view)}, }`,
    `        conn id: ${direction.connId}, flow_id: SW:${direction.connId}, `
      + `sibling_flags ${SIBLING_FLAGS[view.sa.mode]}, crypto map: ${view.policyName}`,
    `        sa timing: remaining key lifetime ${timing}`,
    ...(protocol === 'esp' ? [`        IV size: ${ivBytes(view)} bytes`] : []),
    `        replay detection support: ${replay ? 'Y' : 'N'}${replay && detail ? `  replay window size: ${view.sa.replayWindowSize}` : ''}`,
    '        Status: ACTIVE(ACTIVE)',
  ];
}

function directionLines(view: IpsecSaView, side: 'inbound' | 'outbound', detail: boolean): string[] {
  const direction: SaDirection = side === 'inbound'
    ? { spi: view.sa.spiIn, connId: view.inboundConnId, remainingKilobytes: view.inboundRemainingKilobytes }
    : { spi: view.sa.spiOut, connId: view.outboundConnId, remainingKilobytes: view.outboundRemainingKilobytes };
  return [
    `     ${side} esp sas:`,
    ...(view.sa.hasESP ? saLines(view, 'esp', direction, detail) : []),
    '',
    `     ${side} ah sas:`,
    ...(view.sa.hasAH ? saLines(view, 'ah', direction, detail) : []),
    '',
    `     ${side} pcp sas:`,
  ];
}

function identText(end: SelectorEnd, protocol: number): string {
  return `(${end.address}/${end.mask}/${protocol}/${end.port})`;
}

function errorCounterLines(view: IpsecSaView, detail: boolean): string[] {
  const { sa } = view;
  if (!detail) return [`    #send errors ${sa.sendErrors}, #recv errors ${sa.recvErrors}`];
  return [
    '    #pkts no sa (send) 0, #pkts invalid sa (rcv) 0',
    `    #pkts encaps failed (send) ${sa.sendErrors}, #pkts decaps failed (rcv) 0`,
    `    #pkts invalid prot (recv) 0, #pkts verify failed: ${Math.max(0, sa.recvErrors - sa.pktsReplay)}`,
    '    #pkts invalid identity (recv) 0, #pkts invalid len (rcv) 0',
    '    #pkts replay rollover (send): 0, #pkts replay rollover (rcv) 0',
    `    ##pkts replay failed (rcv): ${sa.pktsReplay}`,
    '    #pkts internal err (send): 0, #pkts internal err (recv) 0',
  ];
}

function flowLines(view: IpsecSaView, detail: boolean): string[] {
  const { sa } = view;
  const { trafficSelectors: selector } = sa;
  return [
    '   protected vrf: (none)',
    `   local  ident (addr/mask/prot/port): ${identText(localEnd(selector), selector.protocol)}`,
    `   remote ident (addr/mask/prot/port): ${identText(remoteEnd(selector), selector.protocol)}`,
    `   current_peer ${sa.peerIP} port ${sa.natT ? 4500 : 500}`,
    '     PERMIT, flags={origin_is_acl,}',
    `    #pkts encaps: ${sa.pktsEncaps}, #pkts encrypt: ${sa.pktsEncaps}, #pkts digest: ${sa.pktsEncaps}`,
    `    #pkts decaps: ${sa.pktsDecaps}, #pkts decrypt: ${sa.pktsDecaps}, #pkts verify: ${sa.pktsDecaps}`,
    '    #pkts compressed: 0, #pkts decompressed: 0',
    '    #pkts not compressed: 0, #pkts compr. failed: 0',
    '    #pkts not decompressed: 0, #pkts decompress failed: 0',
    ...errorCounterLines(view, detail),
    '',
    `     local crypto endpt.: ${sa.localIP}, remote crypto endpt.: ${sa.peerIP}`,
    `     plaintext mtu ${sa.ipMTU}, path mtu ${sa.pathMTU}, ip mtu ${sa.pathMTU}, ip mtu idb ${sa.outIface || view.interfaceName}`,
    `     current outbound spi: ${spiText(sa.spiOut)}`,
    `     PFS (Y/N): ${sa.pfsGroup ? 'Y' : 'N'}, DH group: ${sa.pfsGroup ?? 'none'}`,
    '',
    ...directionLines(view, 'inbound', detail),
    '',
    ...directionLines(view, 'outbound', detail),
  ];
}

export function renderIosIpsecSas(views: readonly IpsecSaView[], detail: boolean): string {
  const lines: string[] = [];
  let heading = '';
  for (const view of views) {
    const next = `${view.interfaceName}|${view.policyName}|${view.sa.localIP}`;
    if (next !== heading) {
      lines.push('', `interface: ${view.interfaceName}`,
        `    Crypto map tag: ${view.policyName}, local addr ${view.sa.localIP}`);
      heading = next;
    }
    lines.push('', ...flowLines(view, detail));
  }
  return lines.join('\n');
}

const ISAKMP_AUTHENTICATION: Readonly<Record<IkeAuthentication, string>> = Object.freeze({
  'pre-share': 'psk', 'rsa-sig': 'rsig', 'rsa-encr': 'renc',
});

function isakmpCipher(word: string): string {
  const { family, keyword } = cipherShapeOf(word);
  if (family === 'AES-CBC') return 'aes';
  if (family === '3DES') return '3des';
  return family === 'DES' ? 'des' : keyword;
}

export function renderIosIsakmpDetail(sas: readonly IkeSaView[]): string {
  const lines = [
    'Codes: C - IKE configuration mode, D - Dead Peer Detection',
    '       K - Keepalives, N - NAT-traversal',
    '       X - IKE Extended Authentication',
    '       psk - Preshared key, rsig - RSA signature',
    '       renc - RSA encryption',
    'IPv4 Crypto ISAKMP SA',
    '',
    'C-id  Local           Remote          I-VRF  Status Encr Hash   Auth DH Lifetime Cap.',
    '',
  ];
  for (const sa of sas) {
    const hash = hashNameOf(sa.integrity) ?? sa.integrity;
    lines.push(
      `${padToWidth(String(sa.connId), 6)}${padToWidth(sa.localAddress, 16)}${padToWidth(sa.remoteAddress, 16)}${padToWidth('', 7)}`
        + `${padToWidth('ACTIVE', 7)}${padToWidth(sa.established ? isakmpCipher(sa.encryption) : '', 5)}${padToWidth(hash === 'sha1' ? 'sha' : hash, 7)}`
        + `${padToWidth(sa.established ? ISAKMP_AUTHENTICATION[sa.authentication] : '', 5)}${padToWidth(String(sa.dhGroup), 3)}`
        + `${padToWidth(sa.established ? formatClockDuration(sa.lifetimeSeconds - sa.ageSeconds) : '0', 9)}${capabilitiesOf(sa)}`.trimEnd(),
      `       Engine-id:Conn-id =  ${sa.established ? `SW:${sa.connId - ISAKMP_CONN_ID_BASE}` : '????'}`,
      '',
    );
  }
  lines.push('IPv6 Crypto ISAKMP SA', '');
  return lines.join('\n');
}

export const ISAKMP_CONN_ID_BASE = 1000;

function capabilitiesOf(sa: IkeSaView): string {
  return `${sa.liveness ? 'D' : ''}${sa.natTraversal ? 'N' : ''}`;
}

const IKEV2_HEADER = 'Tunnel-id Local                 Remote                fvrf/ivrf            Status ';

function ikev2Cipher(word: string): string {
  const { family, keyBits } = cipherShapeOf(word);
  if (family === 'AES-CBC' || family === 'AES-GCM') return `${family}, keysize: ${keyBits}`;
  return family === 'OTHER' ? word.toUpperCase() : family;
}

function ikev2Hash(word: string): string {
  const name = hashNameOf(word);
  if (name === 'sha1') return 'SHA96';
  if (name === 'md5') return 'MD596';
  return (name ?? word).toUpperCase();
}

function ikev2SaLines(sa: IkeSaView, tunnelId: number, detail: boolean): string[] {
  const combined = cipherShapeOf(sa.encryption).family === 'AES-GCM';
  const auth = (sa.eap?.serverSigns ?? sa.authentication !== 'pre-share') ? 'RSA' : 'PSK';
  const sign = sa.eap?.proves === 'local' ? 'EAP' : auth;
  const verify = sa.eap?.proves === 'remote' ? 'EAP' : auth;
  const agreed = sa.prf ?? sa.integrity;
  const prf = (hashNameOf(agreed) ?? agreed).toUpperCase();
  const lines = [
    `${padToWidth(String(tunnelId), 10)}${padToWidth(`${sa.localAddress}/${sa.port}`, 22)}${padToWidth(`${sa.remoteAddress}/${sa.port}`, 22)}`
      + `${padToWidth(`${sa.fvrf ?? 'none'}/none`, 21)}${padToWidth(sa.state, 7)}`,
    `      Encr: ${ikev2Cipher(sa.encryption)}, PRF: ${prf}, Hash: ${combined ? 'None' : ikev2Hash(sa.integrity)}, `
      + `DH Grp:${sa.dhGroup}, Auth sign: ${sign}, Auth verify: ${verify}`,
    `      Life/Active Time: ${sa.lifetimeSeconds}/${sa.ageSeconds} sec`,
  ];
  if (!detail) return lines;
  const own = (sa.initiator ? 2 : 0) + sa.livenessRequests;
  const peer = sa.initiator ? 0 : 2;
  const pair = (label: string, local: number, remote: number): string =>
    `      Local ${padToWidth(`${label}:`, 13)}${padToWidth(String(local), 15)}Remote ${padToWidth(`${label}:`, 13)}${remote}`;
  return [
    ...lines,
    `      CE id: ${sa.connId}, Session-id: ${tunnelId}`,
    '      Status Description: Negotiation done',
    `      Local spi: ${sa.localSpi}       Remote spi: ${sa.remoteSpi ?? ''}`,
    `      Local id: ${sa.localIdentity}`,
    `      Remote id: ${sa.remoteIdentity}`,
    ...(sa.eap?.identity === undefined ? [] : [`      Remote EAP id: ${sa.eap.identity}`]),
    pair('req msg id', own, peer),
    pair('next msg id', own, peer),
    pair('req queued', own, peer),
    pair('window', 5, 5),
    `      DPD configured for ${sa.liveness?.intervalSeconds ?? 0} seconds, retry ${sa.liveness?.retryIntervalSeconds ?? sa.liveness?.retries ?? 0}`,
    '      Fragmentation not  configured.',
    '      Dynamic Route Update: enabled',
    '      Extended Authentication not configured.',
    `      NAT-T is ${sa.natTraversal ? '' : 'not '}detected`,
    '      Cisco Trust Security SGT is disabled',
    `      Initiator of SA : ${sa.initiator ? 'Yes' : 'No'}`,
  ];
}

export function renderIosIkev2Sas(sas: readonly IkeSaView[], detail: boolean): string {
  const lines = [' IPv4 Crypto IKEv2  SA ', ''];
  sas.forEach((sa, index) => lines.push(IKEV2_HEADER, ...ikev2SaLines(sa, index + 1, detail), ''));
  lines.push(' IPv6 Crypto IKEv2  SA ', '');
  return lines.join('\n');
}

function childSaLines(view: IpsecSaView, detail: boolean): string[] {
  const { sa } = view;
  const range = (end: SelectorEnd): string =>
    `${end.address}/${end.port} - ${lastAddressOf(end)}/${end.port === 0 ? 65535 : end.port}`;
  const spi = (value: number, present: boolean): string => (present ? `0x${(value >>> 0).toString(16).toUpperCase()}` : '0x0');
  const lines = [
    `Child sa: local selector  ${range(localEnd(sa.trafficSelectors))}`,
    `          remote selector ${range(remoteEnd(sa.trafficSelectors))}`,
    `          ESP spi in/out: ${spi(sa.spiIn, sa.hasESP)}/${spi(sa.spiOut, sa.hasESP)}  `,
  ];
  if (!detail) return lines;
  const keys = sa.cryptoKeys;
  const mac = (algorithm: string): string => (hashNameOf(algorithm) === null ? 'None' : ikev2Hash(algorithm));
  return [
    ...lines,
    `          AH spi in/out: ${spi(sa.spiIn, sa.hasAH)}/${spi(sa.spiOut, sa.hasAH)}  `,
    '          CPI in/out: 0x0/0x0  ',
    `          Encr: ${ikev2Cipher(keys.espEncAlgorithm)}, esp_hmac: ${mac(keys.espAuthAlgorithm)}`,
    `          ah_hmac: ${mac(keys.ahAuthAlgorithm)}, comp: IPCOMP_NONE, mode ${sa.mode.toLowerCase()}`,
  ];
}

export function renderIosIkev2Sessions(
  sas: readonly IkeSaView[], children: readonly IpsecSaView[], detail: boolean,
): string {
  const lines = [' IPv4 Crypto IKEv2 Session ', ''];
  sas.forEach((sa, index) => {
    const own = children.filter((child) => child.sa.peerIP === sa.remoteAddress);
    lines.push(
      `Session-id:${index + 1}, Status:${own.length > 0 ? 'UP-ACTIVE' : 'UP-IDLE'}, IKE count:1, CHILD count:${own.length}`,
      '', IKEV2_HEADER, ...ikev2SaLines(sa, index + 1, detail),
      ...own.flatMap((child) => childSaLines(child, detail)), '',
    );
  });
  lines.push(' IPv6 Crypto IKEv2 Session ', '');
  return lines.join('\n');
}

function engineCipher(word: string): string {
  const { family, keyBits } = cipherShapeOf(word);
  if (family === 'AES-CBC') return keyBits === 128 ? 'AES' : `AES${keyBits}`;
  if (family === 'AES-GCM') return keyBits === 128 ? 'AES-GCM' : `AES${keyBits}-GCM`;
  return family === 'OTHER' ? word.toUpperCase() : family;
}

function engineHash(word: string): string | null {
  const name = hashNameOf(word);
  if (name === null) return null;
  return name === 'sha1' ? 'SHA' : name.toUpperCase();
}

interface EngineConnection {
  readonly id: number;
  readonly interfaceName: string;
  readonly type: 'IPsec' | 'IKE';
  readonly algorithm: string;
  readonly encrypted: number;
  readonly decrypted: number;
  readonly address: string;
}

const ENGINE_TABLE: TableStyle = { gap: 1, rule: false };

const ENGINE_COLUMNS: readonly TableColumn<EngineConnection>[] = [
  { header: 'ID', width: 5, align: 'right', value: (row) => String(row.id) },
  { header: 'Interface', width: 10, value: (row) => row.interfaceName },
  { header: 'Type', width: 5, value: (row) => row.type },
  { header: 'Algorithm', width: 24, value: (row) => row.algorithm },
  { header: 'Encrypt', width: 8, align: 'right', value: (row) => String(row.encrypted) },
  { header: 'Decrypt', width: 8, align: 'right', value: (row) => String(row.decrypted) },
  { header: 'IP-Address', value: (row) => row.address },
];

function engineConnections(children: readonly IpsecSaView[], sas: readonly IkeSaView[]): EngineConnection[] {
  const rows = children.flatMap((view): EngineConnection[] => {
    const { sa } = view;
    const keys = sa.cryptoKeys;
    const algorithm = [
      ...(sa.hasESP && keys.espEncAlgorithm !== 'null' ? [engineCipher(keys.espEncAlgorithm)] : []),
      engineHash(keys.espAuthAlgorithm), engineHash(keys.ahAuthAlgorithm),
    ].filter((part): part is string => part !== null).join('+');
    const common = {
      interfaceName: shortCryptoInterfaceName(view.interfaceName), type: 'IPsec' as const, algorithm, address: sa.localIP,
    };
    return [
      { ...common, id: view.inboundConnId, encrypted: 0, decrypted: sa.pktsDecaps },
      { ...common, id: view.outboundConnId, encrypted: sa.pktsEncaps, decrypted: 0 },
    ];
  });
  const ike = sas.filter((sa) => sa.established).map((sa): EngineConnection => ({
    id: sa.connId, interfaceName: '<none>', type: 'IKE',
    algorithm: [engineHash(sa.integrity), engineCipher(sa.encryption)].filter((part) => part !== null).join('+'),
    encrypted: 0, decrypted: 0, address: sa.localAddress,
  }));
  return [...rows, ...ike].sort((a, b) => a.id - b.id);
}

export function renderIosEngineConnections(children: readonly IpsecSaView[], sas: readonly IkeSaView[]): string {
  return ['Crypto Engine Connections', '', ...renderTable(engineConnections(children, sas), ENGINE_COLUMNS, ENGINE_TABLE)].join('\n');
}

export type AccessListRules = (accessList: string) => readonly string[];

export function renderIosCryptoMaps(policies: readonly IpsecPolicyView[], rulesOf: AccessListRules): string {
  const lines: string[] = [];
  for (const policy of policies) {
    for (const { sequence, entry, currentPeer, lifetimeKilobytes, lifetimeSeconds, transformSets } of policy.entries) {
      lines.push(`Crypto Map "${policy.name}" ${sequence} ipsec-isakmp`);
      const complete = entry.peers.length > 0 && entry.aclName.length > 0;
      if (!complete) {
        lines.push('\tWARNING: This crypto map is in an incomplete state!', '\t\t(missing peer or access-list definitions)');
      }
      for (const peer of entry.peers) lines.push(`\tPeer = ${peer}`);
      if (entry.ikev2ProfileName) lines.push(`\tIKEv2 Profile: ${entry.ikev2ProfileName}`);
      if (entry.aclName) {
        lines.push(`\tExtended IP access list ${entry.aclName}`);
        for (const rule of rulesOf(entry.aclName)) lines.push(`\t    access-list ${entry.aclName} ${rule}`);
      } else {
        lines.push('\tNo matching address list set.');
      }
      if (currentPeer) lines.push(`\tCurrent peer: ${currentPeer}`);
      lines.push(`\tSecurity association lifetime: ${lifetimeKilobytes} kilobytes/${lifetimeSeconds} seconds`);
      lines.push(`\tPFS (Y/N): ${entry.pfsGroup ? 'Y' : 'N'}`);
      if (entry.pfsGroup) lines.push(`\tDH group: ${entry.pfsGroup}`);
      lines.push('\tTransform sets={');
      for (const set of transformSets) lines.push(`\t\t${set.name}: { ${set.transforms.join(' ')} } ,`);
      lines.push('\t}', `\tInterfaces using crypto map ${policy.name}:`);
      for (const name of policy.interfaces) lines.push(`\t\t${name}`);
      lines.push('');
    }
    for (const reference of policy.dynamicReferences) {
      lines.push(`Crypto Map "${policy.name}" ${reference.sequence} ipsec-isakmp dynamic ${reference.mapName}`, '');
    }
  }
  return lines.join('\n').trimEnd();
}
