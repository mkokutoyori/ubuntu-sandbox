import { UDP_PORT_SYSLOG } from '../../../../../syslog/types';
import * as rejections from './rejections';
import {
  address, choice, count, enable, reference, refList, text, word,
  type FortiObjectView, type FortiTableSpec,
} from './types';
import { DEFAULT_LOG_FULL_THRESHOLDS } from '../../../logging/LogFullEvent';
import { parseRollTime } from '../../../logging/LogRoller';

const SEVERITIES = [
  { keyword: 'emergency', description: 'Emergency level.' },
  { keyword: 'alert', description: 'Alert level.' },
  { keyword: 'critical', description: 'Critical level.' },
  { keyword: 'error', description: 'Error level.' },
  { keyword: 'warning', description: 'Warning level.' },
  { keyword: 'notification', description: 'Notification level.' },
  { keyword: 'information', description: 'Information level.' },
  { keyword: 'debug', description: 'Debug level.' },
];

const NO_TLS_SYSLOG = 'the syslog agent opens plain TCP only, and the collectors here have no '
  + 'TLS syslog listener to answer a handshake.';

const NO_COLLECTOR_SOURCE = 'the syslog agent stamps the address of the egress or named interface.';

const NO_JSON_LOG = 'no JSON layout of a FortiOS log record is attested in the reference or in a '
  + 'captured transcript, and inventing the field order and typing would be a guess.';

const FACILITIES = [
  { keyword: 'kernel', description: 'Kernel messages.' },
  { keyword: 'user', description: 'Random user-level messages.' },
  { keyword: 'mail', description: 'Mail system.' },
  { keyword: 'daemon', description: 'System daemons.' },
  { keyword: 'auth', description: 'Security/authorization messages.' },
  { keyword: 'syslog', description: 'Messages generated internally by syslog.' },
  { keyword: 'lpr', description: 'Line printer subsystem.' },
  { keyword: 'news', description: 'Network news subsystem.' },
  { keyword: 'uucp', description: 'Network news subsystem.' },
  { keyword: 'cron', description: 'Clock daemon.' },
  { keyword: 'authpriv', description: 'Security/authorization messages (private).' },
  { keyword: 'ftp', description: 'FTP daemon.' },
  { keyword: 'ntp', description: 'NTP daemon.' },
  { keyword: 'audit', description: 'Log audit.' },
  { keyword: 'alert', description: 'Log alert.' },
  { keyword: 'clock', description: 'Clock daemon.' },
  ...[0, 1, 2, 3, 4, 5, 6, 7].map(index => ({ keyword: `local${index}`, description: 'Reserved for local use.' })),
];

const FORMATS = [
  { keyword: 'default', description: 'Syslog format in key=value pairs.' },
  { keyword: 'csv', description: 'Syslog format in comma separated values.' },
  { keyword: 'cef', description: 'Common Event Format.' },
  { keyword: 'rfc5424', description: 'RFC 5424 syslog format.' },
  { keyword: 'json', description: 'JSON (JavaScript Object Notation) format.' },
];

const specifiesInterface = (object: FortiObjectView): boolean => object.effective('interface-select-method')[0] === 'specify';

