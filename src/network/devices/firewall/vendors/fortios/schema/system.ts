import { centralNatNeedsNoVip } from './crossFamilyDatasource';
import { attachedInterface, tunnelInterface } from './tunnelInterface';
import { FORTIGUARD_NTP_SERVERS } from '../../../mgmt/FirewallNtp';
import * as rejections from './rejections';
import { IPAddress } from '../../../../../core/types';
import {
  address, addressMask, choice, count, enable, reference, refList, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiRejection, type FortiSchemaEnvironment, type FortiTableSpec,
  type LldpSetting,
  type LldpVdomSetting,
} from './types';
import {
  IMPLEMENTED_CIPHERS, IMPLEMENTED_HOST_KEY_ALGORITHMS, IMPLEMENTED_KEX_METHODS, IMPLEMENTED_MACS,
} from '../../../../../protocols/ssh/transport/SshAlgorithms';
import { FORTIOS_SESSION_HELPER_NAMES } from '../sessionHelpers';
import {
  MANAGEMENT_SERVICES, type ManagementService,
} from '../../../mgmt/ManagementAccess';
import { resolveFortiTimezone, unimplementedFortiIndexes } from './timezones';
import type { EmailSecurity } from '../../../mgmt/EmailService';
import type { DnsZoneEntryType } from '../../../l3/FirewallDnsServer';
import type { AdvertisedPrefix } from '../../../l3/FirewallIpv6';
import { isValidIPv4 } from '../../../../../core/ip';
import { parseIpv6Prefix } from '../../../../../core/Ipv6Arithmetic';
import { CONSOLE_BAUD_RATES } from '../../../mgmt/ConsoleSettings';
import { ADMIN_DISCLAIMER_MESSAGES } from '../../../mgmt/LoginBanners';
import {
  CONSERVE_THRESHOLD_MIN, CONSERVE_THRESHOLD_MAX, DEFAULT_CONSERVE_THRESHOLDS,
} from '../../../health/SystemLoad';
import {
  DEFAULT_FRAGMENT_MEM_MB, MIN_FRAGMENT_MEM_MB, MAX_FRAGMENT_MEM_MB,
} from '../../../l3/FragmentReassembly';
import {
  DEFAULT_REUSE_PASSWORD_LIMIT, MIN_REUSE_PASSWORD_LIMIT, MAX_REUSE_PASSWORD_LIMIT,
  DEFAULT_PASSWORD_HISTORY_THRESHOLD, MIN_PASSWORD_HISTORY_THRESHOLD,
  MAX_PASSWORD_HISTORY_THRESHOLD,
} from '../../../identity/PasswordHistory';

const ACCESS_SERVICE_HELP: Readonly<Record<ManagementService, string>> = Object.freeze({
  ping: 'PING access.',
  https: 'HTTPS access.',
  http: 'HTTP access.',
  ssh: 'SSH access.',
  telnet: 'TELNET access.',
  snmp: 'SNMP access.',
  fgfm: 'FortiManager access.',
});

const ACCESS_SERVICES = MANAGEMENT_SERVICES.map(service => ({
  keyword: service, description: ACCESS_SERVICE_HELP[service],
}));

function sshAlgorithmList(name: string, help: string, values: readonly string[]): FortiAttributeSpec {
  return {
    name,
    help,
    quoted: false,
    multiValue: true,
    parts: [{
      name, type: 'ENUM', description: help,
      values: values.map((keyword) => ({ keyword, description: keyword })),
    }],
    defaultValue: [],
  };
}

export { parseIpv6Prefix };


function isStatic(object: FortiObjectView): boolean {
  return object.effective('mode')[0] === 'static' && isRouted(object);
}

function isDhcpClient(object: FortiObjectView): boolean {
  return object.effective('mode')[0] === 'dhcp' && isRouted(object);
}

function isRouted(object: FortiObjectView): boolean {
  return object.setting('system settings', 'opmode')[0] !== 'transparent';
}

function isTransparent(object: FortiObjectView): boolean {
  return object.effective('opmode')[0] === 'transparent';
}

export function interfaceType(object: FortiObjectView): string {
  if (object.isExplicit('type')) return object.effective('type')[0] ?? 'physical';
  return object.hasPhysicalKey() ? 'physical' : 'vlan';
}

function isVlan(object: FortiObjectView): boolean {
  return interfaceType(object) === 'vlan';
}

const PARENTED_TYPES: readonly string[] = ['vlan', 'tunnel', 'vxlan'];

function restsOnAnInterface(object: FortiObjectView): boolean {
  return PARENTED_TYPES.includes(interfaceType(object));
}

function isAggregate(object: FortiObjectView): boolean {
  return object.effective('type')[0] === 'aggregate';
}

const FACTORY_ALIAS = 'FortiGate-VM64-KVM';

