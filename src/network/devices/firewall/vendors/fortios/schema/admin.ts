import { ACCESS_GROUPS, type AccessGroup } from '../../../authz/AccessMatrix';
import { CUSTOM_AREAS } from '../../../authz/AccessAreas';
import { passwordPolicyRefusal } from './passwordPolicy';
import * as rejections from './rejections';
import {
  addressMask, choice, count, enable, refList, reference, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';

const NO_TOKEN = 'two-factor authentication needs a token seed, a clock shared '
  + 'with the token, and a FortiToken to hold it. None of the three exists '
  + 'here, so the second factor would always be accepted — strictly worse '
  + 'than no second factor at all.';

const RIGHTS = [
  { keyword: 'none', description: 'No access.' },
  { keyword: 'read', description: 'Read access only.' },
  { keyword: 'read-write', description: 'Read and write access.' },
];

const RIGHTS_WITH_CUSTOM = [...RIGHTS, { keyword: 'custom', description: 'Customized access.' }];

const PROFILE_GROUP_ORDER: readonly AccessGroup[] = Object.freeze([
  'secfabgrp', 'ftviewgrp', 'authgrp', 'sysgrp', 'netgrp', 'loggrp', 'fwgrp', 'vpngrp', 'utmgrp', 'wanoptgrp', 'wifi',
]);

const AREA_HELP: Readonly<Record<string, string>> = Object.freeze({
  policy: 'Policy Configuration.', address: 'Address Configuration.', service: 'Service Configuration.',
  schedule: 'Schedule Configuration.', others: 'Other Firewall Configuration.',
  config: 'Log & Report configuration.', 'data-access': 'Log & Report Data Access.',
  'report-access': 'Log & Report Report Access.', 'threat-weight': 'Log & Report Threat Weight.',
  antivirus: 'Antivirus profiles and settings.', ips: 'IPS profiles and settings.',
  webfilter: 'Web Filter profiles and settings.', emailfilter: 'Email Filter and settings.',
  dlp: 'DLP profiles and settings.', 'file-filter': 'File-filter profiles and settings.',
  'application-control': 'Application Control profiles and settings.', icap: 'ICAP profiles and settings.',
  voip: 'VoIP profiles and settings.', waf: 'Web Application Firewall profiles and settings.',
  dnsfilter: 'DNS Filter profiles and settings.', 'endpoint-control': 'FortiClient Profiles.',
  videofilter: 'Video filter profiles and settings.', 'virtual-patch': 'Virtual patch profiles and settings.',
  casb: 'Inline CASB filter profile and settings',
  admin: 'Administrator Users.', upd: 'FortiGuard Updates.', cfg: 'Configuration.', mnt: 'Maintenance.',
  'packet-capture': 'Packet Capture Configuration.', 'route-cfg': 'Router Configuration.',
});

const GROUP_HELP: Readonly<Record<string, string>> = Object.freeze({
  sysgrp: 'System configuration.',
  netgrp: 'Network configuration.',
  fwgrp: 'Firewall policy and objects.',
  utmgrp: 'Security profiles.',
  vpngrp: 'VPN configuration.',
  loggrp: 'Log and report access.',
  authgrp: 'Users and authentication.',
  secfabgrp: 'Security Fabric.',
  ftviewgrp: 'FortiView.',
  wanoptgrp: 'WAN Opt & Cache.',
  wifi: 'WiFi.',
});

const TRUSTHOST_COUNT = 10;
const unstoredApiKey = () => ({ lines: ['node_check_object fail! for api-key *'], code: -37, token: '*' });
const SSH_PUBLIC_KEY_COUNT = 3;

function sshPublicKeyAttributes(): FortiAttributeSpec[] {
  const out: FortiAttributeSpec[] = [];
  for (let index = 1; index <= SSH_PUBLIC_KEY_COUNT; index++) {
    out.push({
      ...text(`ssh-public-key${index}`, `Public key ${index} of the administrator, for SSH public-key login.`),
      rejects: rejections.invalidSshPublicKey(`ssh-public-key${index}`),
    });
  }
  return out;
}

function rightsAttributes(): FortiAttributeSpec[] {
  return PROFILE_GROUP_ORDER.map(group =>
    choice(group, GROUP_HELP[group] ?? group, CUSTOM_AREAS[group] === undefined ? RIGHTS : RIGHTS_WITH_CUSTOM, 'none'));
}

function permissionTables(): FortiTableSpec[] {
  return (Object.entries(CUSTOM_AREAS) as [AccessGroup, readonly string[]][]).map(([group, areas]) => ({
    path: [`${group}-permission`],
    kind: 'object' as const,
    scope: 'global' as const,
    accessGroup: 'sysgrp' as const,
    renderOrder: 561,
    help: `Custom ${group} permissions.`,
    availableWhen: (parent: FortiObjectView) => parent.effective(group)[0] === 'custom',
    attributes: areas.map(area => choice(area, AREA_HELP[area] ?? area, RIGHTS, 'none')),
    onCommit() {},
  }));
}

function trustHostAttributes(): FortiAttributeSpec[] {
  const out: FortiAttributeSpec[] = [];
  for (let index = 1; index <= TRUSTHOST_COUNT; index++) {
    out.push(addressMask(
      `trusthost${index}`,
      `Trusted host ${index}, from which the administrator may connect.`,
      ['0.0.0.0', '0.0.0.0']));
  }
  return out;
}

export const SYSTEM_ACCPROFILE: FortiTableSpec = {
  path: ['system', 'accprofile'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 560,
  help: 'Configure access profiles for system administrators.',
  predefined: ['super_admin', 'prof_admin'],
  attributes: [
    { ...word('name', 'Profile name.'), readOnly: true },
    text('comments', 'Comment.'),
    ...rightsAttributes(),
    enable('admintimeout-override', 'Enable/disable overriding the global administrator idle timeout.'),
    { ...count('admintimeout', 'Administrator timeout for this access profile (0 - 480 min, default = 10, 0 means never timeout).', 0, 480, 10), hiddenErrorAt: 'value', availableWhen: (object: FortiObjectView) => object.effective('admintimeout-override')[0] === 'enable' },
  ],
  children: permissionTables(),
  onCommit(object, context) {
    const rights: Record<string, string> = {};
    const permissions: Record<string, string> = {};
    for (const group of ACCESS_GROUPS) {
      rights[group] = object.effective(group)[0] ?? 'none';
      if (rights[group] !== 'custom') continue;
      const table = object.childGroup(`${group}-permission`);
      for (const area of CUSTOM_AREAS[group] ?? []) permissions[`${group}.${area}`] = table?.effective(area)[0] ?? 'none';
    }

    context.device.applyAccessProfile({
      name: object.key,
      rights,
      permissions,
      comments: object.effective('comments')[0] || undefined,
      idleTimeoutMin: object.effective('admintimeout-override')[0] === 'enable'
        ? Number(object.effective('admintimeout')[0] ?? '10') : undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeAccessProfile(key);
  },
};

export const SYSTEM_ADMIN: FortiTableSpec = {
  path: ['system', 'admin'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 570,
  help: 'Configure admin users.',
  predefined: ['admin'],
  attributes: [
    { ...word('name', 'Administrator name.'), readOnly: true },
    ...trustHostAttributes(),
    reference('accprofile', 'Access profile for this administrator.',
      ['system accprofile']),
    refList('vdom', 'Virtual domains this administrator can access.', ['vdom']),
    ...sshPublicKeyAttributes(),
    { ...text('email-to', 'Two-factor recipient address.'), rejects: rejections.invalidEmail('email-to') },
    {
      ...choice('two-factor', 'Enable/disable two-factor authentication.', [
        { keyword: 'disable', description: 'No second factor.' },
        { keyword: 'fortitoken', description: 'FortiToken.' },
        { keyword: 'email', description: 'One-time code by email.' },
        { keyword: 'sms', description: 'One-time code by SMS.' },
      ], 'disable'),
      unimplementedValues: {
        fortitoken: NO_TOKEN, email: NO_TOKEN, sms: NO_TOKEN,
      },
    },
    {
      ...text('password', 'Administrator password.'),
      quoted: true,
      secret: true,
      valueRefusal: (value, env) =>
        passwordPolicyRefusal(value, env, 'admin-password'),
    },
    enable('allow-remove-admin-session', 'Enable/disable allow admin session to be removed by privileged admin users.', true),
    { ...enable('remote-auth', 'Enable/disable authentication using a remote RADIUS, LDAP, or TACACS+ server.'), unimplementedValues: { enable: 'an administrator is authenticated by the local password of this unit only.' } },
    text('comments', 'Comment.'),
  ],
  onCommit(object, context) {
    const secret = object.effective('password')[0];
    if (secret !== undefined && secret.length > 0) {
      const refusal = context.device.refusePasswordReuse(object.key, secret);
      if (refusal) return refusal;
    }
    context.device.applyAdminAccount({
      name: object.key,
      password: secret,
      profile: object.effective('accprofile')[0] ?? 'no_access',
      vdoms: [...object.effective('vdom')],
      trustHosts: readTrustHosts(object),
      sshPublicKeys: readSshPublicKeys(object),
      comments: object.effective('comments')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeAdminAccount(key);
  },
};

function readSshPublicKeys(object: FortiObjectView): string[] {
  const out: string[] = [];
  for (let index = 1; index <= SSH_PUBLIC_KEY_COUNT; index++) {
    const declared = object.effective(`ssh-public-key${index}`)[0];
    if (declared !== undefined && declared !== '') out.push(declared);
  }
  return out;
}

function readTrustHosts(object: FortiObjectView) {
  const out: { index: number; address: string; mask: string }[] = [];
  for (let index = 1; index <= TRUSTHOST_COUNT; index++) {
    const declared = object.effective(`trusthost${index}`);
    if (declared.length < 2) continue;
    out.push({ index, address: declared[0], mask: declared[1] });
  }
  return out;
}

export const SYSTEM_API_USER: FortiTableSpec = {
  path: ['system', 'api-user'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 575,
  help: 'Configure API users, for REST API authorization.',
  attributes: [
    { ...word('name', 'User name.'), readOnly: true },
    text('comments', 'Comment.'),
    { ...text('api-key', 'Admin user password.'), quoted: true, secret: true, rejects: unstoredApiKey },
    reference('accprofile', 'Admin user access profile.', ['system accprofile']),
    { ...refList('vdom', 'Virtual domains.', ['vdom']), availableWhen: (object: FortiObjectView) => object.setting('system global', 'vdom-mode')[0] === 'multi-vdom' },
    { ...reference('schedule', 'Schedule name.', ['firewall schedule recurring', 'firewall schedule onetime', 'firewall schedule group']), unknownReferenceCode: -3 },
    text('cors-allow-origin', 'Value for Access-Control-Allow-Origin on API responses. Avoid using "*" if possible.'),
    { ...enable('peer-auth', 'Enable/disable peer authentication.'), unimplementedValues: { enable: 'the REST API does not ask its client for a certificate.' } },
  ],
  children: [{
    path: ['trusthost'],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'global',
    accessGroup: 'sysgrp',
    renderOrder: 576,
    help: 'Trusthost.',
    attributes: [
      {
        name: 'id', help: 'ID.', quoted: false, readOnly: true,
        parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }],
      },
      choice('type', 'Trusted host type.', [
        { keyword: 'ipv4-trusthost', description: 'IPv4 trusted host.' },
      ], 'ipv4-trusthost'),
      addressMask('ipv4-trusthost', 'IPv4 trusted host address and netmask.', ['0.0.0.0', '0.0.0.0']),
    ],
    onCommit() {},
  }],
  onCommit(object, context) {
    const hosts = object.childEntries('trusthost');
    context.device.applyApiUser({
      name: object.key,
      apiKey: object.effective('api-key')[0] || undefined,
      schedule: object.effective('schedule')[0] || undefined,
      profile: object.effective('accprofile')[0] ?? 'no_access',
      trustHosts: hosts.flatMap((entry, index) => {
        const declared = entry.effective('ipv4-trusthost');
        return declared.length < 2 ? [] : [{ index: index + 1, address: declared[0], mask: declared[1] }];
      }),
    });
  },
  onDelete(key, context) {
    context.device.removeApiUser(key);
  },
};

export const ADMIN_SPECS: readonly FortiTableSpec[] = Object.freeze([
  SYSTEM_ACCPROFILE,
  SYSTEM_ADMIN,
  SYSTEM_API_USER,
]);

export { NO_TOKEN };
