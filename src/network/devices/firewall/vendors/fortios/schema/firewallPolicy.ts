import { POLICY_REFERENCE_ATTRIBUTES } from './firewallPolicyReference';
import { interfaceHeldByGroup, nameAlreadyUsed } from './rejections';
import {
  choice, count, enable, reference, refList, text, word,
  type FortiAttributeSpec, type FortiCommitContext, type FortiObjectView, type FortiRejection, type FortiSchemaEnvironment, type FortiTableSpec,
} from './types';
import type { SecurityRule, TcpSessionWithoutSyn } from '../../../model/SecurityRule';

const ADDRESS_TARGETS = ['firewall address', 'firewall addrgrp', 'firewall vip', 'firewall vipgrp'];
const ADDRESS6_TARGETS = ['firewall address6', 'firewall addrgrp6'];
const DESTINATION6_TARGETS = [...ADDRESS6_TARGETS, 'firewall vip6', 'firewall vipgrp6'];
const INTERFACE_TARGETS = ['system interface', 'system zone', 'system sdwan zone'];
const SERVICE_TARGETS = ['firewall service custom', 'firewall service group'];
const SCHEDULE_TARGETS = ['firewall schedule recurring', 'firewall schedule onetime'];

function centralNatEnabled(object: FortiObjectView): boolean {
  return object.setting('system settings', 'central-nat')[0] === 'enable';
}

function policyOwnsNat(object: FortiObjectView): boolean {
  return !centralNatEnabled(object);
}

function usesIpPool(object: FortiObjectView): boolean {
  return policyOwnsNat(object) && object.effective('ippool')[0] === 'enable';
}

function translatesNat64(object: FortiObjectView): boolean {
  return object.effective('nat64')[0] === 'enable';
}

function isIpv6Policy(object: FortiObjectView): boolean {
  return object.effective('srcaddr6').length > 0 || object.effective('dstaddr6').length > 0;
}

function hasIpv4Addresses(object: FortiObjectView): boolean {
  return object.effective('srcaddr').length > 0 || object.effective('dstaddr').length > 0;
}

function takesPoolname(object: FortiObjectView): boolean {
  if (!usesIpPool(object)) return false;
  return translatesNat64(object) ? hasIpv4Addresses(object) : !isIpv6Policy(object);
}

function takesPoolname6(object: FortiObjectView): boolean {
  return usesIpPool(object) && isIpv6Policy(object) && !translatesNat64(object);
}

const NOT_IN_DATASOURCE: FortiRejection = { lines: ['entry not found in datasource'], code: -3 };

function nat64PoolOnly(value: string, object?: FortiObjectView, environment?: FortiSchemaEnvironment): FortiRejection | null {
  if (object === undefined || environment === undefined || !translatesNat64(object)) return null;
  return environment.setting(`firewall ippool/${value}`, 'nat64')[0] === 'enable' ? null : NOT_IN_DATASOURCE;
}

function nat64VipOnly(value: string, object?: FortiObjectView, environment?: FortiSchemaEnvironment): FortiRejection | null {
  if (object === undefined || environment === undefined || !translatesNat64(object)) return null;
  const members = environment.setting(`firewall vipgrp6/${value}`, 'member').filter(member => member !== '');
  const vips = members.length > 0 ? members : [value];
  return vips.some(vip => environment.setting(`firewall vip6/${vip}`, 'nat64')[0] === 'enable') ? null : NOT_IN_DATASOURCE;
}

function nat64Refusal(object: FortiObjectView): string | undefined {
  if (!translatesNat64(object)) return undefined;
  if (['srcaddr', 'dstaddr', 'srcaddr6'].some(name => object.effective(name).length === 0)) {
    return 'IPv4 and IPv6 addresses must be specified when NAT64 is enable.\nobject check operator error, -651, discard the setting';
  }
  if (object.effective('dstaddr6').length === 0) return 'dstaddr6 MUST be set.\nobject check operator error, -651, discard the setting';
  if (policyOwnsNat(object) && (!usesIpPool(object) || object.effective('poolname').length === 0)) {
    return 'Should set poolname when NAT64 is enabled.\nobject set operator error, -651 discard the setting';
  }
  return undefined;
}