function syslogSetting(
  collector: string, renderOrder: number,
): FortiTableSpec {
  return {
    path: ['log', collector, 'setting'],
    kind: 'object',
    scope: 'vdom',
    accessGroup: 'loggrp',
    renderOrder,
    help: 'Global settings for remote syslog server.',
    confirmsOnLeave: (object) => {
      const port = object.effective('port')[0] ?? String(UDP_PORT_SYSLOG);
      if ((object.effective('mode')[0] ?? 'udp') !== 'udp' || port === String(UDP_PORT_SYSLOG)) return null;
      return {
        lines: [`Port ${port} is different from default port ${UDP_PORT_SYSLOG}.`, `Confirm to use port ${port} instead?`],
        otherwise: { notice: `Port set to ${UDP_PORT_SYSLOG}`, attribute: 'port', values: [String(UDP_PORT_SYSLOG)] },
      };
    },
    attributes: [
      enable('status', 'Enable/disable remote syslog logging.'),
      word('server', 'Address of the remote syslog server.'),
      choice('mode', 'Remote syslog logging over UDP/Reliable TCP.', [
        { keyword: 'udp', description: 'Enable syslogging over UDP.' },
        { keyword: 'legacy-reliable', description: 'Enable legacy reliable syslogging.' },
        { keyword: 'reliable', description: 'Enable reliable syslogging (RFC 6587).' },
      ], 'udp'),
      count('port', 'Server listen port.', 0, 65535, UDP_PORT_SYSLOG),
      choice('facility', 'Remote syslog facility.', FACILITIES, 'local7'),
      { ...word('source-ip-interface', 'Source interface of syslog.'), showInGet: true, unimplemented: NO_COLLECTOR_SOURCE },
      {
        ...address('source-ip', 'Source IP address of syslog.'),
        rejects: rejections.nodeCheckedAddress('source-ip'),
        showInGet: true,
        unimplemented: 'the syslog agent stamps the address of the egress or named interface; '
          + 'it has no per-collector source address, and a reliable (TCP) collector would ignore it.',
      },
      { ...choice('format', 'Log format.', FORMATS, 'default'), unimplementedValues: { json: NO_JSON_LOG } },
      { ...choice('priority', 'Set log transmission priority.', [
        { keyword: 'default', description: 'Set Syslog transmission priority to default.' }, { keyword: 'low', description: 'Set Syslog transmission priority to low.' },
      ], 'default'), unimplementedValues: { low: 'every record leaves at once: there is no transmission queue to delay it in.' } },
      count('max-log-rate', 'Syslog maximum log rate in MBps (0 = unlimited).', 0, 100000, 0),
      {
        availableWhen: (object: FortiObjectView) => object.effective('mode')[0] === 'reliable',
        ...choice('enc-algorithm', 'Enable/disable reliable syslogging with TLS encryption.', [
          { keyword: 'high-medium', description: 'SSL communication with high and medium encryption algorithms.' },
          { keyword: 'high', description: 'SSL communication with high encryption algorithms.' },
          { keyword: 'low', description: 'SSL communication with low encryption algorithms.' },
          { keyword: 'disable', description: 'Disable SSL communication.' },
        ], 'disable'),
        unimplementedValues: {
          'high-medium': NO_TLS_SYSLOG, high: NO_TLS_SYSLOG, low: NO_TLS_SYSLOG,
        },
      },
      choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', [
        { keyword: 'auto', description: 'Set outgoing interface automatically.' }, { keyword: 'sdwan', description: 'Set outgoing interface by SD-WAN or policy routing rules.' },
        { keyword: 'specify', description: 'Set outgoing interface manually.' },
      ], 'auto'),
      { ...reference('interface', 'Specify outgoing interface to reach server.',
        ['system interface']), availableWhen: specifiesInterface },
      count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
    ],
    onCommit(object, context) {
      return context.device.applySyslogCollector({
        collector,
        enabled: object.effective('status')[0] === 'enable',
        server: object.effective('server')[0] ?? '',
        port: Number.parseInt(object.effective('port')[0] ?? '514', 10),
        transport: object.effective('mode')[0] === 'udp' ? 'udp' : 'tcp',
        facility: object.effective('facility')[0] ?? 'local7',
        format: object.effective('format')[0] ?? 'default',
        maxLogRateMegabytesPerSecond: Number.parseInt(object.effective('max-log-rate')[0] ?? '0', 10),
        sourceInterface: object.effective('interface')[0] ?? '',
      });
    },
  };
}

function syslogFilter(collector: string, renderOrder: number): FortiTableSpec {
  return {
    path: ['log', collector, 'filter'],
    kind: 'object',
    scope: 'vdom',
    accessGroup: 'loggrp',
    renderOrder,
    help: 'Filters for remote system server.',
    attributes: [
      choice('severity', 'Lowest severity level to log.', SEVERITIES, 'information'),
      enable('forward-traffic', 'Enable/disable forward traffic logging.', true),
      enable('local-traffic', 'Enable/disable local in or out traffic logging.'),
      enable('multicast-traffic', 'Enable/disable multicast traffic logging.', true),
      {
        ...enable('sniffer-traffic', 'Enable/disable sniffer traffic logging.', true),
        unimplemented: 'this simulator has no `config firewall sniffer`, so no '
          + 'sniffer log exists to filter',
      },
    ],
    onCommit(object, context) {
      return context.device.applySyslogFilter({
        collector,
        severity: object.effective('severity')[0] ?? 'information',
        forwardTraffic: object.effective('forward-traffic')[0] !== 'disable',
        localTraffic: object.effective('local-traffic')[0] === 'enable',
        multicastTraffic: object.effective('multicast-traffic')[0] !== 'disable',
      });
    },
  };
}

