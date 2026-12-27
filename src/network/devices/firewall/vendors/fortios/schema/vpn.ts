import { tunnelInterface } from './tunnelInterface';
import { isValidIPv4 } from '../../../../../core/ip';
import { implementedIkeGroups } from '../../../../../ipsec/IkeKeyExchange';
import { proposalsOfPhase, type ProposalPhase } from '../../../vpn/IpsecProposals';
import {
  address, addressMask, choice, count, enable, reference, refList, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiRejection, type FortiTableSpec,
} from './types';
import { passwordPolicyRefusal } from './passwordPolicy';
import * as rejections from './rejections';
import { emptyPresharedKey, shortPresharedKey } from './rejections';
import type { PeerType } from '../../../vpn/IpsecTunnelTable';
import type { CrlVerificationAction } from '../../../vpn/CrlPolicy';

const POLICY_BASED_HINT = 'policy-based IPsec (`config vpn ipsec phase1`, '
  + 'without `-interface`) is the legacy mode: the tunnel is not an interface, '
  + 'so it cannot carry a route and cannot be named in `srcintf`/`dstintf`. '
  + 'Fortinet recommends the route-based mode (`phase1-interface`), which this '
  + 'build implements fully.';

function proposalAttribute(help: string, phase: ProposalPhase): FortiAttributeSpec {
  return {
    name: 'proposal',
    help,
    quoted: false,
    multiValue: true,
    parts: [{
      name: 'proposal', type: 'ENUM',
      description: help,
      values: proposalsOfPhase(phase).map(keyword => ({ keyword, description: keyword })),
    }],
    defaultValue: ['aes128-sha256', 'aes256-sha256'],
  };
}

function dhGroupAttribute(): FortiAttributeSpec {
  return {
    name: 'dhgrp',
    help: 'Diffie-Hellman groups, in order of preference.',
    quoted: false,
    multiValue: true,
    parts: [{
      name: 'dhgrp', type: 'ENUM',
      description: 'Diffie-Hellman group this build computes for real.',
      values: implementedIkeGroups().map(group => ({
        keyword: String(group),
        description: `Group ${group}.`,
      })),
    }],
    defaultValue: ['14', '5'],
  };
}

const XAUTH_SERVER_TYPES: readonly string[] = ['pap', 'chap', 'auto'];

const speaksIkev1 = (view: { effective(name: string): readonly string[] }): boolean =>
  (view.effective('ike-version')[0] ?? '1') === '1';

const PEER_IDENTITY_ATTRIBUTES: readonly FortiAttributeSpec[] = [
  {
    ...choice('peertype', 'Accept this peer type.', [
      { keyword: 'any', description: 'Accept any peer ID.' },
      { keyword: 'one', description: 'Accept this peer ID.' },
      { keyword: 'dialup', description: 'Accept peer ID in dialup group.' },
      { keyword: 'peer', description: 'Accept this peer certificate.' },
      { keyword: 'peergrp', description: 'Accept this peer certificate group.' },
    ], 'any'),
    showDefault: true,
  },
  {
    ...reference('peer', 'Accept this peer certificate.', ['user peer']),
    availableWhen: (view) => view.effective('peertype')[0] === 'peer',
  },
  {
    ...reference('peergrp', 'Accept this peer certificate group.', ['user peergrp']),
    availableWhen: (view) => view.effective('peertype')[0] === 'peergrp',
  },
  {
    ...text('peerid', 'Accept this peer identity.'),
    availableWhen: (view) => view.effective('peertype')[0] === 'one',
  },
  {
    ...reference('usrgrp', 'User group name for dialup peers.', ['user group']),
    availableWhen: (view) => view.effective('peertype')[0] === 'dialup',
  },
];

