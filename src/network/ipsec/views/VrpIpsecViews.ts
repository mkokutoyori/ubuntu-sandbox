import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { cipherShapeOf, dhGroupBits, dhGroupNumber, hashNameOf, isEllipticGroup, type HashName } from './IkeAlgorithms';
import type {
  IkeProposalView, IkeSaView, NegotiationFailure, IpsecDefaultsView, IpsecPolicyEntryView, IpsecPolicyView, IpsecProposalView, IpsecSaView,
} from './IpsecReadModel';
import { localEnd, remoteEnd, type SelectorEnd } from './SelectorText';
import type { DPDConfig } from '../IPSecTypes';
import type { VrpIkePeer } from './VrpIkePeer';

const SA_RULE = `  ${'-'.repeat(82)}`;
const PROPOSAL_RULE = '-'.repeat(43);

const FLAG_DESCRIPTION = [
  '  Flag Description:',
  '  RD--READY   ST--STAYALIVE   RL--REPLACED   FD--FADING   TO--TIMEOUT',
  '  HRT--HEARTBEAT   LKG--LAST KNOWN GOOD SEQ NO.   BCK--BACKED UP',
  '  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING',
];

function flagsOf(sa: IkeSaView): string {
  if (!sa.established) return '';
  return sa.initiator ? 'RD|ST|A' : 'RD|A';
}

function saRow(connId: number, sa: IkeSaView, phase: 1 | 2): string {
  const cells = [
    padToWidth(String(connId), 13), padToWidth(`${sa.remoteAddress}:${sa.port}`, 21),
    padToWidth(flagsOf(sa), 9), padToWidth(`v${sa.version}:${phase}`, 7),
  ];
  if (sa.established) cells.push(padToWidth(identityTypeLabel(sa.remoteIdentity), 11), sa.remoteIdentity);
  return `    ${cells.join(' ')}`.trimEnd();
}

function identityTypeLabel(identity: string): string {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(identity)) return 'IP';
  return identity.includes('@') ? 'USER-FQDN' : 'FQDN';
}

export function renderVrpIkeSas(sas: readonly IkeSaView[], children: readonly IpsecSaView[]): string {
  const rows = sas.flatMap((sa) => [
    ...children.filter((child) => child.sa.peerIP === sa.remoteAddress).map((child) => saRow(child.inboundConnId, sa, 2)),
    saRow(sa.connId, sa, 1),
  ]);
  return [
    'IKE SA information :',
    '    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID',
    SA_RULE,
    ...rows,
    '',
    `   Number of IKE SA : ${rows.length}`,
    SA_RULE,
    '',
    ...FLAG_DESCRIPTION,
  ].join('\n');
}

const HASH_LABEL: Readonly<Record<HashName, string>> = Object.freeze({
  md5: 'MD5', sha1: 'SHA1', sha256: 'SHA2-256', sha384: 'SHA2-384', sha512: 'SHA2-512',
});

function hashLabel(word: string): string {
  const name = hashNameOf(word);
  return name === null ? word.toUpperCase() : HASH_LABEL[name];
}

function cipherLabel(word: string): string {
  const { family, keyBits } = cipherShapeOf(word);
  if (family === 'AES-CBC') return `AES-${keyBits}`;
  if (family === 'AES-GCM') return `AES-GCM-${keyBits}`;
  return family === 'OTHER' ? word.toUpperCase() : family;
}

export type InterfaceLabel = (interfaceName: string) => string;

export interface VrpClock {
  dateTime(epochMs: number): string;
}

