import * as rejections from './rejections';
import {
  address, choice, count, enable, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';

const AUTO_OR_SDWAN = [
  { keyword: 'auto', description: 'Set outgoing interface automatically.' },
  { keyword: 'sdwan', description: 'Set outgoing interface by SD-WAN or policy routing rules.' },
  { keyword: 'specify', description: 'Set outgoing interface manually.' },
];

const NOT_EVALUATED_GUARD = 'accepted by the real FortiGate; no FortiGuard client reads this setting here yet.';

function fortiguardAttributes(): FortiAttributeSpec[] {
  const timeout = (name: string, help: string, byDefault: number): FortiAttributeSpec => count(name, help, 1, 30, byDefault);
  return [
    choice('protocol', 'Protocol used to communicate with the FortiGuard servers.', [
      { keyword: 'udp', description: 'UDP for server communication.' },
      { keyword: 'http', description: 'HTTP for server communication.' },
      { keyword: 'https', description: 'HTTPS for server communication.' },
    ], 'https'),
    choice('port', 'Port used to communicate with the FortiGuard servers.', [
      { keyword: '8888', description: 'Port 8888.' }, { keyword: '53', description: 'Port 53.' },
      { keyword: '80', description: 'Port 80.' }, { keyword: '443', description: 'Port 443.' },
    ], '443'),
    count('load-balance-servers', 'Number of servers to alternate between as first FortiGuard option.', 1, 266, 1),
    enable('auto-join-forticloud', 'Automatically connect to and login to FortiCloud.'),
    choice('update-server-location', 'Location from which to receive FortiGuard updates.', [
      { keyword: 'automatic', description: 'Automatically select the nearest server.' },
      { keyword: 'usa', description: 'FortiGuard servers in the USA.' },
      { keyword: 'eu', description: 'FortiGuard servers in the EU.' },
    ], 'usa'),
    {
      ...text('sandbox-region', 'FortiCloud Sandbox region.'),
      quoted: true,
      rejects: (value: string) => (value === '' ? null : {
        lines: ["Sandbox region can only be set by 'exec forticloud-sandbox region'.", `node_check_object fail! for sandbox-region ${value}`],
        code: -39,
      }),
    },
    enable('update-ffdb', 'Enable/disable Internet Service Database update.', true),
    enable('update-uwdb', 'Enable/disable allowlist update.', true),
    enable('update-dldb', 'Enable/disable DLP signature update.', true),
    enable('update-extdb', 'Enable/disable external resource update.', true),
    enable('update-build-proxy', 'Enable/disable proxy dictionary rebuild.', true),
    { ...word('vdom', 'FortiGuard Service virtual domain name.'), quoted: true },
    enable('auto-firmware-upgrade', 'Enable/disable automatic patch-level firmware upgrade from FortiGuard.', true),
    count('auto-firmware-upgrade-delay', 'Delay of day(s) before installing an automatic patch-level firmware upgrade from FortiGuard (default = 3).', 0, 14, 3),
    count('auto-firmware-upgrade-start-hour', 'Start time in the designated time window for automatic patch-level firmware upgrade (0 ~ 23).', 0, 23, 1),
    count('auto-firmware-upgrade-end-hour', 'End time in the designated time window for automatic patch-level firmware upgrade (0 ~ 23).', 0, 23, 4),
    count('FDS-license-expiring-days', 'Threshold for number of days before FortiGuard license expiration to generate license expiring event log (1 - 100 days, default = 15).', 1, 100, 15),
    enable('antispam-force-off', 'Enable/disable turning off the FortiGuard antispam service.'),
    enable('antispam-cache', 'Enable/disable FortiGuard antispam request caching.', true),
    count('antispam-cache-ttl', 'Time-to-live for antispam cache entries in seconds (300 - 86400).', 300, 86400, 1800),
    count('antispam-cache-mpermille', 'Maximum permille of FortiGate memory the antispam cache is allowed to use (1 - 150).', 1, 150, 1),
    timeout('antispam-timeout', 'Antispam query time out (1 - 30 sec, default = 7).', 7),
    enable('outbreak-prevention-force-off', 'Turn off FortiGuard Virus Outbreak Prevention service.'),
    enable('outbreak-prevention-cache', 'Enable/disable FortiGuard Virus Outbreak Prevention cache.', true),
    count('outbreak-prevention-cache-ttl', 'Time-to-live for FortiGuard Virus Outbreak Prevention cache entries (300 - 86400 sec, default = 300).', 300, 86400, 300),
    count('outbreak-prevention-cache-mpermille', 'Maximum permille of memory FortiGuard Virus Outbreak Prevention cache can use (1 - 150 permille, default = 1).', 1, 150, 1),
    timeout('outbreak-prevention-timeout', 'FortiGuard Virus Outbreak Prevention time out (1 - 30 sec, default = 7).', 7),
    enable('webfilter-force-off', 'Enable/disable turning off the FortiGuard web filtering service.'),
    enable('webfilter-cache', 'Enable/disable FortiGuard web filter caching.', true),
    count('webfilter-cache-ttl', 'Time-to-live for web filter cache entries in seconds (300 - 86400).', 300, 86400, 3600),
    timeout('webfilter-timeout', 'Web filter query time out (1 - 30 sec, default = 15).', 15),
    address('sdns-server-ip', 'IP address of the FortiGuard DNS rating server.', '208.91.112.220'),
    count('sdns-server-port', 'Port to connect to on the FortiGuard DNS rating server.', 1, 65535, 53),
    { ...address('source-ip', 'Source IPv4 address used to communicate with FortiGuard.', '0.0.0.0'), rejects: rejections.nodeCheckedAddress('source-ip') },
    { ...text('source-ip6', 'Source IPv6 address used to communicate with FortiGuard.'), quoted: false, defaultValue: ['::'] },
    { ...word('proxy-server-ip', 'Hostname or IPv4 address of the proxy server.'), quoted: true },
    count('proxy-server-port', 'Port used to communicate with the proxy server.', 0, 65535, 0),
    { ...word('proxy-username', 'Proxy user name.'), quoted: true },
    address('ddns-server-ip', 'IP address of the FortiDDNS server.', '0.0.0.0'),
    count('ddns-server-port', 'Port used to communicate with FortiDDNS servers.', 1, 65535, 443),
    choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', AUTO_OR_SDWAN, 'auto'),
    count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
  ];
}

export const SYSTEM_FORTIGUARD: FortiTableSpec = {
  path: ['system', 'fortiguard'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 83,
  help: 'Configure FortiGuard services.',
  attributes: fortiguardAttributes(),
  onCommit() {},
};

export const SYSTEM_CENTRAL_MANAGEMENT: FortiTableSpec = {
  path: ['system', 'central-management'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 84.5,
  help: 'Configure central management.',
  attributes: [
    choice('mode', 'Central management mode.', [
      { keyword: 'normal', description: 'Manage and configure this FortiGate locally and from FortiManager.' },
      { keyword: 'backup', description: 'Manage and configure this FortiGate locally, and back up its configuration to FortiManager.' },
    ], 'normal'),
    choice('type', 'Central management type.', [
      { keyword: 'fortimanager', description: 'Central management of this FortiGate using a FortiManager.' },
      { keyword: 'fortiguard', description: 'Central management of this FortiGate using FortiCloud.' },
      { keyword: 'none', description: 'No central management.' },
    ], 'none'),
    enable('schedule-config-restore', 'Enable/disable allowing the central management server to restore the configuration of this FortiGate.', true),
    enable('schedule-script-restore', 'Enable/disable allowing the central management server to restore the scripts stored on this FortiGate.', true),
    enable('allow-push-configuration', 'Enable/disable allowing the central management server to push configuration changes to this FortiGate.', true),
    enable('allow-push-firmware', 'Enable/disable allowing the central management server to push firmware updates to this FortiGate.', true),
    enable('allow-remote-firmware-upgrade', 'Enable/disable remotely upgrading the firmware on this FortiGate from the central management server.', true),
    enable('allow-monitor', 'Enable/disable allowing the central management server to remotely monitor this FortiGate unit.', true),
    { ...word('local-cert', 'Certificate to be used by FGFM protocol.'), quoted: true },
    { ...word('vdom', 'Virtual domain (VDOM) name to use when communicating with FortiManager.'), quoted: true, defaultValue: ['root'] },
    count('fmg-update-port', 'Port used to communicate with FortiManager that is acting as a FortiGuard update server.', 1, 65535, 8890),
    enable('include-default-servers', 'Enable/disable inclusion of public FortiGuard servers in the override server list.', true),
    choice('enc-algorithm', 'Encryption strength for communications between the FortiGate and central management.', [
      { keyword: 'default', description: 'High strength algorithms and these medium-strength 128-bit key length algorithms: RC4-SHA, AES128-SHA.' },
      { keyword: 'high', description: 'High strength algorithms: AES256-SHA, AES128-SHA256.' },
      { keyword: 'low', description: 'Low strength algorithms: DES-CBC-SHA.' },
    ], 'low'),
  ],
  onCommit() {},
};

export const SYSTEM_REPLACEMSG_GROUP: FortiTableSpec = {
  path: ['system', 'replacemsg-group'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 85.5,
  help: 'Configure replacement message groups.',
  attributes: [
    { ...word('name', 'Group name.'), readOnly: true },
    { ...text('comment', 'Comment.'), quoted: true },
    choice('group-type', 'Group type.', [
      { keyword: 'auth', description: 'Authentication.' }, { keyword: 'mail', description: 'Mail.' },
      { keyword: 'http', description: 'HTTP.' }, { keyword: 'ftp', description: 'FTP.' },
      { keyword: 'nntp', description: 'NNTP.' }, { keyword: 'fortiguard-wf', description: 'FortiGuard web filter.' },
      { keyword: 'spam', description: 'Spam.' }, { keyword: 'alertmail', description: 'Alert mail.' },
      { keyword: 'admin', description: 'Admin.' }, { keyword: 'sslvpn', description: 'SSL VPN.' },
      { keyword: 'traffic-quota', description: 'Traffic quota.' }, { keyword: 'utm', description: 'UTM.' },
      { keyword: 'icap', description: 'ICAP.' }, { keyword: 'automation', description: 'Automation.' },
    ], 'auth'),
  ],
  onCommit() {},
};

const SNMP_USER_EVENTS = 'cpu-high mem-low log-full intf-ip vpn-tun-up vpn-tun-down ha-switch ha-hb-failure ips-signature ips-anomaly av-virus '
  + 'av-oversize av-pattern av-fragmented fm-if-change bgp-established bgp-backward-transition ha-member-up ha-member-down ent-conf-change '
  + 'av-conserve av-bypass av-oversize-passed av-oversize-blocked ips-pkg-update ips-fail-open faz-disconnect faz wc-ap-up wc-ap-down '
  + 'fswctl-session-up fswctl-session-down load-balance-real-server-down per-cpu-high dhcp pool-usage ippool interface ospf-nbr-state-change '
  + 'ospf-virtnbr-state-change';

const NO_V3_AGENT = 'the SNMP agent answers community-based queries only: it has no SNMPv3 user-based security model, so a user '
  + 'with authentication or privacy would be stored and never checked.';

export const SYSTEM_SNMP_USER: FortiTableSpec = {
  path: ['system', 'snmp', 'user'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 83.5,
  help: 'SNMP user configuration.',
  attributes: [
    { ...word('name', 'SNMP user name.'), readOnly: true },
    enable('status', 'Enable/disable this SNMP user.', true),
    enable('trap-status', 'Enable/disable traps for this SNMP user.', true),
    count('trap-lport', 'SNMPv3 local trap port (default = 162).', 1, 65535, 162),
    count('trap-rport', 'SNMPv3 trap remote port (default = 162).', 1, 65535, 162),
    enable('queries', 'Enable/disable SNMP queries for this user.', true),
    count('query-port', 'SNMPv3 query port (default = 161).', 1, 65535, 161),
    { ...address('source-ip', 'Source IP for SNMP trap.', '0.0.0.0'), rejects: rejections.nodeCheckedAddress('source-ip') },
    { ...text('source-ipv6', 'Source IPv6 for SNMP trap.'), quoted: false, defaultValue: ['::'] },
    enable('ha-direct', 'Enable/disable direct management of HA cluster members.'),
    {
      name: 'events', help: 'SNMP notifications (traps) to send.', quoted: false, multiValue: true,
      parts: [{ name: 'events', type: 'WORD', description: 'A trap event.' }],
      defaultValue: SNMP_USER_EVENTS.split(' '),
    },
    { ...word('mib-view', 'SNMP access control MIB view.'), quoted: true },
    {
      ...choice('security-level', 'Security level for message authentication and encryption.', [
        { keyword: 'no-auth-no-priv', description: 'Message with no authentication and no privacy (encryption).' },
        { keyword: 'auth-no-priv', description: 'Message with authentication but no privacy (encryption).' },
        { keyword: 'auth-priv', description: 'Message with authentication and privacy (encryption).' },
      ], 'no-auth-no-priv'),
      unimplementedValues: { 'auth-no-priv': NO_V3_AGENT, 'auth-priv': NO_V3_AGENT },
    },
    choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', AUTO_OR_SDWAN, 'auto'),
    count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
  ],
  onCommit() {},
};

export const SYSTEM_MISC_SPECS: readonly FortiTableSpec[] = Object.freeze([
  SYSTEM_FORTIGUARD, SYSTEM_CENTRAL_MANAGEMENT, SYSTEM_REPLACEMSG_GROUP, SYSTEM_SNMP_USER,
]);

export type { FortiObjectView };