export const VPN_PHASE1_INTERFACE: FortiTableSpec = {
  path: ['vpn', 'ipsec', 'phase1-interface'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 119,
  maxUserEntries(context) { return context.device.vdomCeiling('ipsec-phase1-interface'); },
  help: 'Configure VPN remote gateway.',
  attributes: [
    { ...word('name', 'IPsec remote gateway name.'), readOnly: true },
    reference('interface', 'Local physical, aggregate, or VLAN outgoing interface.',
      ['system interface']),
    choice('ike-version', 'IKE protocol version.', [
      { keyword: '1', description: 'IKEv1.' },
      { keyword: '2', description: 'IKEv2.' },
    ], '1'),
    choice('type', 'Remote gateway type.', [
      { keyword: 'static', description: 'Remote gateway has a fixed address.' },
      { keyword: 'dynamic', description: 'Remote gateway dials in.' },
      { keyword: 'ddns', description: 'Remote gateway is named by dynamic DNS.' },
    ], 'static'),
    address('remote-gw', 'Remote VPN gateway address.', '0.0.0.0'),
    {
      ...choice('mode', 'ID protection mode used to establish a secure channel.', [
        { keyword: 'aggressive', description: 'Aggressive mode.' },
        { keyword: 'main', description: 'Main mode.' },
      ], 'main'),
      availableWhen: speaksIkev1,
    },
    ...PEER_IDENTITY_ATTRIBUTES,
    text('localid', 'Identity this gateway announces to the peer.'),
    choice('authmethod', 'Authentication method.', [
      { keyword: 'psk', description: 'Pre-shared key.' },
      { keyword: 'signature', description: 'Certificate signature.' },
    ], 'psk'),
    {
      ...text('psksecret', 'Pre-shared secret for PSK authentication.'),
      quoted: true, secret: true,
      rejects: shortPresharedKey('psksecret'),
      valueRefusal: (value, env) =>
        passwordPolicyRefusal(value, env, 'ipsec-preshared-key'),
    },
    choice('ppk', 'Enable/disable IKEv2 Postquantum Preshared Key (PPK).', [
      { keyword: 'disable', description: 'Disable use of IKEv2 Postquantum Preshared Key (PPK).' },
      { keyword: 'allow', description: 'Allow, but do not require, use of IKEv2 Postquantum Preshared Key (PPK).' },
      { keyword: 'require', description: 'Require use of IKEv2 Postquantum Preshared Key (PPK).' },
    ], 'disable'),
    text('ppk-identity', 'IKEv2 Postquantum Preshared Key Identity.'),
    { ...text('ppk-secret', 'IKEv2 Postquantum Preshared Key (ASCII string or hexadecimal encoded with a leading 0x).'), quoted: true, secret: true },
    reference('certificate', 'Local certificate presented for signature authentication.',
      ['vpn certificate local']),
    proposalAttribute('Phase1 proposal.', 'phase1'),
    dhGroupAttribute(),
    count('keylife', 'Phase 1 key life in seconds.', 120, 172800, 86400),
    choice('dpd', 'Dead peer detection mode.', [
      { keyword: 'disable', description: 'Do not detect a dead peer.' },
      { keyword: 'on-idle', description: 'Probe when the link is idle.' },
      { keyword: 'on-demand', description: 'Probe when traffic has no reply.' },
    ], 'on-demand'),
    count('dpd-retryinterval', 'Seconds between dead peer probes.', 1, 60, 15),
    count('dpd-retrycount', 'Unanswered probes before the peer is declared dead.',
      0, 10, 3),
    choice('nattraversal', 'Enable/disable NAT traversal.', [
      { keyword: 'enable', description: 'Use NAT-T when a NAT is detected.' },
      { keyword: 'disable', description: 'Never use NAT-T.' },
      { keyword: 'forced', description: 'Always use NAT-T.' },
    ], 'enable'),
    enable('net-device', 'Enable/disable a per-tunnel device.'),
    enable('mode-cfg', 'Enable/disable the IKE configuration method.'),
    {
      ...choice('xauthtype', 'XAuth type.', [
        { keyword: 'disable', description: 'Disable.' },
        { keyword: 'client', description: 'Enable as client.' },
        { keyword: 'pap', description: 'Enable as server PAP.' },
        { keyword: 'chap', description: 'Enable as server CHAP.' },
        { keyword: 'auto', description: 'Enable as server auto.' },
      ], 'disable'),
      availableWhen: speaksIkev1,
      hiddenErrorAt: 'value',
      rejects: (value, view) => (value === 'client' && view?.effective('type')[0] === 'dynamic'
        ? { lines: [`command parse error before '${value}'`], code: -61, bare: true }
        : null),
    },
    {
      ...word('authusr', 'User name presented to the dial-up server.'),
      availableWhen: (view) => view.effective('xauthtype')[0] === 'client',
    },
    {
      ...text('authpasswd', 'Password presented to the dial-up server.'),
      quoted: true, secret: true,
      availableWhen: (view) => view.effective('xauthtype')[0] === 'client',
    },
    {
      ...enable('eap', 'Enable/disable IKEv2 EAP authentication.'),
      availableWhen: (view) => !speaksIkev1(view),
    },
    {
      ...choice('eap-identity', 'IKEv2 EAP peer identity type.', [
        { keyword: 'use-id-payload', description: 'Use IKEv2 IDi payload to resolve peer identity.' },
        { keyword: 'send-request', description: 'Use EAP identity request to resolve peer identity.' },
      ], 'use-id-payload'),
      availableWhen: (view) => !speaksIkev1(view) && view.effective('eap')[0] === 'enable',
    },
    {
      ...reference('authusrgrp', 'Authentication user group.', ['user group']),
      availableWhen: (view) => (view.effective('type')[0] === 'dynamic' && speaksIkev1(view)
        && XAUTH_SERVER_TYPES.includes(view.effective('xauthtype')[0] ?? 'disable'))
        || (!speaksIkev1(view) && view.effective('eap')[0] === 'enable'),
    },
    {
      ...address('ipv4-start-ip', 'First address of the client pool.'),
      availableWhen: (view) => view.effective('mode-cfg')[0] === 'enable',
    },
    {
      ...address('ipv4-end-ip', 'Last address of the client pool.'),
      availableWhen: (view) => view.effective('mode-cfg')[0] === 'enable',
    },
    {
      ...address('ipv4-netmask', 'Mask handed to the client.', '255.255.255.255'),
      availableWhen: (view) => view.effective('mode-cfg')[0] === 'enable',
    },
    {
      ...reference('ipv4-split-include', 'Subnets routed through the tunnel.',
        ['firewall address', 'firewall addrgrp']),
      availableWhen: (view) => view.effective('mode-cfg')[0] === 'enable',
    },
    {
      ...address('ipv4-dns-server1', 'First DNS server handed to the client.'),
      availableWhen: (view) => view.effective('mode-cfg')[0] === 'enable',
    },
    {
      ...address('ipv4-dns-server2', 'Second DNS server handed to the client.'),
      availableWhen: (view) => view.effective('mode-cfg')[0] === 'enable',
    },
    text('comments', 'Comment.'),
  ],
  derivedEntries: tunnelInterface,
  onCommit(object, context) {
    if (object.effective('authmethod')[0] === 'signature'
      && (object.effective('certificate')[0] ?? '') === '') {
      return 'Attribute \'certificate\' MUST be set.';
    }
    const poolFault = poolProblem(object);
    if (poolFault) return poolFault;
    const ppkMode = (object.effective('ppk')[0] ?? 'disable') as 'disable' | 'allow' | 'require';
    if (ppkMode !== 'disable') {
      if (object.effective('ike-version')[0] !== '2') return 'a post-quantum preshared key is an IKEv2 extension (RFC 8784): set ike-version 2.';
      if ((object.effective('ppk-secret')[0] ?? '') === '' || (object.effective('ppk-identity')[0] ?? '') === '') {
        return `ppk ${ppkMode} needs both ppk-identity and ppk-secret.`;
      }
    }
    if ((object.effective('authmethod')[0] ?? 'psk') === 'psk'
      && (object.effective('psksecret')[0] ?? '') === '') {
      return emptyPresharedKey('psksecret');
    }
    context.device.applyPhase1({
      ppk: ppkMode === 'disable' ? undefined : {
        mode: ppkMode,
        identity: object.effective('ppk-identity')[0] ?? '',
        secret: object.effective('ppk-secret')[0] ?? '',
      },
      name: object.key,
      boundInterface: object.effective('interface')[0] ?? '',
      ikeVersion: object.effective('ike-version')[0] === '2' ? 2 : 1,
      exchangeMode: object.effective('mode')[0] === 'aggressive' ? 'aggressive' : 'main',
      type: object.effective('type')[0] ?? 'static',
      remoteGateway: object.effective('remote-gw')[0] ?? '0.0.0.0',
      proposals: [...object.effective('proposal')],
      dhGroups: numbers(object, 'dhgrp'),
      presharedKey: object.effective('psksecret')[0] ?? '',
      keyLifeSeconds: Number.parseInt(object.effective('keylife')[0] ?? '86400', 10),
      authMethod: object.effective('authmethod')[0] === 'signature' ? 'signature' : 'psk',
      certificate: object.effective('certificate')[0] ?? '',
      dpd: object.effective('dpd')[0] ?? 'on-demand',
      dpdRetryIntervalSeconds:
        Number.parseInt(object.effective('dpd-retryinterval')[0] ?? '15', 10),
      dpdRetryCount: Number.parseInt(object.effective('dpd-retrycount')[0] ?? '3', 10),
      natTraversal: object.effective('nattraversal')[0] ?? 'enable',
      peerType: peerTypeOf(object.effective('peertype')[0]),
      peerId: object.effective('peerid')[0] || undefined,
      peerName: object.effective('peer')[0] || undefined,
      peerGroupName: object.effective('peergrp')[0] || undefined,
      localId: object.effective('localid')[0] || undefined,
      policyBased: false,
      modeCfg: object.effective('mode-cfg')[0] === 'enable',
      authUserGroup: object.effective('authusrgrp')[0] || undefined,
      dialupGroup: object.effective('usrgrp')[0] || undefined,
      poolStart: object.effective('ipv4-start-ip')[0] || undefined,
      poolEnd: object.effective('ipv4-end-ip')[0] || undefined,
      poolNetmask: object.effective('ipv4-netmask')[0] || undefined,
      splitInclude: object.effective('ipv4-split-include')[0] || undefined,
      xauthType: object.effective('xauthtype')[0] ?? 'disable',
      eap: object.effective('eap')[0] === 'enable',
      eapIdentity: object.effective('eap-identity')[0] === 'send-request' ? 'send-request' : 'use-id-payload',
      authUser: object.effective('authusr')[0] || undefined,
      authPassword: object.effective('authpasswd')[0] || undefined,
      dnsServers: [
        object.effective('ipv4-dns-server1')[0] || '',
        object.effective('ipv4-dns-server2')[0] || '',
      ].filter(entry => entry.length > 0),
      comments: object.effective('comments')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removePhase1(key);
  },
};

function poolProblem(object: FortiObjectView): string | undefined {
  if (object.effective('mode-cfg')[0] !== 'enable') return undefined;
  const start = object.effective('ipv4-start-ip')[0] ?? '';
  const end = object.effective('ipv4-end-ip')[0] ?? '';
  if (start.length === 0 || end.length === 0) return undefined;
  if (addressToNumber(end) < addressToNumber(start)) {
    return `\`ipv4-end-ip\` (${end}) is below \`ipv4-start-ip\` (${start}).`;
  }
  return undefined;
}

function addressToNumber(address: string): number {
  return address.split('.')
    .reduce((total, part) => total * 256 + Number.parseInt(part, 10), 0);
}

export const VPN_PHASE2_INTERFACE: FortiTableSpec = {
  path: ['vpn', 'ipsec', 'phase2-interface'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 121,
  maxUserEntries(context) { return context.device.vdomCeiling('ipsec-phase2-interface'); },
  help: 'Configure VPN autokey tunnel.',
  attributes: [
    { ...word('name', 'IPsec tunnel name.'), readOnly: true },
    reference('phase1name', 'Phase 1 determines the options required for phase 2.',
      ['vpn ipsec phase1-interface']),
    proposalAttribute('Phase2 proposal.', 'phase2'),
    addressMask('src-subnet', 'Local IP and mask carried by the tunnel.',
      ['0.0.0.0', '0.0.0.0']),
    addressMask('dst-subnet', 'Remote IP and mask carried by the tunnel.',
      ['0.0.0.0', '0.0.0.0']),
    choice('src-addr-type', 'Local proxy ID type.', [{ keyword: 'subnet', description: 'Subnet.' }, { keyword: 'range', description: 'IP range.' }, { keyword: 'ip', description: 'IP address.' }, { keyword: 'name', description: 'Firewall address object name.' }, { keyword: 'subnet6', description: 'IPv6 subnet.' }, { keyword: 'range6', description: 'IPv6 IP range.' }, { keyword: 'ip6', description: 'IPv6 address.' }, { keyword: 'name6', description: 'IPv6 firewall address object name.' }], 'subnet'),
    choice('dst-addr-type', 'Remote proxy ID type.', [{ keyword: 'subnet', description: 'Subnet.' }, { keyword: 'range', description: 'IP range.' }, { keyword: 'ip', description: 'IP address.' }, { keyword: 'name', description: 'Firewall address object name.' }, { keyword: 'subnet6', description: 'IPv6 subnet.' }, { keyword: 'range6', description: 'IPv6 IP range.' }, { keyword: 'ip6', description: 'IPv6 address.' }, { keyword: 'name6', description: 'IPv6 firewall address object name.' }], 'subnet'),
    enable('pfs', 'Enable/disable perfect forward secrecy.', true),
    dhGroupAttribute(),
    count('keylifeseconds', 'Phase 2 key life in seconds.', 120, 172800, 43200),
    enable('auto-negotiate', 'Enable/disable automatic initiation.'),
  ],
  onCommit(object, context) {
    if ((object.effective('phase1name')[0] ?? '') === '') {
      return "node_check_object fail! for phase1name is empty.\nAttribute 'phase1name' MUST be set.";
    }
    context.device.applyPhase2({
      name: object.key,
      phase1Name: object.effective('phase1name')[0] ?? '',
      proposals: [...object.effective('proposal')],
      sourceSubnet: object.effective('src-subnet')[0] ?? '0.0.0.0',
      sourceMask: object.effective('src-subnet')[1] ?? '0.0.0.0',
      destinationSubnet: object.effective('dst-subnet')[0] ?? '0.0.0.0',
      destinationMask: object.effective('dst-subnet')[1] ?? '0.0.0.0',
      pfs: object.effective('pfs')[0] !== 'disable',
      dhGroups: numbers(object, 'dhgrp'),
      keyLifeSeconds: Number.parseInt(object.effective('keylifeseconds')[0] ?? '43200', 10),
      autoNegotiate: object.effective('auto-negotiate')[0] === 'enable',
    });
  },
  onDelete(key, context) {
    context.device.removePhase2(key);
  },
};

export const VPN_PHASE1_POLICY: FortiTableSpec = {
  path: ['vpn', 'ipsec', 'phase1'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 620,
  help: `Configure VPN remote gateway, policy-based. ${POLICY_BASED_HINT}`,
  attributes: [
    { ...word('name', 'IPsec remote gateway name.'), readOnly: true },
    reference('interface', 'Local outgoing interface.', ['system interface']),
    address('remote-gw', 'Remote VPN gateway address.', '0.0.0.0'),
    {
      ...text('psksecret', 'Pre-shared secret.'),
      quoted: true, secret: true,
      rejects: shortPresharedKey('psksecret'),
      valueRefusal: (value, env) =>
        passwordPolicyRefusal(value, env, 'ipsec-preshared-key'),
    },
    ...PEER_IDENTITY_ATTRIBUTES,
    proposalAttribute('Phase1 proposal.', 'phase1'),
    dhGroupAttribute(),
  ],
  onCommit(object, context) {
    if ((object.effective('interface')[0] ?? '') === '' && object.effective('type')[0] !== 'dynamic') return "node_check_object fail! for interface\nAttribute 'interface' MUST be set.\n@end -651";
    if (object.effective('authmethod')[0] === 'signature'
      && (object.effective('certificate')[0] ?? '') === '') {
      return 'Attribute \'certificate\' MUST be set.';
    }
    const poolFault = poolProblem(object);
    if (poolFault) return poolFault;
    context.device.applyPhase1({
      name: object.key,
      boundInterface: object.effective('interface')[0] ?? '',
      ikeVersion: 1,
      type: 'static',
      remoteGateway: object.effective('remote-gw')[0] ?? '0.0.0.0',
      proposals: [...object.effective('proposal')],
      dhGroups: numbers(object, 'dhgrp'),
      presharedKey: object.effective('psksecret')[0] ?? '',
      keyLifeSeconds: 86400,
      authMethod: object.effective('authmethod')[0] === 'signature' ? 'signature' : 'psk',
      certificate: object.effective('certificate')[0] ?? '',
      dpd: 'on-demand',
      dpdRetryIntervalSeconds: 15,
      dpdRetryCount: 3,
      natTraversal: 'enable',
      peerType: peerTypeOf(object.effective('peertype')[0]),
      peerId: object.effective('peerid')[0] || undefined,
      peerName: object.effective('peer')[0] || undefined,
      peerGroupName: object.effective('peergrp')[0] || undefined,
      localId: object.effective('localid')[0] || undefined,
      policyBased: true,
    });
  },
  onDelete(key, context) {
    context.device.removePhase1(key);
  },
};

function peerTypeOf(raw: string | undefined): PeerType {
  if (raw === 'one' || raw === 'dialup' || raw === 'peer' || raw === 'peergrp') return raw;
  return 'any';
}

function numbers(object: FortiObjectView, attribute: string): number[] {
  return object.effective(attribute)
    .map(value => Number.parseInt(value, 10))
    .filter(Number.isFinite);
}

export const VPN_CERTIFICATE_LOCAL: FortiTableSpec = {
  path: ['vpn', 'certificate', 'local'],
  getTrailer: object => ((object.effective('certificate')[0] ?? '') === '' ? '\nError' : null),
  creationDefaults: { range: ['global'] },
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 118,
  help: 'Local keys and certificates.',
  attributes: [
    { ...word('name', 'Name of the certificate.'), readOnly: true },
    { ...text('password', 'Password as a PEM file.'), secret: true, showDefault: true },
    text('comments', 'Optional comments.'),
    { ...text('private-key', 'PEM-encoded private key.'), quoted: true },
    { ...text('certificate', 'PEM-encoded certificate.'), quoted: true, absentFromGetWhenEmpty: true },
    { ...text('state', 'Certificate Signing Request State.'), hidden: true },
    choice('range', 'Scope this certificate is visible in.', [
      { keyword: 'global', description: 'Visible to every VDOM.' },
      { keyword: 'vdom', description: 'Visible to this VDOM only.' },
    ], 'vdom'),
    choice('source', 'Where this certificate came from.', [
      { keyword: 'factory', description: 'Shipped with the unit.' },
      { keyword: 'user', description: 'Imported by an operator.' },
      { keyword: 'bundle', description: 'Part of a bundle.' },
    ], 'user'),
    { name: 'source-ip', help: 'Source IP address for communications to the SCEP server.', quoted: false, parts: [{ name: 'source-ip', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    choice('ike-localid-type', 'IKE local ID type.', [
      { keyword: 'asn1dn', description: 'ASN.1 distinguished name.' },
      { keyword: 'fqdn', description: 'Fully qualified domain name.' },
    ], 'asn1dn'),
    choice('enroll-protocol', 'Certificate enrollment protocol.', [
      { keyword: 'none', description: 'None (default).' },
      { keyword: 'scep', description: 'Simple Certificate Enrollment Protocol.' },
      { keyword: 'cmpv2', description: 'Certificate Management Protocol Version 2.' },
      { keyword: 'est', description: 'Enrollment over Secure Transport.' },
    ], 'none'),
  ],
  onCommit(object, context) {
    if ((object.effective('private-key')[0] ?? '') === '') return "The field private-key is empty!\nnode_check_object fail! for private-key\nAttribute 'private-key' MUST be set.\n@end -145";
    const refusal = context.device.applyLocalCertificate({
      name: object.key,
      certificatePem: object.effective('certificate')[0] ?? '',
      privateKeyPem: object.effective('private-key')[0] ?? '',
      comments: object.effective('comments')[0] || undefined,
    });
    if (refusal) return refusal;
  },
  onDelete(key, context) {
    context.device.removeLocalCertificate(key);
  },
};

export const VPN_CERTIFICATE_CA: FortiTableSpec = {
  path: ['vpn', 'certificate', 'ca'],
  creationDefaults: { range: ['global'] },
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 117,
  help: 'CA certificate.',
  attributes: [
    { ...word('name', 'Name of the CA certificate.'), readOnly: true },
    { ...text('ca', 'PEM-encoded CA certificate.'), quoted: true },
    choice('range', 'Scope this certificate is visible in.', [
      { keyword: 'global', description: 'Visible to every VDOM.' },
      { keyword: 'vdom', description: 'Visible to this VDOM only.' },
    ], 'vdom'),
    choice('source', 'Where this certificate came from.', [
      { keyword: 'factory', description: 'Shipped with the unit.' },
      { keyword: 'user', description: 'Imported by an operator.' },
      { keyword: 'bundle', description: 'Part of a bundle.' },
    ], 'user'),
    enable('ssl-inspection-trusted', 'Enable/disable this CA as a trusted CA for SSL inspection.', true),
    text('scep-url', 'URL of the SCEP server.'),
    text('est-url', 'URL of the EST server.'),
    { name: 'source-ip', help: 'Source IP address for communications to the SCEP server.', quoted: false, parts: [{ name: 'source-ip', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    text('ca-identifier', 'CA identifier of the SCEP server.'),
    enable('fabric-ca', 'Enable/disable synchronization of CA across Security Fabric.'),
  ],
  onCommit(object, context) {
    if ((object.effective('ca')[0] ?? '') === '') return "The field ca is empty!\nnode_check_object fail! for ca\nAttribute 'ca' MUST be set.\n@end -146";
    const refusal = context.device.applyCaCertificate({
      name: object.key,
      certificatePem: object.effective('ca')[0] ?? '',
      trusted: object.effective('ssl-inspection-trusted')[0] !== 'disable',
    });
    if (refusal) return refusal;
  },
  onDelete(key, context) {
    context.device.removeCaCertificate(key);
  },
};

export const VPN_CERTIFICATE_OCSP_SERVER: FortiTableSpec = {
  path: ['vpn', 'certificate', 'ocsp-server'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 117.1,
  help: 'OCSP server configuration.',
  fullShowsEmpty: true,
  attributes: [
    { ...word('name', 'OCSP server entry name.'), readOnly: true },
    text('url', 'OCSP server URL.'),
    { ...reference('cert', 'OCSP server certificate.', ['vpn certificate remote', 'vpn certificate ca']), quoted: true },
    text('secondary-url', 'Secondary OCSP server URL.'),
    { ...reference('secondary-cert', 'Secondary OCSP server certificate.', ['vpn certificate remote', 'vpn certificate ca']), quoted: true },
    choice('unavail-action', 'Action when server is unavailable (revoke the certificate or ignore the result of the check).', [
      { keyword: 'revoke', description: 'Revoke certificate if server is unavailable.' },
      { keyword: 'ignore', description: 'Ignore OCSP check if server is unavailable.' },
    ], 'revoke'),
    { name: 'source-ip', help: 'Source IP address for dynamic AIA and OCSP queries.', quoted: false, parts: [{ name: 'source-ip', type: 'WORD', description: 'IP address or interface name.' }], rejects: (value, object, environment) => (/^[\d.]+$/.test(value) && !isValidIPv4(value) ? { lines: ['Source IP address is invalid.', `node_check_object fail! for source-ip ${value}`], code: -8 } : rejections.addressOwnedByInterface(address => ({ lines: [`${address} does not match any interface ip in vdom root.`, `node_check_object fail! for source-ip ${address}`], code: -8 }))(value, object, environment)) },
  ],
  onCommit(object, context) {
    if ((object.effective('url')[0] ?? '') === '') return 'The server URL must not be empty\nobject set operator error, -56 discard the setting';
    context.device.applyOcspServer({
      name: object.key, url: object.effective('url')[0] ?? '', secondaryUrl: object.effective('secondary-url')[0] ?? '',
      unavailableAction: object.effective('unavail-action')[0] === 'ignore' ? 'ignore' : 'revoke',
    });
  },
  onDelete(key, context) {
    context.device.removeOcspServer(key);
  },
};

const RESIGNING_KEYS: readonly (readonly [string, string])[] = [
  ['rsa1024', '1024 bit RSA'], ['rsa2048', '2048 bit RSA'], ['dsa1024', '1024 bit DSA'], ['dsa2048', '2048 bit DSA'],
  ['ecdsa256', '256 bit ECDSA'], ['ecdsa384', '384 bit ECDSA'], ['ecdsa521', '521 bit ECDSA'],
  ['ed25519', '253 bit EdDSA'], ['ed448', '456 bit EdDSA'],
];

const crlVerificationChoice = (name: string, when: string, ignored: string, revoked: string): FortiAttributeSpec =>
  choice(name, `CRL verification option when ${when} (default = ignore).`, [
    { keyword: 'ignore', description: ignored }, { keyword: 'revoke', description: revoked },
  ], 'ignore');

const crlAction = (object: FortiObjectView, name: string): CrlVerificationAction =>
  (object.effective(name)[0] === 'revoke' ? 'revoke' : 'ignore');

const CRL_VERIFICATION: FortiTableSpec = {
  path: ['crl-verification'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 117.21,
  help: 'CRL verification options.',
  attributes: [
    crlVerificationChoice('expiry', 'CRL is expired',
      'Certificate status will be verified even if CRL is expired.', 'Certificate will be revoked if CRL is expired.'),
    crlVerificationChoice('leaf-crl-absence', 'leaf CRL is absent',
      'CRL verification against leaf certificate is ignored if CRL is absent.', 'Certificate will be revoked if CRL of leaf certificate is absent.'),
    crlVerificationChoice('chain-crl-absence', 'CRL of any certificate in chain is absent',
      'CRL verification is ignored if CRL of any certificate in chain is absent.', 'Certificate will be revoked if CRL of any certificate in chain is absent.'),
  ],
  onCommit(object, context) {
    context.device.applyCrlVerification({
      expiry: crlAction(object, 'expiry'), leafAbsence: crlAction(object, 'leaf-crl-absence'), chainAbsence: crlAction(object, 'chain-crl-absence'),
    });
  },
};

export const VPN_CERTIFICATE_SETTING: FortiTableSpec = {
  path: ['vpn', 'certificate', 'setting'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 117.2,
  help: 'VPN certificate setting.',
  attributes: [
    choice('ocsp-status', 'Enable/disable receiving certificates using the OCSP.', [
      { keyword: 'enable', description: 'OCSP is performed if CRL is not checked.' },
      { keyword: 'mandatory', description: 'If cert is not revoked by CRL, OCSP is performed.' },
      { keyword: 'disable', description: 'OCSP is not performed.' },
    ], 'disable'),
    reference('ocsp-default-server', 'Default OCSP server.', ['vpn certificate ocsp-server']),
    choice('ocsp-option', 'Specify whether the OCSP URL is from certificate or configured OCSP server.', [
      { keyword: 'certificate', description: 'Use URL from certificate.' },
      { keyword: 'server', description: 'Use URL from configured OCSP server.' },
    ], 'server'),
    enable('strict-ocsp-check', 'Enable/disable strict mode OCSP checking.'),
    choice('ssl-min-proto-version', 'Minimum supported protocol version for SSL/TLS connections (default is to follow system global setting).', [{ keyword: 'default', description: 'default' }, { keyword: 'SSLv3', description: 'SSLv3' }, { keyword: 'TLSv1', description: 'TLSv1' }], 'default'),
    enable('check-ca-cert', 'Enable/disable verification of the user certificate and pass authentication if any CA in the chain is trusted (default = enable).', true),
    enable('check-ca-chain', 'Enable/disable verification of the entire certificate chain and pass authentication only if the chain is complete and all of the CAs in the chain are trusted (default = disable).'),
    choice('subject-match', 'When searching for a matching certificate, control how to do RDN value matching with certificate subject name (default = substring).', [{ keyword: 'substring', description: 'substring' }, { keyword: 'value', description: 'value' }], 'substring'),
    choice('subject-set', 'When searching for a matching certificate, control how to do RDN set matching with certificate subject name (default = subset).', [{ keyword: 'subset', description: 'subset' }, { keyword: 'superset', description: 'superset' }], 'subset'),
    choice('cn-match', 'When searching for a matching certificate, control how to do CN value matching with certificate subject name (default = substring).', [{ keyword: 'substring', description: 'substring' }, { keyword: 'value', description: 'value' }], 'substring'),
    enable('cn-allow-multi', 'When searching for a matching certificate, allow multiple CN fields in certificate subject name (default = enable).', true),
    enable('cmp-save-extra-certs', 'Enable/disable saving extra certificates in CMP mode (default = disable).'),
    enable('cmp-key-usage-checking', 'Enable/disable server certificate key usage checking in CMP mode (default = enable).', true),
    ...RESIGNING_KEYS.map(([suffix, key]) => ({
      ...reference(`certname-${suffix}`, `${key} key certificate for re-signing server certificates for SSL inspection.`,
        ['vpn certificate local'], `Fortinet_SSL_${suffix.toUpperCase()}`),
      datasourceReference: true,
    })),
    count('cert-expire-warning', 'Number of days before a certificate expires to send a warning. Set to 0 to disable sending of the warning (0 - 100, default = 14).', 0, 100, 14),
  ],
  onCommit(object, context) {
    context.device.applyCertificateSettings({
      status: (object.effective('ocsp-status')[0] ?? 'disable') as 'disable' | 'enable' | 'mandatory',
      defaultServer: object.effective('ocsp-default-server')[0] ?? '',
      source: object.effective('ocsp-option')[0] === 'certificate' ? 'certificate' : 'server',
      strict: object.effective('strict-ocsp-check')[0] === 'enable',
    });
  },
  children: [CRL_VERIFICATION],
};

export const VPN_SSL_WEB_REALM: FortiTableSpec = {
  path: ['vpn', 'ssl', 'web', 'realm'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 631,
  help: 'Realm.',
  attributes: [
    { ...word('url-path', 'URL path to access SSL-VPN login page.'), readOnly: true },
    count('max-concurrent-user', 'Maximum concurrent users (0 - 65535, 0 means unlimited).', 0, 65535, 0),
    { ...text('login-page', 'Replacement HTML for SSL-VPN login page.'), quoted: true },
    { ...text('virtual-host', 'Virtual host name for realm.'), quoted: true },
    reference('radius-server', 'RADIUS server associated with realm.', ['user radius']),
  ],
};

export const VPN_SSL_WEB_USER_BOOKMARK: FortiTableSpec = {
  path: ['vpn', 'ssl', 'web', 'user-bookmark'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 632,
  help: 'User bookmark.',
  attributes: [
    { ...word('name', 'User and group name.'), readOnly: true },
    { ...text('custom-lang', 'Personal language.'), quoted: false, defaultValue: [''] },
  ],
};

function invalidGuid(value: string): FortiRejection | null {
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value) ? null
    : { lines: [`node_check_object fail! for guid ${value}`], code: -651 };
}

export const VPN_SSL_WEB_HOST_CHECK_SOFTWARE: FortiTableSpec = {
  path: ['vpn', 'ssl', 'web', 'host-check-software'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 633,
  help: 'Host check software.',
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    choice('os-type', 'OS type.', [
      { keyword: 'windows', description: 'Microsoft Windows operating system.' },
      { keyword: 'macos', description: 'Apple MacOS operating system.' },
    ], 'windows'),
    choice('type', 'Type.', [
      { keyword: 'av', description: 'AntiVirus.' },
      { keyword: 'fw', description: 'Firewall.' },
    ], 'av'),
    { ...text('version', 'Version.'), quoted: false, defaultValue: [''] },
    { ...text('guid', 'Globally unique ID.'), quoted: true, defaultValue: ['00000000-0000-0000-0000-000000000000'], rejects: invalidGuid },
  ],
};

export const VPN_SSL_WEB_PORTAL: FortiTableSpec = {
  path: ['vpn', 'ssl', 'web', 'portal'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 630,
  maxEntries: () => 1,
  maxEntriesAsReturnCode: true,
  help: 'Portal.',
  attributes: [
    { ...word('name', 'Portal name.'), readOnly: true },
    enable('tunnel-mode', 'Enable/disable IPv4 SSL-VPN tunnel mode.'),
    enable('ipv6-tunnel-mode', 'Enable/disable IPv6 SSL-VPN tunnel mode.'),
    enable('web-mode', 'Enable/disable SSL-VPN web mode.'),
    { name: 'allow-user-access', help: 'Allow user access to SSL-VPN applications.', quoted: false, multiValue: true,
      parts: [{ name: 'allow-user-access', type: 'ENUM', description: 'Application.', values: ['web', 'ftp', 'smb', 'sftp', 'telnet', 'ssh', 'vnc', 'rdp', 'ping'].map(keyword => ({ keyword, description: keyword })) }],
      defaultValue: ['web', 'ftp', 'smb', 'sftp', 'telnet', 'ssh', 'vnc', 'rdp', 'ping'] },
    enable('limit-user-logins', 'Enable to limit each user to one SSL-VPN session at a time.'),
    enable('forticlient-download', 'Enable/disable download option for FortiClient.', true),
    choice('ip-mode', 'Method by which users of this SSL-VPN tunnel obtain IP addresses.', [{ keyword: 'range', description: 'range' }, { keyword: 'user-group', description: 'user-group' }, { keyword: 'dhcp', description: 'dhcp' }, { keyword: 'no-ip', description: 'no-ip' }], 'range'),
    enable('auto-connect', 'Enable/disable automatic connect by client when system is up.'),
    enable('keep-alive', 'Enable/disable automatic reconnect for FortiClient connections.'),
    enable('save-password', 'Enable/disable FortiClient saving the user\'s password.'),
    refList('ip-pools', 'IPv4 firewall source address objects reserved for SSL-VPN tunnel mode clients.', ['firewall address', 'firewall addrgrp']),
    enable('split-tunneling', 'Enable/disable IPv4 split tunneling.', true),
    enable('split-tunneling-routing-negate', 'Enable to negate split tunneling routing address.'),
    refList('split-tunneling-routing-address', 'IPv4 SSL-VPN tunnel mode firewall address objects that override firewall policy destination addresses to control split-tunneling traffic.', ['firewall address', 'firewall addrgrp']),
    address('dns-server1', 'IPv4 DNS server 1.', '0.0.0.0'),
    address('dns-server2', 'IPv4 DNS server 2.', '0.0.0.0'),
    { ...text('dns-suffix', 'DNS suffix.'), quoted: true, defaultValue: [''] },
    address('wins-server1', 'IPv4 WINS server 1.', '0.0.0.0'),
    address('wins-server2', 'IPv4 WINS server 1.', '0.0.0.0'),
    refList('ipv6-pools', 'IPv6 firewall source address objects reserved for SSL-VPN tunnel mode clients.', ['firewall address6', 'firewall addrgrp6']),
    enable('ipv6-split-tunneling', 'Enable/disable IPv6 split tunneling.', true),
    enable('ipv6-split-tunneling-routing-negate', 'Enable to negate IPv6 split tunneling routing address.'),
    refList('ipv6-split-tunneling-routing-address', 'IPv6 SSL-VPN tunnel mode firewall address objects that override firewall policy destination addresses to control split-tunneling traffic.', ['firewall address6', 'firewall addrgrp6']),
    { ...word('ipv6-dns-server1', 'IPv6 DNS server 1.', '::'), rejects: rejections.invalidIpv6Address },
    { ...word('ipv6-dns-server2', 'IPv6 DNS server 2.', '::'), rejects: rejections.invalidIpv6Address },
    { ...word('ipv6-wins-server1', 'IPv6 WINS server 1.', '::'), rejects: rejections.invalidIpv6Address },
    { ...word('ipv6-wins-server2', 'IPv6 WINS server 2.', '::'), rejects: rejections.invalidIpv6Address },
    enable('client-src-range', 'Allow client to add source range for the tunnel traffic.'),
    enable('landing-page-mode', 'Enable/disable SSL-VPN landing page mode.'),
    enable('display-bookmark', 'Enable to display the web portal bookmark widget.', true),
    enable('user-bookmark', 'Enable to allow web portal users to create their own bookmarks.', true),
    choice('default-protocol', 'Application type that is set by default.', [{ keyword: 'web', description: 'web' }, { keyword: 'ftp', description: 'ftp' }, { keyword: 'telnet', description: 'telnet' }, { keyword: 'smb', description: 'smb' }, { keyword: 'vnc', description: 'vnc' }, { keyword: 'rdp', description: 'rdp' }, { keyword: 'ssh', description: 'ssh' }, { keyword: 'sftp', description: 'sftp' }], 'web'),
    enable('user-group-bookmark', 'Enable to allow web portal users to create bookmarks for all users in the same user group.', true),
    enable('display-connection-tools', 'Enable to display the web portal connection tools widget.', true),
    enable('display-history', 'Enable to display the web portal user login history widget.', true),
    enable('focus-bookmark', 'Enable to prioritize the placement of the bookmark section over the quick-connection section in the SSL-VPN application.'),
    enable('display-status', 'Enable to display the web portal status widget.', true),
    enable('rewrite-ip-uri-ui', 'Rewrite contents for URI contains IP and /ui/ (default = disable).'),
    { ...text('heading', 'Web portal heading message.'), quoted: true, defaultValue: ['SSL-VPN Portal'] },
    { ...text('redir-url', 'Client login redirect URL.'), quoted: true, defaultValue: [''] },
    choice('theme', 'Web portal color scheme.', [{ keyword: 'jade', description: 'jade' }, { keyword: 'neutrino', description: 'neutrino' }, { keyword: 'mariner', description: 'mariner' }, { keyword: 'graphite', description: 'graphite' }, { keyword: 'melongene', description: 'melongene' }, { keyword: 'jet-stream', description: 'jet-stream' }, { keyword: 'security-fabric', description: 'security-fabric' }, { keyword: 'dark-matter', description: 'dark-matter' }, { keyword: 'onyx', description: 'onyx' }, { keyword: 'eclipse', description: 'eclipse' }], 'security-fabric'),
    enable('smb-ntlmv1-auth', 'Enable support of NTLMv1 for Samba authentication.'),
    choice('smb-min-version', 'SMB minimum client protocol version.', [{ keyword: 'smbv1', description: 'smbv1' }, { keyword: 'smbv2', description: 'smbv2' }, { keyword: 'smbv3', description: 'smbv3' }], 'smbv2'),
    choice('smb-max-version', 'SMB maximum client protocol version.', [{ keyword: 'smbv1', description: 'smbv1' }, { keyword: 'smbv2', description: 'smbv2' }, { keyword: 'smbv3', description: 'smbv3' }], 'smbv3'),
    enable('use-sdwan', 'Use SD-WAN rules to get output interface.'),
    enable('clipboard', 'Enable to support RDP/VPC clipboard functionality.', true),
    count('default-window-width', 'Screen width (range from 0 - 65535, default = 1024).', 0, 65535, 1024),
    count('default-window-height', 'Screen height (range from 0 - 65535, default = 768).', 0, 65535, 768),
    choice('host-check', 'Type of host checking performed on endpoints.', [{ keyword: 'none', description: 'none' }, { keyword: 'av', description: 'av' }, { keyword: 'fw', description: 'fw' }, { keyword: 'av-fw', description: 'av-fw' }, { keyword: 'custom', description: 'custom' }], 'none'),
    enable('mac-addr-check', 'Enable/disable MAC address host checking.'),
    enable('os-check', 'Enable to let the FortiGate decide action based on client OS.'),
    choice('forticlient-download-method', 'FortiClient download method.', [{ keyword: 'direct', description: 'direct' }, { keyword: 'ssl-vpn', description: 'ssl-vpn' }], 'direct'),
    enable('customize-forticlient-download-url', 'Enable support of customized download URL for FortiClient.'),
    enable('hide-sso-credential', 'Enable to prevent SSO credential being sent to client.', true),
  ],
  onCommit(object, context) {
    const enabled = (name: string): boolean => object.effective(name)[0] === 'enable';
    context.device.applySslVpnPortal({
      name: object.key,
      tunnelMode: enabled('tunnel-mode'),
      limitUserLogins: enabled('limit-user-logins'),
      ipMode: object.effective('ip-mode')[0] ?? 'range',
      ipPools: [...object.effective('ip-pools')],
      splitTunneling: enabled('split-tunneling'),
      splitNegate: enabled('split-tunneling-routing-negate'),
      splitAddresses: [...object.effective('split-tunneling-routing-address')],
      dnsServers: ['dns-server1', 'dns-server2'].map((name) => object.effective(name)[0] ?? '0.0.0.0'),
      dnsSuffix: object.effective('dns-suffix')[0] ?? '',
      keepAlive: enabled('keep-alive'),
      autoConnect: enabled('auto-connect'),
      savePassword: enabled('save-password'),
    });
  },
  onDelete(key, context) { context.device.removeSslVpnPortal(key); },
};

const hasSourceInterface = (object: FortiObjectView): boolean => object.effective('source-interface').length > 0;

function valueOutOfRange(name: string, minimum: number, maximum: number): (value: string) => FortiRejection | null {
  return (value) => (/^\d+$/.test(value) && Number(value) >= minimum && Number(value) <= maximum ? null
    : { lines: ['Value out of range.', `node_check_object fail! for ${name} ${value}`], code: -713 });
}

function dtlsDisabledInLenc(value: string): FortiRejection | null {
  return value === 'enable'
    ? { lines: ['DTLS is disabled in LENC mode', 'node_check_object fail! for dtls-tunnel enable'], code: -651 }
    : null;
}

const sharesAdminHttpsPort = (values: readonly string[], object: FortiObjectView): string | null => (
  values[0] === (object.setting('system global', 'admin-sport')[0] ?? '443')
    ? ['Warning: SSL-VPN is using the same port number as administrative HTTPS GUI access.',
      'If both are set to 443 and you have enabled port-precedence in the SSL-VPN settings,',
      'you may have issues connecting to the administrative HTTPS GUI access. To resolve',
      'this, you may change the administrative HTTPS GUI port or the SSL-VPN port.'].join('\n') : null);

const redirectSharesAdminPort = (values: readonly string[], object: FortiObjectView): string | null => (values[0] === 'enable'
  && (object.setting('system global', 'admin-port')[0] ?? '80') === '80'
  ? ['Warning: SSL-VPN HTTPS redirect is using the same port number as administrative HTTP GUI access.',
    'If both are set to 80 and you have enabled port-precedence in the SSL-VPN settings,',
    'you may have issues connecting to the administrative HTTP GUI access. To resolve',
    'this, you may change the administrative HTTP GUI port or the SSL-VPN HTTPS redirect.'].join('\n') : null);

export const VPN_SSL_SETTINGS: FortiTableSpec = {
  path: ['vpn', 'ssl', 'settings'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 640,
  help: 'Configure SSL-VPN.',
  attributes: [
    enable('status', 'Enable/disable the SSL-VPN portal.'),
    enable('reqclientcert', 'Enable/disable to require client certificates for all SSL-VPN users.'),
    { name: 'ciphersuite', help: 'Select one or more TLS 1.3 ciphersuites to enable.', quoted: false, multiValue: true,
      parts: [{ name: 'ciphersuite', type: 'ENUM', description: 'TLS 1.3 ciphersuite.', values: ['TLS-AES-128-GCM-SHA256', 'TLS-AES-256-GCM-SHA384', 'TLS-CHACHA20-POLY1305-SHA256', 'TLS-AES-128-CCM-SHA256', 'TLS-AES-128-CCM-8-SHA256'].map(keyword => ({ keyword, description: keyword })) }],
      defaultValue: ['TLS-AES-128-GCM-SHA256', 'TLS-AES-256-GCM-SHA384', 'TLS-CHACHA20-POLY1305-SHA256'] },
    enable('ssl-insert-empty-fragment', 'Enable/disable insertion of empty fragment.', true),
    { ...enable('https-redirect', 'Enable/disable redirect of port 80 to SSL-VPN port.'), noticeOnSet: redirectSharesAdminPort },
    enable('x-content-type-options', 'Add HTTP X-Content-Type-Options header.', true),
    enable('ssl-client-renegotiation', 'Enable/disable to allow client renegotiation by the server if the tunnel goes down.'),
    enable('force-two-factor-auth', 'Enable/disable only PKI users with two-factor authentication for SSL-VPNs.'),
    { ...reference('servercert', 'Certificate the portal presents.',
      ['vpn certificate local'], ''), showDefault: true, certificateReference: true, acceptsEmptyValue: true },
    count('idle-timeout', 'Seconds an idle connection is kept, 0 for no limit.',
      0, 259200, 300),
    count('auth-timeout', 'SSL-VPN authentication timeout (1 - 259200 sec (3 days), 0 for no timeout).', 0, 259200, 28800),
    { ...count('login-attempt-limit', 'SSL-VPN maximum login attempt times before block (0 - 10, default = 2, 0 = no limit).', 0, 10, 2), rejects: valueOutOfRange('login-attempt-limit', 0, 10) },
    { ...count('login-block-time', 'Time for which a user is blocked from logging in after too many failed login attempts (0 - 86400 sec, default = 60).', 0, 86400, 60), rejects: valueOutOfRange('login-block-time', 0, 86400) },
    count('login-timeout', 'Seconds a login may take.', 10, 180, 30),
    { ...refList('tunnel-ip-pools', 'Names of the IPv4 IP Pool firewall objects that define the IP addresses reserved for remote clients.', ['firewall address']) },
    { ...refList('tunnel-ipv6-pools', 'Names of the IPv6 IP Pool firewall objects that define the IP addresses reserved for remote clients.', ['firewall address6']) },
    { ...text('dns-suffix', 'DNS suffix used for SSL-VPN clients.'), quoted: true, defaultValue: [''] },
    address('dns-server1', 'DNS server 1.', '0.0.0.0'),
    address('dns-server2', 'DNS server 2.', '0.0.0.0'),
    address('wins-server1', 'WINS server 1.', '0.0.0.0'),
    address('wins-server2', 'WINS server 2.', '0.0.0.0'),
    { ...word('ipv6-dns-server1', 'IPv6 DNS server 1.', '::'), rejects: rejections.invalidIpv6Address },
    { ...word('ipv6-dns-server2', 'IPv6 DNS server 2.', '::'), rejects: rejections.invalidIpv6Address },
    { ...word('ipv6-wins-server1', 'IPv6 WINS server 1.', '::'), rejects: rejections.invalidIpv6Address },
    { ...word('ipv6-wins-server2', 'IPv6 WINS server 2.', '::'), rejects: rejections.invalidIpv6Address },
    enable('url-obscuration', 'Enable/disable to obscure the host name of the URL of the web browser display.'),
    enable('http-compression', 'Enable/disable to allow HTTP compression over SSL-VPN tunnels.'),
    enable('http-only-cookie', 'Enable/disable SSL-VPN support for HttpOnly cookies.', true),
    { ...count('port', 'Port the portal listens on.', 1, 65535, 443), showDefault: true, noticeOnSet: sharesAdminHttpsPort },
    enable('port-precedence', 'Enable/disable, Enable means that if SSL-VPN connections are allowed on an interface admin GUI connections are blocked on that interface.', true),
    enable('auto-tunnel-static-route', 'Enable/disable to auto-create static routes for the SSL-VPN tunnel IP addresses.', true),
    choice('header-x-forwarded-for', 'Forward the same, add, or remove HTTP header.', [
      { keyword: 'pass', description: 'Forward the same HTTP header.' },
      { keyword: 'add', description: 'Add the HTTP header.' },
      { keyword: 'remove', description: 'Remove the HTTP header.' },
    ], 'add'),
    { ...refList('source-interface', 'Interfaces the portal listens on.',
      ['system interface']), datasourceReference: true },
    { ...refList('source-address', 'Source address of incoming traffic.', ['firewall address', 'firewall addrgrp']), availableWhen: hasSourceInterface },
    { ...refList('source-address6', 'IPv6 source address of incoming traffic.', ['firewall address6', 'firewall addrgrp6']), availableWhen: hasSourceInterface },
    { ...enable('source-address-negate', 'Enable/disable negated source address match.'), availableWhen: hasSourceInterface },
    { ...reference('default-portal', 'Default SSL-VPN portal.', ['vpn ssl web portal']), availableWhen: hasSourceInterface },
    enable('browser-language-detection', 'Enable/disable overriding the configured system language based on the preferred language of the browser.', true),
    { ...enable('dtls-tunnel', 'Enable/disable DTLS to prevent eavesdropping, tampering, or message forgery.'), rejects: dtlsDisabledInLenc },
    enable('check-referer', 'Enable/disable verification of referer field in HTTP request header.'),
    count('http-request-header-timeout', 'SSL-VPN session is disconnected if an HTTP request header is not received within this time (1 - 60 sec, default = 20).', 1, 60, 20),
    count('http-request-body-timeout', 'SSL-VPN session is disconnected if an HTTP request body is not received within this time (1 - 60 sec, default = 20).', 1, 60, 30),
    enable('auth-session-check-source-ip', 'Enable/disable checking of source IP for authentication session.', true),
    enable('tunnel-connect-without-reauth', 'Enable/disable tunnel connection without re-authorization if previous connection dropped.'),
    enable('hsts-include-subdomains', 'Add HSTS includeSubDomains response header.'),
    enable('transform-backward-slashes', 'Transform backward slashes to forward slashes in URLs.'),
    enable('encode-2f-sequence', 'Encode \\2F sequence to forward slash in URLs.'),
    enable('encrypt-and-store-password', 'Encrypt and store user passwords for SSL-VPN web sessions.'),
    choice('client-sigalgs', 'Set signature algorithms related to client authentication. Affects TLS version <= 1.2 only.', [
      { keyword: 'no-rsa-pss', description: 'Disable RSA-PSS signature algorithms for client authentication.' },
      { keyword: 'all', description: 'Enable all supported signature algorithms for client authentication.' },
    ], 'all'),
    enable('dual-stack-mode', 'Tunnel mode: enable parallel IPv4 and IPv6 tunnel. Web mode: support IPv4 and IPv6 bookmarks in the portal.'),
    choice('tunnel-addr-assigned-method', 'Method used for assigning address for tunnel.', [
      { keyword: 'first-available', description: 'First available address is assigned.' },
      { keyword: 'round-robin', description: 'Addresses are assigned in round-robin order.' },
    ], 'first-available'),
    count('saml-redirect-port', 'SAML local redirect port in the machine running FortiClient (0 - 65535). 0 is to disable redirection on FGT side.', 0, 65535, 8020),
    enable('ztna-trusted-client', 'Enable/disable verification of device certificate for SSLVPN ZTNA session.'),
    { ...text('server-hostname', 'Server hostname for HTTPS. When set, will be used for SSL VPN web proxy host header for any redirection.'), quoted: true, defaultValue: [''] },
  ],
  children: [{
    path: ['vpn', 'ssl', 'settings', 'authentication-rule'],
    kind: 'table',
    keyType: 'integer',
    ordered: true,
    scope: 'vdom',
    accessGroup: 'vpngrp',
    renderOrder: 1,
    help: 'Authentication rule.',
    attributes: [
      { ...word('id', 'Rule identifier.'), readOnly: true },
      refList('groups', 'User groups this rule admits.', ['user group']),
      refList('users', 'Users this rule admits.', ['user local']),
      reference('portal', 'Portal these users land on.', ['vpn ssl web portal']),
    ],
  }],
  onCommit(object, context) {
    if (hasSourceInterface(object) && (object.effective('default-portal')[0] ?? '') === '') {
      return 'Please set default-portal.\nobject set operator error, -651 discard the setting\n@end -651';
    }
    const rules = object.childEntries('authentication-rule').map(rule => ({
      id: rule.key,
      groups: [...rule.effective('groups')],
      users: [...rule.effective('users')],
      portal: rule.effective('portal')[0] ?? '',
    }));

    return context.device.applySslVpnSettings({
      enabled: object.effective('status')[0] === 'enable',
      port: Number.parseInt(object.effective('port')[0] ?? '443', 10),
      serverCertificate: object.effective('servercert')[0] ?? '',
      sourceInterfaces: [...object.effective('source-interface')],
      idleTimeout: Number.parseInt(object.effective('idle-timeout')[0] ?? '300', 10),
      authTimeout: Number.parseInt(object.effective('auth-timeout')[0] ?? '28800', 10),
      sourceAddresses: [...object.effective('source-address')],
      sourceAddressNegated: object.effective('source-address-negate')[0] === 'enable',
      defaultPortal: object.effective('default-portal')[0] ?? '',
      tunnelIpPools: [...object.effective('tunnel-ip-pools')],
      dnsServers: ['dns-server1', 'dns-server2'].map((name) => object.effective(name)[0] ?? '0.0.0.0'),
      dnsSuffix: object.effective('dns-suffix')[0] ?? '',
      addressAssignment: object.effective('tunnel-addr-assigned-method')[0] === 'round-robin' ? 'round-robin' : 'first-available',
      checksSourceIp: object.effective('auth-session-check-source-ip')[0] !== 'disable',
      loginAttemptLimit: Number.parseInt(object.effective('login-attempt-limit')[0] ?? '2', 10),
      loginBlockTime: Number.parseInt(object.effective('login-block-time')[0] ?? '60', 10),
      httpOnlyCookie: object.effective('http-only-cookie')[0] !== 'disable',
      precedesAdministration: object.effective('port-precedence')[0] !== 'disable',
      createsClientRoutes: object.effective('auto-tunnel-static-route')[0] !== 'disable',
      rules,
    });
  },
};

export const VPN_IPSEC_CONCENTRATOR: FortiTableSpec = {
  path: ['vpn', 'ipsec', 'concentrator'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'vpngrp',
  renderOrder: 122,
  help: 'Concentrator configuration.',
  attributes: [
    {
      name: 'id', help: 'ID.', quoted: false, readOnly: true,
      parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }],
    },
    text('name', 'Concentrator name.'),
    enable('src-check', 'Enable/disable source IP check between concentrator members.'),
    refList('member', 'IPsec tunnels to concentrate.', ['vpn ipsec phase1-interface']),
  ],
  onCommit(object, context) {
    const members = [...object.effective('member')];
    return context.device.applyIpsecConcentrator(Number(object.key), {
      name: object.effective('name')[0] ?? '',
      members,
      srcCheck: object.effective('src-check')[0] === 'enable',
    });
  },
  onDelete(key, context) {
    context.device.removeIpsecConcentrator(Number(key));
  },
};

export const VPN_SPECS: readonly FortiTableSpec[] = Object.freeze([
  VPN_SSL_WEB_PORTAL,
  VPN_SSL_WEB_REALM,
  VPN_SSL_WEB_USER_BOOKMARK,
  VPN_SSL_WEB_HOST_CHECK_SOFTWARE,
  VPN_SSL_SETTINGS,
  VPN_CERTIFICATE_CA,
  VPN_CERTIFICATE_OCSP_SERVER,
  VPN_CERTIFICATE_SETTING,
  VPN_CERTIFICATE_LOCAL,
  VPN_PHASE1_INTERFACE,
  VPN_PHASE2_INTERFACE,
  VPN_PHASE1_POLICY,
  VPN_IPSEC_CONCENTRATOR,
]);

export { POLICY_BASED_HINT };