export function renderVrpIkeSasVerbose(sas: readonly IkeSaView[], clock: VrpClock): string {
  const rule = '-'.repeat(48);
  return sas.filter((sa) => sa.established).map((sa) => {
    const initiatorCookie = sa.initiator ? sa.localSpi : sa.remoteSpi;
    const responderCookie = sa.initiator ? sa.remoteSpi : sa.localSpi;
    return [
      rule,
      'Ike Sa phase   : 1',
      `Establish Time : ${clock.dateTime(sa.establishedAtMs)}`,
      `IKE Peer Name  : ${sa.peerName ?? ''}`,
      `Connection Id  : ${sa.connId}`,
      `Version        : v${sa.version}`,
      'Flow VPN       :',
      'Peer VPN       :',
      rule,
      ...(initiatorCookie ? [`Intiator Cookie         : 0x${initiatorCookie.toLowerCase()}`] : []),
      ...(responderCookie ? [`Responder Cookie        : 0x${responderCookie.toLowerCase()}`] : []),
      `Local Address           : ${sa.localAddress}`,
      `Remote Address          : ${sa.remoteAddress}`,
      `Encryption Algorithm    : ${cipherLabel(sa.encryption)}`,
      `Authentication Algorithm: ${hashLabel(sa.integrity)}`,
      `Authentication Method   : ${sa.authentication === 'pre-share' ? 'Pre-Shared key' : 'RSA signature'}`,
      `DPD Capability          : ${sa.liveness ? 'yes' : 'no'}`,
      `DPD Enable              : ${sa.liveness ? 'yes' : 'no'}`,
      `Remaining Duration      : ${sa.lifetimeSeconds - sa.ageSeconds}`,
      `Flags                   : ${flagsOf(sa)}`,
      `Remote Id               : ${sa.remoteIdentity}`,
      ...(sa.natTraversal ? ['NAT Traversal Version   : RFC3947'] : []),
      rule,
    ].join('\n');
  }).join('\n');
}

function ikeCipherLabel(word: string): string {
  const { family, keyBits } = cipherShapeOf(word);
  if (family === 'AES-CBC' || family === 'AES-GCM') return `${family}-${keyBits}`;
  return family === 'OTHER' ? word.toUpperCase() : `${family}-CBC`;
}

function dhLabel(group: number): string {
  return `${isEllipticGroup(group) ? 'ECP' : 'MODP'}-${dhGroupBits(group)}`;
}

export function renderVrpIkeProposals(proposals: readonly IkeProposalView[]): string {
  const lines = [`Number of IKE Proposals: ${proposals.length}`];
  for (const proposal of proposals) {
    lines.push(
      '', PROPOSAL_RULE, ` IKE Proposal: ${proposal.priority}`,
      `  Authentication method      : ${proposal.auth === 'pre-share' ? 'pre-shared' : 'rsa-signature'}`,
      `  Authentication algorithm   : ${hashLabel(proposal.hash)}`,
      `  Encryption algorithm       : ${ikeCipherLabel(proposal.encryption)}`,
      `  DH group                   : ${dhLabel(proposal.group)}`,
      `  SA duration                : ${proposal.lifetime}`,
      `  PRF                        : PRF-HMAC-${hashLabel(proposal.prf ?? proposal.hash)}`,
      PROPOSAL_RULE,
    );
  }
  return lines.join('\n');
}

export const VRP_DPD_DEFAULTS = { interval: 30, retryInterval: 15, retries: 3, mode: 'periodic' } as const satisfies DPDConfig;

const VERSION_LABEL = { 1: 'Version one', 2: 'Version two', both: 'Version one and two' } as const;
const VERSION_SHORT = { 1: 'v1', 2: 'v2', both: 'v1v2' } as const;

export function renderVrpIkePeers(peers: readonly VrpIkePeer[], defaults: IpsecDefaultsView): string {
  const lines = [`Number of IKE peers: ${peers.length}`, ''];
  const field = (label: string, value: string): string => `   ${padToWidth(label, 27)}: ${value}`.trimEnd();
  for (const peer of peers) {
    lines.push(
      '-'.repeat(42),
      field('Peer name', peer.name),
      field('IKE version', VERSION_LABEL[peer.version]),
      field('Pre-shared-key', peer.shownKey),
      field('Proposal', peer.proposal === null ? '' : String(peer.proposal)),
      field('Local ID type', identityLabel(peer.localIdType)),
      field('DPD', defaults.liveness ? 'Enable' : 'Disable'),
      field('DPD mode', defaults.liveness?.onDemand ? 'On-demand' : 'Periodic'),
      field('DPD idle time', String(defaults.liveness?.intervalSeconds ?? VRP_DPD_DEFAULTS.interval)),
      field('DPD retransmit interval', String(defaults.liveness?.retryIntervalSeconds ?? VRP_DPD_DEFAULTS.retryInterval)),
      field('DPD retry limit', String(defaults.liveness?.retries ?? VRP_DPD_DEFAULTS.retries)),
      field('Peer ID type', peer.remoteIdType ? identityLabel(peer.remoteIdType) : ''),
      field('Host name', ''),
      field('Peer IP address', peer.remoteAddress ?? ''),
      field('VPN name', ''),
      field('Local IP address', peer.localAddress ?? ''),
      field('Local ID', peer.localId ?? ''),
      field('Local name', peer.localName ?? ''),
      field('Remote name', peer.remoteId ?? ''),
      field('NAT-traversal', defaults.natTraversal ? 'Enable' : 'Disable'),
      field('PKI realm', 'NULL'),
    );
  }
  if (peers.length > 0) lines.push('-'.repeat(42));
  return lines.join('\n');
}

