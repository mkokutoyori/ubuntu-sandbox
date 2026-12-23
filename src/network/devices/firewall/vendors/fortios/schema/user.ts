import { LDAPS_PORT } from '../../../../../ldap/openldap/ldapUrl';
import * as rejections from './rejections';
import { namedPasswordPolicyRefusal } from './passwordPolicy';
import {
  address, choice, count, enable, isoMoment, refList, reference, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';

const NO_FSSO = 'Fortinet Single Sign-On reads the logon events of a Windows '
  + 'domain controller through a collector agent. Neither the agent nor the '
  + 'event source exists here, so no identity could ever be learned.';

const NO_SAML = 'SAML needs an identity provider, signed assertions and a '
  + 'browser redirection dance; none of the three exists here.';

const USER_TYPES = [
  { keyword: 'password', description: 'Authenticate against the local password.' },
  { keyword: 'radius', description: 'Authenticate against a RADIUS server.' },
  { keyword: 'tacacs+', description: 'Authenticate against a TACACS+ server.' },
  { keyword: 'ldap', description: 'Authenticate against an LDAP server.' },
];

const FIRST_LOCAL_USER_ID = 0x1000001;
const SSO_GUEST_GROUP_ID = 0xffffff;

export const USER_LOCAL: FortiTableSpec = {
  path: ['user', 'local'],
  commitDefaultsFrom: (object, context) => (object.isExplicit('passwd') ? { 'passwd-time': context.device.localStamp() } : {}),
  getListExtras: (_object, position) => [`id: ${FIRST_LOCAL_USER_ID + position}`],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.10,
  maxUserEntries(context) { return context.device.vdomCeiling('user'); },
  help: 'Configure local users.',
  attributes: [
    { ...word('name', 'User name.'), readOnly: true },
    { ...count('id', 'User ID.', 0, 4294967295, 0), hidden: true },
    enable('status', 'Enable/disable this user.', true),
    { ...choice('type', 'Authentication method.', USER_TYPES, 'password'), showDefault: true },
    choice('two-factor', 'Enable/disable two-factor authentication.', [
      { keyword: 'disable', description: 'Disable.' },
      { keyword: 'fortitoken', description: 'FortiToken.' },
      { keyword: 'fortitoken-cloud', description: 'FortiToken Cloud Service.' },
      { keyword: 'email', description: 'Email authentication code.' },
      { keyword: 'sms', description: 'SMS authentication code.' },
    ], 'disable'),
    {
      ...reference('fortitoken', "Two-factor recipient's FortiToken serial number.", ['user fortitoken']),
      unknownReferenceLead: (serial: string) => `FortiToken ${serial} is invalid.`,
    },
    { ...text('email-to', 'Two-factor recipient address.'), rejects: rejections.invalidEmail('email-to') },
    choice('sms-server', 'Send SMS through FortiGuard or other external server.', [
      { keyword: 'fortiguard', description: 'Send SMS by FortiGuard.' },
      { keyword: 'custom', description: 'Send SMS by custom server.' },
    ], 'fortiguard'),
    text('sms-phone', "Two-factor recipient's mobile phone number."),
    { ...reference('passwd-policy', 'Password policy to apply to this user, as defined in config user password-policy.', ['user password-policy']), quoted: true },
    { ...isoMoment('passwd-time', 'Time of the last password update.'), defaultValue: ['0000-00-00', '00:00:00'] },
    reference('radius-server', 'Name of the RADIUS server.', ['user radius']),
    reference('tacacs+-server', 'Name of the TACACS+ server.', ['user tacacs+']),
    reference('ldap-server', 'Name of the LDAP server.', ['user ldap']),
    count('authtimeout', 'Time in minutes before the authentication timeout for a user is reached.', 0, 1440, 0),
    enable('auth-concurrent-override', 'Enable/disable overriding the policy-auth-concurrent under config system global.'),
    { ...text('ppk-secret', 'IKEv2 Postquantum Preshared Key (ASCII string or hexadecimal encoded with a leading 0x).'), secret: true, hidden: true },
    { ...text('ppk-identity', 'IKEv2 Postquantum Preshared Key Identity.'), hidden: true },
    { ...text('qkd-profile', 'Quantum Key Distribution (QKD) server profile.'), hidden: true },
    {
      ...text('passwd', 'User password.'), quoted: true, secret: true,
      rejects: (value: string, object?: FortiObjectView) => {
        const refusal = object === undefined ? null
          : namedPasswordPolicyRefusal(value, object.effective('passwd-policy')[0] ?? '', { setting: (path, attribute) => object.setting(path, attribute) });
        return refusal === null ? null : { lines: [refusal], code: -651 };
      },
    },
  ],
  onCommit(object, context) {
    if (object.effective('two-factor')[0] === 'fortitoken' && (object.effective('fortitoken')[0] ?? '') === '') {
      return 'Invalid fortitoken id.\nobject set operator error, -7522 discard the setting';
    }
    context.device.applyLocalUser({
      name: object.key,
      type: object.effective('type')[0] ?? 'password',
      password: object.effective('passwd')[0],
      server: serverOf(object),
      enabled: object.effective('status')[0] !== 'disable',
      emailTo: object.effective('email-to')[0] || undefined,
      twoFactor: object.effective('two-factor')[0] === 'disable' ? undefined : object.effective('two-factor')[0],
      fortitoken: object.effective('fortitoken')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeLocalUser(key);
  },
};

export const USER_FORTITOKEN: FortiTableSpec = {
  path: ['user', 'fortitoken'],
  kind: 'table',
  keyType: 'name',
  keyRejects: (key: string) => /^FT[A-Z0-9]{8,}$/.test(key) ? null : { lines: ['Wrong FortiToken serial number.', `node_check_object fail! for serial-number ${key}`], code: -651 },
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.105,
  help: 'Configure FortiToken.',
  attributes: [
    { ...word('serial-number', 'Serial number.'), readOnly: true },
    choice('status', 'Status.', [
      { keyword: 'active', description: 'Activate FortiToken.' },
      { keyword: 'lock', description: 'Lock FortiToken.' },
    ], 'active'),
    { ...text('seed', 'Token seed (base32).'), quoted: true, secret: true },
  ],
  onCommit(object, context) {
    context.device.applyFortiToken(object.key, {
      seed: object.effective('seed')[0] ?? '', active: object.effective('status')[0] !== 'lock',
    });
  },
  onDelete(key, context) {
    context.device.removeFortiToken(key);
  },
};

export const USER_GROUP: FortiTableSpec = {
  path: ['user', 'group'],
  getListExtras: (object, position) => [`id: ${object.key === 'SSO_Guest_Users' ? SSO_GUEST_GROUP_ID : position}`],
  predefined: ['SSO_Guest_Users'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.16,
  maxUserEntries(context) { return context.device.vdomCeiling('user-group'); },
  help: 'Configure user groups.',
  attributes: [
    { ...word('name', 'Group name.'), readOnly: true },
    choice('group-type', 'Set the group to be for firewall or guest use.', [
      { keyword: 'firewall', description: 'Firewall authentication group.' },
      { keyword: 'guest', description: 'Guest management group.' },
    ], 'firewall'),
    refList('member', 'Names of the users or servers in the group.',
      ['user local', 'user radius', 'user tacacs+', 'user ldap']),
    count('authtimeout', 'Authentication timeout in minutes, 0 inherits.', 0, 43200, 0),
    enable('auth-concurrent-override', 'Enable/disable overriding the global number of concurrent authentication sessions for this user group.'),
    text('http-digest-realm', 'Realm attribute for MD5-digest authentication.'),
  ],
  children: [
    {
      path: ['match'],
      kind: 'table',
      keyType: 'integer',
      ordered: true,
      scope: 'vdom',
      accessGroup: 'authgrp',
      renderOrder: 511,
      help: 'Group matches for remote servers.',
      attributes: [
        {
          name: 'id', help: 'ID.', quoted: false, readOnly: true,
          parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 65535] }],
        },
        reference('server-name', 'Name of the remote authentication server.',
          ['user radius', 'user tacacs+', 'user ldap']),
        { ...text('group-name', 'Name of the remote group.'), quoted: true, rejects: (value: string) => (value === '' ? { lines: [], code: -56 } : null) },
      ],
      onCommit(entry) {
        return field(entry, 'server-name') === '' ? "Attribute 'server-name' MUST be set." : undefined;
      },
    },
  ],
  onCommit(object, context) {
    context.device.applyUserGroup({
      name: object.key,
      groupType: object.effective('group-type')[0] ?? 'firewall',
      members: [...object.effective('member')],
      matches: object.childEntries('match').map(entry => ({
        id: entry.key,
        serverName: field(entry, 'server-name'),
        groupName: field(entry, 'group-name'),
      })),
      authTimeoutMin: Number.parseInt(object.effective('authtimeout')[0] ?? '0', 10),
    });
  },
  onDelete(key, context) {
    context.device.removeUserGroup(key);
  },
};

const RADIUS_DEFAULT_PORT = 1812;
const RADIUS_SERVICE_TYPES = ['login', 'framed', 'callback-login', 'callback-framed', 'outbound', 'administrative', 'nas-prompt',
  'authenticate-only', 'callback-nas-prompt', 'call-check', 'callback-administrative'].map(keyword => ({ keyword, description: `User service type ${keyword}.` }));

export const USER_RADIUS: FortiTableSpec = {
  path: ['user', 'radius'],
  getListExtras: () => ['switch-controller-service-type:'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.11,
  help: 'Configure RADIUS server entries.',
  attributes: [
    { ...word('name', 'RADIUS server entry name.'), readOnly: true },
    text('server', 'Primary RADIUS server IP address.'),
    {
      ...text('secret', 'Pre-shared secret to access the RADIUS server.'),
      quoted: true, secret: true,
    },
    count('timeout', 'Time in seconds to retry connecting server.', 1, 300, 5),
    count('status-ttl', 'Time for which server reachability is cached so that when a server is unreachable, it will not be retried for at least this period of time (0 = cache disabled, default = 300).', 0, 600, 300),
    enable('all-usergroup', 'Enable/disable automatically including this RADIUS server in all user groups.'),
    enable('use-management-vdom', 'Enable/disable using management VDOM to send requests.'),
    {
      name: 'switch-controller-service-type', help: 'RADIUS service type.', quoted: false, multiValue: true, unsetWhenEmpty: true,
      parts: [{ name: 'switch-controller-service-type', type: 'ENUM', description: 'RADIUS service type.', values: RADIUS_SERVICE_TYPES }],
      defaultValue: [],
    },
    enable('switch-controller-nas-ip-dynamic', 'Enable/Disable switch-controller nas-ip dynamic to dynamically set nas-ip.'),
    address('nas-ip', 'IP address used to communicate with the RADIUS server and used as NAS-IP-Address and Called-Station-ID attributes.', '0.0.0.0'),
    choice('nas-id-type', 'NAS identifier type configuration (default = legacy).', [{ keyword: 'legacy', description: 'legacy.' }, { keyword: 'custom', description: 'custom.' }, { keyword: 'hostname', description: 'hostname.' }], 'legacy'),
    choice('call-station-id-type', 'Calling & Called station identifier type configuration (default = legacy), this only applies to nas-ip configuration in the following cases.', [{ keyword: 'legacy', description: 'legacy.' }, { keyword: 'IP', description: 'IP.' }, { keyword: 'MAC', description: 'MAC.' }], 'legacy'),
    {
      ...count('acct-interim-interval', 'Time in seconds between each accounting interim update message.', 60, 86400, 0),
      rejects: (value: string) => (/^\d+$/.test(value) && (Number(value) < 60 || Number(value) > 86400)
        ? { lines: [`The acct-interim-interval value ${value} must be in the range of 60-86400.`], code: -61 } : null),
    },
    enable('radius-coa', 'Enable to allow a mechanism to change the attributes of an authentication, authorization, and accounting session after it is authenticated.'),
    enable('h3c-compatibility', 'Enable/disable compatibility with the H3C, a mechanism that can authenticate multiple users in a single request.'),
    { ...word('source-ip', 'Source IP address for communications to the RADIUS server.'), rejects: rejections.nodeCheckedAddress('source-ip') },
    word('source-ip-interface', 'Source interface for communication with the RADIUS server.'),
    count('radius-port', 'RADIUS service port number.', 0, 65535, 0),
    {
      ...choice('auth-type', 'Authentication methods/protocols permitted for this RADIUS server.', [
        { keyword: 'auto', description: 'Use PAP, MSCHAP_v2, and CHAP (in that order).' },
        { keyword: 'ms_chap_v2', description: 'Microsoft Challenge Handshake Authentication Protocol version 2.' },
        { keyword: 'ms_chap', description: 'Microsoft Challenge Handshake Authentication Protocol.' },
        { keyword: 'chap', description: 'Challenge Handshake Authentication Protocol.' },
        { keyword: 'pap', description: 'Password Authentication Protocol.' },
      ], 'auto'),
      unimplementedValues: {
        ms_chap: 'the RADIUS client implements MS-CHAPv2 (RFC 2759) but not the original MS-CHAP (RFC 2433), '
          + 'so a server told to use it could never be answered.',
      },
    },
    text('secondary-server', 'Secondary RADIUS server IP address, tried when the primary does not answer.'),
    {
      ...text('secondary-secret', 'Secret key to access the secondary server.'),
      quoted: true, secret: true,
    },
    address('tertiary-server', 'Tertiary RADIUS server IP address, tried when the secondary does not answer.'),
    {
      ...text('tertiary-secret', 'Secret key to access the tertiary server.'),
      quoted: true, secret: true,
    },
    enable('username-case-sensitive', 'Enable/disable case sensitive user names.'),
    choice('group-override-attr-type', 'RADIUS attribute type to override user group information.', [{ keyword: 'filter-Id', description: 'filter-Id.' }, { keyword: 'class', description: 'class.' }], ''),
    word('class', 'Class attribute name(s).'),
    enable('password-renewal', 'Enable/disable password renewal.', true),
    enable('require-message-authenticator', 'Require message authenticator in authentication response.', true),
    choice('password-encoding', 'Password encoding.', [{ keyword: 'auto', description: 'auto.' }, { keyword: 'ISO-8859-1', description: 'ISO-8859-1.' }], 'auto'),
    choice('mac-username-delimiter', 'MAC authentication username delimiter (default = hyphen).', [{ keyword: 'hyphen', description: 'hyphen.' }, { keyword: 'single-hyphen', description: 'single-hyphen.' }, { keyword: 'colon', description: 'colon.' }, { keyword: 'none', description: 'none.' }], 'hyphen'),
    choice('mac-password-delimiter', 'MAC authentication password delimiter (default = hyphen).', [{ keyword: 'hyphen', description: 'hyphen.' }, { keyword: 'single-hyphen', description: 'single-hyphen.' }, { keyword: 'colon', description: 'colon.' }, { keyword: 'none', description: 'none.' }], 'hyphen'),
    choice('mac-case', 'MAC authentication case (default = lowercase).', [{ keyword: 'uppercase', description: 'uppercase.' }, { keyword: 'lowercase', description: 'lowercase.' }], 'lowercase'),
    enable('acct-all-servers', 'Enable/disable sending of accounting messages to all configured servers (default = disable).'),
    count('switch-controller-acct-fast-framedip-detect', 'Switch controller accounting message Framed-IP detection from DHCP snooping (seconds, default=2).', 2, 3600, 2),
    choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', [{ keyword: 'auto', description: 'auto.' }, { keyword: 'sdwan', description: 'sdwan.' }, { keyword: 'specify', description: 'specify.' }], 'auto'),
    count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
    choice('transport-protocol', 'Transport protocol to be used (default = udp).', [{ keyword: 'udp', description: 'udp.' }, { keyword: 'tcp', description: 'tcp.' }, { keyword: 'tls', description: 'tls.' }], 'udp'),
    choice('account-key-processing', 'Account key processing operation. The FortiGate will keep either the whole domain or strip the domain from the subject identity.', [{ keyword: 'same', description: 'same.' }, { keyword: 'strip', description: 'strip.' }], 'same'),
    choice('account-key-cert-field', 'Define subject identity field in certificate for user access right checking.', [{ keyword: 'othername', description: 'othername.' }, { keyword: 'rfc822name', description: 'rfc822name.' }, { keyword: 'dnsname', description: 'dnsname.' }, { keyword: 'cn', description: 'cn.' }], 'othername'),
    enable('rsso', 'Enable/disable RADIUS based single sign on feature.'),
  ],
  children: [{
    path: ['accounting-server'],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'authgrp',
    renderOrder: 118.12,
    help: 'Additional accounting servers.',
    attributes: [
      { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
      enable('status', 'Status.'),
      count('port', 'RADIUS accounting port number.', 0, 65535, 0),
      choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', [
        { keyword: 'auto', description: 'Set outgoing interface automatically.' },
        { keyword: 'sdwan', description: 'Set outgoing interface by SD-WAN or policy routing rules.' },
        { keyword: 'specify', description: 'Set outgoing interface manually.' },
      ], 'auto'),
      count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
    ],
    onCommit() {},
  }],
  onCommit(object, context) {
    if ((object.effective('server')[0] ?? '') === '') return "node_check_object fail! for server\nAttribute 'server' MUST be set.";
    const secondary = object.effective('secondary-server')[0] ?? '';
    if (secondary !== '' && (object.effective('secondary-secret')[0] ?? '') === '') {
      return `Please set secret key for secondary radius server '${secondary}'.\nobject set operator error, -56 discard the setting`;
    }
    context.device.applyRemoteAuthServer({
      name: object.key,
      kind: 'radius',
      address: object.effective('server')[0] ?? '',
      secret: object.effective('secret')[0] ?? '',
      port: Number.parseInt(object.effective('radius-port')[0] ?? '0', 10) || RADIUS_DEFAULT_PORT,
      authType: object.effective('auth-type')[0],
      secondaryAddress: object.effective('secondary-server')[0],
      secondarySecret: object.effective('secondary-secret')[0],
      tertiaryAddress: object.effective('tertiary-server')[0],
      tertiarySecret: object.effective('tertiary-secret')[0],
    });
  },
  onDelete(key, context) {
    context.device.removeRemoteAuthServer(key);
  },
};

export const USER_TACACS: FortiTableSpec = {
  path: ['user', 'tacacs+'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.12,
  help: 'Configure TACACS+ server entries.',
  attributes: [
    { ...word('name', 'TACACS+ server entry name.'), readOnly: true },
    word('server', 'Primary TACACS+ server CN domain name or IP address.'),
    { ...text('key', 'Key to access the primary server.'), quoted: true, secret: true },
    count('port', 'Port number of the TACACS+ server.', 1, 65535, 49),
    choice('authen-type', 'Authentication type.', [
      { keyword: 'auto', description: 'Try PAP, then MS-CHAP, then CHAP.' },
      { keyword: 'ascii', description: 'ASCII.' },
      { keyword: 'pap', description: 'PAP.' },
      { keyword: 'chap', description: 'CHAP.' },
    ], 'auto'),
    enable('authorization', 'Enable/disable TACACS+ authorization.'),
    { ...address('source-ip', 'Source IP for communications to TACACS+ server.', ''), rejects: rejections.sourceAddressOnInterface() },
  ],
  onCommit(object, context) {
    context.device.applyRemoteAuthServer({
      name: object.key,
      kind: 'tacacs+',
      address: object.effective('server')[0] ?? '',
      secret: object.effective('key')[0] ?? '',
      port: Number.parseInt(object.effective('port')[0] ?? '49', 10),
      authType: object.effective('authen-type')[0],
    });
  },
  onDelete(key, context) {
    context.device.removeRemoteAuthServer(key);
  },
};

const DEFAULT_GROUP_OBJECT_FILTER = '(&(objectcategory=group)(member=*))';

export const USER_LDAP: FortiTableSpec = {
  path: ['user', 'ldap'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.13,
  help: 'Configure LDAP server entries.',
  attributes: [
    { ...word('name', 'LDAP server entry name.'), readOnly: true },
    text('server', 'LDAP server CN domain name or IP.'),
    word('secondary-server', 'Secondary LDAP server CN domain name or IP.'),
    word('tertiary-server', 'Tertiary LDAP server CN domain name or IP.'),
    { ...text('cnid', 'Common name identifier.'), quoted: true },
    { ...text('dn', 'Distinguished name used to look up entries.'), quoted: true },
    choice('type', 'Authentication type for LDAP searches.', [
      { keyword: 'simple', description: 'Bind directly with the user DN.' },
      { keyword: 'regular', description: 'Bind with a service account, then search.' },
      { keyword: 'anonymous', description: 'Bind anonymously, then search.' },
    ], 'simple'),
    { ...text('username', 'Username for a regular bind.'), quoted: true, availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'regular' },
    { ...text('password', 'Password for a regular bind.'), quoted: true, secret: true, availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'regular' },
    count('status-ttl', 'Time for which server reachability is cached so that when a server is unreachable, it will not be retried for at least this period of time (0 = cache disabled, default = 300).', 0, 600, 300),
    { ...word('source-ip', 'FortiGate IP address to be used for communication with the LDAP server.'), rejects: rejections.nodeCheckedAddress('source-ip') },
    word('source-ip-interface', 'Source interface for communication with the LDAP server.'),
    count('source-port', 'Source port to be used for communication with the LDAP server.', 0, 65535, 0),
    enable('two-factor', 'Enable/disable two-factor authentication.'),
    choice('group-member-check', 'Group member checking methods.', [{ keyword: 'user-attr', description: 'user-attr.' }, { keyword: 'group-object', description: 'group-object.' }, { keyword: 'posix-group-object', description: 'posix-group-object.' }], 'user-attr'),
    word('group-search-base', 'Search base used for group searching.'),
    { ...text('group-object-filter', 'Filter used for group searching.', DEFAULT_GROUP_OBJECT_FILTER), quoted: true },
    word('group-filter', 'Filter used for group matching.'),
    { ...choice('search-type', 'Search type.', [{ keyword: 'recursive', description: 'Recursively retrieve the user-group chain information of a user in a particular Microsoft AD domain.' }], ''), omittedWhenEmpty: true },
    {
      ...choice('secure', 'Port to be used for authentication.', [{ keyword: 'disable', description: 'disable.' }, { keyword: 'starttls', description: 'starttls.' }, { keyword: 'ldaps', description: 'ldaps.' }], 'disable'),
      adjustsOnSet: (values: readonly string[]) => (values[0] === 'ldaps'
        ? { notice: `port is set to default ${LDAPS_PORT}.`, attribute: 'port', values: [String(LDAPS_PORT)] } : null),
    },
    count('port', 'Port to be used for communication with the LDAP server.',
      1, 65535, 389),
    { ...reference('ca-cert', 'CA certificate name.', ['vpn certificate ca']), quoted: true, datasourceReference: true, omittedWhenEmpty: true },
    enable('server-identity-check', 'Enable/disable LDAP server identity check (verify server domain name/IP address against the server certificate).', true),
    enable('password-expiry-warning', 'Enable/disable password expiry warnings.'),
    enable('password-renewal', 'Enable/disable online password renewal.'),
    word('member-attr', 'Name of attribute from which to get group membership.', 'memberOf'),
    choice('account-key-processing', 'Account key processing operation. The FortiGate will keep either the whole domain or strip the domain from the subject identity.', [{ keyword: 'same', description: 'same.' }, { keyword: 'strip', description: 'strip.' }], 'same'),
    choice('account-key-cert-field', 'Define subject identity field in certificate for user access right checking.', [{ keyword: 'othername', description: 'othername.' }, { keyword: 'rfc822name', description: 'rfc822name.' }, { keyword: 'dnsname', description: 'dnsname.' }, { keyword: 'cn', description: 'cn.' }], 'othername'),
    enable('obtain-user-info', 'Enable to obtain user information.', true),
    word('user-info-exchange-server', 'MSCS Exchange server for user info.'),
    choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', [{ keyword: 'auto', description: 'auto.' }, { keyword: 'sdwan', description: 'sdwan.' }, { keyword: 'specify', description: 'specify.' }], 'auto'),
    count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
    enable('antiphish', 'Enable/disable AntiPhishing credential backend.'),
  ],
  onCommit(object, context) {
    context.device.applyLdapServer({
      name: object.key,
      address: object.effective('server')[0] ?? '',
      port: Number.parseInt(object.effective('port')[0] ?? '389', 10),
      baseDn: object.effective('dn')[0] ?? '',
      cnid: object.effective('cnid')[0] || 'cn',
      bindType: object.effective('type')[0] ?? 'simple',
      username: object.effective('username')[0] || undefined,
      password: object.effective('password')[0] || undefined,
      secondaryAddress: object.effective('secondary-server')[0] || undefined,
      tertiaryAddress: object.effective('tertiary-server')[0] || undefined,
      security: object.effective('secure')[0] ?? 'disable',
      caCertificate: object.effective('ca-cert')[0] || undefined,
      identityCheck: object.effective('server-identity-check')[0] !== 'disable',
      memberAttribute: object.effective('member-attr')[0] || 'memberOf',
      groupMemberCheck: object.effective('group-member-check')[0] ?? 'user-attr',
      groupSearchBase: object.effective('group-search-base')[0] ?? '',
      groupObjectFilter: object.effective('group-object-filter')[0] ?? DEFAULT_GROUP_OBJECT_FILTER,
      recursive: object.effective('search-type')[0] === 'recursive',
    });
  },
  onDelete(key, context) {
    context.device.removeRemoteAuthServer(key);
  },
};

const FSSO_ORDINALS = ['', '2', '3', '4', '5'] as const;
const FSSO_SSL_PORT = 8001;
const FSSO_AGENT_ATTRIBUTES: FortiAttributeSpec[] = [
  choice('type', 'Server type.', [{ keyword: 'default', description: 'Default.' }, { keyword: 'fortinac', description: 'FortiNAC.' }], 'default'),
  ...FSSO_ORDINALS.flatMap((suffix, index) => [
    { ...text(`server${suffix}`, `Domain name or IP address of the collector agent number ${index + 1}.`), quoted: true },
    count(`port${suffix}`, `Port of the collector agent number ${index + 1}.`, 1, 65535, 8000),
    { ...text(`password${suffix}`, `Password of the collector agent number ${index + 1}.`), quoted: true, secret: true },
  ]),
  count('logon-timeout', 'Interval in minutes to keep logons after FSSO server down.', 1, 2880, 5),
  { ...reference('ldap-server', 'LDAP server to get group information.', ['user ldap']), quoted: true, datasourceReference: true },
  count('group-poll-interval', 'Interval in minutes within to fetch groups from FSSO server, or unset to disable.', 1, 2880, 0),
  { ...text('user-info-server', 'LDAP server to get user information.'), quoted: true },
  {
    ...enable('ssl', 'Enable/disable use of SSL.'),
    adjustsOnSet: (values: readonly string[]) => (values[0] === 'enable'
      ? { notice: `port is set to default ${FSSO_SSL_PORT}.`, attribute: 'port', values: [String(FSSO_SSL_PORT)] } : null),
  },
  { ...address('source-ip', 'Source IP for communications to FSSO agent.', '0.0.0.0'), rejects: rejections.sourceAddressOnInterface() },
  { ...text('source-ip6', 'IPv6 source for communications to FSSO agent.', '::'), quoted: false },
  choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', [{ keyword: 'auto', description: 'Set outgoing interface automatically.' }, { keyword: 'sdwan', description: 'Set outgoing interface by SD-WAN or policy routing rules.' }, { keyword: 'specify', description: 'Set outgoing interface manually.' }], 'auto'),
  count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
];

export const USER_FSSO: FortiTableSpec = {
  path: ['user', 'fsso'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.14,
  help: 'Configure Fortinet Single Sign On agents.',
  attributes: [
    { ...word('name', 'FSSO agent name.'), unimplemented: NO_FSSO },
    ...FSSO_AGENT_ATTRIBUTES,
  ],
  onCommit() {},
};

export const USER_SAML: FortiTableSpec = {
  path: ['user', 'saml'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.15,
  help: 'Configure SAML service provider entries.',
  creationDefaults: { 'digest-method': ['sha1'] },
  attributes: [
    { ...word('name', 'SAML server entry name.'), readOnly: true },
    { ...reference('cert', 'Certificate to sign SAML messages.', ['vpn certificate local']), datasourceReference: true },
    text('entity-id', 'SP entity ID.'),
    text('single-sign-on-url', 'SP single sign-on URL.'),
    text('single-logout-url', 'SP single logout URL.'),
    text('idp-entity-id', 'IDP entity ID.'),
    text('idp-single-sign-on-url', 'IDP single sign-on URL.'),
    text('idp-single-logout-url', 'IDP single logout url.'),
    { ...reference('idp-cert', 'IDP Certificate name.', ['vpn certificate remote']), datasourceReference: true },
    text('scim-client', 'SCIM client name.'),
    text('user-name', 'User name in assertion statement.'),
    text('group-name', 'Group name in assertion statement.'),
    choice('digest-method', 'Digest method algorithm (default = sha1).', [
      { keyword: 'sha1', description: 'Digest Method Algorithm is SHA1.' },
      { keyword: 'sha256', description: 'Digest Method Algorithm is SHA256.' },
    ], 'sha1'),
    enable('limit-relaystate', 'Enable/disable limiting of relay-state parameter when it exceeds SAML 2.0 specification limits (80 bytes).'),
    count('clock-tolerance', 'Clock skew tolerance in seconds (0 - 300, default = 15, 0 = no tolerance).', 0, 300, 15),
    enable('adfs-claim', 'Enable/disable ADFS Claim for user/group attribute in assertion statement (default = disable).'),
    enable('reauth', 'Enable/disable signalling of IDP to force user re-authentication (default = disable).'),
  ],
  onCommit(object) {
    for (const required of ['entity-id', 'single-sign-on-url', 'idp-entity-id', 'idp-single-sign-on-url', 'idp-cert']) {
      if ((object.effective(required)[0] ?? '') === '') return `node_check_object fail! for ${required} is empty.\nAttribute '${required}' MUST be set.`;
    }
    return undefined;
  },
};

export const USER_SETTING: FortiTableSpec = {
  path: ['user', 'setting'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 550,
  help: 'Configure user authentication setting.',
  attributes: [
    {
      name: 'auth-type', help: 'Supported firewall policy authentication protocols/methods.',
      quoted: false, multiValue: true,
      parts: [{
        name: 'auth-type', type: 'ENUM', description: 'Authentication protocol.',
        values: ['http', 'https', 'ftp', 'telnet'].map(keyword => ({ keyword, description: keyword })),
      }],
      defaultValue: ['http', 'https', 'ftp', 'telnet'],
    },
    { ...reference('auth-cert', 'HTTPS server certificate for policy authentication.', ['vpn certificate local'], 'Fortinet_Factory'), certificateReference: true, showDefault: true },
    { ...reference('auth-ca-cert', 'HTTPS CA certificate for policy authentication.', ['vpn certificate ca']), certificateReference: true },
    enable('auth-secure-http', 'Enable/disable redirecting the login page to HTTPS.', false),
    enable('auth-http-basic', 'Enable/disable use of HTTP basic authentication for identity-based firewall policies.'),
    enable('auth-ssl-allow-renegotiation', 'Allow/forbid SSL re-negotiation for HTTPS authentication.'),
    enable('auth-src-mac', 'Enable/disable source MAC for user identification.', true),
    choice('auth-on-demand', 'Always/implicitly trigger firewall authentication on demand.', [
      { keyword: 'always', description: 'Always trigger firewall authentication on demand.' },
      { keyword: 'implicitly', description: 'Implicitly trigger firewall authentication on demand.' },
    ], 'implicitly'),
    count('auth-timeout', 'Authentication timeout in minutes.', 1, 1440, 5),
    choice('auth-timeout-type', 'How the timeout is counted.', [
      { keyword: 'idle-timeout', description: 'Reset on traffic.' },
      { keyword: 'hard-timeout', description: 'Absolute, from authentication.' },
      { keyword: 'new-session', description: 'Reset on a new session.' },
    ], 'idle-timeout'),
    count('auth-portal-timeout', 'Time in minutes before the firewall disconnects an idle user.', 1, 30, 3),
    choice('radius-ses-timeout-act', 'Set the RADIUS session timeout to a hard timeout or to ignore RADIUS server session timeouts.', [
      { keyword: 'hard-timeout', description: 'Use the RADIUS server timeout attributes as hard timeouts.' },
      { keyword: 'ignore-timeout', description: 'Ignore the RADIUS server timeout attributes.' },
    ], 'hard-timeout'),
    count('auth-blackout-time', 'Number of seconds an IP address is denied access after failing to authenticate five times within one minute.', 0, 3600, 0),
    count('auth-invalid-max', 'Maximum number of failed authentication attempts before the user is blocked.', 1, 100, 5),
    count('auth-lockout-threshold', 'Maximum number of failed login attempts before login lockout is triggered.', 1, 10, 3),
    count('auth-lockout-duration', 'Lockout period in seconds after too many login failures.', 0, 4294967295, 0),
    enable('per-policy-disclaimer', 'Enable/disable per policy disclaimer.'),
    choice('auth-ssl-min-proto-version', 'Minimum supported protocol version for SSL/TLS connections.', [
      { keyword: 'default', description: 'Follow system global setting.' },
      { keyword: 'SSLv3', description: 'SSLv3.' },
      { keyword: 'TLSv1', description: 'TLSv1.' },
      { keyword: 'TLSv1-1', description: 'TLSv1.1.' },
      { keyword: 'TLSv1-2', description: 'TLSv1.2.' },
      { keyword: 'TLSv1-3', description: 'TLSv1.3.' },
    ], 'default'),
    {
      name: 'auth-ssl-max-proto-version', help: 'Maximum supported protocol version for SSL/TLS connections (default is no limit).', quoted: false, unsetWhenEmpty: true,
      parts: [{ name: 'auth-ssl-max-proto-version', type: 'ENUM', description: 'Maximum supported protocol version.', values: [
        { keyword: 'sslv3', description: 'SSLv3.' }, { keyword: 'tlsv1', description: 'TLSv1.' }, { keyword: 'tlsv1-1', description: 'TLSv1.1.' },
        { keyword: 'tlsv1-2', description: 'TLSv1.2.' }, { keyword: 'tlsv1-3', description: 'TLSv1.3.' }] }],
      defaultValue: [''],
    },
    choice('auth-ssl-sigalgs', 'Set signature algorithms related to HTTPS authentication.', [
      { keyword: 'no-rsa-pss', description: 'Disable RSA-PSS signature algorithms for HTTPS authentication.' },
      { keyword: 'all', description: 'Enable all supported signature algorithms for HTTPS authentication.' },
    ], 'all'),
    word('default-user-password-policy', 'Default password policy to apply to all local users unless otherwise specified.'),
  ],
  onCommit(object, context) {
    context.device.applyAuthSetting({
      timeoutMinutes: Number.parseInt(object.effective('auth-timeout')[0] ?? '5', 10),
      timeoutType: object.effective('auth-timeout-type')[0] ?? 'idle-timeout',
      secureHttp: object.effective('auth-secure-http')[0] === 'enable',
    });
  },
};

function serverOf(object: FortiObjectView): string | undefined {
  const type = object.effective('type')[0] ?? 'password';
  if (type === 'radius') return object.effective('radius-server')[0];
  if (type === 'tacacs+') return object.effective('tacacs+-server')[0];
  if (type === 'ldap') return object.effective('ldap-server')[0];
  return undefined;
}

function field(entry: FortiObjectView, name: string): string {
  return entry.effective(name)[0] ?? '';
}

export const USER_PEER: FortiTableSpec = {
  path: ['user', 'peer'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.5,
  help: 'Configure peer users.',
  attributes: [
    { ...word('name', 'Peer name.'), readOnly: true },
    reference('ca', 'Name of the CA certificate that must have issued the peer certificate.', ['vpn certificate ca']),
    text('subject', 'Peer certificate name constraints (the full subject).'),
    text('cn', 'Peer certificate common name.'),
    choice('cn-type', 'Peer certificate common name type.', [
      { keyword: 'string', description: 'Normal string.' }, { keyword: 'email', description: 'E-mail address.' },
      { keyword: 'FQDN', description: 'Fully Qualified Domain Name.' }, { keyword: 'ipv4', description: 'IPv4 address.' },
      { keyword: 'ipv6', description: 'IPv6 address.' },
    ], 'string'),
    enable('mandatory-ca-verify', 'Determine what happens to the peer if the CA certificate is not installed.', true),
    reference('ocsp-override-server', 'Online Certificate Status Protocol (OCSP) server used instead of the default one.', ['vpn certificate ocsp-server']),
    { ...enable('two-factor', 'Enable/disable two-factor authentication, applying certificate and password-based authentication.'), unimplementedValues: { enable: 'nothing asks the holder of a certificate for a password as well here.' } },
  ],
  onCommit(object, context) {
    if (field(object, 'ca') === '') return `${object.key} must have certificate CA\nobject check operator error, -56, discard the setting`;
    context.device.applyPkiPeer({
      name: object.key, ca: field(object, 'ca'), subject: field(object, 'subject'), cn: field(object, 'cn'),
      ocspOverrideServer: field(object, 'ocsp-override-server'),
    });
  },
  onDelete(key, context) {
    context.device.removePkiPeer(key);
  },
};

export const USER_PEERGRP: FortiTableSpec = {
  path: ['user', 'peergrp'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.6,
  help: 'Configure peer groups.',
  attributes: [
    { ...word('name', 'Peer group name.'), readOnly: true },
    refList('member', 'Peer group members.', ['user peer']),
  ],
  onCommit(object, context) {
    context.device.applyPkiPeerGroup(object.key, [...object.effective('member')]);
  },
  onDelete(key, context) {
    context.device.removePkiPeerGroup(key);
  },
};

export const USER_PASSWORD_POLICY: FortiTableSpec = {
  path: ['user', 'password-policy'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 118.7,
  help: 'Configure user password policy.',
  attributes: [
    { ...word('name', 'Password policy name.'), readOnly: true },
    count('minimum-length', 'Minimum password length (8 - 128, default = 8).', 8, 128, 8),
    count('min-lower-case-letter', 'Minimum number of lowercase characters in password (0 - 128, default = 0).', 0, 128, 0),
    count('min-upper-case-letter', 'Minimum number of uppercase characters in password (0 - 128, default = 0).', 0, 128, 0),
    count('min-non-alphanumeric', 'Minimum number of non-alphanumeric characters in password (0 - 128, default = 0).', 0, 128, 0),
    count('min-number', 'Minimum number of numeric characters in password (0 - 128, default = 0).', 0, 128, 0),
    count('min-change-characters', 'Minimum number of unique characters in new password which do not exist in old password (0 - 128, default = 0).', 0, 128, 0),
    enable('expire-status', 'Enable/disable password expiration.'),
    {
      ...count('expire-days', 'Time in days before the user\'s password expires.', 1, 999, 90),
      availableWhen: (object: FortiObjectView) => object.effective('expire-status')[0] === 'enable',
    },
    {
      ...count('warn-days', 'Time in days before a password expiration warning message is displayed to the user upon login.', 0, 30, 14),
      availableWhen: (object: FortiObjectView) => object.effective('expire-status')[0] === 'enable',
    },
    {
      ...enable('expired-password-renewal', 'Enable/disable renewal of a password that already is expired.'),
      availableWhen: (object: FortiObjectView) => object.effective('expire-status')[0] === 'enable',
    },
    enable('reuse-password', 'Enable/disable reuse of password.', true),
    {
      ...count('reuse-password-limit', 'Number of times passwords can be reused (0 - 20, default = 0).', 0, 20, 0),
      availableWhen: (object: FortiObjectView) => object.effective('reuse-password')[0] === 'disable',
    },
  ],
  onCommit() {},
};

export const USER_SPECS: readonly FortiTableSpec[] = Object.freeze([
  USER_PEER,
  USER_PEERGRP,
  USER_LOCAL,
  USER_FORTITOKEN,
  USER_GROUP,
  USER_RADIUS,
  USER_TACACS,
  USER_LDAP,
  USER_FSSO,
  USER_SAML,
  USER_SETTING,
  USER_PASSWORD_POLICY,
]);

export { NO_FSSO, NO_SAML };
