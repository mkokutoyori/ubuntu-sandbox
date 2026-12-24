import { address, choice, count, enable, refList, reference, text, type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec } from './types';
import { addressOwnedByInterface } from './rejections';

const bare = (name: string, help: string, byDefault: string): FortiAttributeSpec => ({
  name, help, quoted: false,
  parts: [{ name, type: 'WORD', description: help }],
  defaultValue: [byDefault],
});

const email = (name: string, help: string): FortiAttributeSpec => ({
  ...text(name, help),
  quoted: true,
  rejects: (value: string) => /^[^@\s]+@[^@\s]+$/.test(value) || value === ''
    ? null
    : { lines: [`${value} is not a valid email address.`, `node_check_object fail! for ${name} ${value}`], code: -651 },
});

const logSwitch = (name: string, what: string): FortiAttributeSpec => enable(name, `Enable/disable ${what} in alert email.`);

export const ALERTEMAIL_SETTING: FortiTableSpec = {
  path: ['alertemail', 'setting'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 261,
  help: 'Configure alert email settings.',
  attributes: [
    { ...text('username', 'Name that appears in the From: field of alert emails (max. 63 characters).'), quoted: true },
    email('mailto1', 'Email address to send alert email to (usually a system administrator) (max. 63 characters).'),
    email('mailto2', 'Optional second email address to send alert email to (max. 63 characters).'),
    email('mailto3', 'Optional third email address to send alert email to (max. 63 characters).'),
    choice('filter-mode', 'How to filter log messages that are sent to alert emails.', [
      { keyword: 'category', description: 'Filter based on category.' },
      { keyword: 'threshold', description: 'Filter based on severity.' },
    ], 'category'),
    count('email-interval', 'Interval between sending alert emails (1 - 99999 min, default = 5).', 1, 99999, 5),
    logSwitch('IPS-logs', 'IPS logs'),
    logSwitch('firewall-authentication-failure-logs', 'firewall authentication failure logs'),
    logSwitch('HA-logs', 'HA logs'),
    logSwitch('IPsec-errors-logs', 'IPsec error logs'),
    logSwitch('FDS-update-logs', 'FortiGuard update logs'),
    logSwitch('PPP-errors-logs', 'PPP error logs'),
    logSwitch('sslvpn-authentication-errors-logs', 'SSL-VPN authentication error logs'),
    logSwitch('antivirus-logs', 'antivirus logs'),
    logSwitch('webfilter-logs', 'web filter logs'),
    logSwitch('configuration-changes-logs', 'configuration change logs'),
    logSwitch('violation-traffic-logs', 'violation traffic logs'),
    logSwitch('admin-login-logs', 'administrator login/logout logs'),
    { ...enable('FDS-license-expiring-warning', 'Enable/disable FortiGuard license expiration warnings in alert email.') },
    { ...enable('log-disk-usage-warning', 'Enable/disable disk usage warnings in alert email.') },
    { ...enable('FSSO-disconnect-logs', 'Enable/disable logging of FSSO collector agent disconnect.') },
    logSwitch('ssh-logs', 'SSH logs'),
    count('local-disk-usage', 'Disk usage percentage at which to send alert email (1 - 99 percent, default = 75).', 1, 99, 75),
  ],
};

export const AUTHENTICATION_SETTING: FortiTableSpec = {
  path: ['authentication', 'setting'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'authgrp',
  renderOrder: 262,
  help: 'Configure authentication setting.',
  fullShowsEmpty: true,
  attributes: [
    { ...reference('active-auth-scheme', 'Active authentication method (scheme name).', ['authentication scheme']), datasourceReference: true },
    { ...reference('sso-auth-scheme', 'Single-Sign-On authentication method (scheme name).', ['authentication scheme']), datasourceReference: true },
    { ...bare('update-time', 'Time of the last update.', '0000-00-00 00:00:00'), rejects: value => ({ lines: ['The attribute is not user-changeable.', `node_check_object fail! for update-time ${value}`], code: -651 }) },
    enable('persistent-cookie', 'Enable/disable persistent cookie on web portal authentication (default = enable).', true),
    enable('ip-auth-cookie', 'Enable/disable persistent cookie on IP based web portal authentication (default = disable).'),
    count('cookie-max-age', 'Persistent web portal cookie maximum age in minutes (30 - 10080 (1 week), default = 480 (8 hours)).', 30, 10080, 480),
    count('cookie-refresh-div', 'Refresh rate divider of persistent web portal cookie (default = 2). Refresh value = cookie-max-age/cookie-refresh-div.', 2, 4, 2),
    choice('captive-portal-type', 'Captive portal type.', [
      { keyword: 'fqdn', description: 'Use FQDN for captive portal.' },
      { keyword: 'ip', description: 'Use an IP address for captive portal.' },
    ], 'fqdn'),
    { ...reference('captive-portal', 'Captive portal host name.', ['firewall address']), datasourceReference: true, availableWhen: object => object.effective('captive-portal-type')[0] !== 'ip' },
    { ...reference('captive-portal6', 'IPv6 captive portal host name.', ['firewall address6']), datasourceReference: true, availableWhen: object => object.effective('captive-portal-type')[0] !== 'ip' },
    { ...address('captive-portal-ip', 'Captive portal IP address.', '0.0.0.0'), availableWhen: object => object.effective('captive-portal-type')[0] === 'ip' },
    { ...text('captive-portal-ip6', 'Captive portal IPv6 address.', '::'), quoted: false, availableWhen: object => object.effective('captive-portal-type')[0] === 'ip' },
    enable('cert-auth', 'Enable/disable redirecting certificate authentication to HTTPS portal.'),
    count('captive-portal-port', 'Captive portal port number (1 - 65535, default = 7830).', 1, 65535, 7830),
    enable('auth-https', 'Enable/disable redirecting HTTP user authentication to HTTPS.', true),
    count('captive-portal-ssl-port', 'Captive portal SSL port number (1 - 65535, default = 7831).', 1, 65535, 7831),
    { ...refList('user-cert-ca', 'CA certificate used for client certificate verification.', ['vpn certificate ca']), datasourceReference: true, omittedWhenEmpty: true },
    { ...refList('dev-range', 'Address range for the IP based device query.', ['firewall address', 'firewall addrgrp']), datasourceReference: true, omittedWhenEmpty: true },
  ],
};

const proxyOn = (object: FortiObjectView): boolean => object.effective('status')[0] === 'enable';
const ftpsOn = (object: FortiObjectView): boolean => object.effective('ssl')[0] === 'enable';

export const FTP_PROXY_EXPLICIT: FortiTableSpec = {
  path: ['ftp-proxy', 'explicit'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 263,
  help: 'Configure explicit FTP proxy settings.',
  attributes: [
    enable('status', 'Enable/disable the explicit FTP proxy.'),
    { name: 'incoming-port', help: 'Accept incoming FTP requests on one or more ports.', quoted: false, multiValue: true, parts: [{ name: 'incoming-port', type: 'WORD', description: 'Port or port range.' }], defaultValue: ['21'], availableWhen: proxyOn,
      rejects: value => (/^\d+(-\d+)?$/.test(value) && value.split('-').every(part => Number(part) <= 65535) ? null : { lines: [`node_check_object fail! for incoming-port ${value}`], code: -651 }) },
    { ...address('incoming-ip', 'Accept incoming FTP requests from this IP address. An interface must have this IP address.', '0.0.0.0'), availableWhen: proxyOn, rejects: addressOwnedByInterface(() => ({ lines: ['No manual addressing interface has this IP address'], code: -651, bare: true })) },
    { ...address('outgoing-ip', 'Outgoing FTP requests will leave from this IP address. An interface must have this IP address.'), availableWhen: proxyOn, rejects: addressOwnedByInterface(() => ({ lines: ['No manual addressing interface has this IP address'], code: -651, bare: true })) },
    { ...choice('sec-default-action', 'Accept or deny explicit FTP proxy sessions when no FTP proxy firewall policy exists.', [{ keyword: 'accept', description: 'accept' }, { keyword: 'deny', description: 'deny' }], 'deny'), availableWhen: proxyOn },
    { ...choice('server-data-mode', 'Determine mode of data session on FTP server side.', [{ keyword: 'client', description: 'client' }, { keyword: 'passive', description: 'passive' }], 'client'), availableWhen: proxyOn },
    enable('ssl', 'Enable/disable the explicit FTPS proxy.'),
    { ...reference('ssl-cert', 'List of certificate names to use for SSL connections to explicit FTP proxy.', ['vpn certificate local']), datasourceReference: true, availableWhen: ftpsOn },
    { ...choice('ssl-dh-bits', 'Bit-size of Diffie-Hellman (DH) prime used in DHE-RSA negotiation (default = 2048).', [{ keyword: '768', description: '768' }, { keyword: '1024', description: '1024' }, { keyword: '1536', description: '1536' }, { keyword: '2048', description: '2048' }], '2048'), availableWhen: ftpsOn },
    { ...choice('ssl-algorithm', 'Relative strength of encryption algorithms accepted in negotiation.', [{ keyword: 'high', description: 'high' }, { keyword: 'medium', description: 'medium' }, { keyword: 'low', description: 'low' }], 'high'), availableWhen: ftpsOn },
  ],
};

export const AUTOMATION_SETTING: FortiTableSpec = {
  path: ['automation', 'setting'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 264,
  help: 'Automation setting configuration.',
  attributes: [
    count('max-concurrent-stitches', 'Maximum number of automation stitches that are allowed to run concurrently.', 32, 1024, 512),
    enable('fabric-sync', 'Enable/disable synchronization of automation settings with security fabric.', true),
  ],
  onCommit(object, context) {
    context.device.automation().setMaxConcurrent(Number(object.effective('max-concurrent-stitches')[0] ?? 512));
  },
};

export const REPORT_SETTING: FortiTableSpec = {
  path: ['report', 'setting'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'loggrp',
  renderOrder: 265,
  help: 'Report setting configuration.',
  attributes: [
    enable('pdf-report', 'Enable/disable PDF report.', true),
    enable('fortiview', 'Enable/disable historical FortiView.', true),
    choice('report-source', 'Report log source.', [
      { keyword: 'forward-traffic', description: 'Report includes forward traffic logs.' },
      { keyword: 'sniffer-traffic', description: 'Report includes sniffer traffic logs.' },
      { keyword: 'local-deny-traffic', description: 'Report includes local deny traffic logs.' },
    ], 'forward-traffic'),
    count('web-browsing-threshold', 'Web browsing time calculation threshold (3 - 15 min).', 3, 15, 3),
    count('top-n', 'Number of items to populate (1000 - 20000).', 1000, 20000, 1000),
  ],
};

export const DPDK_GLOBAL: FortiTableSpec = {
  path: ['dpdk', 'global'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 266,
  help: 'Configure global DPDK options.',
  attributes: [
    enable('status', 'Enable/disable DPDK operation for the entire system.'),
    { name: 'interface', help: 'Physical interfaces that enable DPDK.', quoted: true, multiValue: true, referenceTo: ['system interface'], parts: [{ name: 'interface', type: 'WORD', description: 'Interface name.' }] },
    { ...enable('multiqueue', 'Enable/disable multi-queue RX/TX support for all DPDK ports.'), showDefault: true },
    { ...enable('sleep-on-idle', 'Enable/disable sleep-on-idle support for all FDH engines.'), showDefault: true },
    { ...enable('elasticbuffer', 'Enable/disable elasticbuffer support for all DPDK ports.'), showDefault: true },
    { ...text('protects', 'Special arguments for device'), quoted: false, showDefault: true },
    { ...choice('per-session-accounting', 'Enable/disable per-session accounting.', [
      { keyword: 'disable', description: 'Disable per-session accounting.' },
      { keyword: 'traffic-log-only', description: 'Enable per-session accounting only for VNP sessions with traffic logging turned on in firewall policy.' },
      { keyword: 'enable', description: 'Enable per-session accounting for all VNP sessions. *Affect performance.' },
    ], 'traffic-log-only'), showDefault: true },
    { ...enable('ipsec-offload', 'Enable/disable DPDK IPsec phase 2 offloading.'), showDefault: true },
    {
      ...count('hugepage-percentage', 'Percentage of main memory allocated to hugepages, which are available for DPDK operation.', 15, 50, 30),
      showDefault: true,
      rejects: (value: string) => value === '0' ? { lines: ['node_check_object fail! for hugepage-percentage 0'], code: -89 } : null,
    },
    { ...count('mbufpool-percentage', 'Percentage of main memory allocated to DPDK packet buffer.', 5, 50, 25), showDefault: true },
    { ...count('session-table-percentage', 'Percentage of main memory allocated to DPDK session table.', 3, 15, 5), showDefault: true },
  ],
};

export const ENDPOINT_CONTROL_SETTINGS: FortiTableSpec = {
  path: ['endpoint-control', 'settings'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 267,
  help: 'Configure endpoint control settings.',
  attributes: [
    enable('override', 'Override global EMS table for this VDOM.'),
  ],
};

export const WANOPT_SETTINGS: FortiTableSpec = {
  path: ['wanopt', 'settings'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'wanoptgrp',
  renderOrder: 268,
  help: 'Configure WAN optimization settings.',
  attributes: [
    { ...text('host-id', "Local host ID (must also be entered in the remote FortiGate's peer list)."), quoted: true, showDefault: true, defaultValue: ['default-id'], rejects: (value: string) => value === '' ? { lines: [], code: -56 } : null },
    choice('tunnel-ssl-algorithm', 'Relative strength of encryption algorithms accepted during tunnel negotiation.', [
      { keyword: 'low', description: 'Low encryption algorithms accepted in tunnel negotiation.' },
    ], 'low'),
    choice('auto-detect-algorithm', 'Auto detection algorithms used in tunnel negotiations.', [
      { keyword: 'simple', description: 'Use the same TCP option value in SYN/SYNACK packets. Backward compatible.' },
      { keyword: 'diff-req-resp', description: 'Use different TCP option values in SYN/SYNACK packets to avoid false positive detection.' },
    ], 'simple'),
    choice('tunnel-optimization', 'WANOpt tunnel optimization option.', [
      { keyword: 'memory-usage', description: 'Optimize tunnel for low system memory usage.' },
      { keyword: 'balanced', description: 'Optimize tunnel to balance between system memory usage and throughput.' },
      { keyword: 'throughput', description: 'Optimize tunnel for throughput.' },
    ], 'balanced'),
  ],
};

export const ABSENT_SETTING_SPECS: readonly FortiTableSpec[] = [
  ALERTEMAIL_SETTING, AUTHENTICATION_SETTING, FTP_PROXY_EXPLICIT, AUTOMATION_SETTING, REPORT_SETTING,
  DPDK_GLOBAL, ENDPOINT_CONTROL_SETTINGS, WANOPT_SETTINGS,
];