function identityLabel(type: string): string {
  return type.toUpperCase();
}

export function renderVrpIkePeersBrief(peers: readonly VrpIkePeer[]): string {
  const rule = '-'.repeat(75);
  return [
    `Current ike peer number: ${peers.length}`,
    rule,
    'Peer name        Version  Exchange-mode   Proposal   Id-type   RemoteAddr',
    rule,
    ...peers.map((peer) => [
      padToWidth(peer.name, 16), padToWidth(VERSION_SHORT[peer.version], 8), padToWidth(peer.exchangeMode, 15),
      padToWidth(peer.proposal === null ? '' : String(peer.proposal), 10),
      padToWidth(identityLabel(peer.localIdType), 9), peer.remoteAddress ?? '',
    ].join(' ').trimEnd()),
  ].join('\n');
}

function transformNames(proposal: IpsecProposalView): { encryption?: string; authentication?: string; header?: string } {
  return {
    encryption: proposal.transforms.find((word) => word.startsWith('esp-') && !word.endsWith('-hmac')),
    authentication: proposal.transforms.find((word) => word.startsWith('esp-') && word.endsWith('-hmac')),
    header: proposal.transforms.find((word) => word.startsWith('ah-')),
  };
}

const PROPOSAL_HASH_LABEL: Readonly<Record<HashName, string>> = Object.freeze({
  md5: 'MD5-HMAC-96', sha1: 'SHA1-HMAC-96', sha256: 'SHA2-HMAC-256', sha384: 'SHA2-HMAC-384', sha512: 'SHA2-HMAC-512',
});

function proposalHash(word: string | undefined): string {
  const name = word === undefined ? null : hashNameOf(word);
  return name === null ? '' : PROPOSAL_HASH_LABEL[name];
}

export function renderVrpIpsecProposals(proposals: readonly IpsecProposalView[]): string {
  const lines = ['', `Number of proposals: ${proposals.length}`];
  for (const proposal of proposals) {
    const { encryption, authentication, header } = transformNames(proposal);
    const hasEsp = encryption !== undefined || authentication !== undefined;
    const transform = header === undefined ? 'esp-new' : hasEsp ? 'ah-esp-new' : 'ah-new';
    lines.push(
      '', `IPSec proposal name: ${proposal.name}`,
      ` Encapsulation mode: ${proposal.mode === 'transport' ? 'Transport' : 'Tunnel'}`,
      ` Transform         : ${transform}`,
    );
    if (header !== undefined) lines.push(` AH protocol       : Authentication ${proposalHash(header)}`);
    if (transform !== 'ah-new') {
      lines.push(
        ` ESP protocol      : Authentication ${proposalHash(authentication)}`.trimEnd(),
        `                     Encryption     ${encryption === undefined ? '' : cipherLabel(encryption)}`.trimEnd(),
      );
    }
  }
  return lines.join('\n');
}

function pfsLabel(word: string | undefined): string {
  const group = dhGroupNumber(word);
  return group === null ? 'None' : `DH group ${group}`;
}

function policyEntryLines(view: IpsecPolicyEntryView, defaults: IpsecDefaultsView): string[] {
  const { entry } = view;
  return [
    `    Sequence number: ${view.sequence}`,
    `    Security data flow: ${entry.aclName}`,
    `    Peer name    :  ${entry.ikePeerName ?? entry.peers.join(' ')}`,
    `    Perfect forward secrecy: ${pfsLabel(entry.pfsGroup)}`,
    `    Proposal name:  ${view.transformSets.map((set) => set.name).join(' ')}`,
    `    IPSec SA local duration(time based): ${view.lifetimeSeconds} seconds`,
    `    IPSec SA local duration(traffic based): ${view.lifetimeKilobytes} kilobytes`,
    `    Anti-replay window size     : ${defaults.replayWindowSize}`,
    '    SA trigger mode: Automatic',
    '    Route inject: None',
    '    Qos pre-classify: Disable',
    '    Qos group: -',
  ].map((line) => line.trimEnd());
}