function denies(object: FortiObjectView): boolean {
  return object.effective('action')[0] === 'deny';
}

function usesUtm(object: FortiObjectView): boolean {
  return object.effective('utm-status')[0] === 'enable';
}

const POLITIQUE_EXIGE: ReadonlyArray<readonly string[]> = [
  ['srcintf'], ['dstintf'],
  ['srcaddr', 'srcaddr6'], ['dstaddr', 'dstaddr6'],
  ['service'],
];

const SANS_INTERNET_SERVICE: ReadonlySet<string> = new Set(['dstaddr', 'service']);

function attributManquant(object: FortiObjectView): string | undefined {
  const internetService = object.effective('internet-service')[0] === 'enable';
  for (const formes of POLITIQUE_EXIGE) {
    if (internetService && SANS_INTERNET_SERVICE.has(formes[0])) continue;
    if (formes.some(nom => object.effective(nom).length > 0)) continue;
    return formes[0];
  }
  return undefined;
}

const DISPLAY_ORDER: readonly string[] = [
  'policyid',
  ...'status name uuid srcintf dstintf action nat64 nat46 ztna-status srcaddr dstaddr srcaddr6 dstaddr6'.split(' '),
  ...'internet-service internet-service-name internet-service-custom internet-service-src reputation-minimum'.split(' '),
  ...'internet-service6 internet-service6-src reputation-minimum6 rtp-nat schedule schedule-timeout policy-expiry'.split(' '),
  ...'policy-expiry-date service tos-mask tos tos-negate anti-replay dynamic-shaping passive-wan-health-measurement'.split(' '),
  ...'app-monitor utm-status inspection-mode profile-type profile-protocol-options ssl-ssh-profile av-profile'.split(' '),
  ...'webfilter-profile dnsfilter-profile emailfilter-profile dlp-profile file-filter-profile ips-sensor'.split(' '),
  ...'application-list voip-profile ips-voip-filter sctp-filter-profile diameter-filter-profile'.split(' '),
  ...'virtual-patch-profile logtraffic logtraffic-start capture-packet auto-asic-offload nat pcp-outbound'.split(' '),
  ...'pcp-inbound permit-any-host permit-stun-host fixedport port-preserve ippool poolname poolname6 session-ttl'.split(' '),
  ...'vlan-cos-fwd vlan-cos-rev fec wccp groups users disclaimer email-collect natip match-vip match-vip-only'.split(' '),
  ...'diffserv-copy diffserv-forward diffservcode-forward diffserv-reverse diffservcode-rev tcp-mss-sender'.split(' '),
  ...'tcp-mss-receiver comments block-notification replacemsg-override-group srcaddr-negate srcaddr6-negate'.split(' '),
  ...'dstaddr-negate dstaddr6-negate service-negate timeout-send-rst captive-portal-exempt dsri'.split(' '),
  ...'radius-mac-auth-bypass radius-ip-auth-bypass delay-tcp-npu-session vlan-filter sgt-check send-deny-packet'.split(' '),
  ...'traffic-shaper traffic-shaper-reverse per-ip-shaper'.split(' '),
];

function inDisplayOrder(attributes: readonly FortiAttributeSpec[]): readonly FortiAttributeSpec[] {
  const rank = (attribute: FortiAttributeSpec): number => {
    const position = DISPLAY_ORDER.indexOf(attribute.name);
    return position < 0 ? DISPLAY_ORDER.length : position;
  };
  return [...attributes].sort((left, right) => rank(left) - rank(right));
}

const INSPECTING_PROFILES = [
  'av-profile', 'webfilter-profile', 'dnsfilter-profile', 'file-filter-profile', 'ips-sensor', 'application-list',
];