const GLOBAL_SETTINGS: FortiTableSpec = {
  path: ['system', 'global'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 10,
  help: 'Configure global attributes.',
  attributes: [
    { ...word('hostname', 'FortiGate unit name.', 'FortiGate'), rejects: rejections.invalidHostname },
    { ...word('alias', 'Alias for this FortiGate unit.', FACTORY_ALIAS), showDefault: true },
    { ...enable('gui-display-hostname', "Enable/disable displaying the FortiGate's hostname on the GUI login page.") },
    choice('gui-theme', 'Color scheme for the administration GUI.', [
      { keyword: 'jade', description: 'Jade theme.' },
      { keyword: 'neutrino', description: 'Neutrino theme.' },
      { keyword: 'mariner', description: 'Mariner theme.' },
      { keyword: 'graphite', description: 'Graphite theme.' },
      { keyword: 'melongene', description: 'Melongene theme.' },
      { keyword: 'jet-stream', description: 'Jet Stream theme.' },
      { keyword: 'security-fabric', description: 'Security Fabric theme.' },
      { keyword: 'retro', description: 'FortiOS v3 Retro theme.' },
      { keyword: 'dark-matter', description: 'Dark Matter theme.' },
      { keyword: 'onyx', description: 'Onyx theme.' },
      { keyword: 'eclipse', description: 'Eclipse theme.' },
    ], 'jade'),
    count('admintimeout', 'Number of minutes before an idle administrator times out.',
      1, 480, 5),
    count('admin-sport', 'Administrative access port for HTTPS.', 1, 65535, 443),
    count('admin-ssh-port', 'Administrative access port for SSH.', 1, 65535, 22),
    sshAlgorithmList('ssh-kex-algo', 'Select one or more SSH kex algorithms.',
      IMPLEMENTED_KEX_METHODS),
    sshAlgorithmList('ssh-enc-algo', 'Select one or more SSH ciphers.',
      IMPLEMENTED_CIPHERS),
    sshAlgorithmList('ssh-mac-algo', 'Select one or more SSH MAC algorithms.',
      IMPLEMENTED_MACS),
    sshAlgorithmList('ssh-hostkey-algo', 'Select one or more SSH hostkey algorithms.',
      IMPLEMENTED_HOST_KEY_ALGORITHMS),
    count('admin-port', 'Administrative access port for HTTP.', 1, 65535, 80),
    count('admin-telnet-port', 'Administrative access port for TELNET.', 1, 65535, 23),
    enable('admin-ssh-password', 'Enable/disable password authentication for SSH admin access.', true),
    count('admin-login-max', 'Maximum number of administrators who can be logged in at the same time.', 1, 100, 100),
    count('admin-lockout-threshold', 'Number of failed login attempts before lockout.',
      1, 10, 3),
    count('admin-lockout-duration', 'Lockout duration in seconds.', 1, 2147483647, 60),
    enable('admin-concurrent', 'Enable/disable concurrent administrator logins.', true),
    enable('admin-https-redirect',
      'Redirect HTTP administrative access to HTTPS.', true),
    enable('lldp-transmission',
      'Enable/disable Link Layer Discovery Protocol (LLDP) transmission.'),
    enable('lldp-reception',
      'Enable/disable Link Layer Discovery Protocol (LLDP) reception.'),
    {
      ...reference('admin-server-cert',
        'Server certificate that the HTTPS administrative access presents.',
        ['vpn certificate local'], 'self-sign'),
      certificateReference: true,
    },
    enable('revision-backup-on-logout',
      'Enable/disable back-up of the configuration to a revision when an'
      + ' administrator logs out.'),
    {
      ...choice('cfg-save', 'Configuration file save mode for CLI changes.', [
        { keyword: 'automatic', description: 'Save after every change.' },
        { keyword: 'manual', description: 'Save on `execute cfg save`.' },
        { keyword: 'revert', description: 'Save manually, then revert on idle.' },
      ], 'automatic'),
      unimplementedValues: {
        revert: 'reverting on an idle administrative session needs a per-session '
          + 'idle timer this build does not keep; `manual` gives the same save '
          + 'and reload behaviour without the automatic revert.',
      },
    },
    {
      ...choice('vdom-mode', 'Virtual domain mode.', [
        { keyword: 'no-vdom', description: 'Disable virtual domains.' },
        { keyword: 'multi-vdom', description: 'Enable multiple virtual domains.' },
        { keyword: 'split-vdom', description: 'Enable split-task virtual domains.' },
      ], 'no-vdom'),
      hidden: true,
    },
    count('memory-use-threshold-extreme',
      'Threshold at which memory usage is considered extreme and new sessions'
      + ' are dropped, in percent of total RAM.',
      CONSERVE_THRESHOLD_MIN, CONSERVE_THRESHOLD_MAX,
      DEFAULT_CONSERVE_THRESHOLDS.extremePercent),
    count('memory-use-threshold-red',
      'Threshold at which memory usage forces the FortiGate to enter conserve'
      + ' mode, in percent of total RAM.',
      CONSERVE_THRESHOLD_MIN, CONSERVE_THRESHOLD_MAX,
      DEFAULT_CONSERVE_THRESHOLDS.redPercent),
    count('memory-use-threshold-green',
      'Threshold at which memory usage forces the FortiGate to leave conserve'
      + ' mode, in percent of total RAM.',
      CONSERVE_THRESHOLD_MIN, CONSERVE_THRESHOLD_MAX,
      DEFAULT_CONSERVE_THRESHOLDS.greenPercent),
    choice('av-failopen', 'Action to take when the antivirus proxy runs low on memory.', [
      { keyword: 'pass', description: 'Bypass the antivirus proxy and let traffic through.' },
      { keyword: 'off', description: 'Block new sessions that need the antivirus proxy.' },
      { keyword: 'one-shot', description: 'Bypass, and keep bypassing after conserve mode ends.' },
    ], 'pass'),
    count('auth-http-port', 'Port the captive portal answers HTTP on.', 1, 65535, 1000),
    count('auth-https-port', 'Port the captive portal answers HTTPS on.', 1, 65535, 1003),
    enable('auth-keepalive',
      'Enable to prevent user authentication sessions from timing out when idle.'),
    enable('ip-conflict-detection', 'Enable/disable logging of IPv4 address conflict detection.'),
    count('ip-fragment-mem-thresholds',
      'Maximum memory (MB) used to reassemble IPv4/IPv6 fragments.',
      MIN_FRAGMENT_MEM_MB, MAX_FRAGMENT_MEM_MB, DEFAULT_FRAGMENT_MEM_MB),
    {
      name: 'timezone',
      help: 'Time zone.',
      quoted: false,
      parts: [{
        name: 'timezone', type: 'WORD',
        description: 'Time zone index or IANA name.',
      }],
      defaultValue: ['4'],
      rejects: (value) => (resolveFortiTimezone(value) !== null ? null : { lines: ['entry not found in datasource'], code: -3 }),
      acceptsValue: (value) => resolveFortiTimezone(value) !== null,
      expectedValue: 'a time zone index <0-86> or an IANA name such as `Europe/Paris`.',
      unimplementedValues: unimplementedFortiIndexes(),
    },
    choice('language', 'GUI display language.', [
      { keyword: 'english', description: 'English.' }, { keyword: 'french', description: 'French.' },
      { keyword: 'spanish', description: 'Spanish.' }, { keyword: 'portuguese', description: 'Portuguese.' },
      { keyword: 'japanese', description: 'Japanese.' }, { keyword: 'trach', description: 'Traditional Chinese.' },
      { keyword: 'simch', description: 'Simplified Chinese.' }, { keyword: 'korean', description: 'Korean.' },
    ], 'english'),
    choice('ssl-min-proto-version', 'Minimum supported protocol version for SSL/TLS connections.', [
      { keyword: 'SSLv3', description: 'SSLv3.' }, { keyword: 'TLSv1', description: 'TLSv1.' },
      { keyword: 'TLSv1-1', description: 'TLSv1.1.' }, { keyword: 'TLSv1-2', description: 'TLSv1.2.' },
      { keyword: 'TLSv1-3', description: 'TLSv1.3.' },
    ], 'TLSv1-2'),
    { ...reference('management-vdom', 'Management virtual domain name.', ['vdom'], 'root'), datasourceReference: true },
    enable('admin-ssh-v1', 'Enable/disable SSH v1 compatibility.'),
    enable('daily-restart', 'Enable/disable daily restart of FortiGate unit.'),
    choice('check-reset-range', 'Configure ICMP error message verification.', [
      { keyword: 'strict', description: 'Check that the packet matches the session.' },
      { keyword: 'disable', description: 'Do not check.' },
      { keyword: 'default', description: 'Use the default behaviour.' },
    ], 'default'),
    enable('wireless-controller', 'Enable/disable the wireless controller feature.', true),
    choice('traffic-priority', 'Choose Type of Service (ToS) or Differentiated Services Code Point (DSCP) for traffic prioritization.', [
      { keyword: 'tos', description: 'ToS.' }, { keyword: 'dscp', description: 'DSCP.' },
    ], 'tos'),
    enable('gui-ipv6', 'Enable/disable IPv6 settings on the GUI.'),
    count('remoteauthtimeout', 'Number of seconds that the FortiGate waits for responses from remote RADIUS, LDAP, or TACACS+ authentication servers.', 1, 300, 5),
    count('ldapconntimeout', 'Global timeout for connections with remote LDAP servers in milliseconds.', 1, 300000, 500),
    count('proxy-auth-timeout', 'Authentication timeout in minutes for authenticated users.', 1, 300, 10),
    count('refresh', 'Statistics refresh interval second(s) in GUI.', 0, 4294967295, 0),
    {
      ...count('admin-console-timeout', 'Console login timeout that overrides the admin timeout value (15 - 300 seconds, default = 0, which disables the timeout).', 15, 300, 0),
      rejects: (value: string) => (/^\d+$/.test(value) && (Number(value) === 0 || (Number(value) >= 15 && Number(value) <= 300)) ? null
        : /^\d+$/.test(value) ? { lines: [`The admin-console-timeout value ${value} must be in the range of 15-300 or =0.`], code: -61 } : null),
    },
    enable('pre-login-banner',
      'Enable/disable the disclaimer shown before the login prompt.'),
    enable('post-login-banner',
      'Enable/disable the disclaimer shown after a successful login.'),
    count('user-history-password-threshold',
      'Number of previous passwords kept for each administrator.',
      MIN_PASSWORD_HISTORY_THRESHOLD, MAX_PASSWORD_HISTORY_THRESHOLD,
      DEFAULT_PASSWORD_HISTORY_THRESHOLD),
    enable('simulator-hints',
      '[simulator] Add a diagnostic line to refusals.', true),
    count('tcp-halfopen-timer', 'Number of seconds the FortiGate unit should wait to close'
      + ' a session after one peer has sent an open session packet but the other has not'
      + ' responded.', 1, 86400, 10),
    count('tcp-halfclose-timer', 'Number of seconds the FortiGate unit should wait to close'
      + ' a session after one peer has sent a FIN packet but the other has not responded.',
      1, 86400, 120),
    count('tcp-timewait-timer', 'Length of the TCP TIME-WAIT state in seconds.', 1, 300, 1),
    count('tcp-rst-timer', 'Length of the TCP CLOSE state in seconds.', 5, 300, 5),
    count('udp-idle-timer', 'UDP connection session timeout.', 1, 86400, 180),
    count('block-session-timer', 'Duration in seconds for blocked sessions (1 - 300 sec (5 minutes), default = 30).', 1, 300, 30),
    enable('auto-asic-offload', 'Enable/disable ASIC offloading.'),
  ],
  onCommit(object, context) {
    const number = (name: string, fallback: number) =>
      Number.parseInt(object.effective(name)[0] ?? '', 10) || fallback;

    context.device.applyGlobalSettings({
      hostname: object.isExplicit('hostname')
        ? object.effective('hostname')[0] : undefined,
      multiVdom: object.effective('vdom-mode')[0] !== 'no-vdom',
      cfgSaveMode: object.effective('cfg-save')[0] === 'manual' ? 'manual' : 'automatic',
      authHttpPort: number('auth-http-port', 1000),
      authHttpsPort: number('auth-https-port', 1003),
      authKeepAlive: object.effective('auth-keepalive')[0] === 'enable',
      fragmentMemoryMb: number('ip-fragment-mem-thresholds', DEFAULT_FRAGMENT_MEM_MB),
      ipConflictDetection: object.effective('ip-conflict-detection')[0] === 'enable',
      adminSshPort: number('admin-ssh-port', 22),
      sshAlgorithms: {
        ...(object.effective('ssh-kex-algo').length > 0 ? { kex: object.effective('ssh-kex-algo') } : {}),
        ...(object.effective('ssh-enc-algo').length > 0 ? { ciphers: object.effective('ssh-enc-algo') } : {}),
        ...(object.effective('ssh-mac-algo').length > 0 ? { macs: object.effective('ssh-mac-algo') } : {}),
        ...(object.effective('ssh-hostkey-algo').length > 0 ? { hostKey: object.effective('ssh-hostkey-algo') } : {}),
      },
      adminTelnetPort: number('admin-telnet-port', 23),
      adminHttpPort: number('admin-port', 80),
      adminHttpsPort: number('admin-sport', 443),
      adminTimeoutMin: number('admintimeout', 5),
      timezone: object.isExplicit('timezone')
        ? object.effective('timezone')[0] : undefined,
      adminSshPassword: object.effective('admin-ssh-password')[0] !== 'disable',
      adminLoginMax: number('admin-login-max', 100),
      adminConcurrent: object.effective('admin-concurrent')[0] !== 'disable',
      adminLockoutThreshold: number('admin-lockout-threshold', 3),
      adminLockoutDurationSec: number('admin-lockout-duration', 60),
      adminHttpsRedirect: object.effective('admin-https-redirect')[0] !== 'disable',
      adminServerCertificate: object.effective('admin-server-cert')[0] ?? 'self-sign',
      preLoginBanner: object.effective('pre-login-banner')[0] === 'enable',
      postLoginBanner: object.effective('post-login-banner')[0] === 'enable',
      lldpTransmission: object.effective('lldp-transmission')[0] === 'enable',
      lldpReception: object.effective('lldp-reception')[0] === 'enable',
      conserveThresholds: {
        extremePercent: number('memory-use-threshold-extreme',
          DEFAULT_CONSERVE_THRESHOLDS.extremePercent),
        redPercent: number('memory-use-threshold-red',
          DEFAULT_CONSERVE_THRESHOLDS.redPercent),
        greenPercent: number('memory-use-threshold-green',
          DEFAULT_CONSERVE_THRESHOLDS.greenPercent),
      },
      avFailopen: object.effective('av-failopen')[0] ?? 'pass',
      revisionOnLogout:
        object.effective('revision-backup-on-logout')[0] === 'enable',
      sessionTimers: {
        tcpHalfOpenSec: number('tcp-halfopen-timer', 10),
        tcpHalfCloseSec: number('tcp-halfclose-timer', 120),
        tcpTimeWaitSec: number('tcp-timewait-timer', 1),
        tcpResetSec: number('tcp-rst-timer', 5),
        udpIdleSec: number('udp-idle-timer', 180),
        blockedSec: number('block-session-timer', 30),
      },
    });
  },
};

export const SYSTEM_GLOBAL: FortiTableSpec = {
  ...GLOBAL_SETTINGS, attributes: [...GLOBAL_SETTINGS.attributes].sort((left, right) => (left.name < right.name ? -1 : 1)),
};

export const SYSTEM_REPLACEMSG_ADMIN: FortiTableSpec = {
  path: ['system', 'replacemsg', 'admin'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 13,
  keyOnConfigLine: true,
  help: 'Replacement messages shown to administrators.',
  predefined: [
    ADMIN_DISCLAIMER_MESSAGES.pre,
    ADMIN_DISCLAIMER_MESSAGES.post,
  ],
  attributes: [
    { ...word('msg-type', 'Message type.'), readOnly: true },
    { ...text('buffer', 'Message text.'), allowsReservedCharacters: true },
    choice('header', 'Header type.', [
      { keyword: 'none', description: 'No header.' },
      { keyword: 'http', description: 'HTTP header.' },
      { keyword: '8bit', description: '8-bit header.' },
    ], 'none'),
    choice('format', 'Format flag.', [
      { keyword: 'none', description: 'No format.' },
      { keyword: 'text', description: 'Plain text.' },
      { keyword: 'html', description: 'HTML.' },
    ], 'none'),
  ],
  onCommit(object, context) {
    context.device.applyReplacementMessage(object.key, object.effective('buffer')[0] ?? '');
  },
  onDelete(key, context) {
    context.device.applyReplacementMessage(key, '');
  },
};

export const SYSTEM_PASSWORD_POLICY: FortiTableSpec = {
  path: ['system', 'password-policy'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 12,
  help: 'Configure password policy for locally defined administrator passwords '
    + 'and IPsec pre-shared keys.',
  attributes: [
    enable('status', 'Enable/disable the password policy.'),
    {
      name: 'apply-to',
      help: 'Where the password policy applies.',
      quoted: false,
      multiValue: true,
      defaultValue: ['admin-password'],
      parts: [{
        name: 'apply-to', type: 'ENUM', description: 'Where the policy applies.',
        values: [
          { keyword: 'admin-password', description: 'Administrator passwords.' },
          { keyword: 'ipsec-preshared-key', description: 'IPsec pre-shared keys.' },
        ],
      }],
    },
    count('minimum-length', 'Minimum password length.', 8, 128, 8),
    count('min-lower-case-letter', 'Minimum number of lowercase characters.', 0, 128, 0),
    count('min-upper-case-letter', 'Minimum number of uppercase characters.', 0, 128, 0),
    count('min-non-alphanumeric', 'Minimum number of non-alphanumeric characters.',
      0, 128, 0),
    count('min-number', 'Minimum number of digits.', 0, 128, 0),
    count('min-change-characters',
      'Minimum number of characters that must differ from the old password.', 0, 128, 0),
    enable('expire-status', 'Enable/disable password expiration.'),
    {
      ...count('expire-day',
        'Number of days before an administrator password expires.', 1, 999, 90),
      availableWhen: (object) => object.effective('status')[0] === 'enable' && object.effective('expire-status')[0] === 'enable',
    },
    enable('reuse-password', 'Enable/disable reuse of a previous password.', true),
    count('reuse-password-limit',
      'Number of the kept passwords that may still be reused.',
      MIN_REUSE_PASSWORD_LIMIT, MAX_REUSE_PASSWORD_LIMIT,
      DEFAULT_REUSE_PASSWORD_LIMIT),
    enable('login-lockout-upon-downgrade', 'Enable/disable administrative user login lockout upon downgrade.'),
  ],
  onCommit(object, context) {
    context.device.applyPasswordExpiry({
      enabled: object.effective('status')[0] === 'enable'
        && object.effective('expire-status')[0] === 'enable',
      days: Number.parseInt(object.effective('expire-day')[0] ?? '90', 10),
    });

    const limit = Number.parseInt(object.effective('reuse-password-limit')[0] ?? '', 10);
    if (Number.isNaN(limit)) return;
    return context.device.refuseReuseLimit(limit) ?? undefined;
  },
};

const mailAuthenticated = (object: FortiObjectView): boolean => object.effective('authenticate')[0] === 'enable';

export const SYSTEM_EMAIL_SERVER: FortiTableSpec = {
  path: ['system', 'email-server'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 16,
  help: 'Configure the email server used by the FortiGate.',
  attributes: [
    choice('type', 'Use FortiGuard Message service or custom email server.', [{ keyword: 'custom', description: 'Use custom email server.' }], 'custom'),
    { ...text('server', 'SMTP server IP address or hostname.'), defaultValue: ['fortinet-notifications.com'] },
    count('port', 'SMTP server port.', 1, 65535, 465),
    address('source-ip', 'SMTP server IPv4 source IP.', '0.0.0.0'),
    { ...text('source-ip6', 'SMTP server IPv6 source IP.', '::'), quoted: false },
    enable('authenticate', 'Enable/disable authentication.'),
    { ...text('username', 'SMTP server user name for authentication.'), availableWhen: mailAuthenticated },
    { ...text('password', 'SMTP server user password for authentication.'), quoted: true, secret: true, availableWhen: mailAuthenticated },
    enable('validate-server', 'Enable/disable validation of server certificate.'),
    choice('security', 'Connection security used by the email server.', [{ keyword: 'none', description: 'None.' }, { keyword: 'starttls', description: 'STARTTLS.' }, { keyword: 'smtps', description: 'SSL/TLS.' }], 'smtps'),
    choice('ssl-min-proto-version', 'Minimum supported protocol version for SSL/TLS connections (default is to follow system global setting).', [{ keyword: 'default', description: 'Follow system global setting.' }, { keyword: 'SSLv3', description: 'SSLv3.' }, { keyword: 'TLSv1', description: 'TLSv1.' }], 'default'),
    choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', [{ keyword: 'auto', description: 'Set outgoing interface automatically.' }, { keyword: 'sdwan', description: 'Set outgoing interface by SD-WAN or policy routing rules.' }, { keyword: 'specify', description: 'Set outgoing interface manually.' }], 'auto'),
    count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
    { ...text('reply-to', 'Reply-To email address.'), hidden: true },
  ],
  onCommit(object, context) {
    context.device.applyEmailServer({
      server: object.effective('server')[0] ?? '',
      port: object.isExplicit('port') ? Number(object.effective('port')[0]) : undefined,
      security: (object.effective('security')[0] ?? 'smtps') as EmailSecurity,
      replyTo: object.effective('reply-to')[0] ?? '',
      validateServer: object.effective('validate-server')[0] === 'enable',
      credentials: object.effective('authenticate')[0] === 'enable'
        ? { username: object.effective('username')[0] ?? '', password: object.effective('password')[0] ?? '' } : undefined,
    });
  },
};

export const SYSTEM_CONSOLE: FortiTableSpec = {
  path: ['system', 'console'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 15,
  help: 'Configure console.',
  attributes: [
    choice('mode', 'Console mode.', [
      { keyword: 'batch', description: 'Batch mode.' },
      { keyword: 'line', description: 'Line mode.' },
    ], 'line'),
    choice('baudrate', 'Console baud rate.',
      CONSOLE_BAUD_RATES.map(rate => ({
        keyword: String(rate), description: `${rate} baud.`,
      })), '9600'),
    choice('output', 'Console output mode.', [
      { keyword: 'standard', description: 'No pause.' },
      { keyword: 'more', description: 'Pause after each screenful.' },
    ], 'more'),
    enable('login', 'Enable/disable login for the console.', true),
    {
      ...enable('fortiexplorer', 'Enable/disable FortiExplorer.'),
      unimplemented: 'this simulator has no USB management port.',
    },
  ],
  onCommit(object, context) {
    context.device.applyConsoleSettings({
      output: object.effective('output')[0] === 'standard' ? 'standard' : 'more',
      mode: object.effective('mode')[0] === 'batch' ? 'batch' : 'line',
      baudrate: Number.parseInt(object.effective('baudrate')[0] ?? '9600', 10),
      login: object.effective('login')[0] !== 'disable',
    });
  },
};

export const SYSTEM_SETTINGS: FortiTableSpec = {
  path: ['system', 'settings'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 20,
  help: 'Configure VDOM settings.',
  attributes: [
    choice('opmode', 'Operating mode.', [
      { keyword: 'nat', description: 'NAT/Route operating mode.' },
      { keyword: 'transparent', description: 'Transparent operating mode.' },
    ], 'nat'),
    choice('inspection-mode', 'Inspection mode for this VDOM.', [
      { keyword: 'proxy', description: 'Proxy based inspection.' },
      { keyword: 'flow', description: 'Flow based inspection.' },
    ], 'flow'),
    choice('ngfw-mode', 'Next Generation Firewall mode.', [
      { keyword: 'profile-based', description: 'Security profiles applied to policies.' },
      { keyword: 'policy-based', description: 'Application and URL are policy criteria.' },
    ], 'profile-based'),
    { ...enable('central-nat', 'Enable/disable central NAT.'), rejects: centralNatNeedsNoVip,
      availableWhen: (object) => !isTransparent(object) },
    { ...addressMask('manageip', 'Transparent mode management IP address and mask.'),
      availableWhen: isTransparent },
    { ...address('gateway', 'Transparent mode default gateway.'),
      availableWhen: isTransparent },
    choice('firewall-session-dirty',
      'Select how to manage sessions affected by firewall policy configuration changes.', [
        { keyword: 'check-all', description: 'Flush the sessions the policy accepted.' },
        { keyword: 'check-new', description: 'Keep existing sessions, check new ones.' },
        { keyword: 'check-policy-option', description: 'Use each policy own setting.' },
      ], 'check-all'),
    choice('lldp-transmission',
      'Enable/disable Link Layer Discovery Protocol (LLDP) for this VDOM '
      + 'or apply global settings to this VDOM.', [
        { keyword: 'enable', description: 'Transmit LLDP in this VDOM.' },
        { keyword: 'disable', description: 'Do not transmit LLDP in this VDOM.' },
        { keyword: 'global', description: 'Use the setting from `config system global`.' },
      ], 'global'),
    choice('lldp-reception',
      'Enable/disable Link Layer Discovery Protocol (LLDP) reception for this VDOM '
      + 'or apply global settings to this VDOM.', [
        { keyword: 'enable', description: 'Receive LLDP in this VDOM.' },
        { keyword: 'disable', description: 'Do not receive LLDP in this VDOM.' },
        { keyword: 'global', description: 'Use the setting from `config system global`.' },
      ], 'global'),
    enable('tcp-session-without-syn',
      'Enable/disable allowing TCP session without SYN flags.'),
    enable('ses-denied-traffic', 'Enable/disable including denied session in the session table.'),
    enable('strict-src-check', 'Enable/disable strict source verification.'),
    enable('asymroute', 'Enable/disable IPv4 asymmetric routing.'),
    enable('asymroute-icmp', 'Enable/disable ICMP asymmetric routing.'),
  ],
  onCommit(object, context) {
    const management = object.effective('manageip');
    context.device.setVdomLldp(
      (object.effective('lldp-transmission')[0] ?? 'global') as LldpVdomSetting,
      (object.effective('lldp-reception')[0] ?? 'global') as LldpVdomSetting);
    context.device.setSessionDirtyMode(
      object.effective('firewall-session-dirty')[0] ?? 'check-all');
    context.device.applyVdomSettings({
      tcpSessionWithoutSyn: object.effective('tcp-session-without-syn')[0] === 'enable',
      recordsDeniedSessions: object.effective('ses-denied-traffic')[0] === 'enable',
      strictSourceCheck: object.effective('strict-src-check')[0] === 'enable',
      asymmetricRouting: {
        tcp: object.effective('asymroute')[0] === 'enable',
        icmp: object.effective('asymroute-icmp')[0] === 'enable',
      },
      centralNat: object.effective('central-nat')[0] === 'enable',
      opmode: object.effective('opmode')[0] === 'transparent' ? 'transparent' : 'nat',
      manageIP: management[0],
      manageMask: management[1],
      gateway: object.effective('gateway')[0] || undefined,
    });
  },
};

const SYSTEM_INTERFACE_IPV6: FortiTableSpec = {
  path: ['ipv6'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'netgrp',
  renderOrder: 41,
  help: 'IPv6 of interface.',
  attributes: [
    {
      name: 'ip6-address', help: 'Primary IPv6 address prefix of the interface.',
      quoted: false,
      parts: [{
        name: 'prefix', type: 'WORD',
        description: 'IPv6 address and prefix length, <address>/<0-128>.',
      }],
      defaultValue: ['::/0'],
      acceptsValue: (value) => parseIpv6Prefix(value) !== null,
      expectedValue: 'an IPv6 address and prefix length such as `2001:db8::1/64`.',
    },
    {
      name: 'ip6-allowaccess',
      help: 'Allowed management access to the interface over IPv6.',
      quoted: false,
      multiValue: true,
      parts: [{
        name: 'ip6-allowaccess', type: 'ENUM',
        description: 'Permitted types of management access.',
        values: ACCESS_SERVICES,
      }],
      defaultValue: [],
    },
    enable('ip6-send-adv', 'Enable/disable sending router advertisements.'),
    enable('ip6-manage-flag',
      'Enable/disable the managed address configuration flag.'),
    enable('ip6-other-flag', 'Enable/disable the other configuration flag.'),
  ],
  children: [{
    path: ['ip6-prefix-list'],
    kind: 'table',
    keyType: 'name',
    keyRejects: invalidIpv6PrefixKey,
    quotedKey: false,
    ordered: false,
    scope: 'global',
    accessGroup: 'netgrp',
    renderOrder: 41.1,
    help: 'Advertised prefix list.',
    attributes: [
      { ...word('prefix', 'IPv6 prefix.'), readOnly: true },
      enable('autonomous-flag', 'Enable/disable the autonomous flag.', true),
      enable('onlink-flag', 'Enable/disable the onlink flag.', true),
      count('valid-life-time', 'Valid life time (sec).', 0, 4294967295, 2592000),
      count('preferred-life-time', 'Preferred life time (sec).', 0, 4294967295, 604800),
    ],
  }],
};

function invalidIpv6PrefixKey(key: string): FortiRejection | null {
  return parseIpv6Prefix(key) === null ? { lines: [`Invalid IPv6 prefix ${key}`], code: -61 } : null;
}

function advertisedPrefixes(object: FortiObjectView): AdvertisedPrefix[] {
  return (object.childGroup('ipv6')?.childEntries('ip6-prefix-list') ?? []).flatMap(entry => {
    const prefix = parseIpv6Prefix(entry.key);
    return prefix === null ? [] : [{
      address: prefix.address, prefixLength: prefix.prefixLength,
      onLink: entry.effective('onlink-flag')[0] !== 'disable', autonomous: entry.effective('autonomous-flag')[0] !== 'disable',
      validLifetimeSec: Number(entry.effective('valid-life-time')[0]), preferredLifetimeSec: Number(entry.effective('preferred-life-time')[0]),
    }];
  });
}

const VLAN_CREATION_SETTINGS: Readonly<Record<string, readonly string[]>> = { role: ['lan'], 'device-identification': ['enable'] };

export const SYSTEM_INTERFACE: FortiTableSpec = {
  path: ['system', 'interface'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'netgrp',
  renderOrder: 40,
  help: 'Configure interfaces.',
  attributes: [
    { ...word('name', 'Interface name.'), readOnly: true },
    { ...word('vdom', 'Interface is in this virtual domain.'),
      referenceTo: ['vdom'], checkedName: 'vdom' },
    count('vrf', 'Virtual Routing Forwarding ID.', 0, 251, 0),
    choice('mode', 'Addressing mode.', [
      { keyword: 'static', description: 'Static addressing.' },
      { keyword: 'dhcp', description: 'DHCP client addressing.' },
      { keyword: 'pppoe', description: 'PPPoE addressing.' },
    ], 'static'),
    {
      ...word('dhcp-client-identifier', 'DHCP client identifier.'),
      availableWhen: isDhcpClient,
    },
    {
      ...count('dhcp-renew-time', 'DHCP renew time in seconds (300-604800), 0 means use the renew time provided by the server.', 0, 604800, 0),
      acceptsValue: (value: string) => {
        const seconds = Number(value);
        return seconds === 0 || (seconds >= 300 && seconds <= 604800);
      },
      expectedValue: 'an integer in range[300-604800], or 0 to use the renew time provided by the server.',
      availableWhen: isDhcpClient,
    },
    {
      ...count('distance',
        'Distance for routes learned through PPPoE or DHCP, lower distance indicates preferred route.',
        1, 255, 5),
      availableWhen: isDhcpClient,
    },
    {
      ...enable('defaultgw', 'Enable to get the gateway IP from the DHCP or PPPoE server.', true),
      availableWhen: isDhcpClient,
    },
    {
      ...enable('dns-server-override', 'Enable/disable use DNS acquired by DHCP or PPPoE.', true),
      availableWhen: isDhcpClient,
    },
    enable('dhcp-relay-service', 'Enable/disable allowing this interface to act as a DHCP relay.'),
    {
      ...choice('dhcp-relay-type', 'DHCP relay type (regular or IPsec).', [
        { keyword: 'regular', description: 'Regular DHCP relay.' },
        { keyword: 'ipsec', description: 'DHCP relay for IPsec.' },
      ], 'regular'),
      availableWhen: (object) => object.effective('dhcp-relay-service')[0] === 'enable',
    },
    {
      name: 'dhcp-relay-ip',
      help: 'DHCP relay IP address.',
      quoted: true,
      multiValue: true,
      parts: [{ name: 'dhcp-relay-ip', type: 'IP_ADDR', description: 'DHCP relay IP address.' }],
      defaultValue: [],
      availableWhen: (object) => object.effective('dhcp-relay-service')[0] === 'enable',
    },
    {
      ...enable('dhcp-relay-agent-option', 'Enable/disable DHCP relay agent option.', true),
      availableWhen: (object: FortiObjectView) => object.effective('dhcp-relay-service')[0] === 'enable',
    },
    { ...addressMask('ip', 'Interface IPv4 address and subnet mask.',
      ['0.0.0.0', '0.0.0.0']), availableWhen: isStatic },
    { ...addressMask('remote-ip', 'Remote IP address of the tunnel; a host route towards it is installed.',
      ['0.0.0.0', '0.0.0.0']), availableWhen: isStatic },
    {
      name: 'allowaccess',
      help: 'Permitted types of management access to this interface.',
      quoted: false,
      multiValue: true,
      parts: [{
        name: 'allowaccess', type: 'ENUM',
        description: 'Permitted types of management access.',
        values: ACCESS_SERVICES,
      }],
      defaultValue: [],
    },
    choice('status', 'Bring the interface up or shut it down.', [
      { keyword: 'up', description: 'Bring the interface up.' },
      { keyword: 'down', description: 'Shut down the interface.' },
    ], 'up'),
    {
      ...choice('type', 'Interface type.', [
        { keyword: 'physical', description: 'Physical interface.' },
        { keyword: 'vlan', description: 'VLAN sub-interface.' },
        { keyword: 'loopback', description: 'Loopback interface.' },
        { keyword: 'aggregate', description: 'Link aggregate interface.' },
        { keyword: 'redundant', description: 'Redundant interface.' },
        { keyword: 'tunnel', description: 'Tunnel interface.' },
        { keyword: 'vdom-link', description: 'VDOM link interface.' },
        { keyword: 'switch', description: 'Software switch interface.' },
        { keyword: 'vxlan', description: 'VXLAN interface.' },
      ], 'vlan'),
      showDefault: true,
      omittedAt: 'vlan',
      liveValue: (key: string, environment: FortiSchemaEnvironment) => [environment.isPhysicalPort?.(key) === true ? 'physical' : 'vlan'],
      rejects: (value: string, object?: FortiObjectView) => (object?.hasPhysicalKey() === true && value !== 'physical' ? { lines: [`node_check_object fail! for type ${value}`], code: -651 } : null),
    },
    choice('netflow-sampler', 'Enable/disable NetFlow on this interface and set the data that NetFlow collects (rx, tx, or both).', [
      { keyword: 'disable', description: 'Disable NetFlow protocol on this interface.' },
      { keyword: 'tx', description: 'Monitor transmitted traffic on this interface.' },
      { keyword: 'rx', description: 'Monitor received traffic on this interface.' },
      { keyword: 'both', description: 'Monitor transmitted and received traffic on this interface.' },
    ], 'disable'),
    enable('src-check', 'Enable/disable source IP check on this interface.', true),
    enable('drop-fragment', 'Enable/disable dropping fragmented packets.'),
    enable('drop-overlapped-fragment',
      'Enable/disable dropping overlapped fragments.'),
    enable('explicit-web-proxy', 'Enable/disable the explicit web proxy on this interface.'),
    text('description', 'Description.'),
    { ...word('alias', 'Alias will be displayed with the interface name.'), maxLength: 25 },
    choice('security-mode', 'Turn on the captive portal for this interface.', [
      { keyword: 'none', description: 'No captive portal.' },
      { keyword: 'captive-portal', description: 'Capture unauthenticated HTTP.' },
    ], 'none'),
    choice('device-identification', 'Enable/disable passively gathering of device identity information '
      + 'about the devices on the network connected to this interface.', [
      { keyword: 'enable', description: 'Enable passive gathering of identity information about hosts.' },
      { keyword: 'disable', description: 'Disable passive gathering of identity information about hosts.' },
    ], 'disable'),
    choice('lldp-reception', 'Enable/disable Link Layer Discovery Protocol (LLDP) reception.', [
      { keyword: 'enable', description: 'Receive LLDP on this interface.' },
      { keyword: 'disable', description: 'Do not receive LLDP on this interface.' },
      { keyword: 'vdom', description: 'Use the VDOM LLDP reception setting.' },
    ], 'vdom'),
    choice('lldp-transmission', 'Enable/disable Link Layer Discovery Protocol (LLDP) transmission.', [
      { keyword: 'enable', description: 'Transmit LLDP on this interface.' },
      { keyword: 'disable', description: 'Do not transmit LLDP on this interface.' },
      { keyword: 'vdom', description: 'Use the VDOM LLDP transmission setting.' },
    ], 'vdom'),
    choice('role', 'Interface role.', [
      { keyword: 'lan', description: 'Connected to a local network of endpoints.' },
      { keyword: 'wan', description: 'Connected to the Internet.' },
      { keyword: 'dmz', description: 'Connected to a server network.' },
      { keyword: 'undefined', description: 'No specific role.' },
    ], 'undefined'),
    { ...count('snmp-index', 'Permanent SNMP Index of the interface.', 0, 2147483647, 0), showDefault: true, liveValue: (key: string, environment: FortiSchemaEnvironment) => [String(environment.interfaceIndex?.(key) ?? 0)] },
    { ...reference('interface', 'Parent interface name.', ['system interface']),
      impliesOnSet: (_values, object) => (isVlan(object) ? VLAN_CREATION_SETTINGS : {}),
      availableWhen: restsOnAnInterface },
    {
      name: 'member',
      help: 'Physical interfaces that belong to the aggregate or redundant interface.',
      quoted: true,
      multiValue: true,
      referenceTo: ['system interface'],
      rejects: rejections.addressedAggregateMember,
      checkedName: 'interface-name',
      parts: [{
        name: 'member', type: 'WORD',
        description: 'Physical interface name.',
      }],
      availableWhen: object => isAggregate(object) || interfaceType(object) === 'redundant',
    },
    {
      ...choice('lacp-mode', 'LACP mode.', [
        { keyword: 'static', description: 'Static aggregation, no LACP.' },
        { keyword: 'passive', description: 'Passive LACP: answer, never initiate.' },
        { keyword: 'active', description: 'Active LACP: initiate the negotiation.' },
      ], 'active'),
      availableWhen: isAggregate,
    },
    {
      ...choice('lacp-speed', 'How often the interface sends LACP messages.', [
        { keyword: 'slow', description: 'Send LACP message every 30 seconds.' },
        { keyword: 'fast', description: 'Send LACP message every second.' },
      ], 'slow'),
      availableWhen: isAggregate,
    },
    {
      ...count('min-links', 'Minimum number of aggregated ports that must be up.', 1, 32, 1),
      availableWhen: isAggregate,
    },
    {
      ...choice('min-links-down',
        'Action to take when less than the configured minimum number of links are active.', [
          { keyword: 'operational', description: 'Take the interface down operationally.' },
          { keyword: 'administrative', description: 'Take the interface down administratively.' },
        ], 'operational'),
      availableWhen: isAggregate,
    },
    {
      ...enable('lacp-ha-secondary',
        'Let the HA secondary take part in the LACP negotiation.', true),
      availableWhen: isAggregate,
    },
    {
      ...choice('algorithm', 'Frame distribution algorithm.', [
        { keyword: 'L2', description: 'Distribute by source and destination MAC.' },
        { keyword: 'L3', description: 'Distribute by source and destination IP.' },
        { keyword: 'L4', description: 'Distribute by source and destination IP and port.' },
      ], 'L4'),
      availableWhen: isAggregate,
    },
    enable('mtu-override', 'Enable to set a custom MTU for this interface.'),
    {
      ...count('mtu', 'MTU value for this interface.', 68, 65535, 1500),
      availableWhen: (object) => object.effective('mtu-override')[0] === 'enable',
      hiddenErrorAt: 'value',
      rejects: rejections.invalidMtu,
    },
    {
      name: 'macaddr', help: 'Change the interface\'s MAC address.', quoted: false,
      parts: [{ name: 'macaddr', type: 'MAC_ADDR', description: 'MAC address.' }],
      defaultValue: ['00:00:00:00:00:00'],
    },
    { ...count('vlanid', 'VLAN ID.', 0, 4294967295, 0), availableWhen: isVlan, rejects: rejections.outsideVlanRange },
  ],
  children: [SYSTEM_INTERFACE_IPV6],
  commitDefaultsFrom: object => (object.effective('type')[0] === 'vlan' ? VLAN_CREATION_SETTINGS : {}),
  derivedEntries: object => {
    const role = object.effective('role')[0];
    if (role !== 'lan' && role !== 'dmz') return [];
    const [ip, mask] = object.effective('ip');
    const values: Record<string, readonly string[]> = { type: ['interface-subnet'], interface: [object.key] };
    if (ip !== undefined && mask !== undefined && ip !== '0.0.0.0') {
      const network = new IPAddress(ip).toUint32() & new IPAddress(mask).toUint32();
      values.subnet = [IPAddress.fromUint32(network >>> 0).toString(), mask];
    }
    return [{ path: ['firewall', 'address'], key: `${object.key} address`, values }];
  },
  onCommit(object, context) {
    if ((object.effective('vdom')[0] ?? '') === '') return "Attribute 'vdom' MUST be set.";
    if (!context.restoring && object.effective('type')[0] === 'vlan' && (object.effective('interface')[0] ?? '') === '') return "Attribute 'interface' MUST be set.";
    const mode = object.effective('mode')[0];
    const ip = mode === 'static' && isRouted(object) ? object.effective('ip') : [];
    context.device.applyInterface(object.key, {
      vdom: object.effective('vdom')[0],
      addressingMode: (mode ?? 'static') as 'static' | 'dhcp' | 'pppoe',
      leasePolicy: mode === 'dhcp' ? {
        gateway: object.effective('defaultgw')[0] !== 'disable',
        distance: Number.parseInt(object.effective('distance')[0] ?? '', 10) || 5,
        dnsServerOverride: object.effective('dns-server-override')[0] !== 'disable',
      } : undefined,
      dhcpClient: mode === 'dhcp' ? {
        identifier: object.effective('dhcp-client-identifier')[0] ?? '',
        renewTimeSec: Number.parseInt(object.effective('dhcp-renew-time')[0] ?? '0', 10) || 0,
      } : undefined,
      ip: ip[0],
      mask: ip[1],
      remoteIp: object.effective('remote-ip')[0] ?? '',
      loopback: interfaceType(object) === 'loopback',
      netflowSampler: (object.effective('netflow-sampler')[0] ?? 'disable') as 'disable' | 'tx' | 'rx' | 'both',
      up: object.effective('status')[0] !== 'down',
      allowAccess: object.effective('allowaccess'),
      type: interfaceType(object),
      parent: object.effective('interface')[0],
      vlanId: Number.parseInt(object.effective('vlanid')[0] ?? '', 10) || undefined,
      mtu: object.effective('mtu-override')[0] === 'enable'
        ? Number.parseInt(object.effective('mtu')[0] ?? '', 10) || undefined
        : undefined,
      vrf: Number.parseInt(object.effective('vrf')[0] ?? '0', 10),
      explicitWebProxy: object.effective('explicit-web-proxy')[0] === 'enable',
      deviceIdentification: object.effective('device-identification')[0] === 'enable',
      macOverride: object.effective('macaddr')[0],
      lldp: {
        transmission: (object.effective('lldp-transmission')[0] ?? 'vdom') as LldpSetting,
        reception: (object.effective('lldp-reception')[0] ?? 'vdom') as LldpSetting,
      },
      aggregate: interfaceType(object) === 'aggregate' ? {
        members: object.effective('member'),
        lacpMode: (object.effective('lacp-mode')[0] ?? 'active') as 'active',
        lacpSpeed: (object.effective('lacp-speed')[0] ?? 'slow') as 'slow',
        algorithm: (object.effective('algorithm')[0] ?? 'L4') as 'L4',
        minLinks: Number.parseInt(object.effective('min-links')[0] ?? '1', 10) || 1,
        minLinksDown: (object.effective('min-links-down')[0] ?? 'operational') as 'operational',
        lacpHaSecondary: object.effective('lacp-ha-secondary')[0] !== 'disable',
      } : undefined,
    });
    if (mode === 'dhcp') context.device.acquireDhcpLease(object.key);
    context.device.setCaptivePortalInterface(object.key,
      object.effective('security-mode')[0] === 'captive-portal');
    const regularRelay = object.effective('dhcp-relay-service')[0] === 'enable'
      && object.effective('dhcp-relay-type')[0] !== 'ipsec';
    context.device.setDhcpRelay(object.key, regularRelay ? object.effective('dhcp-relay-ip') : null);
    context.device.setDhcpRelayOption(object.key, regularRelay && object.effective('dhcp-relay-agent-option')[0] !== 'disable');

    const prefix = parseIpv6Prefix(object.childSetting('ipv6', 'ip6-address')[0] ?? '');
    if (prefix) {
      context.device.applyIpv6Address(object.key, prefix.address, prefix.prefixLength);
    }
    context.device.applyIpv6AllowAccess(
      object.key, object.childSetting('ipv6', 'ip6-allowaccess'));
    context.device.applyIpv6RouterAdvertisement(object.key, {
      send: object.childSetting('ipv6', 'ip6-send-adv')[0] === 'enable',
      managed: object.childSetting('ipv6', 'ip6-manage-flag')[0] === 'enable',
      other: object.childSetting('ipv6', 'ip6-other-flag')[0] === 'enable',
      prefixes: advertisedPrefixes(object),
    });
  },
  onDelete(key, context) {
    context.device.removeInterface(key);
  },
};

export const SYSTEM_ZONE: FortiTableSpec = {
  path: ['system', 'zone'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 50,
  help: 'Configure zones to group two or more interfaces.',
  attributes: [
    { ...word('name', 'Zone name.'), readOnly: true },
    text('description', 'Description.'),
    choice('intrazone', 'Allow or deny traffic routing between interfaces of this zone.', [
      { keyword: 'allow', description: 'Allow intra-zone traffic.' },
      { keyword: 'deny', description: 'Deny intra-zone traffic.' },
    ], 'deny'),
    { ...refList('interface', 'Add interfaces to this zone.', ['system interface']), datasourceReference: true, rejects: rejections.interfaceNotAddressedByProtocol },
  ],
  onCommit(object, context) {
    for (const iface of object.effective('interface')) {
      const refusal = context.device.refuseBoundInterface(iface, ['system.zone', 'system.link-monitor']);
      if (refusal) return refusal;
    }
    context.device.applyZone(object.key, object.effective('interface'),
      object.effective('intrazone')[0]);
  },
  onDelete(key, context) {
    context.device.removeZone(key);
  },
};

export const SYSTEM_DNS: FortiTableSpec = {
  path: ['system', 'dns'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 60,
  help: 'Configure DNS.',
  attributes: [
    address('primary', 'Primary DNS server IP address.', '96.45.45.45'),
    address('secondary', 'Secondary DNS server IP address.', '96.45.46.46'),
    choice('protocol', 'DNS transport protocols.', [{ keyword: 'cleartext', description: 'DNS over UDP/53, DNS over TCP/53.' }], 'cleartext'),
    { ...word('ssl-certificate', 'Name of local certificate for SSL connections.'), defaultValue: ['Fortinet_Factory'] },
    { ...word('domain', 'Search suffix list for hostname lookup.'), rejects: rejections.invalidDnsDomain },
    { ...text('ip6-primary', 'Primary DNS server IPv6 address.', '::'), quoted: false },
    { ...text('ip6-secondary', 'Secondary DNS server IPv6 address.', '::'), quoted: false },
    count('timeout', 'DNS query timeout interval in seconds (1 - 10).', 1, 10, 5),
    count('retry', 'Number of times to retry (0 - 5).', 0, 5, 2),
    count('dns-cache-limit', 'Maximum number of records in the DNS cache.', 0, 4294967295, 5000),
    count('dns-cache-ttl', 'Duration in seconds that the DNS cache retains information.', 60, 86400, 1800),
    enable('cache-notfound-responses', 'Enable/disable response from the DNS server when a record is not in cache.'),
    address('source-ip', 'IP address used by the DNS server as its source IP.', '0.0.0.0'),
    { ...word('source-ip-interface', 'IP address of the specified interface as the source IP address.'), defaultValue: [] },
    { ...text('root-servers', 'DNS root server IP addresses.'), quoted: false, multiValue: true, defaultValue: [] },
    choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', [{ keyword: 'auto', description: 'Set outgoing interface automatically.' }, { keyword: 'sdwan', description: 'Set outgoing interface by SD-WAN or policy routing rules.' }, { keyword: 'specify', description: 'Set outgoing interface manually.' }], 'auto'),
    count('vrf-select', 'VRF ID used for connection to server (0 - 511).', 0, 511, 0),
    choice('server-select-method', 'Specify how configured servers are prioritized.', [{ keyword: 'least-rtt', description: 'Select servers based on least round trip time.' }, { keyword: 'failover', description: 'Select servers based on the order they are configured.' }], 'least-rtt'),
    address('alt-primary', 'Alternate primary DNS server.', '0.0.0.0'),
    address('alt-secondary', 'Alternate secondary DNS server.', '0.0.0.0'),
    choice('log', 'Local DNS log setting.', [{ keyword: 'disable', description: 'Disable.' }, { keyword: 'error', description: 'Enable local DNS error log.' }, { keyword: 'all', description: 'Enable local DNS log.' }], 'disable'),
    count('fqdn-cache-ttl', 'FQDN cache time to live in seconds (0 - 86400, default = 0).', 0, 86400, 0),
    count('fqdn-max-refresh', 'FQDN cache maximum refresh time in seconds (3600 - 86400, default = 3600).', 3600, 86400, 3600),
    count('fqdn-min-refresh', 'FQDN cache minimum refresh time in seconds (10 - 3600, default = 60).', 10, 3600, 60),
    count('hostname-ttl', 'TTL of hostname table entries (60 - 86400).', 60, 86400, 86400),
    count('hostname-limit', 'Limit of the number of hostname table entries (0 - 50000).', 0, 50000, 5000),
  ],
  onCommit(object, context) {
    context.device.applyDnsSettings({
      primary: object.effective('primary')[0] ?? '',
      secondary: object.effective('secondary')[0] ?? '',
      domain: object.effective('domain')[0] ?? '',
      cacheNotFound: object.effective('cache-notfound-responses')[0] === 'enable',
      cacheTtlSeconds: Number.parseInt(object.effective('dns-cache-ttl')[0] ?? '1800', 10),
    });
  },
};

const dohSharesAdminPort = (values: readonly string[], object: FortiObjectView): string | null => (values[0] === 'enable'
  && (object.setting('system global', 'admin-sport')[0] ?? '443') === '443'
  ? `Warning: other local in traffic on TCP port 443 (e.g., GUI management) won't work on '${object.key}'.` : null);

export const SYSTEM_DNS_SERVER: FortiTableSpec = {
  path: ['system', 'dns-server'],
  fullShowsEmpty: true,
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 61,
  help: 'Configure DNS servers.',
  attributes: [
    {
      ...reference('name', 'DNS server name.', ['system interface']),
      datasourceReference: true,
      readOnly: true,
    },
    choice('mode', 'DNS server mode.', [
      { keyword: 'recursive', description: 'Shadow DNS database and forward.' },
      { keyword: 'non-recursive', description: 'Public DNS database only.' },
      { keyword: 'forward-only', description: 'Forward only.' },
    ], 'recursive'),
    { ...reference('dnsfilter-profile', 'DNS filter profile.', ['dnsfilter profile']), datasourceReference: true },
    { ...enable('doh', 'Enable/disable DNS over HTTPS/443 (default = disable).'), noticeOnSet: dohSharesAdminPort },
    enable('doh3', 'Enable/disable DNS over HTTP3/QUIC (default = disable).'),
    enable('doq', 'Enable/disable DNS over QUIC/853 (default = disable).'),
  ],
  onCommit(object, context) {
    context.device.applyDnsServerInterface({
      iface: object.key,
      mode: object.effective('mode')[0] ?? 'recursive',
    });
  },
  onDelete(key, context) {
    context.device.removeDnsServerInterface(key);
  },
};

const SERVED_DNS_ENTRY_TYPES: readonly { readonly type: DnsZoneEntryType; readonly attribute: string }[] = [
  { type: 'A', attribute: 'ip' }, { type: 'AAAA', attribute: 'ipv6' }, { type: 'CNAME', attribute: 'canonical-name' },
];

export const SYSTEM_DNS_DATABASE: FortiTableSpec = {
  path: ['system', 'dns-database'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 62,
  help: 'Configure DNS databases.',
  attributes: [
    { ...word('name', 'Zone name.'), readOnly: true },
    enable('status', 'Enable/disable this DNS zone.', true),
    word('domain', 'Domain name.'),
    choice('type', 'Zone type.', [
      { keyword: 'primary', description: 'Primary zone.' },
      { keyword: 'secondary', description: 'Secondary zone.' },
    ], 'primary'),
    choice('view', 'Zone view.', [
      { keyword: 'shadow', description: 'Shadow DNS zone to serve internal clients.' },
      { keyword: 'public', description: 'Public DNS zone to serve public clients.' },
    ], 'shadow'),
    count('ttl', 'Default time-to-live value for the entries of this DNS zone (0 - 2147483647 sec, default = 86400).', 0, 2147483647, 86400),
    enable('authoritative', 'Enable/disable authoritative answers.', true),
    { ...address('ip-primary', 'IP address of the primary DNS server.'), availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'secondary' },
    { name: 'forwarder', help: 'DNS zone forwarder IP address list.', quoted: false, multiValue: true, defaultValue: [''], unsetWhenEmpty: true, parts: [{ name: 'forwarder', type: 'IP_ADDR', description: 'IPv4 address.' }], rejects: rejections.unassignableAddress('forwarder') },
    { name: 'forwarder6', help: 'Forwarder IPv6 address.', quoted: false, parts: [{ name: 'forwarder6', type: 'WORD', description: 'IPv6 address.' }], defaultValue: ['::'] },
    { ...address('source-ip', 'Source IP for forwarding to DNS server.', '0.0.0.0'), rejects: rejections.sourceAddressOnInterface() },
    { name: 'source-ip6', help: 'IPv6 source IP address for forwarding to DNS server.', quoted: false, parts: [{ name: 'source-ip6', type: 'WORD', description: 'IPv6 address.' }], defaultValue: ['::'] },
    { ...reference('source-ip-interface', 'IP address of the specified interface as the source IP address.', ['system interface'], ''), quoted: true },
    choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', [
      { keyword: 'auto', description: 'Set outgoing interface automatically.' },
      { keyword: 'sdwan', description: 'Set outgoing interface by SD-WAN or policy routing rules.' },
      { keyword: 'specify', description: 'Set outgoing interface manually.' },
    ], 'auto'),
    count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
    { name: 'allow-transfer', help: 'DNS zone transfer IP address list.', quoted: false, multiValue: true, defaultValue: [''], unsetWhenEmpty: true, parts: [{ name: 'allow-transfer', type: 'IP_ADDR', description: 'IPv4 address.' }] },
    word('primary-name', 'Domain name of the default DNS server for this zone.', 'dns'),
    word('contact', 'Email address of the administrator for this zone.', 'host'),
  ],
  children: [
    {
      path: ['dns-entry'],
      getAfter: 'source-ip-interface',
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'vdom',
      accessGroup: 'sysgrp',
      renderOrder: 63,
      help: 'DNS entry.',
      attributes: [
        { ...word('id', 'Entry identifier.'), readOnly: true },
        enable('status', 'Enable/disable this entry.', true),
        choice('type', 'Resource record type.', [
          { keyword: 'A', description: 'IPv4 address record.' },
          { keyword: 'AAAA', description: 'IPv6 address record.' },
          { keyword: 'CNAME', description: 'Canonical name record.' },
          { keyword: 'MX', description: 'Mail exchange record.' },
          { keyword: 'NS', description: 'Name server record.' },
        ], 'A'),
        count('ttl', 'Time-to-live in seconds.', 0, 2147483647, 0),
        word('hostname', 'Name of the host.'),
        address('ip', 'IPv4 address of the host.', '0.0.0.0'),
        { name: 'ipv6', help: 'IPv6 address of the host.', quoted: false, parts: [{ name: 'ipv6', type: 'WORD', description: 'IPv6 address.' }], defaultValue: ['::'], availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'AAAA' },
        { ...word('canonical-name', 'Canonical name of the host.'), availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'CNAME' },
      ],
      onCommit(entry) {
        if ((entry.effective('hostname')[0] ?? '') === '') return "node_check_object fail! for hostname is empty.\nAttribute 'hostname' MUST be set.";
        return undefined;
      },
    },
  ],
  onCommit(object, context) {
    if ((object.effective('domain')[0] ?? '') === '') return "node_check_object fail! for domain is empty.\nAttribute 'domain' MUST be set.";
    if (object.effective('status')[0] === 'disable') { context.device.removeDnsZone(object.key); return undefined; }
    context.device.applyDnsZone({
      name: object.key,
      domain: object.effective('domain')[0] ?? '',
      type: object.effective('type')[0] ?? 'primary',
      authoritative: object.effective('authoritative')[0] !== 'disable',
      view: object.effective('view')[0] === 'public' ? 'public' : 'shadow',
      ttl: Number(object.effective('ttl')[0] ?? '86400'),
      primaryName: object.effective('primary-name')[0] ?? '',
      contact: object.effective('contact')[0] ?? '',
      ipPrimary: object.effective('ip-primary')[0] ?? '',
      entries: object.childEntries('dns-entry')
        .filter(entry => entry.effective('status')[0] !== 'disable')
        .flatMap(entry => {
          const type = SERVED_DNS_ENTRY_TYPES.find(served => served.type === (entry.effective('type')[0] ?? 'A'));
          return type === undefined ? [] : [{ entry, ...type }];
        })
        .map(({ entry, type, attribute }) => ({
          hostname: entry.effective('hostname')[0] ?? '',
          type,
          ip: entry.effective(attribute)[0] ?? '',
          ttl: Number(entry.effective('ttl')[0] ?? '0'),
        })),
    });
  },
  onDelete(key, context) {
    context.device.removeDnsZone(key);
  },
};

const SYSTEM_DHCP_SERVER_UNORDERED: FortiTableSpec = {
  path: ['system', 'dhcp', 'server'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 70,
  help: 'Configure DHCP servers.',
  attributes: [
    {
      name: 'id', help: 'ID.', quoted: false, readOnly: true,
      parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 65535] }],
    },
    enable('status', 'Enable/disable this DHCP configuration.', true),
    reference('interface', 'DHCP server can assign IP configurations to clients '
      + 'connected to this interface.', ['system interface']),
    address('default-gateway', 'Default gateway IP address assigned by the DHCP server.'),
    {
      name: 'netmask', help: 'Netmask assigned by the DHCP server.', quoted: false,
      parts: [{ name: 'netmask', type: 'SUBNET_MASK', description: 'Netmask assigned by the DHCP server.' }],
    },
    {
      ...count('lease-time', 'Lease time in seconds, 0 means unlimited.', 0, 8640000, 604800),
      rejects: (value: string) => rejections.invalidUnsignedInteger(value) ?? rejections.invalidLeaseTime(value),
      acceptsValue: (value: string) => {
        const seconds = Number(value);
        return seconds === 0 || (seconds >= 300 && seconds <= 8640000);
      },
      expectedValue: 'an integer in range[300-8640000], or 0 for an unlimited lease.',
    },
    choice('timezone-option', 'Options for the DHCP server to set the time zone of clients.', [
      { keyword: 'disable', description: 'Do not set the time zone.' },
      { keyword: 'default', description: 'Clients are assigned the configured time zone of the FortiGate.' },
      { keyword: 'specify', description: 'Specify the time zone to be assigned to DHCP clients.' },
    ], 'disable'),
    enable('auto-configuration', 'Enable/disable auto configuration.', true),
    count('conflicted-ip-timeout', 'Time in seconds to wait after a conflicted IP address is removed '
      + 'from the DHCP range before it can be reused.', 60, 8640000, 1800),
    choice('dns-service', 'Options for assigning DNS servers to DHCP clients.', [
      { keyword: 'local', description: 'Use the FortiGate as the DNS server.' },
      { keyword: 'default', description: 'Use the system DNS servers.' },
      { keyword: 'specify', description: 'Use the servers named below.' },
    ], 'specify'),
    { ...address('dns-server1', 'DNS server 1.'), availableWhen: (object: FortiObjectView) => object.effective('dns-service')[0] === 'specify' },
    { ...address('dns-server2', 'DNS server 2.'), availableWhen: (object: FortiObjectView) => object.effective('dns-service')[0] === 'specify' },
    { ...address('dns-server3', 'DNS server 3.'), availableWhen: (object: FortiObjectView) => object.effective('dns-service')[0] === 'specify' },
    { ...address('dns-server4', 'DNS server 4.'), availableWhen: (object: FortiObjectView) => object.effective('dns-service')[0] === 'specify' },
    { ...word('domain', 'Domain name suffix for the IP addresses that the DHCP server assigns.'), rejects: rejections.invalidDomainSuffix },
    choice('ntp-service', 'Options for assigning Network Time Protocol (NTP) servers to DHCP clients.', [
      { keyword: 'local', description: 'Use the FortiGate as the NTP server.' },
      { keyword: 'default', description: 'Use the system NTP servers.' },
      { keyword: 'specify', description: 'Use the servers named below.' },
    ], 'specify'),
    ...['ntp-server1', 'ntp-server2', 'ntp-server3'].map((name, index) => ({
      ...address(name, `NTP server ${index + 1}.`),
      availableWhen: (object: FortiObjectView) => object.effective('ntp-service')[0] === 'specify',
    })),
    ...['wifi-ac1', 'wifi-ac2', 'wifi-ac3'].map((name, index) =>
      address(name, `WiFi Access Controller ${index + 1} IP address (DHCP option 138, RFC 5417).`)),
    enable('vci-match', 'Enable/disable vendor class identifier (VCI) matching. When enabled only DHCP requests with a matching VCI are served.'),
    enable('ddns-update', 'Enable/disable DDNS update for DHCP.'),
    {
      ...enable('ddns-update-override', 'Enable/disable DDNS update override for DHCP.'),
      availableWhen: (object: FortiObjectView) => object.effective('ddns-update')[0] === 'enable',
    },
    {
      ...address('ddns-server-ip', 'DDNS server IP.'),
      availableWhen: (object: FortiObjectView) => object.effective('ddns-update')[0] === 'enable',
    },
    {
      ...word('ddns-zone', 'Zone of your domain name (ex. DDNS.com).'),
      availableWhen: (object: FortiObjectView) => object.effective('ddns-update')[0] === 'enable',
    },
    {
      ...choice('ddns-auth', 'DDNS authentication mode.', [
        { keyword: 'disable', description: 'Disable DDNS authentication.' },
        { keyword: 'tsig', description: 'TSIG based on RFC2845.' },
      ], 'disable'),
      availableWhen: (object: FortiObjectView) => object.effective('ddns-update')[0] === 'enable',
    },
    {
      ...word('ddns-keyname', 'DDNS update key name.'),
      availableWhen: (object: FortiObjectView) => object.effective('ddns-auth')[0] === 'tsig',
    },
    {
      ...word('ddns-key', 'DDNS update key (base 64 encoding).'),
      availableWhen: (object: FortiObjectView) => object.effective('ddns-auth')[0] === 'tsig',
    },
    {
      ...count('ddns-ttl', 'TTL.', 60, 86400, 300),
      availableWhen: (object: FortiObjectView) => object.effective('ddns-update')[0] === 'enable',
    },
    address('wins-server1', 'WINS server 1.'),
    address('wins-server2', 'WINS server 2.'),
    address('next-server', 'IP address of a server, such as a TFTP server, from which DHCP clients can download a boot file.'),
    word('filename', 'Name of the boot file on the TFTP server.'),
    choice('mac-acl-default-action', 'MAC access control default action (allow or block assigning IP settings).', [
      { keyword: 'assign', description: 'Allow assigning IP settings.' },
      { keyword: 'block', description: 'Block assigning IP settings.' },
    ], 'assign'),
  ],
  children: [
    {
      path: ['vci-string'],
      kind: 'table',
      keyType: 'name',
      ordered: false,
      scope: 'vdom',
      accessGroup: 'sysgrp',
      renderOrder: 74,
      help: 'One or more VCI strings in quotes separated by spaces.',
      attributes: [
        { ...word('vci-string', 'VCI strings.'), readOnly: true },
      ],
    },
    {
      path: ['exclude-range'],
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'vdom',
      accessGroup: 'sysgrp',
      renderOrder: 73,
      help: 'Exclude one or more ranges of IP addresses from being assigned to clients.',
      attributes: [
        { ...word('id', 'ID.'), readOnly: true },
        address('start-ip', 'Start of IP range.'),
        address('end-ip', 'End of IP range.'),
      ],
    },
    {
      path: ['options'],
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'vdom',
      accessGroup: 'sysgrp',
      renderOrder: 74,
      help: 'DHCP options.',
      attributes: [
        { ...word('id', 'ID.'), readOnly: true },
        count('code', 'DHCP option code.', 0, 255, 0),
        choice('type', 'DHCP option type.', [
          { keyword: 'hex', description: 'DHCP option in hex.' },
          { keyword: 'string', description: 'DHCP option in string.' },
          { keyword: 'ip', description: 'DHCP option in IP.' },
          { keyword: 'fqdn', description: 'DHCP option in domain search option format.' },
        ], 'hex'),
        {
          ...word('value', 'DHCP option value.'),
          availableWhen: (object: FortiObjectView) => object.effective('type')[0] !== 'ip',
        },
        {
          name: 'ip', help: 'DHCP option IPs.', quoted: true, multiValue: true,
          parts: [{ name: 'ip', type: 'IP_ADDR', description: 'DHCP option IP.' }],
          defaultValue: [],
          availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'ip',
        },
      ],
      onCommit(object) {
        const isIp = object.effective('type')[0] === 'ip';
        const present = isIp ? object.effective('ip').length > 0 : (object.effective('value')[0] ?? '') !== '';
        return present ? undefined : 'value must be set!\nobject check operator error, -651, discard the setting';
      },
    },
    {
      path: ['reserved-address'],
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'vdom',
      accessGroup: 'sysgrp',
      renderOrder: 72,
      help: 'Options for the DHCP server to assign IP settings to specific MAC addresses.',
      attributes: [
        { ...word('id', 'Reservation identifier.'), readOnly: true },
        choice('action', 'Options for the DHCP server to configure the client with the reserved MAC address.', [
          { keyword: 'assign', description: 'Configure the client with this MAC address like any other client.' },
          { keyword: 'block', description: 'Block the DHCP request of the client with this MAC address.' },
          { keyword: 'reserved', description: 'Assign the reserved IP address to the client with this MAC address.' },
        ], 'reserved'),
        choice('type', 'DHCP reserved-address type.', [
          { keyword: 'mac', description: 'Match with MAC address.' },
          { keyword: 'option82', description: 'Match with DHCP option 82.' },
        ], 'mac'),
        address('ip', 'IP address to be reserved for the MAC address.'),
        {
          name: 'mac', help: 'MAC address of the client that will get the reserved IP.',
          quoted: false,
          parts: [{
            name: 'mac', type: 'MAC_ADDR',
            description: 'MAC address of the client.',
          }],
          rejects: rejections.invalidMacAddress,
          availableWhen: (object: FortiObjectView) => object.effective('type')[0] !== 'option82',
        },
        {
          ...word('circuit-id', 'Option 82 circuit-ID of the client that will get the reserved IP address.'),
          availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'option82',
        },
        {
          ...choice('circuit-id-type', 'DHCP option type.', [
            { keyword: 'hex', description: 'DHCP option in hex.' },
            { keyword: 'string', description: 'DHCP option in string.' },
          ], 'string'),
          availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'option82',
        },
        {
          ...word('remote-id', 'Option 82 remote-ID of the client that will get the reserved IP address.'),
          availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'option82',
        },
        {
          ...choice('remote-id-type', 'DHCP option type.', [
            { keyword: 'hex', description: 'DHCP option in hex.' },
            { keyword: 'string', description: 'DHCP option in string.' },
          ], 'string'),
          availableWhen: (object: FortiObjectView) => object.effective('type')[0] === 'option82',
        },
        text('description', 'Description.'),
      ],
    },
    {
      path: ['ip-range'],
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'vdom',
      accessGroup: 'sysgrp',
      renderOrder: 71,
      help: 'DHCP IP range configuration.',
      attributes: [
        { ...word('id', 'Range identifier.'), readOnly: true },
        address('start-ip', 'Start of IP range.'),
        address('end-ip', 'End of IP range.'),
        {
          ...count('lease-time', 'Lease time in seconds, 0 means default lease time.', 0, 8640000, 0),
          acceptsValue: (value: string) => {
            const seconds = Number(value);
            return seconds === 0 || (seconds >= 300 && seconds <= 8640000);
          },
          expectedValue: 'an integer in range[300-8640000], or 0 for the default lease time.',
        },
      ],
      onCommit(object) {
        const start = object.effective('start-ip')[0] ?? '0.0.0.0';
        const end = object.effective('end-ip')[0] ?? '0.0.0.0';
        if (new IPAddress(start).toUint32() <= new IPAddress(end).toUint32()) return undefined;
        return `Start-ip: ${start} is greater than end-ip: ${end}.\nobject check operator error, -40, discard the setting\n@end -40`;
      },
    },
  ],
  onCommit(object, context) {
    if ((object.effective('interface')[0] ?? '') === '') return "Attribute 'interface' MUST be set.";
    if ((object.effective('netmask')[0] ?? '0.0.0.0') === '0.0.0.0') return 'Netmask cannot be 0.0.0.0.\nobject check operator error, -56, discard the setting';
    if (context.device.interfaceIsDhcpClient(object.effective('interface')[0] ?? '')) return 'Regular(Ethernet) DHCP servers cannot be created on interfaces that do not have a static IP address.\nobject set operator error, -236 discard the setting';
    return context.device.applyDhcpScope({
      id: object.key,
      enabled: object.effective('status')[0] !== 'disable',
      iface: object.effective('interface')[0] ?? '',
      defaultGateway: object.effective('default-gateway')[0] ?? '0.0.0.0',
      netmask: object.effective('netmask')[0] ?? '0.0.0.0',
      dnsService: object.effective('dns-service')[0] ?? 'specify',
      dnsServers: [
        object.effective('dns-server1')[0] ?? '',
        object.effective('dns-server2')[0] ?? '',
        object.effective('dns-server3')[0] ?? '',
        object.effective('dns-server4')[0] ?? '',
      ].filter(server => server.length > 0 && server !== '0.0.0.0'),
      wifiControllers: ['wifi-ac1', 'wifi-ac2', 'wifi-ac3']
        .map(name => object.effective(name)[0] ?? '')
        .filter(server => server.length > 0 && server !== '0.0.0.0'),
      ddns: {
        enabled: object.effective('ddns-update')[0] === 'enable',
        override: object.effective('ddns-update-override')[0] === 'enable',
        serverIp: object.effective('ddns-server-ip')[0] ?? '0.0.0.0',
        zone: object.effective('ddns-zone')[0] ?? '',
        auth: object.effective('ddns-auth')[0] === 'tsig' ? 'tsig' : 'disable',
        keyName: object.effective('ddns-keyname')[0] ?? '',
        key: object.effective('ddns-key')[0] ?? '',
        ttl: Number.parseInt(object.effective('ddns-ttl')[0] ?? '300', 10),
      },
      vciMatch: object.effective('vci-match')[0] === 'enable',
      vciStrings: object.childEntries('vci-string').map(entry => entry.key),
      ntpService: object.effective('ntp-service')[0] ?? 'specify',
      ntpServers: ['ntp-server1', 'ntp-server2', 'ntp-server3']
        .map(name => object.effective(name)[0] ?? '')
        .filter(server => server.length > 0 && server !== '0.0.0.0'),
      winsServers: ['wins-server1', 'wins-server2']
        .map(name => object.effective(name)[0] ?? '')
        .filter(server => server.length > 0 && server !== '0.0.0.0'),
      nextServer: object.effective('next-server')[0] ?? '0.0.0.0',
      bootFile: object.effective('filename')[0] ?? '',
      macAclDefaultAction: object.effective('mac-acl-default-action')[0] === 'block' ? 'block' : 'assign',
      excludeRanges: object.childEntries('exclude-range').map(range => ({
        startIp: range.effective('start-ip')[0] ?? '0.0.0.0',
        endIp: range.effective('end-ip')[0] ?? '0.0.0.0',
      })),
      options: object.childEntries('options').map(option => ({
        id: option.key,
        code: Number.parseInt(option.effective('code')[0] ?? '0', 10),
        type: option.effective('type')[0] ?? 'hex',
        value: option.effective('value')[0] ?? '',
        ips: option.effective('ip'),
      })),
      reservations: object.childEntries('reserved-address').map(entry => ({
        id: entry.key,
        ip: entry.effective('ip')[0] ?? '0.0.0.0',
        mac: entry.effective('mac')[0] ?? '',
        description: entry.effective('description')[0] ?? '',
        action: entry.effective('action')[0] ?? 'reserved',
        type: entry.effective('type')[0] === 'option82' ? 'option82' as const : 'mac' as const,
        circuitId: entry.effective('circuit-id')[0] ?? '',
        circuitIdType: entry.effective('circuit-id-type')[0] ?? 'string',
        remoteId: entry.effective('remote-id')[0] ?? '',
        remoteIdType: entry.effective('remote-id-type')[0] ?? 'string',
      })),
      domain: object.effective('domain')[0] ?? '',
      leaseTimeSec: Number.parseInt(object.effective('lease-time')[0] ?? '604800', 10),
      conflictedIpTimeoutSec: Number.parseInt(object.effective('conflicted-ip-timeout')[0] ?? '1800', 10),
      ranges: object.childEntries('ip-range').map(range => ({
        startIp: range.effective('start-ip')[0] ?? '0.0.0.0',
        endIp: range.effective('end-ip')[0] ?? '0.0.0.0',
        leaseTimeSec: Number.parseInt(range.effective('lease-time')[0] ?? '0', 10) || 0,
      })),
    });
  },
  onDelete(key, context) {
    context.device.removeDhcpScope(key);
  },
};

const DHCP_SERVER_ATTRIBUTE_ORDER = [
  'id', 'status', 'lease-time', 'mac-acl-default-action', 'forticlient-on-net-status', 'dns-service',
  'dns-server1', 'dns-server2', 'dns-server3', 'dns-server4', 'wifi-ac-service', 'wifi-ac1', 'wifi-ac2', 'wifi-ac3',
  'ntp-service', 'ntp-server1', 'ntp-server2', 'ntp-server3', 'domain', 'wins-server1', 'wins-server2',
  'default-gateway', 'next-server', 'netmask', 'interface',
];

const DHCP_SERVER_CHILD_ORDER = ['ip-range', 'options', 'reserved-address'];

function followingOrder<T>(items: readonly T[], names: readonly string[], nameOf: (item: T) => string): T[] {
  const rank = (item: T, index: number): number => {
    const position = names.indexOf(nameOf(item));
    return position >= 0 ? position : names.length + index;
  };
  return items.map((item, index) => ({ item, key: rank(item, index) })).sort((a, b) => a.key - b.key).map(entry => entry.item);
}

export const SYSTEM_DHCP_SERVER: FortiTableSpec = {
  ...SYSTEM_DHCP_SERVER_UNORDERED,
  attributes: followingOrder(SYSTEM_DHCP_SERVER_UNORDERED.attributes, DHCP_SERVER_ATTRIBUTE_ORDER, attribute => attribute.name),
  children: followingOrder(SYSTEM_DHCP_SERVER_UNORDERED.children ?? [], DHCP_SERVER_CHILD_ORDER, child => child.path[child.path.length - 1])
    .map(child => (child.path[0] === 'ip-range' ? { ...child, getAfter: 'interface' } : child)),
};

const DHCP6_OPTIONS: FortiTableSpec = {
  path: ['options'],
  getAfter: 'interface',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 73.1,
  help: 'DHCPv6 options.',
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    count('code', 'DHCPv6 option code.', 0, 255, 0),
    choice('type', 'DHCPv6 option type.', [
      { keyword: 'hex', description: 'DHCPv6 option in hexadecimal notation.' },
      { keyword: 'string', description: 'DHCPv6 option in string format.' },
      { keyword: 'ip6', description: 'DHCPv6 option in IPv6 address format.' },
      { keyword: 'fqdn', description: 'DHCPv6 option in FQDN format.' },
    ], 'hex'),
    enable('vci-match', 'Enable/disable vendor class option matching. When enabled only DHCP requests with a matching VCI are served with this option.'),
    { ...text('value', 'DHCPv6 option value (hexadecimal value must be even).'), quoted: true },
  ],
  onCommit(object) {
    return (object.effective('code')[0] ?? '0') === '0' ? 'code must be set!\nobject check operator error, -651, discard the setting' : undefined;
  },
};

const DHCP6_PREFIX_RANGE: FortiTableSpec = {
  path: ['prefix-range'],
  getAfter: 'ip-mode',
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 73.2,
  help: 'DHCPv6 prefix ranges.',
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { name: 'start-prefix', help: 'Start of prefix range.', quoted: false, parts: [{ name: 'start-prefix', type: 'WORD', description: 'IPv6 address.' }], defaultValue: ['::'], acceptsValue: (value: string) => parseIpv6Prefix(`${value}/128`) !== null, expectedValue: 'an IPv6 address.' },
    { name: 'end-prefix', help: 'End of prefix range.', quoted: false, parts: [{ name: 'end-prefix', type: 'WORD', description: 'IPv6 address.' }], defaultValue: ['::'], acceptsValue: (value: string) => parseIpv6Prefix(`${value}/128`) !== null, expectedValue: 'an IPv6 address.' },
    count('prefix-length', 'Prefix length.', 1, 128, 0),
  ],
  onCommit(object) {
    return (object.effective('prefix-length')[0] ?? '0') === '0' ? "The prefix-length value 0 must be in the range of 1-128.\nAttribute 'prefix-length' value '0' checking fail -61" : undefined;
  },
};

export const SYSTEM_DHCP6_SERVER: FortiTableSpec = {
  path: ['system', 'dhcp6', 'server'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 73,
  help: 'Configure DHCPv6 servers.',
  attributes: [
    {
      name: 'id', help: 'ID.', quoted: false, readOnly: true,
      parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 65535] }],
    },
    enable('status', 'Enable/disable this DHCPv6 configuration.', true),
    enable('rapid-commit', 'Enable/disable allow/disallow rapid commit.'),
    count('lease-time', 'Lease time in seconds.', 300, 8640000, 604800),
    choice('dns-service', 'Options for assigning DNS servers to DHCPv6 clients.', [
      { keyword: 'delegated', description: 'Delegated DNS settings.' },
      { keyword: 'default', description: "Clients are assigned the FortiGate's configured DNS servers." },
      { keyword: 'specify', description: 'Specify up to 3 DNS servers in the DHCPv6 server configuration.' },
    ], 'specify'),
    choice('dns-search-list', 'DNS search list options.', [
      { keyword: 'delegated', description: 'Delegated the DNS search list.' },
      { keyword: 'specify', description: 'Specify the DNS search list.' },
    ], 'specify'),
    word('domain', 'Domain name suffix for the IP addresses that the DHCP server assigns to clients.'),
    {
      name: 'subnet', help: 'Subnet or subnet-id if the IP mode is delegated.', quoted: false,
      parts: [{
        name: 'subnet', type: 'WORD',
        description: 'IPv6 address and prefix length, <address>/<1-128>.',
      }],
      defaultValue: ['::/0'],
      acceptsValue: (value) => {
        const parsed = parseIpv6Prefix(value);
        return parsed !== null && parsed.prefixLength > 0;
      },
      expectedValue: 'an IPv6 prefix such as `2001:db8:1:1::/64`.',
    },
    reference('interface', 'DHCP server can assign IP configurations to clients connected to this interface.', ['system interface']),
    choice('ip-mode', 'Method used to assign client IP.', [
      { keyword: 'range', description: 'Use range defined by start IP/end IP to assign client IP.' },
      { keyword: 'delegated', description: 'Use delegated prefix method to assign client IP.' },
    ], 'range'),
    ...['dns-server1', 'dns-server2', 'dns-server3', 'dns-server4'].map((name, index) => ({
      name, help: `DNS server ${index + 1}.`, quoted: false,
      parts: [{ name, type: 'WORD' as const, description: 'IPv6 address.' }],
      defaultValue: ['::'],
      acceptsValue: (value: string) => parseIpv6Prefix(`${value}/128`) !== null,
      expectedValue: 'an IPv6 address such as `2001:db8:1:1::53`.',
    })),
  ],
  children: [
    DHCP6_OPTIONS,
    DHCP6_PREFIX_RANGE,
    {
      path: ['ip-range'],
      getAfter: 'ip-mode',
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'vdom',
      accessGroup: 'sysgrp',
      renderOrder: 74,
      help: 'DHCP IP range configuration.',
      attributes: [
        { ...word('id', 'Range identifier.'), readOnly: true },
        {
          name: 'start-ip', help: 'Start of IP range.', quoted: false,
          parts: [{ name: 'start-ip', type: 'WORD', description: 'IPv6 address.' }],
          defaultValue: ['::'],
          acceptsValue: (value: string) => parseIpv6Prefix(`${value}/128`) !== null,
          expectedValue: 'an IPv6 address such as `2001:db8:1:1::1000`.',
        },
        {
          name: 'end-ip', help: 'End of IP range.', quoted: false,
          parts: [{ name: 'end-ip', type: 'WORD', description: 'IPv6 address.' }],
          defaultValue: ['::'],
          acceptsValue: (value: string) => parseIpv6Prefix(`${value}/128`) !== null,
          expectedValue: 'an IPv6 address such as `2001:db8:1:1::1fff`.',
        },
      ],
    },
  ],
  onCommit(object, context) {
    if ((object.effective('interface')[0] ?? '') === '') return "Attribute 'interface' MUST be set.";
    context.device.applyDhcp6Scope({
      id: object.key,
      enabled: object.effective('status')[0] !== 'disable',
      iface: object.effective('interface')[0] ?? '',
      subnet: object.effective('subnet')[0] ?? '::/0',
      leaseTimeSec: Number.parseInt(object.effective('lease-time')[0] ?? '604800', 10),
      dnsService: object.effective('dns-service')[0] ?? 'specify',
      dnsServers: ['dns-server1', 'dns-server2', 'dns-server3']
        .map(name => object.effective(name)[0] ?? '')
        .filter(server => server.length > 0 && server !== '::'),
      domain: object.effective('domain')[0] ?? '',
      rapidCommit: object.effective('rapid-commit')[0] === 'enable',
      ranges: object.childEntries('ip-range').map(range => ({
        startIp: range.effective('start-ip')[0] ?? '::',
        endIp: range.effective('end-ip')[0] ?? '::',
      })),
    });
  },
  onDelete(key, context) {
    context.device.removeDhcp6Scope(key);
  },
};

const NTP_KEY_TYPES = [
  { keyword: 'MD5', description: 'Use MD5 to authenticate the message.' },
  { keyword: 'SHA1', description: 'Use SHA1 to authenticate the message.' },
  { keyword: 'SHA256', description: 'Use SHA256 to authenticate the message.' },
] as const;

const NTP_KEY_ID = (help: string) => count('key-id', help, 0, 4294967295, 0);
const NTP_KEY = { ...text('key', 'Key for authentication.'), quoted: true, secret: true };

const ntpAuthenticates = (object: FortiObjectView): boolean =>
  object.effective('server-mode')[0] === 'enable' && object.effective('authentication')[0] === 'enable';

export const SYSTEM_NTP: FortiTableSpec = {
  path: ['system', 'ntp'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 75,
  help: 'Configure system NTP information.',
  factorySettings: { ntpsync: ['enable'], 'server-mode': ['enable'] },
  attributes: [
    enable('ntpsync', 'Enable/disable setting the FortiGate system time by synchronizing with an NTP Server.'),
    choice('type', 'Use the FortiGuard NTP server or any other available NTP Server.', [
      { keyword: 'fortiguard', description: 'Use the FortiGuard NTP server.' },
      { keyword: 'custom', description: 'Use any other available NTP server.' },
    ], 'fortiguard'),
    count('syncinterval', 'NTP synchronization interval (1 - 1440 min).', 1, 1440, 60),
    { ...address('source-ip', 'Source IP address for communication to the NTP server.', '0.0.0.0'), rejects: rejections.sourceAddressOnInterface() },
    { ...text('source-ip6', 'Source IPv6 address for communication to the NTP server.', '::'), quoted: false },
    enable('server-mode', 'Enable/disable FortiGate NTP Server Mode. Your FortiGate becomes an NTP server for other devices on your network. The FortiGate relays NTP requests to its configured NTP server.'),
    { ...enable('authentication', 'Enable/disable authentication.'), availableWhen: (object) => object.effective('server-mode')[0] === 'enable' },
    { ...refList('interface', 'FortiGate interface(s) with NTP server mode enabled. Devices on your network can contact these interfaces for NTP services.',
      ['system interface']), defaultValue: ['fortilink'], referenceExempts: name => name === 'fortilink', showDefault: true, availableWhen: (object) => object.effective('server-mode')[0] === 'enable' },
    { ...choice('key-type', 'Key type for authentication (MD5, SHA1, SHA256).', NTP_KEY_TYPES, 'MD5'), availableWhen: ntpAuthenticates },
    { ...NTP_KEY, availableWhen: ntpAuthenticates },
    { ...NTP_KEY_ID('Key ID for authentication.'), availableWhen: ntpAuthenticates },
  ],
  children: [
    {
      path: ['ntpserver'],
      getAfter: 'syncinterval',
      availableWhen: (parent: FortiObjectView) => parent.effective('type')[0] === 'custom',
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'global',
      accessGroup: 'sysgrp',
      renderOrder: 76,
      help: 'Configure the FortiGate to connect to any available third-party NTP server.',
      attributes: [
        { ...word('id', 'NTP server ID.'), readOnly: true },
        enable('authentication', 'Enable/disable authentication.'),
        word('interface', 'Specify outgoing interface to reach server.'),
        choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', [
          { keyword: 'auto', description: 'Set outgoing interface automatically.' },
          { keyword: 'sdwan', description: 'Set outgoing interface by SD-WAN or policy routing rules.' },
          { keyword: 'specify', description: 'Set outgoing interface manually.' },
        ], 'auto'),
        choice('ip-type', 'Choose to connect to IPv4 or/and IPv6 NTP server.', [
          { keyword: 'IPv6', description: 'Enable look up for IPv6 NTP server.' },
          { keyword: 'IPv4', description: 'Enable look up for IPv4 NTP server.' },
          { keyword: 'Both', description: 'Enable look up for both IPv4 and IPv6 NTP server.' },
        ], 'Both'),
        NTP_KEY,
        NTP_KEY_ID('Key ID for authentication.'),
        choice('key-type', 'Select NTP authentication type.', NTP_KEY_TYPES, 'MD5'),
        enable('ntpv3', 'Enable to use NTPv3 instead of NTPv4.'),
        word('server', 'IP address or hostname of the NTP Server.'),
        count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
      ],
      onCommit(entry) {
        return (entry.effective('server')[0] ?? '') === '' ? "Attribute 'server' MUST be set." : undefined;
      },
    },
  ],
  onCommit(object, context) {
    const one = (name: string, byDefault = ''): string => object.effective(name)[0] ?? byDefault;
    const entries = object.childEntries('ntpserver').map(entry => {
      const text = (name: string, byDefault = ''): string => entry.effective(name)[0] ?? byDefault;
      return {
        id: Number.parseInt(entry.key, 10),
        server: text('server'),
        authentication: text('authentication', 'disable') === 'enable',
        keyId: Number.parseInt(text('key-id', '0'), 10),
        key: text('key'),
        keyType: text('key-type', 'MD5') as 'MD5' | 'SHA1' | 'SHA256',
        ntpv3: text('ntpv3', 'disable') === 'enable',
        interface: text('interface'),
        interfaceSelectMethod: text('interface-select-method', 'auto') as 'auto' | 'sdwan' | 'specify',
        ipType: text('ip-type', 'Both') as 'IPv4' | 'IPv6' | 'Both',
        vrf: Number.parseInt(text('vrf-select', '0'), 10),
      };
    }).filter(entry => entry.server.length > 0);
    const enabled = one('ntpsync') === 'enable';
    const custom = one('type', 'fortiguard') === 'custom';

    if (enabled && custom && entries.length === 0) {
      return 'a custom NTP configuration needs at least one server.';
    }

    const fortiguard = FORTIGUARD_NTP_SERVERS.map((server, index) => ({
      id: index + 1, server, authentication: false, keyId: 0, key: '', keyType: 'MD5' as const, ntpv3: false,
      interface: '', interfaceSelectMethod: 'auto' as const, ipType: 'IPv4' as const, vrf: 0,
    }));
    const contacted = custom ? entries : fortiguard;
    return context.device.applyNtp({
      enabled,
      servers: contacted.map(entry => entry.server),
      serverEntries: contacted,
      syncIntervalMin: Number.parseInt(one('syncinterval', '60'), 10),
      sourceInterface: '',
      sourceIp: one('source-ip', '0.0.0.0'),
      sourceIp6: one('source-ip6', '::'),
      serverMode: one('server-mode') === 'enable',
      serverInterfaces: object.effective('interface'),
      authentication: one('authentication') === 'enable',
      keyId: Number.parseInt(one('key-id', '0'), 10),
      key: one('key'),
      keyType: one('key-type', 'MD5') as 'MD5' | 'SHA1' | 'SHA256',
    });
  },
};

const SESSION_TTL_MIN_SEC = 300;
const SESSION_TTL_MAX_SEC = 2_764_800;

function sessionTtlRejection(name: string, minimum: number): (value: string) => FortiRejection | null {
  return (value) => {
    if (value === 'never' && name === 'default') return null;
    if (/^\d+$/.test(value) && Number(value) >= minimum && Number(value) <= SESSION_TTL_MAX_SEC) return null;
    return { lines: [`The value must be between ${minimum} and ${SESSION_TTL_MAX_SEC}`, `node_check_object fail! for ${name} ${value}`], code: -2 };
  };
}

function overlappingTtlEntry(object: FortiObjectView): string | null {
  const span = (entry: FortiObjectView): readonly [string, number, number] => [
    entry.effective('protocol')[0] ?? '0', Number(entry.effective('start-port')[0] ?? '0'), Number(entry.effective('end-port')[0] ?? '65535'),
  ];
  const [protocol, start, end] = span(object);
  const twin = object.parentObject()?.childEntries('port').find((entry) => {
    const [otherProtocol, otherStart, otherEnd] = span(entry);
    return entry.key !== object.key && otherProtocol === protocol && otherStart <= end && start <= otherEnd;
  });
  return twin?.key ?? null;
}

const SESSION_TTL_PORT: FortiTableSpec = {
  path: ['port'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 78,
  help: 'Configure a session TTL for one protocol and port range.',
  keyRejects: (key: string) => (Number(key) <= 65535 ? null : { lines: [`The id value ${key} must be in the range of 0-65535.`], code: -61 }),
  attributes: [
    { name: 'id', help: 'Table entry ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'Table entry ID.', range: [0, 65535] }] },
    count('protocol', 'Protocol number. 0 matches every protocol.', 0, 255, 0),
    count('start-port', 'First port of the range.', 0, 65535, 0),
    count('end-port', 'Last port of the range.', 0, 65535, 65535),
    { ...count('timeout', 'Session timeout in seconds.', 1, 2_764_800, 300), rejects: sessionTtlRejection('timeout', 1) },
  ],
  onCommit(object, context) {
    const twin = overlappingTtlEntry(object);
    if (twin !== null) return `protocol ${object.effective('protocol')[0] ?? '0'} in table entry ${object.key} has been configured in entry ${twin}\nobject check operator error, -5, discard the setting`;
    context.device.applySessionTtlPort({
      id: object.key,
      protocol: Number(object.effective('protocol')[0] ?? '0'),
      startPort: Number(object.effective('start-port')[0] ?? '0'),
      endPort: Number(object.effective('end-port')[0] ?? '65535'),
      timeoutSec: Number(object.effective('timeout')[0] ?? '300'),
    });
  },
  onDelete(key, context) {
    context.device.removeSessionTtlPort(key);
  },
};


function sessionTtlSeconds(value: string): number | null {
  if (value === 'never') return Number.POSITIVE_INFINITY;
  if (!/^\d+$/.test(value)) return null;
  const seconds = Number(value);
  return seconds >= SESSION_TTL_MIN_SEC && seconds <= SESSION_TTL_MAX_SEC ? seconds : null;
}

export const SYSTEM_SESSION_HELPER: FortiTableSpec = {
  path: ['system', 'session-helper'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 79,
  help: 'Configure session helper.',
  attributes: [
    {
      name: 'id', help: 'Session helper ID.', quoted: false, readOnly: true,
      parts: [{ name: 'id', type: 'INT', description: 'Session helper ID.', range: [0, 4294967295] }],
    },
    { ...choice('name', 'Helper name.',
      FORTIOS_SESSION_HELPER_NAMES.map(keyword => ({ keyword, description: `${keyword} session helper.` })),
      ''), showDefault: true, unsetWhenEmpty: true },
    count('protocol', 'Protocol number.', 0, 255, 0),
    count('port', 'Protocol port.', 1, 65535, 0),
  ],
  onCommit(object, context) {
    const entry = {
      id: Number(object.key),
      name: object.effective('name')[0] ?? 'ftp',
      protocol: Number(object.effective('protocol')[0] ?? '0'),
      port: Number(object.effective('port')[0] ?? '0'),
    };
    if (context.device.hasSessionHelperTwin(entry)) return 'Duplicate entry found.\nobject check operator error, -15, discard the setting';
    context.device.applySessionHelper(entry);
  },
  onDelete(key, context) {
    context.device.removeSessionHelper(Number(key));
  },
};

export const SYSTEM_SESSION_TTL: FortiTableSpec = {
  path: ['system', 'session-ttl'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 77,
  help: 'Configure the session timeouts.',
  attributes: [
    {
      name: 'default',
      help: 'Default timeout.',
      quoted: false,
      parts: [{
        name: 'default', type: 'WORD',
        description: 'Session timeout in seconds <300-2764800>, or `never`.',
      }],
      defaultValue: ['3600'],
      rejects: sessionTtlRejection('default', SESSION_TTL_MIN_SEC),
      acceptsValue: (value) => sessionTtlSeconds(value) !== null,
      expectedValue: '<300-2764800> (minimum 300, maximum 2764800) or `never`.',
    },
  ],
  children: [SESSION_TTL_PORT],
  onCommit(object, context) {
    context.device.applySessionTtlDefault(
      sessionTtlSeconds(object.effective('default')[0] ?? '3600') ?? 3600);
  },
};

export const SYSTEM_GEOIP_OVERRIDE: FortiTableSpec = {
  path: ['system', 'geoip-override'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'netgrp',
  renderOrder: 64,
  commitDefaults: { 'country-id': ['A0'] },
  help: 'Configure geographical location mapping for IP addresses.',
  attributes: [
    { ...word('name', 'Location name.'), readOnly: true },
    text('description', 'Description.'),
    word('country-id', 'Two character country ID code.'),
  ],
  children: [
    {
      path: ['ip-range'],
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'global',
      accessGroup: 'netgrp',
      renderOrder: 65,
      help: 'Table of IP ranges assigned to the country.',
      attributes: [
        { ...word('id', 'Entry identifier.'), readOnly: true },
        address('start-ip', 'Starting IP address, inclusive, of the address range.'),
        address('end-ip', 'Final IP address, inclusive, of the address range.'),
      ],
    },
    {
      path: ['ip6-range'],
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'global',
      accessGroup: 'netgrp',
      renderOrder: 65.1,
      help: 'Table of IPv6 ranges assigned to the country.',
      attributes: [
        { ...word('id', 'ID.'), readOnly: true },
        { name: 'start-ip', help: 'Starting IPv6 address, inclusive, of the address range.', quoted: false, parts: [{ name: 'start-ip', type: 'WORD', description: 'IPv6 address.' }], defaultValue: ['::'] },
        { name: 'end-ip', help: 'Final IPv6 address, inclusive, of the address range.', quoted: false, parts: [{ name: 'end-ip', type: 'WORD', description: 'IPv6 address.' }], defaultValue: ['::'] },
      ],
    },
  ],
  onCommit(object, context) {
    const countryId = object.effective('country-id')[0] || 'A0';
    if (countryId.length !== 2) return 'a geoip override needs `set country-id <two letters>`.';
    context.device.applyGeoIpOverride({
      name: object.key,
      countryId,
      description: object.effective('description')[0] || undefined,
      ranges: object.childEntries('ip-range').map(entry => ({
        id: entry.key,
        from: entry.effective('start-ip')[0] ?? '0.0.0.0',
        to: entry.effective('end-ip')[0] ?? '0.0.0.0',
      })),
    });
  },
  onDelete(key, context) {
    context.device.removeGeoIpOverride(key);
  },
};

const LINK_MONITOR_NON_PING = 'only `ping` probes the server in this build; '
  + 'this protocol would need a target that answers that probe.';

export const SYSTEM_LINK_MONITOR: FortiTableSpec = {
  path: ['system', 'link-monitor'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 78,
  help: 'Configure Link Health Monitor.',
  attributes: [
    { ...word('name', 'Link monitor name.'), readOnly: true },
    choice('addr-mode', 'Address mode (IPv4 or IPv6).', [
      { keyword: 'ipv4', description: 'IPv4 mode.' },
      { keyword: 'ipv6', description: 'IPv6 mode.' },
    ], 'ipv4'),
    { ...reference('srcintf', 'Interface that sends the probes.', ['system interface'], ''), datasourceReference: true },
    choice('server-config', 'Mode of server configuration.', [
      { keyword: 'default', description: 'All servers share the same attributes.' },
      { keyword: 'individual', description: 'Some attributes can be specified for individual servers.' },
    ], 'default'),
    choice('server-type', 'Server type (static or dynamic).', [
      { keyword: 'static', description: 'Static servers.' },
      { keyword: 'dynamic', description: 'Dynamic servers.' },
    ], 'static'),
    {
      name: 'server',
      help: 'IP addresses of the servers to probe.',
      quoted: true,
      multiValue: true,
      parts: [{ name: 'server', type: 'WORD', description: 'IP address of a server to probe.' }],
      defaultValue: [],
      rejects: (value: string) => (isValidIPv4(value) || !/^[\d.]+$/.test(value) ? null
        : { lines: [`${value} is not an IP address; Please ensure it is a valid FQDN.`], code: 0, bare: true }),
    },
    {
      ...choice('protocol', 'Protocols used to monitor the server.', [
        { keyword: 'ping', description: 'ICMP echo.' },
        { keyword: 'tcp-echo', description: 'TCP echo.' },
        { keyword: 'udp-echo', description: 'UDP echo.' },
        { keyword: 'http', description: 'HTTP GET.' },
        { keyword: 'twamp', description: 'TWAMP probe.' },
      ], 'ping'),
      unimplementedValues: {
        'tcp-echo': LINK_MONITOR_NON_PING, 'udp-echo': LINK_MONITOR_NON_PING,
        http: LINK_MONITOR_NON_PING, twamp: LINK_MONITOR_NON_PING,
      },
    },
    { ...count('port', 'Port number of the traffic to monitor.', 1, 65535, 0), availableWhen: (object: FortiObjectView) => object.effective('protocol')[0] !== 'ping' },
    address('gateway-ip', 'Gateway IP address used to probe the server.', '0.0.0.0'),
    {
      name: 'route', help: 'Subnet to monitor.', quoted: true, multiValue: true, omittedWhenEmpty: true, showInGet: true,
      parts: [{ name: 'route', type: 'WORD', description: 'IP and netmask.' }], defaultValue: [],
    },
    address('source-ip', 'Source IP address used in the probe packets.', '0.0.0.0'),
    count('interval', 'Detection interval in milliseconds.', 20, 3600000, 500),
    count('probe-timeout', 'Time to wait before a probe packet is considered lost, in milliseconds.',
      500, 3600000, 500),
    count('failtime', 'Number of failures before the server is down.', 1, 3600, 5),
    count('recoverytime', 'Number of successes before the server is up.', 1, 3600, 5),
    count('probe-count', 'Number of most recent probes that should be used to calculate latency and jitter.', 5, 30, 30),
    count('ha-priority', 'HA election priority being monitored.', 1, 50, 1),
    enable('update-cascade-interface', 'Enable/disable update cascade interface.', true),
    enable('update-static-route',
      'Withdraw the static routes through this interface when the monitor is down.', true),
    enable('update-policy-route', 'Enable/disable updating the policy route.', true),
    enable('status', 'Enable/disable this link monitor.', true),
    {
      ...word('diffservcode', 'Differentiated services code point (DSCP) in the IP header of the probe packet.', '000000'), quoted: false,
      rejects: rejections.invalidDscp('diffservcode'),
    },
    { ...count('class-id', 'Traffic class ID.', 0, 4294967295, 0), unsetWhenEmpty: true, unsetAt: '0' },
    enable('service-detection', 'Only use monitor to read quality values. If enabled, static routes and cascade interfaces will not be updated.'),
  ],
  children: [{
    path: ['server-list'], kind: 'table', keyType: 'integer', ordered: false, scope: 'vdom', accessGroup: 'netgrp', renderOrder: 78.5,
    help: 'Servers for link-monitor to monitor.',
    attributes: [{ ...word('id', 'Server ID.'), readOnly: true }],
    unavailable: 'every server of a monitor shares the settings of the monitor: `set server-config individual` has no probe of its own per server.',
  }],
  onCommit(object, context) {
    const servers = object.effective('server');
    if (servers.length === 0) {
      return 'a link monitor needs `set server <ip>`.';
    }
    context.device.applyLinkMonitor({
      name: object.key,
      srcintf: object.effective('srcintf')[0] ?? '',
      servers,
      protocol: (object.effective('protocol')[0] ?? 'ping') as never,
      gatewayIp: object.effective('gateway-ip')[0] ?? '0.0.0.0',
      sourceIp: object.effective('source-ip')[0] ?? '0.0.0.0',
      port: Number.parseInt(object.effective('port')[0] ?? '0', 10) || 0,
      intervalMs: Number.parseInt(object.effective('interval')[0] ?? '500', 10) || 500,
      failtime: Number.parseInt(object.effective('failtime')[0] ?? '5', 10) || 5,
      recoverytime: Number.parseInt(object.effective('recoverytime')[0] ?? '5', 10) || 5,
      probeCount: Number.parseInt(object.effective('probe-count')[0] ?? '30', 10) || 30,
      updateStaticRoute: object.effective('update-static-route')[0] !== 'disable',
      updatePolicyRoute: object.effective('update-policy-route')[0] !== 'disable',
      serviceDetection: object.effective('service-detection')[0] === 'enable',
      diffservcode: object.effective('diffservcode')[0] ?? '000000',
      classId: Number.parseInt(object.effective('class-id')[0] ?? '0', 10) || 0,
      status: object.effective('status')[0] !== 'disable',
      haPriority: Number(object.effective('ha-priority')[0] ?? 1),
    });
  },
  onDelete(key, context) {
    context.device.removeLinkMonitor(key);
  },
};

const INTERFACE_ONLY = ['system interface'];
const EMPTY_INTERFACE: FortiRejection = { lines: ['node_check_object fail! for interface is empty.'], code: -56 };
const invalidTunnelEnd = (value: string): FortiRejection | null => (isValidIPv4(value) ? null
  : { lines: ['node_check_object fail! for ip is empty.'], code: -56 });

export const SYSTEM_ARP_TABLE: FortiTableSpec = {
  path: ['system', 'arp-table'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 84,
  help: 'Configure ARP table.',
  attributes: [
    { ...word('id', 'Unique integer ID of the entry.'), readOnly: true },
    reference('interface', 'Interface name.', INTERFACE_ONLY),
    address('ip', 'IP address.', '0.0.0.0'),
    {
      name: 'mac', help: 'MAC address.', quoted: false,
      parts: [{ name: 'mac', type: 'MAC_ADDR', description: 'MAC address.' }],
      defaultValue: ['00:00:00:00:00:00'],
    },
  ],
  onCommit(object, context) {
    const iface = object.effective('interface')[0] ?? '';
    const ip = object.effective('ip')[0] ?? '0.0.0.0';
    if (iface === '' || ip === '0.0.0.0') return 'an ARP entry needs an interface and an IP address.';
    context.device.applyStaticArp(object.key, {
      interface: iface, ip, mac: object.effective('mac')[0] ?? '00:00:00:00:00:00',
    });
  },
  onDelete(key, context) {
    context.device.removeStaticArp(key);
  },
};

export const SYSTEM_PROXY_ARP: FortiTableSpec = {
  path: ['system', 'proxy-arp'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 85,
  help: 'Configure proxy-ARP.',
  attributes: [
    { ...word('id', 'Unique integer ID of the entry.'), readOnly: true },
    reference('interface', 'Interface acting proxy-ARP.', INTERFACE_ONLY),
    { ...address('ip', 'IP address or start IP to be proxied.', '0.0.0.0'), rejects: rejections.nodeCheckedAddress('ip') },
    { ...address('end-ip', 'End IP of IP range to be proxied.', '0.0.0.0'), rejects: rejections.nodeCheckedAddress('end-ip') },
  ],
  onCommit(object, context) {
    const iface = object.effective('interface')[0] ?? '';
    const ip = object.effective('ip')[0] ?? '0.0.0.0';
    if (iface === '' || ip === '0.0.0.0') return 'a proxy-ARP entry needs an interface and an IP address.';
    context.device.applyProxyArp(object.key, {
      interface: iface, ip, endIp: object.effective('end-ip')[0] ?? '0.0.0.0',
    });
  },
  onDelete(key, context) {
    context.device.removeProxyArp(key);
  },
};

export const SYSTEM_VXLAN: FortiTableSpec = {
  path: ['system', 'vxlan'],
  fullShowsEmpty: true,
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 86,
  help: 'Configure VXLAN devices.',
  attributes: [
    { ...word('name', 'VXLAN device or interface name.'), readOnly: true },
    { ...reference('interface', 'Outgoing interface for VXLAN encapsulated traffic.', INTERFACE_ONLY), checkedName: 'interface' },
    count('vni', 'VXLAN network ID.', 1, 16777215, 0),
    {
      ...choice('ip-version', 'IP version to use for the VXLAN interface and so for communication over the VXLAN.', [
        { keyword: 'ipv4-unicast', description: 'Use IPv4 unicast addressing over the VXLAN.' },
        { keyword: 'ipv6-unicast', description: 'Use IPv6 unicast addressing over the VXLAN.' },
        { keyword: 'ipv4-multicast', description: 'Use IPv4 multicast addressing over the VXLAN.' },
        { keyword: 'ipv6-multicast', description: 'Use IPv6 multicast addressing over the VXLAN.' },
      ], 'ipv4-unicast'),
      unimplementedValues: {
        'ipv6-unicast': 'the VXLAN agent encapsulates over IPv4 only.',
        'ipv4-multicast': 'the VXLAN agent floods to the declared remote-ip list; no multicast group is joined.',
        'ipv6-multicast': 'the VXLAN agent encapsulates over IPv4 only.',
      },
    },
    count('dstport', 'VXLAN destination port (1 - 65535, default = 4789).', 1, 65535, 4789),
    {
      name: 'remote-ip', help: 'IPv4 address of the VXLAN interface on the device at the remote end of the VXLAN.',
      quoted: true, multiValue: true, omittedWhenEmpty: true,
      parts: [{ name: 'remote-ip', type: 'IP_ADDR', description: 'IPv4 address.' }],
      defaultValue: [], rejects: invalidTunnelEnd,
    },
    enable('learn-from-traffic', 'Enable/disable VXLAN MAC learning from traffic.'),
    { ...count('evpn-id', 'EVPN instance.', 1, 65535, 0), defaultValue: [''], unsetWhenEmpty: true, showInGet: true, unimplemented: 'no BGP EVPN control plane exists here; VTEPs come from remote-ip.' },
    { ...count('multicast-ttl', 'VXLAN multicast TTL (1-255, default = 0).', 1, 255, 0), unimplemented: 'multicast VXLAN is not built; remote-ip carries the VTEP list.' },
  ],
  derivedEntries: object => [attachedInterface(object.key, 'vxlan', object.effective('interface')[0])],
  onCommit(object, context) {
    const vni = Number.parseInt(object.effective('vni')[0] ?? '0', 10);
    const underlay = object.effective('interface')[0] ?? '';
    if (vni === 0 || underlay === '') return 'a VXLAN device needs an interface and a vni.';
    return context.device.applyVxlan(object.key, {
      interface: underlay,
      vni,
      port: Number.parseInt(object.effective('dstport')[0] ?? '4789', 10),
      remoteIps: [...object.effective('remote-ip')],
      learn: object.effective('learn-from-traffic')[0] === 'enable',
    });
  },
  onDelete(key, context) {
    context.device.removeVxlan(key);
  },
};

const NETFLOW_COLLECTOR: FortiTableSpec = {
  path: ['system', 'netflow', 'collectors'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Netflow collectors.',
  attributes: [
    { ...word('id', 'ID.'), readOnly: true },
    address('collector-ip', 'Collector IP.', '0.0.0.0'),
    count('collector-port', 'NetFlow collector port number.', 0, 65535, 2055),
  ],
};

export const SYSTEM_NETFLOW: FortiTableSpec = {
  path: ['system', 'netflow'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'netgrp',
  renderOrder: 124,
  help: 'Configure NetFlow.',
  attributes: [
    count('active-flow-timeout', 'Timeout to report information about ongoing flows, in seconds.', 60, 3600, 1800),
    count('inactive-flow-timeout', 'Timeout for periodic report of finished flows, in seconds.', 10, 600, 15),
    count('template-tx-timeout', 'Timeout for periodic template flowset transmission, in seconds.', 60, 86400, 1800),
    count('template-tx-counter', 'Counter of flowset records before resending a template flowset record.', 10, 6000, 20),
  ],
  children: [NETFLOW_COLLECTOR],
  onCommit(object, context) {
    const collectors = object.childEntries('collectors')
      .map(entry => ({
        ip: entry.effective('collector-ip')[0] ?? '0.0.0.0',
        port: Number.parseInt(entry.effective('collector-port')[0] ?? '2055', 10),
      }))
      .filter(collector => collector.ip !== '0.0.0.0');
    context.device.applyNetflow({
      activeTimeoutSec: Number.parseInt(object.effective('active-flow-timeout')[0] ?? '1800', 10),
      inactiveTimeoutSec: Number.parseInt(object.effective('inactive-flow-timeout')[0] ?? '15', 10),
      templateTxCounter: Number.parseInt(object.effective('template-tx-counter')[0] ?? '20', 10),
      templateTxTimeoutSec: Number.parseInt(object.effective('template-tx-timeout')[0] ?? '1800', 10),
      collectors,
    });
  },
};

export const SYSTEM_GRE_TUNNEL: FortiTableSpec = {
  path: ['system', 'gre-tunnel'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 123,
  help: 'Configure GRE tunnel.',
  attributes: [
    { ...word('name', 'Tunnel name.'), readOnly: true },
    { ...reference('interface', 'Interface name.', INTERFACE_ONLY), unknownReference: EMPTY_INTERFACE },
    choice('ip-version', 'IP version to use for VPN interface.', [
      { keyword: '4', description: 'Use IPv4 addressing for gateways.' },
      { keyword: '6', description: 'Use IPv6 addressing for gateways.' },
    ], '4'),
    { ...address('local-gw', 'IP address of the local gateway.', '0.0.0.0'), rejects: rejections.invalidGatewayAddress('local-gw') },
    { ...address('remote-gw', 'IP address of the remote gateway.', '0.0.0.0'), rejects: rejections.invalidGatewayAddress('remote-gw') },
    count('key-inbound', 'Require received GRE packets to contain this key.', 0, 4294967295, 0),
    count('key-outbound', 'Include this key in transmitted GRE packets.', 0, 4294967295, 0),
    enable('checksum-transmission', 'Enable/disable including of checksums in transmitted packets.'),
    enable('checksum-reception', 'Enable/disable validating checksums in received GRE packets.'),
    enable('sequence-number-transmission', 'Enable/disable including of sequence numbers in transmitted GRE packets.'),
    enable('sequence-number-reception', 'Enable/disable validating sequence numbers in received GRE packets.'),
  ],
  derivedEntries: tunnelInterface,
  onCommit(object, context) {
    if (object.effective('ip-version')[0] === '6') return 'IPv6 GRE gateways are not carried: only ip-version 4 is.';
    const remote = object.effective('remote-gw')[0] ?? '0.0.0.0';
    if (remote === '0.0.0.0') return 'a GRE tunnel needs a remote-gw.';
    const keyIn = Number.parseInt(object.effective('key-inbound')[0] ?? '0', 10);
    const keyOut = Number.parseInt(object.effective('key-outbound')[0] ?? '0', 10);
    return context.device.applyGreTunnel(object.key, {
      boundInterface: object.effective('interface')[0] ?? '',
      localGateway: object.effective('local-gw')[0] ?? '0.0.0.0',
      remoteGateway: remote,
      keyInbound: keyIn === 0 ? null : keyIn,
      keyOutbound: keyOut === 0 ? null : keyOut,
      checksumTransmission: object.effective('checksum-transmission')[0] === 'enable',
      checksumReception: object.effective('checksum-reception')[0] === 'enable',
      sequenceTransmission: object.effective('sequence-number-transmission')[0] === 'enable',
      sequenceReception: object.effective('sequence-number-reception')[0] === 'enable',
    });
  },
  onDelete(key, context) {
    context.device.removeGreTunnel(key);
  },
};

export const SYSTEM_SPECS: readonly FortiTableSpec[] = Object.freeze([
  SYSTEM_GLOBAL,
  SYSTEM_PASSWORD_POLICY,
  SYSTEM_REPLACEMSG_ADMIN,
  SYSTEM_CONSOLE,
  SYSTEM_EMAIL_SERVER,
  SYSTEM_SETTINGS,
  SYSTEM_INTERFACE,
  SYSTEM_VXLAN,
  SYSTEM_ZONE,
  SYSTEM_DNS,
  SYSTEM_DNS_SERVER,
  SYSTEM_DNS_DATABASE,
  SYSTEM_GEOIP_OVERRIDE,
  SYSTEM_DHCP_SERVER,
  SYSTEM_DHCP6_SERVER,
  SYSTEM_NTP,
  SYSTEM_SESSION_TTL,
  SYSTEM_SESSION_HELPER,
  SYSTEM_LINK_MONITOR,
  SYSTEM_ARP_TABLE,
  SYSTEM_PROXY_ARP,
  SYSTEM_GRE_TUNNEL,
  SYSTEM_NETFLOW,
]);