export function renderVrpIpsecPolicies(
  policies: readonly IpsecPolicyView[], defaults: IpsecDefaultsView, label: InterfaceLabel,
): string {
  const rule = '='.repeat(43);
  return policies.map((policy) => [
    rule,
    `IPSec policy group: "${policy.name}"`,
    ...(policy.interfaces.length > 0 ? policy.interfaces.map((name) => `Using interface: ${label(name)}`) : ['Using interface:']),
    rule,
    ...policy.entries.flatMap((entry) => ['', ...policyEntryLines(entry, defaults)]),
  ].join('\n')).join('\n\n');
}

export function renderVrpIpsecPoliciesBrief(policies: readonly IpsecPolicyView[]): string {
  const rows = policies.flatMap((policy) => policy.entries.map(({ sequence, entry }) =>
    `${padToWidth(`${policy.name}-${sequence}`, 21)} ${padToWidth('isakmp', 8)} ${padToWidth(entry.aclName, 4)} ${entry.ikePeerName ?? ''}`.trimEnd()));
  return [
    `Number of policies group : ${policies.length}`,
    `Number of policies       : ${rows.length}`,
    '',
    'Policy name           Mode     ACL   Peer name   Local address    Remote address',
    '-'.repeat(80),
    ...rows,
  ].join('\n');
}

export function renderVrpIpsecInterfaces(
  policies: readonly IpsecPolicyView[], profiles: ReadonlyArray<{ readonly interfaceName: string; readonly profileName: string }>,
  label: InterfaceLabel,
): string {
  const rule = '-'.repeat(48);
  const block = (name: string, interfaceName: string, sequence: string, type: string): string[] => [
    `  IPSec policy        : ${name}`, `  Using interface     : ${label(interfaceName)}`,
    `  IPSec policy number : ${sequence}`.trimEnd(), `  IPSec policy Type   : ${type}`, rule,
  ];
  const blocks = [
    ...policies.flatMap((policy) => policy.interfaces.flatMap((name) =>
      policy.entries.flatMap((entry) => block(policy.name, name, String(entry.sequence), 'policy')))),
    ...profiles.flatMap((bound) => block(bound.profileName, bound.interfaceName, '', 'profile')),
  ];
  return blocks.length === 0 ? '' : [rule, ...blocks].join('\n');
}

const TRUNCATED_HASH_LABEL: Readonly<Record<HashName, string>> = Object.freeze({
  md5: 'MD5-96', sha1: 'SHA1-96', sha256: 'SHA2-256-128', sha384: 'SHA2-384-192', sha512: 'SHA2-512-256',
});

function truncatedHash(algorithm: string): string {
  const name = hashNameOf(algorithm);
  return name === null ? '' : TRUNCATED_HASH_LABEL[name];
}

const LEGACY_KEY_BITS: Readonly<Record<string, string>> = Object.freeze({ '3DES': '3DES-192', DES: 'DES-64' });

function espProposal(view: IpsecSaView): string {
  const { espEncAlgorithm, espAuthAlgorithm } = view.sa.cryptoKeys;
  const label = cipherLabel(espEncAlgorithm);
  return [`ESP-ENCRYPT-${LEGACY_KEY_BITS[label] ?? label}`, truncatedHash(espAuthAlgorithm)].join(' ').trimEnd();
}

function holdingTime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  return `${days}d ${hours}h ${Math.floor((seconds % 3600) / 60)}m ${seconds % 60}s`;
}

function flowText(end: SelectorEnd, protocol: number): string {
  return `${end.address}/${end.mask} ${protocol}/${end.port}`;
}

function spiText(spi: number): string {
  return `${spi >>> 0} (0x${(spi >>> 0).toString(16)})`;
}