function uninspectedNotice(policy: FortiObjectView): string | undefined {
  if (!usesUtm(policy) || !INSPECTING_PROFILES.some(name => named(policy, name) !== undefined)) return undefined;
  const inspection = named(policy, 'ssl-ssh-profile') ?? 'no-inspection';
  return inspection === 'no-inspection'
    ? "This policy has the following warnings:\nThe non-inspection profile doesn't perform SSL inspection." : undefined;
}

export const FIREWALL_POLICY: FortiTableSpec = {
  path: ['firewall', 'policy'],
  keyName: 'policyid',
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 710,
  maxUserEntries(context) { return context.device.vdomCeiling('firewall-policy'); },
  help: 'Configure IPv4/IPv6 policies.',
  noticeOnLeave: uninspectedNotice,
  attributes: inDisplayOrder([
    {
      name: 'policyid', help: 'Policy ID.', readOnly: true, quoted: false,
      parts: [{ name: 'policyid', type: 'INT', description: 'Policy ID.' }],
    },
    { ...word('name', 'Policy name.'), rejects: nameAlreadyUsed('firewall policy') },
    {
      name: 'uuid', help: 'Universally Unique Identifier.', quoted: false,
      parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }],
    },
    { ...refList('srcintf', 'Incoming (ingress) interface.', INTERFACE_TARGETS), checkedName: 'name', rejects: interfaceHeldByGroup },
    { ...refList('dstintf', 'Outgoing (egress) interface.', INTERFACE_TARGETS), checkedName: 'name', rejects: interfaceHeldByGroup },
    refList('srcaddr', 'Source address and address group names.', ADDRESS_TARGETS),
    refList('dstaddr', 'Destination address and address group names.', [...ADDRESS_TARGETS, 'firewall wildcard-fqdn custom', 'firewall wildcard-fqdn group']),
    refList('srcaddr6', 'Source IPv6 address and address group names.',
      ADDRESS6_TARGETS),
    { ...refList('dstaddr6', 'Destination IPv6 address and address group names.', DESTINATION6_TARGETS), rejects: nat64VipOnly },
    enable('srcaddr-negate', 'When enabled srcaddr specifies what the source address must NOT be.'),
    enable('dstaddr-negate', 'When enabled dstaddr specifies what the destination address must NOT be.'),
    refList('service', 'Service and service group names.', SERVICE_TARGETS),
    enable('service-negate', 'When enabled service specifies what the service must NOT be.'),
    { ...reference('schedule', 'Schedule name.', SCHEDULE_TARGETS, 'always'), showDefault: true },
    choice('action', 'Policy action.', [
      { keyword: 'accept', description: 'Allow session that match this policy.' },
      { keyword: 'deny', description: 'Deny or block sessions that match this policy.' },
      { keyword: 'ipsec', description: 'Allow and encrypt IPsec sessions (policy-based VPN).' },
    ], 'deny'),
    enable('status', 'Enable or disable this policy.', true),
    {
      ...enable('nat', 'Enable/disable source NAT.'),
      availableWhen: policyOwnsNat,
    },
    {
      ...enable('ippool', 'Enable to use IP Pools for source NAT.'),
      availableWhen: policyOwnsNat,
    },
    {
      ...refList('poolname', 'IP Pool names.', ['firewall ippool']),
      rejects: nat64PoolOnly,
      availableWhen: takesPoolname,
    },
    {
      ...refList('poolname6', 'IPv6 pool names.', ['firewall ippool6']),
      availableWhen: takesPoolname6,
    },
    {
      ...enable('fixedport',
        'Enable to prevent source NAT from changing a session source port.'),
      availableWhen: policyOwnsNat,
    },
    {
      ...enable('match-vip',
        'Enable to match packets that have had their destination addresses changed '
        + 'by a VIP.', true),
      availableWhen: denies,
    },
    choice('logtraffic', 'Enable or disable logging.', [
      { keyword: 'all', description: 'Log all sessions accepted or denied by this policy.' },
      { keyword: 'utm', description: 'Log traffic that has a security profile applied to it.' },
      { keyword: 'disable', description: 'Disable all logging for this policy.' },
    ], 'utm'),
    enable('logtraffic-start', 'Record logs when a session starts.'),
    {
      ...enable('capture-packet', 'Enable/disable capture packets.'),
      availableWhen: (object) => {
        const logging = object.effective('logtraffic')[0] ?? 'utm';
        return logging === 'all' || logging === 'utm';
      },
    },
    refList('groups', 'Names of user groups that can authenticate with this policy.',
      ['user group']),
    refList('users', 'Names of individual users that can authenticate with this policy.',
      ['user local']),
    enable('utm-status', 'Enable to add one or more security profiles.'),
    {
      ...reference('av-profile', 'Name of an existing Antivirus profile.',
        ['antivirus profile']),
      availableWhen: usesUtm,
    },
    {
      ...reference('ips-sensor', 'Name of an existing IPS sensor.', ['ips sensor']),
      availableWhen: usesUtm,
    },
    {
      ...reference('webfilter-profile', 'Name of an existing Web filter profile.',
        ['webfilter profile']),
      availableWhen: usesUtm,
    },
    {
      ...reference('dnsfilter-profile', 'Name of an existing DNS filter profile.',
        ['dnsfilter profile']),
      availableWhen: usesUtm,
    },
    {
      ...reference('file-filter-profile', 'Name of an existing file-filter profile.',
        ['file-filter profile']),
      availableWhen: usesUtm,
    },
    {
      ...reference('application-list', 'Name of an existing application list.',
        ['application list']),
      availableWhen: usesUtm,
    },
    {
      ...reference('ssl-ssh-profile', 'Name of an existing SSL SSH profile.',
        ['firewall ssl-ssh-profile']),
      availableWhen: usesUtm,
    },
    {
      ...reference('profile-protocol-options',
        'Name of an existing Protocol options profile.',
        ['firewall profile-protocol-options']),
      availableWhen: usesUtm,
    },
    choice('firewall-session-dirty',
      'How to handle sessions if the configuration of this policy changes.', [
        { keyword: 'check-all', description: 'Flush the sessions this policy accepted.' },
        { keyword: 'check-new', description: 'Continue to allow sessions already accepted.' },
      ], 'check-all'),
    choice('inspection-mode', 'Policy inspection mode.', [
      { keyword: 'proxy', description: 'Proxy based inspection.' },
      { keyword: 'flow', description: 'Flow based inspection.' },
    ], 'flow'),
    count('session-ttl', 'TTL in seconds for sessions accepted by this policy.',
      0, 2764800, 0),
    choice('tcp-session-without-syn',
      'Enable/disable creation of TCP session without SYN flag.', [
        { keyword: 'all', description: 'Enable TCP session without SYN.' },
        { keyword: 'data-only', description: 'Enable TCP session data only.' },
        { keyword: 'disable', description: 'Disable TCP session without SYN.' },
      ], 'disable'),
    text('comments', 'Comment.'),
    enable('auto-asic-offload', 'Enable/disable policy traffic ASIC offloading.'),
    {
      name: 'application', help: 'Application ID list.', multiValue: true, quoted: false,
      parts: [{ name: 'application', type: 'INT', description: 'Application ID.' }],
      unimplemented: 'application identification needs a FortiGuard signature '
        + 'database; accepting this attribute would install a rule that could '
        + 'never match.',
    },
    ...POLICY_REFERENCE_ATTRIBUTES,
  ]),
  onCommit(object, context) {
    const absent = attributManquant(object);
    if (absent !== undefined) {
      return `Attribute '${absent}' MUST be set.`;
    }

    const untranslatable = nat64Refusal(object);
    if (untranslatable !== undefined) return untranslatable;

    const mismatch = profileModeMismatch(object, context);
    if (mismatch) return mismatch;

    const action = object.effective('action')[0] === 'deny' ? 'deny' : 'allow';
    const comment = object.effective('comments')[0];
    const name = object.effective('name')[0];

    context.policy.remove(object.key);
    const insertion = context.position < 0 ? Number.MAX_SAFE_INTEGER : context.position;
    context.policy.insertAt(insertion, {
      id: object.key,
      name: name === '' ? undefined : name,
      from: listOrAny(object.effective('srcintf')),
      to: listOrAny(object.effective('dstintf')),
      source: ipv4AddressesOf(object, 'srcaddr'),
      destination: ipv4AddressesOf(object, 'dstaddr'),
      source6: [...object.effective('srcaddr6')],
      destination6: [...object.effective('dstaddr6')],
      service: normaliseAny(object.effective('service')),
      sourceNegated: object.effective('srcaddr-negate')[0] === 'enable',
      source6Negated: object.effective('srcaddr6-negate')[0] === 'enable',
      destination6Negated: object.effective('dstaddr6-negate')[0] === 'enable',
      tos: tosMatch(object),
      expiresAt: expiryOf(object),
      tcpMssSender: Number.parseInt(object.effective('tcp-mss-sender')[0] ?? '0', 10) || undefined,
      tcpMssReceiver: Number.parseInt(object.effective('tcp-mss-receiver')[0] ?? '0', 10) || undefined,
      diffserv: diffservOf(object),
      matchVipOnly: object.effective('match-vip-only')[0] === 'enable',
      internetServiceCustom: object.effective('internet-service')[0] === 'enable'
        ? [...object.effective('internet-service-custom')] : undefined,
      timeoutSendRst: object.effective('timeout-send-rst')[0] === 'enable',
      trafficShaper: named(object, 'traffic-shaper'),
      perIpShaper: named(object, 'per-ip-shaper'),
      trafficShaperReverse: named(object, 'traffic-shaper-reverse'),
      scheduleTimeout: object.effective('schedule-timeout')[0] === 'enable',
      sendDenyPacket: action === 'deny' && object.effective('send-deny-packet')[0] === 'enable',
      destinationNegated: object.effective('dstaddr-negate')[0] === 'enable',
      serviceNegated: object.effective('service-negate')[0] === 'enable',
      schedule: timeRestriction(object.effective('schedule')[0]),
      action,
      enabled: object.effective('status')[0] !== 'disable',
      natEnabled: object.effective('nat')[0] === 'enable',
      nat64Enabled: object.effective('nat64')[0] === 'enable',
      natPool: takesPoolname(object) ? object.effective('poolname')[0] : undefined,
      natPools: takesPoolname(object) ? [...object.effective('poolname')] : undefined,
      natPool6: takesPoolname6(object) ? [...object.effective('poolname6')] : undefined,
      fixedPort: object.effective('fixedport')[0] === 'enable',
      matchTranslatedDestination: action === 'deny'
        ? object.effective('match-vip')[0] !== 'disable'
        : undefined,
      logStart: object.effective('logtraffic-start')[0] === 'enable',
      logEnd: object.effective('logtraffic')[0] === 'all',
      utmEnabled: usesUtm(object),
      inspectionMode: object.effective('inspection-mode')[0] ?? 'flow',
      authGroups: [...object.effective('groups')],
      authUsers: [...object.effective('users')],
      disclaimer: object.effective('disclaimer')[0] === 'enable',
      antivirusProfile: named(object, 'av-profile'),
      webFilterProfile: named(object, 'webfilter-profile'),
      ipsSensor: named(object, 'ips-sensor'),
      dnsFilterProfile: named(object, 'dnsfilter-profile'),
      fileFilterProfile: named(object, 'file-filter-profile'),
      applicationList: named(object, 'application-list'),
      sslSshProfile: named(object, 'ssl-ssh-profile'),
      protocolOptions: named(object, 'profile-protocol-options'),
      sessionTimeoutOverrideSec: sessionTtl(object.effective('session-ttl')[0]),
      capturePackets: object.effective('capture-packet')[0] === 'enable',
      tcpSessionWithoutSyn: tcpSessionWithoutSyn(
        object.effective('tcp-session-without-syn')[0]),
      comment: comment === '' ? undefined : comment,
    });
    context.device.onPolicyChanged(String(object.key),
      object.effective('firewall-session-dirty')[0] ?? 'check-all');
    context.device.refreshCaptivePortal();
  },
  onDelete(key, context) {
    context.policy.remove(key);
    context.device.onPolicyChanged(String(key), 'check-all');
    context.device.refreshCaptivePortal();
  },
};

