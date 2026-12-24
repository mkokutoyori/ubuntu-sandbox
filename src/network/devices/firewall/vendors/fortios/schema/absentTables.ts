import { isValidIPv4 } from '../../../../../core/ip';
import {
  choice, count, enable, refList, reference, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';

function multiChoice(
  name: string, help: string, values: readonly (readonly [string, string])[], defaults: readonly string[] = [],
): FortiAttributeSpec {
  return {
    name, help, quoted: false, multiValue: true,
    parts: [{ name, type: 'ENUM', description: help, values: values.map(([keyword, description]) => ({ keyword, description })) }],
    defaultValue: [...defaults],
  };
}

const named = (name: string, help: string): FortiAttributeSpec => ({ ...word(name, help), readOnly: true });
const comment = (help = 'Comment.'): FortiAttributeSpec => ({ ...text('comments', help), quoted: true });
const ADDRESS_TARGETS = ['firewall address', 'firewall addrgrp'];
const ADDRESS6_TARGETS = ['firewall address6', 'firewall addrgrp6'];

const AUTH_METHODS: readonly (readonly [string, string])[] = [
  ['ntlm', 'NTLM authentication.'], ['basic', 'Basic HTTP authentication.'], ['digest', 'Digest HTTP authentication.'],
  ['form', 'Form-based HTTP authentication.'], ['negotiate', 'Negotiate authentication.'],
  ['fsso', 'Fortinet Single Sign-On (FSSO) authentication.'], ['rsso', 'RADIUS Single Sign-On (RSSO) authentication.'],
  ['ssh-publickey', 'Public key based SSH authentication.'], ['cert', 'Client certificate authentication.'],
  ['saml', 'SAML authentication.'], ['entra-sso', 'Entra ID based Single Sign-On (SSO) authentication.'],
];

const schemeUses = (...methods: readonly string[]) => (object: FortiObjectView): boolean =>
  methods.some(method => object.effective('method').includes(method));

export const AUTHENTICATION_SCHEME: FortiTableSpec = {
  path: ['authentication', 'scheme'],
  fullShowsEmpty: true,
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 262.1,
  help: 'Configure Authentication Schemes.',
  attributes: [
    named('name', 'Authentication scheme name.'),
    multiChoice('method', 'Authentication methods (default = basic).', AUTH_METHODS),
    { ...enable('negotiate-ntlm', 'Enable/disable negotiate authentication for NTLM (default = disable).', true), availableWhen: schemeUses('negotiate') },
    { ...reference('kerberos-keytab', 'Kerberos keytab setting.', ['user krb-keytab']), datasourceReference: true, availableWhen: schemeUses('negotiate') },
    { ...text('domain-controller', 'Domain controller setting.'), quoted: true, defaultValue: [''], availableWhen: schemeUses('ntlm', 'negotiate'), rejects: value => ({ lines: [`node_check_object fail! for domain-controller ${value}`], code: -651 }) },
    { ...reference('fsso-agent-for-ntlm', 'FSSO agent to use for NTLM authentication.', ['user fsso']), datasourceReference: true, availableWhen: schemeUses('ntlm', 'negotiate') },
    { ...enable('require-tfa', 'Enable/disable two-factor authentication (default = disable).'), availableWhen: schemeUses('basic', 'form') },
    { ...enable('fsso-guest', 'Enable/disable user fsso-guest authentication (default = disable).'), availableWhen: schemeUses('basic', 'digest', 'ntlm', 'negotiate') },
    { ...enable('user-cert', 'Enable/disable authentication with user certificate (default = disable).'), availableWhen: schemeUses('cert') },
    { ...reference('saml-server', 'SAML configuration.', ['user saml']), datasourceReference: true, availableWhen: schemeUses('saml') },
    { ...count('saml-timeout', 'SAML authentication timeout in seconds.', 30, 1200, 120), availableWhen: schemeUses('saml') },
    { ...reference('user-database', 'Authentication server to contain user information; "local" (default) or "123" (for LDAP).', ['user ldap', 'user radius', 'user tacacs+']), datasourceReference: true, availableWhen: schemeUses('basic', 'digest', 'form', 'saml', 'cert') },
  ],
  onCommit(object) {
    if (object.effective('method').length === 0) return "Must configure 'method'\nobject check operator error, -56, discard the setting";
    const agent = object.effective('fsso-agent-for-ntlm')[0] ?? '';
    const controller = object.effective('domain-controller')[0] ?? '';
    if (object.effective('method').includes('ntlm') && agent === '' && controller === '') {
      return 'Must configure fsso agent or domain controller setting\nobject check operator error, -56, discard the setting';
    }
    return undefined;
  },
};

export const AUTHENTICATION_RULE: FortiTableSpec = {
  path: ['authentication', 'rule'],
  fullShowsEmpty: true,
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 262.2,
  help: 'Configure Authentication Rules.',
  attributes: [
    named('name', 'Authentication rule name.'),
    enable('status', 'Enable/disable this authentication rule.', true),
    choice('protocol', 'Authentication is required for the selected protocol (default = HTTP).', [
      { keyword: 'http', description: 'HTTP traffic is matched and authentication is required.' },
      { keyword: 'ftp', description: 'FTP traffic is matched and authentication is required.' },
      { keyword: 'socks', description: 'SOCKS traffic is matched and authentication is required.' },
      { keyword: 'ssh', description: 'SSH traffic is matched and authentication is required.' },
      { keyword: 'ztna-portal', description: 'ZTNA portal traffic is matched and authentication is required.' },
    ], 'http'),
    { ...refList('srcintf', 'Incoming (ingress) interface.', ['system interface']), checkedName: 'name', omittedWhenEmpty: true },
    { ...refList('srcaddr', 'Authentication is required for the selected IPv4 source address.', ADDRESS_TARGETS), omittedWhenEmpty: true },
    { ...refList('dstaddr', 'Select an IPv4 destination address from available options. Required for web proxy authentication.', ADDRESS_TARGETS), omittedWhenEmpty: true },
    { ...refList('srcaddr6', 'Authentication is required for the selected IPv6 source address.', ADDRESS6_TARGETS), omittedWhenEmpty: true },
    { ...refList('dstaddr6', 'Select an IPv6 destination address from available options. Required for web proxy authentication.', ADDRESS6_TARGETS), omittedWhenEmpty: true },
    enable('ip-based', 'Enable/disable IP-based authentication. When enabled, previously authenticated users from the same IP address will be exempted.', true),
    { ...reference('active-auth-method', 'Select an active authentication method.', ['authentication scheme']), datasourceReference: true },
    { ...reference('sso-auth-method', 'Select a single-sign on (SSO) authentication method.', ['authentication scheme']), checkedName: 'sso-auth-method' },
    enable('web-portal', 'Enable/disable web portal for proxy transparent policy (default = enable).', true),
    comment(),
  ],
  onCommit(object) {
    if (object.effective('srcaddr').length === 0 && object.effective('srcaddr6').length === 0) {
      return 'srcaddr or srcaddr6 must be set.\nobject check operator error, -56, discard the setting';
    }
    return undefined;
  },
};

const SERVER_LIST: FortiTableSpec = {
  path: ['server-list'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460.21,
  help: 'Child table.',
  attributes: [
    { ...reference('name', 'Server name.', ['icap server']), datasourceReference: true, readOnly: true },
    count('weight', 'Optionally assign a weight of the forwarding server for weighted load balancing (1 - 100, default = 10).', 1, 100, 10),
  ],
};

const SHELL_COMMANDS: FortiTableSpec = {
  path: ['shell-commands'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460.41,
  help: 'Child table.',
  attributes: [
    { name: 'id', help: 'Id.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    choice('type', 'Matching type.', [{ keyword: 'simple', description: 'Match single command.' }, { keyword: 'regex', description: 'Match command line using regular expression.' }], 'simple'),
    { ...text('pattern', 'SSH shell command pattern.'), quoted: true },
    choice('action', 'Action to take for SSH shell command matches.', [{ keyword: 'block', description: 'Block the SSH shell command.' }, { keyword: 'allow', description: 'Allow the SSH shell command.' }], 'block'),
    enable('log', 'Enable/disable logging.'),
    choice('severity', 'Log severity.', [{ keyword: 'low', description: 'Severity low.' }, { keyword: 'medium', description: 'Severity medium.' }, { keyword: 'high', description: 'Severity high.' }, { keyword: 'critical', description: 'Severity critical.' }], 'medium'),
  ],
  onCommit(object) {
    return (object.effective('pattern')[0] ?? '') === '' ? "Attribute 'pattern' MUST be set." : undefined;
  },
};

const PPID_FILTERS: FortiTableSpec = {
  path: ['ppid-filters'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460.51,
  help: 'Child table.',
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    count('ppid', 'Payload protocol identifier.', 0, 4294967295, 0),
    choice('action', 'Action taken when PPID is matched.', [{ keyword: 'pass', description: 'Pass.' }, { keyword: 'reset', description: 'Reset.' }, { keyword: 'replace', description: 'Replace.' }], 'reset'),
    { ...text('comment', 'Comment.'), quoted: true },
  ],
  onCommit(object) {
    return (object.effective('ppid')[0] ?? '') === '' ? 'Must set PPID value.\nobject check operator error, -651, discard the setting' : undefined;
  },
};

const ICAP_HEADERS: FortiTableSpec = {
  path: ['icap-headers'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460.31,
  help: 'Child table.',
  attributes: [
    { name: 'id', help: 'HTTP forwarded header ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text('name', 'HTTP forwarded header name.'), quoted: true },
    { ...text('content', 'HTTP header content.'), quoted: true },
    enable('base64-encoding', 'Enable/disable use of base64 encoding of HTTP content.'),
  ],
  onCommit(object) {
    return (object.effective('name')[0] ?? '') === '' ? 'Error: must set header name\nobject check operator error, -56, discard the setting' : undefined;
  },
};

export const ICAP_SERVER: FortiTableSpec = {
  path: ['icap', 'server'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460.1,
  help: 'Configure ICAP servers.',
  attributes: [
    named('name', 'Server name.'),
    choice('addr-type', 'Address type of the remote ICAP server: IPv4, IPv6 or FQDN.', [
      { keyword: 'ip4', description: 'Use an IPv4 address for the remote ICAP server.' },
      { keyword: 'ip6', description: 'Use an IPv6 address for the remote ICAP server.' },
      { keyword: 'fqdn', description: 'Use the FQDN for the forwarding proxy server.' },
    ], 'ip4'),
    { name: 'ip-address', help: 'IPv4 address of the ICAP server.', quoted: false, parts: [{ name: 'ip-address', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'], rejects: value => (isValidIPv4(value) ? null : { lines: [`invalid IP address format/value ${value}`, `node_check_object fail! for ip-address ${value}`], code: -8 }) },
    count('port', 'ICAP server port.', 1, 65535, 1344),
    count('max-connections', 'Maximum number of concurrent connections to ICAP server (unlimited = 0, default = 100). Must not be less than wad-worker-count.', 0, 4294967295, 100),
    enable('secure', 'Enable/disable secure connection to ICAP server.'),
    { ...reference('ssl-cert', 'CA certificate name.', ['vpn certificate local', 'vpn certificate ca']), datasourceReference: true, availableWhen: object => object.effective('secure')[0] === 'enable' },
    enable('healthcheck', 'Enable/disable ICAP remote server health checking. Attempts to connect to the remote ICAP server to verify that the server is operating normally.'),
  ],
  onCommit(object) {
    const address = object.effective('ip-address')[0] ?? '0.0.0.0';
    if (address === '0.0.0.0') return `invalid IP address format/value ${address}\nnode_check_object fail! for ip-address ${address}\nAttribute 'ip-address' value '${address}' checking fail -8\n@end -8`;
    return undefined;
  },
};

export const ICAP_SERVER_GROUP: FortiTableSpec = {
  path: ['icap', 'server-group'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460.2,
  help: 'Configure an ICAP server group consisting of multiple forward servers. Supports failover and load balancing.',
  attributes: [
    named('name', 'Configure an ICAP server group consisting one or multiple forward servers. Supports failover and load balancing.'),
    choice('ldb-method', 'Load balance method.', [
      { keyword: 'weighted', description: 'Load balance traffic to forward servers based on assigned weights.' },
      { keyword: 'least-session', description: 'Send new sessions to the server with lowest session count.' },
      { keyword: 'active-passive', description: 'Send new sessions to active server with high weight.' },
    ], 'weighted'),
  ],
  children: [SERVER_LIST],
};

export const ICAP_PROFILE: FortiTableSpec = {
  path: ['icap', 'profile'],
  fullShowsEmpty: true,
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460.3,
  help: 'Configure ICAP profiles.',
  attributes: [
    named('name', 'Profile name.'),
    { ...reference('replacemsg-group', 'Replacement message group.', ['system replacemsg-group']), datasourceReference: true },
    { ...text('comment', 'Comment.'), quoted: true },
    enable('request', 'Enable/disable whether an HTTP request is passed to an ICAP server.'),
    { ...reference('request-server', 'ICAP server to use for an HTTP request.', ['icap server', 'icap server-group']), datasourceReference: true, availableWhen: object => object.effective('request')[0] === 'enable' },
    { ...choice('request-failure', 'Action to take if the ICAP server cannot be contacted when processing an HTTP request.', [{ keyword: 'error', description: 'Error.' }, { keyword: 'bypass', description: 'Bypass.' }], 'error'), availableWhen: object => object.effective('request')[0] === 'enable' },
    enable('response', 'Enable/disable whether an HTTP response is passed to an ICAP server.'),
    { ...reference('response-server', 'ICAP server to use for an HTTP response.', ['icap server', 'icap server-group']), datasourceReference: true, availableWhen: object => object.effective('response')[0] === 'enable' },
    { ...choice('response-failure', 'Action to take if the ICAP server cannot be contacted when processing an HTTP response.', [{ keyword: 'error', description: 'Error.' }, { keyword: 'bypass', description: 'Bypass.' }], 'error'), availableWhen: object => object.effective('response')[0] === 'enable' },
    { ...enable('response-req-hdr', 'Enable/disable addition of req-hdr for ICAP response modification (respmod) processing.', true), availableWhen: object => object.effective('response')[0] === 'enable' },
    multiChoice('file-transfer', 'Configure the file transfer protocols to pass transferred files to an ICAP server as REQMOD.', [
      ['ssh', 'Forward file transfer with SSH protocol to ICAP server for further processing.'],
      ['ftp', 'Forward file transfer with FTP protocol to ICAP server for further processing.'],
    ]),
    enable('streaming-content-bypass', 'Enable/disable bypassing of ICAP server for streaming content.'),
    enable('ocr-only', 'Enable/disable this FortiGate unit to submit only OCR interested content to the ICAP server.'),
    enable('204-response', 'Enable/disable allowance of 204 response from ICAP server.'),
    enable('preview', 'Enable/disable preview of data to ICAP server.'),
    { ...count('preview-data-length', 'Preview data length to be sent to ICAP server.', 0, 4096, 0), availableWhen: object => object.effective('preview')[0] === 'enable' },
    multiChoice('methods', 'The allowed HTTP methods that will be sent to ICAP server for further processing.',
      ['delete', 'get', 'head', 'options', 'post', 'put', 'trace', 'connect', 'other'].map(method => [method, `Forward HTTP request or response with ${method.toUpperCase()} method to ICAP server for further processing.`] as const),
      ['delete', 'get', 'head', 'options', 'post', 'put', 'trace', 'connect', 'other']),
    enable('icap-block-log', 'Enable/disable UTM log when infection found (default = disable).'),
    enable('chunk-encap', 'Enable/disable chunked encapsulation (default = disable).'),
    multiChoice('extension-feature', 'Enable/disable ICAP extension features.', [['scan-progress', 'Support X-Scan-Progress-Interval ICAP header.']]),
    count('timeout', 'Time (in seconds) that ICAP client waits for the response from ICAP server.', 30, 3600, 30),
  ],
  children: [ICAP_HEADERS],
  onCommit(object) {
    if (object.effective('request')[0] === 'enable' && (object.effective('request-server')[0] ?? '') === '') return "Attribute 'request-server' MUST be set.";
    if (object.effective('response')[0] === 'enable' && (object.effective('response-server')[0] ?? '') === '') return "Attribute 'response-server' MUST be set.";
    return undefined;
  },
};

const SSH_CHANNELS: readonly (readonly [string, string])[] = [
  ['x11', 'X server forwarding.'], ['shell', 'SSH shell.'], ['exec', 'SSH execution.'], ['port-forward', 'Port forwarding.'],
  ['tun-forward', 'Tunnel forwarding.'], ['sftp', 'SFTP.'], ['scp', 'SCP.'], ['unknown', 'Unknown channel.'],
];

export const SSH_FILTER_PROFILE: FortiTableSpec = {
  path: ['ssh-filter', 'profile'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460.4,
  help: 'SSH filter profile.',
  attributes: [
    named('name', 'SSH filter profile name.'),
    multiChoice('block', 'SSH blocking options.', SSH_CHANNELS),
    multiChoice('log', 'SSH logging options.', SSH_CHANNELS),
    enable('default-command-log', 'Enable/disable logging unmatched shell commands.'),
  ],
  children: [SHELL_COMMANDS],
};

export const SCTP_FILTER_PROFILE: FortiTableSpec = {
  path: ['sctp-filter', 'profile'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460.5,
  help: 'Configure SCTP filter profiles.',
  attributes: [
    named('name', 'Profile name.'),
    { ...text('comment', 'Comment.'), quoted: true },
  ],
  children: [PPID_FILTERS],
};

const BOOKMARKS: FortiTableSpec = {
  path: ['bookmarks'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 460.71,
  help: 'Bookmark table.',
  attributes: [
    named('name', 'Bookmark name.'),
    choice('apptype', 'Application type.', [
      { keyword: 'ftp', description: 'FTP.' }, { keyword: 'rdp', description: 'RDP.' }, { keyword: 'sftp', description: 'SFTP.' },
      { keyword: 'smb', description: 'SMB/CIFS.' }, { keyword: 'ssh', description: 'SSH.' }, { keyword: 'telnet', description: 'Telnet.' },
      { keyword: 'vnc', description: 'VNC.' }, { keyword: 'web', description: 'HTTP/HTTPS.' },
    ], 'web'),
    { ...text('url', 'URL parameter.'), quoted: true },
    { ...text('description', 'Description.'), quoted: true },
    enable('sso', 'Single sign-on.'),
  ],
  onCommit(object) {
    return (object.effective('apptype')[0] ?? '') === '' ? "Attribute 'apptype' MUST be set." : undefined;
  },
};

export const ZTNA_WEB_PORTAL_BOOKMARK: FortiTableSpec = {
  path: ['ztna', 'web-portal-bookmark'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 460.7,
  help: 'Configure ztna web-portal bookmark.',
  attributes: [
    named('name', 'Bookmark name.'),
    { ...refList('users', 'User name.', ['user local']), datasourceReference: true },
    { ...refList('groups', 'User groups.', ['user group']), datasourceReference: true },
  ],
  children: [BOOKMARKS],
};

export const ABSENT_TABLE_SPECS: readonly FortiTableSpec[] = [
  AUTHENTICATION_SCHEME, AUTHENTICATION_RULE, ICAP_SERVER, ICAP_SERVER_GROUP, ICAP_PROFILE, SSH_FILTER_PROFILE, SCTP_FILTER_PROFILE, ZTNA_WEB_PORTAL_BOOKMARK,
];

export type { FortiObjectView };