function saBlock(view: IpsecSaView, protocol: 'ESP' | 'AH', proposal: string): string[] {
  const { sa } = view;
  const port = sa.natT ? 'Y' : 'N';
  const received = sa.pktsDecaps + sa.recvErrors;
  return [
    '',
    `    [Outbound ${protocol} SAs]`,
    `      SPI: ${spiText(sa.spiOut)}`,
    `      Proposal: ${proposal}`,
    `      SA remaining key duration (kilobytes/sec): ${view.outboundRemainingKilobytes ?? 0}/${view.remainingSeconds}`,
    `      Outpacket count       : ${sa.pktsEncaps + sa.sendErrors}`,
    `      Outpacket encap count : ${sa.pktsEncaps}`,
    `      Outpacket drop count  : ${sa.sendErrors}`,
    '      Slice Failure: 0',
    `      Max sent sequence-number: ${sa.outboundSeqNum}`,
    `      UDP encapsulation used for NAT traversal: ${port}`,
    '',
    `    [Inbound ${protocol} SAs]`,
    `      SPI: ${spiText(sa.spiIn)}`,
    `      Proposal: ${proposal}`,
    `      SA remaining key duration (kilobytes/sec): ${view.inboundRemainingKilobytes ?? 0}/${view.remainingSeconds}`,
    `      Inpacket count        : ${received}`,
    `      Inpacket decap count  : ${sa.pktsDecaps}`,
    `      Inpacket drop count   : ${sa.recvErrors}`,
    `      Authentication Failure: ${Math.max(0, sa.recvErrors - sa.pktsReplay)}`,
    `      Replay Failure: ${sa.pktsReplay}`,
    '      Decrypt Check Failure: 0',
    `      Max received sequence-number: ${sa.replayWindowLastSeq}`,
    `      UDP encapsulation used for NAT traversal: ${port}`,
    `      Anti-replay : ${sa.replayWindowSize > 0 ? 'Enable' : 'Disable'}`,
    ...(sa.replayWindowSize > 0 ? [`      Anti-replay window size: ${sa.replayWindowSize}`] : []),
  ];
}

export type AccessListRuleNumber = (accessList: string) => number | null;

export function renderVrpIpsecSas(
  views: readonly IpsecSaView[], ruleOf: AccessListRuleNumber, label: InterfaceLabel,
): string {
  const banner = '='.repeat(31);
  const lines = ['ipsec sa information:'];
  let heading = '';
  for (const view of views) {
    const { sa } = view;
    if (heading !== view.interfaceName) {
      lines.push(...(heading ? [''] : []), banner, `Interface: ${label(view.interfaceName)}`, banner);
      heading = view.interfaceName;
    } else {
      lines.push('');
    }
    const port = sa.natT ? 4500 : 500;
    lines.push(
      ` ${'-'.repeat(29)}`,
      `  IPSec policy name: "${view.policyName}"`,
      `  Sequence number  : ${view.policySequence}`,
      `  Acl group        : ${sa.aclName}`,
      `  Acl rule         : ${ruleOf(sa.aclName) ?? ''}`.trimEnd(),
      `  Mode             : ${view.policyKind === 'template' ? 'Template' : 'ISAKMP'}`,
      `  ${'-'.repeat(29)}`,
      `    Connection ID     : ${view.inboundConnId}`,
      `    Encapsulation mode: ${sa.mode}`,
      `    Holding time      : ${holdingTime(view.ageSeconds)}`,
      `    Tunnel local      : ${sa.localIP}:${port}`,
      `    Tunnel remote     : ${sa.peerIP}:${port}`,
      `    Flow source       : ${flowText(localEnd(sa.trafficSelectors), sa.trafficSelectors.protocol)}`,
      `    Flow destination  : ${flowText(remoteEnd(sa.trafficSelectors), sa.trafficSelectors.protocol)}`,
      ...(sa.hasESP ? saBlock(view, 'ESP', espProposal(view)) : []),
      ...(sa.hasAH ? saBlock(view, 'AH', `AH-${truncatedHash(sa.cryptoKeys.ahAuthAlgorithm)}`) : []),
    );
  }
  return lines.join('\n');
}