function profileModeMismatch(
  object: FortiObjectView, context: FortiCommitContext,
): string | undefined {
  if (!usesUtm(object)) return undefined;

  const mode = object.effective('inspection-mode')[0] ?? 'flow';
  const profile = object.effective('webfilter-profile')[0];
  if (!profile) return undefined;

  const featureSet = context.device.webFilterFeatureSet(profile);
  if (featureSet === undefined || featureSet === mode) return undefined;

  return `webfilter profile ${profile} has feature-set ${featureSet},`
    + ` which does not apply to a policy in inspection-mode ${mode}.`;
}

function listOrAny(values: readonly string[]): string[] {
  return values.length === 0 ? ['any'] : [...values];
}

function ipv4AddressesOf(object: FortiObjectView, attribute: 'srcaddr' | 'dstaddr'): string[] {
  const names = object.effective(attribute);
  return names.length === 0 && isIpv6Policy(object) ? [] : normaliseAny(names);
}

function normaliseAny(values: readonly string[]): string[] {
  if (values.length === 0) return ['any'];
  return values.map(v => (v.toLowerCase() === 'all' ? 'any' : v));
}

function timeRestriction(name: string | undefined): string | undefined {
  return name === undefined || name === 'always' ? undefined : name;
}

function named(object: FortiObjectView, attribute: string): string | undefined {
  const value = object.effective(attribute)[0];
  return value === undefined || value === '' ? undefined : value;
}