export const SYSLOG_COLLECTORS: readonly FortiTableSpec[] = Object.freeze([
  syslogSetting('syslogd', 300), syslogFilter('syslogd', 301),
  syslogSetting('syslogd2', 310), syslogFilter('syslogd2', 311),
  syslogSetting('syslogd3', 320), syslogFilter('syslogd3', 321),
  syslogSetting('syslogd4', 330), syslogFilter('syslogd4', 331),
]);

export const LOG_MEMORY_SETTING: FortiTableSpec = {
  path: ['log', 'memory', 'setting'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'loggrp',
  renderOrder: 340,
  help: 'Settings for memory buffer.',
  attributes: [
    enable('status', 'Enable/disable logging to the FortiGate memory.', true),
  ],
  onCommit(object, context) {
    context.device.applyMemoryLog({
      enabled: object.effective('status')[0] !== 'disable',
    });
  },
};

export const LOG_MEMORY_GLOBAL_SETTING: FortiTableSpec = {
  path: ['log', 'memory', 'global-setting'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'loggrp',
  renderOrder: 350,
  help: 'Global settings for memory logging.',
  attributes: [
    { ...count('max-size', 'Maximum memory used for logging, in bytes.',
      0, 4294967295, 98304), rejects: rejections.invalidMemoryLogSize },
    count('full-first-warning-threshold',
      'Log full first warning threshold as a percentage.', 1, 98, 75),
    count('full-second-warning-threshold',
      'Log full second warning threshold as a percentage.', 2, 99, 90),
    count('full-final-warning-threshold',
      'Log full final warning threshold as a percentage.', 3, 100, 95),
  ],
  onCommit(object, context) {
    const bytes = Number.parseInt(object.effective('max-size')[0] ?? '', 10);
    const percent = (name: string, byDefault: number): number => {
      const value = Number.parseInt(object.effective(name)[0] ?? '', 10);
      return Number.isFinite(value) ? value : byDefault;
    };
    context.device.applyMemoryLog({
      maxBytes: Number.isFinite(bytes) ? bytes : undefined,
      fullThresholds: {
        first: percent('full-first-warning-threshold',
          DEFAULT_LOG_FULL_THRESHOLDS.first),
        second: percent('full-second-warning-threshold',
          DEFAULT_LOG_FULL_THRESHOLDS.second),
        final: percent('full-final-warning-threshold',
          DEFAULT_LOG_FULL_THRESHOLDS.final),
      },
    });
  },
};

export const LOG_DISK_SETTING: FortiTableSpec = {
  path: ['log', 'disk', 'setting'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'loggrp',
  renderOrder: 355,
  help: 'Settings for local disk logging.',
  attributes: [
    enable('status', 'Enable/disable local disk logging.', true),
    enable('ips-archive', 'Enable/disable IPS packet archiving to the local disk.', true),
    {
      ...count('max-policy-packet-capture-size',
        'Maximum size of policy sniffer in MB, 0 for unlimited.',
        0, 4294967295, 100),
      rejects: rejections.invalidCaptureSize,
    },
    count('log-quota', 'Disk log quota (MB).', 0, 4294967295, 0),
    count('dlp-archive-quota', 'DLP archive quota (MB).', 0, 4294967295, 0),
    count('report-quota', 'Report db quota (MB).', 0, 4294967295, 0),
    count('maximum-log-age', 'Delete log files older than (days).', 0, 3650, 7),
    enable('upload', 'Enable/disable uploading log files when they are rolled.'),
    count('full-first-warning-threshold', 'Log full first warning threshold as a percent.', 1, 100, 75),
    count('full-second-warning-threshold', 'Log full second warning threshold as a percent.', 1, 100, 90),
    count('full-final-warning-threshold', 'Log full final warning threshold as a percent.', 1, 100, 95),
    count('max-log-file-size', 'Maximum log file size before rolling (1 - 100 Mbytes).', 1, 100, 20),
    choice('roll-schedule', 'Frequency to check log file for rolling.', [
      { keyword: 'daily', description: 'Check the log file once a day.' },
      { keyword: 'weekly', description: 'Check the log file once a week.' },
    ], 'daily'),
    word('roll-time', 'Time of day to roll the log file (hh:mm).', '00:00'),
    choice('diskfull', 'Action to take when disk is full.', [
      { keyword: 'overwrite', description: 'Overwrite the oldest logs when the log disk is full.' },
      { keyword: 'nolog', description: 'Stop logging when the log disk is full.' },
    ], 'overwrite'),
  ],
  onCommit(object, context) {
    context.device.applyPolicyCaptureSize(Number.parseInt(
      object.effective('max-policy-packet-capture-size')[0] ?? '0', 10));
    context.device.applyLogRolling({
      maxFileBytes: Number.parseInt(object.effective('max-log-file-size')[0] ?? '20', 10) * 1024 * 1024,
      schedule: object.effective('roll-schedule')[0] === 'weekly' ? 'weekly' : 'daily',
      rollMinutes: parseRollTime(object.effective('roll-time')[0] ?? '00:00'),
      maximumAgeDays: Number.parseInt(object.effective('maximum-log-age')[0] ?? '7', 10),
    });
  },
};

const LOGGED_EVENT_SUBTYPES = ['system', 'vpn', 'user', 'router'] as const;

export const LOG_EVENTFILTER: FortiTableSpec = {
  path: ['log', 'eventfilter'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'loggrp',
  renderOrder: 362,
  help: 'Configure log event filters.',
  attributes: [
    enable('event', 'Enable/disable event logging.', true),
    enable('system', 'Enable/disable system event logging.', true),
    enable('vpn', 'Enable/disable VPN event logging.', true),
    enable('user', 'Enable/disable user authentication event logging.', true),
    enable('router', 'Enable/disable router event logging.', true),
    enable('wireless-activity', 'Enable/disable wireless event logging.', true),
    enable('wan-opt', 'Enable/disable WAN optimization event logging.', true),
    enable('endpoint', 'Enable/disable endpoint event logging.', true),
    enable('ha', 'Enable/disable ha event logging.', true),
    enable('security-rating', 'Enable/disable Security Rating result logging.', true),
    enable('fortiextender', 'Enable/disable FortiExtender logging.', true),
    enable('connector', 'Enable/disable SDN connector logging.', true),
    enable('sdwan', 'Enable/disable SD-WAN logging.', true),
    enable('cifs', 'Enable/disable CIFS logging.', true),
    enable('switch-controller', 'Enable/disable Switch-Controller logging.', true),
    enable('webproxy', 'Enable/disable web proxy event logging.', true),
  ],
  onCommit(object, context) {
    const disabled = (name: string): boolean => object.effective(name)[0] === 'disable';
    context.device.silenceLogEvents(LOGGED_EVENT_SUBTYPES.filter((subtype) => disabled('event') || disabled(subtype)));
  },
};

export const LOG_THREAT_WEIGHT: FortiTableSpec = {
  path: ['log', 'threat-weight'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'loggrp',
  renderOrder: 363,
  help: 'Configure threat weight settings.',
  attributes: [
    enable('status', 'Enable/disable the threat weight feature.', true),
    choice('blocked-connection', 'Threat weight score for blocked connections.', [{ keyword: 'disable', description: 'disable.' }, { keyword: 'low', description: 'low.' }, { keyword: 'medium', description: 'medium.' }, { keyword: 'high', description: 'high.' }, { keyword: 'critical', description: 'critical.' }], 'high'),
    choice('failed-connection', 'Threat weight score for failed connections.', [{ keyword: 'disable', description: 'disable.' }, { keyword: 'low', description: 'low.' }, { keyword: 'medium', description: 'medium.' }, { keyword: 'high', description: 'high.' }, { keyword: 'critical', description: 'critical.' }], 'low'),
    choice('url-block-detected', 'Threat weight score for URL blocking.', [{ keyword: 'disable', description: 'disable.' }, { keyword: 'low', description: 'low.' }, { keyword: 'medium', description: 'medium.' }, { keyword: 'high', description: 'high.' }, { keyword: 'critical', description: 'critical.' }], 'high'),
    choice('botnet-connection-detected', 'Threat weight score for detected botnet connections.', [{ keyword: 'disable', description: 'disable.' }, { keyword: 'low', description: 'low.' }, { keyword: 'medium', description: 'medium.' }, { keyword: 'high', description: 'high.' }, { keyword: 'critical', description: 'critical.' }], 'critical'),
  ],
  children: [
    {
      path: ['level'],
      kind: 'object',
      scope: 'vdom',
      accessGroup: 'loggrp',
      renderOrder: 364,
      help: 'Score mapping for threat weight levels.',
      attributes: [
        count('low', 'Low level score value.', 1, 100, 5),
        count('medium', 'Medium level score value.', 1, 100, 10),
        count('high', 'High level score value.', 1, 100, 30),
        count('critical', 'Critical level score value.', 1, 100, 50),
      ],
      onCommit() {},
    },
  ],
  onCommit() {},
};

export const LOG_SETTING: FortiTableSpec = {
  path: ['log', 'setting'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'loggrp',
  renderOrder: 360,
  help: 'Configure general log settings.',
  attributes: [
    {
      ...enable('resolve-ip',
        'Enable/disable adding resolved domain names to traffic logs.'),
      unimplemented: 'this simulator resolves names forward only, so a traffic '
        + 'log has no name to add to an address',
      showInGet: true,
    },
    enable('resolve-port', 'Enable/disable adding resolved service names to traffic logs.', true),
    enable('log-user-in-upper', 'Enable/disable logs with user-in-upper.'),
    enable('fwpolicy-implicit-log',
      'Enable/disable implicit firewall policy logging.'),
    enable('fwpolicy6-implicit-log', 'Enable/disable implicit firewall policy6 logging.'),
    enable('extended-log', 'Enable/disable extended traffic logging.'),
    enable('local-in-allow', 'Enable/disable local-in-allow logging.'),
    enable('local-in-deny-unicast', 'Enable/disable local-in-deny-unicast logging.'),
    enable('local-in-deny-broadcast', 'Enable/disable local-in-deny-broadcast logging.'),
    enable('local-in-policy-log', 'Enable/disable local-in-policy logging.'),
    enable('local-out', 'Enable/disable local-out logging.', true),
    enable('local-out-ioc-detection', 'Enable/disable local-out traffic IoC detection.', true),
    enable('daemon-log', 'Enable/disable daemon logging.'),
    enable('neighbor-event', 'Enable/disable neighbor event logging.'),
    enable('brief-traffic-format', 'Enable/disable brief format traffic logging.'),
    enable('user-anonymize', 'Enable/disable anonymizing user names in log messages.'),
    enable('expolicy-implicit-log', 'Enable/disable proxy firewall implicit policy logging.'),
    enable('log-policy-comment', 'Enable/disable inserting policy comments into traffic logs.'),
    enable('rest-api-set', 'Enable/disable REST API POST/PUT/DELETE request logging.'),
    enable('rest-api-get', 'Enable/disable REST API GET request logging.'),
    enable('long-live-session-stat', 'Enable/disable long-live-session statistics logging.', true),
    enable('extended-utm-log', 'Enable/disable extended UTM logging.'),
    enable('log-invalid-packet', 'Enable/disable invalid packet traffic logging.'),
    { ...refList('custom-log-fields', 'Custom fields to append to all log messages.', ['log custom-field']), defaultValue: [] },
    { ...text('anonymization-hash', 'User name anonymization hash salt.'), availableWhen: object => object.effective('user-anonymize')[0] === 'enable' },
  ],
  onCommit(object, context) {
    context.device.applyLogSettings({
      implicitPolicyLog: object.effective('fwpolicy-implicit-log')[0] === 'enable',
      invalidPacket: object.effective('log-invalid-packet')[0] === 'enable',
      localInAllow: object.effective('local-in-allow')[0] === 'enable',
      localInDenyUnicast: object.effective('local-in-deny-unicast')[0] === 'enable',
      localInDenyBroadcast: object.effective('local-in-deny-broadcast')[0] === 'enable',
      localOut: object.effective('local-out')[0] === 'enable',
    });
  },
};

export const LOG_SPECS: readonly FortiTableSpec[] = Object.freeze([
  ...SYSLOG_COLLECTORS,
  LOG_DISK_SETTING,
  LOG_MEMORY_SETTING,
  LOG_MEMORY_GLOBAL_SETTING,
  LOG_SETTING,
  LOG_EVENTFILTER,
  LOG_THREAT_WEIGHT,
]);