export function renderVrpIpsecSasBrief(views: readonly IpsecSaView[]): string {
  const rule = '-'.repeat(82);
  const row = (source: string, destination: string, spi: number, protocol: string, algorithm: string): string =>
    `  ${padToWidth(source, 16)} ${padToWidth(destination, 16)} ${padToWidth(String(spi >>> 0), 11)} ${padToWidth('', 4)} ${padToWidth(protocol, 9)} ${algorithm}`;
  const rows = views.flatMap(({ sa }) => {
    const underscore = (label: string): string => label.replace(/-/g, '_');
    const both = (protocol: string, algorithm: string): string[] => [
      row(sa.peerIP, sa.localIP, sa.spiIn, protocol, algorithm), row(sa.localIP, sa.peerIP, sa.spiOut, protocol, algorithm),
    ];
    const authentication = truncatedHash(sa.cryptoKeys.espAuthAlgorithm);
    return [
      ...(sa.hasAH ? both('AH', `A:${underscore(truncatedHash(sa.cryptoKeys.ahAuthAlgorithm))}`) : []),
      ...(sa.hasESP ? both('ESP', `E:${cipherLabel(sa.cryptoKeys.espEncAlgorithm)}${authentication ? ` A:${underscore(authentication)}` : ''}`) : []),
    ];
  });
  return [
    'IPSec SA information:',
    `  ${padToWidth('Src address', 16)} ${padToWidth('Dst address', 16)} ${padToWidth('SPI', 11)} ${padToWidth('VPN', 4)} ${padToWidth('Protocol', 9)} Algorithm`,
    `  ${rule}`, ...rows, '', `  Number of IPSec SA: ${rows.length}`, `  ${rule}`,
  ].join('\n');
}

export function renderVrpIpsecStatistics(views: readonly IpsecSaView[]): string {
  const total = (of: (view: IpsecSaView) => number): number => views.reduce((sum, view) => sum + of(view), 0);
  const replayed = total(({ sa }) => sa.pktsReplay);
  const refused = total(({ sa }) => sa.recvErrors);
  return [
    ' the security packet statistics:',
    `   input/output security packets: ${total(({ sa }) => sa.pktsDecaps)}/${total(({ sa }) => sa.pktsEncaps)}`,
    `   input/output security bytes: ${total(({ sa }) => sa.bytesDecaps)}/${total(({ sa }) => sa.bytesEncaps)}`,
    `   input/output dropped security packets: ${refused}/${total(({ sa }) => sa.sendErrors)}`,
    '   dropped security packet detail:',
    `     authentication: ${Math.max(0, refused - replayed)}, replay: ${replayed}`,
  ].join('\n');
}

const NEGOTIATION_ERRORS: ReadonlyArray<readonly [RegExp, string]> = [
  [/No matching (IKEv2 )?p(roposal|olicy)/i, 'phase1 proposal mismatch'],
  [/No matching (transform|IPSec)/i, 'phase2 proposal or pfs mismatch'],
  [/INVALID_KE|Unimplemented DH/i, 'responder dh mismatch'],
  [/TS_UNACCEPTABLE|selector/i, 'flow or peer mismatch'],
  [/PSK mismatch|AUTHENTICATION_FAILED|Certificate|CRL|RSA|identity|Peer ID/i, 'authentication fail'],
];

export function negotiationErrorOf(reason: string): string | null {
  return NEGOTIATION_ERRORS.find(([pattern]) => pattern.test(reason))?.[1] ?? null;
}

export function renderVrpIkeErrors(sas: readonly IkeSaView[], phaseTwo: readonly NegotiationFailure[], clock: VrpClock): string {
  const rule = `  ${'-'.repeat(77)}`;
  const phaseOne = sas.flatMap((sa): NegotiationFailure[] => (sa.failureReason === undefined ? []
    : [{ remoteAddress: sa.remoteAddress, port: sa.port, version: sa.version, reason: sa.failureReason, atMs: sa.establishedAtMs }]));
  const rows = [...phaseOne, ...phaseTwo].flatMap((failure) => {
    const error = negotiationErrorOf(failure.reason);
    return error === null ? [] : [`  ${padToWidth(failure.remoteAddress, 10)} ${padToWidth(String(failure.port), 9)} ${padToWidth(error, 26)} `
      + `${padToWidth(`v${failure.version}`, 11)} ${clock.dateTime(failure.atMs)}`];
  });
  return [
    ` current info Num :${rows.length}`,
    ' ike error information:',
    `  current ike Error-info number ${rows.length}`,
    rule,
    '  peer      port      error-reason                version     error-time',
    rule,
    ...rows,
  ].join('\n');
}