function tcpSessionWithoutSyn(raw: string | undefined): TcpSessionWithoutSyn | undefined {
  if (raw === 'all' || raw === 'data-only' || raw === 'disable') return raw;
  return undefined;
}

function sessionTtl(raw: string | undefined): number | undefined {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parseByte(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 0;
  const parsed = Number.parseInt(raw, raw.toLowerCase().startsWith('0x') ? 16 : 10);
  return Number.isFinite(parsed) ? parsed & 0xff : 0;
}

function tosMatch(object: FortiObjectView): SecurityRule['tos'] {
  const value = object.effective('tos')[0];
  if (value === undefined || value === '') return undefined;
  return {
    value: parseByte(value),
    mask: parseByte(object.effective('tos-mask')[0]),
    negated: object.effective('tos-negate')[0] === 'enable',
  };
}

function expiryOf(object: FortiObjectView): number | undefined {
  if (object.effective('policy-expiry')[0] !== 'enable') return undefined;
  const written = Date.parse(`${object.effective('policy-expiry-date').join('T')}Z`);
  if (Number.isFinite(written)) return written;
  const epoch = Number.parseInt(object.effective('policy-expiry-date-utc')[0] ?? '', 10);
  return Number.isFinite(epoch) && epoch > 0 ? epoch * 1000 : undefined;
}

function diffservOf(object: FortiObjectView): SecurityRule['diffserv'] {
  const code = (name: string, flag: string): number | undefined => {
    if (object.effective(flag)[0] !== 'enable') return undefined;
    return Number.parseInt(object.effective(name)[0] || '0', 2);
  };
  const forward = code('diffservcode-forward', 'diffserv-forward');
  const reverse = code('diffservcode-rev', 'diffserv-reverse');
  const copy = object.effective('diffserv-copy')[0] === 'enable';
  return forward === undefined && reverse === undefined && !copy ? undefined : { forward, reverse, copy };
}
